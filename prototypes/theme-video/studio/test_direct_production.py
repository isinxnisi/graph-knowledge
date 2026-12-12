import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import wave
from zipfile import ZipFile

import numpy as np

from author_voice import voice_service
import direct_production as production
from ledger import Ledger


class DirectProductionTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.snap = {"themeId": "theme:paper", "revision": 4, "title": "一枚の紙",
                     "description": "", "records": [], "sources": [{"id": "ref-1", "title": "紙",
                     "url": "https://example.org/paper"}]}
        self.enterContext(patch("direct_production._selected_model", return_value=("fixture", "high")))

    def test_client_can_request_spoken_reading_and_measure_wav(self):
        shutil.copyfile(production.ROOT / "author_say.py", self.root / "say.py")
        with patch("media._voice", return_value=("fixture", None)), patch("media._speech",
                  return_value=np.zeros(12000, dtype="<i2")) as voice, voice_service(self.root):
            report = json.loads(subprocess.check_output([sys.executable, "say.py", "ja", "いちにち"],
                                                        cwd=self.root, timeout=15))
            voice.assert_called_once_with("いちにち", "ja", "fixture", None)
            self.assertEqual(report["seconds"], .5)
            self.assertEqual(report["credit"], "VOICEVOX:青山龍星")
            with wave.open(str(self.root / report["wav"]), "rb") as wav:
                self.assertEqual(wav.getframerate(), 24000)

    def test_revision_author_can_select_local_effects_and_keep_them_in_the_project(self):
        import author_sfx

        library = self.root / "local"
        library.mkdir()
        archive = library / "99Sounds_Cinematic_Electronica.zip"
        signal = io.BytesIO()
        with wave.open(signal, "wb") as wav:
            wav.setparams((1, 2, 24000, 0, "NONE", ""))
            wav.writeframes(np.zeros(12000, dtype="<i2").tobytes())
        sound = signal.getvalue()
        with ZipFile(archive, "w") as z:
            z.writestr("Pack/One-Shots/Atmos/Serenity One Shot_C.wav", sound)
            z.writestr("Pack/One-Shots/Atmos/Beginning One Shot_E.wav", sound)
        with ZipFile(library / "Owlish Media Sound Effects.zip", "w") as z:
            z.writestr("Paper/pageturn1.wav", sound)
            z.writestr("Scifi/not-foley.wav", sound)
        with ZipFile(library / "Various Paper Sound Effects.zip", "w") as z:
            z.writestr("WAV/Paper Ripped - 1.wav", sound)
            z.writestr("MP3/Paper Ripped - 1.mp3", b"alternate format")

        run = self.root / "run"
        run.mkdir()
        material = dict(self.snap, editionWork={"kind": "revision", "language": "ja", "title": "紙"})
        def author(work, prompt, *_):
            self.assertIn("SEを追加して演出をブラッシュアップする",
                          (work / "BRIEF.md").read_text(encoding="utf-8"))
            self.assertNotIn("sfx.py", prompt)
            tool = [sys.executable, "-X", "utf8", "sfx.py"]
            matches = json.loads(subprocess.check_output([*tool, "list", "Serenity"], cwd=work, timeout=15))
            self.assertEqual(len(matches), 1)
            self.assertEqual(matches[0]["seconds"], .5)
            self.assertEqual(matches[0]["license"], author_sfx.LICENSE)
            items = json.loads(subprocess.check_output([*tool, "list"], cwd=work, timeout=15))
            self.assertEqual(len(items), 4)
            paper = [item for item in items if item["category"] == "Paper"]
            self.assertEqual({item["creator"] for item in paper}, {"OwlishMedia", "Luckius"})
            self.assertTrue(all(item["license"] == author_sfx.CC0 for item in paper))
            self.assertFalse((work / "project/sound-effects").exists())
            sample = json.loads(subprocess.check_output([*tool, "get", "owlish-foley-pageturn1"], cwd=work, timeout=15))
            self.assertEqual((work / sample["file"]).read_bytes(), sound)
            self.assertEqual(list((work / "project/sound-effects").iterdir()), [work / sample["file"]])
            shared = work / "output/shared-sfx"
            shared.mkdir()
            (shared / "切符を切る音.wav").write_bytes(sound)
            (shared / "空のファイル.wav").write_bytes(b"")
            (work / "output/video.mp4").write_bytes(b"video")
            (work / "output/subtitles.srt").write_text("", encoding="utf-8")
            (work / "output/final-scene-start.txt").write_text("0", encoding="utf-8")
            return {}

        with patch.object(author_sfx, "library_home", return_value=library), patch("direct_runtime.run_author", side_effect=author), patch.object(
                production, "movie_duration", return_value=12), patch.object(
                production, "_contact_sheet", side_effect=lambda _movie, _duration, path: path.write_bytes(b"preview")):
            production.produce(material, "SEを追加して演出をブラッシュアップする", "fixture", run, "ja",
                               draft=False, plan=None, parent_folder=None, parent_plan=None, progress=lambda _: None)
        self.assertTrue((run / "ja/video.mp4").is_file())
        self.assertTrue((run / "author/ja/project/sound-effects/owlish-foley-pageturn1.wav").is_file())
        self.assertEqual(len(list((library / "originals").glob("*.zip"))), 1)
        next_film = self.root / "next-film"
        (next_film / "inputs").mkdir(parents=True)
        with patch.object(author_sfx, "library_home", return_value=library):
            author_sfx.collect_originals(run / "author/ja")
            records = author_sfx.prepare(next_film)
        originals = [key for key in records if key.startswith("original-")]
        self.assertEqual(len(originals), 1)
        tool = [sys.executable, "-X", "utf8", "sfx.py"]
        matches = json.loads(subprocess.check_output([*tool, "list", "切符"], cwd=next_film))
        self.assertEqual([item["id"] for item in matches], originals)
        with author_sfx.service(next_film, records):
            saved = json.loads(subprocess.check_output([*tool, "get", originals[0]], cwd=next_film, timeout=15))
        self.assertEqual((next_film / saved["file"]).read_bytes(), sound)

    def test_say_uses_pinned_aivis_style_with_its_own_cache_and_credit(self):
        shutil.copyfile(production.ROOT / "author_say.py", self.root / "say.py")
        inputs = self.root / "inputs"
        inputs.mkdir()
        profile = {"styleId": 1234, "label": "話者（Calm）"}
        request = inputs / "request.json"
        command = [sys.executable, "say.py", "ja", "いちにち"]
        with patch("media._voice", return_value=("fixture", None)) as voice, patch(
                "media._speech", return_value=np.zeros(12000, dtype="<i2")):
            with voice_service(self.root):
                default = json.loads(subprocess.check_output(command, cwd=self.root, timeout=15))
            request.write_text(json.dumps({"japaneseVoice": profile}), encoding="utf-8")
            with voice_service(self.root, profile):
                selected = json.loads(subprocess.check_output(command, cwd=self.root, timeout=15))
        self.assertNotEqual(selected["wav"], default["wav"])
        self.assertEqual(selected["credit"], "AivisSpeech:話者（Calm）")
        self.assertEqual(selected["seconds"], .5)
        voice.assert_called_with("ja", profile)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg is required")
    def test_short_from_selected_english_movie_has_its_own_case_and_delivery(self):
        desk = Ledger(self.root)
        catalog = lambda: [{"id": "fixture", "available": True}]
        source = desk.reference
        origin = source["runs"][0]
        default_version = desk.production_prompts("short")["items"][0]
        desk.production_prompts("short", {"text": default_version["text"] + "\n音の変化を観客に体験してもらう"})
        request = {"parent": origin["id"], "language": "en", "requestId": "short-one", "model": "fixture",
                   "shortPromptVersion": 2}
        job = desk.submit_short(source["id"], request, catalog)
        desk.production_prompts("short", {"text": "あとから保存した指示"})
        self.assertEqual(desk.submit_short(source["id"], request, catalog), job)
        self.assertNotEqual(job["id"], source["id"])
        movie = desk.media(source["id"], origin["id"], "en", "video.mp4")
        with self.assertRaisesRegex(ValueError, "縦9:16"):
            production.movie_duration(movie, short=True)
        def author(work, prompt, *_):
            self.assertNotIn("final-scene-start.txt", prompt)
            self.assertEqual((work / "original/video.mp4").read_bytes(), movie.read_bytes())
            self.assertTrue((work / "original/subtitles.srt").is_file())
            brief = (work / "BRIEF.md").read_text(encoding="utf-8")
            self.assertIn("180秒以内", brief)
            self.assertNotIn("最低8秒", brief)
            self.assertIn("walkman-short.mp4", brief)
            self.assertIn("音の変化を観客に体験してもらう", brief)
            self.assertNotIn("あとから保存した指示", brief)
            self.assertEqual((work / "references/walkman-short.mp4").read_bytes()[4:8], b"ftyp")
            out = work / "output"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=90x160:d=0.5",
                            "-c:v", "libx264", str(out / "video.mp4")], check=True)
            (out / "subtitles.srt").write_bytes(b"")
            (out / "youtube-tags.json").write_text("{broken", encoding="utf-8")
            return {}
        with patch("direct_runtime.run_author", side_effect=author):
            self.assertTrue(desk.process_next(None, None, produce=production.produce))
        child = desk.case(job["id"])
        self.assertEqual(child["shortSource"]["language"], "en")
        self.assertEqual(child["runs"][0]["shortPromptVersion"], 2)
        self.assertEqual(child["runs"][0]["status"], "done", child["runs"][0]["error"])
        self.assertNotIn("youtubeTags", child["runs"][0]["editions"]["en"])
        self.assertTrue(desk.media(job["id"], job["runId"], "en", "video.mp4").is_file())

    def test_english_short_adapts_the_selected_japanese_cut_then_revises_its_own_edition(self):
        desk = Ledger(self.root)
        catalog = lambda: [{"id": "fixture", "available": True}]
        models = {"model": "fixture"}
        origin = desk.reference
        master = desk.submit_short(origin["id"], {**models, "parent": origin["runs"][0]["id"],
                                   "language": "ja", "requestId": "short-ja"}, catalog)
        case = master["id"]
        trials = self.root / "cases" / case

        def submit(key, base, **fields):
            return desk.submit("runs", {**models, "requestId": key, "parent": base, **fields},
                               lambda *_: self.snap, catalog, case)["runId"]

        def deliver(work, contents):
            (work / "project/staging.txt").write_text(contents)
            (work / "output/video.mp4").write_bytes(contents.encode())
            (work / "output/subtitles.srt").write_bytes(b"")
            return {}

        def japanese(work, prompt, *_):
            self.assertIn("縦画面で観る人の体験からショートを組み立ててください", prompt)
            brief = (work / "BRIEF.md").read_text(encoding="utf-8")
            self.assertIn("切り出して縦画面に仕立てられます", brief)
            self.assertIn("気になる細部を深掘りしたり、資料をもとに新しい切り口や演出を考えたりすることもできます", brief)
            return deliver(work, "Japanese edit")

        def adaptation(work, prompt, *_):
            self.assertEqual((work / "previous/ja.mp4").read_bytes(), b"Japanese edit")
            self.assertFalse((work / "previous/en.mp4").exists())
            self.assertEqual((work / "project/staging.txt").read_text(), "Japanese edit")
            self.assertIn("選ばれた日本語版", prompt)
            brief = (work / "BRIEF.md").read_text(encoding="utf-8")
            self.assertNotIn("何に惹かれ、何を発見できるか", brief)
            self.assertIn("被写体のデザイン", brief)
            return deliver(work, "English edit")

        def revise(work, prompt, *_):
            commission = json.loads((work / "inputs/request.json").read_bytes())
            self.assertEqual(commission["editionWork"]["runId"], english)
            self.assertEqual((work / "previous/en.mp4").read_bytes(), b"English edit")
            self.assertFalse((work / "previous/ja.mp4").exists())
            self.assertEqual((work / "project/staging.txt").read_text(), "English edit")
            self.assertIn("同じ言語の完成版", prompt)
            brief = (work / "BRIEF.md").read_text(encoding="utf-8")
            self.assertIn("プルートゥの絵だけ直す", brief)
            self.assertIn("絵が変わる瞬間を見せる", brief)
            self.assertNotIn("選ばれた日本語版から英語版を作ります", brief)
            if "台本確認まで" in prompt:
                (work / "output/draft.md").write_text("A clue in the picture.")
                return {}
            self.assertIn("Keep the opening.", (work / "approved-draft.md").read_text())
            return deliver(work, "Revised English edit")

        def process(author):
            with patch("direct_runtime.run_author", side_effect=author):
                self.assertTrue(desk.process_next(None, None, produce=production.produce))
            run = desk.case(case)["runs"][0]
            self.assertNotEqual(run["status"], "failed", run["error"])
            return run

        with patch("direct_production.movie_duration", return_value=1), patch(
                "direct_production._contact_sheet", side_effect=lambda _movie, _duration, out: out.write_bytes(b"PNG")):
            jp = process(japanese)
            wrong_project = trials / jp["id"] / "author/en/project"
            wrong_project.mkdir(parents=True)
            (wrong_project / "staging.txt").write_text("Wrong starting edit")
            with self.assertRaisesRegex(ValueError, "作り直す言語"):
                submit("wrong-language", jp["id"], language="en", reviseEdition=True)
            english = submit("adapt", jp["id"], language="en")
            with patch.object(desk, "_short_material", side_effect=FileNotFoundError):
                en = process(adaptation)
            self.assertEqual(en["plan"]["japaneseMasterRunId"], jp["id"])
            with self.assertRaisesRegex(ValueError, "再生できる日本語"):
                submit("wrong-adaptation", english, language="en")
            desk.production_prompts("short", {"text": "絵が変わる瞬間を見せる"})
            revision = submit("revise", english, language="en", reviseEdition=True, scriptFirst=True,
                              reason="プルートゥの絵だけ直す", shortPromptVersion=2)
            draft = process(revise)
            self.assertEqual(draft["revisionBase"], english)
            edited = submit("edit-draft", revision, lang="en", draftText="Keep the opening.", reason="台本を手直し")
            desk.resume(case, edited)
            desk = Ledger(self.root)
            result = process(revise)

        self.assertEqual(result["id"], edited)
        self.assertEqual(result["shortPromptVersion"], 2)
        self.assertEqual(result["revisionBase"], english)
        self.assertEqual(result["plan"]["japaneseMasterRunId"], jp["id"])
        self.assertEqual(list(result["editions"]), ["en"])
        self.assertEqual(desk.media(case, english, "en", "video.mp4").read_bytes(), b"English edit")
        self.assertEqual(desk.media(case, jp["id"], "ja", "video.mp4").read_bytes(), b"Japanese edit")

    def test_optional_finish_runs_the_same_author_flow_with_the_pinned_prompt_and_source(self):
        desk = Ledger(self.root)
        catalog = lambda: [{"id": "fixture", "available": True}]
        request = {"themeId": self.snap["themeId"], "revision": 4, "model": "fixture",
                   "language": "both", "requestId": "finish", "finishPromptVersion": 2}
        snapshot = lambda *_: self.snap
        self.assertIn("元の動画を観て", desk.production_prompts("finish")["items"][0]["text"])
        desk.production_prompts("finish", {"text": "紙の資料を追加して仕上げる"})
        with self.assertRaisesRegex(ValueError, "保存した仕上げ指示"):
            desk.submit("cases", {**request, "finishPromptVersion": 99}, snapshot, catalog)
        job = desk.submit("cases", request, snapshot, catalog)
        desk.production_prompts("finish", {"text": "変更後の仕上げ指示"})
        self.assertEqual([item["version"] for item in desk.production_prompts("finish")["items"]], [3, 2, 1])
        invoked = []

        def author(work, prompt, model, effort, progress):
            run = work.parent.parent.name
            lang = work.name
            invoked.append((run, lang, model, effort))
            brief = (work / "BRIEF.md").read_text(encoding="utf-8")
            if run == job["runId"]:
                self.assertNotIn("紙の資料を追加して仕上げる", brief)
                (work / "project/animation.txt").write_text(lang)
            else:
                self.assertIn("紙の資料を追加して仕上げる", brief)
                self.assertNotIn("変更後の仕上げ指示", brief)
                self.assertNotIn("必要な箇所を直してください", brief)
                self.assertEqual((work / f"previous/{lang}.mp4").read_bytes(), lang.encode())
                self.assertEqual((work / "project/animation.txt").read_text(), lang)
                (work / "project/animation.txt").write_text("finished " + lang)
                (work / "output/sources.json").write_text('["https://example.org/new-paper"]')
            contents = lang if run == job["runId"] else "finished " + lang
            (work / "output/video.mp4").write_bytes(contents.encode())
            (work / "output/subtitles.srt").write_bytes(b"")
            return {}

        with patch("direct_runtime.run_author", side_effect=author), patch("direct_production.movie_duration", return_value=12), \
                patch("direct_production._check_final_scene"), patch("direct_production._contact_sheet", side_effect=lambda _, __, out: out.touch()):
            self.assertTrue(desk.process_next(None, None))
            finish, source = desk.case(job["id"])["runs"]
            self.assertEqual((source["status"], finish["status"], finish["finishSource"]), ("done", "queued", source["id"]))
            self.assertEqual(finish["finishPromptVersion"], 2)
            self.assertEqual(desk.submit("cases", request, snapshot, catalog), job)
            desk = Ledger(self.root)
            self.assertTrue(desk.process_next(None, None))
            self.assertFalse(desk.process_next(None, None))
        finish, source = desk.case(job["id"])["runs"]
        self.assertEqual(finish["status"], "done", finish["error"])
        self.assertEqual(invoked, [(run["id"], lang, "fixture", "high") for run in (source, finish) for lang in ("ja", "en")])
        self.assertFalse(desk.case(job["id"])["accepted"])
        self.assertEqual(finish["plan"]["sources"][0]["url"], "https://example.org/new-paper")
        for lang in ("ja", "en"):
            self.assertEqual(desk.media(job["id"], source["id"], lang, "video.mp4").read_bytes(), lang.encode())
            self.assertEqual(desk.media(job["id"], finish["id"], lang, "video.mp4").read_bytes(), ("finished " + lang).encode())

    def test_manual_finish_uses_a_saved_prompt_in_a_single_revision_even_after_draft_edit(self):
        desk = Ledger(self.root)
        catalog = lambda: [{"id": "fixture", "available": True}]
        snapshot = lambda *_: self.snap
        request = {"themeId": self.snap["themeId"], "revision": 4, "model": "fixture", "requestId": "source"}
        with self.assertRaisesRegex(ValueError, "作り直す元の完成版"):
            desk.submit("cases", {**request, "manualFinish": True, "finishPromptVersion": 1}, snapshot, catalog)
        source = desk.submit("cases", request, snapshot, catalog)
        case_id, origin = source["id"], source["runId"]
        authored = []

        def produce(snap, brief, model, folder, lang, *, draft, plan, parent_folder, **kwargs):
            authored.append(folder.name)
            if folder.name != origin:
                self.assertEqual(snap["editionWork"], {"kind": "revision", "runId": origin,
                                 "title": "紙", "language": "ja", "finishPrompt": "根拠を深めて演出する"})
                self.assertIn("音の変化を残す", brief)
                self.assertEqual(parent_folder.name, origin)
            if draft:
                return {"titles": {lang: "紙"}, "authorDraft": {lang: "紙の台本"}}
            output = folder / lang
            output.mkdir(exist_ok=True)
            (output / "video.mp4").write_bytes(folder.name.encode())
            (output / "subtitles.srt").touch()
            (output / "timings.json").write_text("[]")
            return {"titles": {lang: "紙"}, "sources": [], "scenes": []}

        def process():
            return desk.process_next(None, None, produce=produce)

        self.assertTrue(process())
        desk.production_prompts("finish", {"text": "根拠を深めて演出する"})
        revision = {"parent": origin, "model": "fixture", "language": "ja", "reviseEdition": True,
                    "finishPromptVersion": 2, "manualFinish": True, "reason": "音の変化を残す"}
        finished = desk.submit("runs", {**revision, "requestId": "finish"}, snapshot, catalog, case_id)["runId"]
        desk.production_prompts("finish", {"text": "あとから保存した仕上げ指示"})
        self.assertTrue(process())
        self.assertFalse(process())
        draft = desk.submit("runs", {**revision, "requestId": "draft", "scriptFirst": True},
                            snapshot, catalog, case_id)["runId"]
        self.assertTrue(process())
        edited = desk.submit("runs", {"requestId": "edit", "parent": draft, "model": "fixture", "lang": "ja",
                                     "draftText": "修正した台本", "reason": "台本を手直し"}, snapshot, catalog, case_id)["runId"]
        desk.resume(case_id, edited)
        self.assertTrue(process())
        self.assertFalse(process())
        detail = desk.case(case_id)
        self.assertEqual(authored, [origin, finished, draft, edited])
        for run_id in (finished, edited):
            run = next(run for run in detail["runs"] if run["id"] == run_id)
            self.assertEqual((run["status"], run["manualFinish"], run["finishPromptVersion"], run["revisionBase"]),
                             ("done", True, 2, origin))
            self.assertNotIn("finishSource", run)
        self.assertEqual(desk.media(case_id, origin, "ja", "video.mp4").read_bytes(), origin.encode())

    def test_finish_is_inherited_by_an_edited_draft_and_can_retry_a_failed_followup(self):
        desk = Ledger(self.root)
        catalog = lambda: [{"id": "fixture", "available": True}]
        request = {"themeId": self.snap["themeId"], "revision": 4, "model": "fixture", "requestId": "before"}
        snapshot = lambda *_: self.snap
        job = desk.submit("cases", request, snapshot, catalog)
        case_id = job["id"]

        def produce(_, _brief, _model, folder, lang, *, draft, plan, **options):
            if draft:
                return {"titles": {lang: "紙"}, "authorDraft": {lang: "紙の台本"}}
            out = folder / lang
            out.mkdir(exist_ok=True)
            (out / "video.mp4").write_bytes(folder.name.encode())
            (out / "subtitles.srt").touch()
            (out / "timings.json").write_text("[]")
            return {"titles": {lang: "紙"}, "sources": [], "scenes": []}

        def process():
            return desk.process_next(None, None, produce=produce)

        self.assertTrue(process())
        self.assertFalse(process())
        revise = desk.submit("runs", {"requestId": "revise", "parent": job["runId"], "model": "fixture", "language": "ja",
                                      "reviseEdition": True, "scriptFirst": True, "finishPromptVersion": 1},
                             snapshot, catalog, case_id)["runId"]
        self.assertTrue(process())
        self.assertFalse(process())
        edited = desk.submit("runs", {"requestId": "edit", "parent": revise, "model": "fixture", "lang": "ja",
                                     "draftText": "修正した台本", "reason": "台本を手直し"}, snapshot, catalog, case_id)["runId"]
        desk.resume(case_id, edited)
        self.assertTrue(process())
        followup, source, *_ = desk.case(case_id)["runs"]
        self.assertEqual((source["id"], source["status"], followup["finishSource"]), (edited, "done", edited))
        self.assertEqual(followup["finishPromptVersion"], 1)

        def fail(*_args, **_options):
            raise ValueError("編集に失敗")

        self.assertTrue(desk.process_next(None, None, produce=fail))
        failed, source, *_ = desk.case(case_id)["runs"]
        self.assertEqual((failed["status"], source["status"]), ("failed", "done"))
        desk.resume(case_id, failed["id"])
        self.assertTrue(process())
        self.assertFalse(process())
        succeeded, source, *_ = desk.case(case_id)["runs"]
        self.assertEqual((succeeded["id"], succeeded["status"]), (failed["id"], "done"))
        self.assertEqual(desk.media(case_id, source["id"], "ja", "video.mp4").read_bytes(), edited.encode())

    def test_direct_job_checks_its_own_cli_catalog(self):
        desk = Ledger(self.root)
        model = "gpt-6.2-sol@ultra"
        request = {"themeId": self.snap["themeId"], "revision": 4, "model": model, "requestId": "create"}
        catalogs = {"author_models_fn": lambda: [{"id": model, "available": True}]}
        snapshot = lambda *_: self.snap
        with self.assertRaisesRegex(ValueError, "選択したモデル"):
            desk.submit("cases", {**request, "productionMode": "boards-v1"}, snapshot, list, **catalogs)
        job = desk.submit("cases", request, snapshot, list, **catalogs)
        self.assertEqual(desk.case(job["id"])["runs"][0]["model"], model)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg is required")
    def test_default_job_imports_authored_movie_without_a_script_or_review_stage(self):
        desk = Ledger(self.root)
        job = desk.submit("cases", {"themeId": self.snap["themeId"], "revision": 4, "model": "fixture",
                          "requestId": "create"}, lambda *_: self.snap, lambda: [{"id": "fixture", "available": True}])
        requests = []

        def author(work, prompt, model, effort, progress):
            requests.append(prompt)
            self.assertEqual((model, effort), ("fixture", "high"))
            self.assertIn("任意のoutput/youtube-tags.json", prompt)
            self.assertIn("最低8秒", prompt)
            self.assertIn("output/final-scene-start.txt", prompt)
            self.assertIn("文字を読める状態", (work / "BRIEF.md").read_text(encoding="utf-8"))
            self.assertTrue((work / "references/goddard.mp4").is_file())
            self.assertTrue((work / "inputs/theme.json").is_file())
            (work / "project/animation.txt").write_text("original artwork", encoding="utf-8")
            out = work / "output"
            subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi",
                            "-i", "testsrc2=size=160x90:rate=24", "-f", "lavfi", "-i", "sine=frequency=440",
                            "-t", "9", "-c:v", "libx264", "-c:a", "aac", str(out / "video.mp4")], check=True)
            (out / "final-scene-start.txt").write_text("1\n", encoding="utf-8")
            (out / "subtitles.srt").write_text("1\n00:00:00,125 --> 00:00:00,650\n紙。\n", encoding="utf-8")
            (out / "sources.json").write_text('["ref-1"]', encoding="utf-8")
            (out / "youtube-tags.json").write_text(json.dumps([" 紙の実験 ", "紙の実験", " 紙, 折り目 ",
                                                              None, "a" * 501]), encoding="utf-8")
            return {"output_tokens": 0}

        def unexpected(*args, **kwargs):
            self.fail("旧制作工程が呼ばれました")

        with patch("direct_runtime.run_author", side_effect=author):
            self.assertTrue(desk.process_next(unexpected, unexpected, produce=production.produce))
        run = desk.case(job["id"])["runs"][0]
        self.assertEqual(run["status"], "done", run["error"])
        self.assertEqual(len(requests), 1)
        self.assertEqual(run["plan"]["titles"]["ja"], self.snap["title"])
        self.assertEqual(run["plan"]["scenes"][0]["ja"]["narration"], "紙。")
        self.assertEqual(run["plan"]["sources"], self.snap["sources"])
        self.assertEqual(run["editions"]["ja"]["timings"][0]["start"], .125)
        self.assertEqual(run["editions"]["ja"]["youtubeTags"], ["紙の実験", "紙 折り目"])
        self.assertTrue(desk.media(job["id"], job["runId"], "ja", "video.mp4").is_file())

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg is required")
    def test_english_landscape_adaptation_keeps_a_portrait_delivery_out_of_the_ledger(self):
        desk = Ledger(self.root)
        snapshot = lambda *_: self.snap
        catalog = lambda: [{"id": "fixture", "available": True}]
        japanese = desk.submit("cases", {"themeId": self.snap["themeId"], "revision": 4, "model": "fixture",
                                         "language": "ja", "requestId": "landscape-ja"}, snapshot, catalog)
        case_id = japanese["id"]

        def deliver(work, size):
            output = work / "output"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=s={size}:r=5:d=9",
                            "-c:v", "libx264", str(output / "video.mp4")], check=True)
            (output / "final-scene-start.txt").write_text("0\n", encoding="utf-8")
            (output / "subtitles.srt").write_bytes(b"")
            return {}

        def process(author):
            with patch("direct_runtime.run_author", side_effect=author):
                self.assertTrue(desk.process_next(None, None, produce=production.produce))
            return desk.case(case_id)["runs"][0]

        master = process(lambda work, *_: deliver(work, "160x90"))
        self.assertEqual(master["status"], "done", master["error"])
        english = desk.submit("runs", {"parent": master["id"], "model": "fixture", "language": "en",
                                      "requestId": "landscape-en"}, snapshot, catalog, case_id)["runId"]

        def portrait(work, prompt, *_):
            self.assertIn("横16:9", prompt)
            self.assertIn("横16:9", (work / "BRIEF.md").read_text(encoding="utf-8"))
            self.assertTrue((work / "previous/ja.mp4").is_file())
            return deliver(work, "90x160")

        rejected = process(portrait)
        self.assertEqual(rejected["status"], "failed")
        self.assertIn("この案件の納品は横長です", rejected["error"])
        self.assertNotIn("en", rejected["editions"])

        def corrected(work, prompt, *_):
            self.assertTrue((work / "output/video.mp4").is_file())
            self.assertIn("この案件の納品は横長です", prompt)
            return deliver(work, "160x90")

        desk.resume(case_id, english)
        accepted = process(corrected)
        self.assertEqual(accepted["status"], "done", accepted["error"])
        self.assertEqual(accepted["plan"]["japaneseMasterRunId"], master["id"])
        self.assertTrue(desk.media(case_id, english, "en", "video.mp4").is_file())

    def test_short_final_scene_is_rejected_before_import_and_can_be_fixed_in_place(self):
        args = (self.snap, "", "fixture", self.root, "ja")
        kwargs = dict(draft=False, plan=None, parent_folder=None, parent_plan=None, progress=lambda _: None)
        work = self.root / "author" / "ja"
        output = work / "output"
        start_file = output / "final-scene-start.txt"

        def author(folder, prompt, *_):
            self.assertEqual(folder, work)
            (output / "video.mp4").write_bytes(b"fixture")
            (output / "subtitles.srt").write_bytes(b"")
            return {}

        def fix_ending(folder, prompt, *_):
            self.assertIn("最低8秒", prompt)
            self.assertIn("前回の納品", prompt)
            start_file.write_text("4.0", encoding="utf-8")
            return author(folder, prompt)

        with patch("direct_production.movie_duration", return_value=12), patch(
                "direct_production._contact_sheet", side_effect=lambda _movie, _duration, out: out.write_bytes(b"PNG")):
            with patch("direct_runtime.run_author", side_effect=author), self.assertRaisesRegex(ValueError, "final-scene-start.txt"):
                production.produce(*args, **kwargs)
            start_file.write_text("4.125", encoding="utf-8")
            with patch("direct_runtime.run_author", side_effect=author), self.assertRaisesRegex(ValueError, "最低8秒"):
                production.produce(*args, **kwargs)
            self.assertFalse((self.root / "ja" / "video.mp4").exists())

            with patch("direct_runtime.run_author", side_effect=fix_ending) as ran:
                production.produce(*args, **kwargs)
                production.produce(*args, **kwargs)
                self.assertEqual(ran.call_count, 1)
            self.assertTrue((self.root / "ja" / "video.mp4").exists())

    def test_failed_delivery_resumes_its_workspace_and_successful_import_is_idempotent(self):
        args = (self.snap, "", "fixture", self.root, "ja")
        kwargs = dict(draft=True, plan=None, parent_folder=None, parent_plan=None, progress=lambda _: None)

        def writer(work, prompt, *_):
            self.assertIn("前回の納品", prompt)
            self.assertTrue((work / "project/notes.md").is_file())
            (work / "output/draft.md").write_text("ここで一拍待つ。", encoding="utf-8")
            return {}

        def interrupted(work, *_):
            guide = (work / "TOOLS.md").read_text(encoding="utf-8")
            self.assertIn("collaboration.spawn_agent", guide)
            self.assertIn("fetch_reference.py", guide)
            (work / "project/notes.md").write_text("途中稿", encoding="utf-8")
            return {}
        with patch("direct_runtime.run_author", side_effect=interrupted), self.assertRaisesRegex(ValueError, "draft.md"):
            production.produce(*args, **kwargs)
        with patch("direct_runtime.run_author", side_effect=writer) as finish:
            plan = production.produce(*args, **kwargs)
            self.assertEqual(plan, production.produce(*args, **kwargs))
            self.assertEqual(finish.call_count, 1)
            self.assertEqual(plan["authorDraft"]["ja"], "ここで一拍待つ。")

    def test_import_rejects_link_in_an_authored_project(self):
        outside = self.root / "private.txt"
        outside.write_text("host")
        work = self.root / "workspace"
        work.mkdir()
        target = work / "paint.dat"
        target.hardlink_to(outside)
        with self.assertRaisesRegex(ValueError, "通常のファイル"):
            production.copy_project(work, work, self.root / "next")


if __name__ == "__main__":
    unittest.main()
