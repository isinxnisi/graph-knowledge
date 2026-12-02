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

from dev_storage_actions import StorageApp, ai_command, clean_caches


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

    def test_ai_launch_is_interactive_read_only_and_names_the_report(self):
        config = {"distribution": "Ubuntu", "repository": "/home/test/plunode", "codex": "/home/test/bin/codex"}
        with patch.dict(os.environ, {"SystemRoot": "/windows"}):
            args = ai_command(config, PureWindowsPath(r"C:\Users\Operator\Report\latest.html"))
        self.assertEqual(args[-6:-1], ["/home/test/bin/codex", "--sandbox", "read-only", "--ask-for-approval", "on-request"])
        self.assertIn("/mnt/c/Users/Operator/Report/latest.html", args[-1])
        self.assertIn("具体的な削除対象を承認してから", args[-1])

    def test_ai_action_opens_one_console_until_the_session_exits(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            app = StorageApp(("127.0.0.1", 0), {"codex": "fixture"}, folder)
            self.addCleanup(app.server_close)
            with patch("dev_storage_actions.ai_command", return_value=["fixture"]), \
                 patch("dev_storage_actions.subprocess.CREATE_NEW_CONSOLE", 16, create=True), \
                 patch("dev_storage_actions.subprocess.Popen") as launch:
                launch.return_value.poll.return_value = None
                app.run_action("ai")
                app.run_action("ai")
                launch.assert_called_once_with(["fixture"], creationflags=16)
            result = json.loads((folder / "last-action.json").read_text(encoding="utf-8"))
            self.assertIn("Codex を開きました", result["result"][0])


if __name__ == "__main__":
    unittest.main()
