mod api;
mod audio;
mod config;
mod db;
mod drm;
mod google_tts;
mod html;
mod import;
mod jobs;
mod logging;
mod text;
mod tts;

use std::io;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

use tokio::net::TcpListener;

use crate::api::AppState;
use crate::config::Config;

#[tokio::main]
async fn main() -> ExitCode {
    let config = Config::from_env();
    logging::init(&config.log_path);
    if std::env::var_os("DB_PASSWORD").is_none() {
        log_line!(
            "DB_PASSWORD is not set. Copy .env.example to .env, put your MySQL password in it, then start again."
        );
        return ExitCode::FAILURE;
    }

    let pool = match db::connect(&config).await {
        Ok(pool) => pool,
        Err(error) => {
            log_line!(
                "Could not connect to MySQL {}:{} (db {}): {}",
                config.db_host,
                config.db_port,
                config.db_name,
                error
            );
            return ExitCode::FAILURE;
        }
    };
    if let Err(error) = db::ensure_schema(&pool).await {
        log_line!("Could not prepare the database tables: {error}");
        return ExitCode::FAILURE;
    }
    if let Err(error) = db::recover_interrupted_jobs(&pool).await {
        log_line!("Could not recover the interrupted jobs: {error}");
    }
    if let Err(error) = db::prune_assembled_chunks(&pool).await {
        log_line!("Could not release the cached chunks of finished chapters: {error}");
    }
    if let Err(error) = db::prune_orphan_audio(&pool).await {
        log_line!("Could not release the audio of deleted chapters: {error}");
    }

    let state = Arc::new(AppState::new(config.clone(), pool));
    state.tts.sync_clock_skew().await;
    if let Err(error) = audio::resolve_ffmpeg(config.ffmpeg.as_deref()) {
        log_line!("Warning: {}", error.0);
    }

    let listener = match bind(&config).await {
        Ok(listener) => listener,
        Err(error) => {
            log_line!("Could not bind {}:{}: {error}", config.host, config.port);
            return ExitCode::FAILURE;
        }
    };
    tokio::spawn(jobs::prefetch_loop(state.clone()));
    log_line!(
        "Audio Story Reader: http://{}:{} | TTS_CONCURRENCY={}",
        config.host,
        config.port,
        config.tts_concurrency
    );

    if let Err(error) = axum::serve(listener, api::router(state)).await {
        log_line!("Server stopped: {error}");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}

async fn bind(config: &Config) -> io::Result<TcpListener> {
    let attempts = if config.wait_for_port { 30 } else { 1 };
    let mut last_error = None;
    for attempt in 0..attempts {
        match TcpListener::bind((config.host.as_str(), config.port)).await {
            Ok(listener) => return Ok(listener),
            Err(error) => {
                last_error = Some(error);
                if attempt + 1 < attempts {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }
            }
        }
    }
    Err(last_error.unwrap_or_else(|| io::Error::other("bind failed")))
}
