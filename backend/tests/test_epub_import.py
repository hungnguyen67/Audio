import io
import unittest
from zipfile import ZIP_DEFLATED, ZipFile

from app.services.epub_import import import_epub


def build_epub(chapter_count=2):
    manifest_items = [
        '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    ]
    spine_items = []
    toc_items = []
    files = {
        "META-INF/container.xml": (
            '<?xml version="1.0"?>'
            '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
            '<rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>'
        ),
        "OPS/book.opf": (
            '<package xmlns="http://www.idpf.org/2007/opf">'
            '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
            '<dc:title>Truyện mẫu</dc:title></metadata>'
        ),
    }
    for number in range(1, chapter_count + 1):
        chapter_id = f"chapter-{number}"
        href = f"{chapter_id}.xhtml"
        manifest_items.append(
            f'<item id="{chapter_id}" href="{href}" media-type="application/xhtml+xml"/>'
        )
        spine_items.append(f'<itemref idref="{chapter_id}"/>')
        title = {1: "Mở đầu", 2: "Chương Hai"}.get(number, f"Chương {number}")
        toc_items.append(f'<li><a href="{href}#part">{title}</a></li>')
        files[f"OPS/{href}"] = (
            f"<html><body><h1>Đầu đề {number}</h1>"
            f"<p>Nội dung chương {number}.</p></body></html>"
        )
    files["OPS/book.opf"] += (
        "<manifest>" + "".join(manifest_items) + "</manifest>"
        "<spine>" + "".join(spine_items) + "</spine></package>"
    )
    files["OPS/nav.xhtml"] = (
        "<html><body><nav><ol>" + "".join(toc_items) + "</ol></nav></body></html>"
    )
    buffer = io.BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
        for path, content in files.items():
            archive.writestr(path, content)
    return buffer.getvalue()


class EpubImportTests(unittest.TestCase):
    def test_imports_chapters_in_spine_order_and_uses_toc_titles(self):
        result = import_epub(build_epub())

        self.assertEqual(result["storyTitle"], "Truyện mẫu")
        self.assertEqual([chapter["chapterNumber"] for chapter in result["chapters"]], [1, 2])
        self.assertEqual([chapter["title"] for chapter in result["chapters"]], ["Mở đầu", "Chương Hai"])
        self.assertIn("Nội dung chương 1.", result["chapters"][0]["content"])
        self.assertIn("Nội dung chương 2.", result["chapters"][1]["content"])

    def test_imports_all_71_chapters(self):
        result = import_epub(build_epub(71))

        self.assertEqual(len(result["chapters"]), 71)
        self.assertEqual(result["chapters"][-1]["chapterNumber"], 71)
        self.assertEqual(result["chapters"][-1]["title"], "Chương 71")

    def test_rejects_non_epub_file(self):
        with self.assertRaisesRegex(ValueError, "không phải EPUB"):
            import_epub(b"not an epub")


if __name__ == "__main__":
    unittest.main()
