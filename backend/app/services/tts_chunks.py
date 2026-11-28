import hashlib
import re
import unicodedata


def normalize_tts_text(text):
    normalized = unicodedata.normalize("NFC", str(text or ""))
    normalized = "".join(
        " " if unicodedata.category(char) == "Cc" and char not in "\r\n\t" else char
        for char in normalized
    )
    normalized = normalized.replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
    lines = [re.sub(r"[^\S\n]+", " ", line).strip() for line in normalized.split("\n")]
    normalized = "\n".join(lines)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)
    return normalized.strip()


def _split_regular_content(content, max_words):
    word_spans = list(re.finditer(r"\S+", content))
    if not word_spans:
        return [content] if content else []

    min_words = min(20, max_words)
    chunks = []
    start = 0
    while start < len(word_spans):
        remaining = len(word_spans) - start
        if remaining <= max_words or remaining < min_words * 2:
            chunks.append(content[word_spans[start].start():].strip())
            break

        chunk_count = (remaining + max_words - 1) // max_words
        max_cut = min(max_words, remaining - (chunk_count - 1) * min_words)
        target_cut = (remaining + chunk_count - 1) // chunk_count
        window = word_spans[start:start + max_cut]
        sentence_cuts = [
            index + 1
            for index, word in enumerate(window)
            if re.search(r"""[.!?…！？。]["'”’」』】）)]*$""", word.group())
        ]
        clause_cuts = [
            index + 1
            for index, word in enumerate(window)
            if re.search(r"""[,，;；:：]["'”’」』】）)]*$""", word.group())
        ]

        def preferred_cut(candidates):
            valid = [point for point in candidates if min_words <= point <= max_cut]
            return min(valid, key=lambda point: abs(point - target_cut)) if valid else 0

        cut = preferred_cut(sentence_cuts) or preferred_cut(clause_cuts) or target_cut
        chunks.append(
            content[word_spans[start].start():window[cut - 1].end()].strip()
        )
        start += cut

    return chunks


def split_tts_content(content, max_words=30, max_bytes=None):
    normalized = normalize_tts_text(content)
    chunks = _split_regular_content(normalized, max_words)
    if max_bytes is not None:
        if max_bytes < 1:
            raise ValueError("max_bytes phải lớn hơn 0.")
        if not chunks:
            return []

        def fits_byte_limit(candidate):
            return all(len(chunk.encode("utf-8")) <= max_bytes for chunk in candidate)

        lower = max_words
        while lower > 1 and not fits_byte_limit(chunks):
            lower = max(1, lower // 2)
            chunks = _split_regular_content(normalized, lower)
        if not fits_byte_limit(chunks):
            raise ValueError("Một từ trong nội dung vượt quá giới hạn byte của đoạn TTS.")

        word_count = len(re.findall(r"\S+", normalized))
        upper = max(lower, word_count)
        while lower < upper:
            candidate_limit = (lower + upper + 1) // 2
            candidate_chunks = _split_regular_content(normalized, candidate_limit)
            if fits_byte_limit(candidate_chunks):
                lower = candidate_limit
                chunks = candidate_chunks
            else:
                upper = candidate_limit - 1

    return [
        {"text": text, "is_isolated": False, "replacement": ""}
        for text in chunks
    ]


def hash_tts_chunk(chunk):
    fingerprint = "\0".join((
        chunk["text"],
        chunk["replacement"],
        "1" if chunk["is_isolated"] else "0",
        "no-silence-v2" if chunk["is_isolated"] else "",
    ))
    return hashlib.sha256(fingerprint.encode("utf-8")).hexdigest()
