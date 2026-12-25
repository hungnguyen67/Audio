use futures_util::stream::{self, StreamExt};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use tokio::process::Command;

use crate::log_line;

const FFMPEG_TIMEOUT_SECS: u64 = 1800;
/// Longest pause we let a sentence keep, in seconds (`AUDIO_PAUSE_SECONDS`).
///
/// Google's own joins already set the pacing (`SENTENCE_GAP_SECS` in
/// `google_tts.rs` keeps ~0.45 s between sentences), so this is only a safety net
/// for the ~0.9 s gaps that Edge leaves behind and for any stray long silence.
const DEFAULT_PAUSE_SECONDS: f64 = 0.45;
/// A pause must be at least this much longer than the kept part before it is cut,
/// so only the long sentence gaps are touched and short breaths stay natural.
const PAUSE_HEADROOM_SECONDS: f64 = 0.16;

const EDGE_TRIM: &str = "silenceremove=start_periods=1:start_duration=0.1:start_threshold=-50dB:start_silence=0.05,\
areverse,asetpts=PTS-STARTPTS,silenceremove=start_periods=1:start_duration=0.1:start_threshold=-50dB:start_silence=0.08,\
areverse,asetpts=PTS-STARTPTS";

/// Outer-edge trim plus pause shaping.
///
/// Both engines leave ~0.9 s of silence at every sentence end, which makes the
/// narration sound halting: one second out of four in a chapter was silence.
/// The trailing `silenceremove` clamps every pause longer than
/// `keep + headroom` down to `keep`, so sentences flow at a normal audiobook
/// pace while commas and short breaths are untouched. Only silence is cut:
/// speech samples are preserved.
fn trim_filter() -> &'static str {
    static FILTER: OnceLock<String> = OnceLock::new();
    FILTER.get_or_init(|| {
        let keep = std::env::var("AUDIO_PAUSE_SECONDS")
            .ok()
            .and_then(|value| value.trim().parse::<f64>().ok())
            .filter(|value| value.is_finite())
            .unwrap_or(DEFAULT_PAUSE_SECONDS)
            .clamp(0.0, 0.6);
        let mut filter = EDGE_TRIM.to_string();
        if keep > 0.0 {
            filter.push_str(&format!(
                ",silenceremove=stop_periods=-1:stop_duration={:.2}:stop_threshold=-45dB:stop_silence={:.2}",
                keep + PAUSE_HEADROOM_SECONDS,
                keep
            ));
        }
        filter.push_str(",asetpts=PTS-STARTPTS");
        filter
    })
}

/// FFmpeg is CPU bound, so trimming runs at most on every hardware thread.
fn max_parallel_ffmpeg() -> usize {
    static LIMIT: OnceLock<usize> = OnceLock::new();
    *LIMIT.get_or_init(|| {
        std::thread::available_parallelism()
            .map(|threads| threads.get())
            .unwrap_or(4)
            .clamp(2, 16)
    })
}

#[derive(Debug)]
pub struct AudioError(pub String);

impl std::fmt::Display for AudioError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}", self.0)
    }
}

impl From<std::io::Error> for AudioError {
    fn from(error: std::io::Error) -> Self {
        AudioError(error.to_string())
    }
}

pub struct TempDir {
    path: PathBuf,
}

