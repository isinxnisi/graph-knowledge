import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import uuid

from editor import _DATA_NOTICE, _writer_events, WriterInputTooLarge
from ledger import Ledger
from x_posting import (
    EDITORIAL_PROMPT_VERSION, ENGLISH_ADAPTATION, EXAMPLES, INSTRUCTION, JAPANESE_LAYOUT_INSTRUCTION, MATERIAL_DATA_NOTICE,
    XBridgeError, XPosting, evidence_options, resolve_evidence, writing_context,
)
from x_posting_materials import _read_records, reading_package

ENV = "beta"
THEME = "theme:grounded-x"
ACCOUNT = "1869472122270123456"
VIDEO = {"videoId": "demoVideo11", "videoLanguage": "ja", "channelId": "UC" + "a" * 22}
MODEL = {"model": "gpt-6.2-sol", "effort": "medium", "instruction": "theme-x-v1", "inputHash": "a" * 64,
         "output": "{}", "usage": {"input_tokens": 80, "output_tokens": 25}}
SNAPSHOT = {
    "theme": {"id": THEME, "revision": 7, "content": {"title": "固定版", "description": "正式な本文"}},
    "presentation": {"story": ["根拠の読解に必要な文脈"]},
    "records": [{
        "record": {"id": "record:test", "revision": 2, "content": {"evidence": [
            {"source": {"id": "source:test", "revision": 3}, "stance": "support",
             "locator": "第4節", "excerpt": "原文は条件Aに限定。"},
            {"source": {"id": "source:test", "revision": 3}, "stance": "contradict",
             "locator": "第7節", "excerpt": "別地域では未確認。"},
        ]}},
        "sources": [{"id": "source:test", "revision": 3, "content": {"url": "https://example.org/evidence"}}],
    }],
}
OUTPUT = {"body": "条件Aでは結果が変わった。", "fact": "条件A限定", "evidence": [{"key": "1", "excerpt": "条件Aに限定"}]}


class MockVideos:
    def summary(self, *, active_only=False):
        return {"items": [{"themeId": THEME, "videoId": VIDEO["videoId"], "lang": "ja", "channelId": VIDEO["channelId"]},
                          {"themeId": "theme:name-only", "title": "固定版", "videoId": None}]}


class FakeVault:
    def seal(self, text):
        return bytes(ord(char) ^ 42 for char in text)

    def open(self, blob):
        return "".join(chr(byte ^ 42) for byte in blob)


class XStudioTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.ledger = Ledger(Path(self.folder.name))
        self.payloads, self.writes, self.receipts = [], [], {}
        self.fail_delivery = False
        self.video_state = "public"
        self.writer_error = None
        self.service = self.studio()
        self.service.configure(ENV, {"secret": "mock_" * 10})

    def studio(self):
        return XPosting(self.ledger, MockVideos(), vault=FakeVault(), bridge=self.bridge,
                        writer=self.writer, snapshot=lambda env, ident, lang: SNAPSHOT)

    def writer(self, payload):
        self.payloads.append(payload)
        if self.writer_error:
            raise RuntimeError(self.writer_error)
        return OUTPUT, MODEL

    def bridge(self, env, query=None, command=None):
        self.assertEqual(env, ENV)
        if command is None:
            if query and query.get("history"):
                return {"history": [{"body": "旧版の別の切り口"}]}
            account = {"id": ACCOUNT, "mode": "draft", "paused": True,
                       "settings": {"languages": ["ja"], "daily": 2, "times": ["09:00", "20:00"], "horizon": 7}}
            return {"account": account, "accounts": [account], "excluded": [], "inventory": [], "draftCount": 0,
                    "schedule": list(self.receipts.values())}
        if command["action"] == "video-check":
            self.assertEqual(command["videos"], [VIDEO])
            return {"videos": [{**VIDEO, "state": self.video_state}]}
        self.writes.append(command)
        ident = command["operationId"]
        receipt = self.receipts.setdefault(ident, {"ok": True, "state": "scheduled", "postId": "same-reservation"})
        if self.fail_delivery:
            self.fail_delivery = False
            raise XBridgeError("UNAVAILABLE", "受領応答が消失", temporary=True)
        return receipt

    def enqueue(self):
        payload = {"operationId": str(uuid.uuid4()), "accountId": ACCOUNT, "themeId": THEME, "language": "ja"}
        self.assertTrue(self.service.request(ENV, payload)["queued"])
        self.assertTrue(self.service.request(ENV, payload)["queued"])
        self.assertTrue(self.service.work_once())
        return payload

    def test_refinement_preserves_the_source_and_survives_a_restart_without_delivery(self):
        post_id = str(uuid.uuid4())
        source = {"id": post_id, "theme_id": THEME, "language": "ja", "version": 3, "state": "draft",
                  "body": "元の投稿本文。", "fact": "元の発見", "evidence": [{"excerpt": "出典の原文"}],
                  "theme_revision": 2, "video_id": VIDEO["videoId"]}
        calls = []

        def bridge(env, query=None, command=None):
            if command:
                calls.append(command["action"])
                self.assertEqual(command["action"], "count")
                return {"length": 42, "valid": True}
            self.assertEqual(query, {"accountId": ACCOUNT, "themeId": THEME, "tab": "draft"})
            return {"account": {"id": ACCOUNT, "buffer_language": "ja"}, "posts": [source], "more": False}

        self.service.bridge = bridge
        payload = {"operationId": str(uuid.uuid4()), "accountId": ACCOUNT, "themeId": THEME, "language": "ja",
                   "refinement": {"postId": post_id, "version": 3, "tab": "draft", "instructions": "冒頭を短く"}}
        self.service.request(ENV, payload)
        self.assertTrue(self.service.work_once())
        self.assertEqual(calls, ["count"])
        self.assertEqual(self.writes, [])
        self.assertEqual(self.payloads[0]["refinement"], {
            "body": source["body"], "fact": source["fact"], "evidence": source["evidence"], "instructions": "冒頭を短く"})
        restarted = self.studio()
        history = {"action": "refinement-history", "accountId": ACCOUNT, "postId": post_id}
        (refinement,) = restarted.action(ENV, history)["refinements"]
        self.assertEqual((refinement["baseVersion"], refinement["baseBody"], refinement["body"]),
                         (3, source["body"], OUTPUT["body"]))
        self.assertEqual(restarted.action(ENV, {**history, "accountId": "2"})["refinements"], [])
        self.assertEqual(restarted.action("production", history)["refinements"], [])
        self.assertEqual(restarted.request(ENV, payload)["state"], "review")
        self.assertFalse(restarted.work_once())

        self.service.request(ENV, {**payload, "operationId": str(uuid.uuid4()),
                                   "refinement": {**payload["refinement"], "version": 2}})
        self.service.work_once()
        self.assertEqual(self.service.local(ENV)["runs"][0]["state"], "failed")
        self.assertEqual(len(self.payloads), 1)

    def test_full_fixed_version_and_delivery_replay_after_studio_restart(self):
        self.fail_delivery = True
        request = self.enqueue()
        payload = self.payloads[0]
        self.assertEqual(payload["theme"], SNAPSHOT)
        self.assertEqual(payload["pastPosts"][0]["body"], "旧版の別の切り口")
        self.assertIn("別地域では未確認。", json.dumps(payload, ensure_ascii=False))
        self.assertEqual(payload["evidenceOptions"], {"1": [0, 0]})
        self.assertTrue(self.service.work_once())
        self.assertEqual(self.service.local(ENV)["runs"][0]["state"], "delivery")
        with self.ledger.db() as db:
            db.execute("UPDATE x_studio_delivery SET next_run=0")
        self.service = self.studio()
        self.assertTrue(self.service.work_once())
        self.assertEqual(self.writes[0], self.writes[1])
        self.assertEqual(self.writes[0]["operationId"], request["operationId"])
        self.assertEqual(self.writes[0]["proposal"]["themeRevision"], 7)
        self.assertEqual(self.writes[0]["proposal"]["evidence"][0]["excerpt"], "条件Aに限定")
        self.assertEqual(len(self.receipts), 1)
        self.assertEqual(self.service.read(ENV, {"accountId": ACCOUNT})["remote"]["schedule"][0]["postId"], "same-reservation")

    def test_saves_exact_excerpt_with_the_correct_source_after_a_wrong_key(self):
        row = SNAPSHOT["records"][0]
        other_source = {"id": "source:other", "revision": 1, "content": {"url": "https://example.org/other"}}
        record = {**row["record"], "id": "record:other", "content": {"evidence": [{
            "source": {"id": other_source["id"], "revision": 1}, "stance": "support", "excerpt": "別の話。",
        }]}}
        snapshot = {**SNAPSHOT, "records": [row, {"record": record, "sources": [other_source]}]}
        output = {**OUTPUT, "evidence": [{"key": "2", "excerpt": "条件Aに限定"}]}
        with patch.object(self.service, "snapshot", return_value=snapshot), \
             patch.object(self.service, "writer", return_value=(output, MODEL)) as writer:
            self.enqueue()
        self.assertTrue(self.service.work_once())
        self.assertEqual(writer.call_count, 1)
        pin, = self.writes[0]["proposal"]["evidence"]
        self.assertEqual((pin["recordId"], pin["sourceId"], pin["excerpt"]),
                         ("record:test", "source:test", "条件Aに限定"))

    def test_preserves_explicit_exact_match_and_rejects_ambiguous_or_changed_excerpts(self):
        first = {"sourceId": "source:test", "excerpt": "条件Aに限定。"}
        options = {
            "1": first,
            "2": {"sourceId": "source:other", "excerpt": "条件Aに限定。"},
            "3": {"sourceId": "source:unrelated", "excerpt": "別の原文。"},
        }
        self.assertEqual(resolve_evidence(options, {"key": "1", "excerpt": "条件Aに限定。"}), first)
        for excerpt in ("条件Aに限定。", "条件Aに適用。", ""):
            with self.subTest(excerpt=excerpt), self.assertRaisesRegex(ValueError, "出典を公開記録から特定できません"):
                resolve_evidence(options, {"key": "3", "excerpt": excerpt})

    def test_retries_rejected_delivery_with_the_same_generated_command(self):
        request = self.enqueue()
        with self.ledger.db() as db:
            command = json.loads(db.execute("SELECT command FROM x_studio_delivery").fetchone()[0])
        with patch.object(self.service, "bridge", side_effect=XBridgeError("INVALID_ARGUMENT", "入力を拒否")):
            self.assertTrue(self.service.work_once())
        failed = self.service.local(ENV)["runs"][0]
        self.assertEqual(failed["state"], "failed")
        self.assertTrue(failed["canRetryDelivery"])
        self.service = self.studio()
        self.service.action(ENV, {"action": "retry-delivery", "operationId": request["operationId"]})
        self.assertTrue(self.service.work_once())
        self.assertEqual(self.writes, [command])
        self.assertEqual(len(self.payloads), 1)
        self.assertFalse(self.service.local(ENV)["runs"][0]["canRetryDelivery"])

    def test_cannot_retry_delivery_when_no_command_was_generated(self):
        self.writer_error = "モデル応答を取得できませんでした。"
        request = self.enqueue()
        self.assertFalse(self.service.local(ENV)["runs"][0]["canRetryDelivery"])
        with self.assertRaisesRegex(ValueError, "再送できる生成済みの投稿案"):
            self.service.action(ENV, {"action": "retry-delivery", "operationId": request["operationId"]})
        self.assertFalse(self.writes)

    def test_automatically_selected_theme_over_input_limit_does_not_block_next_theme(self):
        next_theme = "theme:next"
        next_snapshot = {**SNAPSHOT, "theme": {**SNAPSHOT["theme"], "id": next_theme}}
        request = {"operationId": str(uuid.uuid4()), "accountId": ACCOUNT, "language": "ja"}
        self.service.request(ENV, request)
        with patch.object(self.service, "candidates", return_value=[(THEME, VIDEO), (next_theme, VIDEO)]), \
             patch.object(self.service, "snapshot", side_effect=[SNAPSHOT, next_snapshot]), \
             patch.object(self.service, "writer", side_effect=[WriterInputTooLarge(), (OUTPUT, MODEL)]) as writer:
            self.assertTrue(self.service.work_once())
        self.assertEqual(writer.call_count, 2)
        self.assertTrue(self.service.work_once())
        self.assertEqual(self.writes[0]["proposal"]["themeId"], next_theme)

    def test_requested_theme_over_input_limit_reports_before_delivery(self):
        with patch.object(self.service, "writer", side_effect=WriterInputTooLarge()):
            self.enqueue()
        run = self.service.local(ENV)["runs"][0]
        self.assertEqual(run["state"], "failed")
        self.assertIn("「固定版」の資料がX投稿案の入力上限", run["reason"])
        self.assertFalse(run["canRetryDelivery"])
        self.assertFalse(self.writes)

    def test_skips_ineligible_and_unconfirmed_publication(self):
        for status in ("ineligible", "unknown"):
            with self.subTest(status=status):
                self.video_state = status
                self.enqueue()
                self.assertEqual(self.service.local(ENV)["runs"][0]["state"], "failed")
        self.assertEqual(self.payloads, [])
        self.assertEqual(self.writes, [])

    def test_english_destination_requires_an_english_public_video_and_history(self):
        english = {**VIDEO, "videoId": "englishVid1", "videoLanguage": "en", "channelId": "UC" + "b" * 22}

        def bridge(env, query=None, command=None):
            if command and command["action"] == "video-check":
                self.assertEqual(command["videos"], [english])
                return {"videos": [{**english, "state": "public"}]}
            result = self.bridge(env, query, command)
            if query and query.get("history"):
                self.assertEqual(query["language"], "en")
            elif command is None:
                result["account"]["buffer_language"] = "en"
                result["account"]["settings"]["languages"] = ["en"]
            return result

        self.service.bridge = bridge
        payload = {"accountId": ACCOUNT, "themeId": THEME, "language": "en", "operationId": str(uuid.uuid4())}
        self.service.request(ENV, payload)
        self.assertTrue(self.service.work_once())
        self.assertIn("英語の公開動画", self.service.local(ENV)["runs"][0]["reason"])
        self.assertEqual(self.payloads, [])

        both = MockVideos().summary()["items"] + [{
            "themeId": THEME, "videoId": english["videoId"], "lang": "en", "channelId": english["channelId"],
        }]
        self.service.youtube = SimpleNamespace(summary=lambda: {"items": both})
        self.service.request(ENV, {**payload, "operationId": str(uuid.uuid4())})
        self.assertTrue(self.service.work_once())
        self.assertTrue(self.service.work_once())
        self.assertEqual(self.payloads[0]["language"], "en")
        self.assertEqual(self.writes[0]["proposal"]["videoId"], english["videoId"])
        self.assertEqual(self.writes[0]["proposal"]["videoLanguage"], "en")

    def test_english_adaptation_reads_the_japanese_revision_even_if_latest_changed(self):
        latest = {"theme": {"id": THEME, "revision": 8}, "localeEdition": {"state": "translation-pending"}}
        pending = {**SNAPSHOT, "localeEdition": {"state": "translation-pending"}}
        with patch("editor._fetch", side_effect=[latest, SNAPSHOT, latest, pending]) as fetch:
            self.assertEqual(self.service._snapshot(ENV, THEME, "en", 7), SNAPSHOT)
            self.assertEqual(fetch.call_args.args[0]["revision"], 7)
            with self.assertRaisesRegex(ValueError, "固定版は対象言語で公開されていません"):
                self.service._snapshot(ENV, THEME, "en", 7)

    def prepare_english_adaptation(self):
        english_account = "1869472122270123457"
        english_video = {**VIDEO, "videoId": "englishVid1", "videoLanguage": "en", "channelId": "UC" + "b" * 22}
        pins, _ = evidence_options(SNAPSHOT)
        original = {"id": str(uuid.uuid4()), "version": 3, "theme_id": THEME, "theme_revision": 7,
                    "language": "ja", "adopted_at": "2026-12-04T00:00:00Z", "body": "条件Aで結果が変わった。",
                    "fact": "条件A限定", "evidence": list(pins.values())}

        def bridge(env, query=None, command=None):
            self.assertEqual(env, ENV)
            if command and command["action"] == "video-check":
                self.assertEqual(command["videos"], [english_video])
                return {"videos": [{**english_video, "state": self.video_state}]}
            if command:
                self.writes.append(command)
                return {"state": "draft", "postId": "english-draft"}
            if query.get("history"):
                self.assertEqual(query["language"], "en")
                return {"history": [{"body": "An existing English draft."}]}
            if query["accountId"] == ACCOUNT:
                self.assertEqual((query["themeId"], query["tab"]), (THEME, "adopted"))
                return {"account": {"id": ACCOUNT, "buffer_language": "ja"}, "posts": [original], "more": False}
            self.assertEqual(query["accountId"], english_account)
            return {"account": {"id": english_account, "buffer_language": "en", "buffer_ready": True,
                                "settings": {"languages": ["en"]}}, "excluded": [], "inventory": [], "adoptionEnabled": True}

        self.service.bridge = bridge
        self.service.youtube = SimpleNamespace(summary=lambda: {"items": [
            {"themeId": THEME, "videoId": english_video["videoId"], "lang": "en", "channelId": english_video["channelId"]},
        ]})
        self.service.snapshot = lambda env, ident, lang, revision: {
            **SNAPSHOT, "theme": {"id": ident, "revision": revision, "content": {"title": "Fixed English theme"}},
        }
        return {"accountId": english_account, "themeId": THEME, "language": "en", "operationId": str(uuid.uuid4()),
                "sourceJapanese": {"accountId": ACCOUNT, "postId": original["id"], "version": 3, "tab": "adopted"}}, original

    def test_theme_completion_persists_per_environment_and_posting_account_without_vps_updates(self):
        english = "1869472122270123457"
        request = {"action": "complete-theme", "accountId": ACCOUNT, "themeId": THEME, "title": "固定版", "completed": True}
        with patch.object(self.service, "bridge", side_effect=AssertionError("Completion is local")):
            self.assertTrue(self.service.action(ENV, request)["completed"])
            self.assertTrue(self.service.action("production", {**request, "accountId": english})["completed"])
            restarted = self.studio()
            self.assertEqual(restarted.local(ENV)["completedThemes"], {ACCOUNT: {THEME: "固定版"}})
            self.assertEqual(restarted.local("production")["completedThemes"], {english: {THEME: "固定版"}})
            self.assertFalse(self.service.action(ENV, {**request, "completed": False})["completed"])
            self.assertEqual(restarted.local(ENV)["completedThemes"], {})
            self.assertEqual(restarted.local("production")["completedThemes"], {english: {THEME: "固定版"}})
            with self.assertRaises(ValueError):
                self.service.action(ENV, {**request, "completed": "false"})

    def test_adopted_japanese_post_produces_an_english_draft_with_fixed_evidence_and_review(self):
        payload, original = self.prepare_english_adaptation()
        # Browser values never replace the stored Japanese body.
        payload["sourceJapanese"]["body"] = "ブラウザーから偽の本文"
        catalogue = {"defaultId": "sol", "items": [
            {"id": "sol", "modelId": "gpt-6.2-sol", "effort": "high", "family": "Sol"},
        ]}
        model_output = {"fact": "Condition A", "paragraphs": ["The outcome changed under condition A."],
                        "reviewJapanese": "条件Aでは結果が変わった。"}
        self.service.writer = XPosting._writer
        with (patch.object(XPosting, "models", return_value=catalogue),
              patch("editor._call_writer", return_value=(model_output, {})) as writer):
            self.assertTrue(self.service.request(ENV, payload)["queued"])
            self.assertTrue(self.service.request(ENV, payload)["queued"])
            self.assertTrue(self.service.work_once())
            self.assertTrue(self.service.work_once())
        request = writer.call_args.args[0]
        self.assertTrue(request["prompt"].startswith(ENGLISH_ADAPTATION))
        self.assertIn(_DATA_NOTICE, request["prompt"])
        model_data = json.loads(request["prompt"].split("\n\n"+_DATA_NOTICE+"\n\n")[1])
        self.assertEqual(model_data["theme"], {"title": "Fixed English theme", "revision": 7})
        self.assertEqual(model_data["sourceJapanese"]["body"], original["body"])
        self.assertEqual(model_data["evidence"], original["evidence"])
        self.assertEqual(model_data["pastPosts"], [{"body": "An existing English draft."}])
        self.assertEqual(list(request["outputSchema"]["properties"]), ["fact", "paragraphs", "reviewJapanese"])
        self.assertEqual(len(self.writes), 1)
        command = self.writes[0]
        self.assertEqual((command["accountId"], command["action"]), (payload["accountId"], "enqueue"))
        self.assertNotIn("autoSchedule", command)
        self.assertNotIn("replace", command)
        proposal = command["proposal"]
        self.assertEqual((proposal["language"], proposal["videoLanguage"], proposal["themeRevision"]), ("en", "en", 7))
        self.assertEqual(proposal["evidence"], original["evidence"])
        result = json.loads(proposal["generation"]["output"])
        self.assertEqual(result["sourceJapanese"]["postId"], original["id"])
        self.assertEqual(result["sourceJapanese"]["version"], 3)
        self.assertEqual(result["reviewJapanese"], model_output["reviewJapanese"])
        self.assertEqual(self.service.local(ENV)["runs"][0]["state"], "saved")

    def test_english_adaptation_stops_if_source_changes_or_pins_or_video_fail(self):
        for failure, message in [("withdrawn", "採用を取り消"), ("pins", "英語資料"),
                                 ("video", "英語の公開動画"), ("concurrent", "採用を取り消")]:
            with self.subTest(failure=failure):
                self.video_state = "private" if failure == "video" else "public"
                payload, original = self.prepare_english_adaptation()
                if failure == "withdrawn":
                    original["adopted_at"] = None
                if failure == "pins":
                    original["evidence"][0]["excerpt"] = "英語資料に存在しない原文"
                if failure == "concurrent":
                    def edit_during_generation(_):
                        original["version"] += 1
                        return OUTPUT, MODEL
                    self.service.writer = edit_during_generation
                else:
                    self.service.writer = self.writer
                self.service.request(ENV, payload)
                self.assertTrue(self.service.work_once())
                result = self.service.local(ENV)["runs"][0]
                self.assertEqual(result["state"], "failed")
                self.assertIn(message, result["reason"])
                self.assertEqual(self.writes, [])
                self.assertEqual(self.payloads, [])

    def test_background_replenishment_is_per_account_and_an_error_does_not_block_the_other(self):
        english = "1869472122270123457"
        self.service.configure(ENV, {"accountId": english, "replenish": True})
        japanese_account = {"id": ACCOUNT, "username": "Plunode", "buffer_ready": True, "mode": "draft", "paused": True,
                            "settings": {"daily": 2, "times": ["09:00", "20:00"], "horizon": 7}}
        english_account = {**japanese_account, "id": english, "username": "PlunodeOffical"}

        def bridge(env, query=None):
            if not query:
                return {"accounts": [japanese_account, english_account]}
            if query["accountId"] == ACCOUNT:
                raise RuntimeError("日本語側の同期エラー")
            return {"schedule": [], "draftCount": 0}

        self.service.bridge = bridge
        with patch.object(self.service, "request") as queued:
            self.service.replenish_once()
            self.assertEqual([call.args[1]["accountId"] for call in queued.call_args_list], [english])
            self.service.configure(ENV, {"accountId": ACCOUNT, "replenish": True})
            queued.reset_mock()
            self.service.replenish_once()
            self.assertEqual([call.args[1]["accountId"] for call in queued.call_args_list], [english])
        self.assertEqual(self.service.local(ENV)["replenishAccounts"], {english: True, ACCOUNT: True})

    def test_writer_context_catalogs_shared_sources_and_keeps_distinct_reading_material(self):
        row = SNAPSHOT["records"][0]
        source = row["sources"][0]
        entity = {"id": "entity:test", "revision": 1, "content": {"name": "被写体"}}
        reading = {"locale": "ja", "lead": "公開の導入"}
        other_reading = {"locale": "en", "lead": "English introduction"}
        content = {**SNAPSHOT["theme"]["content"], "reading": [reading, other_reading],
                   "stories": [{"text": "原文のストーリー"}], "timeline": [{"text": "年表の記録"}]}
        rows = [{**row, "entities": [entity]}, {**row, "entities": [entity]}]
        snapshot = {**SNAPSHOT, "theme": {**SNAPSHOT["theme"], "content": content}, "records": rows,
                    "presentation": {**reading, "state": "published"}}

        context = writing_context(snapshot, {"1": [0, 0]})

        self.assertEqual(context["sourceCatalog"], [source])
        self.assertEqual(context["entityCatalog"], [entity])
        self.assertEqual([r["sources"] for r in context["records"]], [[0], [0]])
        self.assertEqual([r["entities"] for r in context["records"]], [[0], [0]])
        self.assertEqual(context["theme"]["content"]["reading"], [other_reading])
        self.assertEqual(context["presentation"], snapshot["presentation"])
        self.assertEqual(context["theme"]["content"]["stories"], content["stories"])
        self.assertEqual(context["theme"]["content"]["timeline"], content["timeline"])
        self.assertEqual(snapshot["records"][0]["sources"], [source])
        self.assertEqual(snapshot["theme"]["content"]["reading"], [reading, other_reading])

    def test_cli_uses_preferred_high_model_and_preserves_source_context(self):
        options = [
            {"id": "gpt-6.2-astra", "modelId": "gpt-6.2-astra", "family": "Astra", "effort": "high", "available": True},
            {"id": "gpt-6.2-sol", "modelId": "gpt-6.2-sol", "family": "Sol", "effort": "high", "available": True},
        ]
        snapshot = {**SNAPSHOT, "snapshot": {"duplicate": "x" * 200_000},
                    "displayTranslations": [{"target": {"field": "assertion"}, "text": "English claim",
                                             "originalText": "条件Aでは結果が変わった。", "originalHash": "hash"}]}
        model_output = {"fact": OUTPUT["fact"], "evidence": OUTPUT["evidence"],
                        "paragraphs": [" 条件Aでは結果が変わった。 ", "1999年　条件を変更\n2001年　結果を確認", "他の地域は未確認。"]}
        with patch("editor.list_models", return_value=options) as catalogue, \
             patch("editor._call_writer", return_value=(model_output, {"input_tokens": 80})) as writer:
            output, metadata = self.service._writer({"theme": snapshot, "language": "en", "evidenceOptions": {"1": [0, 0]},
                                                      "pastPosts": [{"fact": "既出の話"}]})
        expected = {**OUTPUT, "body": "条件Aでは結果が変わった。\n\n1999年　条件を変更\n2001年　結果を確認\n\n他の地域は未確認。"}
        self.assertEqual(output, expected)
        self.assertEqual(json.loads(metadata["output"]), {**expected, "editorialPromptVersion": EDITORIAL_PROMPT_VERSION})
        self.assertEqual((metadata["model"], metadata["effort"]), ("gpt-6.2-sol", "high"))
        self.assertEqual(metadata["instruction"], "theme-x-v3")
        self.assertEqual(metadata["usage"], {"input_tokens": 80})
        catalogue.assert_called_once_with(author=True)
        self.assertTrue(writer.call_args.kwargs["author_cli"])
        prompt = writer.call_args.args[0]["prompt"]
        instructions, data = prompt.split("\n\n" + _DATA_NOTICE + "\n\n", 1)
        self.assertTrue(instructions.startswith("Xのタイムラインで"))
        self.assertIn("自分の言葉で書いてください", instructions)
        self.assertEqual(instructions, INSTRUCTION + "\n\n表現の見本\n\n" + "\n\n---\n\n".join(EXAMPLES["en"]))
        payload = json.loads(data)
        self.assertEqual(payload["pastPosts"], [{"fact": "既出の話"}])
        evidence = payload["theme"]["records"][0]["record"]["content"]["evidence"]
        self.assertEqual(evidence[0], {"evidenceKey": "1", **snapshot["records"][0]["record"]["content"]["evidence"][0]})
        self.assertNotIn("evidenceKey", evidence[1])
        self.assertNotIn("evidenceKey", snapshot["records"][0]["record"]["content"]["evidence"][0])
        self.assertEqual(metadata["inputHash"], hashlib.sha256(prompt.encode("utf-8")).hexdigest())
        self.assertEqual(set(writer.call_args.args[0]["outputSchema"]["properties"]), {"fact", "paragraphs", "evidence"})
        writer.assert_called_once()
        self.assertIn("English claim", data)
        self.assertIn("別地域では未確認。", prompt)
        self.assertIn("根拠の読解に必要な文脈", prompt)
        self.assertNotIn('"duplicate"', prompt)
        self.assertNotIn('"originalHash"', prompt)

    def test_browse_generation_uses_an_outline_and_keeps_the_read_record_counts(self):
        options = [{"id": "gpt-6.2-sol", "modelId": "gpt-6.2-sol", "family": "Sol", "effort": "high", "available": True}]
        model_output = {"fact": OUTPUT["fact"], "evidence": OUTPUT["evidence"],
                        "paragraphs": [OUTPUT["body"]], "materialReads": [["R01"]]}
        with patch("editor.list_models", return_value=options), \
             patch("editor._call_writer", return_value=(model_output, {})) as writer:
            output, metadata = self.service._writer({"theme": SNAPSHOT, "language": "ja",
                                                       "evidenceOptions": {"1": [0, 0]}, "materialMode": "browse"})
        prompt = writer.call_args.args[0]["prompt"]
        self.assertTrue(prompt.startswith("Xのタイムラインで"))
        self.assertIn("mcp__x_materials__read_records で気になる原文を開いてください", prompt)
        payload = json.loads(prompt.split("\n\n" + MATERIAL_DATA_NOTICE + "\n\n", 1)[1])
        self.assertEqual(payload["theme"]["records"], [{"id": "R01", "kind": None}])
        self.assertNotIn(_DATA_NOTICE, prompt)
        self.assertNotIn("原文は条件Aに限定。", prompt)
        materials = writer.call_args.kwargs["materials"]
        ident, text = _read_records(materials, {"ids": ["R01"]})
        self.assertEqual(ident, ["R01"])
        evidence = json.loads(text)["records"][0]["record"]["content"]["evidence"]
        self.assertEqual(evidence[0]["evidenceKey"], "1")
        self.assertEqual(evidence[0]["excerpt"], "原文は条件Aに限定。")
        self.assertEqual(output["openedRecords"], [0])
        self.assertEqual(json.loads(metadata["output"])["materialAccess"], {"calls": 1, "records": 1})

    def test_reading_tool_opens_disjoint_records_and_preserves_the_fixed_background(self):
        row = SNAPSHOT["records"][0]
        snapshot = {**SNAPSHOT, "records": [row, row, row]}
        overview, materials = reading_package(writing_context(snapshot, {"1": [0, 0]}))
        self.assertEqual([item["id"] for item in overview["records"]], ["R01", "R02", "R03"])
        ids, text = _read_records(materials, {"ids": ["R03", "R01"], "background": True})
        data = json.loads(text)
        self.assertEqual(ids, ["R03", "R01"])
        self.assertEqual([item["id"] for item in data["records"]], ids)
        self.assertEqual(data["background"]["presentation"], SNAPSHOT["presentation"])
        self.assertEqual(_read_records(materials, {})[0], ["R01", "R02", "R03"])
        with self.assertRaisesRegex(ValueError, "記録ID"):
            _read_records(materials, {"ids": ["R04"]})

    def test_browse_request_replay_preserves_mode_and_blocks_unopened_evidence(self):
        request = {"operationId": str(uuid.uuid4()), "accountId": ACCOUNT, "themeId": THEME,
                   "language": "ja", "materialMode": "browse"}
        self.assertTrue(self.service.request(ENV, request)["queued"])
        self.assertEqual(self.service.request(ENV, request)["state"], "queued")
        with self.assertRaisesRegex(ValueError, "操作ID"):
            self.service.request(ENV, {**request, "materialMode": "standard"})
        with patch.object(self.service, "writer", return_value=({**OUTPUT, "openedRecords": []}, MODEL)) as writer:
            self.assertTrue(self.service.work_once())
        self.assertEqual(writer.call_args.args[0]["materialMode"], "browse")
        run = self.service.local(ENV)["runs"][0]
        self.assertEqual((run["state"], run["materialMode"]), ("failed", "browse"))
        self.assertFalse(run["canRetryDelivery"])
        self.assertFalse(self.writes)

    def test_writer_events_allow_only_the_fixed_material_tool_in_browse_mode(self):
        opened = {"type": "item.completed", "item": {"type": "mcp_tool_call", "server": "x_materials",
                  "tool": "read_records"}}
        result = {"type": "item.completed", "item": {"type": "agent_message", "text": "{}"}}
        self.assertEqual(_writer_events([opened, result], False, material_access=True), {})
        with self.assertRaisesRegex(RuntimeError, "許可範囲外"):
            _writer_events([opened, result], False)
        for item in ({"type": "mcp_tool_call", "server": "another_server", "tool": "read_records"},
                     {"type": "command_execution"}):
            with self.assertRaisesRegex(RuntimeError, "許可範囲外"):
                _writer_events([{"type": "item.completed", "item": item}, result], False, material_access=True)

    def test_model_preference_persists_and_replayed_requests_keep_the_queued_choice(self):
        english = "1869472122270123457"
        models = [
            {"id": "gpt-6.2-astra", "modelId": "gpt-6.2-astra", "family": "Astra", "effort": "high", "available": True},
            {"id": "gpt-6.2-sol", "modelId": "gpt-6.2-sol", "family": "Sol", "effort": "high", "available": True},
        ]
        operation = {"accountId": ACCOUNT, "operationId": str(uuid.uuid4()), "themeId": THEME, "language": "ja"}
        with patch("editor.list_models", return_value=models):
            self.service.configure(ENV, {"accountId": ACCOUNT, "model": "gpt-6.2-astra"})
            self.service.configure(ENV, {"accountId": english, "model": "gpt-6.2-sol"})
            self.service.request(ENV, operation)
            self.service.configure(ENV, {"accountId": ACCOUNT, "model": ""})
            self.service = self.studio()
            self.assertEqual(self.service.local(ENV)["modelAccounts"], {english: "gpt-6.2-sol"})
            self.assertEqual(self.service.request(ENV, operation)["state"], "queued")
            self.assertTrue(self.service.work_once())
            self.assertEqual(self.payloads[0]["model"], "gpt-6.2-astra")
            model_output = {"fact": OUTPUT["fact"], "evidence": OUTPUT["evidence"], "paragraphs": [OUTPUT["body"]]}
            with patch("editor._call_writer", return_value=(model_output, {})) as writer:
                output, metadata = self.service._writer(self.payloads[0])
            self.assertEqual(output, OUTPUT)
            self.assertEqual(metadata["model"], "gpt-6.2-astra")
            prompt = writer.call_args.args[0]["prompt"]
            instructions, data = prompt.split("\n\n" + _DATA_NOTICE + "\n\n", 1)
            self.assertEqual(instructions, INSTRUCTION + "\n\n" + JAPANESE_LAYOUT_INSTRUCTION
                             + "\n\n表現の見本\n\n" + "\n\n---\n\n".join(EXAMPLES["ja"]))
            payload = json.loads(data)
            self.assertNotIn("model", payload)
            self.assertEqual(payload["evidenceOptions"], self.payloads[0]["evidenceOptions"])
            self.assertEqual(payload["pastPosts"], self.payloads[0]["pastPosts"])
            with self.assertRaisesRegex(ValueError, "利用可能な生成モデル"):
                self.service.configure(ENV, {"accountId": ACCOUNT, "model": "not-available"})

    def test_x_model_catalog_filters_old_codex_and_claude_and_runs_new_claude(self):
        choices = [
            ("gpt-6.1-astra", "Astra", "high"),
            ("gpt-6.2-sol", "Sol", "low"),
            ("gpt-6.2-sol", "Sol", "high"),
            ("gpt-6.2-astra", "Astra", "low"),
            ("claude-opus-4-8", "Claude", "high"),
            ("claude-sonnet-5-5", "Claude", "high"),
        ]
        models = [{"id": model if family != "Claude" and effort == "high" else f"{model}@{effort}",
                   "modelId": model, "family": family, "effort": effort, "available": True} for model, family, effort in choices]
        result = dict(fact=OUTPUT["fact"], evidence=OUTPUT["evidence"], paragraphs=[OUTPUT["body"]])
        with patch("editor.list_models", return_value=models), \
             patch("x_posting_claude.call_claude_writer", return_value=(result, {"input_tokens": 30})) as claude:
            self.assertEqual([item["id"] for item in self.service.models()["items"]],
                             ["gpt-6.2-sol", "gpt-6.2-astra@low", "claude-sonnet-5-5@high"])
            output, record = self.service._writer({"theme": SNAPSHOT, "language": "ja", "evidenceOptions": {"1": [0, 0]},
                                                    "model": "claude-sonnet-5-5@high"})
        self.assertEqual(record["instruction"], "theme-x-v4")
        self.assertEqual(output, OUTPUT)
        self.assertEqual(claude.call_args.args[0]["model"], "claude-sonnet-5-5")

    def test_claude_writer_rejects_extra_tools_and_keeps_structured_output(self):
        from x_posting_claude import claude_result
        result = {"type": "result", "structured_output": {"fact": ""}, "usage": {"input_tokens": 7, "extra": {}}}
        self.assertEqual(claude_result([result], False), ({"fact": ""}, {"input_tokens": 7}))
        shell = {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Bash"}]}}
        with self.assertRaisesRegex(RuntimeError, "許可されていない"):
            claude_result([shell, result], True)

    def test_usage_limit_is_visible_and_no_alternative_model_is_called(self):
        self.writer_error = "モデルの利用上限に達しました。"
        self.enqueue()
        self.assertIn("利用上限", self.service.local(ENV)["runs"][0]["reason"])
        self.assertEqual(len(self.payloads), 1)
        self.assertEqual(self.writes, [])


if __name__ == "__main__":
    unittest.main()
