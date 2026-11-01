from contextlib import redirect_stdout
from io import StringIO
import unittest
from unittest.mock import Mock, patch

from app.main import recover_interrupted_audio_jobs


class AudioJobRecoveryTests(unittest.TestCase):
    @patch("app.main.get_connection")
    def test_marks_all_interrupted_jobs_for_retry_on_startup(self, get_connection):
        cursor = Mock()
        cursor.rowcount = 1
        connection = Mock()
        connection.cursor.return_value = cursor
        get_connection.return_value = connection

        with redirect_stdout(StringIO()):
            recover_interrupted_audio_jobs()

        query = cursor.execute.call_args.args[0]
        self.assertIn("WHERE status = 'generating'", query)
        self.assertNotIn("updated_at < NOW()", query)
        self.assertEqual(
            cursor.execute.call_args.args[1],
            ("Backend restarted before audio generation finished.",),
        )
        connection.commit.assert_called_once()


if __name__ == "__main__":
    unittest.main()
