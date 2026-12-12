"""Make locally installed sound effects available in an isolated film workspace."""
from contextlib import contextmanager
import hashlib
import io
import json
import logging
from pathlib import Path, PurePosixPath
import re
import shutil
import tempfile
import threading
import unicodedata
import wave
from zipfile import BadZipFile, ZipFile

from author_brief import _json, _store
from author_files import plain_path, read_bytes, read_text
from setup_media import media_home

HERE = Path(__file__).resolve().parent
LICENSE = "https://99sounds.org/license/"
PACKS = {
    "99Sounds_Cinematic_Electronica.zip": ("electronica", "Cinematic Electronica",
                                         "https://99sounds.org/cinematic-electronica/"),
    "99Sounds_Cinematic_Transitions.zip": ("transitions", "Cinematic Transitions",
                                         "https://99sounds.org/transition-sound-effects/"),
    "99Sounds_City_Sounds.zip": ("city", "City Sounds", "https://99sounds.org/city-sounds/"),
    "99Sounds Nature Sounds.zip": ("nature", "Nature Sounds", "https://99sounds.org/nature-sounds/"),
    "99Sounds_Water_Sounds.zip": ("water", "Water Sounds", "https://99sounds.org/water-sounds/"),
    "Owlish Media Sound Effects.zip": ("owlish-foley", "OwlishMedia Foley",
                                       "https://opengameart.org/node/86682"),
    "Various Paper Sound Effects.zip": ("paper", "Various Paper Sound Effects",
                                         "https://opengameart.org/content/various-paper-sound-effects"),
}
CC0_CREATORS = {"owlish-foley": "OwlishMedia", "paper": "Luckius"}
CC0 = "https://creativecommons.org/publicdomain/zero/1.0/"
USES = {
    "Atmos": "持続音・一度だけ鳴らす空気感",
    "Atmos Loops": "繰り返せる持続音・背景",
    "Melodic Loops": "旋律とリズムのある短いループ",
    "Bass Loops": "低音とリズムのある短いループ",
    "Stabs": "短いアクセント・図解の動き",
    "Animals": "動物の鳴き声・動作",
    "Forest": "森の環境音・背景",
    "Rain": "雨の環境音・背景",
    "Water": "小川・水辺の環境音",
    "Wind": "草や木に当たる風・屋外の環境音",
    "Paper": "紙をめくる・本や資料を扱う・鉛筆で書く",
    "Cloth, Rustle": "布や衣服のこすれ・ファスナー",
    "Footsteps": "足音・床や地面に合わせる動作音",
    "Impacts": "物の打音・叩く・こする",
    "Misc Foley": "手元の小物や机まわりを扱う音",
}
PACK_USES = {
    "transitions": "場面転換・図解の動き",
    "city": "街・交通・人の気配・屋外や屋内の環境音",
    "water": "流れ・波・しずくなどの水音",
    "paper": "紙・地図を扱う・紙を裂く・丸める",
}
NOTES = {
    "Serenity One Shot_C.wav": "明るめの持続音。説明や図が開く場面に試せる。",
    "Beginning One Shot_E.wav": "徐々に広がる響き。段落の切り替えに試せる。",
    "Sweety Synth Loop_100 BPM Dmin.wav": "旋律のあるループ。図解を軽く動かす場面の候補。",
    "Messages One Shot.wav": "短い表情を付ける候補。冒頭の一部を図解の動きに合わせられる。",
    "Starlight One Shot_G.wav": "高域の短いアクセント。小さく使う候補。",
    "Transition 01.wav": "短い動きには元ファイルの0.55〜1.80秒を試せる。",
    "Transition 43.wav": "短い動きには元ファイルの1.36〜2.51秒を試せる。",
    "pageturn1.wav": "ページをめくる音。記事や古い資料を開く動きの候補。",
    "pageturn2.wav": "ページをめくる音。pageturn1とは別のテイク。",
    "paper-sketchbook-page-flips-1.wav": "スケッチブックの紙をめくる音。",
    "paper-sketchbook-page-flips-2.wav": "スケッチブックの紙をめくる音。別テイク。",
    "pencil-scratch-1.wav": "鉛筆が紙を引っかく音。記入や描画の動きに合わせられる。",
    "pencil-scratch-2.wav": "鉛筆が紙を引っかく音。別テイク。",
    "Paper Ripped - 1.wav": "紙を裂く音。",
    "Paper Crushed - 1.wav": "紙を丸める音。",
    "Paper Crushed - 2.wav": "紙を丸める音。別テイク。",
}
MAX_WAV = 256 * 1024 * 1024


