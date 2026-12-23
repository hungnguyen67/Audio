use percent_encoding::percent_decode_str;
use regex::Regex;
use serde_json::{json, Value};
use std::io::{Cursor, Read};
use std::sync::OnceLock;

use crate::html::{self, Sink, Tree};

const CHAPTER_URL_PATTERN: &str = r"^/truyen/[^/]+/chuong-(\d+)/?$";
const TRUYENH_TOP_CHAPTER_PATH: &str = r"^/[^/]+/chuong-(\d+)(?:-[^/]*)?\.html$";
const METRUYENCHUVN_CHAPTER_PATH: &str = r"^/[^/]+/chuong-(\d+)(?:-[^/]*)?(?:\.html)?$";
const MAX_CHAPTER_PAGE_BYTES: usize = 5 * 1024 * 1024;
const MAX_EPUB_ENTRIES: usize = 2000;
const MAX_EPUB_UNCOMPRESSED_BYTES: u64 = 100 * 1024 * 1024;
const CHAPTER_PAGE_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const TRUYEN_H_HOSTS: &[&str] = &["truyen-h.com", "www.truyen-h.com"];
const METRUYENCHU_HOSTS: &[&str] = &["metruyenchu.co", "www.metruyenchu.co"];
const METRUYENCHUVN_HOSTS: &[&str] = &["metruyenchu.com.vn", "www.metruyenchu.com.vn"];
const TRUYENH_TOP_HOSTS: &[&str] = &["truyenh.top", "www.truyenh.top"];

const BLOCK_TAGS: &[&str] = &[
    "address", "article", "blockquote", "br", "dd", "div", "dl", "dt", "h1", "h2", "h3", "h4", "h5", "h6", "hr",
    "li", "ol", "p", "pre", "section", "table", "td", "th", "tr", "ul",
];
const SKIP_TAGS: &[&str] = &["script", "style", "noscript", "svg"];

#[derive(Debug)]
pub enum ImportError {
    Invalid(String),
    NotFound(String),
    Upstream(String),
}

impl From<ImportError> for crate::api::ApiError {
    fn from(error: ImportError) -> Self {
        match error {
            ImportError::Invalid(message) => crate::api::ApiError::bad_request(message),
            ImportError::NotFound(message) => crate::api::ApiError::not_found(message),
            ImportError::Upstream(message) => crate::api::ApiError::bad_gateway(message),
        }
    }
}

fn regex(pattern: &str) -> Regex {
    Regex::new(pattern).expect("biểu thức hợp lệ")
}

fn whitespace() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| regex(r"\s+"))
}

fn spaces() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| regex(r"[ \t]+"))
}

fn collapse(text: &str) -> String {
    whitespace().replace_all(text, " ").trim().to_string()
}