impl TempDir {
    pub fn new(prefix: &str) -> std::io::Result<Self> {
        let path = std::env::temp_dir().join(format!("{prefix}{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&path)?;
        Ok(TempDir { path })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

pub async fn run_ffmpeg(ffmpeg: &str, args: &[String]) -> Result<(), AudioError> {
    let output = Command::new(ffmpeg)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        // A download that is discarded (page left, story reset) drops this
        // future; without kill-on-drop FFmpeg would keep merging in the
        // background and hold the temp files.
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(std::time::Duration::from_secs(FFMPEG_TIMEOUT_SECS), output)
        .await
        .map_err(|_| AudioError("Timed out while merging the audio.".into()))?
        .map_err(|error| AudioError(format!("Could not run FFmpeg: {error}")))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stderr = stderr.trim();
    let details: String = stderr.chars().skip(stderr.chars().count().saturating_sub(1000)).collect();
    Err(AudioError(if details.is_empty() {
        "FFmpeg could not merge the audio chapters.".into()
    } else {
        details
    }))
}

/// Plays the audio at `rate` without changing its pitch.
///
/// Only the Google fallback needs this: Edge bakes the reading speed into its
/// own synthesis, Google always answers at its normal pace.
pub async fn change_tempo(ffmpeg: &str, input: &[u8], rate: f64) -> Result<Vec<u8>, AudioError> {
    let directory = TempDir::new("tempo-")?;
    let source = directory.path().join("in.mp3");
    let target = directory.path().join("out.mp3");
    tokio::fs::write(&source, input).await?;
    let filter = format!("atempo={:.3}", rate.clamp(0.5, 2.0));
    let mut args = arguments(&["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i"]);
    args.push(source.to_string_lossy().into_owned());
    args.extend(arguments(&[
        "-map", "0:a:0", "-af", &filter, "-vn", "-c:a", "libmp3lame", "-b:a", "64k", "-ar", "24000", "-ac", "1",
        "-map_metadata", "-1",
    ]));
    args.push(target.to_string_lossy().into_owned());
    run_ffmpeg(ffmpeg, &args).await?;
    Ok(tokio::fs::read(&target).await?)
}

fn arguments(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| item.to_string()).collect()
}

async fn trim_chunk(ffmpeg: &str, source: &Path, target: &Path) -> Result<(), AudioError> {
    let mut args = arguments(&["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i"]);
    args.push(source.to_string_lossy().into_owned());
    // Encode straight to MP3 with the final parameters so the join below can stream-copy.
    // Xing/ID3 headers are suppressed: they would land in the middle of the joined file.
    args.extend(arguments(&[
        "-map", "0:a:0", "-af", trim_filter(), "-vn", "-c:a", "libmp3lame", "-b:a", "64k", "-ar", "24000", "-ac", "1",
        "-write_xing", "0", "-id3v2_version", "0",
    ]));
    args.push(target.to_string_lossy().into_owned());
    run_ffmpeg(ffmpeg, &args).await?;
    if std::fs::metadata(target).map(|meta| meta.len()).unwrap_or(0) == 0 {
        return Err(AudioError("FFmpeg did not produce the processed audio chunk.".into()));
    }
    Ok(())
}

async fn write_playlist(path: &Path, files: &[PathBuf]) -> Result<(), AudioError> {
    let mut content = String::new();
    for file in files {
        let name = file.file_name().and_then(|value| value.to_str()).unwrap_or_default();
        content.push_str(&format!("file '{name}'\n"));
    }
    tokio::fs::write(path, content).await.map_err(AudioError::from)
}

/// Writes one raw chunk to disk so assembly never holds a whole chapter in memory.
pub async fn write_chunk(directory: &Path, index: usize, audio: &[u8]) -> Result<PathBuf, AudioError> {
    let path = directory.join(format!("chunk-{index:06}.mp3"));
    tokio::fs::write(&path, audio).await?;
    Ok(path)
}

/// Trims the silence around every chunk, then joins the results without re-encoding.
/// Returns the joined file together with its measured playing time.
pub async fn concat_files(ffmpeg: &str, directory: &Path, sources: Vec<PathBuf>) -> Result<(Vec<u8>, Option<f64>), AudioError> {
    if sources.is_empty() {
        return Err(AudioError("There are no audio chunks to join.".into()));
    }

    let trim_started = std::time::Instant::now();
    let trims: Vec<_> = sources
        .iter()
        .enumerate()
        .map(|(index, source)| {
            let target = directory.join(format!("trimmed-{index:06}.mp3"));
            let ffmpeg = ffmpeg.to_string();
            let source = source.clone();
            async move { trim_chunk(&ffmpeg, &source, &target).await.map(|_| target) }
        })
        .collect();
    let trimmed: Vec<PathBuf> = stream::iter(trims)
        // `buffered` keeps the source order: `buffer_unordered` returned the chunks in
        // completion order, so the playlist started with whichever chunk finished
        // trimming first and the chapter played its middle sections first.
        .buffered(max_parallel_ffmpeg().min(sources.len()))
        .collect::<Vec<Result<PathBuf, AudioError>>>()
        .await
        .into_iter()
        .collect::<Result<Vec<_>, _>>()?;
    let trim_seconds = trim_started.elapsed().as_secs_f64();

    let join_started = std::time::Instant::now();
    let playlist = directory.join("chunks.txt");
    write_playlist(&playlist, &trimmed).await?;
    let output = directory.join("chapter.mp3");
    let mut args = arguments(&["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "concat", "-safe", "0", "-i"]);
    args.push(playlist.to_string_lossy().into_owned());
    args.extend(arguments(&[
        "-map", "0:a:0", "-vn", "-c:a", "copy", "-write_xing", "1",
    ]));
    args.push(output.to_string_lossy().into_owned());
    run_ffmpeg(ffmpeg, &args).await?;
    let audio = tokio::fs::read(&output).await?;
    if audio.is_empty() {
        return Err(AudioError("FFmpeg did not produce the joined audio.".into()));
    }
    let duration = probe_duration(ffmpeg, &output).await;
    log_line!(
        "[audio] Processed {} chunks: silence trim {:.2}s, join (stream copy) {:.2}s, length {}.",
        trimmed.len(),
        trim_seconds,
        join_started.elapsed().as_secs_f64(),
        duration.map(|seconds| format!("{seconds:.3}s")).unwrap_or_else(|| "unmeasured".into())
    );
    Ok((audio, duration))
}

/// Concatenates whole chapter files into one download without re-encoding, so the
/// download plays at the same speed and with the same quality as the chapter itself.
pub async fn merge_chapter_files(ffmpeg: &str, directory: &Path, chapters: &[PathBuf], output: &Path) -> Result<(), AudioError> {
    if chapters.is_empty() {
        return Err(AudioError("This story has no successfully generated audio to download.".into()));
    }
    let playlist = directory.join("chapters.txt");
    write_playlist(&playlist, chapters).await?;
    let mut args = arguments(&["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "concat", "-safe", "0", "-i"]);
    args.push(playlist.to_string_lossy().into_owned());
    args.extend(arguments(&["-map", "0:a:0", "-vn", "-c:a", "copy", "-write_xing", "1"]));
    args.push(output.to_string_lossy().into_owned());
    run_ffmpeg(ffmpeg, &args).await?;
    if std::fs::metadata(output).map(|meta| meta.len()).unwrap_or(0) == 0 {
        return Err(AudioError("FFmpeg did not produce the merged audio file.".into()));
    }
    Ok(())
}

pub fn resolve_ffmpeg(configured: Option<&str>) -> Result<String, AudioError> {
    if let Some(path) = configured {
        let _ = FFMPEG.set(path.to_string());
        return Ok(path.to_string());
    }
    let found = std::env::var_os("PATH")
        .map(|paths| {
            std::env::split_paths(&paths)
                .map(|dir| dir.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" }))
                .find(|candidate| candidate.is_file())
        })
        .flatten();
    match found {
        Some(path) => {
            let path = path.to_string_lossy().into_owned();
            let _ = FFMPEG.set(path.clone());
            Ok(path)
        }
        None => {
            log_line!("[audio] FFmpeg was not found on PATH; install FFmpeg or set FFMPEG_PATH.");
            Err(AudioError(
                "FFmpeg is required to join the audio chunks. Install FFmpeg or configure FFMPEG_PATH.".into(),
            ))
        }
    }
}

static FFMPEG: OnceLock<String> = OnceLock::new();

/// FFmpeg resolved at startup, for callers outside the assembly pipeline.
pub fn ffmpeg_path() -> Option<&'static str> {
    FFMPEG.get().map(String::as_str)
}

/// Playing time of a finished chapter, read from the joined file by the ffprobe that ships next to
/// ffmpeg. A missing ffprobe is not an error: the row simply keeps no length and the client falls
/// back to asking the audio element.
pub async fn probe_duration(ffmpeg: &str, path: &Path) -> Option<f64> {
    let sibling = Path::new(ffmpeg).with_file_name(if cfg!(windows) { "ffprobe.exe" } else { "ffprobe" });
    let probe = if sibling.is_file() {
        sibling.to_string_lossy().into_owned()
    } else {
        if cfg!(windows) { "ffprobe.exe".to_string() } else { "ffprobe".to_string() }
    };
    let output = Command::new(probe)
        .args(["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0"])
        .arg(path)
        .stdin(Stdio::null())
        .output()
        .await
        .ok()?;
    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|seconds| seconds.is_finite() && *seconds > 0.0)
}
