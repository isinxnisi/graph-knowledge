"""Durable YouTube publication, separate from film generation and site placement."""
import base64
from datetime import datetime, timezone
import hashlib
import json
import logging
import re
import sqlite3
import subprocess
import threading
import time
import uuid

from author_files import plain_path, read_text
from case_activity import record
from case_library import require_active
from publication_description import clean_description_links, reference_links, theme_link
from publication_thumbnails import candidate_path
from youtube_account import ChannelAccounts, WindowsSecrets, language
from youtube_wire import MANAGE, PRIVACY, RemoteError, YouTubeAPI, remote_schedule, schedule_time

DAY = 86400
CHUNK = 4 * 1024 * 1024
STORED_LIMIT = 28 * DAY
EDUCATION_CATEGORY = "27"
MANAGED_ACTIONS = ("privacy", "captions", "description", "schedule")
LEGACY_SCHEDULE_ERROR = "YouTubeへの公開予約を確認できません。最新の予定を読み直してください。"
SCHEDULE_UNCONFIRMED = "YouTubeで指定日時の予約を確認できませんでした。現在の公開状態と日時を確認してください。"
SCHEDULE_CHECK_INTERVAL = 5
SCHEDULE_CHECK_TIMEOUT = 60
SCHEMA = """
CREATE TABLE IF NOT EXISTS youtube_drafts(
 case_id TEXT, run_id TEXT, lang TEXT, metadata TEXT NOT NULL, PRIMARY KEY(case_id,run_id,lang));
CREATE TABLE IF NOT EXISTS youtube_jobs(
 id TEXT PRIMARY KEY, case_id TEXT NOT NULL, run_id TEXT NOT NULL, lang TEXT NOT NULL,
 channel_id TEXT NOT NULL, source TEXT NOT NULL, variant TEXT NOT NULL DEFAULT 'original',
 file_sha TEXT, size INTEGER, mtime INTEGER,
 metadata TEXT NOT NULL, status TEXT NOT NULL, video_id TEXT UNIQUE, privacy TEXT, embeddable INTEGER,
 session BLOB, offset INTEGER NOT NULL DEFAULT 0, final_attempt INTEGER NOT NULL DEFAULT 0,
 checked_at REAL, updated REAL NOT NULL, due REAL, lease TEXT, lease_until REAL DEFAULT 0,
 action_kind TEXT, action_data BLOB, captions TEXT, thumbnail TEXT, error TEXT, failures INTEGER NOT NULL DEFAULT 0,
 request_key TEXT NOT NULL UNIQUE);
CREATE INDEX IF NOT EXISTS youtube_jobs_due ON youtube_jobs(due);
CREATE INDEX IF NOT EXISTS youtube_jobs_case ON youtube_jobs(case_id,lang);
"""


def iso(stamp):
    return datetime.fromtimestamp(stamp, timezone.utc).isoformat() if stamp else None


def public_job(row, details=True):
    fresh = bool(row["checked_at"] and row["checked_at"] >= time.time() - DAY)
    view = dict(id=row["id"], caseId=row["case_id"], runId=row["run_id"], lang=row["lang"], source=row["source"],
                status=row["status"], mediaVariant=row["variant"], channelId=row["channel_id"], videoId=row["video_id"], privacy=row["privacy"],
                embeddable=bool(row["embeddable"]) if row["embeddable"] is not None else None,
                canEmbed=bool(fresh and row["status"] == "ready" and row["embeddable"] and row["privacy"] in ("public","unlisted")),
                checkedAt=iso(row["checked_at"]), updated=iso(row["updated"]), action=row["action_kind"], error=row["error"])
    view["canCancel"] = not row["video_id"] and not row["final_attempt"] and row["status"] in ("queued","uploading","attention")
    if details:
        view.update(metadata=json.loads(row["metadata"]), receivedBytes=row["offset"], size=row["size"],
                    captions=row["captions"], thumbnail=row["thumbnail"])
    return view


def tag_length(tags):
    return len(",".join(('"' + tag + '"' if ' ' in tag else tag) for tag in tags))


def suggested_tags(title, theme_title=None, prepared=()):
    tags = ["Plunode"]
    candidates = [*(prepared if isinstance(prepared, list) else []), theme_title, title]
    for candidate in candidates:
        if not isinstance(candidate, str):
            continue
        tag = " ".join(re.sub(r"[,<>]", " ", candidate).split())
        if tag and tag.casefold() not in {item.casefold() for item in tags} and tag_length([*tags, tag]) <= 500:
            tags.append(tag)
    return tags


def metadata_defaults(values, tags=None):
    result = dict(values)
    if "tags" not in result:
        result["tags"] = tags if tags is not None else suggested_tags(result.get("title"))
    if result.get("categoryId") in (None, ""):
        result["categoryId"] = EDUCATION_CATEGORY
    if result.get("madeForKids") is None:
        result["madeForKids"] = False
    return result


def checked_description(value):
    if not isinstance(value, str) or len(value.encode()) > 5000 or any(c in value for c in "<>"):
        raise ValueError("概要欄はUTF-8で5,000バイト以内、山括弧なしで入力してください。")
    return value


def remote_description(resource):
    value = resource["snippet"].get("description", "")
    if not isinstance(value, str):
        raise ValueError("YouTubeの概要欄を確認できません。")
    return value


def description_version(value):
    return hashlib.sha256(value.encode()).hexdigest()


