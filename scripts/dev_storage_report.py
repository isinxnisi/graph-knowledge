"""Collect a local development PC storage report. Only the report files are written."""

import argparse
from datetime import date, datetime, timedelta
from html import escape
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import tempfile
import time


GIB = 1024 ** 3
GOAL_BYTES = 100_000_000_000
WATCH_GIB = 30
LOW_GIB = 15
HISTORY_DAYS = 30
DATE_FILE = re.compile(r"\d{4}-\d{2}-\d{2}\.json")
# Post-compaction measurements documented in docs/verification/DEV_STORAGE_COMPACTION_20261110.md.
COMPACTION_BASELINE = {"date": "2026/11/10", "free": 115623911424,
                       "ubuntu": 98145665024, "docker": 75995545600,
                       "vhd_bytes_before": 182219440128 + 98668904448}
BASELINE_C_BYTES = 982773825536
DOCKER_DATA_DISK = "Docker Desktop データ (disk)"

def command(args, timeout, encoding="utf-8"):
    return subprocess.run(args, capture_output=True, encoding=encoding, errors="replace",
                          timeout=timeout, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def summarize_wsl_usage(output, repository, partial=False):
    """Partition the root filesystem without adding any directory to its own children."""
    root = PurePosixPath("/")
    project = PurePosixPath(repository)
    home = PurePosixPath(*project.parts[:3])
    split = set(project.parents) | {project}
    labels = {project / "backups": "Plunode の配備・復旧記録（backups）",
              project / ".local": "Plunode の作業・退避先（.local）",
              home / ".local": "ユーザーの .local（配備・運用データ等）",
              root / "tmp": "Ubuntu の一時領域（/tmp）", project.parent / ".worktrees": "開発用 worktree",
              home / ".vscode-server": "VS Code Server", home / ".cache": "ユーザーキャッシュ"}
    sizes = {}
    children = {}
    for row in output.strip("\0").split("\0"):
        size, separator, name = row.partition("\t")
        if not separator or not size.isascii() or not size.isdigit():
            continue
        path = PurePosixPath(name)
        sizes[path] = int(size)
        if path != root:
            children.setdefault(path.parent, []).append(path)
    if root not in sizes:
        raise ValueError("ルート領域を最後まで集計できませんでした")

    def ranked(parent):
        return sorted(children.get(parent, ()), key=lambda path: (-sizes[path], path))

    def node(path, depth):
        return {"path": str(path), "label": labels.get(path, str(path)), "bytes": sizes[path],
                "children": [node(child, depth - 1) for child in ranked(path)[:8]] if depth else []}

    groups = []
    todo = [root]
    while todo:
        path = todo.pop()
        if path in split:
            todo.extend(ranked(path))
        else:
            groups.append(node(path, 2))
    groups.sort(key=lambda item: (-item["bytes"], item["path"]))
    return {"bytes": sizes[root], "groups": groups, "partial": partial}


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
    fs = os.statvfs("/")

    def compiler_cache():
        report = inspect(ROOT, Path("/tmp"), 3, False, active_paths())
        eligible = [item for item in report["caches"] if item["status"] == "eligible"]
        return {"bytes": report["eligibleBytes"], "count": len(eligible),
                "largest": [[item["path"], item["bytes"]] for item in
                            sorted(eligible, key=lambda item: -item["bytes"])[:8]]}

    return {"used": (fs.f_blocks - fs.f_bfree) * fs.f_frsize, "free": fs.f_bavail * fs.f_frsize,
            "compiler": measured(errors, "Next.js キャッシュ", compiler_cache), "errors": errors}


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


def read_docker(verbose=False):
    executable = shutil.which("docker.exe")
    if not executable:
        executable = Path(os.environ["ProgramFiles"]) / "Docker" / "Docker" / "resources" / "bin" / "docker.exe"
    args = [str(executable), "--context", "desktop-linux", "system", "df", "--format", "{{json .}}"]
    if verbose:
        args.append("--verbose")
    result = command(args, 40)
    if result.returncode:
        raise ValueError(f"Docker Desktop に接続できませんでした (exit {result.returncode})")
    if verbose:
        return docker_storage_by_repository(json.loads(result.stdout).get("Images") or [])
    return [json.loads(line) for line in result.stdout.splitlines() if line.strip()]


def docker_storage_by_repository(images):
    repositories = {}
    seen = set()
    units = {"B": 1, "KB": 1000, "MB": 1000**2, "GB": 1000**3, "TB": 1000**4}
    # An image ID can have multiple tags. Prefer a named repository and assign it once.
    for image in sorted(images, key=lambda item: (item["Repository"] == "<none>", item["Repository"])):
        image_id = image["ID"]
        if image_id in seen:
            continue
        size = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB)", image["UniqueSize"].upper())
        if not size:
            continue
        seen.add(image_id)
        group = repositories.setdefault(image["Repository"], {"count": 0, "withoutContainers": 0,
                                                                "uniqueBytes": 0, "uniqueWithoutContainers": 0})
        unique = round(float(size[1]) * units[size[2]])
        group["count"] += 1
        group["uniqueBytes"] += unique
        if image["Containers"] == "0":
            group["withoutContainers"] += 1
            group["uniqueWithoutContainers"] += unique
    return dict(sorted(repositories.items(), key=lambda item: (-item[1]["uniqueBytes"], item[0]))[:8])


