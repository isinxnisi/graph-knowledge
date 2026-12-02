from http.client import HTTPConnection
import json
import os
from pathlib import Path, PureWindowsPath
from subprocess import CompletedProcess
from tempfile import TemporaryDirectory
from threading import Event, Thread
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

from dev_storage_ai import REVIEW_FILE, load_review, render_review, run_review
from dev_storage_actions import StorageApp, ai_command, clean_caches, resolve_codex, review_choice


ANSWER = {"summary": "配備用tarを優先", "candidates": [{"target": "/fixture/<old>.tar", "size": "Ubuntu内で1 GiB",
                                                       "evidence": "復元先あり", "next": "配送用tarの照合を開く"}]}
STUDIO = {"target": r"C:\Users\Operator\Plunode\video-studio\cases", "size": "15.58 GB回収", "evidence": "案件の使用量",
          "next": "採用済みだけを残す"}


class StorageActionTest(unittest.TestCase):
    def test_destructive_action_requires_local_origin_and_token_and_is_serialized(self):
        with TemporaryDirectory() as directory:
            app = StorageApp(("127.0.0.1", 0), {}, Path(directory))
            thread = Thread(target=app.serve_forever, daemon=True)
            thread.start()
            self.addCleanup(app.server_close)
            self.addCleanup(app.shutdown)
            entered = Event()
            proceed = Event()

            def action(name):
                self.assertEqual(name, "cleanup")
                entered.set()
                proceed.wait(5)

            def request(origin, token, host=None, action="cleanup", plan=""):
                connection = HTTPConnection("127.0.0.1", app.server_port, timeout=3)
                try:
                    connection.request("POST", "/" + action, urlencode({"token": token, "plan": plan}),
                                       {"Host": host or app.host, "Origin": origin,
                                        "Content-Type": "application/x-www-form-urlencoded"})
                    response = connection.getresponse()
                    response.read()
                    return response.status
                finally:
                    connection.close()

            with patch.object(app, "run_action", side_effect=action) as run:
                origin = f"http://{app.host}"
                self.assertEqual(request("https://example.test", app.token), 403)
                self.assertEqual(request(origin, app.token, host="rebound.test"), 403)
                self.assertEqual(request(origin, "invalid"), 403)
                self.assertEqual(request(origin, app.token, action="remove-deliveries"), 409)
                app.delivery_plan = {"plan": "current", "candidates": [{}]}
                self.assertEqual(request(origin, app.token, action="remove-deliveries", plan="replaced"), 409)
                self.assertEqual(request(origin, app.token, action="ai-continue", plan="replaced"), 409)
                run.assert_not_called()
                self.assertEqual(request(origin, app.token), 303)
                self.assertTrue(entered.wait(2))
                self.assertEqual(request(origin, app.token), 409)
                run.assert_called_once_with("cleanup")
                proceed.set()

    def test_cleanup_reports_c_actual_delta_and_wsl_busy_separately(self):
        config = {"distribution": "Ubuntu", "repository": "/home/test/plunode", "python": "fixture-python"}
        with patch.dict(os.environ, {"LOCALAPPDATA": "/fixture", "SystemRoot": "/windows"}), \
             patch("dev_storage_actions.shutil.disk_usage", side_effect=[SimpleNamespace(free=5), SimpleNamespace(free=8)]), \
             patch("dev_storage_actions.package_cache_commands", return_value=[]), \
             patch("dev_storage_actions.running_wsl", return_value={"ubuntu"}), \
             patch("dev_storage_actions.command", return_value=CompletedProcess([], 0, json.dumps({"status": "busy"}), "")) as command:
            lines = clean_caches(config)
            self.assertIn("C ドライブの実測", lines[0])
            self.assertIn("共通ロック使用中", lines[1])
            self.assertEqual(command.call_args.args[0][-2:], ["scripts/dev_build_cache.py", "--apply"])

    def test_ai_continuation_is_interactive_read_only_and_names_the_review(self):
        config = {"distribution": "Ubuntu", "repository": "/home/test/plunode", "codex": "/home/test/bin/codex"}
        choice = {"selectedCandidate": ANSWER["candidates"][0], "index": 2, "conditions": "この項目だけ照合"}
        with patch.dict(os.environ, {"SystemRoot": "/windows"}), \
             patch("dev_storage_actions.resolve_codex", return_value=config["codex"]):
            path = PureWindowsPath(r"C:\Users\Operator\Report\last-ai-review.json")
            args = ai_command(config, path, choice)
            protected = ai_command(config, path, {**choice, "selectedCandidate": STUDIO})
        self.assertEqual(args[-6:-1], ["/home/test/bin/codex", "--sandbox", "read-only", "--ask-for-approval", "on-request"])
        self.assertIn("/mnt/c/Users/Operator/Report/last-ai-review.json", args[-1])
        self.assertIn("候補 3 番", args[-1])
        self.assertIn("この項目だけ照合", args[-1])
        self.assertIn("具体的な削除対象を承認してから", args[-1])
        self.assertEqual(protected[-2], "never")
        self.assertIn("読み取りに限定", protected[-1])
        self.assertIn("未採用・過去版", protected[-1])

    def test_continuation_opens_one_console_until_the_session_exits(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            app = StorageApp(("127.0.0.1", 0), {"codex": "fixture"}, folder)
            self.addCleanup(app.server_close)
            (folder / REVIEW_FILE).write_text(json.dumps({"id": "fixture", "at": "now", "measuredAt": "sample",
                                                          "answer": ANSWER}), encoding="utf-8")
            choice = {"selectedCandidate": ANSWER["candidates"][0], "index": 0, "conditions": ""}
            with patch("dev_storage_actions.ai_command", return_value=["fixture"]), \
                 patch("dev_storage_actions.subprocess.CREATE_NEW_CONSOLE", 16, create=True), \
                 patch("dev_storage_actions.subprocess.Popen") as launch:
                launch.return_value.poll.return_value = None
                app.run_action("ai-continue", choice)
                app.run_action("ai-continue", choice)
                launch.assert_called_once_with(["fixture"], creationflags=16)
                app.run_action("ai-continue", {**choice, "conditions": "条件を変更"})
                self.assertEqual(launch.call_count, 2)
            result = json.loads((folder / "last-action.json").read_text(encoding="utf-8"))
            self.assertIn("選んだ項目を渡しました", result["result"][0])

    def test_first_click_uses_last_measurement_without_opening_a_console(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            report = {"at": "2026-12-03T01:00:00+09:00", "c": {"free": 1}}
            (folder / "2026-12-03.json").write_text(json.dumps(report), encoding="utf-8")
            config = {"distribution": "Ubuntu", "repository": "/home/test/plunode", "codex": "fixture"}
            with StorageApp(("127.0.0.1", 0), config, folder) as app:
                with patch.dict(os.environ, {"SystemRoot": "/windows"}), \
                     patch("dev_storage_actions.shutil.disk_usage", return_value=SimpleNamespace(free=2)), \
                     patch("dev_storage_actions.resolve_codex", return_value="/home/test/bin/codex"), \
                     patch("dev_storage_actions.run_review") as review, patch("dev_storage_actions.subprocess.Popen") as launch:
                    app.run_action("ai")
                    self.assertEqual(review.call_args.args[2:], (report, 2, 100_000_000_000, []))
                    launch.assert_not_called()

    def test_background_review_passes_measurement_persists_answer_and_escapes_html(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)

            def codex(args, **options):
                self.assertEqual(args[:8], ["fixture-codex", "--ask-for-approval", "never", "exec", "--sandbox",
                                            "read-only", "--ephemeral", "--ignore-user-config"])
                data = json.loads(options["input"])
                self.assertEqual(data["currentCFreeBytes"], 8)
                self.assertNotIn("secret", data["report"])
                output = Path(args[args.index("--output-last-message") + 1])
                output.write_text(json.dumps(ANSWER, ensure_ascii=False), encoding="utf-8")
                return CompletedProcess(args, 0)

            with patch("dev_storage_ai.wsl_file", side_effect=str), patch("dev_storage_ai.subprocess.run", side_effect=codex):
                result = run_review(["fixture-codex"], folder, {"at": "2026-12-03", "secret": "out of scope"}, 8, 10, [])
            self.assertEqual(load_review(folder), result)
            self.assertIn("/fixture/&lt;old&gt;.tar", render_review(result))
            self.assertEqual([p.name for p in folder.iterdir()], [REVIEW_FILE])

    def test_previous_studio_advice_is_shown_with_current_protection_and_cache_size(self):
        answer = {"summary": "整理案", "candidates": [STUDIO]}
        review = {"id": "current", "at": "now", "measuredAt": "sample", "answer": answer}
        measured = {"caseFiles": {"bytes": 15_578_526_424, "webpackPackBytes": 3_936_255_542, "webpackPacks": 59}}
        page = render_review(review, measured)
        self.assertNotIn("15.58 GB回収", page)
        self.assertNotIn("採用済みだけを残す", page)
        self.assertIn("制作中・未採用・採用予定・過去版", page)
        self.assertIn("3.9 GB（59件）", page)
        choice = review_choice({"plan": ["current"], "candidate": ["0"], "conditions": ["動画は保持"],
                                "exclude-studio": ["1"]}, review)
        self.assertEqual(choice["selectedCandidate"], STUDIO)
        self.assertTrue(choice["excludeStudio"])
        self.assertEqual(choice["conditions"], "動画は保持")
        with self.assertRaises(ValueError):
            review_choice({"plan": ["current"], "candidate": ["1"]}, review)

    def test_recovers_missing_codex_setting_after_transient_wsl_failure(self):
        config = {"distribution": "Ubuntu", "repository": "/home/test/plunode", "codex": {}}
        results = [CompletedProcess([], 1, "", "W\0s\0l/Service/0x8007274c"),
                   CompletedProcess([], 0, "profile output\nPLUNODE_CODEX=/home/test/.local/bin/codex\n", "")]
        with patch.dict(os.environ, {"SystemRoot": "/windows"}), \
             patch("dev_storage_actions.time.sleep"), patch("dev_storage_actions.command", side_effect=results) as probe:
            self.assertEqual(resolve_codex(config), "/home/test/.local/bin/codex")
            self.assertEqual(probe.call_count, 2)
            self.assertEqual(probe.call_args.args[0][-1], "")

    def test_missing_cli_and_wsl_failure_have_different_errors(self):
        config = {"distribution": "Ubuntu", "repository": "/home/test/plunode"}
        with patch.dict(os.environ, {"SystemRoot": "/windows"}):
            with patch("dev_storage_actions.command", return_value=CompletedProcess([], 17, "", "")):
                with self.assertRaisesRegex(ValueError, "実行できるCodex CLIが見つかりません"):
                    resolve_codex(config)
            with patch("dev_storage_actions.command", return_value=CompletedProcess([], 1, "", "unknown distribution")):
                with self.assertRaisesRegex(ValueError, "Ubuntuとの接続に失敗"):
                    resolve_codex(config)


if __name__ == "__main__":
    unittest.main()
