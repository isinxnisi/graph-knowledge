import hashlib
import os
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import patch

from dev_storage_transport import SEAL, plan_id, remove, scan


class TransportTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.group = self.root / ".local" / "group"
        self.retained = self.group / "sealed"
        self.retained.mkdir(parents=True)
        self.archive = self.group / "release-abc123.tar"
        files = {"manifest.json": b"{}", "images.tar.gz": b"mock image", "receipt.txt": b"completed"}
        for name, value in files.items():
            (self.retained / name).write_bytes(value)
        (self.retained / SEAL).write_text("".join(f"{hashlib.sha256(value).hexdigest()}  {name}\n"
                                                for name, value in files.items() if name != "receipt.txt"))
        with tarfile.open(self.archive, "x:") as stream:
            for name in (*files, SEAL):
                stream.add(self.retained / name, arcname=name)
        old = time.time() - 4 * 86400
        os.utime(self.archive, (old, old))
        self.addCleanup(patch.stopall)
        patch("dev_storage_transport.MIN_TRANSPORT_BYTES", 1).start()
        self.active = patch("dev_storage_transport.active_paths", return_value=set()).start()

    def test_removes_only_the_verified_transport(self):
        items = scan(self.root)
        self.assertEqual(len(items), 1)
        self.assertEqual(plan_id(scan(self.root)), plan_id(items))
        removed, skipped = remove(items)
        self.assertGreater(removed, 0)
        self.assertEqual(skipped, [])
        self.assertFalse(self.archive.exists())
        self.assertEqual((self.retained / "images.tar.gz").read_bytes(), b"mock image")
        self.assertTrue((self.retained / SEAL).exists())

    def test_modified_copy_or_active_stage_never_matches(self):
        verified = scan(self.root)
        self.active.return_value = {self.group}
        self.assertEqual(scan(self.root), [])
        self.active.return_value = set()
        receipt = self.retained / "receipt.txt"
        receipt.write_bytes(b"different")
        self.assertEqual(scan(self.root), [])
        with self.assertRaises(ValueError):
            remove(verified)
        self.assertTrue(self.archive.exists())

    def test_rejects_symlink_even_when_bytes_match(self):
        receipt = self.retained / "receipt.txt"
        outside = self.root / "outside.txt"
        receipt.rename(outside)
        receipt.symlink_to(outside)
        self.assertEqual(scan(self.root), [])

    def test_rejects_appended_data_after_tar_end_records(self):
        with self.archive.open("ab") as stream:
            stream.write(b"unique unindexed payload")
        old = time.time() - 4 * 86400
        os.utime(self.archive, (old, old))
        self.assertEqual(scan(self.root), [])


if __name__ == "__main__":
    unittest.main()
