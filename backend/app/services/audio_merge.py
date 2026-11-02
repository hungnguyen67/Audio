import os
import shutil
import subprocess
import tempfile
from pathlib import Path


class AudioMergeError(RuntimeError):
    pass


class NoAudioFilesError(AudioMergeError):
    pass


def merge_audio_files(audio_files, output_path, ffmpeg_path=None):
    ffmpeg = ffmpeg_path or shutil.which(os.environ.get("FFMPEG_PATH") or "ffmpeg")
    if not ffmpeg:
        raise AudioMergeError("Không tìm thấy FFmpeg để ghép audio. Hãy cài FFmpeg hoặc cấu hình FFMPEG_PATH.")

    with tempfile.TemporaryDirectory(prefix="audio-merge-") as temp_dir:
        working_dir = Path(temp_dir)
        playlist = working_dir / "chapters.txt"
        count = 0
        with playlist.open("w", encoding="utf-8", newline="\n") as playlist_file:
            for count, audio in enumerate(audio_files, start=1):
                chapter_path = f"chapter-{count:06d}.mp3"
                (working_dir / chapter_path).write_bytes(audio)
                playlist_file.write(f"file '{chapter_path}'\n")

        if not count:
            raise NoAudioFilesError("Truyện chưa có tập audio nào tạo thành công để tải.")

        merged_path = working_dir / "merged.mp3"
        try:
            result = subprocess.run(
                [
                    ffmpeg,
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-nostdin",
                    "-y",
                    "-f",
                    "concat",
                    "-safe",
                    "0",
                    "-i",
                    str(playlist),
                    "-map",
                    "0:a:0",
                    "-filter:a",
                    "atempo=2.0",
                    "-vn",
                    "-c:a",
                    "libmp3lame",
                    "-q:a",
                    "4",
                    str(merged_path),
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=1800,
                check=False,
            )
        except subprocess.TimeoutExpired as error:
            raise AudioMergeError("Quá thời gian chờ khi ghép audio.") from error
        except OSError as error:
            raise AudioMergeError(f"Không thể chạy FFmpeg: {error}") from error

        if result.returncode:
            details = result.stderr.strip()[-1000:]
            raise AudioMergeError(details or "FFmpeg không thể ghép các tập audio.")
        if not merged_path.is_file() or not merged_path.stat().st_size:
            raise AudioMergeError("FFmpeg không tạo được file audio gộp.")
        shutil.copyfile(merged_path, output_path)