def metadata(raw, lang):
    if not isinstance(raw, dict):
        raise ValueError("投稿情報を入力してください。")
    raw = metadata_defaults(raw)
    title, description, tags = raw.get("title"), raw.get("description"), raw["tags"]
    if not isinstance(title, str) or not title.strip() or len(title) > 100 or any(c in title for c in "<>"):
        raise ValueError("タイトルは1〜100文字、山括弧なしで入力してください。")
    checked_description(description)
    if (not isinstance(tags, list) or any(not isinstance(t,str) or not t.strip() for t in tags)
            or tag_length(tags) > 500):
        raise ValueError("タグは区切りと空白を含む語の引用符を合わせて500文字以内にしてください。")
    if raw.get("privacy") not in PRIVACY or not re.fullmatch(r"[1-9][0-9]{0,2}", str(raw.get("categoryId", ""))):
        raise ValueError("公開範囲とYouTubeカテゴリ番号を確認してください。")
    if raw.get("audioLanguage", lang) != lang or raw.get("defaultLanguage",lang) not in ("ja","en"):
        raise ValueError("映像の言語と投稿情報の言語を確認してください。")
    values = dict(title=title, description=description, tags=tags, categoryId=str(raw["categoryId"]),
                  defaultLanguage=raw.get("defaultLanguage", lang), audioLanguage=lang, privacy=raw["privacy"])
    for key in ("madeForKids","containsSyntheticMedia","paidPromotion","embeddable","notifySubscribers"):
        if type(raw.get(key)) is not bool:
            raise ValueError("視聴者・内容の申告・埋め込み・通知の設定を確認してください。")
        values[key] = raw[key]
    return values


def media_signature(path):
    digest = hashlib.sha256()
    before = path.stat()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    after = path.stat()
    if not after.st_size or (after.st_size, after.st_mtime_ns) != (before.st_size, before.st_mtime_ns):
        raise ValueError("動画ファイルの保存が完了してから投稿してください。")
    return digest.hexdigest(), after.st_size, after.st_mtime_ns


def video_id(value):
    if not isinstance(value, str) or not re.fullmatch("[A-Za-z0-9_-]{11}", value):
        raise ValueError("YouTubeの11文字の動画IDを指定してください。")
    return value


def check_video(resource, expected_id, channel, lang, *, confirm_language=True):
    if not resource or resource.get("id") != expected_id:
        raise ValueError("接続したチャンネルからこの動画を確認できません。動画IDとチャンネルを確認してください。")
    snippet = resource.get("snippet", {})
    if snippet.get("channelId") != channel:
        raise ValueError("動画のチャンネルが指定の投稿先と一致しません。")
    # The language of the title/description can differ from the soundtrack.
    audio_lang = snippet.get("defaultAudioLanguage")
    if (audio_lang and audio_lang.split("-")[0] != lang) or (not audio_lang and not confirm_language):
        raise ValueError("YouTubeの動画言語が不一致または未登録です。対象言語の実映像を確認してください。")


def remote_state(resource):
    status = resource.get("status", {})
    processing = resource.get("processingDetails", {}).get("processingStatus")
    uploaded = status.get("uploadStatus")
    if uploaded == "deleted":
        return dict(status="missing", privacy=None, embeddable=None, checked_at=time.time(), error="YouTubeで削除済みです。")
    if uploaded in ("failed", "rejected") or processing in ("failed","terminated"):
        state = "rejected"
    elif uploaded == "processed" or processing == "succeeded":
        state = "ready"
    else:
        state = "processing"
    age = resource.get("contentDetails", {}).get("contentRating", {}).get("ytRating")
    return dict(status=state, privacy=status.get("privacyStatus") if status.get("privacyStatus") in PRIVACY else None,
                embeddable=bool(status.get("embeddable") and age != "ytAgeRestricted"), checked_at=time.time(),
                error="YouTubeで動画の処理または公開が拒否されました。YouTube Studioで詳細を確認してください。" if state == "rejected" else None)


def placement_observation(resource, item, now):
    try:
        check_video(resource, item["videoId"], item["channelId"], item["lang"])
        facts = remote_state(resource)
    except ValueError:
        return None
    snippet = resource["snippet"]
    declared = snippet.get("defaultAudioLanguage") or snippet.get("defaultLanguage")
    if declared and declared.split("-")[0] != item["lang"]:
        return None
    playable = facts["status"] == "ready" and facts["embeddable"]
    private = bool(playable and facts["privacy"] == "private")
    try:
        publish_at = remote_schedule(resource) if private else None
    except ValueError:
        return None
    return dict(status=facts["status"], privacy=facts["privacy"], embeddable=facts["embeddable"],
                checkedAt=iso(facts["checked_at"]), title=snippet.get("title") or item["title"],
                canEmbed=bool(playable and facts["privacy"] in ("public", "unlisted")),
                privatePlacement=private,
                publishAt=publish_at if publish_at and datetime.fromisoformat(publish_at) > now else None)


