use futures_util::{SinkExt, StreamExt};
use std::fmt;
use std::sync::atomic::{AtomicI64, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

use crate::config::{
    EDGE_COOLDOWN_SECS, EDGE_FAILURE_THRESHOLD, EDGE_VOICE, TTS_RECEIVE_TIMEOUT_SECS,
    TTS_TOTAL_TIMEOUT_SECS, TRUSTED_CLIENT_TOKEN,
};
use crate::drm;
use crate::google_tts::GoogleTts;
use crate::text::minimum_audio_bytes;

const SEC_MS_GEC_VERSION: &str = "2-143.0.3650.75";
const WSS_URL: &str = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) \
Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const CONFIG_PAYLOAD: &str = "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{\"sentenceBoundaryEnabled\":\"true\",\"wordBoundaryEnabled\":\"false\"},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}";

static CLOCK_SKEW_MS: AtomicI64 = AtomicI64::new(0);
static CLOCK_SYNCED_AT: Mutex<Option<Instant>> = Mutex::new(None);

pub type Progress = Arc<dyn Fn(usize) + Send + Sync>;

#[derive(Debug)]
pub enum TtsError {
    NoAudio(String),
    Timeout,
    Failure(String),
}

impl fmt::Display for TtsError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TtsError::NoAudio(message) => write!(formatter, "{message}"),
            TtsError::Timeout => write!(
                formatter,
                "Edge TTS did not finish within {TTS_TOTAL_TIMEOUT_SECS} seconds."
            ),
            TtsError::Failure(message) => write!(formatter, "{message}"),
        }
    }
}

impl TtsError {
    pub fn retry_delay_seconds(&self, attempt: u32) -> u64 {
        let exponent = match self {
            TtsError::NoAudio(_) => (attempt.saturating_sub(1)).min(2),
            _ => attempt.min(6),
        };
        (if matches!(self, TtsError::NoAudio(_)) { 15 } else { 1 } * 2u64.pow(exponent)).min(60)
    }
}

#[derive(Default)]
struct Stats {
    requests: u64,
    successes: u64,
    failures: u64,
    no_audio: u64,
    total_queue_seconds: f64,
    total_first_byte_seconds: f64,
    first_byte_samples: u64,
    total_stream_seconds: f64,
    total_audio_bytes: u64,
}

pub struct Tts {
    slots: Semaphore,
    next_start: Mutex<Instant>,
    stats: Mutex<Stats>,
    http: reqwest::Client,
    fallback: Option<GoogleTts>,
    edge_failures: AtomicU32,
    edge_blocked_until: Mutex<Option<Instant>>,
    fallback_chunks: AtomicU64,
}

impl Tts {
    pub fn new(concurrency: usize) -> Self {
        Tts {
            slots: Semaphore::new(concurrency),
            next_start: Mutex::new(Instant::now()),
            stats: Mutex::new(Stats::default()),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .build()
                .expect("http client"),
            fallback: GoogleTts::from_env(),
            edge_failures: AtomicU32::new(0),
            edge_blocked_until: Mutex::new(None),
            fallback_chunks: AtomicU64::new(0),
        }
    }

    /// Whether Edge TTS is suspended after several consecutive answers without audio.
    fn edge_blocked(&self) -> bool {
        self.edge_blocked_until
            .lock()
            .ok()
            .and_then(|until| *until)
            .is_some_and(|until| Instant::now() < until)
    }

    fn note_edge_success(&self) {
        self.edge_failures.store(0, Ordering::Relaxed);
        if let Ok(mut until) = self.edge_blocked_until.lock() {
            *until = None;
        }
    }

    fn note_edge_failure(&self) {
        let failures = self.edge_failures.fetch_add(1, Ordering::Relaxed) + 1;
        if failures < EDGE_FAILURE_THRESHOLD {
            return;
        }
        self.edge_failures.store(0, Ordering::Relaxed);
        let already_blocked = self.edge_blocked();
        if let Ok(mut until) = self.edge_blocked_until.lock() {
            *until = Some(Instant::now() + Duration::from_secs(EDGE_COOLDOWN_SECS));
        }
        if already_blocked {
            return;
        }
        crate::log_line!(
            "[edge-tts] {} answers in a row without audio: suspending Edge TTS for {} minutes and falling back to {}.",
            failures,
            EDGE_COOLDOWN_SECS / 60,
            match self.fallback {
                Some(_) => "Google TTS",
                None => "standby mode (TTS_FALLBACK=off)",
            }
        );
    }