pub async fn fetch_chapter(url: &str) -> Result<Value, ImportError> {
    let parsed = reqwest::Url::parse(url).map_err(|_| ImportError::Invalid("Link chương không hợp lệ.".into()))?;
    let host = parsed.host_str().unwrap_or_default().to_string();
    if parsed.scheme() != "https"
        || !matches!(parsed.port(), None | Some(443))
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err(ImportError::Invalid(
            "Link chương phải dùng HTTPS và không được chứa thông tin đăng nhập.".into(),
        ));
    }

    let path = parsed.path();
    let allowed_hosts: &[&str];
    let chapter_number: i64;
    if METRUYENCHU_HOSTS.contains(&host.as_str()) {
        let Some(captured) = regex(CHAPTER_URL_PATTERN).captures(path) else {
            return Err(ImportError::Invalid(
                "Link không hợp lệ. Hãy dùng https://metruyenchu.co/truyen/ten-truyen/chuong-1".into(),
            ));
        };
        chapter_number = captured[1].parse().unwrap_or(0);
        allowed_hosts = METRUYENCHU_HOSTS;
    } else if TRUYEN_H_HOSTS.contains(&host.as_str()) {
        if path != "/reader" {
            return Err(ImportError::Invalid(
                "Link Truyện H phải có dạng https://truyen-h.com/reader?story=...&chapter=1".into(),
            ));
        }
        let query: Vec<(String, String)> = parsed
            .query_pairs()
            .map(|(key, value)| (key.into_owned(), value.into_owned()))
            .collect();
        let story_ids: Vec<&str> = query.iter().filter(|(key, _)| key == "story").map(|(_, value)| value.as_str()).collect();
        let chapters: Vec<&str> = query.iter().filter(|(key, _)| key == "chapter").map(|(_, value)| value.as_str()).collect();
        if story_ids.len() != 1
            || !regex(r"^[A-Za-z0-9_-]{1,200}$").is_match(story_ids[0])
            || chapters.len() != 1
            || !chapters[0].chars().all(|ch| ch.is_ascii_digit())
        {
            return Err(ImportError::Invalid(
                "Link Truyện H cần có mã truyện story và số chương chapter hợp lệ.".into(),
            ));
        }
        chapter_number = chapters[0].parse().unwrap_or(0);
        allowed_hosts = TRUYEN_H_HOSTS;
    } else if TRUYENH_TOP_HOSTS.contains(&host.as_str()) {
        let Some(captured) = regex(TRUYENH_TOP_CHAPTER_PATH).captures(path) else {
            return Err(ImportError::Invalid(
                "Link Truyenh.top phải có dạng https://truyenh.top/ten-truyen/chuong-1-ten-chuong.html".into(),
            ));
        };
        chapter_number = captured[1].parse().unwrap_or(0);
        allowed_hosts = TRUYENH_TOP_HOSTS;
    } else if METRUYENCHUVN_HOSTS.contains(&host.as_str()) {
        let Some(captured) = regex(METRUYENCHUVN_CHAPTER_PATH).captures(path) else {
            return Err(ImportError::Invalid(
                "Link Metruyenchu.com.vn phải có dạng https://metruyenchu.com.vn/ten-truyen/chuong-1-ten-chuong".into(),
            ));
        };
        chapter_number = captured[1].parse().unwrap_or(0);
        allowed_hosts = METRUYENCHUVN_HOSTS;
    } else {
        return Err(ImportError::Invalid(
            "Chỉ hỗ trợ link HTTPS từ metruyenchu.co, metruyenchu.com.vn, truyen-h.com hoặc truyenh.top.".into(),
        ));
    }
    if chapter_number < 1 {
        return Err(ImportError::Invalid("Số chương trong link phải lớn hơn 0.".into()));
    }

    let allowed: Vec<String> = allowed_hosts.iter().map(|value| value.to_string()).collect();
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::custom(move |attempt| {
            let target = attempt.url();
            let host_allowed = target.host_str().map(|value| allowed.iter().any(|host| host == value)).unwrap_or(false);
            if target.scheme() == "https" && host_allowed && matches!(target.port(), None | Some(443)) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|error| ImportError::Upstream(format!("Không kết nối được trang nguồn: {error}.")))?;

    let response = client
        .get(url)
        .header("User-Agent", CHAPTER_PAGE_USER_AGENT)
        .header("Accept", "text/html,application/xhtml+xml")
        .header("Accept-Language", "vi,en-US;q=0.8,en;q=0.6")
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|error| ImportError::Upstream(format!("Không kết nối được trang nguồn: {error}.")))?;

    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND || status == reqwest::StatusCode::GONE {
        return Err(ImportError::NotFound(format!("Đã hết chương tại chương {chapter_number}.")));
    }
    if status != reqwest::StatusCode::OK {
        return Err(ImportError::Upstream(format!("Trang nguồn trả về HTTP {}.", status.as_u16())));
    }
    let content_type = response.headers().get("content-type").and_then(|value| value.to_str().ok()).unwrap_or("");
    if !content_type.to_ascii_lowercase().starts_with("text/html") {
        return Err(ImportError::Upstream("Link không trả về trang HTML.".into()));
    }
    let charset = content_type
        .split(';')
        .filter_map(|part| part.trim().strip_prefix("charset="))
        .map(|value| value.trim_matches('"').trim().to_string())
        .next();

    let body = response
        .bytes()
        .await
        .map_err(|error| ImportError::Upstream(format!("Không tải được trang nguồn: {error}.")))?;
    if body.len() > MAX_CHAPTER_PAGE_BYTES {
        return Err(ImportError::Upstream("Trang chương quá lớn, không thể nhập an toàn.".into()));
    }

    let encoding = charset
        .as_deref()
        .and_then(|label| encoding_rs::Encoding::for_label(label.as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    let html_text = encoding.decode(&body).0.into_owned();

    if TRUYEN_H_HOSTS.contains(&host.as_str()) {
        let reader = extract_reader_data(&html_text)?;
        let source_number = reader.get("chapterNum").and_then(Value::as_i64).ok_or_else(|| {
            ImportError::Upstream("Số chương trong dữ liệu trang Truyện H không khớp với link.".into())
        })?;
        if source_number != chapter_number {
            return Err(ImportError::Upstream("Số chương trong dữ liệu trang Truyện H không khớp với link.".into()));
        }
        let content = reader
            .get("chapterContent")
            .and_then(Value::as_str)
            .ok_or_else(|| ImportError::Upstream("Không tìm thấy nội dung chương trên trang Truyện H.".into()))?;
        let unified = content.replace("\r\n", "\n").replace('\r', "\n");
        let content = regex(r"[ \t]+\n").replace_all(&unified, "\n").to_string();
        let content = regex(r"\n{3,}").replace_all(&content, "\n\n").trim().to_string();
        let chapter_title = reader.get("chapterTitle").and_then(Value::as_str).unwrap_or("").to_string();
        let story_title = reader.get("storyTitle").and_then(Value::as_str).unwrap_or("").to_string();
        return finish(chapter_number, chapter_title, story_title, content, url);
    }

    if METRUYENCHUVN_HOSTS.contains(&host.as_str()) {
        let mut parser = MetruyenchuVnParser::default();
        html::parse(&html_text, &mut parser);
        let content = parser.content();
        let chapter_title = if parser.chapter_title.trim().is_empty() {
            format!("Chương {chapter_number}")
        } else {
            parser.chapter_title
        };
        if content.is_empty() && !parser.page_title.is_empty() {
            return Err(ImportError::Upstream(
                "Không tìm thấy nội dung chương trên Metruyenchu.com.vn. Trang có thể đã đổi cấu trúc hoặc yêu cầu đăng nhập.".into(),
            ));
        }
        return finish(chapter_number, chapter_title, parser.story_title, content, url);
    }

    let mut parser = ChapterPageParser::default();
    html::parse(&html_text, &mut parser);
    let mut paragraphs = parser.paragraphs;
    if TRUYENH_TOP_HOSTS.contains(&host.as_str()) {
        if paragraphs.is_empty() {
            paragraphs = parser.all_paragraphs;
        }
        if paragraphs.is_empty() {
            return Err(ImportError::Upstream(
                "Không tìm thấy nội dung chương trên Truyenh.top. Trang có thể đang chặn truy cập tự động hoặc đã đổi cấu trúc; hãy mở trang rồi dán nội dung vào form.".into(),
            ));
        }
    }
    let content = paragraphs.join("\n\n");
    let title_match = regex(r"[-|–—]\s*(Chương\s+\d+.*)$");
    let chapter_title = title_match
        .captures(&parser.page_title)
        .and_then(|captured| captured.get(1))
        .map(|value| value.as_str().trim().to_string())
        .unwrap_or_else(|| format!("Chương {chapter_number}"));
    finish(chapter_number, chapter_title, parser.heading, content, url)
}

fn finish(
    chapter_number: i64,
    chapter_title: String,
    story_title: String,
    content: String,
    url: &str,
) -> Result<Value, ImportError> {
    let title = if chapter_title.trim().is_empty() { format!("Chương {chapter_number}") } else { chapter_title };
    if content.trim().chars().count() < 100 {
        return Err(ImportError::Upstream(
            "Không tìm thấy nội dung chương. Trang có thể đã đổi cấu trúc hoặc yêu cầu đăng nhập.".into(),
        ));
    }
    Ok(json!({
        "chapterNumber": chapter_number,
        "title": title,
        "storyTitle": story_title,
        "content": content,
        "sourceUrl": url,
    }))
}

fn extract_reader_data(page: &str) -> Result<Value, ImportError> {
    let marker = "window.SSR_READER";
    let at = page.find(marker).ok_or_else(|| {
        ImportError::Upstream(
            "Truyện H không gửi nội dung chương trong phản hồi; nguồn yêu cầu xác minh chống bot hoặc đăng nhập. Hãy dán nội dung chương vào form nếu importer không truy cập được.".into(),
        )
    })?;
    let rest = page[at + marker.len()..].trim_start();
    let rest = rest
        .strip_prefix('=')
        .ok_or_else(|| ImportError::Upstream("Dữ liệu chương trên trang Truyện H không hợp lệ.".into()))?
        .trim_start();
    let value = serde_json::Deserializer::from_str(rest)
        .into_iter::<Value>()
        .next()
        .transpose()
        .map_err(|_| ImportError::Upstream("Không thể đọc dữ liệu chương trên trang Truyện H.".into()))?
        .ok_or_else(|| ImportError::Upstream("Không thể đọc dữ liệu chương trên trang Truyện H.".into()))?;
    if !value.is_object() {
        return Err(ImportError::Upstream("Dữ liệu chương trên trang Truyện H không hợp lệ.".into()));
    }
    Ok(value)
}

#[derive(Default)]
struct ChapterPageParser {
    article_depth: usize,
    active: Option<String>,
    parts: String,
    page_title: String,
    heading: String,
    paragraphs: Vec<String>,
    all_paragraphs: Vec<String>,
}

impl Sink for ChapterPageParser {
    fn start(&mut self, name: &str, _attrs: &[(String, String)], _self_closing: bool) {
        if name == "article" {
            self.article_depth += 1;
        }
        if matches!(name, "title" | "h1" | "p") {
            self.active = Some(name.to_string());
            self.parts.clear();
        } else if name == "br" && self.active.as_deref() == Some("p") {
            self.parts.push('\n');
        }
    }

    fn text(&mut self, text: &str) {
        if self.active.is_some() {
            self.parts.push_str(text);
        }
    }

    fn end(&mut self, name: &str) {
        if self.active.as_deref() == Some(name) {
            let joined = collapse(&self.parts);
            match name {
                "title" => self.page_title = joined,
                "h1" => self.heading = joined,
                "p" if !joined.is_empty() => {
                    self.all_paragraphs.push(joined.clone());
                    if self.article_depth > 0 {
                        self.paragraphs.push(joined);
                    }
                }
                _ => {}
            }
            self.active = None;
            self.parts.clear();
        }
        if name == "article" && self.article_depth > 0 {
            self.article_depth -= 1;
        }
    }
}

#[derive(Default)]
struct MetruyenchuVnParser {
    capture_tag: Option<String>,
    capture_parts: String,
    page_title: String,
    story_title: String,
    chapter_title: String,
    content_depth: usize,
    content_parts: String,
}

impl MetruyenchuVnParser {
    fn content(&self) -> String {
        let lines: Vec<String> = self
            .content_parts
            .split('\n')
            .map(|line| spaces().replace_all(line, " ").trim().to_string())
            .filter(|line| !line.is_empty())
            .collect();
        lines.join("\n\n")
    }
}

impl Sink for MetruyenchuVnParser {
    fn start(&mut self, name: &str, attrs: &[(String, String)], _self_closing: bool) {
        let classes: Vec<&str> = attrs
            .iter()
            .find(|(key, _)| key == "class")
            .map(|(_, value)| value.split_whitespace().collect())
            .unwrap_or_default();
        if self.capture_tag.is_none()
            && (name == "title"
                || (name == "h1" && classes.contains(&"current-book"))
                || (name == "h2" && classes.contains(&"current-chapter")))
        {
            self.capture_tag = Some(name.to_string());
            self.capture_parts.clear();
        } else if name == "div" && classes.contains(&"truyen") && self.content_depth == 0 {
            self.content_depth = 1;
        } else if name == "div" && self.content_depth > 0 {
            self.content_depth += 1;
        }
        if self.content_depth > 0 && matches!(name, "br" | "p") {
            self.content_parts.push('\n');
        }
    }

    fn text(&mut self, text: &str) {
        if self.capture_tag.is_some() {
            self.capture_parts.push_str(text);
        }
        if self.content_depth > 0 {
            self.content_parts.push_str(text);
        }
    }

    fn end(&mut self, name: &str) {
        if self.capture_tag.as_deref() == Some(name) {
            let joined = collapse(&self.capture_parts);
            match name {
                "title" => self.page_title = joined,
                "h1" => self.story_title = joined,
                "h2" => self.chapter_title = joined,
                _ => {}
            }
            self.capture_tag = None;
            self.capture_parts.clear();
        }
        if name == "div" && self.content_depth > 0 {
            self.content_depth -= 1;
        } else if name == "p" && self.content_depth > 0 {
            self.content_parts.push('\n');
        } else if name == "br" && self.content_depth > 0 {
            self.content_parts.push('\n');
        }
    }
}

pub fn import_epub(data: &[u8]) -> Result<Value, String> {
    if data.is_empty() {
        return Err("Tệp EPUB đang trống.".into());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(data))
        .map_err(|_| "Tệp tải lên không phải EPUB/ZIP hợp lệ.".to_string())?;
    let (entry_count, total_bytes) = {
        let mut total = 0u64;
        for index in 0..archive.len() {
            let entry = archive.by_index(index).map_err(|_| "Không đọc được tệp nén EPUB.".to_string())?;
            total += entry.size();
        }
        (archive.len(), total)
    };
    if entry_count > MAX_EPUB_ENTRIES {
        return Err("EPUB có quá nhiều mục trong tệp nén.".into());
    }
    if total_bytes > MAX_EPUB_UNCOMPRESSED_BYTES {
        return Err("Dung lượng giải nén EPUB vượt quá giới hạn 100 MB.".into());
    }

    let container = read_entry(&mut archive, "META-INF/container.xml", "container.xml")?;
    let container = String::from_utf8_lossy(&container).into_owned();
    let container_tree = html::parse_xml(&container);
    let rootfile = container_tree
        .find(container_tree.root(), "rootfile")
        .ok_or_else(|| "EPUB không khai báo tệp nội dung OPF.".to_string())?;
    let package_path = resolve_href("", container_tree.attr(rootfile, "full-path").unwrap_or(""))?;
    let package_data = read_entry(&mut archive, &package_path, "tệp OPF")?;
    let package = html::parse_xml(&String::from_utf8_lossy(&package_data));
    let package_dir = posix_dirname(&package_path);

    let mut manifest: Vec<(String, String, String, String)> = Vec::new();
    for id in package.find_all(package.root(), "item") {
        let (Some(item_id), Some(href)) = (package.attr(id, "id"), package.attr(id, "href")) else { continue };
        manifest.push((
            item_id.to_string(),
            href.to_string(),
            package.attr(id, "media-type").unwrap_or("").to_string(),
            package.attr(id, "properties").unwrap_or("").to_string(),
        ));
    }
    let spine = package
        .find(package.root(), "spine")
        .ok_or_else(|| "EPUB không có danh sách thứ tự đọc (spine).".to_string())?;

    let title = package
        .find_all(package.root(), "title")
        .into_iter()
        .map(|id| package.text_of(id).trim().to_string())
        .find(|value| !value.is_empty())
        .unwrap_or_default();

    let toc_titles = extract_toc(&mut archive, &package, spine, &manifest, &package_dir)?;

    let mut chapters = Vec::new();
    for itemref in package.children_named(spine, "itemref") {
        let Some(idref) = package.attr(itemref, "idref") else { continue };
        let Some((_, href, _, properties)) = manifest.iter().find(|(id, _, _, _)| id == idref) else { continue };
        if properties.split_whitespace().any(|value| value == "nav") {
            continue;
        }
        let path = resolve_href(&package_dir, href)?;
        let data = read_entry(&mut archive, &path, &format!("tệp chương {path}"))?;
        let mut parser = DocumentParser::default();
        html::parse(&String::from_utf8_lossy(&data), &mut parser);
        let content = regex(r"[ \t]+\n").replace_all(&parser.parts, "\n").to_string();
        let content = regex(r"\n{3,}").replace_all(&content, "\n\n").trim().to_string();
        if content.is_empty() {
            continue;
        }
        let heading = collapse(&parser.heading_parts);
        let chapter_title = toc_titles
            .iter()
            .find(|(chapter_path, _)| chapter_path == &path)
            .map(|(_, value)| value.clone())
            .filter(|value| !value.trim().is_empty())
            .or(Some(heading).filter(|value| !value.is_empty()))
            .unwrap_or_else(|| format!("Chương {}", chapters.len() + 1));
        chapters.push(json!({
            "chapterNumber": chapters.len() + 1,
            "title": chapter_title,
            "content": content,
        }));
    }

    if chapters.is_empty() {
        return Err("Không tìm thấy nội dung chương trong EPUB.".into());
    }
    Ok(json!({ "storyTitle": title, "chapters": chapters }))
}

fn extract_toc(
    archive: &mut zip::ZipArchive<Cursor<&[u8]>>,
    package: &Tree,
    spine: usize,
    manifest: &[(String, String, String, String)],
    package_dir: &str,
) -> Result<Vec<(String, String)>, String> {
    let mut titles: Vec<(String, String)> = Vec::new();
    let push = |path: String, title: String, titles: &mut Vec<(String, String)>| {
        if !path.is_empty() && !titles.iter().any(|(existing, _)| existing == &path) {
            titles.push((path, title));
        }
    };

    for (_, href, _, properties) in manifest {
        if !properties.split_whitespace().any(|value| value == "nav") {
            continue;
        }
        let path = resolve_href(package_dir, href)?;
        let data = read_entry(archive, &path, "mục lục")?;
        let mut parser = TocParser::default();
        html::parse(&String::from_utf8_lossy(&data), &mut parser);
        for (anchor, title) in parser.entries {
            let chapter_path = resolve_href(&posix_dirname(&path), &anchor)?;
            push(chapter_path, title, &mut titles);
        }
    }

    let toc_id = package.attr(spine, "toc").map(|value| value.to_string());
    let toc_item = toc_id
        .and_then(|id| manifest.iter().find(|(item_id, _, _, _)| item_id == &id).cloned())
        .or_else(|| {
            manifest
                .iter()
                .find(|(_, _, media_type, _)| media_type == "application/x-dtbncx+xml")
                .cloned()
        });
    if let Some((_, href, _, _)) = toc_item {
        let path = resolve_href(package_dir, &href)?;
        let data = read_entry(archive, &path, "mục lục NCX")?;
        let ncx = html::parse_xml(&String::from_utf8_lossy(&data));
        for nav_point in ncx.find_all(ncx.root(), "navpoint") {
            let Some(label) = ncx.find(nav_point, "text") else { continue };
            let Some(content) = ncx.children_named(nav_point, "content").into_iter().next() else { continue };
            let title = ncx.text_of(label).trim().to_string();
            let chapter_path = resolve_href(&posix_dirname(&path), ncx.attr(content, "src").unwrap_or(""))?;
            if !title.is_empty() && !chapter_path.is_empty() {
                push(chapter_path, title, &mut titles);
            }
        }
    }
    Ok(titles)
}

#[derive(Default)]
struct DocumentParser {
    parts: String,
    heading_parts: String,
    heading_depth: usize,
    skip_depth: usize,
    skip_tag: Option<String>,
}

impl Sink for DocumentParser {
    fn start(&mut self, name: &str, _attrs: &[(String, String)], _self_closing: bool) {
        if self.skip_depth > 0 {
            if self.skip_tag.as_deref() == Some(name) {
                self.skip_depth += 1;
            }
            return;
        }
        if SKIP_TAGS.contains(&name) {
            self.skip_tag = Some(name.to_string());
            self.skip_depth = 1;
            return;
        }
        if BLOCK_TAGS.contains(&name) {
            self.parts.push('\n');
        }
        if matches!(name, "h1" | "h2" | "h3") {
            self.heading_depth += 1;
        }
    }

    fn end(&mut self, name: &str) {
        if self.skip_depth > 0 {
            if self.skip_tag.as_deref() == Some(name) {
                self.skip_depth -= 1;
                if self.skip_depth == 0 {
                    self.skip_tag = None;
                }
            }
            return;
        }
        if BLOCK_TAGS.contains(&name) {
            self.parts.push('\n');
        }
        if matches!(name, "h1" | "h2" | "h3") && self.heading_depth > 0 {
            self.heading_depth -= 1;
            self.heading_parts.push('\n');
        }
    }

    fn text(&mut self, text: &str) {
        if self.skip_depth > 0 {
            return;
        }
        self.parts.push_str(text);
        if self.heading_depth > 0 {
            self.heading_parts.push_str(text);
        }
    }
}

#[derive(Default)]
struct TocParser {
    entries: Vec<(String, String)>,
    active_href: Option<String>,
    active_text: String,
}

impl Sink for TocParser {
    fn start(&mut self, name: &str, attrs: &[(String, String)], _self_closing: bool) {
        if name == "a" {
            if let Some((_, href)) = attrs.iter().find(|(key, _)| key == "href") {
                self.active_href = Some(href.clone());
                self.active_text.clear();
            }
        }
    }

    fn text(&mut self, text: &str) {
        if self.active_href.is_some() {
            self.active_text.push_str(text);
        }
    }

    fn end(&mut self, name: &str) {
        if name == "a" {
            if let Some(href) = self.active_href.take() {
                let title = collapse(&self.active_text);
                if !title.is_empty() {
                    self.entries.push((href, title));
                }
                self.active_text.clear();
            }
        }
    }
}

fn read_entry(archive: &mut zip::ZipArchive<Cursor<&[u8]>>, path: &str, description: &str) -> Result<Vec<u8>, String> {
    let mut entry = archive
        .by_name(path)
        .map_err(|_| format!("Không thể đọc {description} trong EPUB."))?;
    let mut buffer = Vec::new();
    entry
        .read_to_end(&mut buffer)
        .map_err(|_| format!("Không thể đọc {description} trong EPUB."))?;
    Ok(buffer)
}

fn posix_dirname(path: &str) -> String {
    match path.rfind('/') {
        Some(at) => path[..at].to_string(),
        None => String::new(),
    }
}

fn resolve_href(base: &str, href: &str) -> Result<String, String> {
    let without_fragment = href.split(['?', '#']).next().unwrap_or("");
    let path = percent_decode_str(without_fragment).decode_utf8_lossy().into_owned();
    if path.is_empty() {
        return Ok(String::new());
    }
    if path.starts_with('/') {
        return Err("Liên kết nội bộ trong EPUB không hợp lệ.".into());
    }
    let combined = if base.is_empty() { path } else { format!("{base}/{path}") };
    let mut parts: Vec<&str> = Vec::new();
    for segment in combined.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                if parts.pop().is_none() {
                    return Err("Liên kết nội bộ trong EPUB không hợp lệ.".into());
                }
            }
            other => parts.push(other),
        }
    }
    if parts.is_empty() {
        return Err("Liên kết nội bộ trong EPUB không hợp lệ.".into());
    }
    Ok(parts.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_relative_hrefs_and_rejects_escapes() {
        assert_eq!(resolve_href("OEBPS/text", "chap 1.xhtml").unwrap(), "OEBPS/text/chap 1.xhtml");
        assert_eq!(resolve_href("OEBPS/text", "../nav.xhtml").unwrap(), "OEBPS/nav.xhtml");
        assert!(resolve_href("OEBPS", "../../etc/passwd").is_err());
        assert!(resolve_href("OEBPS", "/absolute.xhtml").is_err());
        assert_eq!(resolve_href("", "content.opf").unwrap(), "content.opf");
    }

    #[test]
    fn extracts_article_paragraphs_and_titles() {
        let page = r#"<html><head><title>Truyện A - Chương 12: Bắt đầu</title></head>
            <body><h1>Truyện A</h1><article><p>Đoạn một.</p><p>Đoạn hai<br/>nối tiếp.</p></article>
            <p>Ngoài bài.</p></body></html>"#;
        let mut parser = ChapterPageParser::default();
        html::parse(page, &mut parser);
        assert_eq!(parser.paragraphs, vec!["Đoạn một.", "Đoạn hai nối tiếp."]);
        assert_eq!(parser.all_paragraphs.len(), 3);
        assert_eq!(parser.heading, "Truyện A");
        assert!(parser.page_title.starts_with("Truyện A - Chương 12"));
    }
}
