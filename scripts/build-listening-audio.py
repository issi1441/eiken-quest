"""Build independently playable listening MP3s with local FFmpeg/Flite."""
import itertools
import json
import pathlib
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "audio"
RATE = 24000
GAP = bytes(int(RATE * 0.30) * 2)
VOICES = {"Woman": "slt", "Girl": "slt", "Man": "rms", "Boy": "rms"}
CLEAR_VOICE = "highpass=f=140,equalizer=f=340:t=q:w=0.9:g=-4,equalizer=f=2450:t=q:w=1:g=5"


def ffmpeg(*args, audio=None):
    return subprocess.run(["ffmpeg", "-nostdin", "-v", "error", *args], input=audio, check=True,
                          stdout=subprocess.PIPE).stdout


def synthesize(speaker, text, textfile):
    voice = VOICES.get(speaker, "slt")
    textfile.write_text(text.replace("’", "'"), encoding="ascii")
    filters = ["atempo=0.90"]
    if voice == "slt":
        filters.append(CLEAR_VOICE)
    filters.append("alimiter=limit=0.87:level=0")
    return ffmpeg("-f", "lavfi", "-i", f"flite=textfile={textfile}:voice={voice}",
                  "-af", ",".join(filters), "-ar", str(RATE), "-ac", "1", "-f", "s16le", "pipe:1")


def encode(path, clips):
    pcm = GAP + GAP.join(clips) + GAP
    ffmpeg("-y", "-f", "s16le", "-ar", str(RATE), "-i", "pipe:0", "-c:a", "libmp3lame",
           "-b:a", "48k", str(path), audio=pcm)


def main():
    questions = json.loads((ROOT / "data/listening.json").read_text())
    OUTPUT.mkdir(exist_ok=True)
    file_paths = []
    with tempfile.TemporaryDirectory(prefix="eiken-audio-") as temp:
        textfile = pathlib.Path(temp) / "line.txt"
        for item in questions:
            lines = [synthesize(line["speaker"], line["text"], textfile) for line in item["script"]]
            if item["part"] == 1:
                numbered_choices = [
                    [
                        synthesize("Narrator", f"{number}. {choice}", textfile)
                        for choice in item["choices"]
                    ]
                    for number in ("One", "Two", "Three")
                ]
                for order in itertools.permutations(range(3)):
                    path = OUTPUT / f"{item['id']}-{''.join(str(slot) for slot in order)}.mp3"
                    encode(path, lines + [numbered_choices[index][slot] for index, slot in enumerate(order)])
                    file_paths.append(f"./audio/{path.name}")
            else:
                path = OUTPUT / f"{item['id']}.mp3"
                encode(path, [*lines, synthesize("Narrator", item["question"], textfile)])
                file_paths.append(f"./audio/{path.name}")
    (ROOT / "data/listening-audio.json").write_text(json.dumps(file_paths, indent=2) + "\n")


if __name__ == "__main__":
    main()
