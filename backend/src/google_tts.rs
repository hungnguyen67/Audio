//! Phương án dự phòng cho Edge TTS.
//!
//! Máy chủ Edge TTS (endpoint `readaloud` miễn phí) đôi khi ngừng trả tiếng cho một
//! số giọng — ví dụ cả `vi-VN-HoaiMyNeural` lẫn `vi-VN-NamMinhNeural` đều bị ngắt
//! kết nối ngay sau `Path:response` và không gửi byte audio nào. Khi đó module này
//! đọc văn bản bằng Google Dịch (endpoint `translate_tts`, không cần API key) để
//! chương truyện vẫn có audio thay vì thất bại hoàn toàn.
//!
//! Endpoint của Google giới hạn khoảng 200 ký tự mỗi yêu cầu (dài hơn trả HTTP 400),
//! nên văn bản được cắt theo câu/từ rồi ghép lại thành một luồng MP3 liền mạch.

use futures_util::future::join_all;
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};

use crate::config::{EDGE_VOICE, TTS_FALLBACK_BATCH, TTS_FALLBACK_MAX_CHARS};

const ENDPOINT: &str = "https://translate.google.com/translate_tts";
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) \
Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const MIN_PIECE_BYTES: usize = 512;

pub struct GoogleTts {
    http: reqwest::Client,
    language: String,
    max_chars: usize,
}

impl GoogleTts {
    /// `Ok(None)` khi bị tắt bằng `TTS_FALLBACK=off`.
    pub fn from_env() -> Option<Self> {
        if std::env::var("TTS_FALLBACK").is_ok_and(|value| value.eq_ignore_ascii_case("off")) {
            return None;
        }
        let language = std::env::var("TTS_FALLBACK_LANG")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| EDGE_VOICE.trim_start_matches("edge:").split('-').next().unwrap_or("vi").to_string());
        let max_chars = std::env::var("TTS_FALLBACK_MAX_CHARS")
            .ok()
            .and_then(|value| value.trim().parse::<usize>().ok())
            .unwrap_or(TTS_FALLBACK_MAX_CHARS)
            .clamp(60, 200);
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(25))
            .build()
            .ok()?;
        Some(GoogleTts { http, language, max_chars })
    }

    pub async fn synthesize(&self, text: &str) -> Result<Vec<u8>, String> {
        let pieces = split_text(text, self.max_chars);
        if pieces.is_empty() {
            return Err("Văn bản rỗng, không thể đọc bằng Google TTS.".into());
        }
        let mut blobs = Vec::with_capacity(pieces.len());
        for batch in pieces.chunks(TTS_FALLBACK_BATCH) {
            let results = join_all(batch.iter().map(|piece| self.fetch(piece))).await;
            for result in results {
                blobs.push(result?);
            }
        }
        if blobs.len() == 1 {
            return Ok(blobs.remove(0));
        }
        join_pieces(blobs).await
    }

    async fn fetch(&self, piece: &str) -> Result<Vec<u8>, String> {
        let url = format!(
            "{ENDPOINT}?ie=UTF-8&client=tw-ob&ttsspeed=1&tl={}&q={}",
            self.language,
            utf8_percent_encode(piece, NON_ALPHANUMERIC)
        );
        let response = self
            .http
            .get(url)
            .header("User-Agent", USER_AGENT)
            .header("Referer", "https://translate.google.com/")
            .send()
            .await
            .map_err(|error| format!("Không gọi được Google TTS: {error}"))?;
        let status = response.status();
        let body = response
            .bytes()
            .await
            .map_err(|error| format!("Không đọc được dữ liệu Google TTS: {error}"))?;
        if !status.is_success() {
            return Err(format!("Google TTS trả về HTTP {status} cho {} ký tự.", piece.chars().count()));
        }
        if body.len() < MIN_PIECE_BYTES || !is_mp3(&body) {
            return Err(format!(
                "Google TTS trả về dữ liệu không phải MP3 ({} byte).",
                body.len()
            ));
        }
        Ok(body.to_vec())
    }
}

fn is_mp3(body: &[u8]) -> bool {
    body.len() > 2 && body[0] == 0xFF && (body[1] & 0xE0) == 0xE0
}

