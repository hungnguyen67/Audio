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
        join_pieces(&pieces, blobs).await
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

/// Khoảng lặng chèn thêm giữa hai mảnh, tính bằng giây.
///
/// Mỗi mảnh vẫn giữ `LEAD_SILENCE_SECS` ở đầu và `TAIL_SILENCE_SECS` ở cuối, nên
/// tổng khoảng nghỉ khi ghép là:
/// - cuối câu: 0.04 + 0.36 + 0.05 = 0.45 s (≈ 0.22 s khi nghe 2x) — nhịp đọc chậm
///   rãi, có khoảng thở, không hẫng như 0.86 s mặc định của Google;
/// - sau dấu phẩy/chấm phẩy/hai chấm: 0.04 + 0.06 + 0.05 = 0.15 s (≈ 75 ms ở 2x),
///   đủ để hai vế không dính vào nhau;
/// - cắt giữa mệnh đề (chỉ xảy ra với mệnh đề dài hơn giới hạn ký tự): 0 s, để từ
///   nối liền mạch thay vì tạo một khoảng ngắt giả.
const SENTENCE_GAP_SECS: f64 = 0.36;
const CLAUSE_GAP_SECS: f64 = 0.06;
const LEAD_SILENCE_SECS: f64 = 0.05;
const TAIL_SILENCE_SECS: f64 = 0.04;
const FADE_IN_SECS: f64 = 0.008;

/// Khoảng lặng cần chèn sau một mảnh, dựa trên dấu câu cuối mảnh.
fn join_gap_secs(piece: &str) -> f64 {
    let last = piece
        .trim_end()
        .trim_end_matches(['"', '\'', '”', '’', ')', ']'])
        .chars()
        .last();
    match last {
        Some('.' | '!' | '?' | '…') => SENTENCE_GAP_SECS,
        Some(',' | ';' | ':') => CLAUSE_GAP_SECS,
        _ => 0.0,
    }
}

