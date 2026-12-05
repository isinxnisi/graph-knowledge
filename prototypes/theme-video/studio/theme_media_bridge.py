"""Operate theme-media placement on the configured Plunode site, never from author workspaces."""
import json
import os
from pathlib import Path

from case_activity import record

ORIGINS = {"beta": "https://graph-beta.isinxnisi.com", "production": "https://plunode.net"}
API = "/api/site-operations/theme-media"


def placement_rows(slots):
    return {(slot["id"], lang, edition["videoId"]): json.dumps(
        [index, slot.get("format"), slot.get("positions")], sort_keys=True)
        for index, slot in enumerate(slots) if slot["kind"] == "video"
        for lang, edition in slot["editions"].items()}


class PlacementProblem(RuntimeError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


class ThemePlacement:
    def __init__(self, ledger):
        self.ledger = ledger
        self.config = Path(ledger.folder) / "theme-media.json"
        with self.ledger.db() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS video_placements (
                environment TEXT NOT NULL, theme_id TEXT NOT NULL, revision INTEGER NOT NULL, video_id TEXT NOT NULL,
                slot_id TEXT NOT NULL, lang TEXT NOT NULL, PRIMARY KEY(environment, theme_id, revision, slot_id, lang)
            )""")
            if "projection" not in {row["name"] for row in db.execute("PRAGMA table_info(video_placements)")}:
                db.execute("ALTER TABLE video_placements ADD COLUMN projection TEXT")
            db.execute("CREATE INDEX IF NOT EXISTS video_placements_id ON video_placements(video_id)")

    def token(self, environment):
        if environment not in ORIGINS:
            raise ValueError("掲載先の環境を選んでください。")
        token = os.environ.get("PLUNODE_THEME_MEDIA_TOKEN_" + environment.upper())
        if token:
            return token
        if self.config.is_file():
            return json.loads(self.config.read_bytes()).get(environment)
        return None

    def settings(self):
        return {"environments": [{"id": env, "origin": origin, "configured": bool(self.token(env))}
                                 for env, origin in ORIGINS.items()]}

    def call(self, env, *, query=None, command=None, ogp=False):
        token = self.token(env)
        if not token:
            raise ValueError("掲載先の接続設定が必要です。制作室の管理手順を確認してください。")
        import requests

        saving = command is not None and (ogp or command["action"] == "save")
        preview = ogp and query is not None and "preview" in query
        url = ORIGINS[env] + ("/api/site-operations/theme-ogp" if ogp else API)
        unavailable = ("掲載先が応答できません。掲載設定を読み直して保存結果を確認してください。" if saving else
                       "掲載先の応答を確認できません。少し時間を置いて再試行してください。")
        if ogp:
            unavailable = ("保存結果を確認できません。再送するか、OGP設定を読み直してください。" if saving else
                           "OGPの応答を確認できません。接続先と公開版を確認してください。")
        headers = {"Authorization": "Bearer " + token, "X-Plunode-Media-Environment": env,
                   "Accept": "image/png" if preview else "application/json"}
        try:
            with requests.request("POST" if command is not None else "GET", url,
                                  headers=headers, params=query, json=command, timeout=(8, 25),
                                  allow_redirects=False, stream=True) as response:
                code = response.status_code
                if code in (401,403) or 300 <= code < 400:
                    raise ValueError("掲載先に接続できません。環境と掲載権限を確認してください。")
                limit = 4_000_000 if preview else 2_000_000
                body = bytearray()
                for chunk in response.iter_content(chunk_size=65_536):
                    body.extend(chunk)
                    if len(body) > limit:
                        break
                if preview and code == 200 and len(body) <= limit and body.startswith(b"\x89PNG\r\n\x1a\n"):
                    if response.headers.get("Content-Type") == "image/png":
                        return bytes(body)
        except (requests.RequestException, OSError) as exc:
            raise RuntimeError(unavailable) from exc
        try:
            if len(body) > 2_000_000:
                raise ValueError("oversized response")
            value = json.loads(body)
            if not isinstance(value, dict):
                raise ValueError("unexpected response")
        except (ValueError, UnicodeError):
            raise RuntimeError(unavailable) from None
        if code == 409:
            raise ValueError(value.get("error") or "掲載内容が更新されました。読み直してから保存してください。")
        if 400 <= code < 500:
            raise ValueError(value.get("error") or "掲載先の公開版と動画の状態を確認してください。")
        if code >= 500:
            if value.get("code") == "VIDEO_VERIFICATION_UNAVAILABLE":
                missing = value.get("error") == "サイトのYouTube照合設定を確認してください。"
                reason = ("掲載先にYouTubeの照合設定が必要です。" if missing else
                          "掲載先からYouTubeの状態を確認できません。")
                if saving:
                    reason += "掲載は反映されていません。"
                raise PlacementProblem("VIDEO_VERIFICATION_UNAVAILABLE", reason)
            raise RuntimeError(unavailable)
        return value

    def remember(self, env, theme, revision, slots):
        # Update the local index only from the version read back from the site.
        rows = [(env, theme, revision, video, slot, lang, projection)
                for (slot, lang, video), projection in placement_rows(slots).items()]
        with self.ledger.db() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM video_placements WHERE environment=? AND theme_id=? AND revision=?",
                       (env, theme, revision))
            db.executemany("""INSERT INTO video_placements(environment,theme_id,revision,video_id,slot_id,lang,projection)
                              VALUES (?,?,?,?,?,?,?)""", rows)

    def record_save(self, env, command):
        after = placement_rows(command["slots"])
        with self.ledger.db() as db:
            db.execute("BEGIN IMMEDIATE")
            before = {(row["slot_id"], row["lang"], row["video_id"]): row["projection"]
                      for row in db.execute("""SELECT slot_id,lang,video_id,projection FROM video_placements
                        WHERE environment=? AND theme_id=? AND revision=?""",
                        (env, command["themeId"], command["revision"]))}
            changes = set()
            for key in before.keys() | after.keys():
                if key not in before or key not in after or before[key] != after[key]:
                    _, lang, video = key
                    changes.add((lang, video))
            if not changes or not db.execute("SELECT 1 FROM sqlite_master WHERE name='youtube_jobs'").fetchone():
                return
            still_placed = {(lang, video) for _, lang, video in after}
            affected = {}
            for lang, video in changes:
                job = db.execute("SELECT case_id FROM youtube_jobs WHERE video_id=? AND lang=?", (video, lang)).fetchone()
                if job:
                    affected.setdefault(job["case_id"], []).append((lang, (lang, video) in still_placed))
            for case_id, actions in affected.items():
                langs = {lang for lang, _ in actions}
                kind = "placement_changed" if any(placed for _, placed in actions) else "placement_removed"
                record(db, case_id, kind, langs.pop() if len(langs) == 1 else "both")

    def search(self, env, text):
        return self.call(env, query={"q": text})

    def read(self, env, theme, revision):
        result = self.call(env, query={"themeId": theme, "revision": revision})
        self.remember(env, theme, int(result["revision"]), result["slots"])
        return result

    def change(self, env, command):
        if command.get("action") not in ("save", "preview"):
            raise ValueError("掲載操作を選んでください。")
        result = self.call(env, command=command)
        if command["action"] == "save":
            try:
                if result.get("generation") and not result.get("replayed"):
                    self.record_save(env, command)
                return self.read(env, command["themeId"], command["revision"])
            except (RuntimeError, ValueError, OSError) as exc:
                raise RuntimeError("掲載先は保存を受け付けました。掲載設定を読み直して現在の表示を確認してください。") from exc
        return result

    def summary(self):
        with self.ledger.db() as db:
            exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='youtube_jobs'").fetchone()
            if not exists:
                return []
            return [dict(row) for row in db.execute("""SELECT DISTINCT j.case_id AS caseId, p.video_id AS videoId,
                p.environment, p.theme_id AS themeId, p.revision, p.lang, p.slot_id AS slotId
                FROM video_placements p JOIN youtube_jobs j ON j.video_id=p.video_id
                ORDER BY p.environment,p.theme_id,p.revision,p.lang""")]
