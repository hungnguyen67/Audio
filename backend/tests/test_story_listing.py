from datetime import datetime
import unittest
from unittest.mock import Mock, patch

from app.main import AudioHandler


class StoryListingTests(unittest.TestCase):
    @patch("app.main.get_connection")
    def test_lists_stories_and_chapters_with_one_query(self, get_connection):
        created_at = datetime(2026, 12, 10, 10, 0)
        cursor = Mock()
        cursor.fetchall.return_value = [
            {
                "story_id": "story-1",
                "story_title": "Story",
                "story_description": "Description",
                "story_created_at": created_at,
                "chapter_id": "chapter-1",
                "chapter_number": 1,
                "chapter_title": "Chapter",
                "chapter_created_at": created_at,
                "audio_id": "audio-1",
            },
            {
                "story_id": "story-2",
                "story_title": "Empty story",
                "story_description": "",
                "story_created_at": created_at,
                "chapter_id": None,
                "chapter_number": None,
                "chapter_title": None,
                "chapter_created_at": None,
                "audio_id": None,
            },
        ]
        connection = Mock()
        connection.cursor.return_value = cursor
        get_connection.return_value = connection

        stories = AudioHandler.__new__(AudioHandler).list_stories()

        cursor.execute.assert_called_once()
        self.assertEqual(len(stories), 2)
        self.assertEqual(stories[0]["created_at"], created_at.isoformat())
        self.assertEqual(
            stories[0]["chapters"],
            [{
                "id": "chapter-1",
                "number": 1,
                "title": "Chapter",
                "audioCount": 1,
                "audioUrl": "/api/audio/audio-1?download=1",
                "createdAt": created_at.isoformat(),
            }],
        )
        self.assertEqual(stories[1]["chapters"], [])
        cursor.close.assert_called_once()
        connection.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
