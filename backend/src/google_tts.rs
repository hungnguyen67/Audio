//! Fallback for Edge TTS.
//!
//! The Edge TTS server (the free `readaloud` endpoint) sometimes stops returning
//! audio for some voices — for example both `vi-VN-HoaiMyNeural` and
//! `vi-VN-NamMinhNeural` are disconnected right after `Path:response` and never
//! send a single audio byte. This module then reads the text through Google
//! Translate (the `translate_tts` endpoint, no API key needed) so a chapter
//! still gets audio instead of failing outright.
//!
//! Google's endpoint caps a request at about 200 characters (longer returns HTTP
//! 400), so the text is split at sentences/words and joined back into a single
//! seamless MP3 stream.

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
    /// `Ok(None)` when disabled with `TTS_FALLBACK=off`.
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
        let blocks = split_text_blocks(text, self.max_chars);
        if blocks.is_empty() {
            return Err("The text is empty, nothing to read with Google TTS.".into());
        }
        let mut blobs = Vec::with_capacity(blocks.len());
        for batch in blocks.chunks(TTS_FALLBACK_BATCH) {
            let results = join_all(batch.iter().map(|(piece, _)| self.fetch(piece))).await;
            for result in results {
                blobs.push(result?);
            }
        }
        if blobs.len() == 1 {
            return Ok(blobs.remove(0));
        }
        join_pieces(&blocks, blobs).await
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
            .map_err(|error| format!("Google TTS request failed: {error}"))?;
        let status = response.status();
        let body = response
            .bytes()
            .await
            .map_err(|error| format!("Could not read the Google TTS response: {error}"))?;
        if !status.is_success() {
            return Err(format!("Google TTS returned HTTP {status} for {} characters.", piece.chars().count()));
        }
        if body.len() < MIN_PIECE_BYTES || !is_mp3(&body) {
            return Err(format!(
                "Google TTS returned data that is not MP3 ({} bytes).",
                body.len()
            ));
        }
        Ok(body.to_vec())
    }
}

fn is_mp3(body: &[u8]) -> bool {
    body.len() > 2 && body[0] == 0xFF && (body[1] & 0xE0) == 0xE0
}

/// Extra silence inserted between two pieces, in seconds.
///
/// Every piece still keeps `LEAD_SILENCE_SECS` at the head and `TAIL_SILENCE_SECS`
/// at the tail, so the total pause after joining is:
/// - end of a paragraph: 0.05 + 0.78 + 0.04 = 0.87 s — the ear needs a longer
///   breath there than at a sentence, or two paragraphs run into each other;
/// - end of a sentence: 0.05 + 0.50 + 0.04 = 0.59 s (≈ 0.24 s at 2x) — an
///   unhurried reading with room to breathe, not the abrupt 0.86 s Google
///   defaults to;
/// - after a comma/semicolon/colon: 0.05 + 0.18 + 0.04 = 0.27 s (≈ 0.11 s at 2x),
///   the small lift that keeps two clauses from running together;
/// - a cut inside a clause (only for clauses longer than the character limit):
///   0 s, so the words run on instead of producing a fake break.
const SENTENCE_GAP_SECS: f64 = 0.50;
const CLAUSE_GAP_SECS: f64 = 0.18;
const PARAGRAPH_GAP_SECS: f64 = 0.78;
const LEAD_SILENCE_SECS: f64 = 0.05;
const TAIL_SILENCE_SECS: f64 = 0.04;
const FADE_IN_SECS: f64 = 0.008;