def library_home():
    return media_home() / "sound-effects"


def collect_originals(workspace):
    """Publish only WAVs the author explicitly included in the finished delivery."""
    folder = workspace / "output/shared-sfx"
    try:
        plain_path(workspace, folder, directory=True)
        candidates = list(folder.glob("*.wav"))
    except FileNotFoundError:
        return
    except (OSError, ValueError) as error:
        logging.getLogger(__name__).warning("共有用の効果音フォルダを読み込めません: %s", error)
        return
    for path in candidates:
        try:
            data = read_bytes(workspace, path, 16 * 1024 * 1024)
            with wave.open(io.BytesIO(data)) as wav:
                frames = wav.getnframes()
                frame_size = wav.getsampwidth() * wav.getnchannels()
                if (not frames or not wav.getframerate() or frames * frame_size > len(data)
                        or len(wav.readframes(frames)) != frames * frame_size):
                    raise ValueError("PCMの音データを確認してください。")
            root = library_home() / "originals"
            root.mkdir(parents=True, exist_ok=True)
            archive = root / (hashlib.sha256(data).hexdigest() + ".zip")
            if archive.exists():
                continue
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                staged = Path(tmp) / "sound.zip"
                with ZipFile(staged, "w") as z:
                    z.writestr(path.name, data)
                staged.replace(archive)
        except (EOFError, OSError, RuntimeError, ValueError, wave.Error) as error:
            logging.getLogger(__name__).warning("効果音 %s を共有できません: %s", path.name, error)


def _entries(archive, pack):
    code, title, url = pack
    with ZipFile(archive) as z:
        for item in z.infolist():
            name = PurePosixPath(item.filename)
            if (name.suffix.lower() != ".wav" or "__MACOSX" in name.parts or name.name.startswith("._")
                    or (code not in PACK_USES and name.parent.name not in USES)):
                continue
            if not 0 < item.file_size <= MAX_WAV:
                raise ValueError(f"効果音のファイルサイズを確認してください: {name.name}")
            slug = unicodedata.normalize("NFKD", name.stem).encode("ascii", errors="ignore").decode()
            slug = re.sub(r"[^a-z0-9]+", "-", slug.lower()).strip("-")
            if len(slug) > 48:
                slug = slug[:48].rstrip("-") + "-" + hashlib.sha256(item.filename.encode()).hexdigest()[:10]
            category = "Paper" if code == "paper" else name.parent.name
            creator = CC0_CREATORS.get(code)
            effect = {"id": f"{code}-{slug}", "name": name.stem, "category": category,
                      "use": PACK_USES.get(code) or USES[category], "pack": title,
                      "source": url, "license": CC0 if creator else LICENSE, "bytes": item.file_size}
            if creator:
                effect["creator"] = creator
            if name.name in NOTES:
                effect["note"] = NOTES[name.name]
            try:
                with z.open(item) as stream, wave.open(stream) as audio:
                    effect["seconds"] = round(audio.getnframes() / audio.getframerate(), 2)
            except (EOFError, wave.Error):
                # Some packs use WAVEFORMATEXTENSIBLE, unreadable by Python 3.11's wave.
                pass
            yield effect, archive, item


