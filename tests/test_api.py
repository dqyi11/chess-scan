import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import app


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_index_and_health(self):
        r_index = self.client.get("/")
        self.assertEqual(r_index.status_code, 200)
        self.assertIn("Scoresheet to Lichess", r_index.text)

        r_health = self.client.get("/api/health")
        self.assertEqual(r_health.status_code, 200)
        data = r_health.json()
        self.assertTrue(data["ok"])

    def test_validate_endpoint_with_autocorrect(self):
        resp = self.client.post(
            "/api/validate",
            json={
                "raw_text": "1. e4 e5 2. Wf3 Nc6 3. Bc4 Bc5 4. e3 Nf6 5. d4 exd4 6. cxd4",
                "white": "Leo",
                "black": "Maya",
                "event": "Club",
                "result": "*",
            },
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        sans = [m["san"] for m in data["moves"]]
        self.assertEqual(sans[2], "Nf3")
        self.assertEqual(sans[6], "c3")
        self.assertIn('[White "Leo"]', data["pgn"])
        self.assertTrue(data["analysis_url"].startswith("https://lichess.org/analysis/pgn/"))

    @patch("app.scan_scoresheet")
    def test_scan_endpoint(self, mock_scan):
        mock_scan.return_value = {
            "moves_text": "1. e4 c5 2. Wf3 Nc6",
            "white": "Leo",
            "black": "Sam",
            "event": "Practice",
            "date": "2026.12.30",
            "result": "*",
            "notes": "",
        }
        resp = self.client.post(
            "/api/scan",
            json={"image_base64": "data:image/jpeg;base64,/9j/4AAQSkZJRg=="},
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual([m["san"] for m in data["moves"]], ["e4", "c5", "Nf3", "Nc6"])
        self.assertEqual(data["moves"][2]["status"], "corrected")

    @patch("app.import_game_to_lichess")
    def test_lichess_import_endpoint(self, mock_import):
        mock_import.return_value = {"id": "abc12345", "url": "https://lichess.org/abc12345"}
        resp = self.client.post(
            "/api/lichess/import",
            json={"pgn": '1. e4 e5 *'},
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["url"], "https://lichess.org/abc12345")


if __name__ == "__main__":
    unittest.main()
