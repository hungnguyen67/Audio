use std::env;
use std::path::{Path, PathBuf};

pub const EDGE_VOICE: &str = "edge:vi-VN-HoaiMyNeural";
pub const TRUSTED_CLIENT_TOKEN: &str = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
// Bumped with every change to how chunks are assembled: it is part of the audio cache
// key, so older (wrongly ordered) chapters are regenerated instead of served again.
pub const AUDIO_ASSEMBLY_VERSION: &str = "mp3-punctuation-pauses-v7";

pub const CHUNK_WORD_LIMIT: usize = 30;
pub const MAX_CHUNK_BYTES: usize = 3000;
pub const MAX_EPUB_UPLOAD_BYTES: usize = 50 * 1024 * 1024;

pub const PREFETCH_INTERVAL_SECS: u64 = 60;
pub const PREFETCH_RETRY_MINUTES: i64 = 3;
pub const GENERATION_LEASE_MINUTES: i64 = 30;
pub const CHUNK_JOB_RETENTION_SECS: u64 = 3600;

pub const TTS_MIN_REQUEST_INTERVAL_SECS: f64 = 0.5;
/// Longest silence between two Edge TTS frames; anything longer counts as a hung server.
pub const TTS_RECEIVE_TIMEOUT_SECS: u64 = 20;
pub const TTS_TOTAL_TIMEOUT_SECS: u64 = 180;
pub const TTS_MAX_ATTEMPTS: u32 = 3;
pub const TTS_MIN_AUDIO_BYTES: usize = 2048;
pub const TTS_MIN_BYTES_PER_CHAR: usize = 2;

/// Character limit per Google TTS request (the endpoint returns HTTP 400 above ~200).
pub const TTS_FALLBACK_MAX_CHARS: usize = 190;
/// How many fallback requests run in parallel per batch.
pub const TTS_FALLBACK_BATCH: usize = 4;
/// Consecutive "no audio" answers from Edge TTS before it is suspended.
pub const EDGE_FAILURE_THRESHOLD: u32 = 2;
/// How long Edge TTS stays suspended after consecutive failures (seconds).
pub const EDGE_COOLDOWN_SECS: u64 = 600;

/// Whether audio is built ahead of the click.
///
/// Audio is always built on demand for the chapter that is opened, but that first click then waits
/// for a whole chapter to be spoken. `Prefetch` builds the story the listener is in ahead of time so
/// the click is instant; the rest of the library is still never touched.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum AutoAudio {
    Off,
    Prefetch,
}

#[derive(Clone)]
pub struct Config {
    pub host: String,
    pub auto_audio: AutoAudio,
    /// `0` builds the whole story around the listener; a number limits the look-ahead.
    pub prefetch_chapters: usize,
    pub port: u16,
    pub wait_for_port: bool,
    pub db_host: String,
    pub db_port: u16,
    pub db_user: String,
    pub db_password: String,
    pub db_name: String,
    pub frontend_root: PathBuf,
    pub log_path: PathBuf,
    pub tts_concurrency: usize,
    pub ffmpeg: Option<String>,
}

impl Config {
    pub fn from_env() -> Self {
        let root = project_root();
        let dist = root.join("frontend").join("dist");
        let frontend_root = if dist.is_dir() { dist } else { root.join("frontend") };
        let concurrency = env::var("TTS_CONCURRENCY")
            .ok()
            .and_then(|value| value.trim().parse::<usize>().ok())
            .unwrap_or(5)
            .clamp(1, 10);
        let auto_audio = match env::var("AUTO_AUDIO").unwrap_or_default().trim().to_ascii_lowercase().as_str() {
            "off" | "none" | "0" | "false" | "disabled" => AutoAudio::Off,
            _ => AutoAudio::Prefetch,
        };
        let prefetch_chapters = match auto_audio {
            AutoAudio::Off => 0,
            // Ten chapters ahead of the listener: roughly ten hours of listening stays rendered, so
            // there is never a spinner between chapters, while a 1,200-chapter book is not turned
            // into 30 GB of MP3 nobody has heard. `0` still means the whole story.
            AutoAudio::Prefetch => env::var("AUTO_AUDIO_PREFETCH_CHAPTERS")
                .ok()
                .and_then(|value| value.trim().parse::<usize>().ok())
                .unwrap_or(10)
                .min(200),
        };
        Config {
            host: env::var("HOST").unwrap_or_else(|_| "127.0.0.1".into()),
            auto_audio,
            prefetch_chapters,
            port: env::var("PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(50001),
            wait_for_port: env::var("AUDIO_BACKEND_WAIT_FOR_PORT").ok().as_deref() == Some("1"),
            db_host: env::var("DB_HOST").unwrap_or_else(|_| "127.0.0.1".into()),
            db_port: env::var("DB_PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(3306),
            db_user: env::var("DB_USER").unwrap_or_else(|_| "root".into()),
            // No default: a password baked into the source would be everybody's password.
            // `main` refuses to start until the variable is set, so a clone is never
            // silently talking to a database with the author's credentials.
            db_password: env::var("DB_PASSWORD").unwrap_or_default(),
            db_name: env::var("DB_NAME").unwrap_or_else(|_| "audio_story".into()),
            frontend_root,
            log_path: root.join("backend").join("logs").join("backend.log"),
            tts_concurrency: concurrency,
            ffmpeg: env::var("FFMPEG_PATH").ok().filter(|value| !value.trim().is_empty()),
        }
    }
}

fn project_root() -> PathBuf {
    if let Ok(root) = env::var("AUDIO_ROOT") {
        if !root.trim().is_empty() {
            return PathBuf::from(root);
        }
    }
    let mut current = env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf));
    while let Some(dir) = current {
        if dir.join("frontend").is_dir() {
            return dir;
        }
        current = dir.parent().map(Path::to_path_buf);
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_default()
}
