from html.parser import HTMLParser
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from http import HTTPStatus
from urllib.parse import parse_qs, urlsplit

CHAPTER_URL_PATTERN = re.compile(r"^/truyen/[^/]+/chuong-(\d+)/?$", re.IGNORECASE)
TRUYEN_H_HOST = "truyen-h.com"
METRUYENCHU_HOST = "metruyenchu.co"
METRUYENCHUVN_HOST = "metruyenchu.com.vn"
TRUYENH_TOP_HOST = "truyenh.top"
TRUYEN_H_HOSTS = {TRUYEN_H_HOST, f"www.{TRUYEN_H_HOST}"}
METRUYENCHU_HOSTS = {METRUYENCHU_HOST, f"www.{METRUYENCHU_HOST}"}
METRUYENCHUVN_HOSTS = {METRUYENCHUVN_HOST, f"www.{METRUYENCHUVN_HOST}"}
TRUYENH_TOP_HOSTS = {TRUYENH_TOP_HOST, f"www.{TRUYENH_TOP_HOST}"}
TRUYENH_TOP_CHAPTER_PATH = re.compile(
    r"^/[^/]+/chuong-(\d+)(?:-[^/]*)?\.html$",
    re.IGNORECASE,
)
METRUYENCHUVN_CHAPTER_PATH = re.compile(
    r"^/[^/]+/chuong-(\d+)(?:-[^/]*)?(?:\.html)?$",
    re.IGNORECASE,
)
MAX_CHAPTER_PAGE_BYTES = 5 * 1024 * 1024
CHAPTER_PAGE_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


class ChapterNotFound(RuntimeError):
    pass


class ChapterPageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.article_depth = 0
        self.active_capture = None
        self.capture_parts = []
        self.page_title = ""
        self.heading = ""
        self.paragraphs = []
        self.all_paragraphs = []

    def handle_starttag(self, tag, _attrs):
        if tag == "article":
            self.article_depth += 1
        if tag == "title" or tag == "h1" or tag == "p":
            self.active_capture = tag
            self.capture_parts = []
        elif tag == "br" and self.active_capture == "p":
            self.capture_parts.append("\n")

    def handle_data(self, data):
        if self.active_capture:
            self.capture_parts.append(data)

    def handle_endtag(self, tag):
        if self.active_capture == tag:
            text = re.sub(r"\s+", " ", "".join(self.capture_parts)).strip()
            if tag == "title":
                self.page_title = text
            elif tag == "h1":
                self.heading = text
            elif tag == "p" and text:
                self.all_paragraphs.append(text)
                if self.article_depth:
                    self.paragraphs.append(text)
            self.active_capture = None
            self.capture_parts = []
        if tag == "article" and self.article_depth:
            self.article_depth -= 1


class MetruyenchuVnParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.capture_tag = None
        self.capture_parts = []
        self.page_title = ""
        self.story_title = ""
        self.chapter_title = ""
        self.content_depth = 0
        self.content_parts = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        classes = attributes.get("class", "").split()
        if (
            tag == "title"
            or (tag == "h1" and "current-book" in classes)
            or (tag == "h2" and "current-chapter" in classes)
        ) and self.capture_tag is None:
            self.capture_tag = tag
            self.capture_parts = []
        elif tag == "div" and "truyen" in classes and not self.content_depth:
            self.content_depth = 1
        elif tag == "div" and self.content_depth:
            self.content_depth += 1
        if self.content_depth and tag in ("br", "p"):
            self.content_parts.append("\n")

    def handle_data(self, data):
        if self.capture_tag:
            self.capture_parts.append(data)
        if self.content_depth:
            self.content_parts.append(data)

    def handle_endtag(self, tag):
        if self.capture_tag == tag:
            text = re.sub(r"\s+", " ", "".join(self.capture_parts)).strip()
            if tag == "title":
                self.page_title = text
            elif tag == "h1":
                self.story_title = text
            elif tag == "h2":
                self.chapter_title = text
            self.capture_tag = None
            self.capture_parts = []
        if tag == "div" and self.content_depth:
            self.content_depth -= 1
        elif tag == "p" and self.content_depth:
            self.content_parts.append("\n")
        elif tag == "br" and self.content_depth:
            self.content_parts.append("\n")

    def get_content(self):
        lines = [
            re.sub(r"[ \t]+", " ", line).strip()
            for line in "".join(self.content_parts).splitlines()
        ]
        return "\n\n".join(line for line in lines if line)


