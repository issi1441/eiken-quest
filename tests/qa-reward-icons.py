import json
import os
import pathlib
import signal
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT=pathlib.Path(__file__).resolve().parents[1]
URL='http://127.0.0.1:8765/eiken-quest/'
KEY='eiken-quest:release:progress'
with sync_playwright() as p:
    engine=sys.argv[1]
    browser=getattr(p,engine).launch()
    context=browser.new_context(viewport={'width':320,'height':568},has_touch=True)
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(URL,wait_until='domcontentloaded')
    expect(page.locator('#start')).to_be_enabled(timeout=30000)
    page.wait_for_function('navigator.serviceWorker.controller !== null',timeout=180000)
    count=page.evaluate("""async () => {const c=await caches.open((await caches.keys()).find(k=>k.endsWith('quest-v11')));return (await c.keys()).filter(x=>x.url.includes('/audio/')).length}""")
    assert count==980,count
    os.kill(int(os.environ['EIKEN_SERVER_PID']),signal.SIGTERM)
    for _ in range(50):
        try:
            urllib.request.urlopen(URL,timeout=1).close()
        except OSError:
            break
        time.sleep(.1)
    else: raise AssertionError('Origin still reachable')
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#start')).to_be_enabled(timeout=30000)
    for w,h in [(320,568),(402,874),(768,1024),(1024,768)]:
        page.set_viewport_size({'width':w,'height':h})
        for id in ['collection-open','achievements-open','start','grammar-start','listening-start','quest-open','boss-start','exam-open','review-open','records-open']:
            icon=page.locator('#'+id+' svg.rpg-icon')
            assert icon.locator('path').count()>0,id
            box=icon.evaluate('(e) => {const b=e.getBBox();return [b.width,b.height]}')
            assert min(box)>0,(id,box)
            assert not icon.locator('use').count(),id
        assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth+1'),w
    page.set_viewport_size({'width':320,'height':568})
    page.locator('#sound').click()
    page.locator('#start').click()
    bank={q['question']:q for q in json.loads((ROOT/'data/vocabulary.json').read_text())}
    max_rewards=0
    for i in range(10):
        word=page.locator('#question').inner_text()
        q=bank[word]
        page.locator('#choices button').get_by_text(q['correctAnswer'],exact=True).click()
        dialog=page.locator('#reward-dialog')
        if dialog.is_visible():
            count=page.locator('#reward-list .reward-item').count()
            max_rewards=max(max_rewards,count)
            close=page.locator('#reward-close')
            expect(close).to_be_visible()
            if count>1:
                expect(close).to_contain_text(str(count)+'個')
            box=close.bounding_box()
            assert box['y']>=0 and box['y']+box['height']<=568,box
            close.click()
            expect(dialog).not_to_be_visible()
        page.locator('#next').click()
    assert max_rewards>=3,max_rewards
    expect(page.locator('#results')).to_be_visible()
    s=page.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
    assert s['answered']==10 and s['xp']==190,s
    assert len(s['collection']['earned'])>=5
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#start')).to_be_enabled(timeout=30000)
    saved=page.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
    assert saved['xp']==s['xp'] and saved['collection']['earned']==s['collection']['earned']
    assert not errors,errors
    print(engine,'PASS: origin stopped, 10 inline icons, max simultaneous rewards',max_rewards,'one tap close, earned records and XP preserved',flush=True)
    browser.close()