def running_wsl(executable):
    running = command([executable, "--list", "--running", "--quiet"], 15, encoding="utf-16-le")
    return {line.strip().lstrip("\ufeff").casefold() for line in running.stdout.splitlines()} if not running.returncode else set()


def read_wsl(executable, distribution, repository, errors):
    result = command([executable, "-d", distribution, "--cd", repository, "--exec", "/usr/bin/python3", "-B",
                      "scripts/dev_storage_report.py", "--wsl-probe"], 45)
    if result.returncode:
        raise ValueError(f"WSL の計測に失敗しました (exit {result.returncode})")
    result_data = json.loads(result.stdout)

    def inventory():
        # Run only the fixed system binaries as root to include directories owned by services.
        # -x keeps Windows, Docker and other mounts outside this census. Root and directory totals
        # still include smaller files even when du omits their individual output rows.
        scan = command([executable, "-d", distribution, "-u", "root", "--cd", "/", "--exec", "/usr/bin/timeout",
                        "240", "/usr/bin/nice", "-n", "8", "/usr/bin/du", "-x", "-P", "-B1", "--threshold=64M", "--max-depth=8",
                        "--all", "--null", "--", "/"], 300)
        return summarize_wsl_usage(scan.stdout, repository, partial=scan.returncode != 0)

    result_data["inventory"] = measured(errors, "Ubuntu のファイル全体", inventory)
    return result_data


def read_cleanup_log(path):
    if not path.exists():
        return None
    raw = path.read_bytes()
    encoding = "utf-16" if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    data = json.loads(raw.decode(encoding, errors="replace"))
    return {"at": datetime.fromtimestamp(path.stat().st_mtime).astimezone().isoformat(timespec="minutes"),
            "status": data.get("status", "不明"), "removedBytes": data.get("removedBytes", 0)}


