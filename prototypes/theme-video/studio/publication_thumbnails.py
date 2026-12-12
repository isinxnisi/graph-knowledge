"""Create and retain upload thumbnail candidates from a finished video edition."""
import hashlib
import io
import json
from functools import lru_cache
import logging
import math
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps, ImageStat, UnidentifiedImageError

from author_files import plain_path, read_text
from case_activity import record
from case_library import require_active
from direct_production import movie_duration
from thumbnail_design import design


FOLDER = "youtube-thumbnails"
ID = re.compile(r"[0-9a-f]{32}")
LIMIT = 12
AUTO_TIMES = (.08, .22, .38, .54, .70, .86)


def _source(ledger, case, run, language):
    return plain_path(ledger.folder, ledger.media(case, run, language, "video.mp4"))


def _state(ledger, folder):
    if not folder.exists():
        return {"candidates": [], "selectedId": None}
    plain_path(ledger.folder, folder, directory=True)
    try:
        data = json.loads(read_text(ledger.folder, folder / "candidates.json", 24_000))
    except FileNotFoundError:
        data = {"candidates": [], "selectedId": None}
    candidates = []
    for item in data["candidates"]:
        if not isinstance(item.get("id"), str) or not ID.fullmatch(item["id"]):
            raise ValueError("サムネイル候補の保存記録を確認してください。")
        try:
            plain_path(ledger.folder, folder / f"{item['id']}.jpg")
        except FileNotFoundError:
            continue
        candidates.append(item)
    selection = data["selectedId"]
    return {"candidates": candidates, "selectedId": selection if any(item["id"] == selection for item in candidates) else None}


def candidate_path(ledger, case, run, language, candidate_id):
    if not isinstance(candidate_id, str) or not ID.fullmatch(candidate_id):
        raise KeyError(candidate_id)
    folder = _source(ledger, case, run, language).parent / FOLDER
    if not any(item["id"] == candidate_id for item in _state(ledger, folder)["candidates"]):
        raise KeyError(candidate_id)
    return plain_path(ledger.folder, folder / f"{candidate_id}.jpg")


def _atomic_file(path, data):
    with tempfile.NamedTemporaryFile(prefix=".candidate-", suffix=".tmp", dir=path.parent, delete=False) as output:
        temp = Path(output.name)
        try:
            output.write(data)
            output.close()
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def _save(ledger, folder, state, images=()):
    plain_path(ledger.folder, folder.parent, directory=True)
    folder.mkdir(exist_ok=True)
    plain_path(ledger.folder, folder, directory=True)
    for item, data in images:
        file = folder / f"{item['id']}.jpg"
        if file.exists():
            plain_path(ledger.folder, file)
        else:
            _atomic_file(file, data)
    _atomic_file(folder / "candidates.json", json.dumps(state, ensure_ascii=False).encode("utf-8"))
    retained = {item["id"] for item in state["candidates"]}
    for path in folder.iterdir():
        if ((path.suffix == ".jpg" and ID.fullmatch(path.stem) and path.stem not in retained)
                or re.fullmatch(r"\.candidate-[a-zA-Z0-9_-]+\.tmp", path.name)):
            try:
                plain_path(ledger.folder, path).unlink()
            except (OSError, ValueError):
                # The manifest is already committed. A later edit can clean up a file held open by a viewer.
                continue


def _signature(path):
    info = path.stat()
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns)


@lru_cache(maxsize=48)
def _duration(path, signature):
    # The signature is part of the cache key so replacement videos are reprobed.
    try:
        return movie_duration(path)
    except (OSError, subprocess.SubprocessError):
        raise RuntimeError("完成映像を開けません。制作室のFFmpegを確認してください。") from None


def _frame(movie, time):
    try:
        process = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-ss", f"{time:.6f}",
                                  "-protocol_whitelist", "file", "-f", "mov", "-i", str(movie),
                                  "-map", "0:v:0", "-frames:v", "1", "-vf",
                                  "scale=1280:1280:force_original_aspect_ratio=decrease,setsar=1",
                                  "-c:v", "png", "-threads", "1", "-f", "image2pipe", "-"],
                                 capture_output=True, timeout=15,
                                 creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.SubprocessError):
        raise RuntimeError("映像を読み取れません。FFmpegまたは映像の保存場所を確認してください。") from None
    if process.returncode or not process.stdout:
        return None
    try:
        with Image.open(io.BytesIO(process.stdout)) as frame:
            return frame.convert("RGB")
    except (UnidentifiedImageError, OSError):
        return None


def _distinct(frames):
    result = []
    comparisons = []
    for time, frame in frames:
        small = frame.resize((24, 24), Image.Resampling.BILINEAR)
        grays = ImageStat.Stat(ImageOps.grayscale(small))
        if not 16 < grays.mean[0] < 248 or grays.stddev[0] < 9:
            continue
        if any(sum(ImageStat.Stat(ImageChops.difference(small, old)).mean) / 3 < 8 for old in comparisons):
            continue
        result.append((time, frame))
        comparisons.append(small)
        if len(result) == 3:
            break
    return result or frames[:1]


