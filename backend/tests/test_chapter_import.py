from io import BytesIO
from email.message import Message
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from app.services.chapter_import import ChapterNotFound, fetch_chapter_from_url


class MockResponse:
    status = 200

    def __init__(self, content):
        self.content = content
        self.headers = Message()
        self.headers["Content-Type"] = "text/html; charset=utf-8"

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return None

    def read(self, _limit):
        return self.content


class ChapterImportTests(unittest.TestCase):
    @patch("app.services.chapter_import.build_opener")
    def test_truyenh_top_chapter_links_are_supported(self, build_opener):
        url = (
            "https://truyenh.top/dau-la-chi-tuyet-the-nguu-nguu/"
            "chuong-1-con-khong-co-thuc-tinh-se-chet.html"
        )
        build_opener.return_value.open.side_effect = HTTPError(
            url,
            404,
            "Not Found",
            None,
            BytesIO(),
        )

        with self.assertRaisesRegex(ChapterNotFound, "Đã hết chương tại chương 1"):
            fetch_chapter_from_url(url)

    def test_truyenh_top_rejects_non_chapter_paths(self):
        with self.assertRaisesRegex(ValueError, "Link Truyenh.top"):
            fetch_chapter_from_url("https://truyenh.top/dau-la-chi-tuyet-the-nguu-nguu")

    @patch("app.services.chapter_import.build_opener")
    def test_metruyenchu_com_vn_chapter_links_are_supported(self, build_opener):
        url = (
            "https://metruyenchu.com.vn/truyen-dau-la-v-thua-dip-tieu-vu/"
            "chuong-1-SIIfV_vZShgM"
        )
        build_opener.return_value.open.side_effect = HTTPError(
            url,
            404,
            "Not Found",
            None,
            BytesIO(),
        )

        with self.assertRaisesRegex(ChapterNotFound, "Đã hết chương tại chương 1"):
            fetch_chapter_from_url(url)

    @patch("app.services.chapter_import.build_opener")
    def test_metruyenchu_com_vn_extracts_content_and_titles(self, build_opener):
        content = "Đây là nội dung chương mới. " * 8
        build_opener.return_value.open.return_value = MockResponse(
            (
                "<html><head><title>Chương 1 - Tên truyện</title></head><body>"
                "<h1 class='current-book'>Tên truyện</h1>"
                "<h2 class='current-chapter'>Chương 1: Mở đầu</h2>"
                f"<div class='truyen'>{content}<br><br>Dòng tiếp theo</div>"
                "</body></html>"
            ).encode("utf-8")
        )

        chapter = fetch_chapter_from_url(
            "https://metruyenchu.com.vn/truyen-dau-la-v/"
            "chuong-1-SIIfV_vZShgM"
        )

        self.assertEqual(chapter["chapterNumber"], 1)
        self.assertEqual(chapter["title"], "Chương 1: Mở đầu")
        self.assertEqual(chapter["storyTitle"], "Tên truyện")
        self.assertEqual(chapter["content"], f"{content.strip()}\n\nDòng tiếp theo")

    @patch("app.services.chapter_import.build_opener")
    def test_truyenh_top_extracts_paragraphs_outside_article(self, build_opener):
        content = "Đây là nội dung chương. " * 10
        build_opener.return_value.open.return_value = MockResponse(
            (
                "<html><head><title>Chương 1</title></head>"
                "<body><h1>Tên truyện</h1><div class='chapter-content'>"
                f"<p>{content}</p></div></body></html>"
            ).encode("utf-8")
        )

        chapter = fetch_chapter_from_url(
            "https://truyenh.top/dau-la-chi-tuyet-the-nguu-nguu/"
            "chuong-1-con-khong-co-thuc-tinh-se-chet.html"
        )

        self.assertEqual(chapter["chapterNumber"], 1)
        self.assertEqual(chapter["content"], content.strip())

    @patch("app.services.chapter_import.build_opener")
    def test_www_source_hosts_are_supported(self, build_opener):
        for url in (
            "https://www.metruyenchu.co/truyen/example/chuong-2",
            "https://www.truyen-h.com/reader?story=example&chapter=2",
        ):
            with self.subTest(url=url):
                build_opener.return_value.open.side_effect = HTTPError(
                    url,
                    404,
                    "Not Found",
                    None,
                    BytesIO(),
                )

                with self.assertRaises(ChapterNotFound):
                    fetch_chapter_from_url(url)

    @patch("app.services.chapter_import.build_opener")
    def test_http_404_is_reported_as_end_of_story(self, build_opener):
        build_opener.return_value.open.side_effect = HTTPError(
            "https://metruyenchu.co/truyen/example/chuong-2",
            404,
            "Not Found",
            None,
            BytesIO(),
        )

        with self.assertRaisesRegex(ChapterNotFound, "Đã hết chương tại chương 2"):
            fetch_chapter_from_url("https://metruyenchu.co/truyen/example/chuong-2")

    @patch("app.services.chapter_import.build_opener")
    def test_other_http_errors_are_not_treated_as_end_of_story(self, build_opener):
        build_opener.return_value.open.side_effect = HTTPError(
            "https://metruyenchu.co/truyen/example/chuong-2",
            500,
            "Server Error",
            None,
            BytesIO(),
        )

        with self.assertRaisesRegex(RuntimeError, "HTTP 500"):
            fetch_chapter_from_url("https://metruyenchu.co/truyen/example/chuong-2")


if __name__ == "__main__":
    unittest.main()
