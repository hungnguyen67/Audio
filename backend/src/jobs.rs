use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use futures_util::stream::{self, StreamExt};
use futures_util::TryStreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::api::{normalize_voice, ApiError, AppState};
use crate::audio;
use crate::config::{
    AutoAudio, CHUNK_JOB_RETENTION_SECS, CHUNK_WORD_LIMIT, EDGE_VOICE, GENERATION_LEASE_MINUTES, MAX_CHUNK_BYTES,
    PREFETCH_INTERVAL_SECS, PREFETCH_RETRY_MINUTES, TTS_MAX_ATTEMPTS,
};
use crate::log_line;
use crate::text::{self, Chunk};
use crate::tts::Progress;

/// Stable URL handed to the frontend; kept in one place so the queue, the polling
/// endpoints and the job log cannot drift apart.
pub fn audio_url(audio_id: &str) -> String {
    format!("/api/audio/{audio_id}")
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveChunk {
    pub index: i64,
    pub attempt: u32,
    pub received_bytes: usize,
    pub state: String,
    pub retry_in_seconds: u64,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub status: String,
    pub completed_count: usize,
    pub total_chunks: usize,
    pub active_chunks: Vec<ActiveChunk>,
    pub voice: String,
    /// The reading the job builds; the player divides its speed by it.
    pub rate: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub final_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip)]
    pub finished_at: Option<Instant>,
}

impl Job {
    fn new(voice: String, rate: f64) -> Self {
        Job {
            status: "processing".into(),
            completed_count: 0,
            total_chunks: 0,
            active_chunks: Vec::new(),
            voice,
            rate,
            final_url: None,
            message: None,
            finished_at: None,
        }
    }
}

pub fn prune(state: &AppState) {
    let mut registry = state.jobs.lock().expect("jobs");
    let now = Instant::now();
    registry.retain(|_, job| {
        let expired = matches!(job.status.as_str(), "completed" | "failed")
            && job
                .finished_at
                .map(|at| now.duration_since(at).as_secs() >= CHUNK_JOB_RETENTION_SECS)
                .unwrap_or(true);
        !expired
    });
}

fn update<F: FnOnce(&mut Job)>(state: &AppState, job_id: &str, change: F) {
    if let Ok(mut registry) = state.jobs.lock() {
        if let Some(job) = registry.get_mut(job_id) {
            change(job);
        }
    }
}

