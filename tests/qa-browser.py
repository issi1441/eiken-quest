import json
import sys
import os
import signal
import urllib.request
import urllib.error
import pathlib
import time
from playwright.sync_api import sync_playwright, expect

ROOT=pathlib.Path(__file__).resolve().parents[1]
URL='http://127.0.0.1:8765/eiken-quest/'
KEY='eiken-quest:release:progress'
OUT=ROOT/'qa-output'
OUT.mkdir(exist_ok=True)
def data(name):
    return json.loads((ROOT/'data'/f'{name}.json').read_text())
def visible(page,id):
    expect(page.locator('#'+id)).to_be_visible(timeout=15000)
def click(page,id):
    page.locator('#'+id).click(timeout=15000)
def dismiss(page,id):
    if page.locator('#'+id).is_visible():
        if id=='reward-dialog': click(page,'reward-close')
        else: page.locator('#'+id+' form button').last.click()
def home(page):
    click(page,'brand')
    if page.locator('#confirmation-dialog').is_visible():
        click(page,'confirmation-accept')
    visible(page,'home')
def fits(page,where):
    result=page.evaluate('''() => ({width:document.documentElement.clientWidth, scroll:document.documentElement.scrollWidth, body:document.body.scrollWidth})''')
    assert max(result['scroll'],result['body'])<=result['width']+1,(where,result)
def state(page):
    return page.evaluate('(key) => JSON.parse(localStorage.getItem(key))',KEY)
def no_spelling_assist(field):
    for key,value in {'lang':'en','inputmode':'text','autocomplete':'off','autocorrect':'off','autocapitalize':'none','spellcheck':'false'}.items():
        expect(field).to_have_attribute(key,value)
    assert field.evaluate('(el) => el.spellcheck') is False
def select_answer(page,q):
    page.locator('#exam-question .choice').get_by_text(q['correctAnswer'],exact=True).click()
def confirm(page):
    click(page,'confirmation-accept')
