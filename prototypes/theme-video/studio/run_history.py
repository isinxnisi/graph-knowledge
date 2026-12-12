"""Stable trial numbers and removal of individual, unused production trials."""
import logging
import os
import re
import shutil

from author_files import plain_path
from case_activity import record
from case_library import case_directory, require_active


def migrate(db):
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='run_numbers'").fetchone():
        return
    db.execute("""CREATE TABLE run_numbers(id TEXT PRIMARY KEY, case_id TEXT NOT NULL,
                  number INTEGER NOT NULL, cleanup INTEGER NOT NULL DEFAULT 0, UNIQUE(case_id,number))""")
    db.execute("""INSERT INTO run_numbers(id,case_id,number) SELECT id,case_id,
                  row_number() OVER (PARTITION BY case_id ORDER BY created,rowid) FROM runs""")
    db.execute("""CREATE TRIGGER number_new_run AFTER INSERT ON runs BEGIN
                  INSERT INTO run_numbers(id,case_id,number) SELECT NEW.id,NEW.case_id,coalesce(max(number),0)+1
                  FROM run_numbers WHERE case_id=NEW.case_id; END""")


def blockers(db, case_id):
    reasons = {}

    def mark(sql, reason):
        for row in db.execute(sql, (case_id,)):
            reasons.setdefault(row[0], reason)

    mark("SELECT id FROM runs WHERE case_id=? AND status IN ('queued','running')", "生成の待機中・実行中です。")
    mark("SELECT run_id FROM selections WHERE case_id=?", "採用中の版です。")
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if "youtube_jobs" in tables:
        mark("SELECT run_id FROM youtube_jobs WHERE case_id=?", "YouTube投稿の記録があります。")
    for table in ("publication_captions", "thumbnail_designs"):
        if table in tables:
            mark(f"SELECT run_id FROM {table} WHERE case_id=? AND status IN ('queued','running')",
                 "投稿用の素材を生成中です。")
    for row in db.execute("""SELECT parent,revision_base,json_extract(plan,'$.japaneseMasterRunId'),
                             json_extract(plan,'$.storyboardRunId'),editorial_origin,id
                             FROM runs WHERE case_id=?""", (case_id,)):
        for source in row[:-1]:
            if source and source != row[-1]:
                reasons.setdefault(source, "別の試行の元になっています。")
    mark("""SELECT json_extract(snapshot,'$.shortSource.runId') FROM cases
            WHERE json_extract(snapshot,'$.shortSource.caseId')=? AND coalesce(purge_state,'')<>'purged'""",
         "ショートの元になっています。")
    mark("SELECT source_run FROM voice_trials WHERE case_id=?", "音声候補の元になっています。")
    mark("SELECT id FROM run_numbers WHERE case_id=? AND number=1", "この制作の最初の試行です。")
    return reasons


def directory(desk, case_id, run):
    if not re.fullmatch("[0-9a-f]{32}", run):
        raise KeyError(run)
    target = case_directory(desk.folder, case_id) / run
    if os.path.lexists(target):
        plain_path(desk.folder, target, directory=True)
    return target


def cleanup(desk, case_id, run):
    # The receipt survives a restart or an open movie handle on Windows.
    try:
        target = directory(desk, case_id, run)
        if target.exists():
            shutil.rmtree(target)
    except (OSError, ValueError) as error:
        logging.getLogger(__name__).warning("試行 %s のファイル削除を次回起動時に再試行します: %s", run, error)
        return False
    with desk.db() as db:
        db.execute("UPDATE run_numbers SET cleanup=0 WHERE case_id=? AND id=?", (case_id, run))
    return True


def discard(desk, case_id, run, now):
    with desk.library_file_lock:
        with desk.db() as db:
            db.execute("BEGIN IMMEDIATE")
            require_active(db, case_id)
            slot = db.execute("""SELECT n.cleanup,r.id FROM run_numbers n LEFT JOIN runs r ON r.id=n.id
                                 WHERE n.case_id=? AND n.id=?""", (case_id, run)).fetchone()
            if not slot:
                raise KeyError(run)
            if slot["id"]:
                reason = blockers(db, case_id).get(run)
                if reason:
                    raise ValueError(reason)
                directory(desk, case_id, run)
                for table in ("reviews", "youtube_drafts", "publication_captions", "thumbnail_designs", "run_alternatives"):
                    if db.execute("SELECT 1 FROM sqlite_master WHERE name=?", (table,)).fetchone():
                        db.execute(f"DELETE FROM {table} WHERE run_id=?", (run,))
                db.execute("UPDATE voice_trials SET promoted=NULL WHERE promoted=?", (run,))
                db.execute("DELETE FROM runs WHERE id=?", (run,))
                db.execute("UPDATE run_numbers SET cleanup=1 WHERE id=?", (run,))
                db.execute("UPDATE cases SET updated=? WHERE id=?", (now, case_id))
                record(db, case_id, "run_discarded")
            elif not slot["cleanup"]:
                return {"filesRemoved": True}
        return {"filesRemoved": cleanup(desk, case_id, run)}
