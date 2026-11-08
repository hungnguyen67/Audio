from concurrent.futures import ThreadPoolExecutor
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

MAX_PARALLEL_CHAPTERS = 4


class AudioMergeError(RuntimeError):
    pass


class NoAudioFilesError(AudioMergeError):
    pass


def _run_ffmpeg(arguments):
    try:
        result = subprocess.run(
            arguments,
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


def _speed_up_chapter(ffmpeg, source_path, output_path):
    _run_ffmpeg(
        [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            "-i",
            str(source_path),
            "-map",
            "0:a:0",
            "-filter:a",
            "atempo=2.0",
            "-vn",
            "-c:a",
            "libmp3lame",
            "-q:a",
            "4",
            str(output_path),
        ]
    )
    if not output_path.is_file() or not output_path.stat().st_size:
        raise AudioMergeError("FFmpeg không tạo được file audio chương.")


def _trim_chunk_silence(ffmpeg, source_path, output_path):
    _run_ffmpeg(
        [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            "-i",
            str(source_path),
            "-map",
            "0:a:0",
            "-af",
            (
                "silenceremove="
                "start_periods=1:start_duration=0.1:start_threshold=-50dB:start_silence=0.05,"
                "areverse,asetpts=PTS-STARTPTS,"
                "silenceremove="
                "start_periods=1:start_duration=0.1:start_threshold=-50dB:start_silence=0.08,"
                "areverse,asetpts=PTS-STARTPTS,"
                "asetpts=PTS-STARTPTS"
            ),
            "-vn",
            "-c:a",
            "pcm_s16le",
            "-ar",
            "24000",
            "-ac",
            "1",
            str(output_path),
        ]
    )
    if not output_path.is_file() or not output_path.stat().st_size:
        raise AudioMergeError("FFmpeg không tạo được đoạn audio đã xử lý.")


def concatenate_audio_chunks(audio_chunks, ffmpeg_path=None):
    ffmpeg = ffmpeg_path or shutil.which(os.environ.get("FFMPEG_PATH") or "ffmpeg")
    if not ffmpeg:
        raise AudioMergeError(
            "Không tìm thấy FFmpeg để nối các đoạn audio. "
            "Hãy cài FFmpeg hoặc cấu hình FFMPEG_PATH."
        )

    with tempfile.TemporaryDirectory(prefix="audio-chunks-") as temp_dir:
        working_dir = Path(temp_dir)
        playlist = working_dir / "chunks.txt"
        output_path = working_dir / "chapter.mp3"
        chunk_paths = []
        chunk_count = 0
        for chunk_count, audio in enumerate(audio_chunks, start=1):
            chunk_path = working_dir / f"chunk-{chunk_count:06d}.mp3"
            trimmed_path = working_dir / f"trimmed-{chunk_count:06d}.wav"
            chunk_path.write_bytes(audio)
            chunk_paths.append((chunk_path, trimmed_path))

        if not chunk_count:
            raise NoAudioFilesError("Không có đoạn audio để nối.")

        with ThreadPoolExecutor(
            max_workers=min(MAX_PARALLEL_CHAPTERS, chunk_count),
            thread_name_prefix="audio-trim",
        ) as executor:
            futures = [
                executor.submit(_trim_chunk_silence, ffmpeg, chunk_path, trimmed_path)
                for chunk_path, trimmed_path in chunk_paths
            ]
            for future in futures:
                future.result()

        with playlist.open("w", encoding="utf-8", newline="\n") as playlist_file:
            for _, trimmed_path in chunk_paths:
                playlist_file.write(f"file '{trimmed_path.name}'\n")

        _run_ffmpeg(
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
                "-vn",
                "-af",
                "asetpts=N/SR/TB",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "48k",
                "-ar",
                "24000",
                "-ac",
                "1",
                str(output_path),
            ]
        )
        if not output_path.is_file() or not output_path.stat().st_size:
            raise AudioMergeError("FFmpeg không tạo được audio đã nối.")
        return output_path.read_bytes()


def merge_audio_files(audio_files, output_path, ffmpeg_path=None):
    ffmpeg = ffmpeg_path or shutil.which(os.environ.get("FFMPEG_PATH") or "ffmpeg")
    if not ffmpeg:
        raise AudioMergeError("Không tìm thấy FFmpeg để ghép audio. Hãy cài FFmpeg hoặc cấu hình FFMPEG_PATH.")

    with tempfile.TemporaryDirectory(prefix="audio-merge-") as temp_dir:
        working_dir = Path(temp_dir)
        chapters = []
        count = 0
        for count, audio in enumerate(audio_files, start=1):
            source_path = working_dir / f"chapter-{count:06d}.mp3"
            sped_up_path = working_dir / f"chapter-{count:06d}-2x.mp3"
            source_path.write_bytes(audio)
            chapters.append((source_path, sped_up_path))

        if not count:
            raise NoAudioFilesError("Truyện chưa có tập audio nào tạo thành công để tải.")

        with ThreadPoolExecutor(
            max_workers=min(MAX_PARALLEL_CHAPTERS, count),
            thread_name_prefix="audio-merge",
        ) as executor:
            futures = [
                executor.submit(_speed_up_chapter, ffmpeg, source_path, sped_up_path)
                for source_path, sped_up_path in chapters
            ]
            for future in futures:
                future.result()

        playlist = working_dir / "chapters-2x.txt"
        with playlist.open("w", encoding="utf-8", newline="\n") as playlist_file:
            for _, sped_up_path in chapters:
                playlist_file.write(f"file '{sped_up_path.name}'\n")

        _run_ffmpeg(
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
                "-c:a",
                "copy",
                "-f",
                "mp3",
                str(output_path),
            ]
        )
        if not Path(output_path).is_file() or not Path(output_path).stat().st_size:
            raise AudioMergeError("FFmpeg không tạo được file audio gộp.")
