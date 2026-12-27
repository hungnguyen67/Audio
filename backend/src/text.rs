use regex::Regex;
use sha2::{Digest, Sha256};
use std::sync::OnceLock;
use unicode_normalization::UnicodeNormalization;

use crate::config::{AUDIO_ASSEMBLY_VERSION, TTS_MIN_AUDIO_BYTES, TTS_MIN_BYTES_PER_CHAR};

pub struct Chunk {
    pub text: String,
    pub is_isolated: bool,
    pub replacement: String,
}

impl Chunk {
    pub fn spoken_text(&self) -> &str {
        if self.is_isolated && !self.replacement.is_empty() {
            &self.replacement
        } else {
            &self.text
        }
    }
}

fn cached<'a>(cell: &'a OnceLock<Regex>, pattern: &str) -> &'a Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid"))
}

fn word_space() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"[^\S\n]+")
}

fn words() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"\S+")
}

fn blank_lines() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"\n{3,}")
}

pub fn normalize_tts_text(text: &str) -> String {
    let sanitized: String = text
        .nfc()
        .map(|ch| match ch as u32 {
            0..=8 | 11..=12 | 14..=31 | 127..=159 => ' ',
            _ => ch,
        })
        .collect();
    let unified = sanitized.replace("\r\n", "\n").replace('\r', "\n").replace('\t', " ");
    let lines: Vec<String> = unified
        .split('\n')
        .map(|line| word_space().replace_all(line, " ").trim().to_string())
        .collect();
    blank_lines().replace_all(&lines.join("\n"), "\n\n").trim().to_string()
}

fn split_regular(content: &str, max_words: usize, spans: &[(usize, usize)]) -> Vec<String> {
    if spans.is_empty() {
        return Vec::new();
    }
    let min_words = max_words.min(20);
    let mut chunks = Vec::new();
    let mut start = 0;
    while start < spans.len() {
        let remaining = spans.len() - start;
        if remaining <= max_words || remaining < min_words * 2 {
            chunks.push(content[spans[start].0..].trim().to_string());
            break;
        }

        let chunk_count = remaining.div_ceil(max_words);
        let max_cut = max_words.min(remaining - (chunk_count - 1) * min_words);
        let target_cut = remaining.div_ceil(chunk_count);
        let window = &spans[start..start + max_cut];

        let mut sentence_cuts = Vec::new();
        let mut clause_cuts = Vec::new();
        for (offset, &(begin, end)) in window.iter().enumerate() {
            let point = offset + 1;
            if point < min_words {
                continue;
            }
            let ending = content[begin..end]
                .trim_end_matches(['"', '\'', '”', '’', '」', '』', '】', '）', ')', ']'])
                .chars()
                .next_back();
            match ending {
                Some(ch) if ".!?…！？。".contains(ch) => sentence_cuts.push(point),
                Some(ch) if ",，;；:：".contains(ch) => clause_cuts.push(point),
                _ => {}
            }
        }

        let candidates = if sentence_cuts.is_empty() { clause_cuts } else { sentence_cuts };
        let cut = candidates
            .into_iter()
            .min_by_key(|point| point.abs_diff(target_cut))
            .unwrap_or(target_cut)
            .clamp(1, window.len());
        chunks.push(content[spans[start].0..window[cut - 1].1].trim().to_string());
        start += cut;
    }
    chunks
}

pub fn split_tts_content(content: &str, max_words: usize, max_bytes: Option<usize>) -> Result<Vec<Chunk>, String> {
    if max_words < 1 {
        return Err("max_words must be an integer greater than 0.".into());
    }
    let normalized = normalize_tts_text(content);
    let spans: Vec<(usize, usize)> = words().find_iter(&normalized).map(|found| (found.start(), found.end())).collect();
    let mut chunks = split_regular(&normalized, max_words, &spans);

    if let Some(limit) = max_bytes {
        if limit < 1 {
            return Err("max_bytes must be greater than 0.".into());
        }
        let fits = |candidate: &[String]| candidate.iter().all(|chunk| chunk.len() <= limit);
        if chunks.is_empty() {
            return Ok(Vec::new());
        }

        let mut lower = max_words;
        while lower > 1 && !fits(&chunks) {
            lower = (lower / 2).max(1);
            chunks = split_regular(&normalized, lower, &spans);
        }
        if !fits(&chunks) {
            return Err("A word in the content exceeds the byte limit of a TTS chunk.".into());
        }

        let mut upper = lower.max(spans.len());
        while lower < upper {
            let candidate_limit = (lower + upper + 1) / 2;
            let candidate = split_regular(&normalized, candidate_limit, &spans);
            if fits(&candidate) {
                lower = candidate_limit;
                chunks = candidate;
            } else {
                upper = candidate_limit - 1;
            }
        }
    }

    Ok(chunks
        .into_iter()
        .map(|text| Chunk { text, is_isolated: false, replacement: String::new() })
        .collect())
}

