import json
from pathlib import Path
from subprocess import CompletedProcess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from dev_storage_report import (BASELINE_C_BYTES, DOCKER_DATA_DISK, GIB, compaction_history,
                                docker_storage_by_repository, read_cleanup_log, running_wsl, save_report,
                                studio_case_kind, summarize_wsl_usage)


def sample(day, free, usage, partial=False):
    entries = f"{usage * GIB}\t/tmp/<old>\0{usage * GIB}\t/tmp\0{usage * GIB}\t/\0"
    inventory = summarize_wsl_usage(entries, "/home/test/projects/plunode", partial=partial)
    return {"at": f"2026-12-{day:02d}T12:45:00+09:00", "distribution": "Ubuntu",
            "c": {"total": 915 * GIB, "free": free * GIB}, "vhds": {}, "docker": [], "cleanup": None,
            "wsl": {"used": usage * GIB, "inventory": inventory, "compiler": {"count": 0, "bytes": 0}}, "errors": []}


class StorageReportTests(unittest.TestCase):
    def test_counts_only_recognized_remotion_packs_as_studio_cache(self):
        path = ("cases", "case", "run", "author", "ja", ".cache", "webpack", "remotion-production-4.0.547", "a" * 32)
        self.assertEqual(studio_case_kind(path, "0.pack"), "webpackPackBytes")
        self.assertEqual(studio_case_kind(path, "index.pack"), "webpackPackBytes")
        self.assertEqual(studio_case_kind(path, "old.mp4"), "videoBytes")
        self.assertEqual(studio_case_kind(path, "draft.wav"), "audioBytes")
        self.assertIsNone(studio_case_kind(path[:3], "0.pack"))
        self.assertIsNone(studio_case_kind(path[1:], "0.pack"))

    def test_daily_history_comparison_and_retention(self):
        with TemporaryDirectory() as temporary:
            folder = Path(temporary)
            (folder / "2026-10-01.json").write_text("{}")
            (folder / "location.json").write_text("{}")
            save_report(folder, sample(2, 18, 5))
            html = folder / "latest.html"
            self.assertIn("日次の比較は次の計測日から", html.read_text(encoding="utf-8"))
            save_report(folder, sample(3, 13, 8))
            page = html.read_text(encoding="utf-8")
            self.assertIn("-5.0 GiB", page)
            self.assertIn("<td>+3.0 GiB</td>", page)
            self.assertIn("<code>&lt;old&gt;</code>", page)
            self.assertIn("要確認", page)
            self.assertFalse((folder / "2026-10-01.json").exists())
            self.assertTrue((folder / "location.json").exists())
            save_report(folder, sample(3, 12, 9))
            self.assertIn("<td>+4.0 GiB</td>", html.read_text(encoding="utf-8"))
            self.assertEqual(len(list(folder.glob("2026-12-*.json"))), 2)

    def test_partial_measurement_has_no_delta(self):
        with TemporaryDirectory() as temporary:
            folder = Path(temporary)
            save_report(folder, sample(2, 18, 5))
            save_report(folder, sample(3, 13, 8, partial=True))
            page = (folder / "latest.html").read_text(encoding="utf-8")
            self.assertIn("ファイル集計 8.0 GiB ／ 一部未計測", page)
            self.assertNotIn("<td>+3.0 GiB</td>", page)

    def test_inventory_splits_project_and_home_without_counting_descendants_twice(self):
        project = "/home/test/projects/plunode"
        rows = [(2, f"{project}/backups/a\nbackup.tar"), (3, f"{project}/backups"),
                (5, project), (7, "/home/test/projects/other"), (12, "/home/test/projects"),
                (13, "/home/test"), (14, "/home"), (4, "/tmp"), (19, "/")]
        output = "".join(f"{size * GIB}\t{path}\0" for size, path in rows)
        inventory = summarize_wsl_usage(output, project)
        groups = inventory["groups"]
        self.assertEqual([group["bytes"] for group in groups], [7 * GIB, 4 * GIB, 3 * GIB])
        self.assertEqual(groups[-1]["children"][0]["path"], f"{project}/backups/a\nbackup.tar")
        self.assertEqual(inventory["bytes"] - sum(group["bytes"] for group in groups), 5 * GIB)

    def test_wsl_running_list_is_read_without_launching_distributions(self):
        with patch("dev_storage_report.command", return_value=CompletedProcess([], 0, "\ufeffdocker-desktop\r\nUbuntu\r\n", "")) as mocked:
            self.assertEqual(running_wsl("wsl.exe"), {"docker-desktop", "ubuntu"})
            mocked.assert_called_once_with(["wsl.exe", "--list", "--running", "--quiet"], 15, encoding="utf-16-le")

    def test_compaction_history_explains_the_c_drive_delta(self):
        report = sample(3, 13.3, 165)
        report["c"]["total"] = BASELINE_C_BYTES
        report["vhds"] = {"Ubuntu": {"bytes": 174.3 * GIB, "path": r"C:\ext4.vhdx"},
                          DOCKER_DATA_DISK: {"bytes": 110.1 * GIB, "path": r"C:\docker_data.vhdx"}}
        self.assertIn("99.4 GiB 縮小", compaction_history(report))
        self.assertIn("+122.2 GiB", compaction_history(report))
        self.assertIn("-94.4 GiB", compaction_history(report))
        report["vhds"]["Ubuntu"]["path"] = r"D:\ext4.vhdx"
        self.assertNotIn("+122.2 GiB", compaction_history(report))

    def test_docker_unique_sizes_count_an_image_id_once_across_tags(self):
        rows = [{"Repository": "<none>", "ID": "a", "UniqueSize": "1.2GB", "Containers": "0"},
                {"Repository": "web", "ID": "a", "UniqueSize": "1.2 GB", "Containers": "0"},
                {"Repository": "web", "ID": "b", "UniqueSize": "150MB", "Containers": "1"},
                {"Repository": "ops", "ID": "c", "UniqueSize": "10kB", "Containers": "0"}]
        stats = docker_storage_by_repository(rows)
        self.assertEqual(list(stats), ["web", "ops"])
        self.assertEqual(stats["web"], {"count": 2, "uniqueBytes": 1_350_000_000,
                                        "withoutContainers": 1, "uniqueWithoutContainers": 1_200_000_000})

    def test_windows_powershell_cleanup_log(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "last-run.log"
            path.write_text(json.dumps({"status": "busy", "removedBytes": 0}), encoding="utf-16")
            self.assertEqual(read_cleanup_log(path)["status"], "busy")


if __name__ == "__main__":
    unittest.main()
