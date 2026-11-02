import unittest
from unittest.mock import patch

from app.main import AudioHandler


class HttpLoggingTests(unittest.TestCase):
    @patch("http.server.BaseHTTPRequestHandler.log_request")
    def test_suppresses_successful_request_logs(self, base_log_request):
        AudioHandler.log_request(object(), 200)

        base_log_request.assert_not_called()

    @patch("http.server.BaseHTTPRequestHandler.log_request")
    def test_preserves_non_successful_request_logs(self, base_log_request):
        handler = AudioHandler.__new__(AudioHandler)

        AudioHandler.log_request(handler, 404)

        base_log_request.assert_called_once_with(404, "-")


if __name__ == "__main__":
    unittest.main()
