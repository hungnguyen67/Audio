use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Multipart, Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use chrono::NaiveDateTime;
use futures_util::{StreamExt, TryStreamExt};
use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use serde_json::{json, Value};
use sqlx::mysql::MySqlPool;
use sqlx::Row;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;
use tokio_util::io::ReaderStream;

use crate::audio::{self, TempDir};
use crate::config::{Config, EDGE_VOICE, MAX_CHUNK_BYTES, MAX_EPUB_UPLOAD_BYTES};
use crate::import;
use crate::jobs;
use crate::log_line;
use crate::tts::Tts;

const QUOTE_SET: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_').remove(b'.').remove(b'~');

pub struct AppState {
    pub cfg: Config,
    pub pool: MySqlPool,
    pub jobs: Mutex<std::collections::HashMap<String, jobs::Job>>,
    pub job_keys: Mutex<std::collections::HashMap<String, String>>,
    pub start_lock: tokio::sync::Mutex<()>,
    pub tts: Tts,
    pub wake: Notify,
}

impl AppState {
    pub fn new(cfg: Config, pool: MySqlPool) -> Self {
        let tts = Tts::new(cfg.tts_concurrency);
        AppState {
            cfg,
            pool,
            jobs: Mutex::new(Default::default()),
            job_keys: Mutex::new(Default::default()),
            start_lock: tokio::sync::Mutex::new(()),
            tts,
            wake: Notify::new(),
        }
    }

    pub fn ffmpeg(&self) -> Result<String, ApiError> {
        audio::resolve_ffmpeg(self.cfg.ffmpeg.as_deref()).map_err(|error| ApiError::internal(error.0))
    }
}

pub struct ApiError {
    pub status: StatusCode,
    pub message: String,
}

impl ApiError {
    pub fn bad_request(message: impl Into<String>) -> Self {
        ApiError { status: StatusCode::BAD_REQUEST, message: message.into() }
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        ApiError { status: StatusCode::NOT_FOUND, message: message.into() }
    }

    pub fn bad_gateway(message: impl Into<String>) -> Self {
        ApiError { status: StatusCode::BAD_GATEWAY, message: message.into() }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        ApiError { status: StatusCode::INTERNAL_SERVER_ERROR, message: message.into() }
    }

    pub fn message_only(status: StatusCode, message: impl Into<String>) -> Self {
        ApiError { status, message: message.into() }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(json!({ "message": self.message }))).into_response()
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        ApiError::internal(format!("MySQL error: {error}"))
    }
}

impl From<std::io::Error> for ApiError {
    fn from(error: std::io::Error) -> Self {
        ApiError::internal(error.to_string())
    }
}

pub fn router(state: Arc<AppState>) -> Router {
    let index = state.cfg.frontend_root.join("index.html");
    let statics = tower_http::services::ServeDir::new(&state.cfg.frontend_root)
        .fallback(tower_http::services::ServeFile::new(index));
    Router::new()
        .route("/favicon.ico", get(no_content))
        .route("/.well-known/appspecific/com.chrome.devtools.json", get(no_content))
        .route("/api/stories", get(list_stories).post(create_story))
        .route("/api/stories/:id", put(update_story).delete(delete_story))
        .route("/api/stories/:id/audio-download", get(download_story_audio).post(download_story_selection))
        .route("/api/runtime-info", get(runtime_info))
        .route("/api/audio-jobs/:id", get(get_audio_job))
        .route("/api/playback-state/:id", get(get_playback_state).put(save_playback_state))
        .route("/api/story-progress/:id", get(get_story_progress).put(save_story_progress))
        .route("/api/audio-chunks/:id", get(stream_chunk))
        .route("/api/audio/:id", get(stream_audio))
        .route("/api/chapters", post(save_chapter))
        .route("/api/chapters/bulk", post(save_chapters_bulk))
        .route("/api/chapters/:id", get(get_chapter).put(update_chapter).delete(delete_chapter))
        .route("/api/chapters/:id/audio-jobs", post(start_audio_job))
        .route("/api/import-chapter", post(import_chapter))
        .route("/api/import-epub", post(import_epub))
        .layer(DefaultBodyLimit::max(MAX_EPUB_UPLOAD_BYTES + 2 * 1024 * 1024))
        .fallback_service(statics)
        .with_state(state)
}

async fn no_content() -> StatusCode {
    StatusCode::NO_CONTENT
}

pub fn normalize_voice(value: Option<&str>) -> Option<String> {
    let voice = value.unwrap_or(EDGE_VOICE).trim();
    let voice = if voice.is_empty() { EDGE_VOICE } else { voice };
    match voice {
        "edge:vi-VN-NamMinhNeural" => Some(EDGE_VOICE.to_string()),
        EDGE_VOICE => Some(EDGE_VOICE.to_string()),
        _ => None,
    }
}

