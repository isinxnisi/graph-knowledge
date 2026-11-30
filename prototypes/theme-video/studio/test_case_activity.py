"""Keep production list dates tied to user operations or finished editions."""
import json
import os
from pathlib import Path
import tempfile
from unittest import TestCase
from unittest.mock import patch

import case_activity
from ledger import Ledger


class CaseActivityTest(TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.ledger = Ledger(self.root)
        self.snapshot = {"themeId": "theme:one", "title": "テーマ", "revision": 1}

    def test_japanese_and_english_work_updates_activity_including_unadopted_editions(self):
        def submit(case=None, **data):
            path = "/api/cases" if case is None else f"/api/cases/{case}/runs"
            return self.ledger.submit(path, {"model": "fixture", **data}, lambda *_: self.snapshot,
                                      lambda: [{"id": "fixture", "available": True}], case)

        def produce(_snapshot, _brief, _model, folder, lang, **kwargs):
            output = folder / lang
            output.mkdir()
            (output / "video.mp4").write_bytes(b"edition")
            (output / "subtitles.srt").write_text("", encoding="utf-8")
            (output / "timings.json").write_text("[]", encoding="utf-8")
            return {"titles": {lang: "作品"}, "scenes": []}

        first_at, second_at, english_at = (f"2026-01-0{day}T00:00:00+00:00" for day in (3, 4, 5))
        with patch("ledger.clock", return_value=first_at), patch("case_activity.time", return_value=case_activity.timestamp(first_at)):
            first = submit(themeId="theme:one", revision=1, requestId="first-case")
            self.assertTrue(self.ledger.process_next(None, None, produce=produce))
        with patch("ledger.clock", return_value=second_at), patch("case_activity.time", return_value=case_activity.timestamp(second_at)):
            second = submit(themeId="theme:one", revision=1, requestId="second-case")
            self.assertTrue(self.ledger.process_next(None, None, produce=produce))
        with patch("ledger.clock", return_value=english_at), patch("case_activity.time", return_value=case_activity.timestamp(english_at)):
            submit(first["id"], parent=first["runId"], language="en", requestId="first-english")
            self.assertTrue(self.ledger.process_next(None, None, produce=produce))
        listing = self.ledger.list_cases()
        self.assertEqual([item["id"] for item in listing[:2]], [second["id"], first["id"]])
        newest_english = listing[1]
        self.assertEqual(newest_english["created"], first_at)
        self.assertEqual(newest_english["activity"]["at"], english_at)
        self.assertEqual((newest_english["activity"]["kind"], newest_english["activity"]["lang"]), ("edition_ready", "en"))
        self.ledger.update_case_library(first["id"], {"rating": 7})
        after_rating = self.ledger.list_cases()[1]
        self.assertEqual(after_rating["activity"], newest_english["activity"])
        self.assertEqual(after_rating["updated"], newest_english["updated"])

    def test_legacy_completion_uses_bounded_file_time_and_not_generic_updated(self):
        case, run = "a" * 32, "b" * 32
        with self.ledger.db() as db:
            db.execute("INSERT INTO cases(id,title,brief,snapshot,created,updated) VALUES(?,?,?,?,?,?)",
                       (case, "テーマ", "", json.dumps(self.snapshot), "2025-06-01", "2025-06-06"))
            db.execute("""INSERT INTO runs(id,case_id,model,langs,reason,status,progress,created,editions)
                          VALUES(?,?,'fixture','["en"]','','done','','2025-06-02','{"en":{}}')""", (run, case))
        movie = self.root / "cases" / case / run / "en" / "video.mp4"
        movie.parent.mkdir(parents=True)
        movie.write_bytes(b"old edition")
        completion = case_activity.timestamp("2025-06-03T17:02:16Z")
        os.utime(movie, (completion, completion))
        derived = self.ledger.list_cases()[0]["activity"]
        self.assertEqual(derived, {"kind": "edition_ready", "lang": "en", "at": "2025-06-03T17:02:16+00:00"})
        restored = case_activity.timestamp("2025-06-09T17:02:16Z")
        os.utime(movie, (restored, restored))
        self.assertEqual(self.ledger.list_cases()[0]["activity"]["kind"], "generation_requested")
