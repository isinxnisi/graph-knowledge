"""Exercise generation and selection through the production studio URLs."""
from contextlib import closing
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import io
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from PIL import Image, ImageDraw

from case_library import blockers
from ledger import Ledger
from publication_thumbnails import FOLDER, LIMIT, PublicationThumbnails, candidate_path
from server import Handler


def frame(timestamp, portrait=False):
    width, height = (180, 320) if portrait else (320, 180)
    color = round(timestamp * 9) % 256
    image = Image.new("RGB", (width, height), (180, color, (color + 80) % 256))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, height // 3, width // 3, height), fill=(18, 46, 73))
    return image


class ThumbnailCandidatesTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.ledger = Ledger(Path(temporary.name))
        self.case, self.run = "a" * 32, "b" * 32
        with self.ledger.db() as db:
            db.execute("INSERT INTO cases(id,title,brief,snapshot,updated) VALUES(?,'Older video','','{}','now')", (self.case,))
            db.execute("""INSERT INTO runs(id,case_id,model,langs,reason,status,progress,created,editions)
                           VALUES(?,?,'test','["ja","en"]','','done','','now','{"ja":{},"en":{}}')""", (self.run, self.case))
        self.media_folder = self.ledger.folder / "cases" / self.case / self.run
        for language in ("ja", "en"):
            folder = self.media_folder / language
            folder.mkdir(parents=True)
            (folder / "video.mp4").write_bytes(b"test-video")
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.ledger, server.access = self.ledger, None
        server.publication_thumbnails = PublicationThumbnails(self.ledger)
        self.server, self.port = server, server.server_port
        worker = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": .05}, daemon=True)
        worker.start()
        self.addCleanup(worker.join)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.url = f"/api/cases/{self.case}/runs/{self.run}/ja/youtube/thumbnail-candidates"

    def fetch(self, method, url, data=None):
        with closing(HTTPConnection("127.0.0.1", self.port, timeout=10)) as client:
            body = None if data is None else json.dumps(data).encode()
            client.request(method, url, body=body, headers={"Content-Type": "application/json"})
            response = client.getresponse()
            return response.status, response.getheader("Content-Type"), response.read()

    def test_scope_selection_and_reopen_with_no_draft_or_youtube_connection(self):
        with patch("publication_thumbnails._duration", return_value=40), \
                patch("publication_thumbnails._frame", side_effect=lambda _movie, at: frame(at)) as decode:
            status, _, raw = self.fetch("GET", self.url)
            self.assertEqual((status, json.loads(raw)), (200, {"candidates": [], "selectedId": None, "duration": 40,
                                                             "design": {"status": "idle", "error": None}}))
            self.assertFalse((self.media_folder / "ja" / FOLDER).exists())
            decode.assert_not_called()
            status, _, raw = self.fetch("POST", self.url, {"action": "generate"})
            self.assertEqual(status, 200)
            variants = json.loads(raw)
            self.assertEqual(len(variants["candidates"]), 3)
            self.assertIsNone(variants["selectedId"])
            image = variants["candidates"][0]
            self.assertEqual((image["layout"], image["width"], image["height"]), ("frame", 1280, 720))
            status, mime, data = self.fetch("GET", image["url"])
            self.assertEqual((status, mime, Image.open(io.BytesIO(data)).size), (200, "image/jpeg", (1280, 720)))
            self.assertEqual(self.fetch("GET", image["url"].replace("/ja/", "/en/"))[0], 404)
            self.assertEqual(self.fetch("POST", self.url.replace("/ja/", "/en/"),
                                        {"action": "select", "candidateId": image["id"]})[0], 400)
            status, _, raw = self.fetch("POST", self.url, {"action": "select", "candidateId": image["id"]})
            self.assertEqual((status, json.loads(raw)["selectedId"]), (200, image["id"]))
            self.server.publication_thumbnails = PublicationThumbnails(self.ledger)
            self.assertEqual(json.loads(self.fetch("GET", self.url)[2])["selectedId"], image["id"])
            self.assertEqual(candidate_path(self.ledger, self.case, self.run, "ja", image["id"]).read_bytes(), data)

    def test_capture_to_last_frame_preserves_selected_candidate_under_limit(self):
        english = self.url.replace("/ja/", "/en/")
        with patch("publication_thumbnails._duration", return_value=100), \
                patch("publication_thumbnails._frame", side_effect=lambda _movie, at: frame(at, portrait=True)):
            status, _, raw = self.fetch("POST", english, {"action": "capture", "time": 0})
            self.assertEqual(status, 200)
            initial = json.loads(raw)["candidates"][0]
            self.assertEqual((initial["time"], initial["width"], initial["height"]), (0, 720, 1280))
            self.assertEqual(self.fetch("POST", english, {"action": "select", "candidateId": initial["id"]})[0], 200)
            self.assertEqual(self.fetch("POST", english, {"action": "capture", "time": True})[0], 400)
            self.assertEqual(self.fetch("POST", english, {"action": "capture", "time": 101})[0], 400)
            for second in range(1, LIMIT + 2):
                self.assertEqual(self.fetch("POST", english, {"action": "capture", "time": second})[0], 200)
            status, _, raw = self.fetch("POST", english, {"action": "capture", "time": 100})
            result = json.loads(raw)
            self.assertEqual((status, result["selectedId"], len(result["candidates"])), (200, initial["id"], LIMIT))
            self.assertAlmostEqual(result["candidates"][1]["time"], 99.92)
            self.assertEqual(len(list((self.media_folder / "en" / FOLDER).glob("*.jpg"))), LIMIT)
            self.assertEqual(self.fetch("GET", initial["url"])[0], 200)
            with self.ledger.db() as db:
                db.execute("UPDATE cases SET trashed_at='now' WHERE id=?", (self.case,))
            self.assertEqual(self.fetch("POST", english, {"action": "capture", "time": 4})[0], 400)
            self.assertEqual(self.fetch("GET", initial["url"])[0], 200)

    def test_design_uses_target_edition_and_preserves_selection(self):
        english = self.url.replace("/ja/", "/en/")
        (self.media_folder / "ja/subtitles.srt").write_text("別の言語", encoding="utf-8")
        (self.media_folder / "en/subtitles.srt").write_text("Words from the chosen film.", encoding="utf-8")
        note = "Let the tracks lead to the door."

        def author(work, brief, model, effort, progress):
            edition = json.loads((work / "edition.json").read_text(encoding="utf-8"))
            self.assertEqual((edition["script"], edition["language"], edition["editorNote"]),
                             ("Words from the chosen film.", "en", note))
            self.assertEqual(len(list((work / "frames").glob("*.jpg"))), 8)
            Image.new("RGB", tuple(edition["size"]), "ivory").save(work / "thumbnail.png")

        with patch("publication_thumbnails._duration", return_value=40), \
                patch("publication_thumbnails._frame", side_effect=lambda movie, at: frame(at)), \
                patch("thumbnail_design.run_author", side_effect=author) as writer:
            item = json.loads(self.fetch("POST", english, {"action": "capture", "time": 1})[2])["candidates"][0]
            self.fetch("POST", english, {"action": "select", "candidateId": item["id"]})
            self.assertEqual(self.fetch("POST", english, {"action": "design", "note": "x"*501})[0], 400)
            for instruction in (note, "duplicate"):
                response = self.fetch("POST", english, {"action": "design", "note": instruction})
                self.assertEqual(json.loads(response[2])["design"]["status"], "queued")
            self.server.publication_thumbnails.work_once()
            writer.assert_called_once()
            self.assertFalse(self.server.publication_thumbnails.work_once())
            result = json.loads(self.fetch("GET", english)[2])
            self.assertEqual((result["design"]["status"], result["selectedId"]), ("ready", item["id"]))
            art = next(c for c in result["candidates"] if c["layout"] == "design")
            self.assertEqual(Image.open(io.BytesIO(self.fetch("GET", art["url"])[2])).size, (1280, 720))
            self.assertFalse(json.loads(self.fetch("GET", self.url)[2])["candidates"])
            self.server.publication_thumbnails = PublicationThumbnails(self.ledger)
            self.assertEqual(json.loads(self.fetch("POST", english, {"action": "select", "candidateId": art["id"]})[2])
                             ["selectedId"], art["id"])

    def test_design_failure_and_changed_source_can_retry(self):
        with patch("publication_thumbnails._duration", return_value=40), \
                patch("publication_thumbnails.design", side_effect=ValueError("画像を確認してください。")) as design:
            self.fetch("POST", self.url, {"action": "design"})
            (self.media_folder / "ja/video.mp4").write_bytes(b"replacement")
            self.server.publication_thumbnails.work_once()
            design.assert_not_called()
            self.assertEqual(json.loads(self.fetch("GET", self.url)[2])["design"]["status"], "failed")
            self.fetch("POST", self.url, {"action": "design"})
            self.server.publication_thumbnails.work_once()
            design.assert_called_once()
            result = json.loads(self.fetch("GET", self.url)[2])
            self.assertEqual(result["design"]["error"], "画像を確認してください。")
            self.assertEqual(result["candidates"], [])

    def test_older_portrait_without_subtitles_uses_its_own_narration(self):
        plan = {"titles": {"ja": "同じ題名"}, "scenes": [{"ja": {"narration": "選んだ版の結末"}}]}
        with self.ledger.db() as db:
            db.execute("UPDATE runs SET plan=? WHERE id=?", (json.dumps(plan), self.run))
            db.execute("""INSERT INTO runs(id,case_id,model,langs,reason,status,progress,created,plan,editions)
                          SELECT ?,case_id,model,langs,reason,status,progress,'tomorrow',?,editions FROM runs WHERE id=?""",
                       ("c"*32, json.dumps({"titles": plan["titles"], "scenes": []}), self.run))

        def portrait(work, *_):
            edition = json.loads((work / "edition.json").read_text(encoding="utf-8"))
            self.assertEqual((edition["script"], edition["size"]), ("選んだ版の結末", [720, 1280]))
            Image.new("RGB", (720, 1280), "ivory").save(work / "thumbnail.png")

        with patch("publication_thumbnails._duration", return_value=40), \
                patch("publication_thumbnails._frame", side_effect=lambda movie, at: frame(at, portrait=True)), \
                patch("thumbnail_design.run_author", side_effect=portrait):
            self.fetch("POST", self.url, {"action": "design"})
            self.server.publication_thumbnails.work_once()
            result = json.loads(self.fetch("GET", self.url)[2])
            self.assertEqual(result["design"]["status"], "ready")
            self.assertEqual((result["candidates"][0]["width"], result["candidates"][0]["height"]), (720, 1280))

    def test_interrupted_author_releases_case_and_can_be_requested_again(self):
        with patch("publication_thumbnails._duration", return_value=40):
            self.fetch("POST", self.url, {"action": "design"})
            with self.ledger.db() as db:
                self.assertTrue(any("サムネイル" in reason for reason in blockers(db, self.case, permanent=False)))
                db.execute("UPDATE thumbnail_designs SET status='running' WHERE case_id=?", (self.case,))
            self.server.publication_thumbnails = PublicationThumbnails(self.ledger)
            result = json.loads(self.fetch("GET", self.url)[2])
            self.assertEqual(result["design"]["status"], "failed")
            with self.ledger.db() as db:
                self.assertFalse(blockers(db, self.case, permanent=False))
            result = json.loads(self.fetch("POST", self.url, {"action": "design"})[2])
            self.assertEqual(result["design"]["status"], "queued")


if __name__ == "__main__":
    unittest.main()
