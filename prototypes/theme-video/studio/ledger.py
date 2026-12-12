"""Local production cases, recoverable runs and independent edition selections."""
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
import hashlib
import ipaddress
import json
import re
import sqlite3
import stat
import threading
from time import monotonic
import uuid
from urllib.parse import urlencode, urlsplit, urlunsplit

import case_activity
import case_library
import idea_store
import run_history
from author_brief import DEFAULT_SHORT_PROMPT
from author_files import plain_path
from editor import DIRECTED_FILM, MaterialRequired, _save_json
from editorial_decision import DIRECTED_DECISION_VERSION
from research_workflow import _source_id, _supplement
from stop_report import stop_report
from token_usage import run_tokens
from writer_feedback import RevisionNeeded

LANGS = ("ja", "en")
JOB_LABELS = {"queued": "待機中", "running": "生成中", "failed": "失敗", "interrupted": "中断",
              "needs_revision": "要改稿", "needs_material": "資料待ち", "script_ready": "台本確認"}
REFERENCE = "walkman-hot-line"
ROOT = Path(__file__).resolve().parent
PILOT = ROOT.parent / "walkman"
CUT_STATUSES = {"failed", "interrupted", "needs_revision", "needs_material", "script_ready"}
CODEX_FILM = "codex-film-v1"
DEFAULT_FINISH_PROMPT = """元の動画を観て、この作品ならではの発見、切り口、見せ場のうち、何が効いているかを見極めてください。その良さを生かしながら、初めて観る人が発見に至る道筋をたどれるよう、一本を磨いてください。

説明が難しいところほど、何を先に見せると観客がつながりに気づけるかを考えてください。短くする場合も、結論を支える根拠や大事なニュアンス、発見の面白さまで薄くなっていないかを確かめてください。

構成、語り、絵、音、間は自由に組み替えられます。発見を深める資料があれば取材を広げ、新しく加えた事実の出典を残してください。長尺の尺は、題材と演出に合わせて決めてください。"""


class Paused(Exception):
    pass