    pub fn stats_json(&self) -> serde_json::Value {
        let stats = self.stats.lock().expect("stats");
        let requests = stats.requests as f64;
        serde_json::json!({
            "requests": stats.requests,
            "successes": stats.successes,
            "failures": stats.failures,
            "noAudioReceived": stats.no_audio,
            "totalQueueSeconds": stats.total_queue_seconds,
            "totalFirstByteSeconds": stats.total_first_byte_seconds,
            "firstByteSamples": stats.first_byte_samples,
            "totalStreamSeconds": stats.total_stream_seconds,
            "totalAudioBytes": stats.total_audio_bytes,
            "averageQueueSeconds": if requests > 0.0 { stats.total_queue_seconds / requests } else { 0.0 },
            "averageFirstByteSeconds": if stats.first_byte_samples > 0 {
                Some(stats.total_first_byte_seconds / stats.first_byte_samples as f64)
            } else { None },
            "averageStreamSeconds": if requests > 0.0 { stats.total_stream_seconds / requests } else { 0.0 },
            "noAudioRate": if requests > 0.0 { stats.no_audio as f64 / requests } else { 0.0 },
            "fallbackChunks": self.fallback_chunks.load(Ordering::Relaxed),
            "fallbackEnabled": self.fallback.is_some(),
            "edgeBlocked": self.edge_blocked(),
        })
    }

    pub async fn sync_clock_skew(&self) {
        let response = self
            .http
            .head("https://www.bing.com")
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await;
        match response {
            Ok(response) => {
                let header = response.headers().get("date").and_then(|value| value.to_str().ok());
                match header.and_then(|value| chrono::DateTime::parse_from_rfc2822(value).ok()) {
                    Some(server_time) => {
                        let skew = server_time.signed_duration_since(chrono::Utc::now()).num_milliseconds();
                        CLOCK_SKEW_MS.store(skew, Ordering::Relaxed);
                        *CLOCK_SYNCED_AT.lock().expect("clock") = Some(Instant::now());
                        if skew.abs() > 1000 {
                            crate::log_line!(
                                "[edge-tts] Clock skew synced: {:+.2}s (keeps the Sec-MS-GEC token aligned with Microsoft's servers).",
                                skew as f64 / 1000.0
                            );
                        }
                    }
                    None => crate::log_line!("[edge-tts] The Bing server returned no Date header."),
                }
            }
            Err(error) => crate::log_line!("[edge-tts] Could not sync the clock with Bing: {error}"),
        }
    }

    async fn wait_for_turn(&self) {
        let start_at = {
            let mut next = self.next_start.lock().expect("tts clock");
            let now = Instant::now();
            let start_at = (*next).max(now);
            *next = start_at + Duration::from_secs_f64(crate::config::TTS_MIN_REQUEST_INTERVAL_SECS);
            start_at
        };
        let now = Instant::now();
        if start_at > now {
            tokio::time::sleep(start_at - now).await;
        }
    }

    /// Reads text into MP3: Edge TTS first, switching to Google TTS when Edge
    /// returns no audio (consecutive 10054/NoAudio). `rate` is the reading speed
    /// the audio is rendered at, 1.0 being normal.
    pub async fn synthesize(&self, text: &str, progress: Option<Progress>, rate: f64) -> Result<Vec<u8>, TtsError> {
        if !self.edge_blocked() {
            match self.synthesize_edge(text, progress, rate).await {
                Ok(audio) => {
                    self.note_edge_success();
                    return Ok(audio);
                }
                Err(error) => {
                    if matches!(error, TtsError::NoAudio(_)) {
                        self.note_edge_failure();
                    }
                    if self.fallback.is_none() {
                        return Err(error);
                    }
                    crate::log_line!("[edge-tts] falling back to Google TTS: {error}");
                }
            }
        }
        self.synthesize_fallback(text, rate).await
    }

