import asyncio
from contextlib import redirect_stdout
from io import StringIO
import unittest
from unittest.mock import AsyncMock, patch

from app.services import tts_service


class TtsTimeoutTests(unittest.TestCase):
    def test_stalled_stream_is_cancelled_by_total_timeout(self):
        class StalledCommunicator:
            async def stream(self):
                await asyncio.sleep(1)
                yield {"type": "audio", "data": b"audio"}

        with (
            patch.object(tts_service, "_wait_for_request_start", new_callable=AsyncMock),
            patch.object(tts_service, "EDGE_TTS_TOTAL_TIMEOUT_SECONDS", 0.01),
            patch.object(tts_service.edge_tts, "Communicate", return_value=StalledCommunicator()),
            redirect_stdout(StringIO()),
        ):
            with self.assertRaises(asyncio.TimeoutError):
                asyncio.run(
                    tts_service.synthesize_text(
                        "A test sentence.",
                        "edge:vi-VN-HoaiMyNeural",
                    )
                )


if __name__ == "__main__":
    unittest.main()