pub async fn start(
    state: Arc<AppState>,
    chapter_id: String,
    voice: Option<String>,
    rate: f64,
) -> Result<Response, ApiError> {
    let _guard = state.start_lock.lock().await;
    let voice = normalize_voice(voice.as_deref())
        .ok_or_else(|| ApiError::bad_request("Unsupported voice. Only Hoai My is available."))?;

    let mut transaction = state.pool.begin().await?;
    let chapter: Option<(i64, String, String)> = sqlx::query_as(
        "SELECT chapter_number, title, content FROM chapters WHERE id = ? FOR UPDATE",
    )
    .bind(&chapter_id)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some((chapter_number, chapter_title, content)) = chapter else {
        return Err(ApiError::not_found("Chapter not found."));
    };

    let chapter_hash = text::chapter_content_hash(&content);
    let cache: Option<(String, Option<String>, String, Option<String>, i64)> = sqlx::query_as(
        "SELECT ca.id, ca.audio_id, ca.status, (SELECT content_hash FROM audios WHERE id = ca.audio_id) AS audio_content_hash, \
         CAST((ca.status = 'generating' AND ca.updated_at >= NOW() - INTERVAL 30 MINUTE) AS SIGNED) AS generation_active \
         FROM chapter_audios ca WHERE ca.chapter_id = ? AND ca.voice = ? AND ca.content_hash = ? AND ca.rate = ? FOR UPDATE",
    )
    .bind(&chapter_id)
    .bind(&voice)
    .bind(&chapter_hash)
    .bind(rate)
    .fetch_optional(&mut *transaction)
    .await?;

    let full_hash = text::content_hash(&voice, &content, rate);

    // The stored hash is built from the voice, the text, the pacing and the assembly version, so a
    // matching row already proves the audio is current. Re-walking every chunk row to re-check it
    // meant reading the whole chapter through MySQL on the hottest path there is: pressing play.
    if let Some((_, Some(audio_id), status, audio_content_hash, _)) = cache.clone() {
        if status == "ready" && audio_content_hash.as_deref() == Some(full_hash.as_str()) {
            return Ok(Json(json!({
                "status": "ready",
                "url": audio_url(&audio_id),
                "rate": rate,
            }))
            .into_response());
        }
    }

    let job_key = format!("{chapter_id}:{voice}:{chapter_hash}:{rate}");
    let existing_job = state.job_keys.lock().ok().and_then(|keys| keys.get(&job_key).cloned());
    if let Some(job_id) = existing_job {
        transaction.commit().await?;
        return Ok((
            StatusCode::ACCEPTED,
            Json(json!({ "status": "processing", "jobId": job_id, "rate": rate })),
        )
            .into_response());
    }
    if let Some((cache_id, _, status, _, generation_active)) = cache.clone() {
        if status == "generating" && generation_active != 0 {
            transaction.commit().await?;
            return Ok((
                StatusCode::ACCEPTED,
                Json(json!({ "status": "processing", "jobId": cache_id, "rate": rate })),
            )
                .into_response());
        }
    }

    let cache_id = match cache {
        Some((cache_id, ..)) => {
            sqlx::query("UPDATE chapter_audios SET status = 'generating', error_message = NULL WHERE id = ?")
                .bind(&cache_id)
                .execute(&mut *transaction)
                .await?;
            cache_id
        }
        None => {
            let cache_id = uuid::Uuid::new_v4().simple().to_string();
            sqlx::query(
                "INSERT INTO chapter_audios (id, chapter_id, voice, content_hash, rate, status) VALUES (?, ?, ?, ?, ?, 'generating')",
            )
            .bind(&cache_id)
            .bind(&chapter_id)
            .bind(&voice)
            .bind(&chapter_hash)
            .bind(rate)
            .execute(&mut *transaction)
            .await?;
            cache_id
        }
    };

    // Only a run needs the split: a cache hit returned above without touching the text, and the
    // split itself is a full pass over a whole chapter. The count it yields is stored with the row,
    // so watching the job no longer re-walks the text on every poll.
    let total_chunks = text::split_tts_content(&content, CHUNK_WORD_LIMIT, Some(MAX_CHUNK_BYTES))
        .map_err(ApiError::bad_request)?
        .len() as i64;
    sqlx::query("UPDATE chapter_audios SET total_chunks = ? WHERE id = ?")
        .bind(total_chunks)
        .bind(&cache_id)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;

    prune(&state);
    let job_id = uuid::Uuid::new_v4().simple().to_string();
    {
        if let Ok(mut keys) = state.job_keys.lock() {
            keys.insert(job_key.clone(), job_id.clone());
        }
        if let Ok(mut registry) = state.jobs.lock() {
            registry.insert(job_id.clone(), Job::new(voice.clone(), rate));
        }
    }
    tokio::spawn(run(
        state.clone(),
        job_id.clone(),
        job_key,
        cache_id,
        chapter_id,
        chapter_number,
        chapter_title,
        voice,
        content,
        rate,
    ));
    Ok((
        StatusCode::ACCEPTED,
        Json(json!({ "status": "processing", "jobId": job_id, "rate": rate })),
    )
        .into_response())
}

