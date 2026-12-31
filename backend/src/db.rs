use std::collections::HashSet;
use std::time::Duration;

use sqlx::mysql::{MySqlConnectOptions, MySqlPool, MySqlPoolOptions};
use sqlx::Row;

use crate::config::{Config, PREFETCH_RETRY_MINUTES};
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
     position_seconds DECIMAL(10,3) NOT NULL DEFAULT 0,\
     updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\
     CONSTRAINT fk_chapter_progress_chapter FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE)",
    "INSERT IGNORE INTO playback_settings (id) VALUES (1)",
];

const CHUNK_COLUMNS: &[(&str, &str)] = &[
    ("is_isolated", "BOOLEAN NOT NULL DEFAULT FALSE"),
    ("status", "VARCHAR(16) NOT NULL DEFAULT 'ready'"),
    ("chunk_hash", "CHAR(64) NOT NULL DEFAULT ''"),
    ("error_message", "VARCHAR(500) NULL"),
];

/// Reaching the end of a chapter latches this: playing it again from the top rewinds the position,
/// but the chapter stays "listened" in the list.
const PROGRESS_COLUMNS: &[(&str, &str)] = &[("listened", "BOOLEAN NOT NULL DEFAULT FALSE")];

/// The speed the voice is rendered at — not the speed it is played at. Playback is a stretch on the
/// <audio> element in the browser; this one decides what TTS produces, so the cache, the prefetch
/// queue and the "audio ready" flag all have to read the same value or they disagree about which
/// readings exist.
const SETTINGS_COLUMNS: &[(&str, &str)] =
    &[("generate_rate", "DECIMAL(3,2) NOT NULL DEFAULT 1.00")];

/// The reading speed the audio was rendered at; 1.00 is what every older row is.
/// `duration_seconds` is measured once the file is assembled, so lists can show progress bars
/// without every client downloading a chapter header to find its length.
const CHAPTER_AUDIO_COLUMNS: &[(&str, &str)] = &[
    ("rate", "DECIMAL(3,2) NOT NULL DEFAULT 1.00"),
    ("duration_seconds", "DECIMAL(10,3) NULL"),
    // Counted once, when the run starts. Polling a job used to re-split the whole chapter text just
    // to say how many chunks there are.
    ("total_chunks", "INT UNSIGNED NULL"),
];

/// The size of the finished file, so a revalidation answers from a short row instead of loading the
/// blob. `OCTET_LENGTH(audio_data)` made every play read the megabytes behind it.
const AUDIO_COLUMNS: &[(&str, &str)] = &[("audio_bytes", "INT UNSIGNED NULL")];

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
    ensure_columns(pool, "audio_chunks", CHUNK_COLUMNS).await?;
    ensure_columns(pool, "chapter_audios", CHAPTER_AUDIO_COLUMNS).await?;
    ensure_columns(pool, "chapter_progress", PROGRESS_COLUMNS).await?;
    ensure_columns(pool, "playback_settings", SETTINGS_COLUMNS).await?;
    ensure_columns(pool, "audios", AUDIO_COLUMNS).await?;
    ensure_digest_column(pool).await?;
    backfill_audio_bytes(pool).await?;
    ensure_rate_in_cache_key(pool).await?;
    ensure_audio_owned_by_chapter(pool).await
}

/// A chapter's digest is what every list and every cache lookup compares against, so it is computed
/// once on write and stored, instead of hashing the whole text each time the library is read. MySQL
/// keeps a generated column in sync with `content` itself — no write path has to remember it.
async fn ensure_digest_column(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    if columns(pool, "chapters").await?.contains("content_digest") {
        return Ok(());
    }
    sqlx::query(
        "ALTER TABLE chapters ADD COLUMN content_digest CHAR(64) \
         GENERATED ALWAYS AS (SHA2(content, 256)) STORED",
    )
    .execute(pool)
    .await?;
    log_line!("[db] Added the chapters.content_digest column; chapter text is now hashed on write.");
    Ok(())
}

/// Rows written before `audios.audio_bytes` existed get their size measured once here, so the
/// streaming path can always read it without touching the payload.
async fn backfill_audio_bytes(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    let filled = sqlx::query("UPDATE audios SET audio_bytes = OCTET_LENGTH(audio_data) WHERE audio_bytes IS NULL")
        .execute(pool)
        .await?
        .rows_affected();
    if filled > 0 {
        log_line!("[db] Measured the size of {filled} stored chapter audio file(s).");
    }
    Ok(())
}

/// Chunks are a cache, not a record. Once a chapter's MP3 exists they are dead weight — hundreds of
/// megabytes that every story delete then has to drag through InnoDB. Dropping them here also
/// drains a library that was filled by the old background queue.
pub async fn prune_assembled_chunks(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    let dropped = sqlx::query(
        "DELETE audio_chunks FROM audio_chunks \
         JOIN chapter_audios ca ON ca.id = audio_chunks.chapter_audio_id \
         WHERE ca.status = 'ready' AND ca.audio_id IS NOT NULL",
    )
    .execute(pool)
    .await?
    .rows_affected();
    if dropped > 0 {
        log_line!("[db] Dropped {dropped} cached chunk(s) of chapters that already have their MP3.");
    }
    Ok(())
}

