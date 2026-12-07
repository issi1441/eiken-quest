"""Inspect decoded listening levels without changing the published recordings."""
import array, concurrent.futures as cf, json, math, pathlib, subprocess, sys
root=pathlib.Path(__file__).resolve().parents[1]
paths=[p for i in (root/'data').glob('*-audio.json') for p in json.loads(i.read_text())]
assert len(paths)==len(set(paths))==980
def db(a): return round(20*math.log10(max(a,1e-12)),2)
def check(p):
    raw=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-xerror','-i',str(root/p),'-f','f32le','-ac','1','-ar','24000','pipe:1'])
    a=array.array('f');a.frombytes(raw)
    if sys.byteorder!='little':a.byteswap()
    peak=max(map(abs,a))
    clips=sum(abs(v)>=.9999 for v in a)
    rms=math.sqrt(sum(v*v for v in a)/len(a))
    return {'file':p,'peakDbFS':db(peak),'rmsDbFS':db(rms),'nearFullScaleSamples':clips,'samples':len(a)}
with cf.ThreadPoolExecutor(max_workers=4) as pool:rows=list(pool.map(check,paths))
rows.sort(key=lambda x:x['peakDbFS'],reverse=True)
summary={'files':len(rows),'peakMaxDbFS':rows[0]['peakDbFS'],'filesAtOrAboveFullScale':sum(x['nearFullScaleSamples']>0 for x in rows),'samplesAtOrAboveFullScale':sum(x['nearFullScaleSamples'] for x in rows),'filesAboveMinus3DbFS':sum(x['peakDbFS']>-3 for x in rows),'top10':rows[:10],'minRmsDbFS':min(x['rmsDbFS'] for x in rows),'maxRmsDbFS':max(x['rmsDbFS'] for x in rows)}
print(json.dumps(summary,ensure_ascii=False),flush=True)
(root/'audio-level-audit.json').write_text(json.dumps({'summary':summary,'files':rows},indent=2))

assert summary['filesAtOrAboveFullScale']==0, 'Decoded clipping detected'
assert summary['peakMaxDbFS']<=-3, 'Insufficient playback headroom'