/// The speeds a chapter can be read at, 1.0 being normal.
pub const GENERATE_RATES: [f64; 4] = [1.0, 0.9, 1.15, 1.3];

pub fn normalize_rate(value: Option<&str>) -> Result<f64, ApiError> {
    let Some(raw) = value else { return Ok(1.0) };
    let requested: f64 = raw
        .trim()
        .parse()
        .map_err(|_| ApiError::bad_request("Unsupported reading speed."))?;
    GENERATE_RATES
        .iter()
        .copied()
        .find(|rate| (rate - requested).abs() < 0.005)
        .ok_or_else(|| ApiError::bad_request("Unsupported reading speed. Use 1, 0.9, 1.15 or 1.3."))
}

fn iso(timestamp: NaiveDateTime) -> String {
    timestamp.format("%Y-%m-%dT%H:%M:%S").to_string()
}

async fn read_json(body: Body, limit: usize, invalid: &str) -> Result<Value, ApiError> {
    let bytes = axum::body::to_bytes(body, limit).await.map_err(|_| ApiError::bad_request(invalid))?;
    serde_json::from_slice(&bytes).map_err(|_| ApiError::bad_request(invalid))
}

fn text_field(payload: &Value, key: &str) -> String {
    payload
        .get(key)
        .map(|value| match value {
            Value::String(text) => text.trim().to_string(),
            Value::Null => String::new(),
            other => other.to_string(),
        })
        .unwrap_or_default()
}

fn number_field(payload: &Value, key: &str, default: f64) -> f64 {
    match payload.get(key) {
        Some(Value::Number(number)) => number.as_f64().unwrap_or(default),
        Some(Value::String(text)) => text.trim().parse().unwrap_or(default),
        _ => default,
    }
}

fn int_field(payload: &Value, key: &str, default: i64) -> i64 {
    match payload.get(key) {
        Some(Value::Number(number)) => number.as_i64().or_else(|| number.as_f64().map(|value| value as i64)).unwrap_or(default),
        Some(Value::String(text)) => text.trim().parse().unwrap_or(default),
        _ => default,
    }
}

fn chapter_id_valid(value: &str) -> bool {
    value.len() == 32 && value.chars().all(|ch| ch.is_ascii_hexdigit() && !ch.is_ascii_uppercase())
}

/// Fails with `message` when no row carries that id. The statement stays a literal,
/// so the two call sites per table share one prepared query.
async fn ensure_row(pool: &MySqlPool, statement: &'static str, id: &str, message: &'static str) -> Result<(), ApiError> {
    let row: Option<(String,)> = sqlx::query_as(statement).bind(id).fetch_optional(pool).await?;
    if row.is_none() {
        return Err(ApiError::not_found(message));
    }
    Ok(())
}

// ---------------------------------------------------------------- stories ---

async fn list_stories(State(state): State<Arc<AppState>>) -> Result<Response, ApiError> {
    let rows: Vec<(String, String, String, NaiveDateTime, Option<String>, Option<i64>, Option<String>, Option<NaiveDateTime>, Option<String>)> =
        sqlx::query_as(
            "SELECT s.id, s.title, s.description, CAST(s.created_at AS DATETIME) AS story_created, \
             c.id, c.chapter_number, c.title, CAST(c.created_at AS DATETIME) AS chapter_created, \
             (SELECT ready_audio.id FROM chapter_audios ready_ca \
              JOIN audios ready_audio ON ready_audio.id = ready_ca.audio_id \
              WHERE ready_ca.chapter_id = c.id AND ready_ca.status = 'ready' \
              AND ready_ca.content_hash = SHA2(c.content, 256) \
              ORDER BY ready_ca.updated_at DESC LIMIT 1) AS audio_id \
             FROM stories s LEFT JOIN chapters c ON c.story_id = s.id \
             ORDER BY s.created_at DESC, s.id, c.chapter_number",
        )
        .fetch_all(&state.pool)
        .await?;

    let mut stories: Vec<Value> = Vec::new();
    for row in rows {
        let is_new = stories
            .last()
            .and_then(|story| story.get("id"))
            .and_then(Value::as_str)
            != Some(row.0.as_str());
        if is_new {
            stories.push(json!({
                "id": row.0,
                "title": row.1,
                "description": row.2,
                "created_at": iso(row.3),
                "chapters": [],
            }));
        }
        if let Some(chapter_id) = row.4 {
            let chapter = json!({
                "id": chapter_id,
                "number": row.5,
                "title": row.6,
                "audioCount": if row.8.is_some() { 1 } else { 0 },
                "audioUrl": row.8.map(|audio_id| format!("/api/audio/{audio_id}?download=1")),
                "createdAt": row.7.map(iso),
            });
            if let Some(chapters) = stories.last_mut().and_then(|story| story["chapters"].as_array_mut()) {
                chapters.push(chapter);
            }
        }
    }
    Ok(Json(Value::Array(stories)).into_response())
}