/// Fingerprint of one chunk's audio. It carries the assembly version because that
/// version also covers how the text is rendered (SSML breaks), so a change in the
/// pacing re-renders the chunks instead of reusing audio cut by the old rules.
pub fn hash_chunk(chunk: &Chunk) -> String {
    let fingerprint = [
        chunk.text.as_str(),
        chunk.replacement.as_str(),
        if chunk.is_isolated { "1" } else { "0" },
        if chunk.is_isolated { "no-silence-v2" } else { "" },
        AUDIO_ASSEMBLY_VERSION,
    ]
    .join("\0");
    hex::encode(Sha256::digest(fingerprint.as_bytes()))
}

pub fn content_hash(voice: &str, content: &str, rate: f64) -> String {
    hex::encode(Sha256::digest(
        format!("{voice}\n{content}\n{AUDIO_ASSEMBLY_VERSION}{}", rate_stamp(rate)).as_bytes(),
    ))
}

/// A 1x reading keeps the hash it always had, so audio generated before rates
/// existed stays valid; every other rate gets an identity of its own.
fn rate_stamp(rate: f64) -> String {
    if (rate - 1.0).abs() < 0.005 {
        String::new()
    } else {
        format!("@{rate:.2}")
    }
}

pub fn chapter_content_hash(content: &str) -> String {
    hex::encode(Sha256::digest(content.as_bytes()))
}

pub fn minimum_audio_bytes(text: &str) -> usize {
    TTS_MIN_AUDIO_BYTES.max(text.trim().chars().count() * TTS_MIN_BYTES_PER_CHAR)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_control_characters_and_blank_lines() {
        assert_eq!(normalize_tts_text("  a\t\tb \r\n\r\n\r\n c\u{7} "), "a b\n\nc");
    }

    #[test]
    fn splits_on_sentence_boundaries_near_target() {
        let content = "One two three four five six seven eight nine ten. Eleven twelve thirteen fourteen. ".repeat(4);
        let chunks = split_tts_content(&content, 30, Some(3000)).unwrap();
        assert!(!chunks.is_empty());
        assert!(chunks.iter().all(|chunk| chunk.text.len() <= 3000 && !chunk.text.is_empty()));
        assert!(chunks.iter().all(|chunk| chunk.text.ends_with('.')));
    }

    #[test]
    fn respects_byte_limit_by_lowering_word_budget() {
        let content = "word ".repeat(200);
        let chunks = split_tts_content(&content, 30, Some(80)).unwrap();
        assert!(chunks.iter().all(|chunk| chunk.text.len() <= 80));
    }

    /// Reads one file through the whole text pipeline and prints what the reader would lose.
    /// `AUDIT_FILE=... cargo test --release audit_pipeline -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn audit_pipeline() {
        let Ok(path) = std::env::var("AUDIT_FILE") else { return };
        let raw = std::fs::read_to_string(path).expect("read");
        let flat = |value: &str| value.split_whitespace().collect::<Vec<_>>().join(" ");
        let spoken: Vec<String> = split_tts_content(&raw, crate::config::CHUNK_WORD_LIMIT, Some(crate::config::MAX_CHUNK_BYTES))
            .unwrap()
            .iter()
            .map(|chunk| chunk.text.clone())
            .collect();
        let text = flat(&normalize_tts_text(&raw));
        println!("chars={} chunks={} text_lossless={}", text.chars().count(), spoken.len(), flat(&spoken.join(" ")) == text);
        for (index, chunk) in spoken.iter().enumerate() {
            let pieces = crate::google_tts::split_text(chunk, crate::config::TTS_FALLBACK_MAX_CHARS);
            let piece_chars: usize = pieces.iter().map(|piece| piece.chars().count()).sum();
            println!(
                "chunk[{index}] chars={} pieces={} piece_chars={} head={:?} tail={:?}",
                chunk.chars().count(),
                pieces.len(),
                piece_chars,
                chunk.chars().take(45).collect::<String>(),
                chunk.chars().rev().take(45).collect::<String>().chars().rev().collect::<String>()
            );
        }
    }

    #[test]
    fn hashes_are_stable_and_voice_specific() {
        assert_eq!(hash_chunk(&Chunk { text: "a".into(), is_isolated: false, replacement: String::new() }).len(), 64);
        assert_ne!(content_hash("edge:a", "x", 1.0), content_hash("edge:b", "x", 1.0));
        assert_ne!(content_hash("edge:a", "x", 1.0), content_hash("edge:a", "x", 1.3));
        assert_eq!(content_hash("edge:a", "x", 1.3), content_hash("edge:a", "x", 1.3));
        assert_eq!(chapter_content_hash("x"), hex::encode(Sha256::digest(b"x")));
    }
}
