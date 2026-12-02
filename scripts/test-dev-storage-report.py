import json
from pathlib import Path
from subprocess import CompletedProcess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from dev_storage_report import GIB, linux_group, read_cleanup_log, read_wsl, save_report


def sample(day, free, usage, partial=False):
    group = {"path": "/tmp", "bytes": usage * GIB, "partial": partial,
             "largest": [("/tmp/<old>", usage * GIB)]}
    return {"at": f"2026-12-{day:02d}T12:45:00+09:00", "distribution": "Ubuntu",
            "c": {"total": 915 * GIB, "free": free * GIB}, "vhds": {}, "docker": [], "cleanup": None,
            "wsl": {"groups": {"一時ファイル": group}, "compiler": {"count": 0, "bytes": 0}}, "errors": []}


class StorageReportTests(unittest.TestCase):
    def test_daily_history_comparison_and_retention(self):
        with TemporaryDirectory() as temporary:
            folder = Path(temporary)
            (folder / "2026-10-01.json").write_text("{}")
            (folder / "location.json").write_text("{}")
            save_report(folder, sample(2, 18, 5))
            html = folder / "latest.html"
            self.assertIn("初回計測", html.read_text(encoding="utf-8"))
            save_report(folder, sample(3, 13, 8))
            page = html.read_text(encoding="utf-8")
            self.assertIn("-5.0 GiB", page)
            self.assertIn("WSL 一時ファイル <b>+3.0 GiB", page)
            self.assertIn("/tmp/&lt;old&gt;", page)
            self.assertIn("要確認", page)
            self.assertFalse((folder / "2026-10-01.json").exists())
            self.assertTrue((folder / "location.json").exists())
            save_report(folder, sample(3, 12, 9))
            self.assertIn("WSL 一時ファイル <b>+4.0 GiB", html.read_text(encoding="utf-8"))
            self.assertEqual(len(list(folder.glob("2026-12-*.json"))), 2)

    def test_partial_measurement_has_no_delta(self):
        with TemporaryDirectory() as temporary:
            folder = Path(temporary)
            save_report(folder, sample(2, 18, 5))
            save_report(folder, sample(3, 13, 8, partial=True))
            page = (folder / "latest.html").read_text(encoding="utf-8")
            self.assertIn("8.0 GiB（一部未計測）", page)
            self.assertNotIn("+3.0 GiB", page)

    def test_linux_group_reports_immediate_children_without_following_symlinks(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            folder = root / "reports"
            folder.mkdir()
            (folder / "child").mkdir()
            (folder / "child" / "nested").write_bytes(b"x" * 1024)
            (folder / "file\nname").write_bytes(b"x" * 2048)
            (folder / "link").symlink_to(root)
            group = linux_group(folder, folder.stat().st_dev)
            self.assertFalse(group["partial"])
            self.assertEqual(set(dict(group["largest"])), {str(folder / name) for name in ("child", "file\nname", "link")})

    def test_wsl_not_started_if_already_stopped(self):
        with patch.dict("os.environ", {"SystemRoot": "C:/Windows"}):
            with patch("dev_storage_report.command", return_value=CompletedProcess([], 0, "\ufeffdocker-desktop\r\n", "")) as mocked:
                with self.assertRaisesRegex(ValueError, "稼働中"):
                    read_wsl("Ubuntu", "/home/test/repo")
                self.assertEqual(mocked.call_count, 1)

    def test_windows_powershell_cleanup_log(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "last-run.log"
            path.write_text(json.dumps({"status": "busy", "removedBytes": 0}), encoding="utf-16")
            self.assertEqual(read_cleanup_log(path)["status"], "busy")


if __name__ == "__main__":
    unittest.main()