/// Ghép các mảnh bằng FFmpeg thay vì dán khung MP3 lại với nhau.
///
/// Hai lý do:
/// 1. mỗi phản hồi của Google mở đầu bằng ~90 ms lặng và kết thúc bằng phần đệm
///    của encoder, nên dán byte tạo ra một khoảng hụt ở *mọi* mối nối;
/// 2. khoảng lặng cuối câu của Google dài ngắn thất thường (0.3–0.9 s), nên nhịp
///    đọc bị so le. Ở đây mỗi mảnh được cắt sạch hai đầu rồi **chèn khoảng lặng
///    theo đúng dấu câu** (`join_gap_secs`), cho nhịp ổn định ở mọi tốc độ phát.
async fn join_pieces(pieces: &[String], blobs: Vec<Vec<u8>>) -> Result<Vec<u8>, String> {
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

    let mut args: Vec<String> =
        vec!["-hide_banner".into(), "-loglevel".into(), "error".into(), "-nostdin".into(), "-y".into()];
    for path in &inputs {
        args.push("-i".into());
        args.push(path.to_string_lossy().into_owned());
    }

    let mut filter = String::new();
    let last_index = inputs.len() - 1;
    for index in 0..inputs.len() {
        // Cắt lặng hai đầu mỗi mảnh: bỏ 90 ms lặng đầu và phần đệm cuối, chỉ giữ
        // lại một mép rất ngắn để không mất phụ âm đầu và không bị "cụt" cuối từ.
        filter.push_str(&format!(
            "[{index}:a]silenceremove=start_periods=1:start_duration=0.02:start_threshold=-50dB:\
start_silence={lead:.3},areverse,asetpts=PTS-STARTPTS,\
silenceremove=start_periods=1:start_duration=0.02:start_threshold=-50dB:start_silence={tail:.3},\
areverse,asetpts=PTS-STARTPTS,afade=t=in:st=0:d={fade:.3}",
            lead = LEAD_SILENCE_SECS,
            tail = TAIL_SILENCE_SECS,
            fade = FADE_IN_SECS,
        ));
        if index < last_index {
            let gap = join_gap_secs(&pieces[index]);
            if gap > 0.0 {
                filter.push_str(&format!(",apad=pad_dur={gap:.3}"));
            }
        }
        filter.push_str(&format!("[a{index}];"));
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

/// Cắt văn bản thành các mảnh không quá `max_chars` cho endpoint của Google.
///
/// Thứ tự ưu tiên ranh giới cắt:
/// 1. xuống dòng (`\n`) — hết đoạn;
/// 2. dấu kết câu (`.` `!` `?` `…`, gồm cả cụm `...`, `?!`);
/// 3. dấu ngắt mệnh đề (`,` `;` `:`);
/// 4. chỉ khi bản thân mệnh đề vẫn dài hơn giới hạn mới cắt ở khoảng trắng gần nhất.
///
/// Nhờ vậy không bao giờ cắt giữa một cụm từ ("gột" | "rửa") hay giữa một từ. Mọi
/// mảnh đều được `trim()` và gộp khoảng trắng, nên không có `\n`, tab hay hai dấu
/// cách lọt vào `q=` của Google — chính những ký tự đó trước đây tạo ra khoảng ngắt
/// lạ khi ghép audio.
pub fn split_text(text: &str, max_chars: usize) -> Vec<String> {
    let mut units: Vec<(String, bool)> = Vec::new();
    for block in text.split('\n') {
        let mut first_in_block = true;
        for sentence in split_at_sentence_ends(block) {
            if sentence.chars().count() <= max_chars {
                units.push((sentence, first_in_block));
                first_in_block = false;
                continue;
            }
            for clause in split_at_clause_marks(&sentence) {
                if clause.chars().count() <= max_chars {
                    units.push((clause, first_in_block));
                    first_in_block = false;
                } else {
                    for part in split_at_whitespace(&clause, max_chars) {
                        units.push((part, first_in_block));
                        first_in_block = false;
                    }
                }
            }
        }
    }
    merge_units(units, max_chars)
}

/// Gộp các đơn vị nhỏ lại thành mảnh gần giới hạn, để ít mối nối hơn và ngữ cảnh
/// cho Google đọc tự nhiên hơn. Đơn vị đánh dấu `hard` (mở đầu một đoạn văn, tức
/// sau `\n`) luôn bắt đầu mảnh mới, nên ranh giới đoạn không bao giờ bị gộp mất.
fn merge_units(units: Vec<(String, bool)>, max_chars: usize) -> Vec<String> {
    let mut pieces: Vec<String> = Vec::new();
    let mut current = String::new();
    for (unit, hard) in units {
        if unit.is_empty() {
            continue;
        }
        if current.is_empty() {
            current = unit;
        } else if !hard && current.chars().count() + 1 + unit.chars().count() <= max_chars {
            current.push(' ');
            current.push_str(&unit);
        } else {
            pieces.push(std::mem::take(&mut current));
            current = unit;
        }
    }
    if !current.is_empty() {
        pieces.push(current);
    }
    pieces
}

fn push_trimmed(units: &mut Vec<String>, current: &mut String) {
    let trimmed = current.trim();
    if !trimmed.is_empty() {
        units.push(trimmed.to_string());
    }
    current.clear();
}

/// Cắt sau mỗi dấu kết câu, nhưng giữ nguyên các cụm như `...`, `?!`, `3.5`.
fn split_at_sentence_ends(block: &str) -> Vec<String> {
    let normalized = block.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut units = Vec::new();
    let mut current = String::new();
    let mut characters = normalized.chars().peekable();
    while let Some(character) = characters.next() {
        current.push(character);
        let next = characters.peek().copied();
        let boundary = match character {
            '.' => !matches!(next, Some('.' | '!' | '?' | '…')) && !next.is_some_and(|value| value.is_ascii_digit()),
            '!' | '?' | '…' => !matches!(next, Some('.' | '!' | '?' | '…')),
            _ => false,
        };
        if boundary {
            push_trimmed(&mut units, &mut current);
        }
    }
    push_trimmed(&mut units, &mut current);
    units
}

/// Cắt sau dấu ngắt mệnh đề, bỏ qua các trường hợp như `12:30`.
fn split_at_clause_marks(sentence: &str) -> Vec<String> {
    let mut units = Vec::new();
    let mut current = String::new();
    let mut characters = sentence.chars().peekable();
    while let Some(character) = characters.next() {
        current.push(character);
        let boundary = match character {
            ',' | ';' | ':' => !characters.peek().is_some_and(|value| value.is_ascii_digit()),
            _ => false,
        };
        if boundary {
            push_trimmed(&mut units, &mut current);
        }
    }
    push_trimmed(&mut units, &mut current);
    units
}

/// Cắt ở khoảng trắng gần nhất; chỉ từ đơn dài hơn giới hạn mới bị cắt theo ký tự.
fn split_at_whitespace(clause: &str, max_chars: usize) -> Vec<String> {
    let mut pieces = Vec::new();
    let mut current = String::new();
    for word in clause.split_whitespace() {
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
    use super::{join_gap_secs, split_text, CLAUSE_GAP_SECS, SENTENCE_GAP_SECS};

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

    #[test]
    fn cuts_long_sentences_at_punctuation_not_inside_a_phrase() {
        let text = "Đất trời như được gột rửa sau những ngày oi bức, và trong bếp mùi khói bếp \
                    quyện với mùi lá chuối tươi khiến nó thấy ấm áp lạ thường.";
        let pieces = split_text(text, 45);
        assert!(pieces.iter().all(|piece| piece.chars().count() <= 45));
        assert!(
            pieces.iter().all(|piece| !piece.starts_with("rửa") && !piece.ends_with("gột")),
            "cụm từ bị cắt đôi: {pieces:?}"
        );
        assert!(
            pieces.iter().any(|piece| piece.ends_with(',')),
            "phải cắt ở dấu phẩy chứ không băm theo từ: {pieces:?}"
        );
    }

    #[test]
    fn never_inserts_newlines_or_double_spaces() {
        let text = "Dòng một có câu dài, và có cả dấu hai chấm: ví dụ thế.\nDòng hai\tcó tab.\n\n\
                    Dòng ba   nhiều   khoảng trắng.";
        for piece in split_text(text, 190) {
            assert_eq!(piece, piece.trim());
            assert!(!piece.contains('\n') && !piece.contains('\t') && !piece.contains('\r'));
            assert!(!piece.contains("  "), "còn khoảng trắng kép: {piece:?}");
        }
    }

    #[test]
    fn keeps_number_and_interrobang_together() {
        let pieces = split_text("Giá là 3.5 triệu, còn đúng không?! Vâng.", 190);
        assert_eq!(pieces.len(), 1, "{pieces:?}");
        assert!(pieces[0].contains("3.5"));
        assert!(pieces[0].contains("?!"));
    }

    #[test]
    fn newline_is_a_hard_break() {
        let pieces = split_text("Câu một ngắn.\nCâu hai cũng ngắn.", 190);
        assert_eq!(pieces, vec!["Câu một ngắn.".to_string(), "Câu hai cũng ngắn.".to_string()]);
    }

    #[test]
    #[ignore]
    fn piece_stats_on_real_text() {
        let Ok(path) = std::env::var("SPLIT_STATS_FILE") else {
            return;
        };
        let text = std::fs::read_to_string(path).expect("read");
        let pieces = split_text(&text, 190);
        let mut sizes: Vec<usize> = pieces.iter().map(|piece| piece.chars().count()).collect();
        sizes.sort_unstable();
        println!(
            "pieces={} max={} p50={} p90={} min={} total_chars={}",
            sizes.len(),
            sizes.last().copied().unwrap_or(0),
            sizes[sizes.len() / 2],
            sizes[sizes.len() * 9 / 10],
            sizes.first().copied().unwrap_or(0),
            sizes.iter().sum::<usize>()
        );
        println!("over_limit={}", sizes.iter().filter(|size| **size > 190).count());
    }

    #[test]
    fn gap_follows_the_trailing_punctuation() {
        assert_eq!(join_gap_secs("Mèo Mun ngồi trên hiên nhà."), SENTENCE_GAP_SECS);
        assert_eq!(join_gap_secs("Nó vươn vai!\""), SENTENCE_GAP_SECS);
        assert_eq!(join_gap_secs("trong bếp,"), CLAUSE_GAP_SECS);
        assert_eq!(join_gap_secs("Bà bảo rằng:"), CLAUSE_GAP_SECS);
        assert_eq!(join_gap_secs("như được gột"), 0.0);
    }
}
