import hashlib
import re
import unicodedata

_CONTROL_CHARS = str.maketrans(dict.fromkeys(
    (*range(9), *range(11, 13), *range(14, 32), *range(127, 160)),
    " ",
))


def normalize_tts_text(text):
    normalized = unicodedata.normalize("NFC", str(text or "")).translate(_CONTROL_CHARS)
    normalized = normalized.replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
    normalized = "\n".join(
        re.sub(r"[^\S\n]+", " ", line).strip()
        for line in normalized.split("\n")
    )
    return re.sub(r"\n{3,}", "\n\n", normalized).strip()


def _split_regular_content(content, max_words, word_spans):
    if not word_spans:
        return []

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
        sentence_cuts, clause_cuts = [], []
        for point, word in enumerate(window, 1):
            if point < min_words:
                continue
            ending = word.group().rstrip("\"'”’」』】）)]")[-1:]
            if ending in ".!?…！？。":
                sentence_cuts.append(point)
            elif ending in ",，;；:：":
                clause_cuts.append(point)
        candidates = sentence_cuts or clause_cuts
        cut = min(candidates, key=lambda point: abs(point - target_cut)) if candidates else target_cut
        chunks.append(
            content[word_spans[start].start():window[cut - 1].end()].strip()
        )
        start += cut

    return chunks


def split_tts_content(content, max_words=30, max_bytes=None):
    if not isinstance(max_words, int) or isinstance(max_words, bool) or max_words < 1:
        raise ValueError("max_words phải là số nguyên lớn hơn 0.")

    normalized = normalize_tts_text(content)
    word_spans = list(re.finditer(r"\S+", normalized))
    chunks = _split_regular_content(normalized, max_words, word_spans)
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
            chunks = _split_regular_content(normalized, lower, word_spans)
        if not fits_byte_limit(chunks):
            raise ValueError("Một từ trong nội dung vượt quá giới hạn byte của đoạn TTS.")

        upper = max(lower, len(word_spans))
        while lower < upper:
            candidate_limit = (lower + upper + 1) // 2
            candidate_chunks = _split_regular_content(normalized, candidate_limit, word_spans)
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