    async fn synthesize_fallback(&self, text: &str, rate: f64) -> Result<Vec<u8>, TtsError> {
        let Some(fallback) = &self.fallback else {
            return Err(TtsError::NoAudio(
                "Edge TTS is suspended and the fallback is disabled (TTS_FALLBACK=off).".into(),
            ));
        };
        let started = Instant::now();
        match fallback.synthesize(text).await {
            Ok(mut audio) => {
                if (rate - 1.0).abs() > 0.005 {
                    match crate::audio::ffmpeg_path() {
                        Some(ffmpeg) => match crate::audio::change_tempo(ffmpeg, &audio, rate).await {
                            Ok(tempo) => audio = tempo,
                            Err(error) => crate::log_line!(
                                "[google-tts] could not render the {rate:.2}x tempo: {error}"
                            ),
                        },
                        None => crate::log_line!("[google-tts] no FFmpeg, {rate:.2}x stays at the normal pace"),
                    }
                }
                let minimum = minimum_audio_bytes(text);
                if audio.len() < minimum {
                    crate::log_line!(
                        "[google-tts] failed chars={} bytes={} (below the {} byte minimum)",
                        text.chars().count(),
                        audio.len(),
                        minimum
                    );
                    return Err(TtsError::NoAudio(format!(
                        "Google TTS returned too little data ({} bytes).",
                        audio.len()
                    )));
                }
                self.fallback_chunks.fetch_add(1, Ordering::Relaxed);
                crate::log_line!(
                    "[google-tts] ok chars={} bytes={} in {:.2}s",
                    text.chars().count(),
                    audio.len(),
                    started.elapsed().as_secs_f64()
                );
                Ok(audio)
            }
            Err(message) => {
                crate::log_line!(
                    "[google-tts] failed chars={} in {:.2}s: {}",
                    text.chars().count(),
                    started.elapsed().as_secs_f64(),
                    message
                );
                Err(TtsError::Failure(format!("Google TTS fallback failed: {message}")))
            }
        }
    }

    async fn synthesize_edge(&self, text: &str, progress: Option<Progress>, rate: f64) -> Result<Vec<u8>, TtsError> {
        let queued_at = Instant::now();
        let _permit = self.slots.acquire().await.map_err(|_| TtsError::Failure("TTS has stopped.".into()))?;
        self.wait_for_turn().await;
        let queue_seconds = queued_at.elapsed().as_secs_f64();
        let stream_started = Instant::now();
        let first_byte = Arc::new(Mutex::new(None::<f64>));

        let outcome = tokio::time::timeout(
            Duration::from_secs(TTS_TOTAL_TIMEOUT_SECS),
            self.stream(text, progress.clone(), first_byte.clone(), stream_started, rate),
        )
        .await;

        let (audio, received_bytes) = match outcome {
            Ok(Ok(result)) => result,
            Ok(Err(error)) => {
                if matches!(error, TtsError::NoAudio(_)) && !self.edge_blocked() {
                    self.sync_clock_skew().await;
                }
                self.record(
                    queue_seconds,
                    *first_byte.lock().expect("first byte"),
                    stream_started.elapsed().as_secs_f64(),
                    0,
                    true,
                    matches!(error, TtsError::NoAudio(_)),
                );
                crate::log_line!(
                    "[edge-tts] failed chars={} queue={:.2}s stream={:.2}s error={}: {}",
                    text.chars().count(),
                    queue_seconds,
                    stream_started.elapsed().as_secs_f64(),
                    match error {
                        TtsError::NoAudio(_) => "NoAudioReceived",
                        TtsError::Timeout => "TimeoutError",
                        TtsError::Failure(_) => "RuntimeError",
                    },
                    error
                );
                return Err(error);
            }
            Err(_) => {
                let error = TtsError::Timeout;
                self.record(queue_seconds, *first_byte.lock().expect("first byte"), stream_started.elapsed().as_secs_f64(), 0, true, false);
                crate::log_line!(
                    "[edge-tts] failed chars={} queue={:.2}s stream={:.2}s error=TimeoutError",
                    text.chars().count(),
                    queue_seconds,
                    stream_started.elapsed().as_secs_f64()
                );
                return Err(error);
            }
        };

        let minimum = minimum_audio_bytes(text);
        if audio.len() < minimum {
            let error = TtsError::NoAudio(format!(
                "Edge TTS returned suspiciously short audio ({} bytes for {} characters; expected at least {}).",
                audio.len(),
                text.trim().chars().count(),
                minimum
            ));
            self.record(queue_seconds, *first_byte.lock().expect("first byte"), stream_started.elapsed().as_secs_f64(), audio.len(), true, true);
            self.sync_clock_skew().await;
            crate::log_line!("[edge-tts] failed chars={}: {error}", text.chars().count());
            return Err(error);
        }

        self.record(queue_seconds, *first_byte.lock().expect("first byte"), stream_started.elapsed().as_secs_f64(), received_bytes, false, false);
        crate::log_line!(
            "[edge-tts] ok chars={} bytes={} queue={:.2}s first_byte={} stream={:.2}s",
            text.chars().count(),
            received_bytes,
            queue_seconds,
            first_byte
                .lock()
                .expect("first byte")
                .map(|seconds| format!("{seconds:.2}s"))
                .unwrap_or_else(|| "n/a".into()),
            stream_started.elapsed().as_secs_f64()
        );
        Ok(audio)
    }