class YouTubePublication(ChannelAccounts):
    def __init__(self, ledger, origin, *, api=None, vault=None):
        super().__init__(ledger, origin, api or YouTubeAPI(), vault or WindowsSecrets())
        self.wake = threading.Event()
        self._verified_files = {}
        with self.ledger.db() as db:
            db.executescript(SCHEMA)
            if "variant" not in {r["name"] for r in db.execute("PRAGMA table_info(youtube_jobs)")}:
                db.execute("ALTER TABLE youtube_jobs ADD COLUMN variant TEXT NOT NULL DEFAULT 'original'")

    def case(self, case_id):
        with self.ledger.db() as db:
            return {"items": [public_job(r) for r in db.execute(
                "SELECT * FROM youtube_jobs WHERE case_id=? ORDER BY updated DESC,rowid DESC", (case_id,))]}

    def summary(self, *, active_only=False):
        with self.ledger.db() as db:
            rows = db.execute("""SELECT j.*,
                CASE WHEN ? AND j.error=? THEN json_extract(j.action_data,'$.publishAt') END AS schedule_check_at,
                coalesce(nullif(trim(json_extract(j.metadata,'$.title')),''),
                         nullif(trim(json_extract(r.plan,'$.titles.'||j.lang)),''),c.title) AS work_title,
                json_extract(c.snapshot,'$.themeId') AS theme_id,
                json_extract(c.snapshot,'$.title') AS theme_title,
                json_extract(c.snapshot,'$.shortSource') IS NOT NULL AS is_short,
                json_extract(c.snapshot,'$.shortSource.caseId') AS short_case,
                json_extract(c.snapshot,'$.shortSource.runId') AS short_run,
                json_extract(r.plan,'$.japaneseMasterRunId') AS japanese_master_run,
                (SELECT count(*) FROM runs older WHERE older.case_id=j.case_id AND
                    (older.created<r.created OR (older.created=r.created AND older.rowid<=r.rowid))) AS attempt
                FROM youtube_jobs j LEFT JOIN cases c ON c.id=j.case_id
                LEFT JOIN runs r ON r.id=j.run_id AND r.case_id=j.case_id
                WHERE NOT ? OR (c.id IS NOT NULL AND c.trashed_at IS NULL)
                ORDER BY j.updated DESC,j.rowid DESC""",(active_only,SCHEDULE_UNCONFIRMED,active_only)).fetchall()
        items = []
        for row in rows:
            item = public_job(row, False)
            case, run, lang = row["case_id"], row["run_id"], row["lang"]
            local_edition = self.ledger.folder / "cases" / case / run / lang / "video.mp4"
            item.update(title=row["work_title"], themeId=row["theme_id"], themeTitle=row["theme_title"],
                        format="short" if row["is_short"] else "landscape", attempt=row["attempt"] or None,
                        thumbnail=f"/api/cases/{case}/runs/{run}/{lang}/thumbnail"
                        if row["video_id"] and row["attempt"] and local_edition.is_file() else None)
            if active_only and row["short_case"]:
                item.update(shortCaseId=row["short_case"], shortRunId=row["short_run"])
            if active_only and row["japanese_master_run"]:
                item["japaneseMasterRunId"] = row["japanese_master_run"]
            if row["schedule_check_at"]:
                item["scheduleCheckAt"] = row["schedule_check_at"]
            items.append(item)
        return {"items": items}

    def placement_observations(self, items):
        groups = {}
        for item in items:
            if item["videoId"] and item["status"] in ("ready", "processing"):
                groups.setdefault((item["lang"], item["channelId"]), {})[item["videoId"]] = item
        observations = {}
        issues = {}
        for (lang, channel), by_id in groups.items():
            try:
                token = self.credential(lang, channel, cached=True)
                ids = list(by_id)
                for offset in range(0, len(ids), 50):
                    batch = ids[offset:offset + 50]
                    resources = self.api.placement_videos(token, batch)
                    if not isinstance(resources, list) or any(not isinstance(resource, dict) or
                            not isinstance(resource.get("id"), str) for resource in resources):
                        raise ValueError("YouTubeの掲載候補を読み取れませんでした。")
                    by_video = {resource["id"]: resource for resource in resources}
                    now = datetime.now(timezone.utc)
                    for video in batch:
                        resource = by_video.get(video)
                        observations[lang, video] = placement_observation(resource, by_id[video], now) if resource else None
            except RemoteError as exc:
                if exc.status == 401 or exc.reason == "invalid_grant":
                    issues[lang] = "reconnect"
                else:
                    issues.setdefault(lang, "lookup")
            except (ValueError, OSError):
                issues.setdefault(lang, "lookup")
        return observations, issues

    def placement_candidates(self):
        items = self.summary()["items"]
        observations, issues = self.placement_observations(items)
        for item in items:
            key = (item["lang"], item["videoId"])
            item.update(privatePlacement=False, publishAt=None)
            if key in observations:
                item.update(observations[key] or {"canEmbed": False})
        return {"items": items, "scheduleCheckFailed": bool(issues), "checkIssues": issues}

    def check_placement_videos(self, slots):
        if not isinstance(slots, list) or len(slots) > 48:
            raise ValueError("掲載に使う動画枠を確認してください。")
        ids = set()
        for slot in slots:
            if not isinstance(slot, dict) or slot.get("kind") != "video":
                continue
            editions = slot.get("editions")
            if not isinstance(editions, dict):
                raise ValueError("掲載に使う動画の言語版を確認してください。")
            for lang in ("ja", "en"):
                if lang in editions:
                    entry = editions[lang]
                    ids.add((lang, video_id(entry.get("videoId") if isinstance(entry, dict) else None)))
        items = [item for item in self.summary()["items"] if (item["lang"], item["videoId"]) in ids]
        observations, _ = self.placement_observations(items)
        return [{"lang": lang, "videoId": ident, "publishAt": item["publishAt"]}
                for (lang, ident), item in observations.items() if item and item["privatePlacement"]]

    def _medium(self, case_id, run, lang, name):
        path = self.ledger.media(case_id, run, language(lang), name)
        return plain_path(self.ledger.folder, path)

    @staticmethod
    def _edition(db, case_id, run, lang):
        require_active(db, case_id)
        row = db.execute("""SELECT c.title,c.snapshot,r.plan,r.editions FROM cases c JOIN runs r ON r.case_id=c.id
                         WHERE c.id=? AND r.id=?""", (case_id,run)).fetchone()
        if not row or language(lang) not in json.loads(row["editions"]):
            raise ValueError("案件の完成した言語版を選んでください。")
        return row

    def draft(self, case_id, run, lang):
        with self.ledger.db() as db:
            row = self._edition(db,case_id,run,lang)
            snap = json.loads(row["snapshot"])
            theme_title = snap.get("title") if lang == "ja" else None
            plan = json.loads(row["plan"] or "{}")
            edition = json.loads(row["editions"])[lang]
            title = plan.get("titles", {}).get(lang) or row["title"]
            tags = suggested_tags(title, theme_title, edition.get("youtubeTags"))
            saved = db.execute("SELECT metadata FROM youtube_drafts WHERE case_id=? AND run_id=? AND lang=?",
                               (case_id,run,lang)).fetchone()
            if saved:
                return dict(metadata_defaults(json.loads(saved["metadata"]), tags), suggestedTags=tags)
            privacy = db.execute("SELECT privacy FROM youtube_settings").fetchone()[0]
        canonical = theme_link(snap, lang)
        description = [title, canonical]
        sources = reference_links(plan.get("sources"), canonical)
        if sources:
            description.append(("参考資料" if lang == "ja" else "References") + "\n" + "\n\n".join(sources))
        credits = edition.get("voiceCredit") or edition.get("voice")
        if not credits:
            folder = self.ledger.folder / "cases" / case_id / run / lang
            try:
                media_info = json.loads(read_text(self.ledger.folder,folder / "media.json",2_000_000))
                if isinstance(media_info,dict):
                    credits = media_info.get("voice")
            except (OSError,ValueError):
                pass
        if isinstance(credits, str) and credits.strip():
            description.append(("音声　" if lang == "ja" else "Voice: ") + credits)
        return metadata_defaults(dict(title=title, description="\n\n".join(description),
                                      defaultLanguage=lang, audioLanguage=lang, privacy=privacy,
                                      containsSyntheticMedia=False, paidPromotion=False, embeddable=True,
                                      notifySubscribers=False, suggestedTags=tags), tags)

    def clean_draft_links(self, case_id, run, lang, data):
        description = data.get("description")
        if not isinstance(description, str) or len(description.encode()) > 128 * 1024:
            raise ValueError("概要欄の内容を確認してください。")
        with self.ledger.db() as db:
            row = self._edition(db, case_id, run, lang)
            canonical = theme_link(json.loads(row["snapshot"]), lang)
        return {"description": clean_description_links(description, canonical)}

    def save_draft(self, case_id, run, lang, data):
        value = data.get("metadata", data)
        if not isinstance(value, dict) or len(json.dumps(value).encode()) > 128 * 1024:
            raise ValueError("下書きの内容を確認してください。")
        with self.ledger.db() as db:
            db.execute("BEGIN IMMEDIATE")
            row = self._edition(db,case_id,run,lang)
            theme_title = json.loads(row["snapshot"]).get("title") if lang == "ja" else None
            edition = json.loads(row["editions"])[lang]
            value = metadata_defaults(value, suggested_tags(value.get("title"), theme_title, edition.get("youtubeTags")))
            value.pop("suggestedTags", None)
            saved = db.execute("""INSERT INTO youtube_drafts VALUES(?,?,?,?)
                ON CONFLICT(case_id,run_id,lang) DO UPDATE SET metadata=excluded.metadata
                WHERE youtube_drafts.metadata<>excluded.metadata""", (case_id,run,lang,json.dumps(value, sort_keys=True)))
            if saved.rowcount:
                record(db, case_id, "youtube_draft", lang)
        return value

    @staticmethod
    def _target(db, lang, channel):
        row = db.execute("SELECT * FROM youtube_accounts WHERE lang=? AND channel_id=?", (lang,channel)).fetchone()
        if not row:
            raise ValueError("接続した言語別チャンネルを確認して投稿先を選んでください。")
        return row

    def submit(self, case_id, run, lang, data):
        raw = data.get("metadata")
        if isinstance(raw, dict) and "tags" not in raw:
            raw = metadata_defaults(raw, self.draft(case_id, run, lang)["suggestedTags"])
        values = metadata(raw, lang)
        channel = data.get("channelId")
        variant = data.get("mediaVariant", "original")
        if variant not in ("original","captioned"):
            raise ValueError("投稿用に試写した映像を選択してください。")
        movie = self._medium(case_id,run,lang,"captioned.mp4" if variant == "captioned" else "video.mp4")
        # Studio generations before publication support stored scene timings only.
        # Phone verification depends on the actual file duration, including its closing frame.
        with self.ledger.db() as db:
            known_basic = self._target(db,lang,channel)["intermediate"] == 0
        duration = None
        if known_basic:
            try:
                result = subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",str(movie)],
                                        capture_output=True,check=True,timeout=20,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
                duration = float(result.stdout)
            except (OSError,ValueError,subprocess.SubprocessError):
                raise ValueError("投稿する動画の長さを確認できませんでした。MP4とffprobeを確認してください。") from None
        sha, size, mtime = media_signature(movie)
        if size > 256 * 1024**3:
            raise ValueError("YouTubeの動画サイズ上限を超えています。")
        key = "upload:" + str(channel) + ":" + sha
        if data.get("repost") is True:
            nonce = data.get("requestId")
            if not isinstance(nonce,str) or not re.fullmatch("[A-Za-z0-9_-]{16,80}", nonce):
                raise ValueError("再投稿を確認してからやり直してください。")
            key += ":" + nonce
        with self.ledger.db() as db:
            db.execute("BEGIN IMMEDIATE")
            self._edition(db,case_id,run,lang)
            channel_info = self._target(db,lang,channel)
            if channel_info["intermediate"] == 0 and (duration is None or duration > 900):
                raise ValueError("15分を超える動画にはYouTubeチャンネルの中級者向け機能が必要です。")
            existing = db.execute("SELECT * FROM youtube_jobs WHERE request_key=?", (key,)).fetchone()
            if not existing and not data.get("repost"):
                existing = db.execute("""SELECT * FROM youtube_jobs WHERE source='existing' AND case_id=? AND
                                      run_id=? AND lang=? AND channel_id=? AND variant=? AND status<>'missing' LIMIT 1""",
                                      (case_id,run,lang,channel,variant)).fetchone()
            if existing:
                return public_job(existing)
            job = uuid.uuid4().hex
            now = time.time()
            db.execute("""INSERT INTO youtube_jobs(id,case_id,run_id,lang,channel_id,source,variant,file_sha,size,mtime,metadata,
                       status,updated,due,request_key) VALUES(?,?,?,?,?,'upload',?,?,?,?,?,'queued',?,?,?)""",
                       (job,case_id,run,lang,channel,variant,sha,size,mtime,json.dumps(values),now,now,key))
            record(db, case_id, "youtube_queued", lang, at=now)
            result = public_job(db.execute("SELECT * FROM youtube_jobs WHERE id=?", (job,)).fetchone())
        self.wake.set()
        return result

    def register(self, case_id, run, lang, data):
        ident, channel = video_id(data.get("videoId")), data.get("channelId")
        access = self.credential(language(lang),channel)
        resource = self.api.video(access,ident)
        check_video(resource,ident,channel,lang,confirm_language=data.get("confirmLanguage") is True)
        facts = remote_state(resource)
        with self.ledger.db() as db:
            db.execute("BEGIN IMMEDIATE")
            self._edition(db,case_id,run,lang)
            self._target(db,lang,channel)
            row = db.execute("SELECT * FROM youtube_jobs WHERE video_id=?", (ident,)).fetchone()
            if row:
                if (row["case_id"],row["run_id"],row["lang"],row["channel_id"]) == (case_id,run,lang,channel):
                    return public_job(row)
                raise ValueError("この動画IDは別の制作版に登録されています。")
            if db.execute("""SELECT 1 FROM youtube_jobs WHERE case_id=? AND run_id=? AND lang=? AND channel_id=?
                          AND status='uncertain'""", (case_id,run,lang,channel)).fetchone():
                raise ValueError("この版に送信結果不明の投稿があります。その投稿の「動画IDを照合」で登録してください。")
            job = uuid.uuid4().hex
            now = time.time()
            db.execute("""INSERT INTO youtube_jobs(id,case_id,run_id,lang,channel_id,source,metadata,status,video_id,
                       privacy,embeddable,checked_at,updated,due,error,request_key) VALUES(?,?,?,?,?,'existing','{}',?,?,?,?,?,?,?,?,?)""",
                       (job,case_id,run,lang,channel,facts["status"],ident,facts["privacy"],facts["embeddable"],now,now,
                        now + (30 if facts["status"] == "processing" else DAY),facts["error"],"existing:"+ident))
            record(db, case_id, "youtube_linked", lang, at=now)
            return public_job(db.execute("SELECT * FROM youtube_jobs WHERE id=?", (job,)).fetchone())

    def current_description(self, job_id):
        with self.ledger.db() as db:
            row = db.execute("SELECT * FROM youtube_jobs WHERE id=?", (job_id,)).fetchone()
            if not row:
                raise KeyError(job_id)
            require_active(db, row["case_id"])
            if not row["video_id"]:
                raise ValueError("動画IDが確認できる投稿を選んでください。")
        token = self.credential(row["lang"], row["channel_id"])
        resource = self.api.video(token, row["video_id"])
        check_video(resource, row["video_id"], row["channel_id"], row["lang"])
        description = remote_description(resource)
        return {"description": description, "version": description_version(description),
                "videoId": row["video_id"], "title": resource["snippet"].get("title")}

    def action(self, job_id, action, data):
        now = time.time()
        with self.ledger.db() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT * FROM youtube_jobs WHERE id=?", (job_id,)).fetchone()
            if not row:
                raise KeyError(job_id)
            require_active(db, row["case_id"], allow_trashed=action == "sync")
            if row["lease_until"] > now:
                raise ValueError("現在の送信または照合の完了後に操作してください。")
            if action == "cancel":
                if not public_job(row)["canCancel"]:
                    raise ValueError("最終送信の可能性があるため、先にYouTubeで動画を照合してください。")
                db.execute("""UPDATE youtube_jobs SET status='failed',session=NULL,offset=0,due=NULL,action_kind=NULL,
                           action_data=NULL,updated=?,error='運営者が送信を中断しました。再試行できます。' WHERE id=?""", (now,job_id))
                record(db, row["case_id"], "youtube_cancelled", row["lang"], at=now)
                return public_job(db.execute("SELECT * FROM youtube_jobs WHERE id=?", (job_id,)).fetchone())
            account = self._target(db,row["lang"],row["channel_id"])
            payload = {}
            if action == "retry":
                if row["action_kind"]:
                    db.execute("UPDATE youtube_jobs SET due=?,failures=0,error=NULL WHERE id=?", (now,job_id))
                elif row["status"] in ("uncertain","missing","rejected"):
                    raise ValueError("YouTube Studioで対象の動画を確認し、動画IDの照合または状態の再取得を選んでください。")
                else:
                    state = "processing" if row["video_id"] else ("uploading" if row["session"] else "queued")
                    db.execute("UPDATE youtube_jobs SET status=?,due=?,error=NULL,failures=0 WHERE id=?", (state,now,job_id))
                record(db, row["case_id"], "youtube_retried", row["lang"], at=now)
            elif action in ("sync", "thumbnail", "reconcile", *MANAGED_ACTIONS):
                if row["action_kind"]:
                    raise ValueError("前の操作の処理または再試行が完了してから選んでください。")
                if action == "reconcile":
                    if row["status"] != "uncertain" or row["video_id"]:
                        raise ValueError("送信結果が不明な動画を選んでください。")
                    payload = {"videoId": video_id(data.get("videoId")), "confirmLanguage": data.get("confirmLanguage") is True}
                elif not row["video_id"]:
                    raise ValueError("アップロード結果が確定してから操作してください。")
                if action in MANAGED_ACTIONS and MANAGE not in account["scopes"].split():
                    raise ValueError("Googleで対象チャンネルを管理権限付きで再接続してください。")
                if action == "privacy":
                    if data.get("privacy") not in PRIVACY:
                        raise ValueError("公開範囲を選んでください。")
                    payload["privacy"] = data["privacy"]
                if action == "schedule":
                    if (data.get("lang"), data.get("channelId"), data.get("videoId")) != (
                            row["lang"], row["channel_id"], row["video_id"]):
                        raise ValueError("公開予約を更新する動画とチャンネルを確認してください。")
                    if "expectedPublishAt" not in data:
                        raise ValueError("現在の公開予定を読み直してください。")
                    expected = data["expectedPublishAt"]
                    payload = {"publishAt": schedule_time(data.get("publishAt"), future=True),
                               "expectedPublishAt": schedule_time(expected) if expected is not None else None}
                if action == "description":
                    if data.get("videoId") != row["video_id"]:
                        raise ValueError("概要欄を更新する動画を確認してください。")
                    version = data.get("expectedVersion")
                    if not isinstance(version, str) or not re.fullmatch(r"[0-9a-f]{64}", version):
                        raise ValueError("現在のYouTube概要欄を取得してから更新してください。")
                    payload = {"description": checked_description(data.get("description")), "expectedVersion": version}
                if action in ("captions","thumbnail") and row["status"] != "ready":
                    raise ValueError("YouTube側で映像の処理が完了してから追加できます。")
                if action == "thumbnail":
                    if account["intermediate"] == 0:
                        raise ValueError("カスタムサムネイルは中級者向け機能です。YouTubeで電話認証してください。")
                    if "candidateId" in data:
                        image = candidate_path(self.ledger, row["case_id"], row["run_id"], row["lang"], data["candidateId"])
                        with image.open("rb") as source:
                            mime, raw = checked_thumbnail("image/jpeg", source.read(50_000_001))
                    else:
                        mime, raw = thumbnail_data(data)
                    payload = {"contentType": mime, "imageBase64": base64.b64encode(raw).decode()}
                if action == "captions":
                    path = self._medium(row["case_id"],row["run_id"],row["lang"],"subtitles.srt")
                    if not 0 < path.stat().st_size <= 8_000_000:
                        raise ValueError("この版の字幕ファイルのサイズを確認してください。")
                    payload["sha"] = media_signature(path)[0]
                db.execute("UPDATE youtube_jobs SET action_kind=?,action_data=?,due=?,error=NULL,failures=0 WHERE id=?",
                           (action,json.dumps(payload),now,job_id))
            else:
                raise ValueError("YouTubeの操作を選んでください。")
            result = public_job(db.execute("SELECT * FROM youtube_jobs WHERE id=?", (job_id,)).fetchone())
        self.wake.set()
        return result

    def _update(self, row, *, release=True, activity=None, **fields):
        if release:
            fields.update(lease=None, lease_until=0)
        fields["updated"] = time.time()
        assignments = ",".join(k + "=?" for k in fields)
        with self.ledger.db() as db:
            cursor = db.execute(f"UPDATE youtube_jobs SET {assignments} WHERE id=? AND lease=?",
                                (*fields.values(),row["id"],row["lease"]))
            if not cursor.rowcount:
                raise ValueError("処理の担当が切り替わりました。送信状態を再確認してください。")
            if activity:
                record(db, row["case_id"], activity, row["lang"], at=fields["updated"])

    def _next(self):
        now = time.time()
        with self.ledger.db() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""UPDATE youtube_jobs SET privacy=NULL,embeddable=NULL,checked_at=NULL
                       WHERE checked_at IS NOT NULL AND checked_at<?""", (now - STORED_LIMIT,))
            db.execute("UPDATE youtube_accounts SET title=NULL,handle=NULL WHERE checked<? AND title IS NOT NULL",
                       (now - STORED_LIMIT,))
            row = db.execute("""SELECT j.id FROM youtube_jobs j WHERE j.due<=? AND j.lease_until<=?
                             AND EXISTS(SELECT 1 FROM youtube_accounts a WHERE a.lang=j.lang AND a.channel_id=j.channel_id)
                             ORDER BY j.due,j.rowid LIMIT 1""", (now, now)).fetchone()
            if not row:
                return None
            db.execute("UPDATE youtube_jobs SET lease=?,lease_until=? WHERE id=?", (uuid.uuid4().hex, now + 600,row["id"]))
            return db.execute("SELECT * FROM youtube_jobs WHERE id=?", (row["id"],)).fetchone()

    def work_once(self):
        row = self._next()
        if not row:
            return False
        try:
            token = self.credential(row["lang"],row["channel_id"], manage=row["action_kind"] in MANAGED_ACTIONS,
                                    cached=bool(row["session"] and not row["action_kind"]))
            if row["action_kind"] or row["video_id"]:
                self._lookup(row, token)
            else:
                self._upload(row, token)
        except RemoteError as exc:
            failures = row["failures"] + 1
            reconnect = exc.status == 401 or exc.reason == "invalid_grant"
            if reconnect:
                with self._lock:
                    self._access.pop(row["lang"],None)
            if exc.transient and failures < 7:
                self._update(row,error=str(exc),failures=failures,due=time.time() + min(3600,2**failures * 3))
            else:
                self._problem(row,str(exc), reconnect=reconnect)
        except (ValueError, KeyError, OSError, sqlite3.IntegrityError) as exc:
            self._problem(row,str(exc) if isinstance(exc,ValueError) else "保存データ・投稿先・対象ファイルを確認して再試行してください。")
        return True

    def _problem(self, row, message, *, reconnect=False):
        if row["action_kind"]:
            # Re-open an action with fresh inputs after correcting the operator-visible problem.
            self._update(row,action_kind=None,action_data=None,error=message,due=None)
        elif row["video_id"]:
            self._update(row,error=message,due=time.time()+DAY if row["status"] == "ready" else None)
        elif row["final_attempt"] and not reconnect:
            self._uncertain(row)
        else:
            self._update(row,status="attention" if row["session"] or row["final_attempt"] else "failed",
                         error=message,due=None)

    def _upload(self, row, token):
        name = "captioned.mp4" if row["variant"] == "captioned" else "video.mp4"
        path = self._medium(row["case_id"],row["run_id"],row["lang"],name)
        size = row["size"]
        stat = path.stat()
        identity = (stat.st_dev,stat.st_ino,stat.st_size,stat.st_mtime_ns,stat.st_ctime_ns)
        if self._verified_files.get(row["id"]) != identity:
            digest,current_size,mtime = media_signature(path)
            if digest != row["file_sha"] or current_size != size:
                raise ValueError("試写したMP4が変更されました。この送信を続けられません。新しい完成版を選んでください。")
            self._verified_files[row["id"]] = identity
            if mtime != row["mtime"]:
                self._update(row,release=False,mtime=mtime)
        if not row["session"]:
            url = self.api.initiate(token,json.loads(row["metadata"]),size)
            self._update(row,session=self.vault.seal(url),status="uploading",offset=0,due=time.time(),failures=0,error=None)
            return
        url = self.vault.open(row["session"])
        try:
            offset, result = self.api.transfer(token,url,size)
        except RemoteError as exc:
            if exc.status not in (404,410):
                raise
            if row["final_attempt"]:
                self._uncertain(row)
            else:
                # No final PUT could have left the process. The expired partial session cannot publish a video.
                self._update(row,session=None,offset=0,status="queued",due=time.time(),error=None)
            return
        if result is None:
            with path.open("rb") as stream:
                stream.seek(offset)
                data = stream.read(min(CHUNK,size - offset))
            if not data:
                self._uncertain(row)
                return
            # Commit this flag BEFORE sending the final byte. A lost final answer must never create a second upload.
            if offset + len(data) == size:
                self._update(row,release=False,final_attempt=1)
            offset, result = self.api.transfer(token,url,size,offset=offset,chunk=data)
        if result is None:
            self._update(row,offset=offset, due=time.time(), failures=0, error=None)
            return
        ident = result.get("id")
        if not isinstance(ident,str) or not re.fullmatch("[A-Za-z0-9_-]{11}",ident) or result.get("snippet", {}).get("channelId") != row["channel_id"]:
            self._uncertain(row)
            return
        self._update(row,video_id=video_id(ident),offset=size,session=None,status="processing",due=time.time(),
                     failures=0,error=None,activity="youtube_uploaded")
        self._verified_files.pop(row["id"],None)

    def _uncertain(self, row):
        self._update(row,status="uncertain",due=None,error="最終送信の結果を確認できません。YouTube Studioの投稿済み一覧で映像を確認し、動画IDを照合してください。")

    def _lookup(self, row, token):
        action = row["action_kind"]
        payload = json.loads(row["action_data"] or "{}")
        ident = payload["videoId"] if action == "reconcile" else row["video_id"]
        resource = self.api.video(token,ident)
        if not resource and action != "reconcile":
            self._update(row,status="missing",checked_at=time.time(),due=None,privacy=None,embeddable=None,
                         action_kind=None,action_data=None,error="YouTubeから動画を取得できません。ID・チャンネル・削除の有無を確認してください。")
            return
        check_video(resource,ident,row["channel_id"],row["lang"],
                    confirm_language=action != "reconcile" or payload.get("confirmLanguage") is True)
        facts = remote_state(resource)
        if facts["status"] == "missing":
            self._update(row, **facts, due=None, action_kind=None, action_data=None)
            return
        updates = {}
        activity = "youtube_linked" if action == "reconcile" else None
        if action == "privacy" and resource["status"].get("privacyStatus") != payload["privacy"]:
            self.api.change_privacy(token,resource,payload["privacy"])
            resource = self.api.video(token,ident)
            check_video(resource,ident,row["channel_id"],row["lang"])
            if resource["status"].get("privacyStatus") != payload["privacy"]:
                raise ValueError("YouTubeで公開範囲の変更を確認できません。状態を再取得してください。")
            activity = "youtube_privacy"
        # A video can go public while the reservation is being checked.
        if action == "schedule" and not (payload.get("verifyUntil") and facts["privacy"] == "public"):
            if facts["status"] != "ready" or facts["privacy"] != "private":
                raise ValueError("YouTubeで処理済みの非公開動画を選んでください。")
            current = remote_schedule(resource)
            if current != payload["publishAt"]:
                self._check_schedule_later(row, token, resource, payload, facts, current)
                return
            activity = "youtube_schedule"
        if action == "description":
            if remote_state(resource)["status"] == "rejected":
                raise ValueError("YouTubeで利用できる動画を選んでください。")
            description = payload["description"]
            current = remote_description(resource)
            if current != description:
                if description_version(current) != payload["expectedVersion"]:
                    raise ValueError("YouTube側で概要欄が変更されました。現在の概要欄を読み込んでください。")
                self.api.change_description(token, resource, description)
                resource = self.api.video(token, ident)
                check_video(resource, ident, row["channel_id"], row["lang"])
                if remote_description(resource) != description:
                    raise ValueError("YouTubeで概要欄の更新を確認できません。概要欄を読み込んで確認してください。")
            activity = "youtube_description"
        if action == "captions":
            path = self._medium(row["case_id"],row["run_id"],row["lang"],"subtitles.srt")
            if path.stat().st_size > 8_000_000:
                raise ValueError("選択された字幕ファイルのサイズが変わりました。登録し直してください。")
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() != payload["sha"]:
                raise ValueError("字幕ファイルが更新されました。現在の字幕を確認して登録し直してください。")
            self.api.captions(token,ident,row["lang"],data)
            updates["captions"] = "done"
            activity = "youtube_captions"
        facts = remote_state(resource)
        if action == "thumbnail" and facts["status"] != "rejected":
            with self.ledger.db() as db:
                short = db.execute("SELECT json_extract(snapshot,'$.shortSource') IS NOT NULL FROM cases WHERE id=?",
                                   (row["case_id"],)).fetchone()[0]
            processing = resource.get("processingDetails", {}).get("processingStatus")
            if facts["status"] == "processing" or short and processing != "succeeded":
                failures = row["failures"] + 1
                if failures >= 10:
                    self._update(row, **{**facts, "error": "YouTubeで映像の処理完了を確認してから、サムネイルを送ってください。"},
                                 action_kind=None, action_data=None, failures=0, due=time.time() + 30)
                else:
                    self._update(row, **facts, failures=failures, due=time.time() + 30)
                return
            mime, image = thumbnail_data(payload)
            self.api.thumbnail(token,ident,mime,image)
            updates["thumbnail"] = "done"
            activity = "youtube_thumbnail"
        self._update(row,**updates,**facts,video_id=ident,session=None,action_kind=None,action_data=None,
                     failures=0,due=time.time()+(30 if facts["status"] == "processing" else DAY),activity=activity)

    def _check_schedule_later(self, row, token, resource, payload, facts, current):
        now = time.time()
        deadline = payload.get("verifyUntil")
        if deadline is None:
            if current != payload["expectedPublishAt"]:
                raise ValueError("YouTube側で公開予定が変わりました。最新の予定を読み直してください。")
            # Persist the read-only phase before sending so a lost response cannot cause another write.
            deadline = now + SCHEDULE_CHECK_TIMEOUT
            self._update(row, release=False, action_data=json.dumps({**payload, "verifyUntil": deadline}))
            self.api.schedule(token, resource, payload["publishAt"])
        elif now >= deadline:
            self._update(row, **{**facts, "error": SCHEDULE_UNCONFIRMED}, due=None, action_kind=None,
                         action_data=json.dumps({"publishAt": payload["publishAt"]}), failures=0)
            return
        self._update(row, **facts, due=min(time.time() + SCHEDULE_CHECK_INTERVAL, deadline), failures=0)

    def run_worker(self):
        while True:
            try:
                worked = self.work_once()
            except Exception:
                # Network/provider exceptions may include bearer credentials or the resumable URL.
                logging.error("YouTube投稿ワーカーの処理を再開します。")
                worked = False
            if not worked:
                self.wake.wait(timeout=10)
                self.wake.clear()


def thumbnail_data(data):
    text = data.get("imageBase64")
    if not isinstance(text,str) or len(text) > 4 * ((50_000_000 + 2) // 3):
        raise ValueError("50MB以内のJPEGまたはPNGを選んでください。")
    try:
        raw = base64.b64decode(text,validate=True)
    except ValueError:
        raise ValueError("サムネイルの画像データを確認してください。") from None
    return checked_thumbnail(data.get("contentType"), raw)


def checked_thumbnail(mime, raw):
    valid = (mime == "image/png" and raw.startswith(b"\x89PNG\r\n\x1a\n")) or (mime == "image/jpeg" and raw.startswith(b"\xff\xd8\xff"))
    if not valid or len(raw) > 50_000_000:
        raise ValueError("50MB以内のJPEGまたはPNGを選んでください。")
    return mime,raw