/// Joins the pieces with FFmpeg instead of gluing MP3 frames together.
///
/// Every Google response starts with ~90 ms of silence and carries the encoder
/// padding at its end, so a byte-level concatenation inserts a small pause at
/// every splice (a 2 200-character chunk has ~12 of them) and the narration
/// sounds choppy. Decoding and re-encoding lets FFmpeg strip that leading
/// silence, so the speech flows without those gaps.
async fn join_pieces(blobs: Vec<Vec<u8>>) -> Result<Vec<u8>, String> {
    let Some(ffmpeg) = crate::audio::ffmpeg_path() else {
        return Ok(blobs.concat());
    };
    let directory = crate::audio::TempDir::new("google-tts-")
        .map_err(|error| format!("Không tạo được thư mục tạm cho Google TTS: {error}"))?;
    let mut inputs = Vec::with_capacity(blobs.len());
    for (index, blob) in blobs.iter().enumerate() {
        let path = directory.path().join(format!("piece-{index:03}.mp3"));
        tokio::fs::write(&path, blob)
            .await
            .map_err(|error| format!("Không ghi được mảnh Google TTS: {error}"))?;
        inputs.push(path);
    }

    let mut args: Vec<String> = vec!["-hide_banner".into(), "-loglevel".into(), "error".into(), "-nostdin".into(), "-y".into()];
    for path in &inputs {
        args.push("-i".into());
        args.push(path.to_string_lossy().into_owned());
    }
    let mut filter = String::new();
    for index in 0..inputs.len() {
        filter.push_str(&format!(
            "[{index}:a]silenceremove=start_periods=1:start_duration=0.04:start_threshold=-45dB:start_silence=0.03[a{index}];"
        ));
    }
    for index in 0..inputs.len() {
        filter.push_str(&format!("[a{index}]"));
    }
    filter.push_str(&format!("concat=n={}:v=0:a=1[out]", inputs.len()));

    let output = directory.path().join("joined.mp3");
    args.extend([
        "-filter_complex".into(),
        filter,
        "-map".into(),
        "[out]".into(),
        "-c:a".into(),
        "libmp3lame".into(),
        "-b:a".into(),
        "64k".into(),
        "-ar".into(),
        "24000".into(),
        "-ac".into(),
        "1".into(),
        "-write_xing".into(),
        "1".into(),
    ]);
    args.push(output.to_string_lossy().into_owned());
    crate::audio::run_ffmpeg(ffmpeg, &args)
        .await
        .map_err(|error| format!("Không ghép được các mảnh Google TTS: {error}"))?;
    tokio::fs::read(&output)
        .await
        .map_err(|error| format!("Không đọc được audio Google TTS đã ghép: {error}"))
}

/// Cắt văn bản thành các mảnh không quá `max_chars`.
///
/// Ranh giới cắt luôn là dấu câu (`. ! ? … , ; :`), nên mảnh không bao giờ bị đứt
/// giữa một cụm từ. Trước đây chỉ cắt ở cuối câu rồi băm theo từ, nên câu dài hơn
/// `max_chars` bị chia đôi ngay giữa cụm ("gột" | "rửa"), và dấu `:` `;` bị coi là
/// hết câu — cả hai đều tạo ra khoảng ngắt vô duyên giữa cụm.
pub fn split_text(text: &str, max_chars: usize) -> Vec<String> {
    let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut pieces = Vec::new();
    let mut current = String::new();
    for clause in split_clauses(&normalized) {
        if clause.chars().count() > max_chars {
            if !current.is_empty() {
                pieces.push(std::mem::take(&mut current));
            }
            pieces.extend(split_words(&clause, max_chars));
            continue;
        }
        let extra = clause.chars().count() + usize::from(!current.is_empty());
        if current.chars().count() + extra > max_chars {
            pieces.push(std::mem::take(&mut current));
            current.push_str(&clause);
            continue;
        }
        if !current.is_empty() {
            current.push(' ');
        }
        current.push_str(&clause);
    }
    if !current.is_empty() {
        pieces.push(current);
    }
    pieces
}

/// Tách theo mọi dấu câu có nghỉ tự nhiên, giữ nguyên dấu ở cuối mảnh.
fn split_clauses(text: &str) -> Vec<String> {
    let mut clauses = Vec::new();
    let mut current = String::new();
    for character in text.chars() {
        current.push(character);
        if matches!(character, '.' | '!' | '?' | '…' | ':' | ';' | ',') {
            let trimmed = current.trim();
            if !trimmed.is_empty() {
                clauses.push(trimmed.to_string());
            }
            current.clear();
        }
    }
    let trimmed = current.trim();
    if !trimmed.is_empty() {
        clauses.push(trimmed.to_string());
    }
    clauses
}

fn split_words(sentence: &str, max_chars: usize) -> Vec<String> {
    let mut pieces = Vec::new();
    let mut current = String::new();
    for word in sentence.split_whitespace() {
        let extra = word.chars().count() + usize::from(!current.is_empty());
        if !current.is_empty() && current.chars().count() + extra > max_chars {
            pieces.push(std::mem::take(&mut current));
        }
        if word.chars().count() > max_chars {
            if !current.is_empty() {
                pieces.push(std::mem::take(&mut current));
            }
            for chunk in word.chars().collect::<Vec<_>>().chunks(max_chars) {
                pieces.push(chunk.iter().collect());
            }
            continue;
        }
        if !current.is_empty() {
            current.push(' ');
        }
        current.push_str(word);
    }
    if !current.is_empty() {
        pieces.push(current);
    }
    pieces
}

#[cfg(test)]
mod tests {
    use super::split_text;

    #[test]
    fn keeps_pieces_under_the_limit() {
        let text = "Mèo Mun thức dậy khi nắng đã lên. Nó vươn vai! Rồi bước ra hiên nhà? \
                    Buổi sáng ở làng quê thật yên tĩnh, chỉ có tiếng gà gáy xa xa.";
        let pieces = split_text(text, 40);
        assert!(pieces.len() > 1);
        assert!(pieces.iter().all(|piece| piece.chars().count() <= 40));
        assert_eq!(pieces.join(" ").split_whitespace().collect::<Vec<_>>().join(" "),
                   text.split_whitespace().collect::<Vec<_>>().join(" "));
    }

    #[test]
    fn breaks_a_single_long_word() {
        let word = "a".repeat(95);
        let pieces = split_text(&word, 30);
        assert_eq!(pieces.len(), 4);
        assert!(pieces.iter().all(|piece| piece.chars().count() <= 30));
    }
}