async fn create_story(State(state): State<Arc<AppState>>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 64 * 1024, "Invalid request data.").await?;
    let title = text_field(&payload, "title");
    let description = text_field(&payload, "description");
    if title.is_empty() {
        return Err(ApiError::bad_request("The story title cannot be empty."));
    }
    let story_id = uuid::Uuid::new_v4().simple().to_string();
    sqlx::query("INSERT INTO stories (id, title, description) VALUES (?, ?, ?)")
        .bind(&story_id)
        .bind(&title)
        .bind(&description)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "id": story_id, "title": title, "description": description, "chapters": [] })).into_response())
}

async fn update_story(State(state): State<Arc<AppState>>, Path(story_id): Path<String>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 4096, "Invalid story title.").await?;
    let title = text_field(&payload, "title");
    if title.is_empty() {
        return Err(ApiError::bad_request("The story title cannot be empty."));
    }
    ensure_row(&state.pool, "SELECT id FROM stories WHERE id = ?", &story_id, "Story not found.").await?;
    sqlx::query("UPDATE stories SET title = ? WHERE id = ?")
        .bind(&title)
        .bind(&story_id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "id": story_id, "title": title })).into_response())
}

async fn delete_story(State(state): State<Arc<AppState>>, Path(story_id): Path<String>) -> Result<Response, ApiError> {
    sqlx::query("DELETE FROM audios WHERE chapter_id IN (SELECT id FROM chapters WHERE story_id = ?)")
        .bind(&story_id)
        .execute(&state.pool)
        .await?;
    let deleted = sqlx::query("DELETE FROM stories WHERE id = ?").bind(&story_id).execute(&state.pool).await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::not_found("Story not found."));
    }
    Ok(Json(json!({ "message": "Story and its audio chapters have been deleted." })).into_response())
}

async fn download_story_audio(State(state): State<Arc<AppState>>, Path(story_id): Path<String>) -> Result<Response, ApiError> {
    story_audio(state, story_id, None).await
}

async fn download_story_selection(
    State(state): State<Arc<AppState>>,
    Path(story_id): Path<String>,
    body: Body,
) -> Result<Response, ApiError> {
    let payload = read_json(body, 65536, "Invalid chapter list to merge.").await?;
    let Some(values) = payload.get("chapter_ids").and_then(Value::as_array) else {
        return Err(ApiError::bad_request("Choose between 1 and 1000 valid chapters to merge."));
    };
    if values.is_empty() || values.len() > 1000 {
        return Err(ApiError::bad_request("Choose between 1 and 1000 valid chapters to merge."));
    }
    let mut chapter_ids: Vec<String> = Vec::new();
    for value in values {
        let Some(text) = value.as_str() else {
            return Err(ApiError::bad_request("Choose between 1 and 1000 valid chapters to merge."));
        };
        if !chapter_id_valid(text) {
            return Err(ApiError::bad_request("Choose between 1 and 1000 valid chapters to merge."));
        }
        if !chapter_ids.iter().any(|existing| existing == text) {
            chapter_ids.push(text.to_string());
        }
    }
    story_audio(state, story_id, Some(chapter_ids)).await
}

