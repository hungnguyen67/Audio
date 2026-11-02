import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app.services.audio_merge import AudioMergeError, NoAudioFilesError, merge_audio_files


FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")


@unittest.skipUnless(FFMPEG and FFPROBE, "ffmpeg and ffprobe are required for audio merge tests")
class AudioMergeTests(unittest.TestCase):
    def test_merges_audio_and_applies_double_speed(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            source_path = temp_path / "source.mp3"
            output_path = temp_path / "merged.mp3"
            subprocess.run(
                [
                    FFMPEG,
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=frequency=440:duration=1",
                    "-c:a",
                    "libmp3lame",
                    "-q:a",
                    "9",
                    str(source_path),
                ],
                check=True,
                capture_output=True,
            )

            source_audio = source_path.read_bytes()
            merge_audio_files([source_audio, source_audio], output_path, ffmpeg_path=FFMPEG)
            probe = subprocess.run(
                [
                    FFPROBE,
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                    str(output_path),
                ],
                check=True,
                capture_output=True,
                text=True,
            )

            duration_seconds = float(probe.stdout.strip())
            self.assertGreater(duration_seconds, 0.8)
            self.assertLess(duration_seconds, 1.3)

    def test_rejects_empty_audio_list(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(NoAudioFilesError):
                merge_audio_files([], Path(temp_dir) / "merged.mp3", ffmpeg_path=FFMPEG or "ffmpeg")

    @patch.dict("app.services.audio_merge.os.environ", {"FFMPEG_PATH": ""})
    @patch("app.services.audio_merge.shutil.which", return_value=None)
    def test_reports_missing_ffmpeg(self, _which):
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(AudioMergeError):
                merge_audio_files([], Path(temp_dir) / "merged.mp3")


if __name__ == "__main__":
    unittest.main()