def _font_path(language):
    windows = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
    if language == "ja":
        paths = (windows / "YuGothB.ttc", Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"),
                 Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"))
    else:
        paths = (windows / "segoeuib.ttf", windows / "arialbd.ttf",
                 Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"))
    path = next((entry for entry in paths if entry.is_file()), None)
    if not path:
        raise ValueError("見出しを描画するフォントがありません。完成映像の場面だけで候補を作れます。")
    return path


def _wrap(title, font, width):
    lines = []
    remaining = title
    while remaining:
        line = ""
        for character in remaining:
            if font.getlength(line + character) > width:
                break
            line += character
        if line and len(line) < len(remaining) and " " in line and remaining[len(line)] != " ":
            line = line.rsplit(" ", 1)[0]
        lines.append(line.strip())
        remaining = remaining[len(line):].lstrip()
    return lines


def _headline(image, title, language):
    width, height = image.size
    portrait = height > width
    font_path = _font_path(language)
    left, top = (52, 53) if portrait else (63, 47)
    limit = width - left - (105 if portrait else 64)
    for size in range(62 if portrait else 72, 29, -4):
        font = ImageFont.truetype(str(font_path), size)
        lines = _wrap(title, font, limit)
        if len(lines) <= (3 if portrait else 2):
            break
    else:
        raise ValueError("サムネイルの見出しが入りません。もう少し短くしてください。")
    line_height = round(size * 1.25)
    stroke = 2
    line_y = top + 22
    shaded_height = min(height, line_y + line_height * len(lines) + 90)
    overlay = Image.new("RGBA", image.size)
    draw = ImageDraw.Draw(overlay)
    fade_at = line_y + line_height * len(lines)
    for y in range(shaded_height):
        strength = 205 if y <= fade_at else round(205 * (shaded_height - y) / (shaded_height - fade_at))
        draw.line((0, y, width, y), fill=(15, 33, 46, strength))
    overlay = Image.alpha_composite(image.convert("RGBA"), overlay)
    draw = ImageDraw.Draw(overlay)
    draw.rounded_rectangle((left, top, left + 56, top + 5), radius=2, fill="#ed9c54")
    for index, line in enumerate(lines):
        draw.text((left, line_y + line_height * index), line, font=font, fill="#fff6e4",
                  stroke_width=stroke, stroke_fill="#132c3c", anchor="lt")
    return overlay.convert("RGB")


def _candidate(time, frame, title, language):
    width, height = (720, 1280) if frame.height > frame.width else (1280, 720)
    image = ImageOps.fit(frame, (width, height), Image.Resampling.LANCZOS)
    if title:
        image = _headline(image, title, language)
    output = io.BytesIO()
    image.save(output, "JPEG", quality=92, optimize=True)
    data = output.getvalue()
    return ({"id": hashlib.sha256(data).hexdigest()[:32], "time": round(time, 3), "width": width, "height": height,
             "layout": "headline" if title else "frame"}, data)


class PublicationThumbnails:
    def __init__(self, ledger):
        self.ledger = ledger
        self.generation = threading.Lock()
        self.wake = threading.Event()
        with ledger.db() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS thumbnail_designs (
                case_id TEXT, run_id TEXT, lang TEXT, note TEXT, signature TEXT, status TEXT, error TEXT,
                PRIMARY KEY(case_id,run_id,lang))""")
            db.execute("""UPDATE thumbnail_designs SET status='failed',error='制作室の再起動で生成が中断しました。再生成できます。'
                          WHERE status='running'""")

    def _listing(self, case, run, language, state, duration):
        base = f"/api/cases/{case}/runs/{run}/{language}/youtube/thumbnail-candidates"
        result = {"candidates": [dict(item, url=f"{base}/{item['id']}.jpg") for item in state["candidates"]],
                  "selectedId": state["selectedId"], "duration": duration}
        with self.ledger.db() as db:
            job = db.execute("SELECT status,error FROM thumbnail_designs WHERE case_id=? AND run_id=? AND lang=?",
                             (case, run, language)).fetchone()
        result["design"] = dict(job) if job else {"status": "idle", "error": None}
        return result

    def _retain(self, db, folder, case, language, created):
        state = _state(self.ledger, folder)
        items = {item["id"]: item for item, _ in created}
        for item in state["candidates"]:
            items.setdefault(item["id"], item)
        selected = state["selectedId"]
        state["candidates"] = [item for item in items.values() if item["id"] != selected][:LIMIT - bool(selected)]
        if selected:
            state["candidates"].insert(0, items[selected])
        _save(self.ledger, folder, state, created)
        record(db, case, "thumbnail_saved", language)
        return state

    def work_once(self):
        with self.ledger.claim_db() as db:
            if db is None:
                return False
            job = db.execute("SELECT * FROM thumbnail_designs WHERE status='queued' ORDER BY rowid LIMIT 1").fetchone()
            if not job:
                return False
            key = (job["case_id"], job["run_id"], job["lang"])
            db.execute("UPDATE thumbnail_designs SET status='running' WHERE case_id=? AND run_id=? AND lang=?", key)
        try:
            movie = _source(self.ledger, *key)
            signature = tuple(json.loads(job["signature"]))
            if _signature(movie) != signature:
                raise ValueError("元の映像が更新されました。対象版を開き直してください。")
            data, (width, height) = design(self.ledger, *key, movie, _duration(movie, signature), job["note"], _frame)
            item = {"id": hashlib.sha256(data).hexdigest()[:32], "width": width, "height": height, "layout": "design"}
            with self.ledger.library_file_lock, self.ledger.db() as db:
                db.execute("BEGIN IMMEDIATE")
                require_active(db, key[0])
                if _signature(_source(self.ledger, *key)) != signature:
                    raise ValueError("元の映像が更新されました。対象版を開き直してください。")
                self._retain(db, movie.parent / FOLDER, key[0], key[2], [(item, data)])
                db.execute("UPDATE thumbnail_designs SET status='ready' WHERE case_id=? AND run_id=? AND lang=?", key)
        except Exception as exc:
            # A failed author session must leave the worker available for the next edition.
            logging.getLogger(__name__).exception("Thumbnail generation failed for %s/%s/%s", *key)
            message = str(exc)[:450] if isinstance(exc, (ValueError, RuntimeError)) else "生成に失敗しました。完成映像と制作環境を確認してください。"
            with self.ledger.db() as db:
                db.execute("UPDATE thumbnail_designs SET status='failed',error=? WHERE case_id=? AND run_id=? AND lang=?",
                           (message, *key))
        return True

    def run_worker(self):
        while True:
            if not self.work_once():
                self.wake.wait(3)
                self.wake.clear()

    def list(self, case, run, language):
        movie = _source(self.ledger, case, run, language)
        duration = _duration(movie, _signature(movie))
        with self.ledger.library_file_lock:
            return self._listing(case, run, language, _state(self.ledger, movie.parent / FOLDER), duration)

    def image(self, case, run, language, candidate_id):
        return candidate_path(self.ledger, case, run, language, candidate_id)

    def change(self, case, run, language, command):
        action = command.get("action")
        if action not in ("generate", "capture", "select", "design"):
            raise ValueError("サムネイル候補の操作を確認してください。")
        with self.ledger.db() as db:
            require_active(db, case)
        movie = _source(self.ledger, case, run, language)
        signature = _signature(movie)
        duration = _duration(movie, signature)
        folder = movie.parent / FOLDER
        if action == "design":
            note = command.get("note", "")
            if not isinstance(note, str) or len(note) > 500:
                raise ValueError("生成への要望は500文字以内で入力してください。")
            with self.ledger.db() as db:
                db.execute("BEGIN IMMEDIATE")
                require_active(db, case)
                if not db.execute("SELECT 1 FROM runs WHERE case_id=? AND id=?", (case, run)).fetchone():
                    raise KeyError(run)
                db.execute("""INSERT INTO thumbnail_designs VALUES (?,?,?,?,?,'queued',NULL)
                              ON CONFLICT(case_id,run_id,lang) DO UPDATE SET note=excluded.note,
                              signature=excluded.signature,status='queued',error=NULL WHERE status IN ('ready','failed')""",
                           (case, run, language, note.strip(), json.dumps(signature)))
            self.wake.set()
            return self.list(case, run, language)
        if action == "select":
            with self.ledger.library_file_lock, self.ledger.db() as db:
                require_active(db, case)
                state = _state(self.ledger, folder)
                chosen = command.get("candidateId")
                if not any(item["id"] == chosen for item in state["candidates"]):
                    raise ValueError("保存済みのサムネイル候補を選んでください。")
                if state["selectedId"] != chosen:
                    state["selectedId"] = chosen
                    _save(self.ledger, folder, state)
                    record(db, case, "thumbnail_selected", language)
            return self._listing(case, run, language, state, duration)

        title = command.get("title", "")
        if not isinstance(title, str) or len(title) > 100:
            raise ValueError("見出しは100文字以内で入力してください。")
        title = " ".join(title.split())
        if action == "capture":
            time = command.get("time")
            if type(time) not in (int, float) or not 0 <= time <= duration + .001 or not math.isfinite(time):
                raise ValueError("映像の再生範囲内で時刻を選んでください。")
            times = [min(time, max(0, duration - .08))]
        else:
            times = [duration * factor for factor in AUTO_TIMES]
        if not self.generation.acquire(blocking=False):
            raise ValueError("サムネイル候補を作成中です。完了してから操作してください。")
        try:
            frames = [(time, frame) for time in times if (frame := _frame(movie, time)) is not None]
            if not frames:
                raise ValueError("選んだ時刻の画面を取得できません。別の時刻を選んでください。")
            created = [_candidate(time, frame, title, language) for time, frame in _distinct(frames)]
            with self.ledger.library_file_lock, self.ledger.db() as db:
                require_active(db, case)
                if _signature(_source(self.ledger, case, run, language)) != signature:
                    raise ValueError("映像が更新されました。試写を開き直してください。")
                state = self._retain(db, folder, case, language, created)
            return self._listing(case, run, language, state, duration)
        finally:
            self.generation.release()
