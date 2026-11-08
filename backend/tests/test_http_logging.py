import unittest
from unittest.mock import patch

from app.main import AudioHandler, QuietThreadingHTTPServer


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

    @patch("http.server.ThreadingHTTPServer.handle_error")
    def test_suppresses_client_disconnect_errors(self, base_handle_error):
        server = QuietThreadingHTTPServer.__new__(QuietThreadingHTTPServer)
        for error in (
            ConnectionAbortedError(),
            ConnectionResetError(10054, "Connection reset by peer"),
            BrokenPipeError(),
        ):
            with self.subTest(error=type(error).__name__):
                with patch("app.main.sys.exc_info", return_value=(None, error, None)):
                    QuietThreadingHTTPServer.handle_error(server, None, ("127.0.0.1", 1))

        base_handle_error.assert_not_called()

    @patch("http.server.ThreadingHTTPServer.handle_error")
    def test_preserves_unexpected_server_errors(self, base_handle_error):
        server = QuietThreadingHTTPServer.__new__(QuietThreadingHTTPServer)
        error = RuntimeError("unexpected handler error")
        with patch("app.main.sys.exc_info", return_value=(None, error, None)):
            QuietThreadingHTTPServer.handle_error(server, None, ("127.0.0.1", 1))

        base_handle_error.assert_called_once_with(None, ("127.0.0.1", 1))


if __name__ == "__main__":
    unittest.main()
