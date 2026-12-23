import unittest
from unittest.mock import MagicMock, Mock, patch

from app.main import _iter_audio_chunks


class AudioChunkStreamingTests(unittest.TestCase):
    @patch("app.main.get_connection")
    def test_streams_chunk_data_and_closes_database_resources(self, get_connection):
        cursor = MagicMock()
        cursor.__iter__.return_value = iter([(b"first",), (b"second",)])
        connection = Mock()
        connection.cursor.return_value = cursor
        get_connection.return_value = connection

        chunks = _iter_audio_chunks("cache-id")
        connection.cursor.assert_not_called()
        self.assertEqual(list(chunks), [b"first", b"second"])

        connection.cursor.assert_called_once_with(buffered=False)
        cursor.close.assert_called_once()
        connection.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
