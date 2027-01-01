use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Multipart, Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use chrono::NaiveDateTime;
use serde_json::{json, Value};
use sqlx::mysql::MySqlPool;
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;

use crate::config::{AutoAudio, Config, EDGE_VOICE, MAX_CHUNK_BYTES, MAX_EPUB_UPLOAD_BYTES};
use crate::db;
use crate::import;
use crate::jobs;
use crate::log_line;
use crate::tts::Tts;

/// The chapter the listener last reported progress on. Prefetch only ever builds audio around
/// this point instead of sweeping the whole library.
pub struct ListeningAnchor {
    pub chapter_id: String,
    pub at: std::time::Instant,
}

pub struct AppState {
    pub cfg: Config,
    pub pool: MySqlPool,
    pub jobs: Mutex<std::collections::HashMap<String, jobs::Job>>,
    pub job_keys: Mutex<std::collections::HashMap<String, String>>,
    pub start_lock: tokio::sync::Mutex<()>,
    pub listening: Mutex<Option<ListeningAnchor>>,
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
            listening: Mutex::new(None),
            tts,
            wake: Notify::new(),
        }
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
        .route("/api/stories/:id/prefetch", post(prefetch_story))
        .route("/api/runtime-info", get(runtime_info))
        .route("/api/audio-jobs/:id", get(get_audio_job))
        .route("/api/playback-state/:id", get(get_playback_state).put(save_playback_state))
.route("/api/playback-settings", put(save_settings))
        .route("/api/audio/:id", get(stream_audio))
        .route("/api/chapters", post(save_chapter))
        .route("/api/chapters/bulk", post(save_chapters_bulk))
        .route("/api/chapters/:id", get(get_chapter).put(update_chapter).delete(delete_chapter))
        .route("/api/chapters/:id/audio-jobs", post(start_audio_job))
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
    (voice == EDGE_VOICE).then(|| EDGE_VOICE.to_string())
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

/// Rounds any number onto the nearest speed a chapter can actually be read at, so a stray value (an
/// old profile, a hand-edited row) can never ask the cache for a reading that will not exist.
pub fn snap_generate_rate(value: f64) -> f64 {
    GENERATE_RATES
        .iter()
        .copied()
        .min_by(|a, b| (a - value).abs().total_cmp(&(b - value).abs()))
        .unwrap_or(1.0)
}

/// How far the browser may stretch a finished file before its time-stretch starts to smear.
pub const MAX_STRETCH: f64 = 1.15;

/// The speed a chapter is really read at for a listener who plays at `playback_rate`.
///
/// The speed slider is a stretch of a finished file, and stretching a 0.9 reading by 1.5 puts half
/// again as much on top of a reading that was already slow: the voice goes woolly and the pauses
/// start to swallow consonants. So the file is rendered as close to the listening speed as the four
/// readings allow, and the browser is left carrying only the remainder (`playback_rate / this`).
/// A reading the listener picked that is faster than that is kept, because listening slower than the
/// file is a stretch the ear forgives.
pub fn render_rate(generate_rate: f64, playback_rate: f64) -> f64 {
    let wanted = playback_rate.clamp(0.75, 3.0) / MAX_STRETCH;
    let fastest = GENERATE_RATES.iter().copied().fold(f64::MIN, f64::max);
    let enough = GENERATE_RATES
        .iter()
        .copied()
        .filter(|rate| *rate >= wanted - 1e-9)
        .min_by(f64::total_cmp)
        .unwrap_or(fastest);
    enough.max(snap_generate_rate(generate_rate))
}

/// The shared settings row, read as one struct because four routes need it.
pub struct PlaybackSettings {
    pub voice: String,
    pub playback_rate: f64,
    pub generate_rate: f64,
}

impl PlaybackSettings {
    /// The reading this listener's current speed should be served from.
    pub fn render_rate(&self) -> f64 {
        render_rate(self.generate_rate, self.playback_rate)
    }
}

