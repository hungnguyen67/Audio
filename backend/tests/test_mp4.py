import unittest

from app.services.mp4 import has_video_track


def _box(box_type, content):
    size = 8 + len(content)
    return size.to_bytes(4, "big") + box_type + content


def _video_file(handler):
    hdlr = _box(b"hdlr", b"\0" * 8 + handler + b"\0" * 4)
    mdia = _box(b"mdia", hdlr)
    trak = _box(b"trak", mdia)
    moov = _box(b"moov", trak)
    return _box(b"ftyp", b"isom\0\0\0\0isom") + moov


class Mp4Tests(unittest.TestCase):
    def test_detects_video_track(self):
        self.assertTrue(has_video_track(_video_file(b"vide")))

    def test_rejects_audio_only_file(self):
        self.assertFalse(has_video_track(_video_file(b"soun")))

    def test_rejects_mp4_without_track_metadata(self):
        self.assertFalse(has_video_track(_box(b"ftyp", b"isom\0\0\0\0isom")))


if __name__ == "__main__":
    unittest.main()