async fn story_audio(state: Arc<AppState>, story_id: String, chapter_ids: Option<Vec<String>>) -> Result<Response, ApiError> {
    let ffmpeg = state.ffmpeg()?;
    let directory = TempDir::new("audio-story-download-").map_err(|error| ApiError::internal(error.to_string()))?;

    let sql = match &chapter_ids {
        Some(ids) => format!(
            "SELECT c.chapter_number, a.audio_data FROM stories s \
             JOIN chapters c ON c.story_id = s.id \
             JOIN chapter_audios ca ON ca.id = (SELECT ready_ca.id FROM chapter_audios ready_ca \
               WHERE ready_ca.chapter_id = c.id AND ready_ca.status = 'ready' AND ready_ca.audio_id IS NOT NULL \
               AND ready_ca.content_hash = SHA2(c.content, 256) ORDER BY ready_ca.updated_at DESC LIMIT 1) \
             JOIN audios a ON a.id = ca.audio_id \
             WHERE s.id = ? AND c.id IN ({}) ORDER BY c.chapter_number",
            vec!["?"; ids.len()].join(",")
        ),
        None => "SELECT c.chapter_number, a.audio_data FROM stories s \
             JOIN chapters c ON c.story_id = s.id \
             JOIN chapter_audios ca ON ca.id = (SELECT ready_ca.id FROM chapter_audios ready_ca \
               WHERE ready_ca.chapter_id = c.id AND ready_ca.status = 'ready' AND ready_ca.audio_id IS NOT NULL \
               AND ready_ca.content_hash = SHA2(c.content, 256) ORDER BY ready_ca.updated_at DESC LIMIT 1) \
             JOIN audios a ON a.id = ca.audio_id \
             WHERE s.id = ? ORDER BY c.chapter_number"
            .to_string(),
    };

    let mut query = sqlx::query(&sql).bind(&story_id);
    if let Some(ids) = &chapter_ids {
        for id in ids {
            query = query.bind(id);
        }
    }
    let mut rows = query.fetch(&state.pool);
    let mut files: Vec<PathBuf> = Vec::new();
    let mut first_number: Option<i64> = None;
    let mut last_number: Option<i64> = None;
    while let Some(row) = rows.try_next().await? {
        let number: i64 = row.try_get("chapter_number")?;
        let data: Vec<u8> = row.try_get("audio_data")?;
        if first_number.is_none() {
            first_number = Some(number);
        }
        last_number = Some(number);
        let path = directory.path().join(format!("chapter-{:06}.mp3", files.len()));
        tokio::fs::write(&path, data).await?;
        files.push(path);
    }
    drop(rows);

    if files.is_empty() {
        return Err(ApiError::not_found("This story has no successfully generated audio to download."));
    }

    let merged = directory.path().join("chapter-merge.mp3");
    audio::merge_chapter_files(&ffmpeg, directory.path(), &files, &merged)
        .await
        .map_err(|error| {
            log_line!("[audio download] Could not merge the audio of story {story_id}: {}", error.0);
            ApiError::message_only(StatusCode::SERVICE_UNAVAILABLE, error.0)
        })?;

    let range = match (first_number, last_number) {
        (Some(first), Some(last)) if first == last => first.to_string(),
        (Some(first), Some(last)) => format!("{first}-{last}"),
        _ => "0".to_string(),
    };
    let size = tokio::fs::metadata(&merged).await?.len();
    let encoded = utf8_percent_encode(&format!("Chapter {range}.mp3"), QUOTE_SET).to_string();
    let file = tokio::fs::File::open(&merged).await?;
    let stream = ReaderStream::new(file).map(move |chunk| {
        let _keep_alive = &directory;
        chunk
    });
    let body = Body::from_stream(stream);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "audio/mpeg")
        .header(header::CONTENT_LENGTH, size)
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"Chuong_{range}.mp3\"; filename*=UTF-8''{encoded}"),
        )
        .body(body)
        .map_err(|error| ApiError::internal(error.to_string()))
}

async fn runtime_info(State(state): State<Arc<AppState>>) -> Response {
    Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "maxChunkBytes": MAX_CHUNK_BYTES,
        "chunkConcurrency": state.cfg.tts_concurrency,
        "ttsStats": state.tts.stats_json(),
    }))
    .into_response()
}

// --------------------------------------------------------------- chapters ---

async fn get_chapter(State(state): State<Arc<AppState>>, Path(chapter_id): Path<String>) -> Result<Response, ApiError> {
    let chapter: Option<(String, String, i64, String, String)> =
        sqlx::query_as("SELECT id, story_id, chapter_number, title, content FROM chapters WHERE id = ?")
            .bind(&chapter_id)
            .fetch_optional(&state.pool)
            .await?;
    let Some((id, story_id, chapter_number, title, content)) = chapter else {
        return Err(ApiError::not_found("Chapter not found."));
    };
    Ok(Json(json!({
        "id": id,
        "story_id": story_id,
        "chapter_number": chapter_number,
        "title": title,
        "content": content,
    }))
    .into_response())
}

