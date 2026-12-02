"""Find redundant local Plunode delivery tar files by checking retained release files."""

import argparse
from contextlib import nullcontext
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tarfile
import time

from autopilot_review import review_lock
from dev_build_cache import KIT, ROOT, active_paths, fingerprint


TRANSPORT = re.compile(r"(?:case-release|release|production-transport|preview-transport)-[0-9a-f-]+\.tar")
SEAL = "RELEASE-SHA256SUMS"
REQUIRED = {SEAL, "manifest.json", "images.tar.gz"}
MIB = 1024**2
MIN_TRANSPORT_BYTES = 64 * MIB


@dataclass(frozen=True)
class Delivery:
    path: Path
    retained: Path
    stamp: tuple
    copies: tuple
    bytes: int

    def summary(self, root):
        return {"path": str(self.path.relative_to(root)), "retained": str(self.retained.relative_to(root)),
                "bytes": self.bytes}


def safe_file(path, size=None):
    info = path.lstat()
    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or path.resolve() != path
            or (size is not None and info.st_size != size)):
        raise ValueError(f"Unexpected retained file: {path}")
    return info


def matching_bytes(saved, retained, expected):
    digest = hashlib.sha256() if expected else None
    with saved, retained:
        while chunk := retained.read(4 * MIB):
            if saved.read(len(chunk)) != chunk:
                return False
            if digest is not None:
                digest.update(chunk)
        return not saved.read(1) and (digest is None or digest.hexdigest() == expected)


def verified_copies(archive, members, stage, seal):
    seal_path = stage / SEAL
    safe_file(seal_path, len(seal))
    if seal_path.read_bytes() != seal:
        return None
    expected = {}
    for row in seal.decode("utf-8").splitlines():
        digest, split, name = row.partition("  ")
        if not split or not re.fullmatch(r"[0-9a-f]{64}", digest) or name in expected or name not in members:
            return None
        expected[name] = digest
    if not REQUIRED - {SEAL} <= expected.keys():
        return None

    copies = []
    for name, member in sorted(members.items()):
        path = stage / name
        original = safe_file(path, member.size)
        if stat.S_IMODE(original.st_mode) != member.mode:
            return None
        if (not matching_bytes(archive.extractfile(member), path.open("rb"), expected.get(name))
                or fingerprint(path.lstat()) != fingerprint(original)):
            return None
        copies.append((path, fingerprint(original)))
    return tuple(copies)


def verify(path, cutoff):
    before = safe_file(path)
    if before.st_nlink != 1 or before.st_mtime > cutoff or before.st_size < MIN_TRANSPORT_BYTES:
        return None
    with tarfile.open(path, "r:") as archive:
        members = {}
        for member in archive:
            name = PurePosixPath(member.name)
            if (len(members) >= 300 or not member.isreg() or name.is_absolute() or ".." in name.parts
                    or str(name) in {".", ""} or str(name) != member.name or member.name in members):
                return None
            members[member.name] = member
        # Regular tar writers end with zero records, including optional block padding.
        if not 1024 <= before.st_size - archive.offset <= MIB:
            return None
        archive.fileobj.seek(archive.offset)
        if archive.fileobj.read().strip(b"\0"):
            return None
        if not REQUIRED <= members.keys() or members[SEAL].size > MIB:
            return None
        with archive.extractfile(members[SEAL]) as stream:
            seal = stream.read()
        for candidate in sorted(path.parent.glob(f"*/{SEAL}")):
            try:
                copies = verified_copies(archive, members, candidate.parent, seal)
            except (OSError, ValueError, tarfile.TarError):
                continue
            if copies and fingerprint(path.lstat()) == fingerprint(before):
                return Delivery(path, candidate.parent, fingerprint(before), copies, before.st_blocks * 512)
    return None


def scan(root):
    cutoff = time.time() - 3 * 86400
    active = active_paths()
    results = []
    working = root / ".local"
    if working.is_symlink():
        return results
    for path in sorted(working.glob("*/*.tar")):
        if not TRANSPORT.fullmatch(path.name) or path.parent in active:
            continue
        try:
            result = verify(path, cutoff)
        except (OSError, ValueError, tarfile.TarError):
            continue
        if result is not None:
            results.append(result)
    return results


def plan_id(deliveries):
    inventory = [(str(item.path), item.stamp, [(str(path), stamp) for path, stamp in item.copies])
                 for item in deliveries]
    return hashlib.sha256(json.dumps(inventory).encode("utf-8")).hexdigest()


def remove(deliveries):
    active = active_paths()
    for item in deliveries:
        if (item.path.parent in active or fingerprint(safe_file(item.path)) != item.stamp
                or any(fingerprint(safe_file(path)) != stamp for path, stamp in item.copies)):
            raise ValueError(f"確認後に変更された資材があります: {item.path}")
    removed = 0
    skipped = []
    for item in deliveries:
        try:
            descriptor = os.open(item.path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                current = os.stat(item.path.name, dir_fd=descriptor, follow_symlinks=False)
                if current.st_nlink != 1 or fingerprint(current) != item.stamp:
                    skipped.append(str(item.path))
                    continue
                os.unlink(item.path.name, dir_fd=descriptor)
                removed += item.bytes
            finally:
                os.close(descriptor)
        except OSError:
            skipped.append(str(item.path))
    return removed, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", metavar="PLAN_SHA256", help="Remove only the archive batch confirmed by this preview")
    args = parser.parse_args()
    try:
        with review_lock(KIT) if args.apply else nullcontext():
            deliveries = scan(ROOT)
            plan = plan_id(deliveries)
            if args.apply and args.apply != plan:
                print(json.dumps({"status": "changed"}))
                return
            removed, skipped = remove(deliveries) if args.apply else (0, [])
            result = {"status": "ok", "plan": plan, "candidates": [item.summary(ROOT) for item in deliveries],
                      "bytes": sum(item.bytes for item in deliveries), "removedBytes": removed, "skipped": skipped}
    except RuntimeError as error:
        if not str(error).startswith("共通ロックは使用中"):
            raise
        result = {"status": "busy"}
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