#[allow(clippy::too_many_arguments)]
async fn run(
    state: Arc<AppState>,
    job_id: String,
    job_key: String,
    cache_id: String,
    chapter_id: String,
    chapter_number: i64,
    chapter_title: String,
    voice: String,
    content: String,
    rate: f64,
) {
    let started = Instant::now();
    let chunks = match text::split_tts_content(&content, CHUNK_WORD_LIMIT, Some(MAX_CHUNK_BYTES)) {
        Ok(chunks) => chunks,
        Err(error) => {
            fail(&state, &job_id, &cache_id, &error).await;
            finish(&state, &job_key);
            return;
        }
    };
    update(&state, &job_id, |job| job.total_chunks = chunks.len());
    let label = chapter_title.split_whitespace().collect::<Vec<_>>().join(" ");
    log_line!(
        "[audio {}] Starting chapter {} \"{}\" ({}): {} characters split into {} chunks.",
        job_id,
        chapter_number,
        label,
        chapter_id,
        content.chars().count(),
        chunks.len()
    );

    let outcome = match generate(&state, &job_id, &cache_id, &chunks, &voice, rate).await {
        Ok(()) => assemble(&state, &cache_id, &chapter_id, &voice, &content, rate).await,
        Err(error) => Err(error),
    };

    // Deleting a chapter or story mid-run cascades the cache row away, so every later chunk write
    // hits the audio_chunks foreign key. That is a deletion, not a failure: drop the job quietly.
    if !cache_alive(&state, &cache_id).await {
        log_line!(
            "[audio {}] Dropped chapter {} \"{}\" ({}): the chapter was deleted, so its audio was discarded.",
            job_id,
            chapter_number,
            label,
            chapter_id
        );
        if let Ok(mut jobs) = state.jobs.lock() {
            jobs.remove(&job_id);
        }
        finish(&state, &job_key);
        return;
    }

    match outcome {
        Ok((audio_id, audio_bytes, dropped_chunks)) => {
            let seconds = started.elapsed().as_secs_f64();
            let characters = content.chars().count();
            log_line!(
                "[audio {}] FINISHED chapter {} \"{}\" ({}).\n  Result: {} characters; {} bytes ({:.2} MiB) of audio.\n  Throughput: {:.2}s total; {:.1} characters/s.\n  Cached chunks released: {}.",
                job_id,
                chapter_number,
                label,
                chapter_id,
                characters,
                audio_bytes,
                audio_bytes as f64 / (1024.0 * 1024.0),
                seconds,
                characters as f64 / seconds.max(f64::MIN_POSITIVE),
                dropped_chunks
            );
            update(&state, &job_id, |job| {
                job.status = "completed".into();
                job.final_url = Some(audio_url(&audio_id));
                job.active_chunks.clear();
                job.finished_at = Some(Instant::now());
            });
        }
        Err(error) => {
            log_line!("[audio {}] FAILED chapter {} \"{}\" ({}): {}", job_id, chapter_number, label, chapter_id, error);
            fail(&state, &job_id, &cache_id, &error).await;
        }
    }
    finish(&state, &job_key);
}

fn finish(state: &AppState, job_key: &str) {
    if let Ok(mut keys) = state.job_keys.lock() {
        keys.remove(job_key);
    }
    state.wake.notify_one();
}

/// The row a job writes chunks into disappears when its chapter or story is deleted mid-run.
async fn cache_alive(state: &AppState, cache_id: &str) -> bool {
    match sqlx::query_scalar::<_, i64>("SELECT 1 FROM chapter_audios WHERE id = ?")
        .bind(cache_id)
        .fetch_optional(&state.pool)
        .await
    {
        Ok(row) => row.is_some(),
        // A read error is not proof that the row is gone, so let the real write error surface.
        Err(_) => true,
    }
}

async fn fail(state: &AppState, job_id: &str, cache_id: &str, message: &str) {
    let truncated: String = message.chars().take(500).collect();
    let _ = sqlx::query("UPDATE chapter_audios SET status = 'error', error_message = ? WHERE id = ?")
        .bind(&truncated)
        .bind(cache_id)
        .execute(&state.pool)
        .await;
    update(state, job_id, |job| {
        job.status = "failed".into();
        job.message = Some(message.to_string());
        job.active_chunks.clear();
        job.finished_at = Some(Instant::now());
    });
}

