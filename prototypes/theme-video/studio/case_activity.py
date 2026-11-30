"""The latest explicit operation or completed production step for each case."""
from datetime import datetime, timezone
import stat
from time import time


SCHEMA = """
CREATE TABLE IF NOT EXISTS case_list_activity(
    case_id TEXT PRIMARY KEY REFERENCES cases(id),
    occurred REAL NOT NULL, kind TEXT NOT NULL, lang TEXT
)
"""


def timestamp(value):
    try:
        moment = datetime.fromisoformat(value)
        return (moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)).timestamp()
    except (TypeError, ValueError, OverflowError, OSError):
        return 0


def record(db, case_id, kind, lang=None, at=None):
    db.execute("""INSERT INTO case_list_activity(case_id,occurred,kind,lang) VALUES(?,?,?,?)
                  ON CONFLICT(case_id) DO UPDATE SET occurred=excluded.occurred,kind=excluded.kind,lang=excluded.lang
                  WHERE excluded.occurred>=case_list_activity.occurred""",
               (case_id, time() if at is None else at, kind, lang))


def candidate(item, occurred, kind, lang=None):
    if occurred > item.get("_activity_time", 0):
        item["_activity_time"] = occurred
        item["activity"] = {"at": datetime.fromtimestamp(occurred, timezone.utc).isoformat(), "kind": kind, "lang": lang}


def legacy_edition(item, movie, started, lang):
    # A copied or restored movie may have an unrelated mtime. Only report a
    # completion when the timestamp lies within the old ledger's operation range.
    try:
        info = movie.lstat()
    except OSError:
        return
    if (stat.S_ISREG(info.st_mode) and info.st_size and started <= info.st_mtime
            <= min(timestamp(item["updated"]) + 1, time())):
        candidate(item, info.st_mtime, "edition_ready", lang)
