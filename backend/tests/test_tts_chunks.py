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

    def test_rejects_invalid_max_words(self):
        for max_words in (0, -1, 1.5, True):
            with self.subTest(max_words=max_words):
                with self.assertRaisesRegex(ValueError, "max_words phải là số nguyên lớn hơn 0"):
                    split_tts_content("một hai ba", max_words=max_words)

    def test_regular_content_splits_only_between_words(self):
        chunks = split_tts_content("từ " * 1200, max_words=30)
        self.assertTrue(all(20 <= len(chunk["text"].split()) <= 30 for chunk in chunks))
        self.assertEqual(" ".join(chunk["text"] for chunk in chunks), " ".join(["từ"] * 1200))

    def test_short_paragraphs_are_grouped_into_twenty_to_thirty_word_chunks(self):
        paragraphs = [f"Đây là đoạn văn ngắn số {index}." for index in range(1, 101)]

        chunks = split_tts_content("\n\n".join(paragraphs), max_words=30)

        self.assertTrue(all(20 <= len(chunk["text"].split()) <= 30 for chunk in chunks))
        self.assertEqual(
            " ".join(" ".join(chunk["text"].split()) for chunk in chunks),
            " ".join("\n\n".join(paragraphs).split()),
        )

    def test_long_paragraph_chunks_stay_within_word_range(self):
        sentence = "Đây là một câu dài để kiểm tra ranh giới chunk trong văn bản đọc truyện."
        content = " ".join([sentence] * 10)

        chunks = split_tts_content(content, max_words=30)

        self.assertTrue(all(20 <= len(chunk["text"].split()) <= 30 for chunk in chunks))
        self.assertEqual(
            " ".join(chunk["text"] for chunk in chunks),
            content,
        )

    def test_story_text_chunks_stay_within_word_range(self):
        first_sentence = (
            "Đương nhiên, tại đây tu luyện bên trong, tô mực cũng không có quên "
            "chiếu cố Chu Trúc Thanh mẹ Chu khanh nguyệt này mỹ phụ nhân."
        )
        second_sentence = (
            "Trải qua tô mực ngày đêm chiếu cố, hiện tại Chu khanh nguyệt là càng ngà."
        )

        chunks = split_tts_content(
            f"{first_sentence} {second_sentence}",
            max_words=30,
        )

        self.assertTrue(all(20 <= len(chunk["text"].split()) <= 30 for chunk in chunks))
        self.assertEqual(
            " ".join(chunk["text"] for chunk in chunks),
            f"{first_sentence} {second_sentence}",
        )

    def test_long_chapter_chunks_stay_under_utf8_byte_limit(self):
        sentence = "Đây là một câu chuyện dài được dùng để kiểm tra việc chia đoạn audio. "
        content = (sentence * (53931 // len(sentence) + 1))[:53931]

        chunks = split_tts_content(content, max_words=30, max_bytes=3000)

        self.assertLessEqual(len(chunks), 100)
        self.assertGreater(len(chunks), 20)
        self.assertTrue(all(len(chunk["text"].encode("utf-8")) <= 3000 for chunk in chunks))
        self.assertEqual(" ".join(chunk["text"] for chunk in chunks), content.strip())

    def test_chunk_hash_changes_when_text_changes(self):
        source = split_tts_content("first")[0]
        changed = split_tts_content("second")[0]
        self.assertNotEqual(hash_tts_chunk(source), hash_tts_chunk(changed))

if __name__ == "__main__":
    unittest.main()
