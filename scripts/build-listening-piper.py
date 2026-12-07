"""Generate all listening audio using offline Piper neural TTS, with independent question shards."""
import argparse, array, functools, io, itertools, json, pathlib, subprocess, sys, wave
from piper import PiperVoice
try:
    from piper import SynthesisConfig
except ImportError:
    from piper.config import SynthesisConfig

ROOT=pathlib.Path(__file__).resolve().parents[1]
RATE=24000
REVISION="e70533d22ac02da609b7427dd1a8bd5349295e98"
VOICES=("john","norman")
GAP=bytes(int(RATE*.30)*2)
DIALOGUE_GAP=bytes(int(RATE*.42)*2)

def ffmpeg(*args,data):
    return subprocess.run(["ffmpeg","-nostdin","-v","error",*args],input=data,stdout=subprocess.PIPE,check=True).stdout

@functools.lru_cache(maxsize=2)
def voice(name,model_dir):
    return PiperVoice.load(str(model_dir / f"en_US-{name}-medium.onnx"))

@functools.lru_cache(maxsize=256)
def synthesize(name,text,model_dir,length_scale=1.05):
    text=text.replace("’","'").strip()
    mem=io.BytesIO()
    with wave.open(mem,"wb") as f:
        voice(name,model_dir).synthesize_wav(text,f,syn_config=SynthesisConfig(length_scale=length_scale,volume=.82))
    pcm=ffmpeg("-i","pipe:0","-af","highpass=f=65","-ar",str(RATE),"-ac","1","-f","s16le","pipe:1",data=mem.getvalue())
    assert len(pcm)>RATE*.1*2, (name,text)
    return pcm

def encode(path,clips,limit=None):
    pcm=GAP+DIALOGUE_GAP.join(clips)+GAP
    duration=len(pcm)/(RATE*2)
    # Keep existing exam timing intact. Compress only long recordings modestly.
    speed=max(1.0,duration/limit) if limit else 1.0
    filters=[]
    if speed>1.0:
        assert speed<=1.35,(path.name,duration,limit)
        filters.append(f"atempo={speed:.5f}")
    filters.append("loudnorm=I=-23:TP=-7:LRA=7")
    ffmpeg("-y","-f","s16le","-ar",str(RATE),"-ac","1","-i","pipe:0","-af",",".join(filters),"-ar",str(RATE),"-ac","1","-c:a","libmp3lame","-b:a","96k",str(path),data=pcm)

def jobs():
    normal=json.loads((ROOT/"data/listening.json").read_text())
    yield from ((q,False) for q in normal)
    for bank in ["mock01","mock02","mock03","mock04","mock05","final-exam"]:
        form=json.loads((ROOT/"data"/(bank+".json")).read_text())
        yield from ((q,True) for q in form["listening"])

def render(item,fixed,dest,model_dir):
    names=list(dict.fromkeys(line["speaker"] for line in item["script"]))
    voices=dict(zip(names,itertools.cycle(VOICES)))
    lines=[synthesize(voices[l["speaker"]],l["text"],model_dir) for l in item["script"]]
    qid=item["id"]
    if item["part"]==1:
        numbers=("One","Two","Three")
        if fixed:
            options=[synthesize(VOICES[0],f"{n}. {s}",model_dir) for n,s in zip(numbers,item["choices"])]
            encode(dest/(qid+".mp3"),lines+options,48.5)
        else:
            options=[[synthesize(VOICES[0],f"{n}. {s}",model_dir) for s in item["choices"]] for n in numbers]
            for order in itertools.permutations(range(3)):
                encode(dest/(qid+"-"+"".join(map(str,order))+".mp3"),lines+[options[i][j] for i,j in enumerate(order)])
    else:
        encode(dest/(qid+".mp3"),lines+[synthesize(VOICES[0],item["question"],model_dir)],23.5 if fixed else None)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--shard",type=int,required=True)
    p.add_argument("--shards",type=int,default=4)
    p.add_argument("--models",type=pathlib.Path,required=True)
    p.add_argument("--output",type=pathlib.Path,required=True)
    a=p.parse_args()
    a.output.mkdir(parents=True,exist_ok=True)
    work=[(q,f) for i,(q,f) in enumerate(jobs()) if i%a.shards==a.shard]
    for n,(q,fixed) in enumerate(work,1):
        render(q,fixed,a.output,a.models)
        if n%10==0 or n==len(work): print(f"shard {a.shard}: {n}/{len(work)} questions",flush=True)
    print(f"shard {a.shard}: {len(list(a.output.glob('*.mp3')))} files",flush=True)
