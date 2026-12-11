import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import wave

import numpy as np

import media
from author_say import common_japanese_reading
from speech_reading import apply_readings, validate_readings


class SceneReadingTest(unittest.TestCase):
    def test_common_number_readings_and_explicit_exceptions(self):
        self.assertEqual(common_japanese_reading("残り5分。あと５分で、数字は８。8と8。"),
                         "残りゴフン。あとゴフンで、数字はハチ。ハチとハチ。")
        for text in ("15分", "５０５分", "1.5分", "5分の1", "５分の一", "5分割", "5分咲き",
                     "5分5分", "3割5分", "18", "１８", "8日", "8分", "8つ", "8.5", "0.8", "型番A8"):
            with self.subTest(text=text):
                self.assertEqual(common_japanese_reading(text), text)
        manual = apply_readings("勝率は5分。", [{"text": "5分", "kana": "ごぶ"}])
        self.assertEqual(common_japanese_reading(manual), "勝率はゴブ。")

    def test_canonical_map_repeated_surface_and_single_pass(self):
        sentence = "一日と一日、そしてつい。"
        words = validate_readings(sentence, [
            {"text": "一日", "kana": "ツイタチ"},
            {"text": "つい", "kana": "おもわず"},
            {"text": "一日", "kana": "ﾂｲﾀﾁ"},
        ])
        self.assertEqual(len(words), 2)
        self.assertEqual(apply_readings(sentence, words), "ツイタチとツイタチ、そしてオモワズ。")
        self.assertEqual(apply_readings("一日とつい", [{"text": "一日", "kana": "ついたち"}, words[1]]),
                         "ツイタチとオモワズ")
        self.assertEqual(validate_readings(sentence, None), [])
        spaced = "HD  84406を観測した。"
        entry = {"text": "HD  84406", "kana": "ほし"}
        self.assertEqual(media._utterances({"narration": spaced, "readings": [entry]}, "ja"),
                         [("HD 84406を観測した。", "ホシを観測した。")])
        self.assertEqual(media._utterances({"narration": "鏡は十八枚。", "readings": [
            {"text": "十八枚", "kana": "じゅうはちまい"}]}, "ja"), [("鏡は十八枚。", "鏡はジュウハチマイ。")])

    def test_problematic_entries_are_rejected_before_synthesis(self):
        for bad in [
            [{"text": "二日", "kana": "ふつか"}], [{"text": "一日", "kana": "1にち"}],
            [{"text": "一日", "kana": "ー"}], [{"text": "一日", "kana": ""}],
            [{"text": "一日", "kana": "ついたち"}, {"text": "一日", "kana": "いちにち"}],
            [{"text": "一日", "kana": "ついたち"}, {"text": "日", "kana": "ひ"}],
            [{"text": "一日。", "kana": "ついたち"}], {}, ["一日"],
        ]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                validate_readings("一日。", bad)
        with self.assertRaises(ValueError):
            validate_readings("一" * 200, [{"text": "一", "kana": "あ" * 20}])

    def test_long_captions_keep_the_corrected_term_intact(self):
        term = "ジェームズウェッブ宇宙望遠鏡"
        caption = "あ" * 20 + term + "い" * 24 + "。"
        rules = [{"text": term, "kana": "ジェイダブリューエスティー"}]
        lines = media._utterances({"narration": caption, "readings": rules}, "ja")
        self.assertEqual("".join(text for text, _ in lines), caption)
        self.assertEqual("".join(sound for _, sound in lines), caption.replace(term, rules[0]["kana"]))
        self.assertTrue(any(term in text for text, _ in lines))
        self.assertTrue(all(text == sound for text, sound in media._utterances({"narration": caption}, "ja")))
        self.assertEqual(media._utterances({"narration": "One star.", "readings": rules}, "en"),
                         [("One star.", "One star.")])

    def test_aivis_comparison_keeps_its_own_style_and_native_timing(self):
        queries = []
        syntheses = []

        def engine_request(base, route, params=None, data=None, timeout=60):
            if route == "/engine_manifest":
                return b'{"name":"AivisSpeech Engine"}'
            if route == "/version":
                return b'"1.3.1"'
            if route == "/speakers":
                return b'[{"name":"Voice","styles":[{"id":-123,"name":"Normal","type":"talk"}]}]'
            if route == "/audio_query":
                queries.append((base, params))
                return b'{"speedScale":0.93,"prePhonemeLength":0.17,"tempoDynamicsScale":1.1}'
            syntheses.append((base, json.loads(data)))
            wav = io.BytesIO()
            media._save_wav(wav, np.arange(3000 if base == media.AIVIS_ENGINE else 4000, dtype="<i2"))
            return wav.getvalue()

        readings = [{"text": "一日", "kana": "ついたち"}]
        with TemporaryDirectory() as folder, patch.object(media, "media_home", return_value=Path(folder)), \
                patch.object(media, "_voicevox", return_value=("voicevox", 1, "test")), \
                patch.object(media, "_request", side_effect=engine_request):
            self.assertEqual(media.aivis_styles(), [{"id": -123, "label": "Voice（Normal）"}])
            default = media.preview_reading("一日。", readings)
            alternative = media.preview_reading("一日。", readings, provider="aivis", style_id=-123)
            self.assertNotEqual(default, alternative)
            with self.assertRaisesRegex(ValueError, "話者とスタイル"):
                media.preview_reading("一日。", readings, provider="aivis", style_id=999)
        self.assertEqual(queries, [
            ("voicevox", {"speaker": 1, "text": "ツイタチ。"}),
            (media.AIVIS_ENGINE, {"speaker": -123, "text": "ツイタチ。"}),
        ])
        self.assertEqual(syntheses[0][1]["speedScale"], 1.02)
        self.assertEqual(syntheses[1][1], {
            "speedScale": 0.93, "prePhonemeLength": 0.17, "tempoDynamicsScale": 1.1,
            "outputSamplingRate": 24000, "outputStereo": False,
        })

    def test_cache_and_preview_use_the_actual_pronunciation(self):
        def audio_request(base, route, params, data=b""):
            if route == "/audio_query":
                queries.append(params["text"])
                return b"{}"
            result = io.BytesIO()
            media._save_wav(result, np.arange(4000, dtype="<i2"))
            return result.getvalue()

        queries = []
        with TemporaryDirectory() as folder, patch.object(media, "media_home", return_value=Path(folder)), \
                patch.object(media, "_voicevox", return_value=("local", 1, "test")), \
                patch.object(media, "_request", side_effect=audio_request):
            date = [{"text": "一日", "kana": "ついたち"}]
            duration = [{"text": "一日", "kana": "いちにち"}]
            with ThreadPoolExecutor(max_workers=2) as workers:
                previews = list(workers.map(lambda _: media.preview_reading("一日。", date), range(2)))
            self.assertEqual(previews[0], previews[1])
            first = previews[0]
            self.assertEqual(media.preview_reading("一日。", date), first)
            media.preview_reading("一日。", duration)
            self.assertEqual(queries, ["ツイタチ。", "イチニチ。"])
            with wave.open(io.BytesIO(first), "rb") as audio:
                self.assertEqual((audio.getnchannels(), audio.getframerate(), audio.getsampwidth()), (1, 24000, 2))
                self.assertGreater(audio.getnframes(), 0)


if __name__ == "__main__":
    unittest.main()
