"""Build independently playable listening MP3s with local FFmpeg/Flite."""
import argparse
import itertools
import json
import pathlib
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "audio"
RATE = 24000
GAP = bytes(int(RATE * 0.30) * 2)
DIALOGUE_GAP = bytes(int(RATE * 0.42) * 2)
DEFAULT_VOICE = "rms"
PARTNER_VOICE = "awb"
VOICE_FILTER = (
    "atempo=0.90,highpass=f=95,"
    "equalizer=f=220:t=q:w=0.9:g=-3,equalizer=f=2400:t=q:w=1:g=2,"
    "acompressor=threshold=0.095:ratio=2:attack=10:release=90"
)


def ffmpeg(*args, audio=None):
    return subprocess.run(["ffmpeg", "-nostdin", "-v", "error", *args], input=audio, check=True,
                          stdout=subprocess.PIPE).stdout


def synthesize(voice, text, textfile):
    textfile.write_text(text.replace("’", "'"), encoding="ascii")
    return ffmpeg("-f", "lavfi", "-i", f"flite=textfile={textfile}:voice={voice}",
                  "-af", VOICE_FILTER, "-ar", str(RATE), "-ac", "1", "-f", "s16le", "pipe:1")


def encode(path, clips, gap=GAP):
    pcm = GAP + gap.join(clips) + GAP
    ffmpeg("-y", "-f", "s16le", "-ar", str(RATE), "-i", "pipe:0", "-c:a", "libmp3lame",
           "-af", "loudnorm=I=-20:TP=-3.5:LRA=7", "-ar", str(RATE),
           "-b:a", "96k", str(path), audio=pcm)


def main(final=False, only_missing=False, mock=None):
    data = ROOT / "data"
    fixed = final or bool(mock)
    if fixed:
        exam = "final-exam" if final else mock
        questions = json.loads((data / f"{exam}.json").read_text())["listening"]
    else:
        questions = json.loads((data / "listening.json").read_text())
    OUTPUT.mkdir(exist_ok=True)
    file_paths = []
    with tempfile.TemporaryDirectory(prefix="eiken-audio-") as temp:
        textfile = pathlib.Path(temp) / "line.txt"
        for item in questions:
            if item["part"] == 1 and not fixed:
                orders = list(itertools.permutations(range(3)))
                names = [f"{item['id']}-{''.join(map(str, order))}.mp3" for order in orders]
            else:
                names = [f"{item['id']}.mp3"]
            file_paths.extend(f"./audio/{name}" for name in names)
            if only_missing and all((OUTPUT / name).is_file() for name in names):
                continue
            speakers = list(dict.fromkeys(line["speaker"] for line in item["script"]))
            voices = dict(zip(speakers, itertools.cycle((DEFAULT_VOICE, PARTNER_VOICE))))
            lines = [synthesize(voices[line["speaker"]], line["text"], textfile)
                     for line in item["script"]]
            if fixed and item["part"] == 1:
                path = OUTPUT / f"{item['id']}.mp3"
                options = [synthesize(DEFAULT_VOICE, f"{number}. {choice}", textfile)
                           for number, choice in zip(("One", "Two", "Three"), item["choices"])]
                encode(path, lines + options, gap=DIALOGUE_GAP if len(lines) > 1 else GAP)
            elif item["part"] == 1:
                numbered_choices = [
                    [
                        synthesize(DEFAULT_VOICE, f"{number}. {choice}", textfile)
                        for choice in item["choices"]
                    ]
                    for number in ("One", "Two", "Three")
                ]
                for order in orders:
                    path = OUTPUT / f"{item['id']}-{''.join(str(slot) for slot in order)}.mp3"
                    encode(path, lines + [numbered_choices[index][slot] for index, slot in enumerate(order)])
            else:
                path = OUTPUT / f"{item['id']}.mp3"
                encode(path, [*lines, synthesize(DEFAULT_VOICE, item["question"], textfile)],
                       gap=DIALOGUE_GAP if item["part"] == 2 else GAP)
    index = "final-audio" if final else f"{mock}-audio" if mock else "listening-audio"
    (data / f"{index}.json").write_text(json.dumps(file_paths, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--final", action="store_true")
    group.add_argument("--mock", choices=["mock01"])
    parser.add_argument("--only-missing", action="store_true")
    args = parser.parse_args()
    main(args.final, args.only_missing, args.mock)