def studio_case_kind(parts, filename):
    if len(parts) < 3 or parts[0] != "cases":
        return None
    extension = Path(filename).suffix.lower()
    if extension in {".mp4", ".mov", ".m4v", ".webm", ".mkv"}:
        return "videoBytes"
    if extension in {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg"}:
        return "audioBytes"
    if (len(parts) >= 7 and parts[-4:-2] == (".cache", "webpack")
            and re.fullmatch(r"remotion-production-\d+(?:\.\d+)+", parts[-2])
            and re.fullmatch(r"[a-f0-9]{32}", parts[-1])
            and re.fullmatch(r"(?:index|\d+)\.pack", filename)):
        return "webpackPackBytes"
    return None


def windows_folder_size(root, studio=False):
    deadline = time.monotonic() + 15
    todo = [(root, None)]
    sizes = {}
    case_files = {"bytes": 0, "videoBytes": 0, "audioBytes": 0, "webpackPackBytes": 0, "webpackPacks": 0}
    partial = False
    while todo:
        directory, top = todo.pop()
        parts = Path(directory).relative_to(root).parts if studio else ()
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
                        if parts[:1] == ("cases",):
                            case_files["bytes"] += info.st_size
                            kind = studio_case_kind(parts, entry.name)
                            if kind:
                                case_files[kind] += info.st_size
                                case_files["webpackPacks"] += kind == "webpackPackBytes"
        except OSError:
            partial = True
    result = {"bytes": sum(sizes.values()), "partial": partial,
              "largest": sorted(sizes.items(), key=lambda item: (-item[1], item[0]))[:8]}
    if studio:
        result["caseFiles"] = case_files
    return result


def windows_groups():
    data = Path(os.environ["LOCALAPPDATA"])
    paths = {"ユーザーの一時ファイル": data / "Temp", "npm キャッシュ": data / "npm-cache",
             "pip キャッシュ": data / "pip" / "Cache", "動画制作室のデータ": data / "Plunode" / "video-studio",
             "動画制作室のメディア": data / "Plunode" / "video-studio-media"}
    groups = {}
    for label, path in paths.items():
        if path.is_dir() and not path.stat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            groups[label] = {"path": str(path), **windows_folder_size(path, studio=label == "動画制作室のデータ")}
    return groups


def collect(distribution, repository, folder):
    errors = []
    windows = shutil.disk_usage("C:\\")
    vhds = measured(errors, "仮想ディスク", lambda: windows_vhds(errors))
    windows_usage = measured(errors, "Windows 側の内訳", windows_groups)
    executable = str(Path(os.environ["SystemRoot"]) / "System32" / "wsl.exe")
    names = measured(errors, "稼働中の WSL 一覧", lambda: running_wsl(executable)) or set()
    wsl = None
    if distribution.casefold() in names:
        wsl = measured(errors, distribution, lambda: read_wsl(executable, distribution, repository, errors))
    else:
        errors.append(f"{distribution} — 稼働中の WSL 一覧に見つかりませんでした")
    docker = measured(errors, "Docker 使用量", read_docker)
    docker_repositories = measured(errors, "Docker イメージの内訳", lambda: read_docker(verbose=True)) if docker else None
    cleanup = measured(errors, "定期キャッシュ整理の記録", lambda: read_cleanup_log(folder.parent / "last-run.log"))
    if wsl:
        errors.extend(wsl["errors"])
    return {"at": datetime.now().astimezone().isoformat(timespec="seconds"), "distribution": distribution,
            "c": {"total": windows.total, "free": windows.free}, "windowsGroups": windows_usage or {},
            "vhds": vhds or {}, "wsl": wsl or {},
            "docker": docker or [], "dockerRepositories": docker_repositories or {},
            "cleanup": cleanup, "errors": errors}


def gib(size):
    return f"{size / GIB:,.1f} GiB" if size is not None else "未計測"


def gb(size):
    return f"{size / 1_000_000_000:,.1f} GB"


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


def usage_children(group):
    rows = []
    for child in group["children"]:
        name = child["path"].removeprefix(group["path"] + "/")
        label = f"<code>{escape(name)}</code> <b>{gib(child['bytes'])}</b>"
        nested = usage_children(child)
        rows.append(f"<li><details><summary>{label}</summary>{nested}</details></li>" if nested else f"<li>{label}</li>")
    return f"<ul class=usage-children>{''.join(rows)}</ul>" if rows else ""


def usage_breakdown(wsl, old_wsl):
    inventory = wsl.get("inventory")
    used = wsl.get("used")
    if inventory is None or not used:
        return "<p>Ubuntu が稼働しているときに、ファイル全体の内訳を計測します。</p>"
    groups = inventory["groups"]
    primary = [group for group in groups if group["bytes"] >= GIB][:8]
    remaining = [group for group in groups if group not in primary]
    remainder = inventory["bytes"] - sum(group["bytes"] for group in primary)
    old_inventory = old_wsl.get("inventory") or {}
    old_groups = {group["path"]: group for group in old_inventory.get("groups", [])}
    comparable = not inventory["partial"] and not old_inventory.get("partial")

    def row(group):
        label = escape(group["label"])
        nested = usage_children(group)
        path = escape(group["path"])
        description = f"<details><summary title=\"{path}\">{label}</summary><code class=muted>{path}</code>{nested}</details>" if nested else label
        prior = old_groups.get(group["path"], {}).get("bytes") if comparable else None
        return (f"<tr><th scope=row>{description}</th><td>{gib(group['bytes'])}</td>"
                f"<td>{group['bytes'] / used:.0%}</td><td>{difference(group['bytes'], prior)}</td></tr>")

    remaining_list = usage_children({"path": "", "children": remaining})
    small = f"<details><summary>その他のファイル</summary>{remaining_list}<span class=muted>表示下限未満の項目を含みます。</span></details>"
    other_row = f"<tr><th scope=row>{small}</th><td>{gib(remainder)}</td><td>{remainder / used:.0%}</td><td>—</td></tr>"
    suffix = " ／ 一部未計測" if inventory["partial"] else ""
    observed = inventory["bytes"]
    residual = used - observed
    covered = f"ファイル集計 {gib(observed)}{suffix} ／ Ubuntu の使用量との差 {gib(abs(residual))}"
    if residual < 0:
        covered += "（ファイル集計が上回る）"
    return table(["大きい場所", "容量", "使用量比", "前回比"], [*(row(group) for group in primary), other_row]) + f"<p class=muted>{covered}</p>"


def compaction_history(report):
    c = report["c"]
    disks = report["vhds"]
    ubuntu = disks.get("Ubuntu", {})
    docker = disks.get(DOCKER_DATA_DISK, {})
    if (c["total"] != BASELINE_C_BYTES or report["distribution"] != "Ubuntu" or
            not all(disk.get("path", "").lower().startswith("c:\\") and not disk.get("sparseOrCompressed")
                    for disk in (ubuntu, docker))):
        return "<p>比較できる圧縮直後の記録がありません。</p>"
    baseline = COMPACTION_BASELINE
    before_vhds = baseline["ubuntu"] + baseline["docker"]
    current_vhds = ubuntu["bytes"] + docker["bytes"]
    rows = [("C ドライブの空き", baseline["free"], c["free"]),
            ("Ubuntu の VHDX", baseline["ubuntu"], ubuntu["bytes"]),
            ("Docker データの VHDX", baseline["docker"], docker["bytes"]),
            ("VHDX 2本の合計", before_vhds, current_vhds)]
    change_elsewhere = (baseline["free"] - c["free"]) - (current_vhds - before_vhds)
    reclaimed = baseline["vhd_bytes_before"] - before_vhds
    return (table(["測定項目", f"{baseline['date']} 圧縮直後", "現在", "増減"],
                  [line([label, gib(before), gib(now), difference(now, before)]) for label, before, now in rows])
            + f"<p>11月10日の圧縮で VHDX 2本は {gib(reclaimed)} 縮小し、その後 {difference(current_vhds, before_vhds)}。"
              f" 同期間の C ドライブのその他の使用量は差し引き {difference(change_elsewhere, 0)} です。</p>")


def panel(title, contents):
    return f"<details class=panel><summary>{escape(title)}</summary>{contents}</details>"


def render(report, previous):
    windows = report["c"]
    wsl = report["wsl"]
    old_wsl = previous.get("wsl", {}) if previous.get("distribution") == report["distribution"] else {}
    previous_at = previous.get("at")
    comparison = f"日次の比較元 {display_time(previous_at)}" if previous_at else "日次の比較は次の計測日から"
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

    groups = usage_breakdown(wsl, old_wsl)
    windows_groups = group_table(report.get("windowsGroups", {}), previous.get("windowsGroups", {}), increases, "Windows")
    growth = "".join(f"<li>{escape(name)} <b>{difference(size, 0)}</b></li>"
                     for name, size in sorted(increases, key=lambda item: -item[1])[:4] if size >= GIB / 10)
    if growth:
        growth = f"<ul>{growth}</ul>"
    else:
        growth = "<p>比較できた項目に 0.1 GiB 以上の増加はありません。</p>" if previous_at else ""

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
    repositories = report.get("dockerRepositories", {})
    image_details = "<p>イメージごとの内訳を計測できませんでした。</p>"
    if repositories:
        image_details = table(["イメージのリポジトリ", "イメージ数", "専有容量", "参照コンテナ0件", "その専有容量"],
                              [line([name if name != "<none>" else "タグなし", group["count"], gib(group["uniqueBytes"]),
                                     group["withoutContainers"], gib(group["uniqueWithoutContainers"])])
                               for name, group in repositories.items()])
        image_details += "<p>専有容量はイメージ間の共有レイヤーを除き、同じイメージIDを1件として集計します。</p>"
    errors = "".join(f"<li>{escape(error)}</li>" for error in report["errors"])
    errors = panel("計測できなかった項目", f"<ul>{errors}</ul>") if errors else ""
    cleanup_panel = panel("整理候補と定期整理の記録", f"<p>{candidates}</p><p>{escape(last_cleanup)}</p>"
                          + details("Next.js キャッシュの場所", compiler.get("largest", []) if compiler else []))
    docker_panel = panel("Docker イメージの専有容量（リポジトリ別）", image_details + "<p>整理する場合は復旧用アーカイブと照合します。</p>")
    growth_panel = panel("日次で増えた仮想ディスク・Windows の項目", growth) if growth else ""

    return f"""<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Plunode 開発PCの容量</title>
<style>
body{{margin:0;background:#f2f5f7;color:#172632;font:14px/1.45 system-ui,sans-serif}}
main{{max-width:90rem;margin:auto;padding:.65rem 1rem}} h1,h2{{line-height:1.2;margin:0}} h1{{font-size:1.35rem}} h2{{font-size:1.04rem;margin-bottom:.35rem}}
header{{display:flex;align-items:baseline;justify-content:space-between;gap:.3rem 1rem;flex-wrap:wrap}} p{{margin:.4rem 0}}
.metrics{{display:flex;flex-wrap:wrap;gap:.15rem 1.5rem;padding:.35rem 0;margin:.4rem 0 .6rem;border-block:1px solid #d4dde4}}
.metrics strong{{font-size:1.12rem}} .muted{{color:#425767}} .alert{{color:#8d370b;font-weight:700}}
.primary{{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);align-items:start;gap:.65rem}}
section,.panel{{background:#fff;border:1px solid #d4dde4;border-radius:.3rem;padding:.5rem .65rem;min-width:0}}
.panel{{margin-top:.4rem}} .panel>summary{{font-weight:650}} .panel[open]>summary{{margin-bottom:.4rem}}
.storage-controls{{margin-bottom:.55rem}} .action-buttons{{display:flex;flex-wrap:wrap;gap:.35rem}}
.action-buttons button{{font:inherit;color:#152b3a;background:#eef3f7;border:1px solid #bacad6;border-radius:.25rem;padding:.32rem .65rem;cursor:pointer}}
.action-buttons form:first-child button{{color:#fff;background:#225878;border-color:#225878}}
.action-buttons button:disabled{{opacity:.58;cursor:wait}}
.scroller{{overflow:auto}} table{{border-collapse:collapse;width:100%;text-align:left;font-variant-numeric:tabular-nums}}
th,td{{border-bottom:1px solid #e3e9ee;padding:.22rem .38rem;vertical-align:top}}
thead th{{background:#eaf0f4;white-space:nowrap}} tbody th{{font-weight:500}}
td{{white-space:nowrap}} td:last-child,code{{overflow-wrap:anywhere}} .panel td:last-child{{white-space:normal}}
summary{{cursor:pointer}} summary:hover{{text-decoration:underline}} ul{{padding-left:1.2rem;margin:.25rem 0}} li b{{white-space:nowrap}}
.usage-children{{font-size:.9em}} .usage-children ul{{font-size:inherit}}
@media(max-width:56rem){{.primary{{grid-template-columns:1fr}}}}
</style></head><body><main>
<header><h1>開発PCの容量</h1><span class=muted>{display_time(report['at'])} ／ {escape(comparison)}</span></header>
<div class=metrics>
<span>C ドライブの空き <strong>{gib(free)}</strong> / {gib(windows['total'])} <span class=alert>{level}</span></span>
<span>{escape(report['distribution'])} 内 <strong>{gib(wsl.get('used'))}</strong></span>
</div>
<div id="storage-actions"></div>
<div class=primary>
<section><h2>{escape(report['distribution'])} の使用量の内訳</h2>{groups}</section>
<section><h2>C ドライブの空きと仮想ディスクの増減</h2>{compaction_history(report)}
<p class=muted>C の空きの日次差 {difference(free, previous.get('c', {}).get('free'))} ／ Ubuntu 内の日次差 {difference(wsl.get('used'), old_wsl.get('used'))}</p>
<h2>Docker の内訳</h2>{docker}
<p class=muted>上表は Docker の集計値です。C に戻る容量は圧縮前後の空きで確認します。</p></section>
</div>
{growth_panel}
{panel('Windows 側の仮想ディスクの詳細', disks)}
{panel('Windows 側のキャッシュ・一時領域・制作室', windows_groups)}
{docker_panel}{cleanup_panel}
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