def run(engine,name):
    browser=engine.launch(headless=True)
    ctx=browser.new_context(viewport={'width':402,'height':874},device_scale_factor=1,has_touch=True)
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    start=time.monotonic()
    page.goto(URL,wait_until='domcontentloaded')
    expect(page.locator('#game-start')).to_be_enabled(timeout=30000)
    click(page,'game-start')
    print(name,'interactive seconds',round(time.monotonic()-start,3),flush=True)
    assert '0 / 100' in page.locator('#home-stages').inner_text()
    for w,h in [(320,568),(375,667),(390,844),(402,874),(414,896),(440,956),(768,1024),(1024,768)]:
        page.set_viewport_size({'width':w,'height':h})
        fits(page,(name,w,'home'))
        click(page,'collection-open')
        expect(page.locator('.equipment-card')).to_have_count(100)
        assert 'GR' not in page.locator('#collection-rarity').inner_text().splitlines()
        fits(page,(name,w,'collection'))
        page.locator('.equipment-trigger').first.click()
        visible(page,'equipment-dialog')
        fits(page,(name,w,'equipment detail'))
        dismiss(page,'equipment-dialog')
        home(page)
        click(page,'exam-open')
        for id in ['mock-start','mock02-start','mock03-start','mock04-start','mock05-start']:
            visible(page,id)
        fits(page,(name,w,'exam entry'))
        home(page)
    page.set_viewport_size({'width':402,'height':874})
    page.screenshot(path=str(OUT/f'{name}-home.png'),full_page=True)
    click(page,'sound')
    for mode in ['start','grammar-start','listening-start','boss-start']:
        click(page,mode)
        click(page,'quest-begin')
        visible(page,'battle')
        fits(page,(name,mode))
        page.locator('#choices button').first.click()
        dismiss(page,'reward-dialog')
        visible(page,'feedback')
        home(page)
    click(page,'quest-open')
    expect(page.locator('#quest-passages button')).to_have_count(50)
    expect(page.locator('#quest-email button')).to_have_count(50)
    expect(page.locator('#quest-opinion button')).to_have_count(50)
    fits(page,(name,'quest'))
    page.locator('#quest-email button').last.click()
    click(page,'quest-begin')
    visible(page,'writing')
    no_spelling_assist(page.locator('#writing-answer'))
    page.locator('#writing-answer').fill(data('writing')[-1]['sample'] if data('writing')[-1]['type']=='email' else 'I like our park because it is quiet. You can walk around the lake and see many beautiful birds.')
    click(page,'writing-done')
    dismiss(page,'reward-dialog')
    visible(page,'writing-sample')
    home(page)
    saved=state(page)
    assert saved['answered']>=4
    assert saved['drafts']
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#game-start')).to_be_enabled(timeout=30000)
    click(page,'game-start')
    assert state(page)['answered']==saved['answered']
    assert state(page)['drafts']==saved['drafts']
    if page.locator('#sound').get_attribute('aria-pressed')=='false':
        click(page,'sound')
    for n in range(1,6):
        click(page,'exam-open')
        click(page,'mock-start' if n==1 else f'mock0{n}-start')
        visible(page,'exam')
        expect(page.locator('#exam-title')).to_contain_text(f'第{n}回')
        fits(page,(name,'mock',n))
        click(page,'exam-leave')
        confirm(page)
        visible(page,'home')
    # Full UI path for mock 05: correct written questions and model answers,
    # then accelerate listening timer without waiting 25 minutes.
    page.clock.install()
    click(page,'exam-open')
    click(page,'mock05-start')
    form=data('mock05')
    written=form['contextual']+form['conversation']+[q for p in form['reading'] for q in p['questions']]+[next(q for q in form['writing'] if q['type']==t) for t in ['email','opinion']]
    for i,q in enumerate(written):
        if 'sample' in q:
            no_spelling_assist(page.locator('#exam-question textarea'))
            page.locator('#exam-question textarea').fill(q['sample'])
            for check in page.locator('#exam-question input[type=checkbox]').all():
                check.check()
        else:
            select_answer(page,q)
        if i<31: click(page,'exam-next')
    click(page,'exam-action')
    confirm(page)
    click(page,'exam-action')
    for i,q in enumerate(form['listening']):
        expect(page.locator('#exam-question h2')).to_contain_text(f'{i+1} / 30')
        if q['part']==1:
            expect(page.locator('#exam-question svg.exam-scene')).to_be_visible()
            page.locator('#exam-question .choice').nth(q['choices'].index(q['correctAnswer'])).click()
        else: select_answer(page,q)
        if i<29:
            # The interval ticks every 250 ms. Cross the deadline with a small
            # margin and run scheduled callbacks rather than coalescing them.
            page.clock.run_for(50250)
    page.clock.run_for(50250)
    visible(page,'exam-results')
    dismiss(page,'reward-dialog')
    expect(page.locator('#exam-report')).to_contain_text('読解 30 / 30')
    expect(page.locator('#exam-report')).to_contain_text('聴解 30 / 30')
    assert state(page)['examHistory'][0]['mockNumber']==5
    assert state(page)['examHistory'][0]['inTime'] is True
    home(page)
    # Actual second tab: stale learning/import/reset must not replace the active save.
    other=ctx.new_page()
    other.goto(URL,wait_until='domcontentloaded')
    expect(other.locator('#game-start')).to_be_enabled(timeout=30000)
    click(other,'game-start')
    before=state(page)
    click(page,'start')
    click(page,'quest-begin')
    page.locator('#choices button').first.click()
    dismiss(page,'reward-dialog')
    home(page)
    updated=state(page)
    assert updated['answered']==before['answered']+1
    expect(other.locator('#save-conflict')).to_be_visible()
    click(other,'start')
    click(other,'quest-begin')
    other.locator('#choices button').first.click()
    assert state(page)==updated
    expect(other.locator('#save-conflict')).to_be_visible()
    other.on('dialog',lambda d:d.accept())
    click(other,'save-conflict-reload')
    expect(other.locator('#game-start')).to_be_enabled(timeout=30000)
    click(other,'game-start')
    expect(other.locator('#save-conflict')).not_to_be_visible()
    assert state(other)==updated
    other.close()
    # Full offline readiness: await service-worker activation and count actual cache entries.
    page.wait_for_function('navigator.serviceWorker.controller !== null',timeout=180000)
    cache=page.evaluate('''async () => {const keys=await caches.keys(); const c=await caches.open(keys.find(k=>k.endsWith('quest-v22'))); const r=await c.keys();return {total:r.length,audio:r.filter(x=>x.url.includes('/audio/')).length}}''')
    assert cache['audio']==980,cache
    # Use a real origin outage instead of WebKit's offline-emulation switch.
    print(name, 'online exam and cache PASS', cache, flush=True)
    os.kill(int(os.environ['EIKEN_SERVER_PID']), signal.SIGTERM)
    for _ in range(50):
        try:
            urllib.request.urlopen(URL, timeout=1).close()
        except (OSError, urllib.error.URLError):
            break
        time.sleep(.1)
    else:
        raise AssertionError('Origin remains reachable')
    print(name, 'origin unavailable', flush=True)
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#game-start')).to_be_enabled(timeout=30000)
    click(page,'game-start')
    fits(page,(name,'offline home'))
    result=page.evaluate('''async () => {let r=await fetch('./audio/lx1-001-012.mp3?voice=male-piper-v2',{headers:{Range:'bytes=0-99'}});return [r.status,(await r.arrayBuffer()).byteLength,r.headers.get('Content-Range')]}''')
    assert result[0:2]==[206,100],result
    click(page,'listening-start')
    click(page,'quest-begin')
    visible(page,'battle')
    page.locator('#audio-word').click()
    fits(page,(name,'offline listening'))
    assert not errors,errors
    print(name,'PASS',cache,'offline range',result,'elapsed',round(time.monotonic()-start,2),flush=True)
    ctx.close()
    browser.close()
with sync_playwright() as p:
    name=sys.argv[1]
    assert name in ('chromium','webkit')
    run(getattr(p,name),name)