async fn generate(
    state: &Arc<AppState>,
    job_id: &str,
    cache_id: &str,
    chunks: &[Chunk],
    voice: &str,
    rate: f64,
) -> Result<(), String> {
    let stored: Vec<(String, i64, Option<i64>, i8, String, String)> = sqlx::query_as(
        "SELECT id, chunk_index, OCTET_LENGTH(audio_data), is_isolated, status, chunk_hash \
         FROM audio_chunks WHERE chapter_audio_id = ? ORDER BY chunk_index",
    )
    .bind(cache_id)
    .fetch_all(&state.pool)
    .await
    .map_err(|error| error.to_string())?;

    let hashes: Vec<String> = chunks.iter().map(text::hash_chunk).collect();
    let mut completed_indices: Vec<i64> = Vec::new();
    let mut invalid: Vec<String> = Vec::new();
    for (id, index, audio_bytes, is_isolated, status, chunk_hash) in stored {
        let chunk = usize::try_from(index).ok().and_then(|position| chunks.get(position));
        let Some(chunk) = chunk else {
            invalid.push(id);
            continue;
        };
        let same_content = (is_isolated != 0) == chunk.is_isolated && chunk_hash == hashes[index as usize];
        let valid = same_content
            && status == "ready"
            && audio_bytes
                .map(|bytes| bytes as usize >= text::minimum_audio_bytes(chunk.spoken_text()))
                .unwrap_or(false);
        if valid {
            completed_indices.push(index);
        } else if same_content && status == "error" {
            continue;
        } else {
            invalid.push(id);
        }
    }
    if !invalid.is_empty() {
        let statement = format!(
            "DELETE FROM audio_chunks WHERE id IN ({})",
            vec!["?"; invalid.len()].join(",")
        );
        let mut query = sqlx::query(&statement);
        for id in &invalid {
            query = query.bind(id);
        }
        query.execute(&state.pool).await.map_err(|error| error.to_string())?;
    }

    update(state, job_id, |job| job.completed_count = completed_indices.len());

    let pending: Vec<usize> = (0..chunks.len()).filter(|index| !completed_indices.contains(&(*index as i64))).collect();
    if pending.is_empty() {
        return Ok(());
    }

    let tasks = stream::iter(pending.into_iter().map(|index| {
        let state = state.clone();
        let job_id = job_id.to_string();
        let voice = voice.to_string();
        let spoken = chunks[index].spoken_text().to_string();
        async move { synthesize_one(state, job_id, index, spoken, voice, rate).await }
    }))
    .buffer_unordered(state.cfg.tts_concurrency);
    futures_util::pin_mut!(tasks);

    let mut completed = completed_indices.len();
    let mut failures: Vec<String> = Vec::new();
    while let Some(result) = tasks.next().await {
        let (index, audio, status, error_message) = result;
        store_chunk(
            state,
            cache_id,
            index,
            audio,
            chunks[index].is_isolated,
            &status,
            &hashes[index],
            error_message.clone(),
        )
        .await
        .map_err(|error| error.to_string())?;
        completed += 1;
        update(state, job_id, |job| job.completed_count = completed);
        if status == "error" {
            failures.push(error_message.unwrap_or_default());
        }
    }

    if failures.is_empty() {
        Ok(())
    } else {
        let details = failures.join("; ");
        Err(details.chars().take(500).collect())
    }
}

async fn synthesize_one(
    state: Arc<AppState>,
    job_id: String,
    index: usize,
    text: String,
    voice: String,
    rate: f64,
) -> (usize, Vec<u8>, String, Option<String>) {
    let total = state
        .jobs
        .lock()
        .ok()
        .and_then(|jobs| jobs.get(&job_id).map(|job| job.total_chunks))
        .unwrap_or(0);
    let mut attempt: u32 = 0;
    loop {
        attempt += 1;
        set_active(&state, &job_id, index as i64, attempt, "generating", 0, None);
        let progress: Progress = {
            let state = state.clone();
            let job_id = job_id.clone();
            Arc::new(move |delta: usize| {
                if let Ok(mut jobs) = state.jobs.lock() {
                    if let Some(job) = jobs.get_mut(&job_id) {
                        if let Some(active) = job.active_chunks.iter_mut().find(|chunk| chunk.index == index as i64) {
                            active.received_bytes += delta;
                        }
                    }
                }
            })
        };
        let started = Instant::now();
        match state.tts.synthesize(&text, Some(progress), rate).await {
            Ok(audio) => {
                clear_active(&state, &job_id, index as i64);
                log_line!(
                    "[audio {}] Chunk {}/{} created ({} bytes, {:.2}s, {} retries).",
                    job_id,
                    index + 1,
                    total,
                    audio.len(),
                    started.elapsed().as_secs_f64(),
                    attempt - 1
                );
                let _ = &voice;
                return (index, audio, "ready".into(), None);
            }
            Err(error) => {
                let delay = error.retry_delay_seconds(attempt);
                let final_attempt = attempt >= TTS_MAX_ATTEMPTS;
                let message = error.to_string();
                let short: String = message.chars().take(160).collect();
                set_active(
                    &state,
                    &job_id,
                    index as i64,
                    attempt,
                    if final_attempt { "failed" } else { "retrying" },
                    if final_attempt { 0 } else { delay },
                    Some(short),
                );
                log_line!(
                    "[audio {}] Chunk {}/{} failed (attempt {}/{}, {:.2}s): {}. {}",
                    job_id,
                    index + 1,
                    total,
                    attempt,
                    TTS_MAX_ATTEMPTS,
                    started.elapsed().as_secs_f64(),
                    message,
                    if final_attempt { "Out of attempts." } else { "Retrying." }
                );
                if final_attempt {
                    clear_active(&state, &job_id, index as i64);
                    let detail: String = format!(
                        "Chunk {}/{} (attempt {}/{}), error: {}",
                        index + 1,
                        total,
                        attempt,
                        TTS_MAX_ATTEMPTS,
                        message
                    )
                    .chars()
                    .take(500)
                    .collect();
                    return (index, Vec::new(), "error".into(), Some(detail));
                }
                for seconds_left in (0..delay).rev() {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    set_retry(&state, &job_id, index as i64, seconds_left);
                }
            }
        }
    }
}

