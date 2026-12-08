"""Create an audition from the exact picture stream and subtitles of a finished edition."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

import numpy as np

from author_files import plain_path, read_text
from direct_production import captions, movie_duration
import media


def _ffmpeg(arguments, *, stdin=None):
    try:
        result = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", *arguments],
                                input=stdin, capture_output=True, timeout=180,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired as error:
        raise RuntimeError("音声候補の書き出しがタイムアウトしました。") from error
    if result.returncode:
        raise RuntimeError("音声候補を書き出せませんでした。" + result.stderr.decode(errors="replace")[:240])
    return result.stdout


def _fit(speech, length):
    # Decompose speed-ups so each atempo pass stays within its interpolation range.
    count = max(1, int(np.ceil(np.log2(len(speech) / length * 1.02))))
    rate = (len(speech) / length * 1.02) ** (1 / count)
    adjusted = _ffmpeg(["-f", "s16le", "-ar", str(media.RATE), "-ac", "1", "-i", "pipe:0",
                        "-af", ",".join([f"atempo={rate:.7f}"] * count), "-f", "s16le", "pipe:1"],
                       stdin=speech.tobytes())
    if not adjusted:
        raise ValueError("字幕の表示時間が短すぎるため、音声候補を合わせられません。")
    return np.frombuffer(adjusted, dtype="<i2")[:length]


def render(source, output, profile, progress, scene_readings=None):
    source, output = Path(source), Path(output)
    movie = plain_path(source, source / "video.mp4")
    duration = movie_duration(movie)
    subtitles = plain_path(source, source / "subtitles.srt")
    timings, lines = captions(read_text(source, subtitles, 8_000_000), duration, "ja")
    if not lines:
        raise ValueError("語りの字幕がある完成動画を選んでください。")
    original_timings = source / "timings.json"
    saved_timings = (json.loads(read_text(source, original_timings, 8_000_000))
                     if original_timings.is_file() else timings)
    scene_readings = scene_readings or {}
    voice, engine = media._voice("ja", profile)
    mix = np.zeros(int(np.ceil(duration * media.RATE)), dtype="<i2")
    fitted = 0
    for i, (timing, line) in enumerate(zip(timings, lines)):
        progress(f"字幕から語りを合成中 {i+1}/{len(lines)}")
        narration = " ".join(line["ja"]["narration"].split())
        if not narration:
            continue
        at = timing["start"]
        scene = next((entry["id"] for entry in saved_timings if entry["start"] <= at < entry["end"]), None)
        applicable = [item for item in scene_readings.get(scene, []) if item["text"] in narration]
        spoken = media.apply_readings(narration, media.validate_readings(narration, applicable))
        speech = media._speech(spoken, "ja", voice, engine)
        start = round(timing["start"] * media.RATE)
        limit = min(timing["end"], timings[i+1]["start"]) if i + 1 < len(timings) else timing["end"]
        slot = round(limit * media.RATE) - start
        if slot <= 0:
            raise ValueError("同じ時刻に始まる別の字幕があり、語りを合わせられません。")
        if len(speech) > slot:
            speech = _fit(speech, slot)
            fitted += 1
        mix[start:start+len(speech)] = speech
    progress("元の映像と候補の語りを書き出し中")
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output, prefix=".voice-candidate-") as scratch:
        stage = Path(scratch)
        media._save_wav(stage / "voice.wav", mix)
        trial = stage / "video.mp4"
        _ffmpeg(["-protocol_whitelist", "file", "-f", "mov", "-i", str(movie), "-i", str(stage / "voice.wav"),
                 "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart",
                 str(trial)])
        movie_duration(trial)
        shutil.copyfile(subtitles, stage / "subtitles.srt")
        (stage / "timings.json").write_text(json.dumps(saved_timings), encoding="utf-8")
        if (source / "contact-sheet.png").is_file():
            shutil.copyfile(plain_path(source, source / "contact-sheet.png"), stage / "contact-sheet.png")
            (stage / "contact-sheet.png").replace(output / "contact-sheet.png")
        for name in ("timings.json", "subtitles.srt", "video.mp4"):
            (stage / name).replace(output / name)
    return {"timings": saved_timings, "fittedCues": fitted}
