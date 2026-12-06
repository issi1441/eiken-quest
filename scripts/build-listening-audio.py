"""Build the listening recordings locally with FFmpeg and Flite."""
import json
import pathlib
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
SILENCE = bytes(int(22050 * 0.34) * 2)
VOICES = {"Woman": "slt", "Girl": "slt", "Man": "rms", "Boy": "rms"}


def ffmpeg(*args, audio=None):
    return subprocess.run(["ffmpeg", "-v", "error", *args], input=audio, check=True,
                          stdout=subprocess.PIPE).stdout


def synthesize(lines, directory):
    chunks = []
    textfile = directory / "utterance.txt"
    for speaker, text in lines:
        textfile.write_text(text.replace("’", "'"), encoding="ascii")
        voice = VOICES.get(speaker, "slt")
        chunks.append(ffmpeg("-f", "lavfi", "-i", f"flite=textfile={textfile}:voice={voice}",
                             "-af", "atempo=0.9", "-ar", "22050", "-ac", "1", "-f", "s16le", "pipe:1"))
    pcm = SILENCE + SILENCE.join(chunks) + SILENCE
    # Each clip starts at an MP3 frame boundary and has no file-level tags.
    return ffmpeg("-f", "s16le", "-ar", "22050", "-ac", "1", "-i", "pipe:0",
                  "-c:a", "libmp3lame", "-b:a", "24k", "-write_xing", "0",
                  "-id3v2_version", "0", "-f", "mp3", "pipe:1", audio=pcm)


def main():
    questions = json.loads((ROOT / "data/listening.json").read_text())
    index = {}
    (ROOT / "audio").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="eiken-audio-") as temp:
        for part in (1, 2, 3):
            with (ROOT / f"audio/listening-{part}.mp3").open("wb") as pack:
                if part == 1:
                    index["numbers"] = [0]
                    for number in ("One.", "Two.", "Three."):
                        pack.write(synthesize([("Narrator", number)], pathlib.Path(temp)))
                        index["numbers"].append(pack.tell())
                for item in (question for question in questions if question["part"] == part):
                    script = [(line["speaker"], line["text"]) for line in item["script"]]
                    groups = ([script] + [[("Narrator", choice)] for choice in item["choices"]]
                              if part == 1 else [script + [("Narrator", item["question"])]])
                    offsets = [pack.tell()]
                    for lines in groups:
                        pack.write(synthesize(lines, pathlib.Path(temp)))
                        offsets.append(pack.tell())
                    index[item["id"]] = offsets
    (ROOT / "data/listening-audio.json").write_text(json.dumps(index, indent=2) + "\n")


if __name__ == "__main__":
    main()