/// Silence to insert after a piece, decided by its trailing punctuation and by
/// whether the next piece opens a new paragraph.
fn join_gap_secs(piece: &str, ends_paragraph: bool) -> f64 {
    if ends_paragraph {
        return PARAGRAPH_GAP_SECS;
    }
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

/// Joins the pieces with FFmpeg instead of gluing MP3 frames together.
///
/// Two reasons:
/// 1. every Google response opens with ~90 ms of silence and ends with encoder
///    padding, so joining raw bytes drops a gap at *every* seam;
/// 2. Google's end-of-sentence silence is erratic (0.3-0.9 s), so the reading
///    drifts. Here each piece is trimmed at both ends and then given **silence
///    that follows the punctuation** (`join_gap_secs`), which keeps the rhythm
///    steady at any playback speed.
async fn join_pieces(blocks: &[(String, bool)], blobs: Vec<Vec<u8>>) -> Result<Vec<u8>, String> {
    let Some(ffmpeg) = crate::audio::ffmpeg_path() else {
        return Ok(blobs.concat());
    };
    let directory = crate::audio::TempDir::new("google-tts-")
        .map_err(|error| format!("Could not create a temporary directory for Google TTS: {error}"))?;
    let mut inputs = Vec::with_capacity(blobs.len());
    for (index, blob) in blobs.iter().enumerate() {
        let path = directory.path().join(format!("piece-{index:03}.mp3"));
        tokio::fs::write(&path, blob)
            .await
            .map_err(|error| format!("Could not write the Google TTS piece: {error}"))?;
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
        // Trim the silence at both ends of each piece: drop the 90 ms lead and the
        // encoder padding, keeping only a very short edge so no initial consonant
        // is lost and no word gets cut off at the end.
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
            let ends_paragraph = blocks.get(index + 1).is_some_and(|(_, opens)| *opens);
            let gap = join_gap_secs(&blocks[index].0, ends_paragraph);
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

    // The graph grows by ~320 characters per piece, and a dialogue-heavy chunk
    // reaches ~80 pieces: inline it overflows the 32767-character Windows command
    // line (os error 206) and the chapter fails. `-/option` makes FFmpeg read the
    // value from a file, which keeps the command line small at any piece count.
    let script = directory.path().join("graph.txt");
    tokio::fs::write(&script, filter.as_bytes())
        .await
        .map_err(|error| format!("Could not write the Google TTS filter graph: {error}"))?;

    let output = directory.path().join("joined.mp3");
    args.extend([
        "-/filter_complex".into(),
        script.to_string_lossy().into_owned(),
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
    if crate::audio::run_ffmpeg(ffmpeg, &args).await.is_err() {
        // A join that FFmpeg cannot build must not fail the chapter: raw frame concatenation
        // still reads correctly, it only keeps Google's own irregular gaps.
        return Ok(blobs.concat());
    }
    tokio::fs::read(&output)
        .await
        .map_err(|error| format!("Could not read the joined Google TTS audio: {error}"))
}

/// Splits the text into pieces no longer than `max_chars` for Google's endpoint.
///
/// Boundary priority:
/// 1. newline (`\n`) — end of a paragraph;
/// 2. sentence terminator (`.` `!` `?` `…`, including the clusters `...`, `?!`);
/// 3. clause punctuation (`,` `;` `:`);
/// 4. only when the clause itself is still too long, the nearest space.
///
/// No piece therefore ever ends mid-phrase ("washed" | "clean") or mid-word.
/// Every piece is `trim()`-ed and whitespace-collapsed, so no `\n`, tab or double
/// space reaches Google's `q=` — those are exactly the characters that used to
/// insert phantom breaks when the audio was joined.
///
/// Each piece is paired with whether it *opens* a paragraph, which is what tells
/// the join how long the pause after the previous piece should be.
pub fn split_text_blocks(text: &str, max_chars: usize) -> Vec<(String, bool)> {
    let mut units: Vec<(String, bool)> = Vec::new();
    for block in text.split('\n') {
        let mut parts = Vec::new();
        for sentence in split_at_sentence_ends(block) {
            if sentence.chars().count() <= max_chars {
                parts.push(sentence);
            } else {
                for clause in split_at_clause_marks(&sentence) {
                    if clause.chars().count() <= max_chars {
                        parts.push(clause);
                    } else {
                        parts.extend(split_at_whitespace(&clause, max_chars));
                    }
                }
            }
        }
        // Only the first unit of a paragraph is `hard`; the rest may merge into it.
        units.extend(parts.into_iter().enumerate().map(|(index, part)| (part, index == 0)));
    }
    merge_units(units, max_chars)
}

/// The piece texts on their own, for the tests that only care about where the cuts land.
#[cfg(test)]
pub fn split_text(text: &str, max_chars: usize) -> Vec<String> {
    split_text_blocks(text, max_chars).into_iter().map(|(piece, _)| piece).collect()
}

/// Merges the small units back into pieces close to the limit, which means fewer
/// seams and more context for Google to read naturally. A unit flagged `hard`
/// (the start of a paragraph, i.e. right after `\n`) always opens a new piece, so
/// a paragraph boundary is never merged away.
fn merge_units(units: Vec<(String, bool)>, max_chars: usize) -> Vec<(String, bool)> {
    let mut pieces: Vec<(String, bool)> = Vec::new();
    let mut current = String::new();
    let mut opens_paragraph = false;
    let mut size = 0;
    for (unit, hard) in units {
        if unit.is_empty() {
            continue;
        }
        // A piece of bare punctuation (a lone `"`, `!` or `】` sitting on its own line) is spoken
        // as pure silence by Google; after the trims such an input carries no frames at all and
        // `concat` aborts the whole chunk with "Invalid data found". Drop it before it is asked.
        if !unit.chars().any(char::is_alphanumeric) {
            continue;
        }
        let width = unit.chars().count();
        if current.is_empty() {
            size = width;
            current = unit;
            opens_paragraph = hard;
        } else if !hard && size + 1 + width <= max_chars {
            current.push(' ');
            current.push_str(&unit);
            size += 1 + width;
        } else {
            pieces.push((std::mem::take(&mut current), opens_paragraph));
            size = width;
            current = unit;
            opens_paragraph = hard;
        }
    }
    if !current.is_empty() {
        pieces.push((current, opens_paragraph));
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

/// Collects the units that end right after a boundary character, judging each
/// character together with its neighbour.
fn split_after(text: &str, is_boundary: impl Fn(char, Option<char>) -> bool) -> Vec<String> {
    let mut units = Vec::new();
    let mut current = String::new();
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        current.push(character);
        if is_boundary(character, characters.peek().copied()) {
            push_trimmed(&mut units, &mut current);
        }
    }
    push_trimmed(&mut units, &mut current);
    units
}

/// Splits after every sentence terminator while keeping `...`, `?!` and `3.5` whole.
fn split_at_sentence_ends(block: &str) -> Vec<String> {
    let normalized = block.split_whitespace().collect::<Vec<_>>().join(" ");
    let cluster = |next: Option<char>| matches!(next, Some('.' | '!' | '?' | '…'));
    split_after(&normalized, |character, next| match character {
        '.' => !cluster(next) && !next.is_some_and(|value| value.is_ascii_digit()),
        '!' | '?' | '…' => !cluster(next),
        _ => false,
    })
}

/// Splits after clause punctuation, skipping cases such as `12:30`.
fn split_at_clause_marks(sentence: &str) -> Vec<String> {
    split_after(sentence, |character, next| {
        matches!(character, ',' | ';' | ':') && !next.is_some_and(|value| value.is_ascii_digit())
    })
}

/// Splits at the nearest space; only a single word longer than the limit is cut by character.
fn split_at_whitespace(clause: &str, max_chars: usize) -> Vec<String> {
    let mut pieces = Vec::new();
    let mut current = String::new();
    let mut size = 0;
    for word in clause.split_whitespace() {
        let width = word.chars().count();
        if width > max_chars {
            if !current.is_empty() {
                pieces.push(std::mem::take(&mut current));
                size = 0;
            }
            let mut rest = word.chars();
            while let Some(first) = rest.next() {
                pieces.push(std::iter::once(first).chain(rest.by_ref().take(max_chars - 1)).collect());
            }
            continue;
        }
        if !current.is_empty() && size + 1 + width > max_chars {
            pieces.push(std::mem::take(&mut current));
            size = 0;
        }
        if !current.is_empty() {
            current.push(' ');
            size += 1;
        }
        current.push_str(word);
        size += width;
    }
    if !current.is_empty() {
        pieces.push(current);
    }
    pieces
}

#[cfg(test)]
mod tests {
    use super::{join_gap_secs, split_text, split_text_blocks, CLAUSE_GAP_SECS, PARAGRAPH_GAP_SECS, SENTENCE_GAP_SECS};

    #[test]
    fn keeps_pieces_under_the_limit() {
        let text = "The black cat wakes once the sun is up. It stretches! Then it walks out? \
                    Morning in the village is quiet, with only a distant rooster.";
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
        let text = "The air looks washed clean after those muggy days, and in the kitchen the \
                    smell of woodsmoke mingles with fresh banana leaves, warm and strange.";
        let pieces = split_text(text, 45);
        assert!(pieces.iter().all(|piece| piece.chars().count() <= 45));
        assert!(
            pieces.iter().all(|piece| !piece.starts_with("clean") && !piece.ends_with("washed")),
            "a phrase was cut in half: {pieces:?}"
        );
        assert!(
            pieces.iter().any(|piece| piece.ends_with(',')),
            "must cut at the comma instead of chopping words: {pieces:?}"
        );
    }

    #[test]
    fn never_inserts_newlines_or_double_spaces() {
        let text = "Line one has a long sentence, and a colon too: like this.\nLine two\twith a tab.\n\n\
                    Line three   many   spaces.";
        for piece in split_text(text, 190) {
            assert_eq!(piece, piece.trim());
            assert!(!piece.contains('\n') && !piece.contains('\t') && !piece.contains('\r'));
            assert!(!piece.contains("  "), "a double space survived: {piece:?}");
        }
    }

    #[test]
    fn keeps_number_and_interrobang_together() {
        let pieces = split_text("The price is 3.5 million, is that right?! Yes.", 190);
        assert_eq!(pieces.len(), 1, "{pieces:?}");
        assert!(pieces[0].contains("3.5"));
        assert!(pieces[0].contains("?!"));
    }

    #[test]
    fn newline_is_a_hard_break() {
        let pieces = split_text("One short sentence.\nAnother short sentence.", 190);
        assert_eq!(pieces, vec!["One short sentence.".to_string(), "Another short sentence.".to_string()]);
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
        assert_eq!(join_gap_secs("The cat sits on the porch.", false), SENTENCE_GAP_SECS);
        assert_eq!(join_gap_secs("It stretches!\"", false), SENTENCE_GAP_SECS);
        assert_eq!(join_gap_secs("in the kitchen,", false), CLAUSE_GAP_SECS);
        assert_eq!(join_gap_secs("She said:", false), CLAUSE_GAP_SECS);
        assert_eq!(join_gap_secs("as if washed", false), 0.0);
    }

    #[test]
    fn a_paragraph_end_outranks_the_sentence_pause() {
        assert_eq!(join_gap_secs("The cat sits on the porch.", true), PARAGRAPH_GAP_SECS);
        assert_eq!(join_gap_secs("in the kitchen,", true), PARAGRAPH_GAP_SECS);
        assert!(PARAGRAPH_GAP_SECS > SENTENCE_GAP_SECS && SENTENCE_GAP_SECS > CLAUSE_GAP_SECS);
    }

    #[test]
    fn marks_the_piece_that_opens_a_paragraph() {
        let blocks = split_text_blocks("First paragraph here.\nSecond paragraph here.", 190);
        assert_eq!(blocks.len(), 2);
        assert!(!blocks[1].0.is_empty() && blocks[1].1, "the second piece opens a paragraph");
        assert!(blocks[0].1, "the very first piece opens the first paragraph");
        // Two sentences inside one paragraph stay in one piece, so no paragraph flag floats.
        let joined = split_text_blocks("One sentence. Two sentence.", 190);
        assert_eq!(joined.len(), 1);
    }
}
