from html.parser import HTMLParser
from io import BytesIO
import posixpath
import re
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile


MAX_EPUB_ENTRIES = 2000
MAX_EPUB_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
BLOCK_TAGS = {
    "address", "article", "blockquote", "br", "dd", "div", "dl", "dt",
    "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "ol", "p",
    "pre", "section", "table", "td", "th", "tr", "ul",
}
SKIP_TAGS = {"script", "style", "noscript", "svg"}


def _local_name(tag):
    return tag.rsplit("}", 1)[-1]


def _resolve_href(base, href):
    path = unquote(urlsplit(href).path)
    if not path:
        return ""
    resolved = posixpath.normpath(posixpath.join(base, path))
    if resolved == ".." or resolved.startswith("../") or resolved.startswith("/"):
        raise ValueError("Liên kết nội bộ trong EPUB không hợp lệ.")
    return resolved


class _DocumentParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.heading_parts = []
        self.heading_depth = 0
        self.skip_depth = 0
        self.skip_tag = None

    def handle_starttag(self, tag, _attrs):
        tag = tag.lower()
        if self.skip_depth:
            if tag == self.skip_tag:
                self.skip_depth += 1
            return
        if tag in SKIP_TAGS:
            self.skip_tag = tag
            self.skip_depth = 1
            return
        if tag in BLOCK_TAGS:
            self.parts.append("\n")
        if tag in {"h1", "h2", "h3"}:
            self.heading_depth += 1

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if self.skip_depth:
            if tag == self.skip_tag:
                self.skip_depth -= 1
                if not self.skip_depth:
                    self.skip_tag = None
            return
        if tag in BLOCK_TAGS:
            self.parts.append("\n")
        if tag in {"h1", "h2", "h3"} and self.heading_depth:
            self.heading_depth -= 1
            self.heading_parts.append("\n")

    def handle_data(self, data):
        if self.skip_depth:
            return
        self.parts.append(data)
        if self.heading_depth:
            self.heading_parts.append(data)


class _TocParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.entries = []
        self.active_href = None
        self.active_text = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "a":
            href = dict(attrs).get("href")
            if href:
                self.active_href = href
                self.active_text = []

    def handle_data(self, data):
        if self.active_href is not None:
            self.active_text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self.active_href is not None:
            title = re.sub(r"\s+", " ", "".join(self.active_text)).strip()
            if title:
                self.entries.append((self.active_href, title))
            self.active_href = None
            self.active_text = []


def _decode_xml(data, description):
    try:
        return ElementTree.fromstring(data)
    except ElementTree.ParseError as error:
        raise ValueError(f"Không đọc được {description} trong EPUB.") from error


def _read_entry(archive, path, description):
    try:
        return archive.read(path)
    except (BadZipFile, KeyError, RuntimeError) as error:
        raise ValueError(f"Không thể đọc {description} trong EPUB.") from error


def _extract_toc(archive, manifest, package_dir, package):
    titles = {}
    nav_items = [
        item for item in manifest.values()
        if "nav" in item.get("properties", "").split()
    ]
    for item in nav_items:
        path = _resolve_href(package_dir, item["href"])
        parser = _TocParser()
        parser.feed(_read_entry(archive, path, "mục lục").decode("utf-8-sig", errors="replace"))
        for href, title in parser.entries:
            chapter_path = _resolve_href(posixpath.dirname(path), href)
            if chapter_path:
                titles.setdefault(chapter_path, title)

    spine = next((child for child in package if _local_name(child.tag) == "spine"), None)
    toc_id = spine.get("toc") if spine is not None else None
    toc_item = manifest.get(toc_id) if toc_id else None
    if toc_item is None:
        toc_item = next(
            (item for item in manifest.values()
             if item.get("media-type") == "application/x-dtbncx+xml"),
            None,
        )
    if toc_item:
        path = _resolve_href(package_dir, toc_item["href"])
        root = _decode_xml(_read_entry(archive, path, "mục lục NCX"), "mục lục NCX")
        for element in root.iter():
            if _local_name(element.tag) != "navPoint":
                continue
            label = next(
                (child for child in element.iter() if _local_name(child.tag) == "text"),
                None,
            )
            content = next(
                (child for child in element if _local_name(child.tag) == "content"),
                None,
            )
            if label is not None and content is not None:
                title = "".join(label.itertext()).strip()
                chapter_path = _resolve_href(posixpath.dirname(path), content.get("src", ""))
                if title and chapter_path:
                    titles.setdefault(chapter_path, title)
    return titles


def import_epub(data):
    if not data:
        raise ValueError("Tệp EPUB đang trống.")
    try:
        archive = ZipFile(BytesIO(data))
    except BadZipFile as error:
        raise ValueError("Tệp tải lên không phải EPUB/ZIP hợp lệ.") from error

    with archive:
        entries = archive.infolist()
        if len(entries) > MAX_EPUB_ENTRIES:
            raise ValueError("EPUB có quá nhiều mục trong tệp nén.")
        if sum(entry.file_size for entry in entries) > MAX_EPUB_UNCOMPRESSED_BYTES:
            raise ValueError("Dung lượng giải nén EPUB vượt quá giới hạn 100 MB.")
        if "META-INF/container.xml" not in archive.namelist():
            raise ValueError("EPUB thiếu META-INF/container.xml.")

        container = _decode_xml(
            _read_entry(archive, "META-INF/container.xml", "container.xml"),
            "container.xml",
        )
        rootfile = next(
            (element for element in container.iter()
             if _local_name(element.tag) == "rootfile"),
            None,
        )
        if rootfile is None or not rootfile.get("full-path"):
            raise ValueError("EPUB không khai báo tệp nội dung OPF.")
        package_path = _resolve_href("", rootfile.get("full-path"))
        package = _decode_xml(_read_entry(archive, package_path, "tệp OPF"), "tệp OPF")
        package_dir = posixpath.dirname(package_path)

        manifest = {}
        for item in package.iter():
            if _local_name(item.tag) == "item" and item.get("id") and item.get("href"):
                manifest[item.get("id")] = item.attrib
        spine = next((child for child in package if _local_name(child.tag) == "spine"), None)
        if spine is None:
            raise ValueError("EPUB không có danh sách thứ tự đọc (spine).")

        title = next(
            (
                (element.text or "").strip()
                for element in package.iter()
                if _local_name(element.tag) == "title" and (element.text or "").strip()
            ),
            "",
        )
        toc_titles = _extract_toc(archive, manifest, package_dir, package)
        chapters = []
        for itemref in spine:
            if _local_name(itemref.tag) != "itemref":
                continue
            item = manifest.get(itemref.get("idref"))
            if not item or "nav" in item.get("properties", "").split():
                continue
            path = _resolve_href(package_dir, item["href"])
            parser = _DocumentParser()
            parser.feed(
                _read_entry(archive, path, f"tệp chương {path}")
                .decode("utf-8-sig", errors="replace")
            )
            content = re.sub(r"[ \t]+\n", "\n", "".join(parser.parts))
            content = re.sub(r"\n{3,}", "\n\n", content).strip()
            if not content:
                continue
            heading = re.sub(r"\s+", " ", "".join(parser.heading_parts)).strip()
            chapter_title = toc_titles.get(path) or heading or f"Chương {len(chapters) + 1}"
            chapters.append({
                "chapterNumber": len(chapters) + 1,
                "title": chapter_title,
                "content": content,
            })

        if not chapters:
            raise ValueError("Không tìm thấy nội dung chương trong EPUB.")
        return {"storyTitle": title, "chapters": chapters}
