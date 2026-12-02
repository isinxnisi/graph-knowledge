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

from dev_storage_ai import OVERVIEW_FILE, REVIEW_FILE, load_review, render_review, run_review
from dev_storage_actions import StorageApp, ai_command, clean_caches, resolve_codex, review_choice


ANSWER = {"summary": "配備用tarを優先", "candidates": [{"target": "/fixture/<old>.tar", "size": "Ubuntu内で1 GiB",
                                                       "evidence": "復元先あり", "next": "配送用tarの照合を開く"}]}
STUDIO = {"target": r"C:\Users\Operator\Plunode\video-studio\cases", "size": "15.58 GB回収", "evidence": "案件の使用量",
          "next": "採用済みだけを残す"}
TEMP = {"target": "/tmp/fixture", "size": "2 GiB", "evidence": "照合が必要", "next": "使用状況を確認"}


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

    def test_ai_continuation_uses_sol_high_and_preserves_cleanup_approval(self):
        config = {"distribution": "Ubuntu", "repository": "/home/test/plunode", "codex": "/home/test/bin/codex"}
        choice = {"selectedCandidates": {2: ANSWER["candidates"][0]}, "reviewId": "current",
                  "conditions": "この項目だけ照合", "readOnly": False}
        with patch.dict(os.environ, {"SystemRoot": "/windows"}), \
             patch("dev_storage_actions.resolve_codex", return_value=config["codex"]):
            path = PureWindowsPath(r"C:\Users\Operator\Report\last-ai-review.json")
            args = ai_command(config, path, choice)
            protected = ai_command(config, path, {**choice, "selectedCandidates": {0: STUDIO}})
        self.assertEqual(args[-10:-1], ["/home/test/bin/codex", "--model", "gpt-6.2-sol", "-c",
                                        'model_reasoning_effort="high"', "--sandbox", "danger-full-access",
                                        "--ask-for-approval", "never"])
        self.assertIn("/mnt/c/Users/Operator/Report/last-ai-review.json", args[-1])
        self.assertIn('"number": 3', args[-1])
        self.assertIn("id が current", args[-1])
        self.assertIn("この項目だけ照合", args[-1])
        self.assertLess(args[-1].index("入力を待たず"), args[-1].index("一度だけ確認"))
        self.assertIn("一覧を示した後の「整理お願いします」", args[-1])
        self.assertIn("現行版と直前に復帰できる版のイメージ", args[-1])
        self.assertIn("稼働中・停止中のコンテナが参照するイメージとデータを保持", args[-1])
        self.assertIn("削除や移動は、一覧を示した後に利用者が承認した範囲", args[-1])
        self.assertIn("照合結果が変わったものは保留", args[-1])
        self.assertEqual(protected[-5:-1], ["--sandbox", "read-only", "--ask-for-approval", "never"])
        self.assertIn("読み取りに限定", protected[-1])
        self.assertNotIn("一度だけ確認", protected[-1])
        self.assertIn("未採用・過去版", protected[-1])

    def test_continuation_opens_one_console_until_the_session_exits(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            app = StorageApp(("127.0.0.1", 0), {"codex": "fixture"}, folder)
            self.addCleanup(app.server_close)
            (folder / REVIEW_FILE).write_text(json.dumps({"id": "fixture", "at": "now", "measuredAt": "sample",
                                                          "answer": ANSWER}), encoding="utf-8")
            choice = {"selectedCandidates": {0: ANSWER["candidates"][0]}, "reviewId": "fixture",
                      "conditions": "", "readOnly": False}
            with patch("dev_storage_actions.ai_command", return_value=["fixture"]), \
                 patch("dev_storage_actions.subprocess.CREATE_NEW_CONSOLE", 16, create=True), \
                 patch("dev_storage_actions.subprocess.Popen") as launch:
                launch.return_value.poll.return_value = None
                app.run_action("ai-continue", choice)
                app.run_action("ai-continue", choice)
                launch.assert_called_once_with(["fixture"], creationflags=16)
                app.run_action("ai-continue", {**choice, "selectedCandidates": {**choice["selectedCandidates"], 3: TEMP}})
                self.assertEqual(launch.call_count, 2)
            result = json.loads((folder / "last-action.json").read_text(encoding="utf-8"))
            self.assertIn("2件を1つのターミナル", result["result"][0])

    def test_mixed_selection_can_open_all_read_only_or_only_eligible_for_approval(self):
        with TemporaryDirectory() as directory, StorageApp(("127.0.0.1", 0), {}, Path(directory)) as app:
            review = {"id": "current", "answer": {"candidates": [ANSWER["candidates"][0], STUDIO, TEMP]}}
            choice = review_choice({"plan": ["current"]}, review, all_when_empty=True)
            with patch("dev_storage_actions.wsl_args", return_value=[]), \
                 patch("dev_storage_actions.wsl_file", side_effect=str), \
                 patch("dev_storage_actions.resolve_codex", return_value="fixture-codex"), \
                 patch("dev_storage_actions.subprocess.CREATE_NEW_CONSOLE", 16, create=True), \
                 patch("dev_storage_actions.subprocess.Popen") as launch:
                app.run_action("ai-continue", choice)
                normal_args = launch.call_args.args[0]
                self.assertEqual(normal_args[-5:-1], ["--sandbox", "danger-full-access", "--ask-for-approval", "never"])
                self.assertIn(ANSWER["candidates"][0]["target"], normal_args[-1])
                self.assertIn(TEMP["target"], normal_args[-1])
                self.assertNotIn(json.dumps(STUDIO["target"]), normal_args[-1])
                result = json.loads((Path(directory) / "last-action.json").read_text(encoding="utf-8"))["result"]
                self.assertIn("2件を1つのターミナル", result[0])
                self.assertIn("読み取りで相談", result[1])

                app.run_action("ai-continue", {**choice, "readOnly": True})
                read_only_args = launch.call_args.args[0]
                self.assertEqual(read_only_args[-5:-1], ["--sandbox", "read-only", "--ask-for-approval", "never"])
                self.assertIn(TEMP["target"], read_only_args[-1])
                self.assertIn(json.dumps(STUDIO["target"]), read_only_args[-1])
                self.assertEqual(launch.call_count, 2)

    def test_replan_accepts_multiple_candidates_and_honors_studio_exclusion(self):
        with TemporaryDirectory() as directory, StorageApp(("127.0.0.1", 0), {}, Path(directory)) as app:
            review = {"id": "current", "answer": {"candidates": [ANSWER["candidates"][0], STUDIO, TEMP]}}
            body = {"plan": ["current"], "candidate": ["2", "1", "0"], "conditions": ["復元先を確認"],
                    "exclude-studio": ["1"]}
            choice = review_choice(body, review)
            with patch("dev_storage_actions.wsl_args", return_value=[]), \
                 patch("dev_storage_actions.resolve_codex", return_value="fixture-codex"), \
                 patch("dev_storage_actions.shutil.disk_usage", return_value=SimpleNamespace(free=2)), \
                 patch("dev_storage_actions.latest_measurement", return_value={"at": "sample"}), \
                 patch("dev_storage_actions.run_review") as run:
                app.run_action("ai-revise", choice)
                revision = run.call_args.kwargs["revision"]
                self.assertEqual(revision, {"conditions": "復元先を確認", "excludeStudio": True,
                                            "selectedCandidates": [ANSWER["candidates"][0], TEMP]})
                app.run_action("ai-revise", review_choice({"plan": ["current"]}, review))
                self.assertEqual(run.call_args.kwargs["revision"]["selectedCandidates"], [])

    def test_terminal_default_scope_accepts_explicit_subset(self):
        review = {"id": "current", "answer": {"candidates": [ANSWER["candidates"][0], STUDIO, TEMP]}}
        choice = review_choice({"plan": ["current"], "candidate": ["2", "0", "2"]}, review, all_when_empty=True)
        self.assertEqual(list(choice["selectedCandidates"].items()), [(0, ANSWER["candidates"][0]), (2, TEMP)])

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
            def report(date, size):
                return {"at": date, "wsl": {"inventory": {"groups": [{"path": "/.worktrees", "bytes": size},
                                                                     {"path": "/dated", "bytes": 1}]}},
                        "docker": [{"Type": "Build Cache", "Size": "12.18GB"}],
                        "dockerRepositories": {"example": {"uniqueBytes": size}}}

            def codex(args, **options):
                self.assertEqual(args[:12], ["fixture-codex", "--ask-for-approval", "never", "exec", "--model",
                                             "gpt-6.2-sol", "-c", 'model_reasoning_effort="high"', "--sandbox",
                                             "read-only", "--ephemeral", "--ignore-user-config"])
                data = json.loads(options["input"])
                self.assertEqual(data["currentCFreeBytes"], 8)
                self.assertEqual(data["shortfallBytes"], 2)
                self.assertNotIn("secret", data["report"])
                growth = data["measurementComparison"][0]["growth"]
                self.assertEqual(growth["ubuntuPaths"], [{"target": "/.worktrees", "bytes": 7, "deltaBytes": 5}])
                self.assertEqual(growth["dockerRepositories"], [{"target": "example", "bytes": 7, "deltaBytes": 5}])
                scope = [row["target"] for row in data["investigationAreas"]]
                self.assertEqual(scope, [] if "revision" in data else ["/.worktrees", "/dated", "Docker / Build Cache"])
                output = Path(args[args.index("--output-last-message") + 1])
                result = {**ANSWER, "areaResults": []}
                if scope and not data["previousOverview"]:
                    result["areaResults"] = [{"target": "/.worktrees", "finding": "退避物が増加", "next": "復元先を確認"}]
                output.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
                return CompletedProcess(args, 0)

            (folder / "2026-12-02.json").write_text(json.dumps(report("2026-12-02", 2)), encoding="utf-8")
            current = {**report("2026-12-03", 7), "secret": "out of scope"}
            with patch("dev_storage_ai.wsl_file", side_effect=str), patch("dev_storage_ai.subprocess.run", side_effect=codex) as run:
                result = run_review(["fixture-codex"], folder, current, 8, 10, [])
                second = run_review(["fixture-codex"], folder, current, 8, 10, [])
                narrow = run_review(["fixture-codex"], folder, current, 8, 10, [],
                                    revision={"selectedCandidates": [TEMP], "excludeStudio": False})
            self.assertEqual(json.loads(run.call_args_list[1].kwargs["input"])["previousOverview"], result)
            self.assertEqual(json.loads(run.call_args.kwargs["input"])["previousOverview"], second)
            self.assertEqual(second["answer"]["areaResults"][0]["finding"], "今回未確認。前回は退避物が増加")
            self.assertEqual(second["answer"]["areaResults"][1]["finding"], "未確認")
            self.assertEqual(load_review(folder, OVERVIEW_FILE), second)
            self.assertEqual(load_review(folder), narrow)
            self.assertIn("/fixture/&lt;old&gt;.tar", render_review(result))
            self.assertIn("主要箇所の調査結果と保留理由", render_review(result))
            self.assertEqual({p.name for p in folder.iterdir()}, {REVIEW_FILE, OVERVIEW_FILE, "2026-12-02.json"})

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
        self.assertEqual(choice["selectedCandidates"], {0: STUDIO})
        self.assertTrue(choice["excludeStudio"])
        self.assertEqual(choice["conditions"], "動画は保持")
        with self.assertRaises(ValueError):
            review_choice({"plan": ["current"], "candidate": ["0", "1"]}, review)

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