pub async fn read_playback_settings(pool: &MySqlPool) -> Result<PlaybackSettings, ApiError> {
    let row: Option<(String, f64, f64)> = sqlx::query_as(
        "SELECT voice, CAST(playback_rate AS DOUBLE), CAST(generate_rate AS DOUBLE) \
         FROM playback_settings WHERE id = 1",
    )
    .fetch_optional(pool)
    .await?;
    Ok(match row {
        Some((voice, playback_rate, generate_rate)) => PlaybackSettings {
            voice: normalize_voice(Some(&voice)).unwrap_or_else(|| EDGE_VOICE.to_string()),
            playback_rate,
            generate_rate: snap_generate_rate(generate_rate),
        },
        None => PlaybackSettings {
            voice: EDGE_VOICE.to_string(),
            playback_rate: 1.0,
            generate_rate: 1.0,
        },
    })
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

/// True when MySQL refused a write because the row it points at does not exist.
fn missing_parent_row(error: &sqlx::Error) -> bool {
    error.as_database_error().map(|failure| failure.is_foreign_key_violation()).unwrap_or(false)
}

// ---------------------------------------------------------------- stories ---

async fn list_stories(State(state): State<Arc<AppState>>) -> Result<Response, ApiError> {
    // Every chapter carries its length and how far it was listened to, so the list can show progress
    // without asking each client to download the audio headers first. The reading in force is the one
    // the player will ask for at this listener's speed, so the list and the player cannot disagree
    // about which chapter has audio.
    let settings = read_playback_settings(&state.pool).await?;
    let rows: Vec<(
        String,
        String,
        String,
        NaiveDateTime,
        Option<String>,
        Option<i64>,
        Option<String>,
        Option<NaiveDateTime>,
        Option<String>,
        Option<f64>,
        Option<f64>,
        Option<bool>,
        Option<NaiveDateTime>,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT s.id, s.title, s.description, CAST(s.created_at AS DATETIME) AS story_created, \
         c.id, c.chapter_number, c.title, CAST(c.created_at AS DATETIME) AS chapter_created, \
         ready.audio_id, CAST(ready.duration_seconds AS DOUBLE) AS duration_seconds, \
         CAST(cp.position_seconds AS DOUBLE) AS position_seconds, \
         cp.listened, CAST(cp.updated_at AS DATETIME) AS progress_updated, latest.status AS audio_state \
         FROM stories s LEFT JOIN chapters c ON c.story_id = s.id \
         CROSS JOIN (SELECT ? AS voice, ? AS rate) cfg \
         LEFT JOIN LATERAL (SELECT state_ca.status FROM chapter_audios state_ca \
          WHERE state_ca.chapter_id = c.id AND state_ca.content_hash = c.content_digest \
          AND state_ca.voice = cfg.voice AND state_ca.rate = cfg.rate \
          ORDER BY state_ca.updated_at DESC LIMIT 1) latest ON TRUE \
         LEFT JOIN LATERAL (SELECT ready_audio.id AS audio_id, ready_ca.duration_seconds AS duration_seconds \
          FROM chapter_audios ready_ca JOIN audios ready_audio ON ready_audio.id = ready_ca.audio_id \
          WHERE ready_ca.chapter_id = c.id AND ready_ca.status = 'ready' \
          AND ready_ca.content_hash = c.content_digest \
          AND ready_ca.voice = cfg.voice AND ready_ca.rate = cfg.rate \
          ORDER BY ready_ca.updated_at DESC LIMIT 1) ready ON TRUE \
         LEFT JOIN chapter_progress cp ON cp.chapter_id = c.id \
         ORDER BY s.created_at DESC, s.id, c.chapter_number",
    )
    .bind(&settings.voice)
    .bind(settings.render_rate())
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
                "audioUrl": row.8.map(|audio_id| format!("/api/audio/{audio_id}")),
                "durationSeconds": row.9,
                "positionSeconds": row.10,
                "listened": row.11.unwrap_or(false),
                // When that position was last written: the list picks the chapter touched last, which
                // is the only answer to "where was I" that survives a restart or another device.
                "progressUpdatedAt": row.12.map(iso),
                "audioState": row.13,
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
    // Collect the files while the chapters still name them, then answer: the chapters are small rows
    // and go at once, while the megabytes of audio leave in the background.
    let audio_ids: Vec<String> = sqlx::query_scalar(
        "SELECT a.id FROM audios a JOIN chapters c ON c.id = a.chapter_id WHERE c.story_id = ?",
    )
    .bind(&story_id)
    .fetch_all(&state.pool)
    .await?;
    let deleted = sqlx::query("DELETE FROM stories WHERE id = ?").bind(&story_id).execute(&state.pool).await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::not_found("Story not found."));
    }
    let pool = state.pool.clone();
    tokio::spawn(async move { db::purge_audio(&pool, audio_ids).await });
    Ok(Json(json!({ "message": "Story and its audio chapters have been deleted." })).into_response())
}