class SameHostRedirectHandler(HTTPRedirectHandler):
    def __init__(self, allowed_hosts):
        super().__init__()
        self.allowed_hosts = allowed_hosts

    def redirect_request(self, request, response, code, message, headers, new_url):
        redirected_url = urlsplit(new_url)
        if (
            redirected_url.scheme != "https"
            or redirected_url.hostname not in self.allowed_hosts
            or redirected_url.port not in (None, 443)
            or redirected_url.username
            or redirected_url.password
        ):
            raise ValueError("Trang chương chuyển hướng ra ngoài nguồn được hỗ trợ; đã hủy để bảo vệ kết nối.")
        return super().redirect_request(request, response, code, message, headers, new_url)


def extract_truyen_h_reader_data(html):
    marker = "window.SSR_READER"
    marker_index = html.find(marker)
    if marker_index < 0:
        raise RuntimeError(
            "Truyện H không gửi nội dung chương trong phản hồi; nguồn yêu cầu xác minh chống bot "
            "hoặc đăng nhập. Hãy dán nội dung chương vào form nếu importer không truy cập được."
        )

    assignment_index = marker_index + len(marker)
    while assignment_index < len(html) and html[assignment_index].isspace():
        assignment_index += 1
    if assignment_index >= len(html) or html[assignment_index] != "=":
        raise RuntimeError("Dữ liệu chương trên trang Truyện H không hợp lệ.")

    assignment_index += 1
    while assignment_index < len(html) and html[assignment_index].isspace():
        assignment_index += 1
    try:
        reader_data, _ = json.JSONDecoder().raw_decode(html, assignment_index)
    except json.JSONDecodeError as error:
        raise RuntimeError("Không thể đọc dữ liệu chương trên trang Truyện H.") from error
    if not isinstance(reader_data, dict):
        raise RuntimeError("Dữ liệu chương trên trang Truyện H không hợp lệ.")
    return reader_data