    fn record(&self, queue: f64, first_byte: Option<f64>, stream: f64, bytes: usize, failed: bool, no_audio: bool) {
        let mut stats = self.stats.lock().expect("stats");
        stats.requests += 1;
        stats.total_queue_seconds += queue;
        stats.total_stream_seconds += stream;
        stats.total_audio_bytes += bytes as u64;
        if failed {
            stats.failures += 1;
            stats.no_audio += u64::from(no_audio);
        } else {
            stats.successes += 1;
        }
        if let Some(seconds) = first_byte {
            stats.total_first_byte_seconds += seconds;
            stats.first_byte_samples += 1;
        }
    }

    async fn stream(
        &self,
        text: &str,
        progress: Option<Progress>,
        first_byte: Arc<Mutex<Option<f64>>>,
        stream_started: Instant,
        rate: f64,
    ) -> Result<(Vec<u8>, usize), TtsError> {
        if self.edge_blocked() {
            return Err(TtsError::NoAudio(
                "Edge TTS is suspended, skipping this network call.".into(),
            ));
        }
        let url = format!(
            "{WSS_URL}?TrustedClientToken={TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC={}&Sec-MS-GEC-Version={SEC_MS_GEC_VERSION}&ConnectionId={}",
            sec_ms_gec(),
            uuid::Uuid::new_v4().simple().to_string()
        );
        let mut request = url.as_str().into_client_request().map_err(|error| TtsError::Failure(error.to_string()))?;
        let muid = uuid::Uuid::new_v4().simple().to_string().to_uppercase();
        {
            let headers = request.headers_mut();
            headers.insert("Pragma", HeaderValue::from_static("no-cache"));
            headers.insert("Cache-Control", HeaderValue::from_static("no-cache"));
            headers.insert("Origin", HeaderValue::from_static("chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold"));
            headers.insert("Accept-Language", HeaderValue::from_static("en-US,en;q=0.9"));
            headers.insert("User-Agent", HeaderValue::from_static(USER_AGENT));
            let cookie = HeaderValue::from_str(&format!("muid={muid};"))
                .map_err(|error| TtsError::Failure(error.to_string()))?;
            headers.insert("Cookie", cookie);
        }

        let (mut socket, _) = tokio_tungstenite::connect_async(request)
            .await
            .map_err(|error| TtsError::Failure(format!("Could not connect to Edge TTS: {error}")))?;

        let timestamp = date_string();
        let config_message = format!(
            "X-Timestamp:{timestamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{CONFIG_PAYLOAD}\r\n"
        );
        socket
            .send(Message::Text(config_message))
            .await
            .map_err(|error| TtsError::Failure(error.to_string()))?;

        // Prosody takes the rate as a signed percentage around normal.
        let percent = ((rate - 1.0) * 100.0).round() as i64;
        let ssml = format!(
            "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='{}'><prosody pitch='+0Hz' rate='{percent:+}%' volume='+0%'>{}</prosody></voice></speak>",
            speech_voice_name(EDGE_VOICE.trim_start_matches("edge:")),
            ssml_body(text)
        );
        let request_id = uuid::Uuid::new_v4().simple().to_string();
        let ssml_message = format!(
            "X-RequestId:{request_id}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:{timestamp}Z\r\nPath:ssml\r\n\r\n{ssml}"
        );
        socket
            .send(Message::Text(ssml_message))
            .await
            .map_err(|error| TtsError::Failure(error.to_string()))?;

        let mut audio = Vec::new();
        let mut received = 0usize;
        loop {
            // Another chunk may have tripped the breaker while this socket was waiting;
            // drop it right away instead of sitting on the 20 s receive timeout.
            if self.edge_blocked() {
                return Err(TtsError::NoAudio(
                    "Edge TTS was suspended while waiting for audio.".into(),
                ));
            }
            let next = tokio::time::timeout(Duration::from_secs(TTS_RECEIVE_TIMEOUT_SECS), socket.next())
                .await
                .map_err(|_| TtsError::Failure("Edge TTS stopped sending data for too long.".into()))?;
            match next {
                None => break,
                Some(Err(error)) => {
                    // The service drops the socket without a close frame when it refuses to
                    // synthesize (a full turn carries zero audio); report that as NoAudio so
                    // the caller retries with the slower NoAudio backoff.
                    if audio.is_empty() {
                        return Err(TtsError::NoAudio(format!(
                            "Edge TTS disconnected before sending audio: {error}"
                        )));
                    }
                    return Err(TtsError::Failure(format!("The Edge TTS connection failed: {error}")));
                }
                Some(Ok(Message::Binary(data))) => {
                    // Binary frames are prefixed with a two byte big-endian header length;
                    // the header itself is a `Key:Value\r\n` block, the audio follows it.
                    if data.len() < 2 {
                        continue;
                    }
                    let header_length = usize::from(u16::from_be_bytes([data[0], data[1]]));
                    let payload_start = header_length + 2;
                    if payload_start > data.len() {
                        continue;
                    }
                    let header = &data[2..payload_start];
                    if !contains(header, b"Path:audio") {
                        continue;
                    }
                    let payload = &data[payload_start..];
                    if payload.is_empty() {
                        continue;
                    }
                    if let Ok(mut slot) = first_byte.lock() {
                        if slot.is_none() {
                            *slot = Some(stream_started.elapsed().as_secs_f64());
                        }
                    }
                    received += payload.len();
                    if let Some(callback) = &progress {
                        callback(payload.len());
                    }
                    audio.extend_from_slice(payload);
                }
                Some(Ok(Message::Text(text))) => {
                    if text.contains("Path:turn.end") {
                        break;
                    }
                }
                Some(Ok(Message::Close(_))) => break,
                Some(Ok(_)) => {}
            }
        }

        let _ = socket.send(Message::Close(None)).await;
        Ok((audio, received))
    }
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|window| window == needle)
}