/// Opening a story is the earliest sign of what the listener is about to press play on, so it is
/// what starts the prefetch — waiting for the first autosave would leave that first click as slow as
/// before. The body may name the chapter the bookmark sits on; without it the database decides.
async fn prefetch_story(
    State(state): State<Arc<AppState>>,
    Path(story_id): Path<String>,
    body: Body,
) -> Result<Response, ApiError> {
    if state.cfg.auto_audio == AutoAudio::Off {
        return Ok(Json(json!({ "status": "off" })).into_response());
    }
    ensure_row(&state.pool, "SELECT id FROM stories WHERE id = ?", &story_id, "Story not found.").await?;
    // An empty body is the normal call, so a parse failure only means "no chapterId was offered".
    let payload = read_json(body, 4 * 1024, "Invalid request data.").await.unwrap_or(Value::Null);
    let requested = text_field(&payload, "chapterId");
    let chapter_id: Option<String> = if requested.is_empty() {
        // The chapter a bookmark points at: the first one started but not finished, else the first
        // untouched one, else the first chapter. Listening order, not shelf order.
        sqlx::query_scalar(
            "SELECT c.id FROM chapters c LEFT JOIN chapter_progress p ON p.chapter_id = c.id \
             WHERE c.story_id = ? \
             ORDER BY COALESCE(p.listened, FALSE), (p.position_seconds IS NULL), c.chapter_number LIMIT 1",
        )
        .bind(&story_id)
        .fetch_optional(&state.pool)
        .await?
    } else {
        // Only a chapter that really belongs to this story may move the anchor.
        sqlx::query_scalar("SELECT id FROM chapters WHERE id = ? AND story_id = ?")
            .bind(&requested)
            .bind(&story_id)
            .fetch_optional(&state.pool)
            .await?
    };
    let Some(chapter_id) = chapter_id else {
        return Ok(Json(json!({ "status": "empty" })).into_response());
    };
    match state.listening.lock() {
        Ok(mut anchor) => *anchor = Some(ListeningAnchor { chapter_id: chapter_id.clone(), at: std::time::Instant::now() }),
        Err(_) => return Err(ApiError::internal("The prefetch anchor is unavailable.")),
    }
    state.wake.notify_one();
    Ok(Json(json!({ "status": "queued", "chapterId": chapter_id })).into_response())
}


async fn runtime_info(State(state): State<Arc<AppState>>) -> Response {
    Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "maxChunkBytes": MAX_CHUNK_BYTES,
        "chunkConcurrency": state.cfg.tts_concurrency,
        "prefetchChapters": state.cfg.prefetch_chapters,
        "autoAudio": if state.cfg.auto_audio == AutoAudio::Off { "off" } else { "prefetch" },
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
    // Same order as a story delete: the row that the library and the player read goes first, the audio
    // file behind it leaves once nothing points at it any more.
    let audio_ids: Vec<String> = sqlx::query_scalar("SELECT id FROM audios WHERE chapter_id = ?")
        .bind(&chapter_id)
        .fetch_all(&state.pool)
        .await?;
    let deleted = sqlx::query("DELETE FROM chapters WHERE id = ?").bind(&chapter_id).execute(&state.pool).await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::not_found("Chapter not found."));
    }
    let pool = state.pool.clone();
    tokio::spawn(async move { db::purge_audio(&pool, audio_ids).await });
    Ok(Json(json!({ "message": "Chapter deleted." })).into_response())
}

// --------------------------------------------------------------- playback ---

async fn get_playback_state(State(state): State<Arc<AppState>>, Path(chapter_id): Path<String>) -> Result<Response, ApiError> {
    let settings: Option<(String, f64, f64, f64)> = sqlx::query_as(
        "SELECT voice, CAST(playback_rate AS DOUBLE), CAST(volume AS DOUBLE), \
         CAST(generate_rate AS DOUBLE) FROM playback_settings WHERE id = 1",
    )
    .fetch_optional(&state.pool)
    .await?;
    let (stored_voice, playback_rate, volume, generate_rate) =
        settings.unwrap_or_else(|| (EDGE_VOICE.to_string(), 1.0, 1.0, 1.0));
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
    let progress: Option<(f64,)> = sqlx::query_as(
        "SELECT CAST(position_seconds AS DOUBLE) FROM chapter_progress WHERE chapter_id = ?",
    )
    .bind(&chapter_id)
    .fetch_optional(&state.pool)
    .await?;
    let position_seconds = progress.map(|(position,)| position).unwrap_or(0.0);
    Ok(Json(json!({
        "voice": voice,
        "playbackRate": playback_rate,
        "generateRate": generate_rate,
        // The reading this speed should be served from: the player asks for it and divides the
        // listening speed by it, so the file is stretched by as little as the cache allows.
        "renderRate": render_rate(generate_rate, playback_rate),
        "volume": volume,
        "positionSeconds": position_seconds,
    }))
    .into_response())
}