def packed(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def clock():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def required(data, key, limit=500):
    value = data.get(key)
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit:
        raise ValueError(f"{key} の値を確認してください。")
    return value.strip()


def theme_url(theme, revision):
    return "https://plunode.net/?" + urlencode({"ktheme": theme, "krev": revision})


def edition_state(status, ready, adopted, rework=False):
    if ready:
        if rework:
            return "要修正"
        return "採用済み" if adopted else "確認待ち"
    return JOB_LABELS.get(status, "未生成")


def generation_timing(run, movie, case_updated):
    measured = run["active_seconds"]
    if measured is not None:
        return {"seconds": measured, "estimated": False} if measured > 0 else None
    try:
        created = datetime.fromisoformat(run["created"])
        updated = datetime.fromisoformat(case_updated)
        if created.tzinfo is None or updated.tzinfo is None:
            return None
        media = movie.lstat()
        if not stat.S_ISREG(media.st_mode) or not media.st_size:
            return None
        written = media.st_mtime
        start = created.timestamp()
        # A restored or manually copied movie can be newer than its ledger.
        if not start <= written <= min(updated.timestamp() + 1, datetime.now(timezone.utc).timestamp()):
            return None
        return {"seconds": written - start, "estimated": True}
    except (OSError, ValueError, TypeError, OverflowError):
        return None


def collect_edition_model(models, completed, accepted, run, lang, ready):
    # Runs arrive newest first. A later-visited run can supersede the current
    # choice only when it is the first completed edition or the adopted one.
    selected = models[lang] is None or (ready and (lang not in completed or accepted.get(lang) == run["id"]))
    if selected:
        models[lang] = {"model": run["model"]}
    if ready and lang not in completed:
        completed.append(lang)
    return selected


def saved_tokens(run, folder, langs):
    def object_at(key):
        try:
            return json.loads(run[key])
        except (TypeError, ValueError):
            return None

    return run_tokens(folder, run["model"], langs, direct=run["production_mode"] == CODEX_FILM,
                      usage=object_at("recorded_usage"), parent_usage=object_at("parent_usage"))


def previewable_draft(plan):
    return bool(plan and plan.get("productionMode") == DIRECTED_FILM and plan.get("scenes") and
                all(s.get("asset") == "authored" and s.get("art") and s.get("ja") for s in plan["scenes"]))


def display_status(status, error):
    # Older runs recorded MaterialRequired under 'failed'. Preserve their original ledger entry.
    if status == "failed" and (error or "").startswith("追加資料が必要です。"):
        return "needs_material"
    return status


def accepts_material_leads(status, error, research):
    if status == "needs_material":
        return True
    rounds = (research or {}).get("rounds", [])
    # An older search failure can coexist with a later failure in an unrelated stage.
    return bool(status == "failed" and error and rounds and rounds[-1].get("status") == "error"
                and rounds[-1].get("error") == error)


def material_lead_url(value):
    message = "調査の手がかりには、認証不要の公開HTTPS URLを1件2048文字以内で指定してください。"
    if (not isinstance(value, str) or not 1 <= len(value) <= 2048
            or re.search(r"[\s\\\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]", value)):
        raise ValueError(message)
    try:
        url = urlsplit(value)
        host = (url.hostname or "").encode("idna").decode("ascii").lower()
        if url.scheme != "https" or url.username is not None or url.port not in (None, 443) or "%" in host:
            raise ValueError(message)
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            labels = host.split(".")
            if (len(host) > 253 or len(labels) < 2 or host == "home.arpa" or host.endswith(".home.arpa")
                    or labels[-1] in ("local", "localhost", "internal", "home", "lan")
                    or re.fullmatch(r"\d+|0x[0-9a-f]+", labels[-1])
                    or any(not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in labels)):
                raise ValueError(message)
        else:
            if not address.is_global or address.is_multicast or address.is_reserved:
                raise ValueError(message)
            host = f"[{address}]" if address.version == 6 else str(address)
        return urlunsplit(("https", host, url.path or "/", url.query, url.fragment))
    except (ValueError, UnicodeError) as exc:
        raise ValueError(message) from exc


def material_research(run_folder):
    try:
        report = json.loads((run_folder / "material-research.json").read_text(encoding="utf-8"))
        if not isinstance(report, dict) or not isinstance(report.get("rounds"), list):
            raise ValueError("invalid research history")
        for entry in report["rounds"]:
            if (not isinstance(entry, dict) or not isinstance(entry.get("sources", []), list)
                    or not all(isinstance(source, dict) for source in entry.get("sources", []))):
                raise ValueError("invalid research round")
        return {"rounds": report["rounds"]}
    except FileNotFoundError:
        return None
    except (OSError, ValueError):
        return {"rounds": [], "error": "この試行の追加調査記録を読み込めませんでした。"}


def editorial_alternative(folder):
    try:
        raw = json.loads((folder / "editorial-alternative.json").read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return None
        proposal = {key: required(raw, key, limit) for key, limit in (("title", 120), ("brief", 1800), ("reason", 1200))}
    except (OSError, ValueError):
        return None
    return {**proposal, "fingerprint": hashlib.sha256(packed(proposal).encode()).hexdigest()}


def available_alternative(folder, run, research):
    status = display_status(run["status"], run["error"])
    if ("ja" not in json.loads(run["langs"]) or (research or {}).get("error")
            or not accepts_material_leads(status, run["error"], research)):
        return None
    proposal = editorial_alternative(folder)
    if not proposal:
        return None
    path = folder / "editorial-decision.json"
    if status == "needs_material" and run["production_mode"] != DIRECTED_FILM and not path.exists():
        return proposal  # Older board-based trials saved the approved proposal by itself.
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
        decision = record["decision"]
        if decision["outcome"] != "alternative" or any(decision["alternative"][key] != proposal[key] for key in ("title", "brief", "reason")):
            return None
        if run["production_mode"] == DIRECTED_FILM:
            if record.get("instructionVersion") != DIRECTED_DECISION_VERSION:
                return None  # Earlier reviews could treat proposed staging as an operator requirement.
            current_ids = {_source_id(s) for r in (research or {}).get("rounds", []) if r.get("status") == "done" for s in r.get("sources", [])}
            if set(record["reviewedResearchIds"]) != current_ids:
                return None
        if status == "needs_material":
            return proposal if decision["reason"] == run["error"] else None
        rounds = research["rounds"]
        confirmed = next((r for r in reversed(rounds[:-1]) if r.get("status") == "done" and not r.get("inheritedFromRun")), None)
        if confirmed and record["need"] == rounds[-1]["need"] and record["researchRemaining"] == confirmed["remaining"]:
            return proposal
    except (OSError, ValueError, TypeError, KeyError):
        pass
    return None


def reference_case():
    info = json.loads((PILOT / "reference.json").read_text(encoding="utf-8"))
    theme = info["theme"]
    plan = {"themeId": theme["id"], "titles": {}, "sources": [], "scenes": []}
    for n, source in enumerate(info["sources"], 1):
        plan["sources"].append({"id": f"source{n}", "title": source["use"], "url": source["url"]})
    editions = {}
    for lang in LANGS:
        ed = info["editions"][lang]
        cues = json.loads((PILOT / ed["edit"]).read_text(encoding="utf-8"))
        subs = (PILOT / ed["subtitles"]).read_text(encoding="utf-8").strip().split("\n\n")
        timings = []
        for n, (cue, subtitle) in enumerate(zip(cues, subs), 1):
            sid = f"s{n}"
            times = []
            for stamp in subtitle.splitlines()[1].split(" --> "):
                h, m, s, ms = map(int, re.split("[:,]", stamp))
                times.append(h * 3600 + m * 60 + s + ms / 1000)
            timings.append({"id": sid, "start": times[0], "end": times[1]})
            if lang == "ja":
                plan["scenes"].append({"id": sid, "asset": cue["shot"], "sourceIds": []})
            notes = [{k: obs[k] for k in ("basis", "note")} for obs in ed["observations"] if n in obs["cues"]]
            plan["scenes"][n - 1][lang] = {"heading": "", "narration": cue["caption"].replace("\n", " "),
                                         "reviewNotes": notes}
        plan["titles"][lang] = ed["title"]
        prefix = f"/media/{REFERENCE}/reference/{lang}/"
        editions[lang] = {"video": prefix + "video.mp4", "subtitles": prefix + "subtitles.srt",
                          "timings": timings, "accepted": False}
    timestamp = "2026-11-24T00:00:00+09:00"
    return {"id": REFERENCE, "title": plan["titles"]["ja"], "brief": info["question"], "themeId": theme["id"],
            "themeTitle": theme["title"], "themeUrl": theme["url"], "revision": theme["revision"],
            "created": timestamp, "updated": timestamp, "reference": True, "rating": None, "trashedAt": None,
            "purgeState": None, "models": dict.fromkeys(LANGS), "activeRuns": [],
            "thumbnail": f"/api/cases/{REFERENCE}/thumbnail", "completedLangs": list(LANGS),
            "states": dict.fromkeys(LANGS, "見本"), "accepted": {}, "runs": [{"id": "reference", "parent": None,
            "status": "done", "model": "制作時の記録なし", "reason": "", "progress": "品質見本",
            "created": timestamp, "langs": list(LANGS), "error": None, "editions": editions, "plan": plan}]}


class Ledger:
    def __init__(self, folder):
        self.folder = Path(folder).resolve()
        self.folder.mkdir(parents=True, exist_ok=True)
        self.file = self.folder / "studio.sqlite3"
        self.wake = threading.Event()
        self.cut_lock = threading.Lock()
        self.library_file_lock = threading.Lock()
        self.last_cut = None
        self.reference = reference_case()
        with self.db() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS cases(
                    id TEXT PRIMARY KEY, title TEXT NOT NULL, brief TEXT NOT NULL,
                    snapshot TEXT NOT NULL, updated TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS runs(
                    id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id),
                    parent TEXT REFERENCES runs(id), model TEXT NOT NULL, langs TEXT NOT NULL,
                    reason TEXT NOT NULL, status TEXT NOT NULL, progress TEXT NOT NULL,
                    created TEXT NOT NULL, plan TEXT, editions TEXT NOT NULL DEFAULT '{}', error TEXT,
                    pause_requested INTEGER NOT NULL DEFAULT 0);
                CREATE INDEX IF NOT EXISTS runs_by_case ON runs(case_id,created);
                CREATE TABLE IF NOT EXISTS selections(case_id TEXT REFERENCES cases(id), lang TEXT,
                    run_id TEXT REFERENCES runs(id), reason TEXT NOT NULL, updated TEXT NOT NULL,
                    PRIMARY KEY(case_id,lang));
                CREATE TABLE IF NOT EXISTS reviews(case_id TEXT REFERENCES cases(id), lang TEXT,
                    run_id TEXT REFERENCES runs(id), reason TEXT NOT NULL, updated TEXT NOT NULL);
                INSERT INTO reviews(case_id,lang,run_id,reason,updated) SELECT s.* FROM selections s WHERE NOT EXISTS
                    (SELECT 1 FROM reviews v WHERE v.case_id=s.case_id AND v.lang=s.lang);
                CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY, digest TEXT NOT NULL, result TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS finish_prompts(
                    version INTEGER PRIMARY KEY, text TEXT NOT NULL, created TEXT);
                CREATE TABLE IF NOT EXISTS short_prompts(
                    version INTEGER PRIMARY KEY, text TEXT NOT NULL, created TEXT);
                CREATE TABLE IF NOT EXISTS voice_trials(
                    id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id),
                    source_run TEXT NOT NULL REFERENCES runs(id), voice_key TEXT NOT NULL, japanese_voice TEXT,
                    status TEXT NOT NULL, created TEXT NOT NULL, progress TEXT NOT NULL, error TEXT,
                    result TEXT, promoted TEXT, UNIQUE(source_run,voice_key));
                CREATE TABLE IF NOT EXISTS theme_video_checks(
                    theme_id TEXT NOT NULL, stage INTEGER NOT NULL CHECK(stage IN (1,2,3)),
                    PRIMARY KEY(theme_id,stage));
                CREATE TABLE IF NOT EXISTS run_alternatives(
                    run_id TEXT PRIMARY KEY REFERENCES runs(id), source_run TEXT NOT NULL REFERENCES runs(id),
                    fingerprint TEXT NOT NULL, proposal TEXT NOT NULL, research TEXT NOT NULL,
                    UNIQUE(source_run,fingerprint));
            """)
            db.execute("BEGIN IMMEDIATE")
            case_library.migrate(db)
            run_history.migrate(db)
            db.execute(case_activity.SCHEMA)
            if "japanese_voice" not in {r["name"] for r in db.execute("PRAGMA table_info(cases)")}:
                db.execute("ALTER TABLE cases ADD COLUMN japanese_voice TEXT")
            if "kind" not in {r["name"] for r in db.execute("PRAGMA table_info(reviews)")}:
                db.execute("ALTER TABLE reviews ADD COLUMN kind TEXT NOT NULL DEFAULT 'adopted'")
            columns = {r["name"] for r in db.execute("PRAGMA table_info(runs)")}
            if "production_mode" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN production_mode TEXT NOT NULL DEFAULT 'boards-v1'")
            if "script_first" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN script_first INTEGER NOT NULL DEFAULT 0")
            if "previous_japanese" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN previous_japanese TEXT")
            if "editorial_origin" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN editorial_origin TEXT REFERENCES runs(id)")
            if "active_seconds" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN active_seconds REAL")
            if "revision_base" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN revision_base TEXT REFERENCES runs(id)")
            if "finish_prompt_version" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN finish_prompt_version INTEGER REFERENCES finish_prompts(version)")
            if "short_prompt_version" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN short_prompt_version INTEGER REFERENCES short_prompts(version)")
            if "is_finish" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN is_finish INTEGER NOT NULL DEFAULT 0")
            if "manual_finish" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN manual_finish INTEGER NOT NULL DEFAULT 0")
            if "japanese_voice" not in columns:
                db.execute("ALTER TABLE runs ADD COLUMN japanese_voice TEXT")
            db.execute("CREATE UNIQUE INDEX IF NOT EXISTS finish_by_parent ON runs(parent) WHERE is_finish=1")
            db.execute("INSERT OR IGNORE INTO finish_prompts(version,text) VALUES(1,?)", (DEFAULT_FINISH_PROMPT,))
            db.execute("INSERT OR IGNORE INTO short_prompts(version,text) VALUES(1,?)", (DEFAULT_SHORT_PROMPT,))
            # A process exit loses the unfinished monotonic interval. A completed
            # edition may still have a wall-clock estimate after its run resumes.
            db.execute("""UPDATE runs SET status='interrupted',progress='停止した工程から再開できます',
                          active_seconds=CASE WHEN script_first=0 THEN NULL ELSE active_seconds END
                          WHERE status='running'""")
            db.executescript(idea_store.SCHEMA)
            # A batch and its ideas commit together, so unfinished generation can be replayed.
            db.execute("UPDATE idea_batches SET status='queued' WHERE status='running'")
            db.execute("UPDATE voice_trials SET status='queued',progress='再開待ち' WHERE status='running'")
            pending_cleanup = db.execute("SELECT case_id,id FROM run_numbers WHERE cleanup=1").fetchall()
        for case_id, run_id in pending_cleanup:
            run_history.cleanup(self, case_id, run_id)

    @contextmanager
    def db(self):
        with closing(sqlite3.connect(self.file, timeout=20)) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            with db:
                yield db

    @contextmanager
    def claim_db(self):
        """Let polling workers try again if another writer still owns the lock."""
        with self.db() as db:
            try:
                db.execute("BEGIN IMMEDIATE")
            except sqlite3.OperationalError as error:
                code = getattr(error, "sqlite_errorcode", None)
                busy = str(error) == "database is locked" if code is None else (code & 0xff) == sqlite3.SQLITE_BUSY
                if not busy:
                    raise
                yield None
                return
            yield db

    def repeat(self, db, key, digest):
        row = db.execute("SELECT * FROM requests WHERE key=?", (key,)).fetchone()
        if row and row["digest"] != digest:
            raise ValueError("この実行番号は別の内容で使用済みです。")
        result = json.loads(row["result"]) if row else None
        if result and result.get("runId") and not db.execute("SELECT 1 FROM runs WHERE id=?", (result["runId"],)).fetchone():
            raise ValueError("このリクエストで作成した試行は削除済みです。")
        return result

    def production_prompts(self, kind, data=None):
        table = {"finish": "finish_prompts", "short": "short_prompts"}[kind]
        text = required(data, "text", 6000) if data is not None else None
        with self.db() as db:
            if text is not None:
                db.execute("BEGIN IMMEDIATE")
                latest = db.execute(f"SELECT text FROM {table} ORDER BY version DESC LIMIT 1").fetchone()
                if latest["text"] != text:
                    db.execute(f"INSERT INTO {table}(text,created) VALUES(?,?)", (text, clock()))
            return {"items": [dict(row) for row in db.execute(f"SELECT * FROM {table} ORDER BY version DESC")]}

    def set_japanese_voice(self, case_id, data):
        if "styleId" not in data:
            raise ValueError("日本語音声を選んでください。")
        from media import japanese_voice_profile
        with self.db() as db:
            case_library.require_active(db, case_id)
        profile = japanese_voice_profile(data["styleId"])
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case_library.require_active(db, case_id)
            db.execute("UPDATE cases SET japanese_voice=? WHERE id=?", (packed(profile) if profile else None, case_id))
        return {"japaneseVoice": profile}

    def submit_voice_trial(self, case_id, data):
        from media import japanese_voice_profile
        source = required(data, "runId", 32)
        if "styleId" not in data:
            raise ValueError("候補の音声を選んでください。")
        movie = self.media(case_id, source, "ja", "video.mp4")
        subtitles = self.media(case_id, source, "ja", "subtitles.srt")
        if not movie.is_file() or not subtitles.is_file() or not subtitles.stat().st_size:
            raise ValueError("日本語の語りと字幕がある完成動画を選んでください。")
        profile = japanese_voice_profile(data["styleId"])
        key = f"aivis:{profile['styleId']}" if profile else "voicevox"
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case_library.require_active(db, case_id)
            prior = db.execute("SELECT id,status FROM voice_trials WHERE source_run=? AND voice_key=?",
                               (source, key)).fetchone()
            if prior:
                trial = prior["id"]
                if prior["status"] == "failed":
                    db.execute("UPDATE voice_trials SET status='queued',progress='再開待ち',error=NULL WHERE id=?", (trial,))
            else:
                trial = uuid.uuid4().hex
                db.execute("""INSERT INTO voice_trials(id,case_id,source_run,voice_key,japanese_voice,status,created,progress)
                              VALUES(?,?,?,?,?,'queued',?,'順番待ち')""",
                           (trial, case_id, source, key, packed(profile) if profile else None, clock()))
        self.wake.set()
        return {"id": trial}

    def work_voice_trial(self, render=None):
        with self.claim_db() as db:
            if db is None:
                return False
            row = db.execute("""SELECT t.*,r.plan FROM voice_trials t JOIN runs r ON r.id=t.source_run
                                JOIN cases c ON c.id=t.case_id
                                WHERE t.status='queued' AND c.trashed_at IS NULL AND c.purge_state IS NULL
                                  AND NOT EXISTS (SELECT 1 FROM voice_trials WHERE status='running')
                                ORDER BY t.created,t.rowid LIMIT 1""").fetchone()
            if row is None:
                return False
            db.execute("UPDATE voice_trials SET status='running',progress='元の映像と字幕を確認中' WHERE id=?", (row["id"],))
        try:
            if render is None:
                from voice_trial import render
            base = case_library.case_directory(self.folder, row["case_id"])
            source = base / row["source_run"] / "ja"
            target = base / row["id"] / "ja"
            plan = json.loads(row["plan"])
            readings = {scene["id"]: scene["ja"].get("readings", []) for scene in plan["scenes"] if "ja" in scene}
            profile = json.loads(row["japanese_voice"]) if row["japanese_voice"] else None

            def progress(note):
                with self.db() as db:
                    db.execute("UPDATE voice_trials SET progress=? WHERE id=?", (note, row["id"]))

            result = render(source, target, profile, progress, scene_readings=readings)
            status, progress_note, error = "done", "試写できます", None
        except Exception as exc:
            result, status, progress_note, error = None, "failed", "音声候補を作れませんでした", str(exc)[:1200]
        with self.db() as db:
            db.execute("UPDATE voice_trials SET status=?,progress=?,error=?,result=? WHERE id=?",
                       (status, progress_note, error, packed(result) if result is not None else None, row["id"]))
        return True

    def voice_trial_media(self, case_id, trial_id):
        with self.db() as db:
            case_library.require_active(db, case_id, allow_trashed=True)
            row = db.execute("SELECT 1 FROM voice_trials WHERE case_id=? AND id=? AND status='done'", (case_id, trial_id)).fetchone()
        if not row:
            raise KeyError(trial_id)
        base = case_library.case_directory(self.folder, case_id)
        return plain_path(base, base / trial_id / "ja/video.mp4")

    def adopt_voice_trial(self, case_id, data):
        trial_id = required(data, "trialId", 32)
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case_library.require_active(db, case_id)
            row = db.execute("""SELECT t.*,r.plan,r.model,r.production_mode,r.editions FROM voice_trials t
                                JOIN runs r ON r.id=t.source_run AND r.case_id=t.case_id
                                WHERE t.case_id=? AND t.id=? AND t.status='done'""", (case_id, trial_id)).fetchone()
            if row is None:
                raise ValueError("完成した音声候補を選んでください。")
            if row["promoted"]:
                return {"runId": trial_id}
            folder = case_library.case_directory(self.folder, case_id)
            plain_path(folder, folder / trial_id / "ja/video.mp4")
            plain_path(folder, folder / trial_id / "ja/subtitles.srt")
            plan, result = json.loads(row["plan"]), json.loads(row["result"])
            plan["titles"] = {"ja": plan["titles"]["ja"]}
            plan["scenes"] = [scene for scene in plan["scenes"] if "ja" in scene]
            plan.pop("japaneseMasterRunId", None)
            plan["voiceTrial"] = {"sourceRunId": row["source_run"], "fittedCues": result["fittedCues"]}
            original_edition = json.loads(row["editions"])["ja"]
            edition = {key: original_edition[key] for key in ("youtubeTags",) if key in original_edition}
            edition["timings"] = result["timings"]
            instant = clock()
            db.execute("""INSERT INTO runs(id,case_id,parent,model,langs,reason,status,progress,created,plan,editions,
                                          production_mode,revision_base,japanese_voice,active_seconds)
                          VALUES(?,?,?,?,?,'音声候補から採用','done','書き出し完了',?,?,?,?,?,?,0)""",
                       (trial_id, case_id, row["source_run"], row["model"], packed(["ja"]), instant, packed(plan),
                        packed({"ja": edition}), row["production_mode"], row["source_run"], row["japanese_voice"]))
            db.execute("UPDATE voice_trials SET promoted=? WHERE id=?", (instant, trial_id))
            self._record_review(db, case_id, "ja", trial_id, "音声候補から採用", "adopted")
        return {"runId": trial_id}

    def list_ideas(self, theme_id=None):
        with self.db() as db:
            db.execute("BEGIN")
            ideas = idea_store.list_items(db, theme_id, self.reference, display_status)
            discarded = {r[0] for r in db.execute("SELECT id FROM cases WHERE purge_state='purged'")}
            for idea in ideas:
                idea["cases"] = [c for c in idea["cases"] if c["id"] not in discarded]
                if idea.get("caseId") in discarded:
                    idea["caseId"] = next((c["id"] for c in reversed(idea["cases"])), None)
            return {"items": ideas, "batches": idea_store.list_batches(db, theme_id)}

    def submit_ideas(self, data, snapshot_fn, models_fn):
        key = required(data, "requestId", 128)
        digest = hashlib.sha256(packed(["/api/ideas", data]).encode()).hexdigest()
        with self.db() as db:
            result = self.repeat(db, key, digest)
        if result:
            return result
        theme, model = required(data, "themeId", 300), required(data, "model", 100)
        revision, brief = data.get("revision"), data.get("brief", "")
        if type(revision) is not int or revision < 1:
            raise ValueError("公開テーマの版を選んでください。")
        if not isinstance(brief, str) or len(brief) > 1800:
            raise ValueError("切り口は1800字以内で入力してください。")
        if model not in {m["id"] for m in models_fn() if m["available"]}:
            raise ValueError("選択したモデルはこの環境で利用できません。")
        snapshot = snapshot_fn(theme, revision)
        if (snapshot["themeId"], snapshot["revision"]) != (theme, revision):
            raise ValueError("取得したテーマの版が選択内容と一致しません。")
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            result = self.repeat(db, key, digest)
            if result:
                return result
            active = db.execute("""SELECT id FROM idea_batches WHERE theme_id=? AND revision=?
                                   AND model=? AND brief=? AND status IN ('running','queued')""",
                                (theme, revision, model, brief.strip())).fetchone()
            batch_id = active["id"] if active else uuid.uuid4().hex
            if not active:
                db.execute("""INSERT INTO idea_batches(id,theme_id,revision,theme_title,snapshot,brief,model,created,status)
                              VALUES(?,?,?,?,?,?,?,?,'queued')""",
                           (batch_id, theme, revision, snapshot["title"], packed(snapshot), brief.strip(), model, clock()))
            result = {"batchId": batch_id}
            db.execute("INSERT INTO requests VALUES(?,?,?)", (key, digest, packed(result)))
        self.wake.set()
        return result

    def work_ideas(self, generator):
        with self.claim_db() as db:
            if db is None:
                return False
            batch = db.execute("""SELECT * FROM idea_batches WHERE status='queued'
                                  ORDER BY created,rowid LIMIT 1""").fetchone()
            if not batch:
                return False
            db.execute("UPDATE idea_batches SET status='running' WHERE id=?", (batch["id"],))
        try:
            existing = self.list_ideas(batch["theme_id"])["items"]
            cards = generator(json.loads(batch["snapshot"]), batch["brief"], batch["model"], existing)
            with self.db() as db:
                db.execute("BEGIN IMMEDIATE")
                idea_store.save_generated(db, batch, cards, clock())
                db.execute("UPDATE idea_batches SET status='done' WHERE id=?", (batch["id"],))
        except Exception as exc:
            with self.db() as db:
                db.execute("UPDATE idea_batches SET status='failed',error=? WHERE id=?",
                           (str(exc)[:1200] or type(exc).__name__, batch["id"]))
        return True

    def set_idea_status(self, idea_id, status):
        if status not in ("candidate", "later"):
            raise ValueError("動画案の状態を確認してください。")
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            idea = idea_store.selected(db, idea_id)
            if idea["case_id"]:
                raise ValueError("制作に使った案です。紐づいた案件を開いてください。")
            db.execute("UPDATE ideas SET status=? WHERE id=?", (status, idea_id))

    def submit_short(self, case_id, data, models_fn):
        lang = required(data, "language", 8)
        run = required(data, "parent", 100)
        movie = self.media(case_id, run, lang, "video.mp4")
        if not movie.is_file() or not movie.stat().st_size:
            raise ValueError("ショートの元にする完成映像を選んでください。")
        if case_id == REFERENCE:
            case = self.reference
            plan = case["runs"][0]["plan"]
            snapshot = {"themeId": case["themeId"], "revision": case["revision"], "title": case["themeTitle"],
                        "url": case["themeUrl"], "sources": plan["sources"], "records": []}
        else:
            with self.db() as db:
                row = db.execute("""SELECT r.plan,c.snapshot FROM runs r JOIN cases c ON c.id=r.case_id
                                    WHERE r.id=? AND c.id=?""", (run, case_id)).fetchone()
            if not row:
                raise KeyError(run)
            snapshot, plan = json.loads(row["snapshot"]), json.loads(row["plan"])
            if snapshot.get("shortSource"):
                raise ValueError("元の横長作品を選んでください。")
            snapshot["sources"] = list({s["id"]: s for s in [*snapshot.get("sources", []), *plan.get("sources", [])]}.values())
        snapshot["shortSource"] = {"caseId": case_id, "runId": run, "language": lang,
                                   "title": plan["titles"][lang]}
        request = {k: data[k] for k in ("requestId", "model", "scriptFirst", "finishPromptVersion", "shortPromptVersion",
                                        "japaneseVoiceStyleId") if k in data}
        request.update(themeId=snapshot["themeId"], revision=snapshot["revision"], language=lang)
        return self.submit(f"/shorts/{case_id}/{run}", request, lambda *_: snapshot, models_fn, from_video=True)

    def submit(self, route, data, snapshot_fn, models_fn, case_id=None, *, author_models_fn=None, from_video=False):
        if case_id == REFERENCE:
            raise ValueError("品質見本は閲覧専用です。")
        key = required(data, "requestId", 128)
        digest = hashlib.sha256(packed([route, data]).encode()).hexdigest()
        with self.db() as db:
            existing = self.repeat(db, key, digest)
            if existing:
                case_library.require_active(db, existing["id"])
            inherited_mode = None
            if case_id and isinstance(data.get("parent"), str) and data.get("language") == "en" and "productionMode" not in data:
                origin = db.execute("SELECT production_mode FROM runs WHERE id=? AND case_id=?",
                                    (data["parent"], case_id)).fetchone()
                inherited_mode = origin["production_mode"] if origin else None
        if existing:
            return existing
        lang = data.get("lang")
        parent = data.get("parent")
        revise_edition = data.get("reviseEdition", False)
        production_mode = data.get("productionMode", CODEX_FILM)
        language = data.get("language", "ja" if production_mode == CODEX_FILM else "both")
        if production_mode not in (CODEX_FILM, DIRECTED_FILM, "boards-v1"):
            raise ValueError("制作方式を確認してください。")
        if language not in ("both", *LANGS) or (lang and "language" in data):
            raise ValueError("制作する言語と場面の修正を分けて指定してください。")
        if parent is not None and not isinstance(parent, str):
            raise ValueError("元の試行を選んでください。")
        if type(revise_edition) is not bool or (revise_edition and (
                not case_id or not parent or lang or language not in LANGS or production_mode != CODEX_FILM)):
            raise ValueError("作り直す言語と、元にする完成版を選んでください。")
        if language == "en" and not (from_video or (case_id and parent)):
            raise ValueError("英語版の元にする日本語の映像を選んでください。")
        japanese_voice = None
        if "japaneseVoiceStyleId" in data:
            if case_id or language == "en":
                raise ValueError("日本語の新規案件で音声を選んでください。")
            from media import japanese_voice_profile
            profile = japanese_voice_profile(data["japaneseVoiceStyleId"])
            japanese_voice = packed(profile) if profile else None
        finish_version = data.get("finishPromptVersion")
        if "finishPromptVersion" in data and (
                type(finish_version) is not int or not 1 <= finish_version < 2**63 or lang):
            raise ValueError("保存した仕上げ指示を選んでください。")
        manual_finish = data.get("manualFinish", False)
        if type(manual_finish) is not bool or (manual_finish and (not revise_edition or finish_version is None)):
            raise ValueError("仕上げ指示で作り直す元の完成版と指示の版を選んでください。")
        short_version = data.get("shortPromptVersion")
        if "shortPromptVersion" in data and (type(short_version) is not int or not 1 <= short_version < 2**63 or lang):
            raise ValueError("保存したショートの制作指示を選んでください。")
        script_first = data.get("scriptFirst", False)
        if type(script_first) is not bool:
            raise ValueError("台本確認の指定を確認してください。")
        if "visualTiming" in data and lang != "ja":
            raise ValueError("語りの前後の秒数は日本語の場面で編集できます。")
        model = required(data, "model", 100)
        idea_id = required(data, "ideaId", 128) if "ideaId" in data else None
        new_idea_case = data.get("newIdeaCase", False)
        if type(new_idea_case) is not bool or (new_idea_case and not idea_id):
            raise ValueError("別案件を制作する動画案を選んでください。")
        if idea_id and case_id:
            raise ValueError("動画案は新しい制作案件で選択してください。")
        if lang not in (*LANGS, None) or (lang and not parent):
            raise ValueError("修正する言語と元の版を確認してください。")
        catalog_mode = production_mode if revise_edition else inherited_mode or production_mode
        catalog = (author_models_fn or models_fn) if catalog_mode == CODEX_FILM else models_fn
        if not lang and model not in {m["id"] for m in catalog() if m["available"]}:
            raise ValueError("選択したモデルはこの環境で利用できません。")
        if not case_id:
            theme = required(data, "themeId", 300)
            revision = data.get("revision")
            if type(revision) is not int or revision < 1 or lang or parent:
                raise ValueError("公開テーマの版を選んでください。")
            brief = data.get("brief", "")
            if not isinstance(brief, str) or len(brief) > 1800:
                raise ValueError("切り口は1800字以内で入力してください。")
            if not idea_id:
                snapshot = snapshot_fn(theme, revision)
                if snapshot["themeId"] != theme or snapshot["revision"] != revision:
                    raise ValueError("取得したテーマの版が選択内容と一致しません。")
        reason = required(data, "reason", 1200) if lang else str(data.get("reason") or "").strip()[:1200]
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            if case_id:
                case_library.require_active(db, case_id)
            if from_video and snapshot["shortSource"]["caseId"] != REFERENCE:
                source = snapshot["shortSource"]
                case_library.require_active(db, source["caseId"])
                if not db.execute("SELECT 1 FROM runs WHERE case_id=? AND id=?", (source["caseId"], source["runId"])).fetchone():
                    raise ValueError("ショートの元にする試行が削除されています。")
            existing = self.repeat(db, key, digest)
            if existing:
                case_library.require_active(db, existing["id"])
                return existing
            now = clock()
            source_short_language = snapshot["shortSource"]["language"] if from_video else None
            if not case_id:
                if idea_id:
                    snapshot, brief, initial_case = idea_store.production_input(db, idea_id)
                    snapshot.pop("shortSource", None)
                    if (snapshot["themeId"], snapshot["revision"]) != (theme, revision):
                        raise ValueError("動画案を保存したテーマと公開版を選んでください。")
                    if initial_case and not new_idea_case:
                        case_library.require_active(db, initial_case)
                        run = db.execute("SELECT id FROM runs WHERE case_id=? ORDER BY created,rowid LIMIT 1",
                                         (initial_case,)).fetchone()
                        result = {"id": initial_case, "runId": run["id"]}
                        db.execute("INSERT INTO requests VALUES(?,?,?)", (key, digest, packed(result)))
                        return result
                case_id = uuid.uuid4().hex
                db.execute("INSERT INTO cases(id,title,brief,snapshot,created,updated,japanese_voice) VALUES(?,?,?,?,?,?,?)",
                           (case_id, snapshot["title"], brief.strip(), packed(snapshot), now, now, japanese_voice))
                if idea_id:
                    idea_store.link_case(db, idea_id, case_id)
            else:
                case = db.execute("SELECT json_extract(snapshot,'$.shortSource.language'),japanese_voice FROM cases WHERE id=?",
                                  (case_id,)).fetchone()
                if not case:
                    raise KeyError(case_id)
                source_short_language, japanese_voice = case
                if source_short_language and production_mode != CODEX_FILM:
                    raise ValueError("ショートは作者への直接依頼で制作します。")
            plan = None
            previous_japanese = None
            revision_base = None
            editorial_origin = None
            draft_edit = False
            langs = list(LANGS) if language == "both" else [language]
            if parent:
                row = db.execute("""SELECT plan,model,langs,editions,status,editorial_origin,production_mode,revision_base,reason,
                                          finish_prompt_version,short_prompt_version,manual_finish
                                    FROM runs WHERE id=? AND case_id=?""", (parent, case_id)).fetchone()
                if not row:
                    raise ValueError("元の試行が見つかりません。")
                editorial_origin = row["editorial_origin"]
                if lang or (not revise_edition and language == "en" and "productionMode" not in data):
                    production_mode = row["production_mode"]
                if language == "en" and production_mode not in (CODEX_FILM, row["production_mode"]):
                    raise ValueError("英語版は作者への直接依頼か、日本語版と同じ制作方式を選んでください。")
                editions = json.loads(row["editions"])
                if revise_edition:
                    movie = self.folder / "cases" / case_id / parent / language / "video.mp4"
                    if not row["plan"] or language not in editions or not movie.is_file() or not movie.stat().st_size:
                        raise ValueError("作り直す言語の再生できる完成版を選んでください。")
                    revision_base = parent
                elif lang and row["revision_base"]:
                    revision_base = row["revision_base"]
                    reason = row["reason"] or reason
                redirect_japanese = not revise_edition and not lang and (language == "ja" or
                                    (language == "both" and production_mode in (DIRECTED_FILM, CODEX_FILM)))
                if redirect_japanese and row["plan"] and "ja" in json.loads(row["langs"]):
                    original = json.loads(row["plan"])
                    comments = db.execute("""SELECT kind,reason,updated FROM reviews
                                            WHERE case_id=? AND run_id=? AND lang='ja' ORDER BY rowid""",
                                          (case_id, parent))
                    previous_japanese = {"runId": parent, "title": original["titles"]["ja"],
                                         "narrations": [s["ja"]["narration"] for s in original["scenes"] if "ja" in s],
                                         "reviews": [dict(comment) for comment in comments]}
                    if original.get("productionMode") == DIRECTED_FILM:
                        previous_japanese["direction"] = [{k: s[k] for k in (
                            "id", "picture", "medium", "sourceIds", "leadSeconds", "tailSeconds", "silentSeconds", "labels") if k in s}
                            for s in original["scenes"]]
                if language == "en" and not revise_edition and not (case[0] == "en" and "en" in json.loads(row["langs"])):
                    video = self.folder / "cases" / case_id / parent / "ja" / "video.mp4"
                    if not row["plan"] or "ja" not in editions or not video.is_file() or not video.stat().st_size:
                        raise ValueError("英語版の元にする、再生できる日本語の映像を選んでください。")
                if lang and production_mode == CODEX_FILM:
                    if row["status"] != "script_ready" or lang not in json.loads(row["langs"]):
                        raise ValueError("動画の改稿は、元の版を選んで新しい試行に追加指示を入力してください。")
                    plan = json.loads(row["plan"])
                    if not plan.get("authorDraft", {}).get(lang):
                        raise ValueError("編集できる台本を選んでください。")
                    plan["authorDraft"][lang] = required(data, "draftText", 24000)
                    model, langs, draft_edit = row["model"], json.loads(row["langs"]), True
                    finish_version = row["finish_prompt_version"]
                    short_version = row["short_prompt_version"]
                    manual_finish = bool(row["manual_finish"])
                    if lang == "ja" and "en" in langs:
                        plan["authorDraft"].pop("en", None)
                elif lang:
                    draft_edit = row["status"] == "script_ready"
                    parent_langs = json.loads(row["langs"])
                    if not row["plan"] or lang not in parent_langs or (not draft_edit and lang not in editions):
                        raise ValueError("修正できる言語の台本または映像を選んでください。")
                    langs = parent_langs if draft_edit else [lang]
                    draft_edit = draft_edit or script_first
                    plan = json.loads(row["plan"])
                    if plan.get("productionMode") == DIRECTED_FILM:
                        plan.setdefault("storyboardRunId", parent)
                    scene_id = required(data, "sceneId", 100)
                    scene = next((s for s in plan["scenes"] if s["id"] == scene_id), None)
                    if scene is None:
                        raise ValueError("場面が見つかりません。")
                    silent = scene.get("asset") == "authored" and not scene[lang]["narration"]
                    if silent:
                        if data.get("narration") != "" or lang != "ja":
                            raise ValueError("無言の場面は日本語版から秒数を編集できます。")
                        seconds = data.get("silentSeconds", scene["silentSeconds"])
                        if type(seconds) not in (float, int) or not 1 / 24 <= seconds <= 60:
                            raise ValueError("無言で見せる秒数を1フレームから60秒の間で指定してください。")
                        scene["silentSeconds"] = seconds
                        narration = ""
                    else:
                        narration = required(data, "narration", 800)
                    if lang == "ja":
                        from speech_reading import validate_readings
                        if "visualTiming" in data:
                            from editor import validate_visual_timing
                            timing = validate_visual_timing(data["visualTiming"])
                            old_timing = scene.get("visualTiming") or {}
                            if any(value != old_timing.get(key) for key, value in timing.items()):
                                scene["visualTiming"] = timing
                                plan.pop("editorialReview", None)
                        if narration != scene[lang]["narration"]:
                            plan.pop("editorialReview", None)
                            if plan.get("productionMode") == DIRECTED_FILM and "en" in langs:
                                # The changed line has no English counterpart until it is adapted.
                                # Keep other English lines, including any operator edits.
                                scene.pop("en", None)
                                adaptation = plan.pop("adaptation", {})
                                if adaptation.get("masterModel"):
                                    plan["model"] = adaptation["masterModel"]
                                script_first = True
                                draft_edit = False
                        if scene.get("asset") == "authored":
                            plan.pop("filmReview", None)
                            if "visualTiming" in data and not silent:
                                scene["leadSeconds"] = timing.get("beforeVoice") or 0
                                scene["tailSeconds"] = timing.get("afterVoice") or 0
                        entries = data.get("readings", scene[lang].get("readings", []))
                        scene[lang]["readings"] = validate_readings(narration, entries) if not silent else []
                    elif data.get("readings"):
                        raise ValueError("読み指定は日本語の場面で編集できます。")
                    scene[lang]["narration"] = narration
                    model = row["model"]
            if finish_version is not None:
                if production_mode != CODEX_FILM:
                    raise ValueError("自動仕上げは作者への直接依頼で使えます。")
                if not db.execute("SELECT 1 FROM finish_prompts WHERE version=?", (finish_version,)).fetchone():
                    raise ValueError("保存した仕上げ指示を選んでください。")
            if short_version is not None:
                if not source_short_language or not db.execute("SELECT 1 FROM short_prompts WHERE version=?", (short_version,)).fetchone():
                    raise ValueError("保存したショートの制作指示を選んでください。")
            elif source_short_language and not lang and not revise_edition and (language != "en" or source_short_language == "en"):
                short_version = db.execute("SELECT max(version) FROM short_prompts").fetchone()[0]
            run_id = uuid.uuid4().hex
            status, progress = ("script_ready", "修正版の台本を保存しました") if draft_edit else ("queued", "順番待ち")
            db.execute("""INSERT INTO runs(id,case_id,parent,model,langs,reason,status,progress,created,plan,script_first,
                                        previous_japanese,editorial_origin,production_mode,revision_base,
                                        finish_prompt_version,short_prompt_version,manual_finish,japanese_voice,active_seconds)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)""",
                       (run_id, case_id, parent, model, packed(langs), reason, status, progress,
                        now, packed(plan) if plan else None, int(script_first),
                        packed(previous_japanese) if previous_japanese else None, editorial_origin, production_mode,
                        revision_base, finish_version, short_version, int(manual_finish), japanese_voice if "ja" in langs else None))
            result = {"id": case_id, "runId": run_id}
            db.execute("INSERT INTO requests VALUES(?,?,?)", (key, digest, packed(result)))
            db.execute("UPDATE cases SET updated=? WHERE id=?", (now, case_id))
            activity = "script_saved" if draft_edit else "script_requested" if script_first else "generation_requested"
            case_activity.record(db, case_id, activity, langs[0] if len(langs) == 1 else "both")
        self.wake.set()
        return result

    def start_alternative(self, case_id, run_id, fingerprint):
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case_library.require_active(db, case_id)
            source = db.execute("SELECT * FROM runs WHERE case_id=? AND id=?", (case_id, run_id)).fetchone()
            if not source:
                raise KeyError(run_id)
            prior = db.execute("SELECT run_id FROM run_alternatives WHERE source_run=? AND fingerprint=?",
                               (run_id, fingerprint)).fetchone()
            if prior:
                return {"id": case_id, "runId": prior["run_id"]}
            folder = self.folder / "cases" / case_id / run_id
            report = material_research(folder) or {"rounds": []}
            proposal = available_alternative(folder, source, report)
            if not proposal or proposal["fingerprint"] != fingerprint:
                raise ValueError("現在の資料と編集判断で選択できる別案を、案件画面で確認してください。")
            if report.get("error"):
                raise ValueError(report["error"])
            rounds = [dict(r, inheritedFromRun=r.get("inheritedFromRun") or run_id) for r in report["rounds"]
                      if r.get("status") == "done" and r.get("sources")]
            new_run, now = uuid.uuid4().hex, clock()
            japanese_voice = db.execute("SELECT japanese_voice FROM cases WHERE id=?", (case_id,)).fetchone()[0]
            db.execute("""INSERT INTO runs(id,case_id,parent,model,langs,reason,status,progress,created,script_first,editorial_origin,
                                          production_mode,japanese_voice,active_seconds)
                          VALUES(?,?,?,?,?,'','queued','別案で生成待ち',?,?,?,?,?,0)""",
                       (new_run, case_id, run_id, source["model"], source["langs"], now, source["script_first"], new_run,
                        DIRECTED_FILM, japanese_voice))
            db.execute("INSERT INTO run_alternatives VALUES(?,?,?,?,?)",
                       (new_run, run_id, fingerprint, packed(proposal), packed({"inheritedFromRun": run_id, "rounds": rounds})))
            db.execute("UPDATE cases SET updated=? WHERE id=?", (now, case_id))
            case_activity.record(db, case_id, "alternative")
        self.wake.set()
        return {"id": case_id, "runId": new_run}

    def resume(self, case_id, run_id, material_leads=None):
        if material_leads is None:
            material_leads = []
        if not isinstance(material_leads, list) or len(material_leads) > 6:
            raise ValueError("調査の手がかりは1回につきURLを6件まで指定できます。")
        urls = [material_lead_url(value) for value in material_leads]
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case_library.require_active(db, case_id)
            row = db.execute("SELECT status,error FROM runs WHERE id=? AND case_id=?", (run_id, case_id)).fetchone()
            if not row:
                raise KeyError(run_id)
            if row["status"] == "done":
                raise ValueError("この試行は完了しています。")
            if urls:
                folder = self.folder / "cases" / case_id / run_id
                path = folder / "material-leads.json"
                saved = []
                if path.is_file():
                    stored = json.loads(path.read_text(encoding="utf-8"))
                    if (not isinstance(stored, dict) or not isinstance(stored.get("urls"), list)
                            or not all(isinstance(url, str) for url in stored["urls"])):
                        raise ValueError("この試行に保存された調査の手がかりを読み込めませんでした。")
                    saved = stored["urls"]
                merged = list(dict.fromkeys([*saved, *urls]))
                status = display_status(row["status"], row["error"])
                research = material_research(folder) if status == "failed" else None
                if not accepts_material_leads(status, row["error"], research):
                    if merged == saved and row["status"] in ("queued", "running"):
                        return
                    raise ValueError("調査の手がかりは資料待ち、または追加調査で停止した試行に添えられます。")
                if merged != saved:
                    folder.mkdir(parents=True, exist_ok=True)
                    _save_json(path, {"urls": merged})
            resumed = db.execute("""UPDATE runs SET status='queued',progress='再開待ち',error=NULL,pause_requested=0,
                        script_first=CASE WHEN status='script_ready' THEN 0 ELSE script_first END,
                        japanese_voice=CASE WHEN status='script_ready' AND EXISTS (
                            SELECT 1 FROM json_each(runs.langs) WHERE value='ja'
                        ) THEN (SELECT japanese_voice FROM cases WHERE id=runs.case_id) ELSE japanese_voice END
                        WHERE id=? AND status IN ('failed','interrupted','needs_revision','needs_material','script_ready')""", (run_id,))
            if resumed.rowcount:
                case_activity.record(db, case_id, "generation_requested" if row["status"] == "script_ready" else "resumed")
        self.wake.set()

    def pause(self, case_id, run):
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT status,pause_requested FROM runs WHERE id=? AND case_id=?", (run, case_id)).fetchone()
            if not row:
                raise KeyError(run)
            if row["status"] == "queued":
                db.execute("UPDATE runs SET status='interrupted',progress='待機中に中断しました' WHERE id=?", (run,))
                case_activity.record(db, case_id, "pause_requested")
            elif row["status"] == "running" and not row["pause_requested"]:
                db.execute("UPDATE runs SET pause_requested=1,progress='次の工程で中断します' WHERE id=?", (run,))
                case_activity.record(db, case_id, "pause_requested")

    def review(self, case_id, data, kind):
        lang, run, reason = required(data, "lang"), required(data, "runId"), required(data, "reason", 1200)
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            case_library.require_active(db, case_id)
            row = db.execute("SELECT editions FROM runs WHERE case_id=? AND id=?", (case_id, run)).fetchone()
            if not row or lang not in json.loads(row["editions"]):
                raise ValueError("完成した言語版を選んでください。")
            self._record_review(db, case_id, lang, run, reason, kind)

    @staticmethod
    def _record_review(db, case_id, lang, run, reason, kind):
        now = clock()
        if kind == "adopted":
            current = db.execute("SELECT run_id,reason FROM selections WHERE case_id=? AND lang=?",
                                 (case_id, lang)).fetchone()
            if current and (current["run_id"], current["reason"]) == (run, reason):
                return
            db.execute("INSERT OR REPLACE INTO selections VALUES(?,?,?,?,?)", (case_id, lang, run, reason, now))
        elif kind == "rework":
            db.execute("DELETE FROM selections WHERE case_id=? AND lang=? AND run_id=?", (case_id, lang, run))
        else:
            raise ValueError("確認結果が不正です。")
        db.execute("INSERT INTO reviews(case_id,lang,run_id,reason,updated,kind) VALUES(?,?,?,?,?,?)",
                   (case_id, lang, run, reason, now, kind))
        db.execute("UPDATE cases SET updated=? WHERE id=?", (now, case_id))
        case_activity.record(db, case_id, kind, lang)

    def case(self, case_id):
        if case_id == REFERENCE:
            return self.reference
        with self.db() as db:
            db.execute("BEGIN")
            row = db.execute("""SELECT c.*,m.idea_id,m.idea_title,m.number,m.total FROM cases c
                                LEFT JOIN idea_case_members m ON m.case_id=c.id WHERE c.id=?""", (case_id,)).fetchone()
            if not row or row["purge_state"] == "purged":
                raise KeyError(case_id)
            purge_impact = case_library.impact(self, db, case_id) if row["trashed_at"] else None
            blocked = run_history.blockers(db, case_id)
            runs = db.execute("""SELECT r.*,n.number,a.source_run,a.proposal,
                                 json_extract(r.plan,'$.model.usage') recorded_usage,
                                 json_extract(p.plan,'$.model.usage') parent_usage FROM runs r
                                 JOIN run_numbers n ON n.id=r.id LEFT JOIN runs p ON p.id=r.parent
                                 LEFT JOIN run_alternatives a ON r.editorial_origin=a.run_id
                                 WHERE r.case_id=? ORDER BY r.created DESC,r.rowid DESC""", (case_id,)).fetchall()
            trials = db.execute("""SELECT id,source_run,japanese_voice,status,created,progress,error,promoted,
                                          json_extract(result,'$.fittedCues') fitted_cues
                                   FROM voice_trials WHERE case_id=? ORDER BY created DESC,rowid DESC""", (case_id,)).fetchall()
            selections = db.execute("SELECT * FROM selections WHERE case_id=?", (case_id,)).fetchall()
            reviews = db.execute("SELECT * FROM reviews WHERE case_id=? ORDER BY rowid DESC", (case_id,)).fetchall()
        snap = json.loads(row["snapshot"])
        accepted = {s["lang"]: s["run_id"] for s in selections}
        judgments = {(s["run_id"], s["lang"]): s for s in reversed(reviews)}
        states, history = {}, []
        models, completed = dict.fromkeys(LANGS), []
        # Legacy cases also appear in the idea library under their first finished cut.
        # That generated label wasn't an idea selected for a later trial.
        idea_title = None if row["idea_id"] == "previous-" + case_id else row["idea_title"]
        started = {(r["source_run"], json.loads(r["proposal"])["fingerprint"]): r["id"]
                   for r in runs if r["editorial_origin"] == r["id"]}
        for run in runs:
            status = display_status(run["status"], run["error"])
            editions = json.loads(run["editions"])
            folder = self.folder / "cases" / case_id / run["id"]
            for lang, edition in editions.items():
                prefix = f"/media/{case_id}/{run['id']}/{lang}/"
                judgment = judgments.get((run["id"], lang))
                edition.update(video=prefix + "video.mp4", subtitles=prefix + "subtitles.srt",
                               accepted=accepted.get(lang) == run["id"],
                               reviewStatus=judgment["kind"] if judgment else None,
                               reviewReason=judgment["reason"] if judgment else None)
                if (self.folder / "cases" / case_id / run["id"] / lang / "contact-sheet.png").is_file():
                    edition["contactSheet"] = prefix + "contact-sheet.png"
            langs = json.loads(run["langs"])
            tokens, by_edition = saved_tokens(run, folder, langs)
            for lang in langs:
                selected = collect_edition_model(models, completed, accepted, run, lang, lang in editions)
                if lang in by_edition:
                    if selected:
                        models[lang].update(tokenUsage=by_edition[lang], runId=run["id"])
                    if lang in editions:
                        editions[lang]["tokenUsage"] = by_edition[lang]
                if lang in editions:
                    timing = generation_timing(run, folder / lang / "video.mp4", row["updated"])
                    if timing:
                        editions[lang]["timing"] = timing
                        if selected:
                            models[lang]["timing"] = timing
                rework = editions.get(lang, {}).get("reviewStatus") == "rework"
                states.setdefault(lang, edition_state(status, lang in editions, accepted.get(lang) == run["id"], rework))
            research = material_research(folder)
            takes_leads = accepts_material_leads(status, run["error"], research)
            excerpts = {(s["url"], s["excerpt"]) for r in (research or {}).get("rounds", []) if r.get("status") == "done"
                        for s in r.get("sources", []) if isinstance(s.get("url"), str) and isinstance(s.get("excerpt"), str)}
            recover_saved = status == "failed" and takes_leads and run["production_mode"] == DIRECTED_FILM and bool(excerpts) and not run["plan"]
            proposal = available_alternative(folder, run, research)
            if proposal:
                proposal["startedRunId"] = started.get((run["id"], proposal["fingerprint"]))
            chosen = json.loads(run["proposal"]) if run["proposal"] else None
            item = dict(id=run["id"], attempt=run["number"],
                        parent=run["parent"], status=status, model=run["model"],
                        productionMode=run["production_mode"],
                        reason=run["reason"], progress=run["progress"], created=run["created"],
                        langs=langs, error=run["error"], editions=editions,
                        materialResearch=research, canAddMaterialLeads=takes_leads, resumeWithSavedSources=recover_saved,
                        savedExcerptCount=len(excerpts),
                        editorialAlternative=proposal, chosenAlternative={**chosen, "sourceRunId": run["source_run"]} if chosen else None,
                        plan=json.loads(run["plan"]) if run["plan"] else None)
            if run["revision_base"]:
                item["revisionBase"] = run["revision_base"]
            if run["finish_prompt_version"] is not None:
                item["finishPromptVersion"] = run["finish_prompt_version"]
            if run["short_prompt_version"] is not None:
                item["shortPromptVersion"] = run["short_prompt_version"]
            if run["is_finish"]:
                item["finishSource"] = run["parent"]
            if run["manual_finish"]:
                item["manualFinish"] = True
            if run["japanese_voice"] and (status != "script_ready"):
                item["japaneseVoice"] = json.loads(run["japanese_voice"])
            if tokens:
                item["tokenUsage"] = tokens
            if run["production_mode"] == CODEX_FILM:
                item["authorCommissions"] = [
                    {"lang": lang, "stage": stage} for lang in langs for stage in ("draft", "film")
                    if (folder / "author" / f"{lang}-{stage}-commission.json").is_file()]
            if status in CUT_STATUSES and run["production_mode"] == DIRECTED_FILM and "ja" in langs:
                if status == "script_ready":
                    available = previewable_draft(item["plan"])
                else:
                    available = (folder / "film-cut.json").is_file() or ((folder / "editor-input.json").is_file() and
                                any((folder / "editor-stages").glob("edit-review-*.json")))
                if available:
                    item["cutAvailable"] = True
            if item["plan"] and item["plan"].get("productionMode") == DIRECTED_FILM:
                for scene in item["plan"]["scenes"]:
                    scene.pop("art", None)
                board_run = item["plan"].get("storyboardRunId", run["id"])
                if (folder.parent / board_run / "storyboard.jpg").is_file():
                    item["storyboard"] = f"/media/{case_id}/{board_run}/ja/storyboard.jpg"
            item["stopReport"] = stop_report(item, folder, snap["title"], idea_title, row["brief"])
            history.append(item)
        title = next((r["plan"]["titles"]["ja"] for r in reversed(history)
                      if (r["plan"] or {}).get("titles", {}).get("ja") and not r["chosenAlternative"]),
                     row["idea_title"] or row["title"])
        if snap.get("shortSource"):
            audio = snap["shortSource"]["language"]
            title = next((r["plan"]["titles"][audio] for r in reversed(history)
                          if (r["plan"] or {}).get("titles", {}).get(audio)), snap["shortSource"]["title"])
        for lang in LANGS:
            states.setdefault(lang, "未生成")
        ready = [lang for lang in LANGS if lang in completed]
        return dict(id=case_id, title=title, shortSource=snap.get("shortSource"), themeTitle=snap["title"], brief=row["brief"], themeId=snap["themeId"],
                    revision=snap["revision"], ideaId=row["idea_id"], ideaCaseNumber=row["number"], ideaCaseCount=row["total"],
                    themeUrl=theme_url(snap["themeId"], snap["revision"]), created=row["created"], updated=row["updated"], reference=False,
                    editionRevision=True, manualFinishAvailable=True, discardBlockers=blocked,
                    japaneseVoice=json.loads(row["japanese_voice"]) if row["japanese_voice"] else None,
                    voiceTrials=[dict(id=t["id"], sourceRunId=t["source_run"], status=t["status"], created=t["created"],
                                      progress=t["progress"], error=t["error"], promoted=t["promoted"], fittedCues=t["fitted_cues"],
                                      japaneseVoice=json.loads(t["japanese_voice"]) if t["japanese_voice"] else None,
                                      video=f"/media/{case_id}/voice-trials/{t['id']}.mp4" if t["status"] == "done" else None)
                                 for t in trials],
                    models=models,
                    rating=row["rating"], trashedAt=row["trashed_at"], purgeState=row["purge_state"], purgeImpact=purge_impact,
                    thumbnail=f"/api/cases/{case_id}/thumbnail" if ready else None, completedLangs=ready,
                    states=states, accepted=accepted, reviews=[dict(s) for s in reviews], runs=history)

    def list_theme_video_checks(self):
        checks = {}
        with self.db() as db:
            for row in db.execute("SELECT theme_id,stage FROM theme_video_checks ORDER BY theme_id,stage"):
                checks.setdefault(row["theme_id"], []).append(row["stage"])
        return checks

    def set_theme_video_check(self, theme_id, stage, checked):
        if not isinstance(theme_id, str) or not re.fullmatch(r"theme:[\w.-]{1,160}", theme_id):
            raise ValueError("公開テーマのIDを確認してください。")
        if type(stage) is not int or stage not in (1, 2, 3) or type(checked) is not bool:
            raise ValueError("工程とチェック状態を指定してください。")
        with self.db() as db:
            if checked:
                db.execute("INSERT INTO theme_video_checks(theme_id,stage) VALUES(?,?) ON CONFLICT DO NOTHING",
                           (theme_id, stage))
            else:
                db.execute("DELETE FROM theme_video_checks WHERE theme_id=? AND stage=?", (theme_id, stage))
        return {"themeId": theme_id, "stage": stage, "checked": checked}

    def list_cases(self, *, trashed=False):
        with self.db() as db:
            db.execute("BEGIN")
            rows = db.execute("""SELECT c.id,c.brief,c.created,c.updated,c.rating,c.trashed_at trashedAt,c.purge_state purgeState,
                json_extract(c.snapshot,'$.shortSource.title') shortSourceTitle,
                json_extract(c.snapshot,'$.themeId') themeId,json_extract(c.snapshot,'$.revision') revision,
                c.title themeTitle,coalesce((SELECT json_extract(r.plan,'$.titles.' || coalesce(
                    json_extract(c.snapshot,'$.shortSource.language'),'ja')) FROM runs r
                WHERE r.case_id=c.id AND r.plan IS NOT NULL AND r.editorial_origin IS NULL
                ORDER BY r.created,r.rowid LIMIT 1),json_extract(c.snapshot,'$.shortSource.title'),m.idea_title,c.title) title,
                m.idea_id ideaId,m.number ideaCaseNumber,m.total ideaCaseCount FROM cases c
                LEFT JOIN idea_case_members m ON m.case_id=c.id
                WHERE (c.trashed_at IS NOT NULL)=? AND coalesce(c.purge_state,'')<>'purged'
                ORDER BY c.created DESC,c.rowid DESC""", (trashed,)).fetchall()
            items = {r["id"]: {**dict(r), "reference": False, "states": {}, "accepted": {},
                               "models": dict.fromkeys(LANGS), "completedLangs": [], "activeRuns": []} for r in rows}
            recorded = set()
            for activity in db.execute("SELECT case_id,occurred,kind,lang FROM case_list_activity"):
                item = items.get(activity["case_id"])
                if item is not None:
                    case_activity.candidate(item, activity["occurred"], activity["kind"], activity["lang"])
                    recorded.add(activity["case_id"])
            for item in items.values():
                if item["id"] not in recorded:
                    case_activity.candidate(item, case_activity.timestamp(item["created"]), "created")
                    case_activity.candidate(item, case_activity.timestamp(item["trashedAt"]), "trashed")
            for s in db.execute("SELECT case_id,lang,run_id FROM selections"):
                if s["case_id"] in items:
                    items[s["case_id"]]["accepted"][s["lang"]] = s["run_id"]
            verdicts = {}
            for r in db.execute("SELECT case_id,run_id,lang,kind,updated FROM reviews ORDER BY rowid"):
                verdicts[r["run_id"], r["lang"]] = r["kind"]
                if r["case_id"] in items and r["case_id"] not in recorded:
                    case_activity.candidate(items[r["case_id"]], case_activity.timestamp(r["updated"]), r["kind"], r["lang"])
            # Listing cases should not deserialize every plan, timing table and fixed source package.
            runs = db.execute("""SELECT r.id,r.case_id,r.model,r.created,r.active_seconds,r.status,r.progress,r.error,r.langs,
                                 r.script_first,r.production_mode,json_type(r.editions,'$.ja') ja,
                                 json_type(r.editions,'$.en') en,
                                 json_extract(r.plan,'$.model.usage') recorded_usage,
                                 json_extract(p.plan,'$.model.usage') parent_usage
                                 FROM runs r LEFT JOIN runs p ON p.id=r.parent ORDER BY r.created DESC,r.rowid DESC""")
            for r in runs:
                item = items.get(r["case_id"])
                if item is None:
                    continue
                langs = json.loads(r["langs"])
                if r["status"] in ("queued", "running"):
                    item["activeRuns"].append(dict(id=r["id"], status=r["status"], langs=langs, progress=r["progress"],
                                                   scriptFirst=bool(r["script_first"])))
                folder = self.folder / "cases" / r["case_id"] / r["id"]
                by_edition = None
                legacy = r["case_id"] not in recorded
                if legacy:
                    run_time = case_activity.timestamp(r["created"])
                    kind = "script_requested" if r["script_first"] else "generation_requested"
                    case_activity.candidate(item, run_time, kind, langs[0] if len(langs) == 1 else "both")
                for lang in langs:
                    if legacy and r[lang] and run_time:
                        case_activity.legacy_edition(item, folder / lang / "video.mp4", run_time, lang)
                    selected = collect_edition_model(item["models"], item["completedLangs"], item["accepted"], r, lang, bool(r[lang]))
                    if selected:
                        if by_edition is None:
                            _, by_edition = saved_tokens(r, folder, langs)
                        if lang in by_edition:
                            item["models"][lang].update(tokenUsage=by_edition[lang], runId=r["id"])
                    if selected and r[lang]:
                        movie = folder / lang / "video.mp4"
                        timing = generation_timing(r, movie, item["updated"])
                        if timing:
                            item["models"][lang]["timing"] = timing
                    rework = verdicts.get((r["id"], lang)) == "rework"
                    status = display_status(r["status"], r["error"])
                    item["states"].setdefault(lang, edition_state(status, bool(r[lang]), item["accepted"].get(lang) == r["id"], rework))
            for item in items.values():
                item.pop("_activity_time", None)
                item["completedLangs"] = [lang for lang in LANGS if lang in item["completedLangs"]]
                item["thumbnail"] = f"/api/cases/{item['id']}/thumbnail" if item["completedLangs"] else None
                for lang in LANGS:
                    item["states"].setdefault(lang, "未生成")
        result = list(items.values())
        if not trashed:
            result.append({k: v for k, v in self.reference.items() if k != "runs"})
        return result

    def update_case_library(self, case_id, data):
        with self.library_file_lock:
            return case_library.update(self, case_id, data, clock())

    def discard_run(self, case_id, run):
        return run_history.discard(self, case_id, run, clock())

    def _preview_edition(self, case_id):
        if case_id == REFERENCE:
            movie = self.media(case_id, "reference", "ja", "video.mp4")
            if movie.is_file() and movie.stat().st_size:
                return "reference", "ja", self.reference["title"], movie, None
            return None
        with self.db() as db:
            item = case_library.state(db, case_id)
            if item["purgeState"]:
                return None
            rows = db.execute("""SELECT r.id,r.created,r.active_seconds,c.updated,e.key lang,coalesce(json_extract(r.plan,'$.titles.'||e.key),c.title) title
                                 FROM cases c JOIN runs r ON r.case_id=c.id JOIN json_each(r.editions) e
                                 LEFT JOIN selections s ON s.case_id=c.id AND s.run_id=r.id AND s.lang=e.key
                                 WHERE c.id=? AND e.key IN ('ja','en') ORDER BY s.updated IS NULL,
                                 s.updated DESC,r.created DESC,r.rowid DESC,(e.key='ja') DESC""", (case_id,)).fetchall()
        for row in rows:
            if not re.fullmatch("[a-f0-9]{32}", row["id"]):
                continue
            movie = self.folder / "cases" / case_id / row["id"] / row["lang"] / "video.mp4"
            if movie.is_file() and plain_path(self.folder, movie).stat().st_size:
                return row["id"], row["lang"], row["title"], movie, generation_timing(row, movie, row["updated"])
        return None

    def case_thumbnail(self, case_id):
        with self.library_file_lock:
            edition = self._preview_edition(case_id)
            if not edition:
                return None
            movie = edition[3]
            if case_id == REFERENCE:
                return case_library.poster(self.folder, self.folder, movie)
            return case_library.poster(self.folder, movie.parent, movie, movie.parent / "contact-sheet.png")

    def edition_thumbnail(self, case_id, run, lang):
        with self.library_file_lock:
            movie = plain_path(self.folder, self.media(case_id, run, lang, "video.mp4"))
            return case_library.poster(self.folder, movie.parent, movie, movie.parent / "contact-sheet.png")

    def case_preview(self, case_id):
        with self.library_file_lock:
            edition = self._preview_edition(case_id)
            if not edition:
                return None
            run, lang, title, _, timing = edition
            result = {"video": f"/media/{case_id}/{run}/{lang}/video.mp4", "runId": run, "language": lang, "title": title}
            if timing:
                result["timing"] = timing
            if case_id != REFERENCE:
                with self.db() as db:
                    row = db.execute("""SELECT r.model,r.production_mode,r.langs,
                                       json_extract(r.plan,'$.model.usage') recorded_usage,
                                       json_extract(p.plan,'$.model.usage') parent_usage
                                       FROM runs r LEFT JOIN runs p ON p.id=r.parent WHERE r.id=?""", (run,)).fetchone()
                if row:
                    folder = self.folder / "cases" / case_id / run
                    _, by_edition = saved_tokens(row, folder, json.loads(row["langs"]))
                    if lang in by_edition:
                        result["tokenUsage"] = by_edition[lang]
            return result

    def progress(self, run, message):
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT pause_requested FROM runs WHERE id=?", (run,)).fetchone()[0]:
                raise Paused()
            db.execute("UPDATE runs SET progress=? WHERE id=?", (str(message)[:300], run))

    def _short_material(self, origin):
        case_id, run, lang = origin["caseId"], origin["runId"], origin["language"]
        movie = self.media(case_id, run, lang, "video.mp4")
        subtitles = self.media(case_id, run, lang, "subtitles.srt")
        if not movie.is_file() or not subtitles.is_file():
            raise FileNotFoundError("ショートの元作品または字幕を開けません。")
        if case_id == REFERENCE:
            return movie, subtitles, self.reference["runs"][0]["plan"], PILOT / "figures"
        with self.db() as db:
            source = db.execute("SELECT plan FROM runs WHERE id=? AND case_id=?", (run, case_id)).fetchone()
        if not source or not source["plan"]:
            raise KeyError(run)
        return movie, subtitles, json.loads(source["plan"]), movie.parent.parent / "author" / lang / "project"

    def _produce_codex(self, row, folder, snap, produce):
        run, case_id = row["id"], row["case_id"]
        langs, editions = json.loads(row["langs"]), json.loads(row["editions"])
        plan = json.loads(row["plan"]) if row["plan"] else None
        draft = bool(row["script_first"])
        use_finish_prompt = row["is_finish"] or row["manual_finish"]
        brief = row["brief"]
        if row["proposal"]:
            choice = json.loads(row["proposal"])
            brief = "仮題　" + choice["title"] + "\n" + choice["brief"]
            snap = _supplement(snap, json.loads(row["research"])["rounds"])
        if row["reason"]:
            emphasis = "仕上げ前の制作で重視した点" if row["is_finish"] else "今回の試行で重視する点"
            brief += "\n" + emphasis + "\n" + row["reason"]
        if row["previous_japanese"]:
            snap["previousJapanese"] = json.loads(row["previous_japanese"])
        revision_base = row["revision_base"]
        parent_folder, parent_plan = None, None
        parent_has_japanese = False
        if row["parent"]:
            source_id = revision_base or row["parent"]
            if not revision_base and langs == ["en"] and (plan or {}).get("japaneseMasterRunId"):
                # English draft edits keep the Japanese film originally chosen in the desk.
                source_id = plan["japaneseMasterRunId"]
            with self.db() as db:
                source = db.execute("SELECT plan,editions FROM runs WHERE id=? AND case_id=?",
                                    (source_id, case_id)).fetchone()
            if source and source["plan"]:
                parent_folder = folder.parent / source_id
                parent_plan = json.loads(source["plan"])
                parent_has_japanese = "ja" in json.loads(source["editions"])
            if not row["proposal"]:
                report = material_research(folder.parent / source_id) or {}
                snap = _supplement(snap, report.get("rounds", []))
        def progress(note):
            self.progress(run, note)

        for lang in langs:
            if lang in editions or (draft and (plan or {}).get("authorDraft", {}).get(lang)):
                continue
            label = "日本語" if lang == "ja" else "英語"
            progress("作者が" + label + ("の台本を執筆中" if draft
                                       else "の映像を仕上げ中" if use_finish_prompt else "の映像を制作中"))
            source_folder, source_plan = parent_folder, parent_plan
            if not revision_base and lang == "en" and "ja" in langs:
                source_folder, source_plan = folder, plan
            request = dict(snap)
            if lang == "ja" and row["japanese_voice"]:
                request["japaneseVoice"] = json.loads(row["japanese_voice"])
            if row["short_prompt"] is not None:
                request["shortPrompt"] = row["short_prompt"]
            if revision_base:
                if not source_folder or not (source_folder / lang / "video.mp4").is_file():
                    raise ValueError("作り直しの元に選んだ完成版を開けません。")
                request["editionWork"] = {"kind": "revision", "runId": revision_base, "language": lang,
                                          "title": source_plan.get("titles", {}).get(lang)}
                if use_finish_prompt:
                    request["editionWork"]["finishPrompt"] = row["finish_prompt"]
                    sources = [*request.get("sources", []), *source_plan.get("sources", [])]
                    request["sources"] = list({source["id"]: source for source in sources}.values())
            elif lang == "en" and (source_folder == folder or parent_has_japanese):
                request["editionWork"] = {"kind": "adaptation", "runId": source_folder.name, "language": "ja",
                                          "title": (source_plan or {}).get("titles", {}).get("ja")}
            extra = {}
            original = snap.get("shortSource")
            if original:
                try:
                    extra["original_material"] = self._short_material(original)
                except (KeyError, FileNotFoundError):
                    if not request.get("editionWork"):
                        raise
            plan = produce(request, brief, row["model"], folder, lang, draft=draft, plan=plan,
                           parent_folder=source_folder, parent_plan=source_plan, progress=progress, **extra)
            if langs == ["en"]:
                if request.get("editionWork", {}).get("kind") == "adaptation":
                    plan["japaneseMasterRunId"] = source_folder.name
                elif use_finish_prompt and source_plan.get("japaneseMasterRunId"):
                    plan["japaneseMasterRunId"] = source_plan["japaneseMasterRunId"]
                elif parent_has_japanese and not plan.get("japaneseMasterRunId"):
                    plan["japaneseMasterRunId"] = parent_folder.name
            if draft:
                if not (plan or {}).get("authorDraft", {}).get(lang):
                    raise ValueError("確認用の台本を読み込めませんでした。")
            else:
                output = folder / lang
                video = output / "video.mp4"
                if not video.is_file() or not video.stat().st_size or not (output / "subtitles.srt").is_file():
                    raise ValueError("映像または字幕の書き出しを確認できませんでした。")
                timings = json.loads((output / "timings.json").read_text(encoding="utf-8"))
                editions[lang] = {"timings": timings}
                youtube_tags = plan.pop("youtubeTags", None)
                if youtube_tags:
                    editions[lang]["youtubeTags"] = youtube_tags
            with self.db() as db:
                db.execute("UPDATE runs SET plan=?,editions=? WHERE id=?", (packed(plan), packed(editions), run))
                case_activity.record(db, case_id, "script_saved" if draft else "edition_ready", lang)
        status, note = ("script_ready", "台本を確認できます") if draft else ("done", "書き出し完了")
        queue_finish = not draft and row["finish_prompt_version"] is not None and not use_finish_prompt
        now = clock()
        with self.db() as db:
            db.execute("UPDATE runs SET status=?,progress=?,error=NULL,pause_requested=0 WHERE id=?", (status, note, run))
            if queue_finish:
                # Commit the completed source and its follow-up together. The unique index
                # protects against an accidental replay creating a second follow-up.
                db.execute("""INSERT INTO runs(id,case_id,parent,model,langs,reason,status,progress,created,
                                               editorial_origin,production_mode,revision_base,finish_prompt_version,is_finish,japanese_voice,active_seconds)
                              VALUES(?,?,?,?,?,?,'queued','仕上げの順番待ち',?,?,?,?,?,1,?,0)
                              ON CONFLICT(parent) WHERE is_finish=1 DO NOTHING""",
                           (uuid.uuid4().hex, case_id, run, row["model"], row["langs"], row["reason"], now,
                            row["editorial_origin"], CODEX_FILM, run, row["finish_prompt_version"], row["japanese_voice"]))
            db.execute("UPDATE cases SET updated=? WHERE id=?", (now, case_id))
        if queue_finish:
            self.wake.set()

    def process_next(self, generate, render, *, produce=None):
        with self.claim_db() as db:
            if db is None:
                return False
            row = db.execute("""SELECT r.*,c.snapshot,c.brief,a.proposal,a.research,i.idea_id AS selected_idea_id,
                                   f.text AS finish_prompt,s.text AS short_prompt
                            FROM runs r JOIN cases c ON r.case_id=c.id
                            LEFT JOIN idea_cases i ON i.case_id=c.id
                            LEFT JOIN run_alternatives a ON r.editorial_origin=a.run_id
                            LEFT JOIN finish_prompts f ON r.finish_prompt_version=f.version
                            LEFT JOIN short_prompts s ON r.short_prompt_version=s.version
                            WHERE r.status='queued' AND c.trashed_at IS NULL
                              AND NOT EXISTS (SELECT 1 FROM runs active
                                              WHERE active.case_id=r.case_id AND active.status='running')
                            ORDER BY r.is_finish,r.created,r.rowid LIMIT 1""").fetchone()
            if not row:
                return False
            run, case_id = row["id"], row["case_id"]
            db.execute("UPDATE runs SET status='running',progress='固定資料と台本を確認中' WHERE id=?", (run,))
        started = monotonic() if row["active_seconds"] is not None and not row["script_first"] else None
        try:
            folder = self.folder / "cases" / case_id / run
            folder.mkdir(parents=True, exist_ok=True)
            snap = json.loads(row["snapshot"])
            if row["production_mode"] in (DIRECTED_FILM, CODEX_FILM):
                snap["productionMode"] = row["production_mode"]
                snap["selectedVideoIdea"] = bool(row["selected_idea_id"] and not row["proposal"])
            if row["production_mode"] == CODEX_FILM:
                if produce is None:
                    from direct_production import produce
                self._produce_codex(row, folder, snap, produce)
                return True
            langs = json.loads(row["langs"])
            plan = json.loads(row["plan"]) if row["plan"] else None
            adapt_edit = (plan and plan.get("productionMode") == DIRECTED_FILM and "en" in langs
                          and any("en" not in scene for scene in plan["scenes"]))
            if not plan or adapt_edit:
                brief = row["brief"]
                if row["proposal"]:
                    choice = json.loads(row["proposal"])
                    brief = "仮題　" + choice["title"] + "\n" + choice["brief"]
                    report_path = folder / "material-research.json"
                    inherited = json.loads(row["research"])
                    if inherited["rounds"] and not report_path.exists():
                        _save_json(report_path, inherited)
                if row["reason"]:
                    brief += "\n今回の試行で重視する点\n" + row["reason"]
                options = {"progress": lambda message: self.progress(run, message)}
                message = "固定資料から日英の脚本を生成中"
                if row["previous_japanese"]:
                    options["previous_japanese"] = json.loads(row["previous_japanese"])
                if adapt_edit:
                    options.update(language="en", master_plan=plan)
                    message = "修正した日本語の台詞に合わせて英語の台本を更新中"
                elif langs == ["ja"]:
                    options["language"] = "ja"
                    message = "固定資料から日本語の脚本を生成中"
                elif langs == ["en"]:
                    with self.db() as db:
                        master = db.execute("SELECT plan FROM runs WHERE id=? AND case_id=?",
                                            (row["parent"], case_id)).fetchone()
                    options.update(language="en", master_plan=json.loads(master["plan"]))
                    message = "選んだ日本語版をもとに英語の脚本を生成中"
                self.progress(run, message)
                generated = generate(snap, brief, row["model"], folder, **options)
                if adapt_edit:
                    generated["titles"]["en"] = plan["titles"]["en"]
                    for source, target in zip(plan["scenes"], generated["scenes"]):
                        if "en" in source:
                            target["en"] = source["en"]
                        if source.get("labels"):
                            target["labels"] = source["labels"]
                plan = generated
                if langs == ["en"]:
                    plan["japaneseMasterRunId"] = row["parent"]
                with self.db() as db:
                    if row["script_first"]:
                        note = "英語の台本を確認できます" if langs == ["en"] else "台本と日本語の読みを確認できます"
                        db.execute("""UPDATE runs SET plan=?,status='script_ready',progress=?,pause_requested=0
                                   WHERE id=?""", (packed(plan), note, run))
                        db.execute("UPDATE cases SET updated=? WHERE id=?", (clock(), case_id))
                        case_activity.record(db, case_id, "script_saved", langs[0] if len(langs) == 1 else "both")
                        return True
                    db.execute("UPDATE runs SET plan=? WHERE id=?", (packed(plan), run))
            editions = json.loads(row["editions"])
            for lang in langs:
                if lang in editions:
                    continue
                self.progress(run, "日本語版を準備中" if lang == "ja" else "英語版を準備中")
                output = folder / lang
                output.mkdir(exist_ok=True)
                edition_plan = plan
                if lang == "ja" and row["japanese_voice"]:
                    edition_plan = {**plan, "japaneseVoice": json.loads(row["japanese_voice"])}
                render(edition_plan, lang, output, progress=lambda message: self.progress(run, message))
                timings = json.loads((output / "timings.json").read_text(encoding="utf-8"))
                captions = output / "subtitles.srt"
                silent = plan.get("productionMode") == DIRECTED_FILM and all(
                    not scene[lang]["narration"] for scene in plan["scenes"])
                if (not (output / "video.mp4").is_file() or not (output / "video.mp4").stat().st_size
                        or not captions.is_file() or (not silent and not captions.stat().st_size)):
                    raise ValueError("映像または字幕の書き出しを確認できませんでした。")
                editions[lang] = {"timings": timings}
                with self.db() as db:
                    db.execute("UPDATE runs SET editions=? WHERE id=?", (packed(editions), run))
                    case_activity.record(db, case_id, "edition_ready", lang)
            status, msg, error = "done", "書き出し完了", None
        except Paused:
            status, msg, error = "interrupted", "保存した工程から再開できます", None
        except RevisionNeeded as exc:
            status, msg, error = "needs_revision", "直近の稿と指摘から改稿を再開できます", str(exc)[:1200]
        except MaterialRequired as exc:
            status, msg, error = "needs_material", "追加調査して同じ試行を再開できます", str(exc)[:1200]
        except Exception as exc:
            status, msg, error = "failed", "工程を確認して再開できます", str(exc)[:1200] or type(exc).__name__
        finally:
            if started is not None:
                elapsed = monotonic() - started
                with self.db() as db:
                    db.execute("UPDATE runs SET active_seconds=active_seconds+? WHERE id=?", (elapsed, run))
        with self.db() as db:
            db.execute("UPDATE runs SET status=?,progress=?,error=? WHERE id=?", (status, msg, error, run))
            db.execute("UPDATE cases SET updated=? WHERE id=?", (clock(), case_id))
        return True

    def _cut_run(self, case_id, run, *, paused):
        if not all(re.fullmatch("[a-f0-9]{32}", value) for value in (case_id, run)):
            raise KeyError(run)
        with self.db() as db:
            row = db.execute("""SELECT status,error,production_mode,langs,CASE WHEN ? AND status='script_ready' THEN plan END AS draft
                              FROM runs WHERE case_id=? AND id=? AND EXISTS
                              (SELECT 1 FROM cases WHERE id=runs.case_id AND purge_state IS NULL)""",
                             (paused, case_id, run)).fetchone()
        if not row or row["production_mode"] != DIRECTED_FILM or "ja" not in json.loads(row["langs"]):
            raise KeyError(run)
        if paused and display_status(row["status"], row["error"]) not in CUT_STATUSES:
            raise ValueError("この試行の状態が変わりました。制作状況を確認してください。")
        return self.folder / "cases" / case_id / run, row

    def _reviewed_cut(self, folder):
        from film_checkpoint import FILE, read_saved_cut
        from writer_feedback import request_digest
        # Reading a legacy cut verifies the actual drawings for all scenes. Keep the
        # most recent explicit request so trying several excerpts only verifies it once.
        native = folder / FILE
        files = [native] if native.is_file() else [folder / "editor-input.json", folder / "editor-stages"]
        def signature():
            return tuple((str(path), path.stat().st_mtime_ns) for path in files)
        if not all(path.exists() for path in files):
            raise ValueError("この試行には試写できる保存稿がまだありません。")
        with self.cut_lock:
            key = signature()
            if self.last_cut and self.last_cut[0] == key:
                return self.last_cut[1:]
            cut = read_saved_cut(folder)
            if not cut or not cut["plan"].get("scenes"):
                raise ValueError("この試行で場面と試写指摘を照合できる保存稿が見つかりません。")
            if signature() != key or (native not in files and native.is_file()):
                raise ValueError("保存稿が更新されました。場面一覧を開き直してください。")
            digest = request_digest([cut["plan"], cut["review"]])
            self.last_cut = (key, digest, cut)
            return digest, cut

    def _saved_cut(self, case_id, run):
        from writer_feedback import request_digest
        folder, row = self._cut_run(case_id, run, paused=True)
        if row["status"] == "script_ready":
            # A manual edit creates an independent run, including the full artwork, before creating its folder.
            plan = json.loads(row["draft"]) if row["draft"] else None
            if not previewable_draft(plan):
                raise ValueError("この版には試写できる原画と台本が揃っていません。")
            return folder, request_digest([run, plan]), {"plan": plan, "review": {} if plan.get("filmReview") else None}
        digest, cut = self._reviewed_cut(folder)
        return folder, digest, cut

    def cut_index(self, case_id, run):
        _, digest, cut = self._saved_cut(case_id, run)
        repairs = {r["sceneId"]: r["reason"] for r in (cut["review"] or {}).get("repairs", [])}
        scenes = [{"id": s["id"], "heading": s["ja"]["heading"], "narration": s["ja"]["narration"],
                   "issue": repairs.get(s["id"], "")} for s in cut["plan"]["scenes"]]
        return {"cutId": digest, "reviewed": cut["review"] is not None, "title": cut["plan"]["titles"]["ja"], "scenes": scenes}

    def cut_excerpt(self, case_id, run, data):
        with self.library_file_lock:
            with self.db() as db:
                case_library.require_active(db, case_id)
            return self._cut_excerpt(case_id, run, data)

    def _cut_excerpt(self, case_id, run, data):
        from film_preview import render_excerpt
        folder, digest, cut = self._saved_cut(case_id, run)
        if required(data, "cutId", 64) != digest:
            raise ValueError("保存稿が更新されました。場面一覧を開き直してください。")
        scene_id = required(data, "sceneId", 50)
        scenes = cut["plan"]["scenes"]
        index = next((i for i, scene in enumerate(scenes) if scene["id"] == scene_id), None)
        if index is None:
            raise ValueError("この保存稿にある場面を選んでください。")
        clip = render_excerpt(folder, cut["plan"], index)
        return {"sceneId": scene_id, "video": f"/media/{case_id}/{run}/cut-previews/{clip.name}"}

    def cut_media(self, case_id, run, name):
        if not re.fullmatch(r"[a-f0-9]{64}\.mp4", name):
            raise KeyError(name)
        folder, _ = self._cut_run(case_id, run, paused=False)
        return folder / "cut-previews" / name

    def author_commission(self, case_id, run, lang, stage):
        from author_files import read_text
        if lang not in LANGS or stage not in ("draft", "film") or not all(
                re.fullmatch("[0-9a-f]{32}", key) for key in (case_id, run)):
            raise KeyError(run)
        with self.db() as db:
            row = db.execute("""SELECT langs FROM runs WHERE case_id=? AND id=? AND production_mode=? AND EXISTS
                                (SELECT 1 FROM cases WHERE id=runs.case_id AND purge_state IS NULL)""",
                             (case_id, run, CODEX_FILM)).fetchone()
        if not row or lang not in json.loads(row["langs"]):
            raise KeyError(run)
        folder = self.folder / "cases" / case_id / run
        record = json.loads(read_text(folder, folder / "author" / f"{lang}-{stage}-commission.json", 4 * 1024 * 1024))
        return {key: record[key] for key in ("model", "effort", "identity", "request", "brief", "prompt") if key in record}

    def media(self, case_id, run, lang, name):
        if lang not in LANGS or name not in ("video.mp4", "subtitles.srt", "contact-sheet.png", "storyboard.jpg", "captioned.mp4"):
            raise KeyError(name)
        if case_id == REFERENCE and run == "reference":
            if name not in ("video.mp4", "subtitles.srt"):
                raise KeyError(name)
            if name == "video.mp4":
                return PILOT / ("walkman-pilot.mp4" if lang == "ja" else "walkman-pilot.en.mp4")
            return PILOT / f"walkman.{lang}.srt"
        if not re.fullmatch("[a-f0-9]{32}", case_id) or not re.fullmatch("[a-f0-9]{32}", run):
            raise KeyError(run)
        with self.db() as db:
            row = db.execute("""SELECT editions,plan IS NOT NULL AS planned FROM runs WHERE case_id=? AND id=?
                                AND EXISTS (SELECT 1 FROM cases WHERE id=runs.case_id AND purge_state IS NULL)""",
                             (case_id, run)).fetchone()
        if name == "storyboard.jpg":
            path = self.folder / "cases" / case_id / run / name
            if row and row["planned"] and lang == "ja" and path.is_file():
                return path
            raise KeyError(name)
        if not row or lang not in json.loads(row["editions"]):
            raise KeyError(lang)
        return self.folder / "cases" / case_id / run / lang / name
