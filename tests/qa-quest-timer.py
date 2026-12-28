import os
import sys
from playwright.sync_api import sync_playwright, expect

URL = 'http://127.0.0.1:8765/eiken-quest/'
KEY = 'eiken-quest:release:progress'

def run(engine, name):
    launch = {'executable_path': os.environ['EIKEN_CHROMIUM']} if name == 'chromium' and os.environ.get('EIKEN_CHROMIUM') else {}
    browser = engine.launch(**launch)
    ctx = browser.new_context(viewport={'width': 402, 'height': 874}, has_touch=True, service_workers='block')
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL, wait_until='domcontentloaded')
    expect(page.locator('#game-start')).to_be_enabled(timeout=30000)
    page.locator('#game-start').tap()
    page.locator('#sound').tap()
    page.clock.install()

    def tap(id):
        page.locator('#'+id).tap()
    def shown(id):
        expect(page.locator('#'+id)).to_be_visible()
    def hidden(id):
        expect(page.locator('#'+id)).to_be_hidden()
    def save():
        return page.evaluate('(k)=>JSON.parse(localStorage.getItem(k))', KEY)
    def leave():
        tap('leave')
        tap('confirmation-accept')
        shown('home')
    def begin(id):
        tap(id)
        hidden('question-timer')
        tap('quest-begin')
        shown('battle')
    def reward():
        if page.locator('#reward-dialog').is_visible():
            tap('reward-close')
    def limit():
        shown('question-timer')
        expect(page.locator('#question-time-label')).to_contain_text('60秒')

    begin('grammar-start')
    limit()
    page.clock.run_for(10000)
    hidden('feedback')
    expect(page.locator('#question-timer')).to_have_attribute('data-urgent','false')
    page.clock.run_for(47100)
    expect(page.locator('#question-timer')).to_have_attribute('data-urgent','true')
    page.clock.run_for(3050)
    shown('feedback')
    expect(page.locator('#feedback-title')).to_contain_text('時間切れ')
    expect(page.locator('#choices .correct')).to_have_count(1)
    expect(page.locator('#choices button:disabled')).to_have_count(4)
    expect(page.locator('#choices .incorrect')).to_have_count(0)
    reward()
    state = save()
    assert state['answered'] == 1 and state['correct'] == 0 and state['xp'] == 0
    assert len(state['review']) == 1
    page.clock.run_for(70000)
    assert save() == state
    tap('next')
    limit()
    page.clock.run_for(2000)
    tap('leave')
    shown('confirmation-dialog')
    page.clock.run_for(70000)
    assert save() == state
    tap('confirmation-cancel')
    shown('battle')
    hidden('feedback')
    page.clock.run_for(1000)
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    remaining = page.locator('#question-time-progress').evaluate('(p)=>p.value')
    page.clock.run_for(70000)
    assert save() == state
    page.evaluate("window.dispatchEvent(new Event('pageshow'))")
    assert abs(page.locator('#question-time-progress').evaluate('(p)=>p.value') - remaining) < 500
    page.locator('#choices button').first.tap()
    shown('feedback')
    reward()
    assert save()['answered'] == 2
    tap('next')
    leave()
    page.clock.run_for(70000)
    assert save()['answered'] == 2

    for id in ['start', 'grammar-start']:
        begin(id)
        limit()
        leave()
    begin('listening-start')
    hidden('question-timer')
    page.clock.run_for(65000)
    hidden('feedback')
    leave()
    tap('quest-open')
    begin('contextual-start')
    limit()
    leave()
    tap('quest-open')
    begin('conversation-start')
    limit()
    leave()
    tap('quest-open')
    page.locator('#quest-passages button').first.tap()
    tap('quest-begin')
    hidden('question-timer')
    page.clock.run_for(65000)
    hidden('feedback')
    leave()
    tap('quest-open')
    page.locator('#quest-email button').last.tap()
    tap('quest-begin')
    shown('writing')
    hidden('question-timer')
    tap('brand')
    shown('home')
    page.locator('#study-order').select_option('review')
    begin('grammar-start')
    hidden('question-timer')
    page.clock.run_for(65000)
    hidden('feedback')
    leave()
    page.locator('#study-order').select_option('new')
    begin('boss-start')
    for i in range(10):
        field = page.locator('#battle').get_attribute('data-field')
        if field in ['grammar', 'vocabulary']:
            limit()
        else:
            hidden('question-timer')
        page.locator('#choices button').first.tap()
        reward()
        tap('next')
    shown('results')
    hidden('question-timer')
    tap('brand')
    shown('home')

    for w,h in [(320,568),(375,667),(390,844),(402,874),(414,896),(440,956),(820,1180),(1180,820)]:
        page.set_viewport_size({'width':w,'height':h})
        tap('quest-open')
        shown('quest')
        expect(page.locator('#top-back')).to_have_text('← ホーム')
        for position in [.5, 1]:
            page.evaluate('(fraction)=>scrollTo(0,document.documentElement.scrollHeight*fraction)', position)
            page.clock.run_for(200)
            assert page.evaluate('scrollY>100'), (w,h)
            box = page.locator('#top-back').bounding_box()
            assert box and box['y']>=0 and box['y']+box['height']<=h and box['height']>=44, (w,h,box)
            assert page.locator('#top-back').evaluate('(e)=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===e}'), (w,h)
            assert page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'), (w,h)
        tap('top-back')
        shown('home')
    assert not errors, errors
    print(name, 'PASS: 60-second timeout, late/duplicate handling, pause/resume, excluded modes, mixed quest, 8 sticky-home viewports and persistence', flush=True)
    browser.close()

with sync_playwright() as playwright:
    name = sys.argv[1]
    run(getattr(playwright, name), name)