/// Writes the shared settings without touching any chapter's position. The composer changes the
/// reading speed before a chapter is open, and the prefetch queue has to follow it immediately.
async fn save_settings(State(state): State<Arc<AppState>>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 64 * 1024, "The request body must be UTF-8.").await?;
    write_settings(&state.pool, &payload).await?;
    Ok(Json(json!({ "message": "Settings saved." })).into_response())
}

/// The one place the settings row is written: shared by the chapter autosave and the settings route.
async fn write_settings(pool: &MySqlPool, settings: &Value) -> Result<(), ApiError> {
    let voice = normalize_voice(settings.get("voice").and_then(Value::as_str))
        .ok_or_else(|| ApiError::bad_request("Invalid playback settings: unsupported voice. Only Hoai My is available."))?;
    let playback_rate = number_field(settings, "playbackRate", 1.0).clamp(0.75, 3.0);
    // Absent means "no opinion": an older client that has never heard of the reading speed must not
    // reset the one the composer chose back to 1.0 on every autosave.
    let generate_rate = settings
        .get("generateRate")
        .and_then(Value::as_f64)
        .map(snap_generate_rate);
    let volume = number_field(settings, "volume", 1.0).clamp(0.0, 1.0);
    sqlx::query(
        "INSERT INTO playback_settings (id, voice, playback_rate, generate_rate, volume) \
         VALUES (1, ?, ?, COALESCE(?, 1.00), ?) \
         ON DUPLICATE KEY UPDATE voice = VALUES(voice), playback_rate = VALUES(playback_rate), \
         generate_rate = COALESCE(?, generate_rate), volume = VALUES(volume)",
    )
    .bind(&voice)
    .bind(playback_rate)
    .bind(generate_rate)
    .bind(volume)
    .bind(generate_rate)
    .execute(pool)
    .await?;
    Ok(())
}

async fn save_playback_state(State(state): State<Arc<AppState>>, Path(chapter_id): Path<String>, body: Body) -> Result<Response, ApiError> {
    let payload = read_json(body, 64 * 1024, "The request body must be UTF-8.").await?;
    let position_seconds = number_field(&payload, "positionSeconds", 0.0).max(0.0);

    // The client only sends `settings` when they changed, so a running playback stops rewriting the
    // single settings row on every autosave.
    if let Some(settings) = payload.get("settings") {
        write_settings(&state.pool, settings).await?;
    }

    // Reaching the end latches `listened`; it is never cleared, so replaying a finished chapter
    // rewinds the position without taking the "Listened" mark away. The length is read by the same
    // statement: autosave runs every few seconds, so it is worth one round trip instead of two.
    let written = sqlx::query(
        "INSERT INTO chapter_progress (chapter_id, position_seconds, listened) \
         VALUES (?, ?, COALESCE((SELECT ? >= ready_ca.duration_seconds * 0.98 FROM chapter_audios ready_ca \
          WHERE ready_ca.chapter_id = ? AND ready_ca.status = 'ready' AND ready_ca.duration_seconds > 0 \
          ORDER BY ready_ca.updated_at DESC LIMIT 1), FALSE)) \
         ON DUPLICATE KEY UPDATE position_seconds = VALUES(position_seconds), \
         listened = listened OR VALUES(listened)",
    )
    .bind(&chapter_id)
    .bind(position_seconds)
    .bind(position_seconds)
    .bind(&chapter_id)
    .execute(&state.pool)
    .await;
    // `chapter_progress` points at `chapters`, so a save for a chapter that no longer exists fails
    // here. That is one round trip for the common case instead of a lookup in front of every write.
    if let Err(error) = written {
        return Err(if missing_parent_row(&error) {
            ApiError::not_found("Chapter not found, the progress was not saved.")
        } else {
            ApiError::from(error)
        });
    }
    // Autosave is the only signal saying "someone is listening right here": prefetch follows it.
    // A repeat save of the same chapter only refreshes the timestamp, so the loop is not woken
    // every few seconds for nothing.
    if state.cfg.auto_audio == AutoAudio::Prefetch {
        let moved = match state.listening.lock() {
            Ok(mut anchor) => {
                let moved = anchor.as_ref().map(|current| current.chapter_id != chapter_id).unwrap_or(true);
                *anchor = Some(ListeningAnchor { chapter_id: chapter_id.clone(), at: std::time::Instant::now() });
                moved
            }
            Err(_) => false,
        };
        if moved {
            state.wake.notify_one();
        }
    }
    Ok(Json(json!({ "message": "Playback progress saved." })).into_response())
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
    let requested = normalize_rate(query.get("rate").map(String::as_str))?;
    // The server decides the reading, not the caller: a client that asks for 1.0 while this listener
    // plays at 2x would otherwise book a second copy of the chapter that nothing else reads.
    let saved = read_playback_settings(&state.pool).await?;
    let rate = render_rate(requested.max(saved.generate_rate), saved.playback_rate);
    // A click on "play" also says where the listener is: the rest of that story can be built while
    // this chapter is being spoken, so the next click does not wait for a spinner.
    if state.cfg.auto_audio == AutoAudio::Prefetch {
        if let Ok(mut anchor) = state.listening.lock() {
            let moved = anchor.as_ref().map(|current| current.chapter_id != chapter_id).unwrap_or(true);
            *anchor = Some(ListeningAnchor { chapter_id: chapter_id.clone(), at: std::time::Instant::now() });
            if moved {
                state.wake.notify_one();
            }
        }
    }
    jobs::start(state, chapter_id, query.get("voice").cloned(), rate).await
}

