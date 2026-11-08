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


def _split_regular_content(content, max_size):
    paragraphs = [part.strip() for part in re.split(r"\n\s*\n", content) if part.strip()]
    if not paragraphs:
        paragraphs = [content]

    chunks = []
    current = ""
    for paragraph in paragraphs:
        if len(paragraph) <= max_size:
            if current and len(current) + len(paragraph) + 2 > max_size:
                chunks.append(current)
                current = ""
            current = f"{current}\n\n{paragraph}".strip()
            continue

        while len(paragraph) > max_size:
            cut = paragraph.rfind(" ", 0, max_size)
            cut = cut if cut > 400 else max_size
            piece, paragraph = paragraph[:cut].strip(), paragraph[cut:].strip()
            if current:
                chunks.append(current)
                current = ""
            chunks.append(piece)

        if current and len(current) + len(paragraph) + 2 > max_size:
            chunks.append(current)
            current = ""
        current = f"{current}\n\n{paragraph}".strip()

    if current:
        chunks.append(current)
    return chunks or [content]


def split_tts_content(content, blocklist, max_size=1000):
    normalized = normalize_tts_text(content)
    entries = [
        {
            "word": normalize_tts_text(entry.get("word")),
            "replacement": normalize_tts_text(entry.get("replacement") or ""),
        }
        for entry in blocklist
        if normalize_tts_text(entry.get("word"))
    ]
    if not entries:
        return [
            {"text": text, "is_isolated": False, "replacement": ""}
            for text in _split_regular_content(normalized, max_size)
        ]

    alternatives = sorted({entry["word"] for entry in entries}, key=len, reverse=True)
    matcher = re.compile(
        rf"(?<!\w)(?:{'|'.join(re.escape(word) for word in alternatives)})(?!\w)",
        re.IGNORECASE,
    )
    entries_by_word = {entry["word"].casefold(): entry for entry in entries}
    matches = list(matcher.finditer(normalized))
    if not matches:
        return [
            {"text": text, "is_isolated": False, "replacement": ""}
            for text in _split_regular_content(normalized, max_size)
        ]

    isolated_indices = {1} if len(matches) == 3 else set(range(len(matches)))
    chunks = []
    position = 0

    def append_normal(text):
        if not text.strip():
            return
        chunks.extend(
            {"text": part, "is_isolated": False, "replacement": ""}
            for part in _split_regular_content(text, max_size)
        )

    for index, match in enumerate(matches):
        if index not in isolated_indices:
            continue
        append_normal(normalized[position:match.start()])
        entry = entries_by_word[match.group().casefold()]
        chunks.append({
            "text": match.group(),
            "is_isolated": True,
            "replacement": entry["replacement"],
        })
        position = match.end()

    append_normal(normalized[position:])
    return chunks


def hash_tts_chunk(chunk):
    fingerprint = "\0".join((
        chunk["text"],
        chunk["replacement"],
        "1" if chunk["is_isolated"] else "0",
        "no-silence-v2" if chunk["is_isolated"] else "",
    ))
    return hashlib.sha256(fingerprint.encode("utf-8")).hexdigest()
