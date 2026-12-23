use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;
const BACKUPS: u32 = 3;

static SINK: OnceLock<Mutex<File>> = OnceLock::new();

pub fn init(path: &Path) {
    if let Some(parent) = path.parent() {
        if fs::create_dir_all(parent).is_err() {
            return;
        }
    }
    rotate(path);
    if let Ok(file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = SINK.set(Mutex::new(file));
    }
}

fn rotate(path: &Path) {
    if fs::metadata(path).map(|meta| meta.len()).unwrap_or(0) < MAX_LOG_BYTES {
        return;
    }
    for index in (1..BACKUPS).rev() {
        let from = path.with_extension(format!("log.{index}"));
        let to = path.with_extension(format!("log.{}", index + 1));
        let _ = fs::rename(&from, &to);
    }
    let _ = fs::rename(path, path.with_extension("log.1"));
}

pub fn write(message: &str) {
    if let Some(sink) = SINK.get() {
        if let Ok(mut file) = sink.lock() {
            let _ = writeln!(file, "{} INFO {}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S,%3f"), message);
        }
    }
}

#[macro_export]
macro_rules! log_line {
    ($($arg:tt)*) => {{
        let message = format!($($arg)*);
        println!("{message}");
        $crate::logging::write(&message);
    }};
}
