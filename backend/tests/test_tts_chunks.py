import unittest

from app.services.tts_chunks import (
    hash_tts_chunk,
    normalize_tts_text,
    split_tts_content,
)


class TtsChunksTests(unittest.TestCase):
    def test_normalizes_unicode_controls_and_repeated_whitespace(self):
        self.assertEqual(
            normalize_tts_text("A\u0301\t  B\x00\n\n\nC"),
            "Á B\n\nC",
        )

    def test_sensitive_word_is_isolated_and_matches_case_insensitively(self):
        chunks = split_tts_content(
            "Trước TỪ nhạy cảm sau.",
            [{"word": "từ nhạy cảm", "replacement": "cụm thay thế"}],
        )
        self.assertEqual(
            chunks,
            [
                {"text": "Trước", "is_isolated": False, "replacement": ""},
                {"text": "TỪ nhạy cảm", "is_isolated": True, "replacement": "cụm thay thế"},
                {"text": "sau.", "is_isolated": False, "replacement": ""},
            ],
        )

    def test_sensitive_word_uses_whole_word_boundaries(self):
        chunks = split_tts_content(
            "cat scatter cat",
            [{"word": "cat", "replacement": ""}],
        )
        self.assertEqual(
            [chunk["text"] for chunk in chunks],
            ["cat", "scatter", "cat"],
        )
        self.assertEqual([chunk["is_isolated"] for chunk in chunks], [True, False, True])

    def test_three_matches_isolates_the_middle_match(self):
        chunks = split_tts_content(
            "đầu X giữa X cuối X hết",
            [{"word": "X", "replacement": "ích"}],
        )
        self.assertEqual(
            chunks,
            [
                {"text": "đầu X giữa", "is_isolated": False, "replacement": ""},
                {"text": "X", "is_isolated": True, "replacement": "ích"},
                {"text": "cuối X hết", "is_isolated": False, "replacement": ""},
            ],
        )

    def test_regular_content_still_obeys_chunk_size(self):
        chunks = split_tts_content("a " * 1200, [], max_size=1000)
        self.assertTrue(all(len(chunk["text"]) <= 1000 for chunk in chunks))

    def test_chunk_hash_changes_when_replacement_changes(self):
        source = split_tts_content("word", [{"word": "word", "replacement": "first"}])[0]
        changed = split_tts_content("word", [{"word": "word", "replacement": "second"}])[0]
        self.assertNotEqual(hash_tts_chunk(source), hash_tts_chunk(changed))

if __name__ == "__main__":
    unittest.main()