/// Length of an audio row written before `audio_bytes` was stored. The size column is filled at
/// startup, so this only covers rows that arrive without it.
async fn stored_audio_length(state: &Arc<AppState>, audio_id: &str) -> Result<usize, ApiError> {
    let measured: Option<(i64,)> =
        sqlx::query_as("SELECT CAST(OCTET_LENGTH(audio_data) AS SIGNED) FROM audios WHERE id = ?")
            .bind(audio_id)
            .fetch_optional(&state.pool)
            .await?;
    match measured {
        Some((bytes,)) => Ok(bytes.max(0) as usize),
        None => Err(ApiError::message_only(StatusCode::NOT_FOUND, "Audio not found.")),
    }
}

async fn stream_audio(
    State(state): State<Arc<AppState>>,
    Path(audio_id): Path<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    // The browser used to keep the first copy of a chapter for a year, so audio that was rendered by
    // an older build never reached the player again. Now the row's hash is the validator: the file is
    // revalidated on every play and a stale copy can never outlive a regenerated one. Both the
    // validator and the length are short columns, so a revalidation answers without touching the
    // megabytes stored beside them.
    let row: Option<(Option<i64>, String)> = sqlx::query_as(
        "SELECT CAST(audio_bytes AS SIGNED), content_hash FROM audios WHERE id = ?",
    )
    .bind(&audio_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((audio_bytes, content_hash)) = row else {
        return Err(ApiError::message_only(StatusCode::NOT_FOUND, "Audio not found."));
    };
    // Audio written before the size was stored falls back to measuring it once, so an old row still
    // streams.
    let total = match audio_bytes.filter(|bytes| *bytes > 0) {
        Some(bytes) => bytes as usize,
        None => stored_audio_length(&state, &audio_id).await?,
    };
    let etag = format!("\"{content_hash}\"");
    if headers.get(header::IF_NONE_MATCH).and_then(|value| value.to_str().ok()) == Some(etag.as_str()) {
        return Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .header(header::ETAG, &etag)
            .body(Body::empty())
            .map_err(|error| ApiError::internal(error.to_string()));
    }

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

    // Seeking asks for a bounded window: only that window is pulled out of the row, instead of the
    // megabytes around it.
    let body = if total == 0 {
        Bytes::new()
    } else if start == 0 && end + 1 >= total {
        let Some((audio,)) = sqlx::query_as::<_, (Vec<u8>,)>("SELECT audio_data FROM audios WHERE id = ?")
            .bind(&audio_id)
            .fetch_optional(&state.pool)
            .await?
        else {
            return Err(ApiError::message_only(StatusCode::NOT_FOUND, "Audio not found."));
        };
        Bytes::from(audio)
    } else {
        let length = (end - start + 1) as u64;
        let Some((slice,)) =
            sqlx::query_as::<_, (Vec<u8>,)>("SELECT SUBSTRING(audio_data, ?, ?) FROM audios WHERE id = ?")
                .bind(start as u64 + 1)
                .bind(length)
                .bind(&audio_id)
                .fetch_optional(&state.pool)
                .await?
        else {
            return Err(ApiError::message_only(StatusCode::NOT_FOUND, "Audio not found."));
        };
        Bytes::from(slice)
    };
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
    builder.body(Body::from(body)).map_err(|error| ApiError::internal(error.to_string()))
}

// --------------------------------------------------------------- importers ---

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
