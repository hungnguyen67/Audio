import array
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app.services.audio_merge import (
    AudioMergeError,
    NoAudioFilesError,
    concatenate_audio_chunks,
    merge_audio_files,
)


FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")


@unittest.skipUnless(FFMPEG and FFPROBE, "ffmpeg and ffprobe are required for audio merge tests")
class AudioMergeTests(unittest.TestCase):
    def test_trims_edge_silence_from_each_chunk_before_concatenating(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            chunks = []
            for index, frequency in enumerate((440, 660)):
                source_path = temp_path / f"chunk-{index}.mp3"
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
                        f"sine=frequency={frequency}:duration=0.15:sample_rate=24000",
                        "-f",
                        "lavfi",
                        "-i",
                        "anullsrc=r=24000:cl=mono:d=0.6",
                        "-f",
                        "lavfi",
                        "-i",
                        f"sine=frequency={frequency}:duration=0.15:sample_rate=24000",
                        "-filter_complex",
                        "[0:a][1:a][2:a]concat=n=3:v=0:a=1,adelay=600|600,apad=pad_dur=0.6[a]",
                        "-map",
                        "[a]",
                        "-b:a",
                        "48k",
                        str(source_path),
                    ],
                    check=True,
                    capture_output=True,
                )
                chunks.append(source_path.read_bytes())

            output = concatenate_audio_chunks(iter(chunks), ffmpeg_path=FFMPEG)
            output_path = temp_path / "trimmed-continuous.mp3"
            output_path.write_bytes(output)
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
            self.assertGreater(duration_seconds, 1.4)
            self.assertLess(duration_seconds, 1.9)

    def test_concatenates_tts_chunks_into_one_continuous_mp3(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            chunks = []
            for index, frequency in enumerate((440, 660)):
                source_path = temp_path / f"chunk-{index}.mp3"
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
                        f"sine=frequency={frequency}:duration=0.6:sample_rate=24000",
                        "-ac",
                        "1",
                        "-b:a",
                        "48k",
                        str(source_path),
                    ],
                    check=True,
                    capture_output=True,
                )
                chunks.append(source_path.read_bytes())

            output = concatenate_audio_chunks(chunks, ffmpeg_path=FFMPEG)
            output_path = temp_path / "continuous.mp3"
            output_path.write_bytes(output)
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
            self.assertGreater(duration_seconds, 1.05)
            self.assertLess(duration_seconds, 1.4)

            pcm = subprocess.run(
                [
                    FFMPEG,
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-i",
                    str(output_path),
                    "-f",
                    "s16le",
                    "-acodec",
                    "pcm_s16le",
                    "-ar",
                    "24000",
                    "-ac",
                    "1",
                    "pipe:1",
                ],
                check=True,
                capture_output=True,
            ).stdout
            samples = array.array("h")
            samples.frombytes(pcm)
            boundary_sample = 600 * 24
            window_size = 240
            boundary_windows = [
                samples[offset:offset + window_size]
                for offset in range(boundary_sample - 1200, boundary_sample + 1200, window_size)
            ]
            minimum_rms = min(
                (sum(sample * sample for sample in window) / len(window)) ** 0.5
                for window in boundary_windows
            )
            self.assertGreater(minimum_rms, 200)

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
