"""Collect a local development PC storage report. Only the report files are written."""

import argparse
from datetime import date, datetime, timedelta
from html import escape
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import time


GIB = 1024 ** 3
WATCH_GIB = 30
LOW_GIB = 15
HISTORY_DAYS = 30
DATE_FILE = re.compile(r"\d{4}-\d{2}-\d{2}\.json")


def command(args, timeout, encoding="utf-8"):
    return subprocess.run(args, capture_output=True, encoding=encoding, errors="replace",
                          timeout=timeout, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def linux_group(path, same_device):
    if not path.exists():
        return {"bytes": 0, "largest": []}
    if path.is_symlink() or path.stat().st_dev != same_device:
        raise ValueError("別の保存先を参照")
    result = command(["du", "-x", "-P", "-B1", "--max-depth=1", "--all", "--null", "--", str(path)], 75)
    entries = {}
    for row in result.stdout.strip("\0").split("\0"):
        size, separator, name = row.partition("\t")
        # --all includes files below the requested depth on some versions of du.
        if separator and (name == str(path) or Path(name).parent == path):
            entries[name] = int(size)
    total = entries.pop(str(path), None)
    if total is None:
        raise ValueError("容量を取得できませんでした")
    return {"bytes": total, "partial": result.returncode != 0,
            "largest": sorted(entries.items(), key=lambda item: (-item[1], item[0]))[:8]}


def measured(errors, label, probe):
    try:
        return probe()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as exc:
        message = "計測が時間切れ" if isinstance(exc, subprocess.TimeoutExpired) else str(exc)
        errors.append(f"{label} — {message}")
        return None


def wsl_probe():
    from dev_build_cache import ROOT, active_paths, inspect

    errors = []
    home = Path.home()
    device = Path("/").stat().st_dev
    fs = os.statvfs("/")
    paths = {
        "配備・復旧記録": ROOT / "backups", "作業用の退避先": ROOT / ".local", "一時ファイル": Path("/tmp"),
        "ユーザーキャッシュ": home / ".cache", "npm キャッシュ": home / ".npm",
        "APT アーカイブ": Path("/var/cache/apt/archives"),
    }
    groups = {}
    for label, path in paths.items():
        group = measured(errors, label, lambda: linux_group(path, device))
        groups[label] = {"path": str(path), **(group or {})}

    def compiler_cache():
        report = inspect(ROOT, Path("/tmp"), 3, False, active_paths())
        eligible = [item for item in report["caches"] if item["status"] == "eligible"]
        return {"bytes": report["eligibleBytes"], "count": len(eligible),
                "largest": [[item["path"], item["bytes"]] for item in
                            sorted(eligible, key=lambda item: -item["bytes"])[:8]]}

    return {"used": (fs.f_blocks - fs.f_bfree) * fs.f_frsize, "free": fs.f_bavail * fs.f_frsize,
            "groups": groups, "compiler": measured(errors, "Next.js キャッシュ", compiler_cache), "errors": errors}


def windows_vhds(errors):
    import winreg

    files = {}
    key_path = r"Software\Microsoft\Windows\CurrentVersion\Lxss"
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path) as key:
        for index in range(winreg.QueryInfoKey(key)[0]):
            with winreg.OpenKey(key, winreg.EnumKey(key, index)) as distro:
                try:
                    name, _ = winreg.QueryValueEx(distro, "DistributionName")
                    base, _ = winreg.QueryValueEx(distro, "BasePath")
                except FileNotFoundError:
                    continue
                try:
                    filename, _ = winreg.QueryValueEx(distro, "VhdFileName")
                except FileNotFoundError:
                    filename = "ext4.vhdx"
                files[name] = Path(os.path.expandvars(base)) / filename

    docker = Path(os.environ["LOCALAPPDATA"]) / "Docker" / "wsl"
    for path in (docker / "disk" / "docker_data.vhdx", docker / "data" / "ext4.vhdx"):
        if path.is_file():
            files[f"Docker Desktop データ ({path.parent.name})"] = path

    disks = {}
    for name, path in sorted(files.items()):
        plain = str(path).removeprefix("\\\\?\\")
        info = measured(errors, name, path.stat) if path.exists() else None
        if info is not None:
            special = stat.FILE_ATTRIBUTE_SPARSE_FILE | stat.FILE_ATTRIBUTE_COMPRESSED
            disks[name] = {"path": plain, "bytes": info.st_size,
                           "sparseOrCompressed": bool(info.st_file_attributes & special)}
    if not any(name.startswith("Docker Desktop データ") for name in disks):
        errors.append("Docker Desktop データ VHDX — 標準の保存先に見つかりませんでした")
    return disks


