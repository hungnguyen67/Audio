from io import BytesIO
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from app.services.chapter_import import ChapterNotFound, fetch_chapter_from_url


class ChapterImportTests(unittest.TestCase):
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
