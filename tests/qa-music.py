import pathlib,os,signal,sys,time,urllib.request
from playwright.sync_api import sync_playwright,expect
URL='http://127.0.0.1:8765/eiken-quest/'
with sync_playwright() as p:
    name=sys.argv[1]
    browser=getattr(p,name).launch()
    ctx=browser.new_context(viewport={'width':320,'height':568},has_touch=True)
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    # Observe actual Web Audio loop starts/stops, without replacing the audio engine.
    page.add_init_script("""(() => {
      window.musicEvents=[];
      window.recordingEvents=[];
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...a){if(this.src.includes('/audio/'))window.recordingEvents.push(this.src);return play.apply(this,a)};
      const C=window.AudioBufferSourceNode;
      if (!C) return;
      const start=C.prototype.start,stop=C.prototype.stop;
      C.prototype.start=function(...a){if(this.loop)window.musicEvents.push('start');return start.apply(this,a)};
      C.prototype.stop=function(...a){if(this.loop)window.musicEvents.push('stop');return stop.apply(this,a)};
    })()""")
    page.goto(URL,wait_until='domcontentloaded')
    expect(page.locator('#game-start')).to_be_enabled(timeout=30000)
    expect(page.locator('#title')).to_be_visible()
    expect(page.locator('#home')).not_to_be_visible()
    assert not page.evaluate('window.musicEvents')
    for w,h in [(320,568),(375,667),(390,844),(402,874),(414,896),(440,956),(768,1024),(1024,768)]:
        page.set_viewport_size({'width':w,'height':h})
        bounds=page.locator('#game-start').bounding_box()
        assert bounds['y']>=0 and bounds['y']+bounds['height']<=h,(w,h,bounds)
        assert page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),w
    page.set_viewport_size({'width':320,'height':568})
    page.locator('#game-start').tap()
    expect(page.locator('#home')).to_be_visible()
    expect(page.locator('#title')).not_to_be_visible()
    page.wait_for_function("window.musicEvents.includes('start')",timeout=15000)
    expect(page.locator('#music-start')).not_to_be_visible()
    assert page.locator('#start').get_attribute('class')==page.locator('#grammar-start').get_attribute('class')
    page.wait_for_function('navigator.serviceWorker.controller !== null',timeout=180000)
    page.locator('#listening-start').tap()
    expect(page.locator('#listening-entry')).to_be_visible()
    expect(page.locator('#battle')).not_to_be_visible()
    assert not page.evaluate('window.recordingEvents')
    page.wait_for_function("window.musicEvents.at(-1)==='stop'")
    for w,h in [(320,568),(375,667),(390,844),(402,874),(414,896),(440,956),(768,1024),(1024,768)]:
        page.set_viewport_size({'width':w,'height':h})
        assert page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),w
        bounds=page.locator('#listening-begin').bounding_box()
        assert bounds['height']>=44,(w,bounds)
    page.set_viewport_size({'width':320,'height':568})
    page.locator('#listening-cancel').tap()
    expect(page.locator('#home')).to_be_visible()
    assert not page.evaluate('window.recordingEvents')
    page.locator('#listening-start').tap()
    page.locator('#listening-begin').tap()
    expect(page.locator('#battle')).to_be_visible()
    page.wait_for_function('window.recordingEvents.length===1')
    expect(page.locator('#question-number')).to_contain_text('1 / 10')
    page.locator('#brand').click()
    page.locator('#confirmation-accept').click()
    expect(page.locator('#home')).to_be_visible()
    page.locator('#records-open').click()
    expect(page.locator('#music-toggle')).to_contain_text('BGM ON')
    page.locator('#music-toggle').click()
    page.wait_for_function("window.musicEvents.at(-1)==='stop'")
    expect(page.locator('#music-toggle')).to_contain_text('BGM OFF')
    page.locator('#music-toggle').click()
    page.wait_for_function("window.musicEvents.at(-1)==='start'")
    page.locator('#brand').click()
    page.locator('#start').click()
    page.wait_for_function("window.musicEvents.at(-1)==='stop'")
    page.locator('#brand').click()
    page.locator('#confirmation-accept').click()
    expect(page.locator('#home')).to_be_visible()
    page.wait_for_function("window.musicEvents.at(-1)==='start'")
    expect(page.locator('#title')).not_to_be_visible()
    page.locator('#sound').click()
    page.wait_for_function("window.musicEvents.at(-1)==='stop'")
    page.locator('#sound').click()
    page.wait_for_function("window.musicEvents.at(-1)==='start'")
    page.locator('#exam-open').click()
    page.wait_for_function("window.musicEvents.at(-1)==='stop'")
    page.locator('#brand').click()
    page.locator('#records-open').click()
    page.locator('#music-toggle').click()
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#game-start')).to_be_enabled(timeout=30000)
    expect(page.locator('#home')).not_to_be_visible()
    page.locator('#game-start').tap()
    expect(page.locator('#home')).to_be_visible()
    page.locator('#records-open').click()
    expect(page.locator('#music-toggle')).to_contain_text('BGM OFF')
    assert 'start' not in page.evaluate('window.musicEvents')
    page.locator('#brand').click()
    os.kill(int(os.environ['EIKEN_SERVER_PID']),signal.SIGTERM)
    for _ in range(50):
        try: urllib.request.urlopen(URL,timeout=1).close()
        except OSError: break
        time.sleep(.1)
    else: raise AssertionError('Origin still reachable')
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#game-start')).to_be_enabled(timeout=30000)
    expect(page.locator('#home')).not_to_be_visible()
    page.locator('#game-start').tap()
    expect(page.locator('#home')).to_be_visible()
    page.locator('#records-open').click()
    page.locator('#music-toggle').click()
    page.wait_for_function("window.musicEvents.at(-1)==='start'")
    assert page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1')
    page.locator('#brand').click()
    page.locator('#listening-start').tap()
    expect(page.locator('#listening-entry')).to_be_visible()
    before=page.evaluate('window.recordingEvents.length')
    page.locator('#listening-begin').tap()
    expect(page.locator('#battle')).to_be_visible()
    page.wait_for_function(f'window.recordingEvents.length==={before+1}')
    assert not errors,errors
    print(name,'PASS: actual Web Audio loop, gesture gate, study/exam silence, master and BGM toggles, preference persistence, offline music',flush=True)
    browser.close()
