import asyncio
from contextlib import redirect_stdout
from io import StringIO
import threading
import unittest
from unittest.mock import Mock, patch

from app.main import AudioHandler


class ChunkSchedulerTests(unittest.TestCase):
    def test_respects_concurrency_and_persists_every_chunk(self):
        handler = AudioHandler.__new__(AudioHandler)
        handler.store_chunk = Mock()
        active = 0
        peak_active = 0
        active_lock = threading.Lock()

        async def synthesize(_text, _voice, _progress_callback):
            nonlocal active, peak_active
            with active_lock:
                active += 1
                peak_active = max(peak_active, active)
            try:
                await asyncio.sleep(0.01)
                return b"x" * 2048
            finally:
                with active_lock:
                    active -= 1

        handler.synthesize = synthesize
        chunks = [
            {"text": f"chunk {index}", "is_isolated": False, "replacement": ""}
            for index in range(8)
        ]
        job_id = "bounded-scheduler-test"
        cursor = Mock()
        cursor.fetchall.return_value = []
        connection = Mock()
        connection.cursor.return_value = cursor
        connection.is_connected.return_value = True
        jobs = {
            job_id: {
                "status": "processing",
                "completedChunks": [],
                "completedCount": 0,
                "totalChunks": len(chunks),
                "activeChunks": [],
                "voice": "test",
            }
        }

        with patch("app.main.get_connection", return_value=connection), \
                patch("app.main.CHUNK_JOBS", jobs), \
                redirect_stdout(StringIO()):
            result = asyncio.run(
                handler.synthesize_chunks_parallel(
                    chunks,
                    "test",
                    job_id,
                    "cache-id",
                    1,
                    max_concurrency=2,
                )
            )

        self.assertEqual(peak_active, 2)
        self.assertEqual(handler.store_chunk.call_count, len(chunks))
        self.assertEqual(result["chunkCount"], len(chunks))


if __name__ == "__main__":
    unittest.main()