async fn save_chapter(State(state): State<Arc<AppState>>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 10 * 1024 * 1024, "Invalid request data.").await?;
    let story_id = text_field(&payload, "storyId");
    let title = text_field(&payload, "title");
    let content = text_field(&payload, "content");
    let chapter_number = int_field(&payload, "chapterNumber", 0);
    if story_id.is_empty() || title.is_empty() || content.is_empty() || chapter_number < 1 {
        return Err(ApiError::bad_request("Chapter title, content and number are required."));
    }
    let chapter_id = uuid::Uuid::new_v4().simple().to_string();
    sqlx::query("INSERT INTO chapters (id, story_id, chapter_number, title, content) VALUES (?, ?, ?, ?, ?)")
        .bind(&chapter_id)
        .bind(&story_id)
        .bind(chapter_number)
        .bind(&title)
        .bind(&content)
        .execute(&state.pool)
        .await?;
    state.wake.notify_one();
    Ok(Json(json!({
        "id": chapter_id,
        "storyId": story_id,
        "number": chapter_number,
        "title": title,
    }))
    .into_response())
}

async fn save_chapters_bulk(State(state): State<Arc<AppState>>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 10 * 1024 * 1024, "The chapter list is invalid or too large.").await?;
    let story_id = text_field(&payload, "storyId");
    if !chapter_id_valid(&story_id) {
        return Err(ApiError::bad_request("Invalid chapter list: the story id is invalid."));
    }
    let Some(chapters) = payload.get("chapters").and_then(Value::as_array) else {
        return Err(ApiError::bad_request("Invalid chapter list: every save must hold 1 to 100 chapters."));
    };
    if chapters.is_empty() || chapters.len() > 100 {
        return Err(ApiError::bad_request("Invalid chapter list: every save must hold 1 to 100 chapters."));
    }

    let mut rows: Vec<(String, i64, String, String)> = Vec::new();
    let mut seen: Vec<i64> = Vec::new();
    for chapter in chapters {
        let number = chapter.get("chapterNumber").and_then(Value::as_i64).unwrap_or(0);
        let title = text_field(chapter, "title");
        let content = text_field(chapter, "content");
        if number < 1 || seen.contains(&number) || title.is_empty() || title.chars().count() > 160 || content.is_empty() {
            return Err(ApiError::bad_request(
                "Invalid chapter list: chapter number, title or content is invalid.",
            ));
        }
        seen.push(number);
        rows.push((uuid::Uuid::new_v4().simple().to_string(), number, title, content));
    }

    ensure_row(&state.pool, "SELECT id FROM stories WHERE id = ?", &story_id, "Story not found.").await?;

    let placeholders = vec!["(?, ?, ?, ?, ?)"; rows.len()].join(",");
    let statement = format!("INSERT INTO chapters (id, story_id, chapter_number, title, content) VALUES {placeholders}");
    let mut query = sqlx::query(&statement);
    for (id, number, title, content) in &rows {
        query = query.bind(id).bind(&story_id).bind(number).bind(title).bind(content);
    }
    let mut transaction = state.pool.begin().await?;
    query.execute(&mut *transaction).await?;
    transaction.commit().await?;
    state.wake.notify_one();
    Ok(Json(json!({ "saved": rows.len() })).into_response())
}

async fn update_chapter(State(state): State<Arc<AppState>>, Path(chapter_id): Path<String>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 10 * 1024 * 1024, "The request body must be UTF-8.").await?;
    let chapter_number = int_field(&payload, "chapterNumber", 0);
    let title = text_field(&payload, "title");
    let content = text_field(&payload, "content");
    if chapter_number < 1 || title.is_empty() || content.is_empty() {
        return Err(ApiError::bad_request("Chapter number, title and content are required."));
    }
    ensure_row(&state.pool, "SELECT id FROM chapters WHERE id = ?", &chapter_id, "Chapter not found.").await?;
    sqlx::query("UPDATE chapters SET chapter_number = ?, title = ?, content = ? WHERE id = ?")
        .bind(chapter_number)
        .bind(&title)
        .bind(&content)
        .bind(&chapter_id)
        .execute(&state.pool)
        .await?;
    state.wake.notify_one();
    Ok(Json(json!({
        "id": chapter_id,
        "message": "Chapter updated. Its audio will be regenerated from the new content.",
    }))
    .into_response())
}

async fn delete_chapter(State(state): State<Arc<AppState>>, Path(chapter_id): Path<String>) -> Result<Response, ApiError> {
    let audio_ids: Vec<Option<String>> = sqlx::query_as::<_, (Option<String>,)>(
        "SELECT audio_id FROM chapter_audios WHERE chapter_id = ? UNION SELECT id FROM audios WHERE chapter_id = ?",
    )
    .bind(&chapter_id)
    .bind(&chapter_id)
    .fetch_all(&state.pool)
    .await?
    .into_iter()
    .map(|row| row.0)
    .collect();
    let audio_ids: Vec<String> = audio_ids.into_iter().flatten().collect();
    if !audio_ids.is_empty() {
        let placeholders = vec!["?"; audio_ids.len()].join(",");
        let statement = format!("DELETE FROM audios WHERE id IN ({placeholders})");
        let mut query = sqlx::query(&statement);
        for id in &audio_ids {
            query = query.bind(id);
        }
        query.execute(&state.pool).await?;
    }
    let deleted = sqlx::query("DELETE FROM chapters WHERE id = ?").bind(&chapter_id).execute(&state.pool).await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::not_found("Chapter not found."));
    }
    Ok(Json(json!({ "message": "Chapter deleted." })).into_response())
}