def install(archives, *, reference=False, dest=None):
    dest = Path(dest) if dest is not None else library_home()
    dest.mkdir(parents=True, exist_ok=True)
    for src in map(Path, archives):
        pack = PACKS.get(src.name)
        if pack is None:
            raise ValueError(f"この素材パックは登録できません: {src.name}")
        entries = list(_entries(src, pack))
        if not entries:
            raise ValueError(f"この素材パックを読み込めません: {src.name}")
        registration = dest / (src.name + ".json")
        if reference:
            _json(registration, {"archive": str(src.resolve(strict=True))})
        else:
            with tempfile.TemporaryDirectory(dir=dest, prefix=".import-") as tmp:
                staged = Path(tmp) / src.name
                shutil.copyfile(src, staged)
                with ZipFile(staged) as z:
                    damaged = z.testzip()
                if damaged:
                    raise ValueError(f"この素材パックを読み込めません: {src.name}")
                staged.replace(dest / src.name)
            registration.unlink(missing_ok=True)
        print(f"{pack[1]}: {len(entries)} 本")


def prepare(workspace, root=None):
    root = Path(root) if root is not None else library_home()
    records = {}
    for filename, pack in PACKS.items():
        try:
            registration = root / (filename + ".json")
            archive = (Path(json.loads(registration.read_bytes())["archive"])
                       if registration.is_file() else root / filename)
            if not archive.is_file():
                continue
            entries = list(_entries(archive, pack))
        except (BadZipFile, KeyError, OSError, TypeError, ValueError) as error:
            logging.getLogger(__name__).warning("効果音パック %s を読み込めません: %s", filename, error)
            continue
        for effect, path, member in entries:
            if effect["id"] in records:
                logging.getLogger(__name__).warning("重複する効果音IDを除きました: %s", effect["id"])
                continue
            records[effect["id"]] = (effect, path, member)
    for archive in (root / "originals").glob("*.zip"):
        try:
            with ZipFile(archive) as z:
                member, = z.infolist()
                name = PurePosixPath(member.filename).stem
                effect = {"id": "original-" + archive.stem, "name": name, "pack": "制作室の自作音",
                          "source": "Plunode 制作室", "bytes": member.file_size}
                records[effect["id"]] = (effect, archive, member)
        except (BadZipFile, OSError, ValueError) as error:
            logging.getLogger(__name__).warning("共有効果音 %s を読み込めません: %s", archive.name, error)
    if records:
        _json(workspace / "inputs/sfx-catalog.json", {"items": [records[key][0] for key in sorted(records)]})
        _store(workspace / "sfx.py", (HERE / "author_sfx_client.py").read_bytes())
    return records


def _deliver(target, record):
    effect, archive, member = record
    # Deliver at the workspace root. The sandboxed client moves the WAV into the project.
    with ZipFile(archive) as z:
        actual = z.getinfo(member.filename)
        if (actual.CRC, actual.file_size) != (member.CRC, member.file_size):
            raise ValueError("制作中に効果音パックが入れ替わりました。")
        with z.open(actual) as source, tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as output:
            temporary = Path(output.name)
            try:
                with output:
                    shutil.copyfileobj(source, output, length=1024 * 1024)
                temporary.replace(target)
            finally:
                temporary.unlink(missing_ok=True)
    return effect


@contextmanager
def service(workspace, records):
    if not records:
        yield
        return
    stop = threading.Event()

    def serve():
        while not stop.wait(.15):
            for pending in workspace.glob(".sfx-*.request"):
                if stop.is_set():
                    return
                if not re.fullmatch(r"\.sfx-[a-f0-9]{32}\.request", pending.name):
                    continue
                try:
                    key = read_text(workspace, pending, 1024).strip()
                    if key not in records:
                        raise ValueError("カタログにある効果音IDを指定してください。")
                    reply = _deliver(pending.with_suffix(".wav"), records[key])
                except (BadZipFile, KeyError, OSError, ValueError) as error:
                    reply = {"error": str(error)[:250]}
                try:
                    _json(pending.with_suffix(".result"), reply)
                    pending.unlink(missing_ok=True)
                except OSError:
                    if not workspace.is_dir():
                        return

    worker = threading.Thread(target=serve, daemon=True)
    worker.start()
    try:
        yield
    finally:
        stop.set()
        worker.join()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="制作室のローカル素材ライブラリに対応する効果音ZIPを登録します。")
    parser.add_argument("--reference", action="store_true", help="ZIPを元の場所に置いたまま登録します。")
    parser.add_argument("archives", nargs="+", type=Path)
    args = parser.parse_args()
    install(args.archives, reference=args.reference)