def read_docker():
    executable = shutil.which("docker.exe")
    if not executable:
        executable = Path(os.environ["ProgramFiles"]) / "Docker" / "Docker" / "resources" / "bin" / "docker.exe"
    result = command([str(executable), "--context", "desktop-linux", "system", "df", "--format", "{{json .}}"], 40)
    if result.returncode:
        raise ValueError(f"Docker Desktop に接続できませんでした (exit {result.returncode})")
    return [json.loads(line) for line in result.stdout.splitlines() if line.strip()]


def read_wsl(distribution, repository):
    executable = str(Path(os.environ["SystemRoot"]) / "System32" / "wsl.exe")
    running = command([executable, "--list", "--running", "--quiet"], 15, encoding="utf-16-le")
    names = [line.strip().lstrip("\ufeff") for line in running.stdout.splitlines()]
    if running.returncode or distribution.casefold() not in {name.casefold() for name in names}:
        raise ValueError("稼働中の WSL 一覧に見つかりませんでした")
    result = command([executable, "-d", distribution, "--cd", repository, "--exec", "/usr/bin/python3", "-B",
                      "scripts/dev_storage_report.py", "--wsl-probe"], 505)
    if result.returncode:
        raise ValueError(f"WSL の計測に失敗しました (exit {result.returncode})")
    return json.loads(result.stdout)


def read_cleanup_log(path):
    if not path.exists():
        return None
    raw = path.read_bytes()
    encoding = "utf-16" if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    data = json.loads(raw.decode(encoding, errors="replace"))
    return {"at": datetime.fromtimestamp(path.stat().st_mtime).astimezone().isoformat(timespec="minutes"),
            "status": data.get("status", "不明"), "removedBytes": data.get("removedBytes", 0)}


def windows_folder_size(root):
    deadline = time.monotonic() + 15
    todo = [(root, None)]
    sizes = {}
    partial = False
    while todo:
        directory, top = todo.pop()
        try:
            with os.scandir(directory) as entries:
                for entry in entries:
                    if time.monotonic() >= deadline:
                        partial = True
                        todo.clear()
                        break
                    try:
                        info = entry.stat(follow_symlinks=False)
                    except OSError:
                        partial = True
                        continue
                    if info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                        continue
                    group = top or entry.path
                    if stat.S_ISDIR(info.st_mode):
                        todo.append((entry.path, group))
                    else:
                        sizes[group] = sizes.get(group, 0) + info.st_size
        except OSError:
            partial = True
    return {"bytes": sum(sizes.values()), "partial": partial,
            "largest": sorted(sizes.items(), key=lambda item: (-item[1], item[0]))[:8]}


def windows_groups():
    data = Path(os.environ["LOCALAPPDATA"])
    paths = {"ユーザーの一時ファイル": data / "Temp", "npm キャッシュ": data / "npm-cache",
             "pip キャッシュ": data / "pip" / "Cache", "動画制作室のデータ": data / "Plunode" / "video-studio",
             "動画制作室のメディア": data / "Plunode" / "video-studio-media"}
    groups = {}
    for label, path in paths.items():
        if path.is_dir() and not path.stat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            groups[label] = {"path": str(path), **windows_folder_size(path)}
    return groups


def collect(distribution, repository, folder):
    errors = []
    windows = shutil.disk_usage("C:\\")
    vhds = measured(errors, "仮想ディスク", lambda: windows_vhds(errors))
    windows_usage = measured(errors, "Windows 側の内訳", windows_groups)
    wsl = measured(errors, distribution, lambda: read_wsl(distribution, repository))
    docker = measured(errors, "Docker 使用量", read_docker)
    cleanup = measured(errors, "定期キャッシュ整理の記録", lambda: read_cleanup_log(folder.parent / "last-run.log"))
    if wsl:
        errors.extend(wsl["errors"])
    return {"at": datetime.now().astimezone().isoformat(timespec="seconds"), "distribution": distribution,
            "c": {"total": windows.total, "free": windows.free}, "windowsGroups": windows_usage or {},
            "vhds": vhds or {}, "wsl": wsl or {},
            "docker": docker or [], "cleanup": cleanup, "errors": errors}


def gib(size):
    return f"{size / GIB:,.1f} GiB" if size is not None else "未計測"


def difference(size, prior):
    if size is None or prior is None:
        return "—"
    change = (size - prior) / GIB
    if not change:
        return "変化なし"
    if abs(change) < 0.05:
        return "0.1 GiB 未満の増減"
    return f"{change:+,.1f} GiB"