// --------------------------------------------------------------- playback ---

async fn get_playback_state(State(state): State<Arc<AppState>>, Path(chapter_id): Path<String>) -> Result<Response, ApiError> {
    let settings: Option<(String, f64, f64)> = sqlx::query_as(
        "SELECT voice, CAST(playback_rate AS DOUBLE), CAST(volume AS DOUBLE) FROM playback_settings WHERE id = 1",
    )
    .fetch_optional(&state.pool)
    .await?;
    let (stored_voice, playback_rate, volume) =
        settings.unwrap_or_else(|| (EDGE_VOICE.to_string(), 1.0, 1.0));
    let voice = match normalize_voice(Some(&stored_voice)) {
        Some(voice) => voice,
        None => {
            sqlx::query("UPDATE playback_settings SET voice = ? WHERE id = 1")
                .bind(EDGE_VOICE)
                .execute(&state.pool)
                .await?;
            log_line!("[playback] The saved voice is no longer supported; switched back to Hoai My.");
            EDGE_VOICE.to_string()
        }
    };
    let progress: Option<(i64, f64)> = sqlx::query_as(
        "SELECT chunk_index, CAST(position_seconds AS DOUBLE) FROM chapter_progress WHERE chapter_id = ?",
    )
    .bind(&chapter_id)
    .fetch_optional(&state.pool)
    .await?;
    let (chunk_index, position_seconds) = progress.unwrap_or((0, 0.0));
    Ok(Json(json!({
        "voice": voice,
        "playbackRate": playback_rate,
        "volume": volume,
        "chunkIndex": chunk_index,
        "positionSeconds": position_seconds,
    }))
    .into_response())
}

async fn save_playback_state(State(state): State<Arc<AppState>>, Path(chapter_id): Path<String>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 64 * 1024, "The request body must be UTF-8.").await?;
    let voice = normalize_voice(payload.get("voice").and_then(Value::as_str))
        .ok_or_else(|| ApiError::bad_request("Invalid playback settings: unsupported voice. Only Hoai My is available."))?;
    let playback_rate = number_field(&payload, "playbackRate", 1.0).clamp(0.75, 3.0);
    let volume = number_field(&payload, "volume", 1.0).clamp(0.0, 1.0);
    let chunk_index = int_field(&payload, "chunkIndex", 0).max(0);
    let position_seconds = number_field(&payload, "positionSeconds", 0.0).max(0.0);

    ensure_row(
        &state.pool,
        "SELECT id FROM chapters WHERE id = ?",
        &chapter_id,
        "Chapter not found, the progress was not saved.",
    )
    .await?;
    sqlx::query(
        "INSERT INTO playback_settings (id, voice, playback_rate, volume) VALUES (1, ?, ?, ?) \
         ON DUPLICATE KEY UPDATE voice = VALUES(voice), playback_rate = VALUES(playback_rate), volume = VALUES(volume)",
    )
    .bind(&voice)
    .bind(playback_rate)
    .bind(volume)
    .execute(&state.pool)
    .await?;
    sqlx::query(
        "INSERT INTO chapter_progress (chapter_id, chunk_index, position_seconds) VALUES (?, ?, ?) \
         ON DUPLICATE KEY UPDATE chunk_index = VALUES(chunk_index), position_seconds = VALUES(position_seconds)",
    )
    .bind(&chapter_id)
    .bind(chunk_index)
    .bind(position_seconds)
    .execute(&state.pool)
    .await?;
    Ok(Json(json!({ "message": "Playback progress saved." })).into_response())
}

async fn get_story_progress(State(state): State<Arc<AppState>>, Path(story_id): Path<String>) -> Result<Response, ApiError> {
    let progress: Option<(Option<String>, i64)> =
        sqlx::query_as("SELECT chapter_id, chapter_number FROM story_progress WHERE story_id = ?")
            .bind(&story_id)
            .fetch_optional(&state.pool)
            .await?;
    let (chapter_id, chapter_number) = progress.unwrap_or((None, 0));
    Ok(Json(json!({ "chapterId": chapter_id, "chapterNumber": chapter_number })).into_response())
}

