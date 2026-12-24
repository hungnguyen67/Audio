use std::collections::HashSet;
use std::time::Duration;

use sqlx::mysql::{MySqlConnectOptions, MySqlPool, MySqlPoolOptions};
use sqlx::Row;

use crate::config::{Config, AUTO_AUDIO_RETRY_MINUTES};
use crate::log_line;

const PLAYBACK_TABLES: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS playback_settings (\
     id TINYINT UNSIGNED NOT NULL PRIMARY KEY,\
     voice VARCHAR(80) NOT NULL DEFAULT 'edge:vi-VN-HoaiMyNeural',\
     playback_rate DECIMAL(3,2) NOT NULL DEFAULT 1.00,\
     volume DECIMAL(3,2) NOT NULL DEFAULT 1.00,\
     updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)",
    "CREATE TABLE IF NOT EXISTS chapter_progress (\
     chapter_id CHAR(32) NOT NULL PRIMARY KEY,\
     chunk_index INT NOT NULL DEFAULT 0,\
     position_seconds DECIMAL(10,3) NOT NULL DEFAULT 0,\
     updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\
     CONSTRAINT fk_chapter_progress_chapter FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE)",
    "CREATE TABLE IF NOT EXISTS story_progress (\
     story_id CHAR(32) NOT NULL PRIMARY KEY,\
     chapter_id CHAR(32) NOT NULL,\
     chapter_number INT NOT NULL,\
     updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\
     CONSTRAINT fk_story_progress_story FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,\
     CONSTRAINT fk_story_progress_chapter FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE)",
    "INSERT IGNORE INTO playback_settings (id) VALUES (1)",
];

const CHUNK_COLUMNS: &[(&str, &str)] = &[
    ("is_isolated", "BOOLEAN NOT NULL DEFAULT FALSE"),
    ("status", "VARCHAR(16) NOT NULL DEFAULT 'ready'"),
    ("chunk_hash", "CHAR(64) NOT NULL DEFAULT ''"),
    ("error_message", "VARCHAR(500) NULL"),
];

pub async fn connect(cfg: &Config) -> Result<MySqlPool, sqlx::Error> {
    let options = MySqlConnectOptions::new()
        .host(&cfg.db_host)
        .port(cfg.db_port)
        .username(&cfg.db_user)
        .password(&cfg.db_password)
        .database(&cfg.db_name);
    MySqlPoolOptions::new()
        .max_connections((cfg.tts_concurrency as u32).saturating_mul(2).saturating_add(6))
        .acquire_timeout(Duration::from_secs(10))
        .connect_with(options)
        .await
}

pub async fn ensure_schema(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    for statement in PLAYBACK_TABLES {
        sqlx::query(statement).execute(pool).await?;
    }
    let existing = columns(pool, "audio_chunks").await?;
    for (name, definition) in CHUNK_COLUMNS {
        if existing.contains(*name) {
            continue;
        }
        sqlx::query(&format!("ALTER TABLE audio_chunks ADD COLUMN {name} {definition}"))
            .execute(pool)
            .await?;
        log_line!("[db] Added the audio_chunks.{name} column.");
    }
    Ok(())
}

async fn columns(pool: &MySqlPool, table: &str) -> Result<HashSet<String>, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS \
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
    )
    .bind(table)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .filter_map(|row| row.try_get::<String, _>(0).ok())
        .collect())
}

pub async fn recover_interrupted_jobs(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    let statement = format!(
        "UPDATE chapter_audios SET status = 'error', \
         error_message = COALESCE(error_message, ?), \
         updated_at = DATE_SUB(NOW(), INTERVAL {} MINUTE) \
         WHERE status = 'generating'",
        AUTO_AUDIO_RETRY_MINUTES + 1
    );
    let affected = sqlx::query(&statement)
        .bind("Backend restarted before audio generation finished.")
        .execute(pool)
        .await?
        .rows_affected();
    if affected > 0 {
        log_line!(
            "[auto audio] Recovered {} interrupted job(s); they will be queued again and reuse the audio chunks already stored.",
            affected
        );
    }
    Ok(())
}
