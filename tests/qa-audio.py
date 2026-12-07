import concurrent.futures as cf
import json
import pathlib
import subprocess
from collections import Counter

root = pathlib.Path(__file__).resolve().parents[1]
paths = [p for index in (root / 'data').glob('*-audio.json') for p in json.loads(index.read_text())]
assert len(paths) == len(set(paths)) == 980
assert len(list((root / 'audio').glob('*.mp3'))) == 980
def check(p):
    f = root / p
    a = json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','a:0','-show_entries','stream=codec_name,sample_rate,channels,bit_rate:format=duration','-of','json',str(f)]))
    s = a['streams'][0]
    assert (s['codec_name'],s['sample_rate'],s['channels'],s['bit_rate']) == ('mp3','24000',1,'96000'), (p,s)
    subprocess.run(['ffmpeg','-nostdin','-v','error','-xerror','-i',str(f),'-f','null','-'],check=True,stdout=subprocess.DEVNULL)
    return p,float(a['format']['duration']),f.stat().st_size
with cf.ThreadPoolExecutor(max_workers=4) as pool:
    rows = list(pool.map(check,paths))
parts = {}
for name in ['mock01','mock02','mock03','mock04','mock05','final']:
    form = json.loads((root / 'data' / (name if name != 'final' else 'final-exam')).with_suffix('.json').read_text())
    parts.update({q['id']:q['part'] for q in form['listening']})
durations = {pathlib.Path(p).stem:d for p,d,_ in rows}
over = [(k,parts[k],durations[k]) for k in parts if durations[k]*(1 if parts[k]==1 else 2)+(0 if parts[k]==1 else 1.7)>50]
print(json.dumps({'decoded':len(rows),'bytes':sum(s for _,_,s in rows),'maxSeconds':max(d for _,d,_ in rows),'dedicatedOver50Seconds':over},ensure_ascii=False))
assert not over, 'Exam audio exceeds the playback window'