async fn save_story_progress(State(state): State<Arc<AppState>>, Path(story_id): Path<String>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 64 * 1024, "The request body must be UTF-8.").await?;
    let chapter_id = text_field(&payload, "chapterId");
    let chapter_number = int_field(&payload, "chapterNumber", 0);
    if chapter_id.is_empty() || chapter_number < 1 {
        return Err(ApiError::bad_request("Invalid chapter to play."));
    }
    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT 1 FROM chapters WHERE id = ? AND story_id = ? AND chapter_number = ?")
            .bind(&chapter_id)
            .bind(&story_id)
            .bind(chapter_number)
            .fetch_optional(&state.pool)
            .await?;
    if exists.is_none() {
        return Err(ApiError::not_found("Chapter not found in this story."));
    }
    sqlx::query(
        "INSERT INTO story_progress (story_id, chapter_id, chapter_number) VALUES (?, ?, ?) \
         ON DUPLICATE KEY UPDATE chapter_id = VALUES(chapter_id), chapter_number = VALUES(chapter_number)",
    )
    .bind(&story_id)
    .bind(&chapter_id)
    .bind(chapter_number)
    .execute(&state.pool)
    .await?;
    Ok(Json(json!({ "message": "Currently playing chapter saved." })).into_response())
}

// ------------------------------------------------------------------ audio ---

async fn get_audio_job(State(state): State<Arc<AppState>>, Path(job_id): Path<String>) -> Result<Response, ApiError> {
    jobs::prune(&state);
    let cached = {
        let registry = state.jobs.lock().expect("jobs");
        registry.get(&job_id).cloned()
    };
    if let Some(job) = cached {
        return Ok(Json(job).into_response());
    }
    match jobs::persisted_job(&state, &job_id).await? {
        Some(job) => Ok(Json(job).into_response()),
        None => Ok(Json(json!({ "status": "not_found" })).into_response()),
    }
}