def display_time(value):
    return datetime.fromisoformat(value).strftime("%Y/%m/%d %H:%M")


def line(items):
    return "<tr>" + "".join(f"<td>{escape(str(item))}</td>" for item in items) + "</tr>"


def table(headers, rows):
    heading = "".join(f"<th scope=col>{escape(text)}</th>" for text in headers)
    return f"<div class=scroller><table><thead><tr>{heading}</tr></thead><tbody>{''.join(rows)}</tbody></table></div>"


def details(label, rows):
    lines = "".join(f"<li><code>{escape(path)}</code> <b>{gib(size)}</b></li>" for path, size in rows)
    return f"<details><summary>{escape(label)}</summary><ul>{lines}</ul></details>" if lines else ""


def comparable_size(current, old):
    if current.get("path") == old.get("path") and not current.get("partial") and not old.get("partial"):
        return old.get("bytes")
    return None


def group_table(groups, old_groups, increases, prefix):
    rows = []
    for label, group in groups.items():
        prior = comparable_size(group, old_groups.get(label, {}))
        size = group.get("bytes")
        partial = group.get("partial", False)
        if size is not None and prior is not None and size > prior:
            increases.append((f"{prefix} {label}", size - prior))
        rows.append(line([label, gib(size) + ("（一部未計測）" if partial else ""),
                          difference(None if partial else size, prior), group["path"]]))
    if not rows:
        return "<p>未計測</p>"
    listing = table(["計測先", "使用量", "前回比", "パス"], rows)
    return listing + "".join(details(f"{label}の上位項目", group.get("largest", [])) for label, group in groups.items())


def render(report, previous):
    windows = report["c"]
    wsl = report["wsl"]
    old_wsl = previous.get("wsl", {}) if previous.get("distribution") == report["distribution"] else {}
    previous_at = previous.get("at")
    comparison = f"比較元 {display_time(previous_at)}" if previous_at else "初回計測"
    free = windows["free"]
    level = "要確認" if free < LOW_GIB * GIB else "注意" if free < WATCH_GIB * GIB else "余裕あり"
    rows = []
    increases = []
    for name, disk in report["vhds"].items():
        old_disk = previous.get("vhds", {}).get(name, {})
        prior = comparable_size(disk, old_disk)
        if prior is not None and disk["bytes"] > prior:
            increases.append((f"{name} VHDX", disk["bytes"] - prior))
        note = "（スパース・圧縮属性あり）" if disk["sparseOrCompressed"] else ""
        rows.append(line([name, gib(disk["bytes"]), difference(disk["bytes"], prior), disk["path"] + note]))
    disks = table(["仮想ディスク", "ファイルサイズ", "前回比", "保存先"], rows) if rows else "<p>未計測</p>"

    wsl_groups = wsl.get("groups", {})
    groups = group_table(wsl_groups, old_wsl.get("groups", {}), increases, "WSL")
    windows_groups = group_table(report.get("windowsGroups", {}), previous.get("windowsGroups", {}), increases, "Windows")
    growth = "".join(f"<li>{escape(name)} <b>{difference(size, 0)}</b></li>"
                     for name, size in sorted(increases, key=lambda item: -item[1])[:4] if size >= GIB / 10)
    if growth:
        growth = f"<ul>{growth}</ul>"
    else:
        growth = "<p>比較できた項目に 0.1 GiB 以上の増加はありません。</p>" if previous_at else "<p>翌日以降、前日以前の直近記録との増減を表示します。</p>"

    compiler = wsl.get("compiler")
    candidates = "候補を計測できませんでした。"
    if compiler is not None:
        candidates = f"既存の点検で整理候補になった Next.js キャッシュは {compiler['count']} か所、{gib(compiler['bytes'])} です。"
    cleanup = report["cleanup"]
    last_cleanup = "定期整理の記録を取得できませんでした。"
    if cleanup:
        status = {"ok": "実行済み", "busy": "作業中のためスキップ"}.get(cleanup["status"], cleanup["status"])
        last_cleanup = f"前回の定期整理 {display_time(cleanup['at'])} ／ {status} ／ 回収 {gib(cleanup['removedBytes'])}"
    docker = table(["種別", "使用量", "Docker の回収可能表示"],
                   [line([row["Type"], row["Size"], row["Reclaimable"]]) for row in report["docker"]]) if report["docker"] else "<p>未計測</p>"
    errors = "".join(f"<li>{escape(error)}</li>" for error in report["errors"])
    errors = f"<section><h2>計測できなかった項目</h2><ul>{errors}</ul></section>" if errors else ""

    return f"""<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Plunode 開発PCの容量</title>
<style>
body{{margin:0;background:#f4f6f8;color:#172632;font:16px/1.6 system-ui,sans-serif}}
main{{max-width:76rem;margin:auto;padding:1.5rem}} h1,h2{{line-height:1.25;margin:0 0 .55rem}}
header p,section p{{margin:.35rem 0 .75rem}} section,.card{{background:white;border:1px solid #dbe2e7;border-radius:.6rem;padding:1rem;margin-top:1rem}}
.cards{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(18rem,100%),1fr));gap:1rem}}
.card strong{{display:block;font-size:1.85rem}} small{{color:#435868}} .alert{{color:#8d370b}}
.scroller{{overflow:auto}} table{{border-collapse:collapse;width:100%;text-align:left}}
th,td{{border-bottom:1px solid #e4e9ed;padding:.5rem .65rem;vertical-align:top}} th,td:nth-child(2),td:nth-child(3){{white-space:nowrap}}
td:last-child,code{{overflow-wrap:anywhere}} th{{background:#eff3f6}} details{{margin-top:.6rem}}
summary{{cursor:pointer}} ul{{padding-left:1.35rem}} li b{{white-space:nowrap}}
</style></head><body><main>
<header><h1>開発PCの容量</h1><p>計測 {display_time(report['at'])}<br>{escape(comparison)}</p></header>
<div class=cards>
<div class=card><b>C ドライブの空き</b><strong>{gib(free)}</strong><span class=alert>{level}</span> ／ 全体 {gib(windows['total'])}<br>
<small>前回比 {difference(free, previous.get('c', {}).get('free'))}。注意 {WATCH_GIB} GiB 未満、要確認 {LOW_GIB} GiB 未満</small></div>
<div class=card><b>{escape(report['distribution'])} 内の使用量</b><strong>{gib(wsl.get('used'))}</strong>
<small>前回比 {difference(wsl.get('used'), old_wsl.get('used'))} ／ Linux 内の空き {gib(wsl.get('free'))}</small></div>
</div>
<section><h2>前回より増えた主な項目</h2>{growth}</section>
<section><h2>整理候補</h2><p>{candidates}</p><p>{escape(last_cleanup)}</p>
{details('Next.js キャッシュの場所', compiler.get('largest', []) if compiler else [])}
<p>個別の整理を依頼するときは、このレポートと <code>docs/runbooks/DEV_STORAGE.md</code> を指定してください。</p></section>
<section><h2>Windows 側の仮想ディスク</h2>{disks}
<p>Linux 内を整理したあとも、C ドライブ側の空きや VHDX のサイズは別に確認します。</p></section>
<section><h2>Windows 側の内訳</h2>{windows_groups}</section>
<section><h2>WSL 内の内訳</h2>{groups}</section>
<section><h2>Docker Desktop の内訳</h2>{docker}
<p>回収可能表示には共有サービスのデータも含まれます。実際の整理はコンテナの参照先や復旧用アーカイブを照合します。</p></section>
{errors}</main></body></html>
"""