/// Rows per delete statement when audio is dropped. One MP3 is ~15 MB off-page in InnoDB, so a batch
/// keeps the transaction, the undo log and the binlog image small enough to commit in milliseconds.
const AUDIO_PURGE_BATCH: usize = 4;

/// Drops stored audio after the chapter or story that owned it is already gone. Deleting megabytes of
/// blobs is the only slow part of a delete, so it happens here, behind the answer the library waits
/// for: a book of two dozen chapters is answered in a moment and its files are gone a few seconds later.
pub async fn purge_audio(pool: &MySqlPool, ids: Vec<String>) {
    for batch in ids.chunks(AUDIO_PURGE_BATCH) {
        let placeholders = vec!["?"; batch.len()].join(",");
        let statement = format!("DELETE FROM audios WHERE id IN ({placeholders})");
        let mut query = sqlx::query(&statement);
        for id in batch {
            query = query.bind(id);
        }
        if let Err(error) = query.execute(pool).await {
            log_line!("[db] Could not drop {} stored audio file(s): {error}", batch.len());
            return;
        }
    }
    if !ids.is_empty() {
        log_line!("[db] Dropped {} stored audio file(s).", ids.len());
    }
}

/// Audio whose chapter is gone: a purge that a restart interrupted, or a file written for a chapter
/// deleted while it was being generated. Small batches again, so a big backlog never lands as one
/// transaction.
pub async fn prune_orphan_audio(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    let mut dropped = 0;
    loop {
        // MySQL takes no placeholder for `LIMIT` and no `LIMIT` in a multi-table delete, so the size
        // of the batch is written into the statement; it is a constant, never user input.
        let statement = format!(
            "DELETE FROM audios WHERE chapter_id IS NOT NULL \
             AND NOT EXISTS (SELECT 1 FROM chapters c WHERE c.id = audios.chapter_id) \
             LIMIT {AUDIO_PURGE_BATCH}"
        );
        let affected = sqlx::query(&statement).execute(pool).await?.rows_affected();
        dropped += affected;
        if affected == 0 {
            break;
        }
    }
    if dropped > 0 {
        log_line!("[db] Dropped {dropped} audio file(s) whose chapter no longer exists.");
    }
    Ok(())
}

/// Every chapter audio keeps its own row. The old unique key on `content_hash` shared one row between
/// chapters with the same text, so deleting either chapter deleted the other's audio too.
async fn ensure_audio_owned_by_chapter(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    let indexes: Vec<(String, i64)> = sqlx::query_as(
        "SELECT INDEX_NAME, MIN(NON_UNIQUE) FROM information_schema.STATISTICS \
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audios' GROUP BY INDEX_NAME",
    )
    .fetch_all(pool)
    .await?;
    if !indexes.iter().any(|(name, unique)| name == "content_hash" && *unique == 0) {
        return Ok(());
    }
    sqlx::query("ALTER TABLE audios DROP INDEX content_hash").execute(pool).await?;
    log_line!("[db] Chapter audio is no longer shared between chapters with the same text.");
    Ok(())
}

/// One chapter can hold several readings of the same text (one per speed), so the
/// cache key has to name the speed too.
async fn ensure_rate_in_cache_key(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    let indexes: Vec<(String,)> = sqlx::query_as(
        "SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS \
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chapter_audios'",
    )
    .fetch_all(pool)
    .await?;
    let names: HashSet<String> = indexes.into_iter().map(|row| row.0).collect();
    if names.contains("unique_chapter_voice_content_v3") {
        return Ok(());
    }
    sqlx::query(
        "ALTER TABLE chapter_audios ADD UNIQUE KEY unique_chapter_voice_content_v3 \
         (chapter_id, voice, content_hash, rate)",
    )
    .execute(pool)
    .await?;
    if names.contains("unique_chapter_voice_content_v2") {
        sqlx::query("ALTER TABLE chapter_audios DROP INDEX unique_chapter_voice_content_v2")
            .execute(pool)
            .await?;
    }
    log_line!("[db] Audio cache keys now include the reading speed.");
    Ok(())
}

async fn ensure_columns(pool: &MySqlPool, table: &str, wanted: &[(&str, &str)]) -> Result<(), sqlx::Error> {
    let existing = columns(pool, table).await?;
    for (name, definition) in wanted {
        if existing.contains(*name) {
            continue;
        }
        sqlx::query(&format!("ALTER TABLE {table} ADD COLUMN {name} {definition}"))
            .execute(pool)
            .await?;
        log_line!("[db] Added the {table}.{name} column.");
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
        PREFETCH_RETRY_MINUTES + 1
    );
    let affected = sqlx::query(&statement)
        .bind("Backend restarted before audio generation finished.")
        .execute(pool)
        .await?
        .rows_affected();
    if affected > 0 {
        log_line!(
            "[prefetch] Recovered {} interrupted job(s); they will be queued again and reuse the audio chunks already stored.",
            affected
        );
    }
    Ok(())
}