def fetch_chapter_from_url(url):
    parsed_url = urlsplit(url)
    if (
        parsed_url.scheme != "https"
        or parsed_url.port not in (None, 443)
        or parsed_url.username
        or parsed_url.password
    ):
        raise ValueError("Link chương phải dùng HTTPS và không được chứa thông tin đăng nhập.")

    if parsed_url.hostname in METRUYENCHU_HOSTS:
        chapter_match = CHAPTER_URL_PATTERN.fullmatch(parsed_url.path)
        if not chapter_match:
            raise ValueError(
                "Link không hợp lệ. Hãy dùng https://metruyenchu.co/truyen/ten-truyen/chuong-1"
            )
        chapter_number = int(chapter_match.group(1))
    elif parsed_url.hostname in TRUYEN_H_HOSTS:
        if parsed_url.path != "/reader":
            raise ValueError("Link Truyện H phải có dạng https://truyen-h.com/reader?story=...&chapter=1")
        query = parse_qs(parsed_url.query, keep_blank_values=True)
        story_ids = query.get("story", [])
        chapter_numbers = query.get("chapter", [])
        if (
            len(story_ids) != 1
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", story_ids[0])
            or len(chapter_numbers) != 1
            or not chapter_numbers[0].isdigit()
        ):
            raise ValueError("Link Truyện H cần có mã truyện story và số chương chapter hợp lệ.")
        chapter_number = int(chapter_numbers[0])
    elif parsed_url.hostname in TRUYENH_TOP_HOSTS:
        chapter_match = TRUYENH_TOP_CHAPTER_PATH.fullmatch(parsed_url.path)
        if not chapter_match:
            raise ValueError(
                "Link Truyenh.top phải có dạng https://truyenh.top/ten-truyen/chuong-1-ten-chuong.html"
            )
        chapter_number = int(chapter_match.group(1))
    elif parsed_url.hostname in METRUYENCHUVN_HOSTS:
        chapter_match = METRUYENCHUVN_CHAPTER_PATH.fullmatch(parsed_url.path)
        if not chapter_match:
            raise ValueError(
                "Link Metruyenchu.com.vn phải có dạng "
                "https://metruyenchu.com.vn/ten-truyen/chuong-1-ten-chuong"
            )
        chapter_number = int(chapter_match.group(1))
    else:
        raise ValueError(
            "Chỉ hỗ trợ link HTTPS từ metruyenchu.co, metruyenchu.com.vn, "
            "truyen-h.com hoặc truyenh.top."
        )

    if chapter_number < 1:
        raise ValueError("Số chương trong link phải lớn hơn 0.")

    request = Request(
        url,
        headers={
            "User-Agent": CHAPTER_PAGE_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "vi,en-US;q=0.8,en;q=0.6",
        },
    )
    try:
        if parsed_url.hostname in METRUYENCHU_HOSTS:
            allowed_hosts = METRUYENCHU_HOSTS
        elif parsed_url.hostname in TRUYEN_H_HOSTS:
            allowed_hosts = TRUYEN_H_HOSTS
        elif parsed_url.hostname in METRUYENCHUVN_HOSTS:
            allowed_hosts = METRUYENCHUVN_HOSTS
        else:
            allowed_hosts = TRUYENH_TOP_HOSTS
        with build_opener(SameHostRedirectHandler(allowed_hosts)).open(request, timeout=20) as response:
            if response.status != HTTPStatus.OK:
                raise RuntimeError(f"Trang nguồn trả về HTTP {response.status}.")
            if response.headers.get_content_type() != "text/html":
                raise RuntimeError("Link không trả về trang HTML.")
            html = response.read(MAX_CHAPTER_PAGE_BYTES + 1)
            if len(html) > MAX_CHAPTER_PAGE_BYTES:
                raise RuntimeError("Trang chương quá lớn, không thể nhập an toàn.")
            encoding = response.headers.get_content_charset() or "utf-8"
    except HTTPError as error:
        if error.code in (HTTPStatus.NOT_FOUND, HTTPStatus.GONE):
            raise ChapterNotFound(f"Đã hết chương tại chương {chapter_number}.") from error
        raise RuntimeError(f"Không tải được trang nguồn: HTTP {error.code}.") from error
    except URLError as error:
        raise RuntimeError(f"Không kết nối được trang nguồn: {error.reason}.") from error

    decoded_html = html.decode(encoding, errors="replace")
    if parsed_url.hostname in TRUYEN_H_HOSTS:
        reader_data = extract_truyen_h_reader_data(decoded_html)
        source_chapter_number = reader_data.get("chapterNum")
        if not isinstance(source_chapter_number, int) or source_chapter_number != chapter_number:
            raise RuntimeError("Số chương trong dữ liệu trang Truyện H không khớp với link.")
        content = reader_data.get("chapterContent")
        if not isinstance(content, str):
            raise RuntimeError("Không tìm thấy nội dung chương trên trang Truyện H.")
        content = re.sub(r"[ \t]+\n", "\n", content.replace("\r\n", "\n").replace("\r", "\n"))
        content = re.sub(r"\n{3,}", "\n\n", content).strip()
        chapter_title = reader_data.get("chapterTitle")
        story_title = reader_data.get("storyTitle")
    elif parsed_url.hostname in METRUYENCHUVN_HOSTS:
        parser = MetruyenchuVnParser()
        parser.feed(decoded_html)
        content = parser.get_content()
        chapter_title = parser.chapter_title or f"Chương {chapter_number}"
        story_title = parser.story_title
        if not content and parser.page_title:
            raise RuntimeError(
                "Không tìm thấy nội dung chương trên Metruyenchu.com.vn. "
                "Trang có thể đã đổi cấu trúc hoặc yêu cầu đăng nhập."
            )
    else:
        parser = ChapterPageParser()
        parser.feed(decoded_html)
        paragraphs = parser.paragraphs
        if parsed_url.hostname in TRUYENH_TOP_HOSTS:
            paragraphs = paragraphs or parser.all_paragraphs
        if parsed_url.hostname in TRUYENH_TOP_HOSTS and not paragraphs:
            raise RuntimeError(
                "Không tìm thấy nội dung chương trên Truyenh.top. Trang có thể đang chặn truy cập "
                "tự động hoặc đã đổi cấu trúc; hãy mở trang rồi dán nội dung vào form."
            )
        content = "\n\n".join(paragraphs)
        title_match = re.search(r"[-|–—]\s*(Chương\s+\d+.*)$", parser.page_title, re.IGNORECASE)
        chapter_title = title_match.group(1).strip() if title_match else f"Chương {chapter_number}"
        story_title = parser.heading

    if not isinstance(chapter_title, str) or not chapter_title.strip():
        chapter_title = f"Chương {chapter_number}"
    if not isinstance(story_title, str):
        story_title = ""
    if not isinstance(content, str) or len(content) < 100:
        raise RuntimeError("Không tìm thấy nội dung chương. Trang có thể đã đổi cấu trúc hoặc yêu cầu đăng nhập.")

    return {
        "chapterNumber": chapter_number,
        "title": chapter_title,
        "storyTitle": story_title,
        "content": content,
        "sourceUrl": url,
    }