def atomic_text(path, contents):
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".report-", delete=False) as temporary:
        temporary.write(contents.encode("utf-8"))
    temp_path = Path(temporary.name)
    try:
        temp_path.replace(path)
    finally:
        temp_path.unlink(missing_ok=True)


def save_report(folder, report):
    folder.mkdir(parents=True, exist_ok=True)
    today = date.fromisoformat(report["at"][:10])
    oldest = today - timedelta(days=HISTORY_DAYS - 1)
    previous = {}
    for path in sorted(folder.glob("*.json"), reverse=True):
        if not DATE_FILE.fullmatch(path.name):
            continue
        try:
            day = date.fromisoformat(path.stem)
        except ValueError:
            continue
        if day < oldest:
            path.unlink(missing_ok=True)
        elif day < today and not previous:
            try:
                candidate = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(candidate, dict) and isinstance(candidate.get("at"), str):
                    datetime.fromisoformat(candidate["at"])
                    previous = candidate
            except (OSError, ValueError):
                continue
    atomic_text(folder / f"{today}.json", json.dumps(report, ensure_ascii=False, indent=2))
    atomic_text(folder / "latest.html", render(report, previous))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wsl-probe", action="store_true")
    parser.add_argument("--distribution")
    parser.add_argument("--repository")
    parser.add_argument("--folder", type=Path)
    args = parser.parse_args()
    if args.wsl_probe:
        print(json.dumps(wsl_probe()))
    elif args.distribution and args.repository and args.folder:
        save_report(args.folder, collect(args.distribution, args.repository, args.folder))
    else:
        parser.error("Expected --distribution, --repository and --folder")


if __name__ == "__main__":
    main()