/// Breath inserted after a comma, semicolon or colon, in milliseconds
/// (`TTS_CLAUSE_BREAK_MS`, 0 to switch the breaks off).
///
/// Edge carries the punctuation on its own: a comma gets whatever 40-350 ms it
/// chooses, a sentence end up to 900 ms. The break gives every comma the same
/// small lift so clauses stop running together, and the pause ceiling in
/// `audio.rs` keeps the sentence ends at an audiobook length.
fn clause_break_ms() -> u64 {
    static BREAK: OnceLock<u64> = OnceLock::new();
    *BREAK.get_or_init(|| {
        std::env::var("TTS_CLAUSE_BREAK_MS")
            .ok()
            .and_then(|value| value.trim().parse::<u64>().ok())
            .unwrap_or(150)
            .min(600)
    })
}

fn push_escaped(out: &mut String, character: char) {
    match character {
        '&' => out.push_str("&amp;"),
        '<' => out.push_str("&lt;"),
        '>' => out.push_str("&gt;"),
        _ => out.push(character),
    }
}

/// SSML body for a chunk: the text escaped, with a `<break>` after every clause
/// mark that closes a word.
///
/// A mark only earns a break when a space (or the end) follows it, so `3,5`,
/// `12:30` and `TP.HCM` stay whole, and the quotes that trail a comma are read
/// before the silence starts: `"xin chào,"` breaks after the closing quote.
fn ssml_body(text: &str) -> String {
    ssml_body_with(text, clause_break_ms())
}

fn ssml_body_with(text: &str, break_ms: u64) -> String {
    let mut out = String::with_capacity(text.len() + 64);
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        push_escaped(&mut out, character);
        if break_ms == 0 || !matches!(character, ',' | ';' | ':' | '，' | '；' | '：') {
            continue;
        }
        while let Some(next) = characters.peek().copied() {
            if matches!(next, '"' | '\'' | '”' | '’' | ')' | ']' | '»') {
                push_escaped(&mut out, next);
                characters.next();
            } else {
                break;
            }
        }
        match characters.peek() {
            None => out.push_str(&format!("<break time=\"{break_ms}ms\"/>")),
            Some(next) if next.is_whitespace() => out.push_str(&format!("<break time=\"{break_ms}ms\"/>")),
            _ => {}
        }
    }
    out
}