fn set_active(
    state: &AppState,
    job_id: &str,
    index: i64,
    attempt: u32,
    job_state: &str,
    retry_in_seconds: u64,
    error: Option<String>,
) {
    if let Ok(mut jobs) = state.jobs.lock() {
        if let Some(job) = jobs.get_mut(job_id) {
            match job.active_chunks.iter_mut().find(|chunk| chunk.index == index) {
                Some(active) => {
                    active.attempt = attempt;
                    active.state = job_state.to_string();
                    active.retry_in_seconds = retry_in_seconds;
                    active.error = error;
                }
                None => job.active_chunks.push(ActiveChunk {
                    index,
                    attempt,
                    received_bytes: 0,
                    state: job_state.to_string(),
                    retry_in_seconds,
                    error,
                }),
            }
        }
    }
}

fn set_retry(state: &AppState, job_id: &str, index: i64, seconds_left: u64) {
    if let Ok(mut jobs) = state.jobs.lock() {
        if let Some(job) = jobs.get_mut(job_id) {
            if let Some(active) = job.active_chunks.iter_mut().find(|chunk| chunk.index == index) {
                active.retry_in_seconds = seconds_left;
            }
        }
    }
}

fn clear_active(state: &AppState, job_id: &str, index: i64) {
    if let Ok(mut jobs) = state.jobs.lock() {
        if let Some(job) = jobs.get_mut(job_id) {
            job.active_chunks.retain(|chunk| chunk.index != index);
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn store_chunk(
    state: &AppState,
    cache_id: &str,
    index: usize,
    audio: Vec<u8>,
    is_isolated: bool,
    status: &str,
    chunk_hash: &str,
    error_message: Option<String>,
) -> Result<(), sqlx::Error> {
    let chunk_id = uuid::Uuid::new_v4().simple().to_string();
    let mut transaction = state.pool.begin().await?;
    sqlx::query(
        "INSERT INTO audio_chunks (id, chapter_audio_id, chunk_index, audio_data, is_isolated, status, chunk_hash, error_message) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE audio_data = VALUES(audio_data), \
         is_isolated = VALUES(is_isolated), status = VALUES(status), chunk_hash = VALUES(chunk_hash), \
         error_message = VALUES(error_message)",
    )
    .bind(&chunk_id)
    .bind(cache_id)
    .bind(index as i64)
    .bind(&audio)
    .bind(is_isolated)
    .bind(status)
    .bind(chunk_hash)
    .bind(&error_message)
    .execute(&mut *transaction)
    .await?;
    sqlx::query("UPDATE chapter_audios SET updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .bind(cache_id)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;
    Ok(())
}

async fn assemble(
    state: &Arc<AppState>,
    cache_id: &str,
    chapter_id: &str,
    voice: &str,
    content: &str,
    rate: f64,
) -> Result<(String, usize, u64), String> {
    let ffmpeg = audio::resolve_ffmpeg(state.cfg.ffmpeg.as_deref()).map_err(|error| error.0)?;
    let directory = audio::TempDir::new("audio-chunks-").map_err(|error| error.to_string())?;
    // Rows are streamed straight to disk, so memory stays at one chunk instead of the whole chapter.
    let mut rows = sqlx::query_as::<_, (Vec<u8>,)>(
        "SELECT audio_data FROM audio_chunks WHERE chapter_audio_id = ? ORDER BY chunk_index",
    )
    .bind(cache_id)
    .fetch(&state.pool);
    let mut sources = Vec::new();
    while let Some(row) = rows.try_next().await.map_err(|error| error.to_string())? {
        let path = audio::write_chunk(directory.path(), sources.len(), &row.0)
            .await
            .map_err(|error| error.0)?;
        sources.push(path);
    }
    let merged = audio::concat_files(&ffmpeg, directory.path(), sources)
        .await
        .map_err(|error| error.0)?;
    let (merged, duration) = merged;

    let audio_hash = text::content_hash(voice, content, rate);
    let audio_bytes = merged.len() as i64;
    let preview: String = content.chars().take(180).collect();
    let title = format!("Audio {voice}");

    let mut transaction = state.pool.begin().await.map_err(|error| error.to_string())?;
    // One chapter audio owns one audio row. Sharing a row between chapters with the same text used to
    // hand out one chapter's audio as another's, and deleting either chapter took both away.
    let own: Option<(Option<String>,)> = sqlx::query_as("SELECT audio_id FROM chapter_audios WHERE id = ?")
        .bind(cache_id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(|error| error.to_string())?;
    let audio_id = match own.and_then(|(audio_id,)| audio_id) {
        Some(audio_id) => {
            sqlx::query("UPDATE audios SET chapter_id = ?, title = ?, preview = ?, content_hash = ?, audio_data = ?, audio_bytes = ? WHERE id = ?")
                .bind(chapter_id)
                .bind(&title)
                .bind(&preview)
                .bind(&audio_hash)
                .bind(&merged)
                .bind(audio_bytes)
                .bind(&audio_id)
                .execute(&mut *transaction)
                .await
                .map_err(|error| error.to_string())?;
            audio_id
        }
        None => {
            let audio_id = uuid::Uuid::new_v4().simple().to_string();
            sqlx::query(
                "INSERT INTO audios (id, chapter_id, title, content_hash, preview, audio_data, audio_bytes) VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&audio_id)
            .bind(chapter_id)
            .bind(&title)
            .bind(&audio_hash)
            .bind(&preview)
            .bind(&merged)
            .bind(audio_bytes)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
            audio_id
        }
    };
    sqlx::query("UPDATE chapter_audios SET status = 'ready', audio_id = ?, duration_seconds = ? WHERE id = ?")
        .bind(&audio_id)
        .bind(duration)
        .bind(cache_id)
        .execute(&mut *transaction)
        .await
        .map_err(|error| error.to_string())?;
    // The MP3 is the finished article; the chunks it was built from are not kept. Same transaction,
    // so a rollback leaves the chunks in place and the retry can reuse them. This is also what keeps
    // a story delete quick: a ready chapter leaves no blobs behind to cascade through.
    let dropped = sqlx::query("DELETE FROM audio_chunks WHERE chapter_audio_id = ?")
        .bind(cache_id)
        .execute(&mut *transaction)
        .await
        .map_err(|error| error.to_string())?
        .rows_affected();
    transaction.commit().await.map_err(|error| error.to_string())?;

    Ok((audio_id, merged.len(), dropped))
}

pub async fn persisted_job(state: &AppState, cache_id: &str) -> Result<Option<Value>, ApiError> {
    // The count was written when the run started; reading it keeps a poll to one short row instead of
    // pulling the chapter text and splitting it again on every tick.
    let cache: Option<(String, Option<String>, String, Option<i64>, f64)> = sqlx::query_as(
        "SELECT status, audio_id, voice, CAST(total_chunks AS SIGNED), CAST(rate AS DOUBLE) FROM chapter_audios WHERE id = ?",
    )
    .bind(cache_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((status, audio_id, voice, stored_total, rate)) = cache else { return Ok(None) };
    let mapped = match status.as_str() {
        "generating" => "processing",
        "ready" => "completed",
        "error" => "failed",
        _ => return Ok(None),
    };
    let total = match stored_total.filter(|value| *value > 0) {
        Some(total) => total,
        None => remember_chunk_count(state, cache_id).await?,
    };
    // A finished chapter keeps no chunk rows any more, so a resumed "completed" job reports the
    // whole file as done instead of counting to zero.
    let completed: i64 = if mapped == "completed" {
        total
    } else {
        sqlx::query_scalar("SELECT COUNT(*) FROM audio_chunks WHERE chapter_audio_id = ?")
            .bind(cache_id)
            .fetch_one(&state.pool)
            .await?
    };
    let mut job = json!({
        "status": mapped,
        "completedCount": completed,
        "totalChunks": total,
        "activeChunks": [],
        "voice": voice,
        "rate": rate,
    });
    if mapped == "completed" {
        if let Some(audio_id) = audio_id {
            job["finalUrl"] = json!(audio_url(&audio_id));
        }
    } else if mapped == "failed" {
        job["message"] = json!("Audio generation failed. Check the backend log for details.");
    }
    Ok(Some(job))
}

/// Counts the chunks of a row written before `total_chunks` existed, and stores the answer so the
/// next poll is a plain read.
async fn remember_chunk_count(state: &AppState, cache_id: &str) -> Result<i64, ApiError> {
    let content: Option<(String,)> = sqlx::query_as(
        "SELECT c.content FROM chapter_audios ca JOIN chapters c ON c.id = ca.chapter_id WHERE ca.id = ?",
    )
    .bind(cache_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((content,)) = content else { return Ok(0) };
    let total = text::split_tts_content(&content, CHUNK_WORD_LIMIT, Some(MAX_CHUNK_BYTES))
        .map(|chunks| chunks.len())
        .unwrap_or(0) as i64;
    if total > 0 {
        let _ = sqlx::query("UPDATE chapter_audios SET total_chunks = ? WHERE id = ?")
            .bind(total)
            .bind(cache_id)
            .execute(&state.pool)
            .await;
    }
    Ok(total)
}

/// How long after the last signal a story still counts as "the one being listened to".
const LISTENING_ANCHOR_TTL: Duration = Duration::from_secs(6 * 3600);

/// Chapters kept behind the listener. Going forward is the point of the queue; this much is only
/// there for a step back to the previous episode.
const PREFETCH_BEHIND: usize = 2;

/// Builds the story the listener is in, one chapter at a time, and nothing else. The old loop walked
/// the whole library and pre-generated every chapter it found, which is what filled the database with
/// chunk blobs and made `DELETE` crawl. Here the work is bounded by one story: no listener, no work.
pub async fn prefetch_loop(state: Arc<AppState>) {
    if state.cfg.auto_audio == AutoAudio::Off {
        log_line!("[prefetch] Background generation is off; a chapter is built when it is opened.");
        return;
    }
    let window = state.cfg.prefetch_chapters;
    let reach = if window == 0 {
        "the whole story".to_string()
    } else {
        format!("{window} chapter(s) ahead of the listener and {PREFETCH_BEHIND} behind")
    };
    log_line!("[prefetch] Building {reach}; idle check every {PREFETCH_INTERVAL_SECS}s.");
    let mut idle_reported = false;
    loop {
        tokio::select! {
            _ = state.wake.notified() => {}
            _ = tokio::time::sleep(Duration::from_secs(PREFETCH_INTERVAL_SECS)) => {}
        }
        // One chapter at a time: the next one is queued after the current job finishes, so prefetch
        // never competes with the chapter the listener is waiting for.
        let has_active = state.job_keys.lock().map(|keys| !keys.is_empty()).unwrap_or(false);
        if has_active {
            continue;
        }
        let anchor = match state.listening.lock() {
            Ok(anchor) => anchor.as_ref().and_then(|anchor| {
                (anchor.at.elapsed() < LISTENING_ANCHOR_TTL).then(|| anchor.chapter_id.clone())
            }),
            Err(_) => None,
        };
        let Some(anchor_chapter_id) = anchor else { continue };
        match next_unbuilt_chapter(&state, &anchor_chapter_id, window).await {
            Ok(Some((chapter_id, number, title, rate))) => {
                match start(state.clone(), chapter_id.clone(), Some(EDGE_VOICE.to_string()), rate).await {
                    Ok(_) => {
                        // A long story is built one chapter per pass, so the anchor has to stay alive
                        // while the work it requested is still going.
                        if let Ok(mut anchor) = state.listening.lock() {
                            if let Some(anchor) = anchor.as_mut() {
                                anchor.at = Instant::now();
                            }
                        }
                        log_line!(
                            "[prefetch] Queued chapter {number} \"{title}\" (ID: {chapter_id}) at {rate}x."
                        );
                        idle_reported = false;
                    }
                    Err(error) => {
                        log_line!("[prefetch] Could not queue chapter {chapter_id}: {}", error.message)
                    }
                }
            }
            Ok(None) => {
                // Said once per idle stretch, so the log shows the queue is caught up rather than dead.
                if !idle_reported {
                    log_line!("[prefetch] Everything within {reach} of the listener is built; waiting for the next step.");
                    idle_reported = true;
                }
            }
            Err(error) => log_line!("[prefetch] Check failed: {}", error.message),
        }
    }
}

/// The nearest chapter of `anchor_chapter_id`'s story that has no finished audio yet: the ones after
/// the anchor first, from the anchor outward, then the couple before it. Editing a chapter changes
/// its text, so its old audio stops counting and it comes back here like any other missing one.
async fn next_unbuilt_chapter(
    state: &AppState,
    anchor_chapter_id: &str,
    window: usize,
) -> Result<Option<(String, i64, String, f64)>, ApiError> {
    // The same reading the player will ask for: rendering ahead at the saved preference while the
    // player plays at the speed-matched one would build files nothing ever opens.
    let rate = crate::api::read_playback_settings(&state.pool).await.map(|settings| settings.render_rate())?;
    // `window` of 0 means the story to its end, so the distance clause is left out entirely.
    // Otherwise the queue leans forward: many chapters ahead, a couple behind for a step back.
    let reach = if window == 0 {
        String::new()
    } else {
        format!(
            "AND c.chapter_number BETWEEN anchor.chapter_number - {PREFETCH_BEHIND} \
             AND anchor.chapter_number + {window} "
        )
    };
    let sql = format!(
        "SELECT c.id, c.chapter_number, c.title \
         FROM chapters anchor JOIN chapters c ON c.story_id = anchor.story_id \
         LEFT JOIN chapter_audios ca ON ca.chapter_id = c.id AND ca.voice = ? AND ca.rate = ? \
           AND ca.content_hash = c.content_digest AND ca.status = 'ready' AND ca.audio_id IS NOT NULL \
         WHERE anchor.id = ? AND ca.id IS NULL \
           {reach}\
           AND NOT EXISTS (SELECT 1 FROM chapter_audios busy WHERE busy.chapter_id = c.id \
             AND busy.voice = ? AND busy.rate = ? AND busy.status = 'generating' \
             AND busy.updated_at >= NOW() - INTERVAL {GENERATION_LEASE_MINUTES} MINUTE) \
           AND NOT EXISTS (SELECT 1 FROM chapter_audios failed_ca WHERE failed_ca.chapter_id = c.id \
             AND failed_ca.voice = ? AND failed_ca.rate = ? AND failed_ca.status = 'error' \
             AND failed_ca.updated_at >= NOW() - INTERVAL {PREFETCH_RETRY_MINUTES} MINUTE) \
         ORDER BY (c.chapter_number < anchor.chapter_number), c.chapter_number LIMIT 1"
    );
    let row = sqlx::query_as::<_, (String, i64, String)>(&sql)
        .bind(EDGE_VOICE)
        .bind(rate)
        .bind(anchor_chapter_id)
        .bind(EDGE_VOICE)
        .bind(rate)
        .bind(EDGE_VOICE)
        .bind(rate)
        .fetch_optional(&state.pool)
        .await?;
    Ok(row.map(|(chapter_id, number, title)| (chapter_id, number, title, rate)))
}