async fn start_audio_job(
    State(state): State<Arc<AppState>>,
    Path(chapter_id): Path<String>,
    axum::extract::Query(query): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> Result<Response, ApiError> {
    let rate = normalize_rate(query.get("rate").map(String::as_str))?;
    jobs::start(state, chapter_id, query.get("voice").cloned(), rate).await
}

async fn stream_chunk(State(state): State<Arc<AppState>>, Path(chunk_id): Path<String>) -> Result<Response, ApiError> {
    let row: Option<(Vec<u8>,)> = sqlx::query_as("SELECT audio_data FROM audio_chunks WHERE id = ?")
        .bind(&chunk_id)
        .fetch_optional(&state.pool)
        .await?;
    let Some((audio,)) = row else {
        return Err(ApiError::message_only(StatusCode::NOT_FOUND, "Audio chunk not found."));
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "audio/mpeg")
        .header(header::CONTENT_LENGTH, audio.len() as u64)
        // A chunk row is overwritten in place when it is re-read, so this URL must be revalidated.
        .header(header::CACHE_CONTROL, "private, max-age=0, must-revalidate")
        .body(Body::from(audio))
        .map_err(|error| ApiError::internal(error.to_string()))
}

async fn stream_audio(
    State(state): State<Arc<AppState>>,
    Path(audio_id): Path<String>,
    headers: HeaderMap,
    uri: axum::http::Uri,
) -> Result<Response, ApiError> {
    // The browser used to keep the first copy of a chapter for a year, so audio that was rendered by
    // an older build never reached the player again. Now the row's hash is the validator: the file is
    // revalidated on every play and a stale copy can never outlive a regenerated one.
    let row: Option<(Vec<u8>, Option<i64>, Option<String>, String)> = sqlx::query_as(
        "SELECT a.audio_data, c.chapter_number, c.title, a.content_hash FROM audios a LEFT JOIN chapters c ON c.id = a.chapter_id WHERE a.id = ?",
    )
    .bind(&audio_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((audio, chapter_number, chapter_title, content_hash)) = row else {
        return Err(ApiError::message_only(StatusCode::NOT_FOUND, "Audio not found."));
    };
    let etag = format!("\"{content_hash}\"");
    if headers.get(header::IF_NONE_MATCH).and_then(|value| value.to_str().ok()) == Some(etag.as_str()) {
        return Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .header(header::ETAG, &etag)
            .body(Body::empty())
            .map_err(|error| ApiError::internal(error.to_string()));
    }
    let download = uri.query().map(|query| query.split('&').any(|pair| pair == "download=1")).unwrap_or(false);

    let total = audio.len();
    let audio = Bytes::from(audio);
    let mut start = 0usize;
    let mut end = total.saturating_sub(1);
    let range_header = headers.get(header::RANGE).and_then(|value| value.to_str().ok()).map(|value| value.to_string());
    if let Some(range) = &range_header {
        if let Some(spec) = range.strip_prefix("bytes=") {
            let first = spec.split(',').next().unwrap_or("");
            let (range_start, range_end) = first.split_once('-').unwrap_or((first, ""));
            if !range_start.trim().is_empty() {
                start = range_start.trim().parse().unwrap_or(0);
            } else if !range_end.trim().is_empty() {
                start = total.saturating_sub(range_end.trim().parse().unwrap_or(0));
            }
            if !range_start.trim().is_empty() && !range_end.trim().is_empty() {
                end = range_end.trim().parse().unwrap_or(0);
            }
            end = end.min(total.saturating_sub(1));
            if start > end || start >= total {
                return Err(ApiError::message_only(
                    StatusCode::RANGE_NOT_SATISFIABLE,
                    "The requested byte range is invalid.",
                ));
            }
        }
    }

    // Slicing Bytes shares the buffer with the row we already read: seeking in the
    // player no longer copies megabytes per request.
    let body = if total == 0 { Bytes::new() } else { audio.slice(start..=end) };
    let mut builder = Response::builder()
        .status(if range_header.is_some() { StatusCode::PARTIAL_CONTENT } else { StatusCode::OK })
        .header(header::CONTENT_TYPE, "audio/mpeg")
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ETAG, &etag)
        .header(header::CACHE_CONTROL, "private, max-age=0, must-revalidate")
        .header(header::CONTENT_LENGTH, body.len() as u64);
    if range_header.is_some() {
        builder = builder.header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total}"));
    }
    if download {
        let title = chapter_title.filter(|value| !value.trim().is_empty()).unwrap_or_else(|| {
            chapter_number.map(|number| format!("chapter-{number}")).unwrap_or_else(|| audio_id.clone())
        });
        let fallback: String = {
            let cleaned: String = title
                .chars()
                .map(|ch| if ch.is_ascii_alphanumeric() || "._-".contains(ch) { ch } else { '_' })
                .collect();
            let trimmed = cleaned.trim_matches(|ch| ch == '_' || ch == '.');
            let name = if trimmed.is_empty() { "chapter" } else { trimmed };
            match chapter_number {
                Some(number) => format!("chapter-{number}-{}.mp3", name.chars().take(60).collect::<String>()),
                None => format!("{audio_id}.mp3"),
            }
        };
        let encoded = utf8_percent_encode(&format!("{title}.mp3"), QUOTE_SET).to_string();
        builder = builder.header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}"),
        );
    } else {
        builder = builder.header(header::CONTENT_DISPOSITION, "inline; filename=\"story.mp3\"");
    }
    builder.body(Body::from(body)).map_err(|error| ApiError::internal(error.to_string()))
}

// --------------------------------------------------------------- importers ---

async fn import_chapter(State(_state): State<Arc<AppState>>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 4096, "Invalid chapter link.").await?;
    if !payload.is_object() {
        return Err(ApiError::bad_request("Invalid request data."));
    }
    let url = text_field(&payload, "url");
    match import::fetch_chapter(&url).await {
        Ok(chapter) => Ok(Json(chapter).into_response()),
        Err(error) => Err(error.into()),
    }
}

async fn import_epub(State(_state): State<Arc<AppState>>, mut multipart: Multipart) -> Result<Response, ApiError> {
    let mut upload: Option<(String, Vec<u8>)> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| ApiError::bad_request("Invalid EPUB upload request."))?
    {
        if field.name() != Some("file") {
            continue;
        }
        let file_name = field.file_name().unwrap_or_default().to_string();
        let data = field
            .bytes()
            .await
            .map_err(|_| ApiError::bad_request("Could not read the uploaded EPUB data."))?;
        upload = Some((file_name, data.to_vec()));
        break;
    }

    let Some((file_name, data)) = upload else {
        return Err(ApiError::bad_request("Please choose an EPUB file."));
    };
    if file_name.is_empty() {
        return Err(ApiError::bad_request("Please choose an EPUB file."));
    }
    if !file_name.to_ascii_lowercase().ends_with(".epub") {
        return Err(ApiError::bad_request("Only files with the .epub extension are supported."));
    }
    if data.is_empty() || data.len() > MAX_EPUB_UPLOAD_BYTES {
        return Err(ApiError::bad_request("The EPUB file is empty or larger than the 50 MB limit."));
    }
    match import::import_epub(&data) {
        Ok(result) => Ok(Json(result).into_response()),
        Err(message) => Err(ApiError::bad_request(message)),
    }
}
