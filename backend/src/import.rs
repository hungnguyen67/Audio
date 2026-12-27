use percent_encoding::percent_decode_str;
use regex::Regex;
use serde_json::{json, Value};
use std::io::{Cursor, Read};
use std::sync::OnceLock;

use crate::html::{self, Sink, Tree};

const MAX_EPUB_ENTRIES: usize = 2000;
const MAX_EPUB_UNCOMPRESSED_BYTES: u64 = 100 * 1024 * 1024;

const BLOCK_TAGS: &[&str] = &[
    "address", "article", "blockquote", "br", "dd", "div", "dl", "dt", "h1", "h2", "h3", "h4", "h5", "h6", "hr",
    "li", "ol", "p", "pre", "section", "table", "td", "th", "tr", "ul",
];
const SKIP_TAGS: &[&str] = &["script", "style", "noscript", "svg"];

fn cached<'a>(cell: &'a OnceLock<Regex>, pattern: &str) -> &'a Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid expression"))
}

fn whitespace() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"\s+")
}

fn collapse(text: &str) -> String {
    whitespace().replace_all(text, " ").trim().to_string()
}

/// One chapter body, as the editor and the TTS want it: unified line endings, indentation-only
/// lines removed, runs of blank paragraphs capped at one.
fn tidy_content(text: &str) -> String {
    static INDENTED: OnceLock<Regex> = OnceLock::new();
    static BLANK_RUNS: OnceLock<Regex> = OnceLock::new();
    let unified = text.replace("\r\n", "\n").replace('\r', "\n");
    let content = cached(&INDENTED, r"[ \t]+\n").replace_all(&unified, "\n");
    cached(&BLANK_RUNS, r"\n{3,}").replace_all(&content, "\n\n").trim().to_string()
}

pub fn import_epub(data: &[u8]) -> Result<Value, String> {
    if data.is_empty() {
        return Err("The EPUB file is empty.".into());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(data))
        .map_err(|_| "The uploaded file is not a valid EPUB/ZIP.".to_string())?;
    let (entry_count, total_bytes) = {
        let mut total = 0u64;
        for index in 0..archive.len() {
            let entry = archive.by_index(index).map_err(|_| "Could not read the EPUB archive.".to_string())?;
            total += entry.size();
        }
        (archive.len(), total)
    };
    if entry_count > MAX_EPUB_ENTRIES {
        return Err("The EPUB holds too many archive entries.".into());
    }
    if total_bytes > MAX_EPUB_UNCOMPRESSED_BYTES {
        return Err("The unzipped EPUB exceeds the 100 MB limit.".into());
    }

    let container = read_entry(&mut archive, "META-INF/container.xml", "container.xml")?;
    let container = String::from_utf8_lossy(&container).into_owned();
    let container_tree = html::parse_xml(&container);
    let rootfile = container_tree
        .find(container_tree.root(), "rootfile")
        .ok_or_else(|| "The EPUB does not declare an OPF package file.".to_string())?;
    let package_path = resolve_href("", container_tree.attr(rootfile, "full-path").unwrap_or(""))?;
    let package_data = read_entry(&mut archive, &package_path, "the OPF file")?;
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
        .ok_or_else(|| "The EPUB has no reading order (spine).".to_string())?;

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
        let data = read_entry(&mut archive, &path, &format!("chapter file {path}"))?;
        let mut parser = DocumentParser::default();
        html::parse(&String::from_utf8_lossy(&data), &mut parser);
        let content = tidy_content(&parser.parts);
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
            .unwrap_or_else(|| format!("Chapter {}", chapters.len() + 1));
        chapters.push(json!({
            "chapterNumber": chapters.len() + 1,
            "title": chapter_title,
            "content": content,
        }));
    }

    if chapters.is_empty() {
        return Err("No chapter content was found in the EPUB.".into());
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
        let data = read_entry(archive, &path, "table of contents")?;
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
        let data = read_entry(archive, &path, "NCX table of contents")?;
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
        .map_err(|_| format!("Could not read {description} in the EPUB."))?;
    let mut buffer = Vec::new();
    entry
        .read_to_end(&mut buffer)
        .map_err(|_| format!("Could not read {description} in the EPUB."))?;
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
        return Err("An internal EPUB link is invalid.".into());
    }
    let combined = if base.is_empty() { path } else { format!("{base}/{path}") };
    let mut parts: Vec<&str> = Vec::new();
    for segment in combined.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                if parts.pop().is_none() {
                    return Err("An internal EPUB link is invalid.".into());
                }
            }
            other => parts.push(other),
        }
    }
    if parts.is_empty() {
        return Err("An internal EPUB link is invalid.".into());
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
}