/// Expands a short voice name (`vi-VN-HoaiMyNeural`) into the full service name the
/// endpoint expects; it silently returns no audio for the short form.
fn speech_voice_name(voice: &str) -> String {
    let mut parts = voice.splitn(3, '-');
    let (Some(language), Some(region), Some(name)) = (parts.next(), parts.next(), parts.next()) else {
        return voice.to_string();
    };
    if name.len() <= "Neural".len() || !name.ends_with("Neural") {
        return voice.to_string();
    }
    // A dash inside the name carries a refinement that the long form puts in the
    // region, so `en-US-Foo-BarNeural` expands to `(en-US-Foo, BarNeural)`.
    let (region, name) = match name.split_once('-') {
        Some((suffix, rest)) => (format!("{region}-{suffix}"), rest),
        _ => (region.to_string(), name),
    };
    format!("Microsoft Server Speech Text to Speech Voice ({language}-{region}, {name})")
}

fn sec_ms_gec() -> String {
    let skew_seconds = CLOCK_SKEW_MS.load(Ordering::Relaxed) as f64 / 1000.0;
    let now = chrono::Utc::now().timestamp_millis() as f64 / 1000.0;
    drm::generate(now + skew_seconds)
}

fn date_string() -> String {
    let skew_seconds = CLOCK_SKEW_MS.load(Ordering::Relaxed) / 1000;
    (chrono::Utc::now() + chrono::Duration::seconds(skew_seconds))
        .format("%a %b %d %Y %H:%M:%S GMT+0000 (Coordinated Universal Time)")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::speech_voice_name;

    #[test]
    fn clause_marks_take_a_break_but_numbers_do_not() {
        let body = super::ssml_body_with("Giá là 3,5 triệu, lúc 12:30 chiều; thôi.", 150);
        assert_eq!(body.matches("<break time=\"150ms\"/>").count(), 2, "{body}");
        assert!(body.contains("3,5 triệu"), "a decimal comma must stay whole: {body}");
        assert!(body.contains("12:30"), "a clock time must stay whole: {body}");
        assert!(body.starts_with("Giá là 3,5 triệu,<break"), "{body}");
    }

    #[test]
    fn breaks_wait_for_the_closing_quote_and_escape_markup() {
        let body = super::ssml_body_with("Anh ấy nói: \"Ừ, đúng.\" & cười <to>.", 150);
        assert!(body.contains("nói:<break time=\"150ms\"/>"), "{body}");
        assert!(body.contains("Ừ,<break time=\"150ms\"/> đúng."), "{body}");
        assert!(body.contains("&amp;") && body.contains("&lt;to&gt;"), "{body}");
        assert!(body.contains("đúng.\"") , "the sentence period is left to the pause ceiling: {body}");
    }

    #[test]
    fn a_zero_break_leaves_the_text_untouched() {
        let text = "Một, hai; ba: bốn.";
        assert_eq!(super::ssml_body_with(text, 0), text);
    }

    #[tokio::test]
    #[ignore]
    async fn live_synthesize_short_text() {
        let tts = super::Tts::new(1);
        let text = std::env::var("PROBE_TEXT").unwrap_or_else(|_| "The black cat wakes once the sun is up.".into());
        match tts.synthesize(&text, None, 1.0).await {
            Ok(audio) => eprintln!("[probe] OK bytes={}", audio.len()),
            Err(error) => eprintln!("[probe] ERR {error}"),
        }
    }

    #[test]
    fn expands_short_voice_names_to_service_names() {
        assert_eq!(
            speech_voice_name("vi-VN-HoaiMyNeural"),
            "Microsoft Server Speech Text to Speech Voice (vi-VN, HoaiMyNeural)"
        );
        assert_eq!(
            speech_voice_name("en-US-AriaNeural"),
            "Microsoft Server Speech Text to Speech Voice (en-US, AriaNeural)"
        );
        assert_eq!(
            speech_voice_name("Microsoft Server Speech Text to Speech Voice (vi-VN, HoaiMyNeural)"),
            "Microsoft Server Speech Text to Speech Voice (vi-VN, HoaiMyNeural)"
        );
    }
}
