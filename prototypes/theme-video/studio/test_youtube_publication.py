"""Exercise the publication queue without Google accounts, remote writes or film generation."""
import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

from ledger import Ledger
from theme_media_bridge import ThemePlacement
from youtube_account import WindowsSecrets
from youtube_publication import LEGACY_SCHEDULE_ERROR, SCHEDULE_UNCONFIRMED, YouTubePublication, metadata
from youtube_schedule import YouTubeSchedule
from youtube_wire import MANAGE, READ, UPLOAD, RemoteError, YouTubeAPI, checked_session


class TestVault:
    def seal(self, value):
        return b"sealed:" + base64.b64encode(value.encode())

    def open(self, value):
        return base64.b64decode(value.removeprefix(b"sealed:")).decode()


class Google:
    def __init__(self):
        self.channel_id = "UC" + "a" * 22
        self.language = "ja"
        self.scopes = " ".join((UPLOAD, READ, MANAGE))
        self.created = 0
        self.data = b""
        self.complete = False
        self.lose_answer = False
        self.expired = False
        self.privacy = "unlisted"
        self.processing = "processed"
        self.thumb = 0
        self.thumbnail_updates = []
        self.processing_details = None
        self.caption = 0
        self.description = "Published description"
        self.description_writes = []
        self.scheduled = {}
        self.schedule_writes = []

    def token(self, form):
        if form["grant_type"] == "authorization_code":
            assert "code_verifier" in form
        return {"access_token":"access", "refresh_token":"forever", "scope":self.scopes}

    def channel(self, token):
        return dict(id=self.channel_id,title="Channel",handle="@test",intermediate=None)

    def initiate(self, token, meta, size):
        self.created += 1
        self.privacy = meta["privacy"]
        return "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=opaque"

    def transfer(self, token, session, size, *, offset=None, chunk=b""):
        if self.expired:
            raise RemoteError(410)
        ident = "abcDEF-1234"
        if self.complete:
            return None, self.video(token,ident)
        if offset is None:
            return len(self.data), None
        assert offset == len(self.data)
        self.data += chunk
        if len(self.data) == size:
            self.complete = True
            if self.lose_answer:
                raise RemoteError(0)
            return None,self.video(token,ident)
        return len(self.data),None

    def video(self, token, ident):
        if ident == "missing1234":
            return None
        result = {"id":ident, "snippet":{"channelId":self.channel_id, "defaultAudioLanguage":self.language,
                  "title":"Published title", "categoryId":"27", "description":self.description},
                  "status":{"privacyStatus":self.privacy, "uploadStatus":self.processing, "embeddable":True}}
        if self.privacy == "private" and ident in self.scheduled:
            result["status"]["publishAt"] = self.scheduled[ident]
        if self.processing_details is not None:
            result["processingDetails"] = {"processingStatus": self.processing_details}
        return result

    def placement_videos(self, token, ids):
        return [video for ident in ids if (video := self.video(token, ident)) is not None]

    def schedule(self, token, resource, publish_at):
        ident = resource["id"]
        self.scheduled[ident] = publish_at
        self.schedule_writes.append((ident, publish_at))

    def change_privacy(self, token, resource, privacy):
        self.privacy = privacy

    def change_description(self, token, resource, description):
        self.description_writes.append((resource["id"], description))
        self.description = description

    def thumbnail(self, token, video, mime, data):
        self.thumb += 1
        self.thumbnail_updates.append((video, mime, data))

    def captions(self, token, video, lang, data):
        self.caption += 1

    def revoke(self, refresh):
        pass


class PublicationTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.ledger = Ledger(Path(work.name))
        self.case_id, self.run = "b"*32, "c"*32
        with self.ledger.db() as db:
            db.execute("INSERT INTO cases(id,title,brief,snapshot,updated) VALUES(?,?,?,?,?)",
                       (self.case_id,"題材","制作",json.dumps(dict(themeId="theme:1",revision=3,title="題材")), "today"))
            db.execute("""INSERT INTO runs(id,case_id,model,langs,reason,status,progress,created,plan,editions)
                       VALUES(?,?,?,?,?,'done','','now',?,?)""",
                       (self.run,self.case_id,"test",'["ja","en"]',"",json.dumps({"titles":{"ja":"観察","en":"Look"}}),
                        '{"ja":{"timings":[]},"en":{"timings":[]}}'))
        for lang in ("ja","en"):
            path = self.ledger.folder/"cases"/self.case_id/self.run/lang
            path.mkdir(parents=True)
            (path/"video.mp4").write_bytes(("film"+lang).encode())
            (path/"subtitles.srt").write_text("1\n00:00:00,000 --> 00:00:01,000\nOne\n",encoding="utf-8")
        self.google = Google()
        self.start()
        self.yt.configure({"clientId":"movie.apps.googleusercontent.com","clientSecret":"private-config"})
        self.login("ja")

    def start(self):
        self.yt = YouTubePublication(self.ledger,"https://movie.example.org",api=self.google,vault=TestVault())

    def login(self,lang):
        query = parse_qs(urlsplit(self.yt.connect(lang,{"manage":True},actor="owner")["url"]).query)
        return self.yt.callback(query["state"][0],"mock",actor="owner")

    def submit(self):
        draft = self.yt.draft(self.case_id,self.run,"ja")
        return self.yt.submit(self.case_id,self.run,"ja",{"channelId":self.google.channel_id,"metadata":draft})

    def now(self):
        with self.ledger.db() as db:
            db.execute("UPDATE youtube_jobs SET due=0 WHERE due IS NOT NULL")
        self.assertTrue(self.yt.work_once())

    def row(self):
        return self.yt.case(self.case_id)["items"][0]

    def test_library_activity_uses_explicit_operations_and_ignores_status_checks(self):
        def activity():
            return self.ledger.list_cases()[0].get("activity")

        job = self.submit()
        self.assertEqual((activity()["kind"], activity()["lang"]), ("youtube_queued", "ja"))
        self.now()
        self.now()
        self.assertEqual(activity()["kind"], "youtube_uploaded")
        first = activity()
        self.now()
        self.assertEqual(activity(), first)
        self.yt.action(job["id"], "privacy", {"privacy": "public"})
        self.now()
        self.assertEqual(activity()["kind"], "youtube_privacy")

        media = ThemePlacement(self.ledger)
        slot = {"id": "slot", "kind": "video", "positions": [{"kind": "theme"}], "format": "landscape",
                "editions": {"ja": {"videoId": self.row()["videoId"]}}}
        command = {"action": "save", "themeId": "theme:one", "revision": 3, "slots": [slot]}
        previous = activity()
        with patch.object(media, "call", return_value={"revision": 3, "slots": [slot], "generation": 1}):
            media.read("beta", "theme:one", 3)
        self.assertEqual(activity(), previous)

        with self.ledger.db() as db:
            db.execute("UPDATE video_placements SET projection=NULL")
        command["slots"] = []
        with patch.object(media, "call", side_effect=[{"generation": 2, "replayed": False}, {"revision": 3, "slots": []}]):
            media.change("beta", command)
        self.assertEqual(activity()["kind"], "placement_removed")
        previous = activity()
        with patch.object(media, "call", side_effect=[{"generation": 2, "replayed": True}, {"revision": 3, "slots": []}]):
            media.change("beta", command)
        self.assertEqual(activity(), previous)

    def test_pkce_actor_one_time_and_distinct_channel(self):
        auth = parse_qs(urlsplit(self.yt.connect("en",actor="owner")["url"]).query)
        self.assertEqual(auth["code_challenge_method"],["S256"])
        self.assertEqual(auth["redirect_uri"],["https://movie.example.org/api/youtube/oauth/callback"])
        state = auth["state"][0]
        with self.assertRaisesRegex(ValueError,"異なる"):
            self.yt.callback(state,"mock",actor="other")
        with self.assertRaisesRegex(ValueError,"同じチャンネル"):
            self.yt.callback(state,"mock",actor="owner")
        with self.assertRaisesRegex(ValueError,"期限切れ"):
            self.yt.callback(state,"mock",actor="owner")
        self.google.channel_id = "UC"+"b"*22
        self.assertEqual(self.login("en")["channel"]["id"],self.google.channel_id)
        self.assertNotIn("forever",str(self.yt.settings()))

    def test_dedup_and_recover_lost_final_then_update_in_place(self):
        with ThreadPoolExecutor(max_workers=3) as pool:
            jobs = list(pool.map(lambda _:self.submit(),range(3)))
        self.assertEqual(len({r["id"] for r in jobs}),1)
        self.now()
        self.google.lose_answer = True
        self.now()
        self.start()
        self.now()
        self.assertEqual(self.row()["status"],"processing")
        self.now()
        self.assertEqual((self.google.created,self.row()["canEmbed"]), (1,True))
        ident = self.row()["id"]
        self.yt.action(ident,"privacy",{"privacy":"private"})
        self.now()
        self.assertEqual((self.row()["privacy"],self.row()["canEmbed"]),("private",False))
        self.yt.action(ident,"captions",{})
        self.now()
        self.yt.action(ident,"thumbnail",{"contentType":"image/png","imageBase64":base64.b64encode(b"\x89PNG\r\n\x1a\nmock").decode()})
        self.now()
        self.assertEqual((self.google.caption,self.google.thumb,self.google.created),(1,1,1))

    def test_replace_existing_video_thumbnail_with_saved_candidate(self):
        video = "abcDEF-1234"
        job = self.yt.register(self.case_id, self.run, "ja", {"videoId": video, "channelId": self.google.channel_id})
        first = b"\xff\xd8\xfffirst"
        self.yt.action(job["id"], "thumbnail", {"contentType": "image/jpeg", "imageBase64": base64.b64encode(first).decode()})
        self.now()

        current = b"\xff\xd8\xffselected"
        picture = self.ledger.folder / "selection.jpg"
        picture.write_bytes(current)
        candidate = "2" * 32
        with patch("youtube_publication.candidate_path", return_value=picture) as path:
            self.yt.action(job["id"], "thumbnail", {"candidateId": candidate})
        path.assert_called_once_with(self.ledger, self.case_id, self.run, "ja", candidate)
        picture.write_bytes(b"\xff\xd8\xffchanged after queuing")
        self.start()
        self.now()

        self.assertEqual(self.google.thumbnail_updates, [(video, "image/jpeg", first), (video, "image/jpeg", current)])
        self.assertEqual((self.row()["videoId"], self.row()["thumbnail"], self.row()["privacy"], self.google.created),
                         (video, "done", "unlisted", 0))

    def test_short_thumbnail_waits_for_youtube_processing_details(self):
        with self.ledger.db() as db:
            db.execute("UPDATE cases SET snapshot=json_set(snapshot,'$.shortSource',json('{}')) WHERE id=?", (self.case_id,))
        job = self.yt.register(self.case_id, self.run, "ja",
                               {"videoId": "abcDEF-1234", "channelId": self.google.channel_id})
        image = base64.b64encode(b"\xff\xd8\xffvertical").decode()
        self.yt.action(job["id"], "thumbnail", {"contentType": "image/jpeg", "imageBase64": image})
        self.google.processing_details = "processing"
        self.now()
        self.assertEqual((self.row()["action"], self.google.thumb), ("thumbnail", 0))

        self.google.processing_details = "succeeded"
        self.now()
        self.assertEqual((self.row()["action"], self.row()["thumbnail"], self.google.thumb), (None, "done", 1))

    def test_expired_session_after_final_waits_for_identity(self):
        job = self.submit()
        self.now()
        self.google.lose_answer = True
        self.now()
        self.google.expired = True
        self.start()
        self.now()
        self.assertEqual(self.row()["status"],"uncertain")
        with self.assertRaises(ValueError):
            self.yt.action(job["id"],"retry",{})
        self.assertEqual(self.submit()["id"],job["id"])
        self.yt.action(job["id"],"reconcile",{"videoId":"abcDEF-1234"})
        self.now()
        self.assertEqual((self.row()["status"],self.google.created),("ready",1))

    def test_register_rejects_wrong_language_and_keeps_missing_separate(self):
        data = {"videoId":"abcDEF-1234", "channelId":self.google.channel_id}
        self.google.language = "en"
        with self.assertRaisesRegex(ValueError,"不一致"):
            self.yt.register(self.case_id,self.run,"ja",data)
        self.google.language = "ja"
        r = self.yt.register(self.case_id,self.run,"ja",data)
        self.assertEqual((r["source"],r["privacy"]),("existing","unlisted"))
        self.assertEqual(self.yt.register(self.case_id,self.run,"ja",data)["id"], r["id"])
        self.yt.action(r["id"],"sync",{})
        self.google.video = lambda token, ident: None
        self.now()
        self.assertEqual((self.row()["status"],self.row()["canEmbed"]),("missing",False))

    def test_sync_keeps_publication_history_when_local_edition_is_gone(self):
        video = "abcDEF-1234"
        job = self.yt.register(self.case_id, self.run, "ja", {"videoId": video, "channelId": self.google.channel_id})
        (self.ledger.folder / "cases" / self.case_id / self.run / "ja" / "video.mp4").unlink()
        with self.ledger.db() as db:
            db.execute("UPDATE runs SET editions='{}' WHERE id=?", (self.run,))
        with patch.object(self.google, "video", return_value=None) as lookup:
            item, = YouTubeSchedule(self.yt).read("ja")["items"]
            self.assertEqual((item["status"], item["recordedStatus"], item["thumbnail"]), ("missing", "ready", None))
            self.assertEqual(self.row()["status"], "ready")
            with self.ledger.db() as db:
                db.execute("UPDATE cases SET trashed_at='today' WHERE id=?", (self.case_id,))
            with self.assertRaisesRegex(ValueError, "ゴミ箱"):
                self.yt.action(job["id"], "privacy", {"privacy":"public"})
            self.yt.action(job["id"], "sync", {})
            self.now()
            self.assertEqual(self.row()["videoId"], video)
            self.assertEqual((self.row()["status"], self.row()["action"], self.row()["canEmbed"]), ("missing", None, False))
            self.assertTrue(all(call.args == ("access", video) for call in lookup.call_args_list))
        self.assertEqual(self.google.created, 0)

    def test_refresh_queues_missing_videos_without_changing_existing_publications(self):
        video = "abcDEF-1234"
        original = self.yt.register(self.case_id, self.run, "ja", {"videoId": video, "channelId": self.google.channel_id})
        desk = YouTubeSchedule(self.yt)
        self.assertEqual(desk.refresh("ja", {})["queuedMissing"], 0)
        with patch.object(self.google, "placement_videos", side_effect=RemoteError(503)):
            self.assertTrue(desk.refresh("ja", {})["readError"])
        self.assertIsNone(self.row()["action"])
        with patch.object(self.google, "video", return_value=None):
            queued = desk.refresh("ja", {})
            self.assertEqual(queued["queuedMissing"], 1)
            self.assertEqual((self.row()["id"], self.row()["action"]), (original["id"], "sync"))
            self.assertEqual(desk.refresh("ja", {})["queuedMissing"], 0)
            self.now()
            self.assertEqual(self.row()["status"], "missing")
            self.assertEqual(desk.refresh("ja", {})["queuedMissing"], 0)

    def test_deleted_video_and_permission_failure_are_distinct(self):
        video = "abcDEF-1234"
        job = self.yt.register(self.case_id, self.run, "ja", {"videoId": video, "channelId": self.google.channel_id})
        self.yt.action(job["id"], "sync", {})
        with patch.object(self.google, "video", side_effect=RemoteError(403, "forbidden")):
            self.now()
        self.assertEqual(self.row()["status"], "ready")
        self.google.processing = "deleted"
        self.yt.action(job["id"], "sync", {})
        self.now()
        self.assertEqual((self.row()["status"], self.row()["error"]), ("missing", "YouTubeで削除済みです。"))

    def test_single_video_lookup_handles_only_the_documented_not_found(self):
        api = YouTubeAPI()
        with patch.object(api, "listing", side_effect=RemoteError(404, "videoNotFound")):
            self.assertIsNone(api.video("access", "abcDEF-1234"))
        with patch.object(api, "listing", side_effect=RemoteError(404)):
            with self.assertRaises(RemoteError):
                api.video("access", "abcDEF-1234")

    def test_draft_and_letter_limits_and_trash(self):
        draft = self.yt.draft(self.case_id,self.run,"en")
        self.assertIn("/en/t/theme%3A1?",draft["description"])
        self.assertIs(metadata(draft,"en")["madeForKids"], False)
        draft["description"] = "映"*1667
        self.assertEqual(self.yt.save_draft(self.case_id,self.run,"en",draft),
                         {key: value for key, value in draft.items() if key != "suggestedTags"})
        self.assertEqual(self.yt.draft(self.case_id,self.run,"en"),draft)
        with self.assertRaisesRegex(ValueError,"5,000"):
            metadata(draft,"en")
        with self.ledger.db() as db:
            db.execute("UPDATE cases SET trashed_at='today'")
        with self.assertRaisesRegex(ValueError,"ゴミ箱"):
            self.submit()

    def test_placement_checks_private_videos_with_and_without_schedules(self):
        video = "abcDEF-1234"
        self.google.privacy = "private"
        self.yt.register(self.case_id, self.run, "ja", {
            "videoId": video, "channelId": self.google.channel_id, "confirmLanguage": True,
        })
        resource = self.google.video("access", video)
        publish_at = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
        resource["status"]["publishAt"] = publish_at
        slots = [{"kind": "video", "editions": {"ja": {"videoId": video}}}]
        with patch.object(self.google, "placement_videos", create=True, return_value=[resource]) as lookup:
            item, = self.yt.placement_candidates()["items"]
            self.assertEqual(item["publishAt"], publish_at)
            self.assertFalse(item["canEmbed"])
            lookup.assert_called_once_with("access", [video])
            self.assertEqual(self.yt.check_placement_videos(slots), [
                {"lang": "ja", "videoId": video, "publishAt": publish_at},
            ])
            for value in (None, "2020-01-01T00:00:00Z"):
                lookup.return_value = [dict(resource, status={**resource["status"], "publishAt": value})]
                item, = self.yt.placement_candidates()["items"]
                self.assertTrue(item["privatePlacement"])
                self.assertIsNone(item["publishAt"])
                self.assertEqual(self.yt.check_placement_videos(slots), [
                    {"lang": "ja", "videoId": video, "publishAt": None},
                ])
            for overrides in ({"embeddable": False}, {"privacyStatus": "public"}, {"uploadStatus": "uploaded"}):
                lookup.return_value = [dict(resource, status={**resource["status"], **overrides})]
                self.assertEqual(self.yt.check_placement_videos(slots), [])
            lookup.return_value = [dict(resource, snippet={**resource["snippet"], "channelId": "wrong-channel"})]
            self.assertEqual(self.yt.check_placement_videos(slots), [])
            lookup.side_effect = RemoteError(401)
            result = self.yt.placement_candidates()
            self.assertTrue(result["scheduleCheckFailed"])
            self.assertEqual(result["checkIssues"], {"ja": "reconnect"})
        self.assertEqual(self.row()["privacy"], "private")
        self.assertEqual(self.google.created, 0)

    def test_placement_uses_current_public_status_and_drops_unplayable_videos(self):
        video = "abcDEF-1234"
        self.google.privacy = "private"
        job = self.yt.register(self.case_id, self.run, "ja", {"videoId": video, "channelId": self.google.channel_id})
        title = self.google.video("access", video)["snippet"]["title"]
        for privacy in ("public", "unlisted"):
            self.google.privacy = privacy
            result = self.yt.placement_candidates()
            item, = result["items"]
            self.assertEqual((item["privacy"], item["title"]), (privacy, title))
            self.assertTrue(item["canEmbed"])
            self.assertFalse(item["privatePlacement"])
            self.assertEqual(result["checkIssues"], {})
        self.assertEqual(self.row()["privacy"], "private")

        self.yt.action(job["id"], "sync", {})
        self.now()
        self.assertTrue(self.yt.summary()["items"][0]["canEmbed"])
        resource = self.google.video("access", video)
        with patch.object(self.google, "placement_videos") as lookup:
            for resources in ([], [dict(resource, status={**resource["status"], "embeddable": False})],
                              [dict(resource, snippet={**resource["snippet"], "defaultAudioLanguage": "en"})]):
                lookup.return_value = resources
                with self.subTest(resources=resources):
                    item, = self.yt.placement_candidates()["items"]
                    self.assertFalse(item["canEmbed"])
                    self.assertFalse(item["privatePlacement"])

    def test_placement_reports_expired_channel_without_hiding_other_channel(self):
        ja_video, en_video = "abcDEF-1234", "abcDEF-5678"
        ja_channel = self.google.channel_id
        self.google.privacy = "private"
        self.yt.register(self.case_id, self.run, "ja", {"videoId": ja_video, "channelId": ja_channel})
        resource = self.google.video("access", ja_video)
        self.google.channel_id, self.google.language, self.google.privacy = "UC" + "b" * 22, "en", "public"
        self.login("en")
        self.yt.register(self.case_id, self.run, "en", {"videoId": en_video, "channelId": self.google.channel_id})

        def credential(lang, channel, *, cached):
            if lang == "en":
                raise RemoteError(400, "invalid_grant")
            return "access"

        with patch.object(self.yt, "credential", side_effect=credential), \
                patch.object(self.google, "placement_videos", return_value=[resource]):
            result = self.yt.placement_candidates()
        items = {item["lang"]: item for item in result["items"]}
        self.assertEqual(result["checkIssues"], {"en": "reconnect"})
        self.assertTrue(items["ja"]["privatePlacement"])
        self.assertTrue(items["en"]["canEmbed"])

    def test_free_form_same_time_plan_only_writes_on_apply(self):
        self.google.privacy = "private"
        videos = ("abcDEF-1234", "abcDEF-5678")
        jobs = [self.yt.register(self.case_id, self.run, "ja",
                                 {"videoId": videos[0], "channelId": self.google.channel_id})]
        next_run = "d" * 32
        with self.ledger.db() as db:
            db.execute("""INSERT INTO runs(id,case_id,model,langs,reason,status,progress,created,plan,editions)
                          SELECT ?,case_id,model,langs,reason,status,progress,created,plan,editions FROM runs WHERE id=?""",
                       (next_run, self.run))
        jobs.append(self.yt.register(self.case_id, next_run, "ja",
                                     {"videoId": videos[1], "channelId": self.google.channel_id}))
        desk = YouTubeSchedule(self.yt)
        self.assertEqual([item["status"] for item in desk.read("en")["items"]], ["unposted"])
        publish_at = (datetime.now(timezone.utc) + timedelta(hours=2)).replace(second=0, microsecond=0).isoformat()
        prompt = "テーマの初回公開が古い順に、毎日19:00に2本。"
        astra = {"id": "gpt-6-astra@xhigh", "modelId": "gpt-6-astra", "family": "Astra",
                 "effort": "xhigh", "available": True}
        sol = {"id": "gpt-6.2-sol", "modelId": "gpt-6.2-sol", "family": "Sol", "effort": "high", "available": True}
        local_models = [astra, dict(sol, effort=None, available=False)]
        response = {"message": "同じ時刻に2本", "changes": [
            {"id": job["id"], "publishAt": publish_at, "reason": "初回公開順"} for job in jobs]}
        with patch("youtube_schedule.list_models", side_effect=lambda *, author=False: [sol] if author else local_models), \
             patch("youtube_schedule.search_themes", return_value=[{"id": "theme:1", "firstPublishedAt": "2026-11-01"}]), \
             patch("youtube_schedule._call_writer", return_value=(response, None)) as writer:
            result = desk.plan("ja", {"prompt": prompt, "format": "landscape"})
            request = writer.call_args.args[0]
            self.assertEqual((request["model"], request["effort"]), ("gpt-6.2-sol", "high"))
            self.assertTrue(writer.call_args.kwargs["author_cli"])
            sent = json.loads(request["prompt"].split("\n\n")[-1])
            self.assertEqual(sent["request"], prompt)
            self.assertEqual([item["firstPublishedAt"] for item in sent["videos"]], ["2026-11-01"] * 2)
            desk.plan("ja", {"prompt": prompt, "format": "landscape", "model": astra["id"]})
            request = writer.call_args.args[0]
            self.assertEqual((request["model"], request["effort"]), ("gpt-6-astra", "xhigh"))
            self.assertFalse(writer.call_args.kwargs["author_cli"])
            with self.assertRaisesRegex(ValueError, "選択したモデルを利用できません"):
                desk.plan("ja", {"prompt": prompt, "model": "gpt-6.2-sol@unsupported"})
            self.assertEqual(writer.call_count, 2)
        history = YouTubeSchedule(self.yt).history("ja")["items"]
        self.assertEqual([item["status"] for item in history], ["failed", "planned", "planned"])
        self.assertEqual([item["prompt"] for item in history], [prompt] * 3)
        self.assertEqual((history[1]["format"], history[1]["message"], history[1]["changeCount"]),
                         ("landscape", "同じ時刻に2本", 2))
        self.assertEqual(self.google.schedule_writes, [])
        submitted = desk.apply("ja", {"channelId": self.google.channel_id, **result})
        self.assertTrue(all(item["queued"] for item in submitted["items"]))
        self.assertEqual(self.google.schedule_writes, [])
        for _ in jobs:
            self.assertTrue(self.yt.work_once())
        self.assertCountEqual(self.google.schedule_writes, [(ident, publish_at) for ident in videos])
        for _ in jobs:
            self.now()
        self.assertEqual([item["publishAt"] for item in desk.read("ja")["items"]], [publish_at] * 2)

    def test_schedule_history_keeps_channel_order_and_interrupted_prompt(self):
        desk = YouTubeSchedule(self.yt)
        prompts = [f"{number}日後から\n1日2本" for number in range(12)]
        for prompt in prompts:
            desk.plan("ja", {"prompt": prompt, "format": "short"})
        with self.assertRaises(ValueError):
            desk.plan("en", {"prompt": " "})
        with patch.object(desk, "read", side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
            desk.plan("en", {"prompt": "  Every Tuesday\nAt noon  "})
        self.assertEqual(desk.history("en")["items"][0]["status"], "running")
        desk = YouTubeSchedule(self.yt)
        interrupted, = desk.history("en")["items"]
        self.assertEqual((interrupted["prompt"], interrupted["status"]), ("  Every Tuesday\nAt noon  ", "interrupted"))
        first = desk.history("ja")
        second = desk.history("ja", first["nextBefore"])
        self.assertIsNone(second["nextBefore"])
        items = first["items"] + second["items"]
        self.assertEqual([item["prompt"] for item in items], prompts[::-1])
        self.assertTrue(all(item["status"] == "no_changes" and item["changeCount"] == 0 for item in items))
        with self.assertRaisesRegex(ValueError, "実行履歴を読み直してください"):
            desk.history("ja", "bad")

    def test_plan_references_both_channels_without_changing_the_other(self):
        desk = YouTubeSchedule(self.yt)
        when = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        draft = (datetime.fromisoformat(when) + timedelta(hours=1)).isoformat()
        published = (datetime.fromisoformat(when) - timedelta(days=2)).isoformat()

        def video(ident, **values):
            return dict({"id": ident, "videoId": ident, "format": "landscape", "themeId": "theme:1",
                         "caseId": self.case_id, "runId": ident, "observed": True, "status": "ready",
                         "canSchedule": True, "publishAt": None, "publishedAt": None}, **values)

        target = {"channel": {"id": "target"}, "readError": None,
                  "items": [video("target", japaneseMasterRunId="reference-draft")]}
        reference = {"channel": {"id": "reference"}, "readError": "partial read",
                     "items": [video("reference-draft"),
                               video("reference-short", format="short", shortRunId="reference-draft", publishAt=when),
                               video("reference-public", canSchedule=False, publishedAt=published),
                               video("reference-missing", status="missing", canSchedule=False)]}
        model = {"id": "gpt-6.2-sol", "modelId": "gpt-6.2-sol", "family": "Sol", "effort": "high", "available": True}
        data = {"prompt": "別言語と同じ順で", "referenceDrafts": [{"id": "reference-draft", "publishAt": draft},
                                                               {"id": "target", "publishAt": draft}]}

        for lang, other in (("en", "ja"), ("ja", "en")):
            with (
                self.subTest(lang=lang),
                patch.object(desk, "read", side_effect=lambda channel, **_: target if channel == lang else reference),
                patch("youtube_schedule.list_models", return_value=[model]),
                patch("youtube_schedule.search_themes", return_value=[]),
                patch("youtube_schedule._call_writer") as writer,
            ):
                writer.return_value = ({"message": "", "changes": [
                    {"id": "target", "publishAt": when, "reason": "別言語の順番"}]}, None)
                result = desk.plan(lang, data)
                payload = json.loads(writer.call_args.args[0]["prompt"].split("\n\n")[-1])
                self.assertEqual([change["id"] for change in result["changes"]], ["target"])
                self.assertNotIn("draftPublishAt", payload["videos"][0])
                self.assertEqual(payload["videos"][0]["japaneseMasterRunId"], "reference-draft")
                context = payload["referenceChannel"]
                self.assertEqual((context["lang"], context["status"]), (other, "incomplete"))
                items = {item["id"]: item for item in context["videos"]}
                self.assertEqual(set(items), {"reference-draft", "reference-short", "reference-public"})
                self.assertFalse(any(item["canSchedule"] for item in items.values()))
                self.assertEqual(items["reference-draft"]["draftPublishAt"], draft)
                self.assertEqual(items["reference-short"]["publishAt"], when)
                self.assertEqual(items["reference-public"]["publishedAt"], published)
                writer.return_value[0]["changes"][0]["id"] = "reference-draft"
                with self.assertRaisesRegex(ValueError, "対象動画と日時を照合できませんでした"):
                    desk.plan(lang, data)
        self.assertEqual(self.google.schedule_writes, [])

    def test_schedule_rechecks_external_changes_and_keeps_idempotency(self):
        self.google.privacy = "private"
        video = "abcDEF-1234"
        job = self.yt.register(self.case_id, self.run, "ja", {"videoId": video, "channelId": self.google.channel_id})
        original = datetime.now(timezone.utc) + timedelta(hours=2)
        desired = original + timedelta(hours=1)
        desk = YouTubeSchedule(self.yt)
        self.google.scheduled[video] = original.isoformat()
        command = {"channelId": self.google.channel_id, "changes": [
            {"id": job["id"], "videoId": video, "publishAt": desired.isoformat(), "expectedPublishAt": None},
        ]}
        self.assertTrue(desk.apply("ja", command)["items"][0]["queued"])
        self.now()
        self.assertIn("YouTube側で公開予定が変わりました", desk.progress("ja")["items"][0]["error"])
        self.assertEqual(self.google.schedule_writes, [])
        self.google.scheduled[video] = desired.isoformat()
        self.assertTrue(desk.apply("ja", command)["items"][0]["queued"])
        self.now()
        self.assertIsNone(desk.progress("ja")["items"][0]["error"])
        self.assertEqual(self.google.schedule_writes, [])
        command["changes"][0]["publishAt"] = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        self.assertIn("未来の日時", desk.apply("ja", command)["items"][0]["error"])

    def test_schedule_verification_resumes_with_reads_only_after_a_lost_response(self):
        self.google.privacy = "private"
        video = "abcDEF-1234"
        job = self.yt.register(self.case_id, self.run, "ja", {"videoId": video, "channelId": self.google.channel_id})
        desired = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
        self.yt.action(job["id"], "schedule", {"lang": "ja", "channelId": self.google.channel_id,
                       "videoId": video, "publishAt": desired, "expectedPublishAt": None})
        with patch.object(self.google, "schedule", side_effect=RemoteError(0)) as send:
            self.now()
            self.start()
            self.now()
            self.assertEqual((self.row()["action"], self.row()["error"]), ("schedule", None))
            self.google.scheduled[video] = desired
            self.now()
            send.assert_called_once()
        self.assertEqual((self.row()["action"], self.row()["error"]), (None, None))

    def test_refresh_keeps_real_schedule_mismatches_and_clears_confirmed_warnings(self):
        self.google.privacy = "private"
        video = "abcDEF-1234"
        job = self.yt.register(self.case_id, self.run, "ja", {"videoId": video, "channelId": self.google.channel_id})
        desk = YouTubeSchedule(self.yt)
        instant = datetime.now(timezone.utc) + timedelta(hours=2)
        desired, different = instant.isoformat(), (instant + timedelta(hours=1)).isoformat()
        self.yt.action(job["id"], "schedule", {"lang": "ja", "channelId": self.google.channel_id,
                       "videoId": video, "publishAt": desired, "expectedPublishAt": None})
        with patch.object(self.google, "schedule") as send:
            self.now()
            self.google.scheduled[video] = different
            with self.ledger.db() as db:
                db.execute("UPDATE youtube_jobs SET action_data=json_set(action_data,'$.verifyUntil',0)")
            self.now()
            self.assertEqual(self.row()["error"], SCHEDULE_UNCONFIRMED)
            self.assertEqual(desk.refresh("ja", {})["items"][0]["error"], SCHEDULE_UNCONFIRMED)
            with patch.object(self.google, "placement_videos", side_effect=RemoteError(503)):
                self.assertTrue(desk.refresh("ja", {})["readError"])
            self.assertEqual(self.row()["error"], SCHEDULE_UNCONFIRMED)
            self.google.scheduled[video] = desired
            self.assertIsNone(desk.read("ja")["items"][0]["error"])
            self.assertEqual(self.row()["error"], SCHEDULE_UNCONFIRMED)
            self.assertIsNone(desk.refresh("ja", {})["items"][0]["error"])
            self.assertIsNone(self.row()["error"])
            send.assert_called_once()
        with self.ledger.db() as db:
            db.execute("UPDATE youtube_jobs SET error=?", (LEGACY_SCHEDULE_ERROR,))
        del self.google.scheduled[video]
        self.assertEqual(desk.refresh("ja", {})["items"][0]["error"], LEGACY_SCHEDULE_ERROR)
        self.google.privacy = "public"
        self.assertIsNone(desk.refresh("ja", {})["items"][0]["error"])
        self.assertIsNone(self.row()["error"])

    def test_schedule_updates_only_status_and_preserves_writable_flags(self):
        api = YouTubeAPI()
        resource = {"id": "abcDEF-1234", "status": {"privacyStatus": "private", "embeddable": True,
                    "selfDeclaredMadeForKids": False, "uploadStatus": "processed", "publicStatsViewable": True}}
        publish_at = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        with patch.object(api, "request") as request:
            api.schedule("access", resource, publish_at)
            self.assertTrue(request.call_args.args[1].endswith("/videos?part=status"))
            self.assertEqual(request.call_args.kwargs["body"], {"id": resource["id"], "status": {
                "privacyStatus": "private", "embeddable": True, "selfDeclaredMadeForKids": False,
                "publicStatsViewable": True, "publishAt": publish_at}})
            request.reset_mock()
            with self.assertRaises(ValueError):
                api.schedule("access", resource, (datetime.now(timezone.utc) - timedelta(days=1)).isoformat())
            request.assert_not_called()

    def test_description_links_are_unique_in_new_and_existing_drafts(self):
        current = "https://plunode.net/en/t/theme%3A1?krev=3"
        old = "https://plunode.net/?ktheme=theme%3A1&krev=3"
        other_version = "https://plunode.net/?ktheme=theme%3A1&krev=2"
        reference = "https://example.org/source"
        unlabeled = "https://example.org/other"
        with self.ledger.db() as db:
            db.execute("UPDATE runs SET plan=?", (json.dumps({"titles": {"en": "Look"}, "sources": [
                {"title": "Theme", "url": old}, {"title": reference, "url": reference},
                {"title": "Original reference", "url": reference}, {"title": unlabeled, "url": unlabeled},
                {"title": "Another revision", "url": other_version},
            ]}),))
        draft = self.yt.draft(self.case_id, self.run, "en")
        self.assertEqual(draft["description"], f"Look\n\n{current}\n\nReferences\nOriginal reference\n{reference}"
                         f"\n\n{unlabeled}\n\nAnother revision\n{other_version}")

        previous = (f"Introduction\n\n{current}\n\n{old}\n{old}\n\nOriginal reference\n{reference}"
                    f"\n\n{unlabeled}\n{unlabeled}\n\n{other_version}\n\nVoice credit")
        self.yt.save_draft(self.case_id, self.run, "en", dict(draft, description=previous))
        cleaned = self.yt.clean_draft_links(self.case_id, self.run, "en", {"description": previous})
        self.assertEqual(cleaned["description"], f"Introduction\n\n{current}\n\nOriginal reference\n{reference}"
                         f"\n\n{unlabeled}\n\n{other_version}\n\nVoice credit")
        self.assertEqual(self.yt.clean_draft_links(self.case_id, self.run, "en", cleaned), cleaned)
        self.assertEqual(self.yt.draft(self.case_id, self.run, "en")["description"], previous)

    def test_registered_video_description_update_and_concurrent_edit(self):
        video = "abcDEF-1234"
        job = self.yt.register(self.case_id, self.run, "ja", {
            "videoId": video, "channelId": self.google.channel_id, "confirmLanguage": True,
        })["id"]
        original_draft = self.yt.draft(self.case_id, self.run, "ja")
        current = self.yt.current_description(job)
        self.assertEqual((current["description"], current["title"], current["videoId"]),
                         ("Published description", "Published title", video))
        self.assertEqual(self.google.description_writes, [])
        request = {"videoId": video, "expectedVersion": current["version"], "description": "Updated description"}
        with self.assertRaisesRegex(ValueError, "動画を確認"):
            self.yt.action(job, "description", dict(request, videoId="otherVid123"))
        with self.assertRaisesRegex(ValueError, "5,000"):
            self.yt.action(job, "description", dict(request, description="x" * 5001))
        self.yt.action(job, "description", request)
        self.now()
        self.assertEqual(self.google.description_writes, [(video, "Updated description")])
        self.assertEqual(self.row()["privacy"], "unlisted")
        self.assertEqual(self.ledger.list_cases()[0]["activity"]["kind"], "youtube_description")
        self.assertEqual(self.yt.draft(self.case_id, self.run, "ja"), original_draft)

        # A retry after a lost response sees the intended description already present.
        self.yt.action(job, "description", request)
        self.now()
        self.assertEqual(len(self.google.description_writes), 1)

        current = self.yt.current_description(job)
        self.yt.action(job, "description", dict(request, expectedVersion=current["version"], description="Another edit"))
        self.google.description = "Edited in YouTube Studio"
        self.now()
        self.assertEqual(self.google.description, "Edited in YouTube Studio")
        self.assertIsNone(self.row()["action"])
        self.assertIn("YouTube側で概要欄が変更", self.row()["error"])

        with self.ledger.db() as db:
            db.execute("UPDATE youtube_accounts SET scopes=?", (READ,))
        with self.assertRaisesRegex(ValueError, "管理権限"):
            self.yt.action(job, "description", request)
        self.assertEqual(self.yt.current_description(job)["description"], "Edited in YouTube Studio")

    def test_description_wire_preserves_other_mutable_snippet_fields(self):
        api = YouTubeAPI()
        snippet = {"title": "Original title", "categoryId": "27", "tags": ["one", "two"], "defaultLanguage": "en",
                   "defaultAudioLanguage": "ja-JP"}
        resource = {"id": "abcDEF-1234", "snippet": dict(snippet, channelId=self.google.channel_id,
                    description="Before"), "status": {"privacyStatus": "unlisted"}}
        with patch.object(api, "request") as request:
            api.change_description("test-token", resource, "After")
        request.assert_called_once_with("PUT", "https://www.googleapis.com/youtube/v3/videos?part=snippet",
                                        token="test-token", body={"id": "abcDEF-1234",
                                                                  "snippet": dict(snippet, description="After")})

    def test_new_and_legacy_drafts_get_metadata_without_manual_selection(self):
        japanese = self.yt.draft(self.case_id, self.run, "ja")
        english = self.yt.draft(self.case_id, self.run, "en")
        self.assertEqual(japanese["tags"], ["Plunode", "題材", "観察"])
        self.assertEqual(english["tags"], ["Plunode", "Look"])
        self.assertEqual(japanese["categoryId"], "27")
        self.assertEqual(english["categoryId"], "27")

        old_draft = {key: value for key, value in japanese.items() if key not in ("tags", "categoryId")}
        old_draft["madeForKids"] = None
        with self.ledger.db() as db:
            db.execute("INSERT INTO youtube_drafts VALUES(?,?,?,?)", (self.case_id, self.run, "ja", json.dumps(old_draft)))
        self.assertEqual(self.yt.draft(self.case_id, self.run, "ja"), japanese)
        posted = self.yt.submit(self.case_id, self.run, "ja", {"channelId": self.google.channel_id, "metadata": old_draft})
        self.assertIs(posted["metadata"]["madeForKids"], False)
        self.assertEqual(posted["metadata"]["categoryId"], "27")
        self.assertEqual(posted["metadata"]["tags"], ["Plunode", "題材", "観察"])

        override = dict(english, tags=[], categoryId="28", madeForKids=True)
        fields = {key: value for key, value in override.items() if key != "suggestedTags"}
        self.assertEqual(self.yt.save_draft(self.case_id, self.run, "en", override), fields)
        self.assertEqual(self.yt.draft(self.case_id, self.run, "en"), override)
        self.assertEqual(metadata(override, "en"), fields)

    def test_tags_prepared_by_author_are_language_specific_and_can_be_suggested_again(self):
        with self.ledger.db() as db:
            db.execute("UPDATE runs SET editions=?", (json.dumps({
                "ja": {"youtubeTags": ["天体 観測", "映像編集", "Plunode"]},
                "en": {"youtubeTags": ["telescope mirror", "frame, cut", None]},
            }),))
        japanese = self.yt.draft(self.case_id, self.run, "ja")
        english = self.yt.draft(self.case_id, self.run, "en")
        self.assertEqual(japanese["tags"], ["Plunode", "天体 観測", "映像編集", "題材", "観察"])
        self.assertEqual(english["tags"], ["Plunode", "telescope mirror", "frame cut", "Look"])
        self.yt.save_draft(self.case_id, self.run, "en", dict(english, tags=["custom"]))
        saved = self.yt.draft(self.case_id, self.run, "en")
        self.assertEqual(saved["tags"], ["custom"])
        self.assertEqual(saved["suggestedTags"], english["tags"])

    def test_expiration_embeds_and_google_credentials(self):
        self.submit()
        for _ in range(3):
            self.now()
        with self.ledger.db() as db:
            db.execute("UPDATE youtube_jobs SET checked_at=1")
        self.assertFalse(self.row()["canEmbed"])
        self.yt.disconnect("ja")
        self.assertIsNone(self.row()["privacy"])
        with self.assertRaises(ValueError):
            checked_session("https://unrelated.example.org/upload/youtube/v3/videos?upload_id=opaque")

    def test_placement_list_labels_registered_video_and_exact_edition(self):
        self.yt.register(self.case_id, self.run, "ja", {
            "videoId": "abcDEF-1234", "channelId": self.google.channel_id, "confirmLanguage": True,
        })
        item, = self.yt.summary()["items"]
        self.assertEqual((item["title"], item["themeTitle"], item["format"], item["attempt"]),
                         ("観察", "題材", "landscape", 1))
        self.assertEqual(item["thumbnail"], f"/api/cases/{self.case_id}/runs/{self.run}/ja/thumbnail")
        self.assertTrue(item["canEmbed"])
        self.assertNotIn("metadata", item)

    def test_selected_captioned_variant_resumes_same_file_across_restart(self):
        original_media = self.ledger.media
        source = original_media(self.case_id,self.run,"ja","video.mp4").with_name("captioned.mp4")
        source.write_bytes(b"captioned movie")
        def medium(case_id, run, lang, name):
            if name == "captioned.mp4":
                return source
            return original_media(case_id,run,lang,name)
        with patch.object(self.ledger,"media",medium), patch("youtube_publication.CHUNK",4):
            data = {"metadata":self.yt.draft(self.case_id,self.run,"ja"),"channelId":self.google.channel_id,
                    "mediaVariant":"captioned"}
            data["metadata"]["madeForKids"] = False
            job = self.yt.submit(self.case_id,self.run,"ja",data)
            self.assertEqual(job["mediaVariant"],"captioned")
            self.now()
            self.now()
            self.assertEqual(self.google.data,b"capt")
            self.start()
            while self.row()["status"] != "ready":
                self.now()
            self.assertEqual(self.google.data,b"captioned movie")
            self.assertEqual(self.google.created,1)

    def test_expired_partial_can_restart_but_changed_file_cannot_continue(self):
        job = self.submit()
        self.now()
        self.google.expired = True
        self.now()
        self.assertEqual(self.row()["status"],"queued")
        self.google.expired = False
        self.now()
        (self.ledger.folder/"cases"/self.case_id/self.run/"ja"/"video.mp4").write_bytes(b"replacement")
        self.now()
        self.assertEqual(self.row()["status"],"attention")
        self.assertEqual(self.google.data,b"")
        self.assertEqual(self.yt.action(job["id"],"cancel",{})["status"],"failed")

    def test_upload_wire_uses_explicit_privacy_and_308_remote_offset(self):
        wire = YouTubeAPI()
        url = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=test"
        wire.request = Mock(return_value=(200,{"Location":url},{}))
        values = self.yt.draft(self.case_id,self.run,"ja")
        self.assertEqual(wire.initiate("access",values,100),url)
        request = wire.request.call_args
        self.assertIn("notifySubscribers=false",request.args[1])
        self.assertEqual(request.kwargs["body"]["status"]["privacyStatus"],"unlisted")
        self.assertIs(request.kwargs["body"]["status"]["selfDeclaredMadeForKids"], False)
        self.assertEqual(request.kwargs["body"]["snippet"]["categoryId"], "27")
        self.assertEqual(request.kwargs["body"]["snippet"]["tags"], ["Plunode", "題材", "観察"])
        wire.request.return_value = (308,{"Range":"bytes=0-40"},{})
        self.assertEqual(wire.transfer("access",url,100),(41,None))
        self.assertEqual(wire.request.call_args.kwargs["headers"]["Content-Range"],"bytes */100")
        wire.request.return_value = (308,{"Range":"bytes=0-100"},{})
        with self.assertRaises(ValueError):
            wire.transfer("access",url,100,offset=41,chunk=b"x")

    @unittest.skipUnless(os.name=="nt","Windows DPAPI")
    def test_windows_secret_storage(self):
        vault = WindowsSecrets()
        protected = vault.seal("test-only")
        self.assertNotIn(b"test-only",protected)
        self.assertEqual(vault.open(protected),"test-only")


if __name__ == "__main__":
    unittest.main()
