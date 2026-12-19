"""Layout of the Svelte app (production build) from small phones to large monitors.
Prereq: npm run build. Usage: python tests/responsive.py [width ...]
Phones, in light and dark: no sideways scroll, app bar stays on top, nothing hidden behind the tab bar
at the end of a page, fields don't trigger iOS zoom, tap targets, sheets sit above the tab bar, close by drag and Escape,
each tab keeps its scroll position.
Tablets, laptops and monitors: the menu is on the left and fully visible, the screen is filled, nothing overlaps or is cut off,
dialogs are centred and usable."""
import datetime, functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright

DIST = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'dist')
if not os.path.exists(DIST + '/index.html'): sys.exit('Run "npm run build" first')

class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path): return super().translate_path(path.replace('/setu/', '/', 1))
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=DIST))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_port}/setu/'

today = datetime.date.today()
DATA = {'v': 1, 'checks': {}, 'cats': None,
        'profile': {'salary': 62000, 'moved': '2024-09-02', 'rent': 1250, 'indiaOther': 20000,
                    'indiaItems': [{'id': 'n1', 'name': 'Home loan EMI, Bengaluru flat', 'amt': 45500, 'day': 7}, {'id': 'n2', 'kind': 'invest', 'name': 'Nifty 50 SIP', 'amt': 20000, 'day': 10}],
                    'ukItems': [{'id': 'u1', 'name': 'Council tax', 'amt': 142, 'day': 5, 'every': 1}]},
        'items': [{'id': f'i{n}', 'date': str(today), 'cat': ['groceries', 'transport', 'eating'][n % 3], 'amt': 12.5 + n,
                   'note': 'A shop with quite a long name ' * (n % 2) + str(n), 'created': n} for n in range(25)],
        'holdings': [{'id': 'a', 'type': 'isa', 'cty': 'uk', 'name': 'Vanguard ISA', 'value': 15000, 'paid': 12000},
                     {'id': 'b', 'type': 'mf', 'cty': 'in', 'name': 'Axis Bluechip Fund Direct Growth', 'value': 500000, 'paid': 410000}]}
fails = []; n = 0
def ok(cond, what):
    global n; n += 1
    if not cond: fails.append(what); print('FAIL', what)

TABS = ['Home', 'Spending', 'Bills', 'Wealth', 'Settings']
with sync_playwright() as p:
    b = p.chromium.launch()
    def open_app(w, h, data=DATA, **kw):
        c = b.new_context(viewport={'width': w, 'height': h}, service_workers='block', **kw)
        c.add_init_script("s=>0" if data is None else f"if(!localStorage.getItem('setu-v1'))localStorage.setItem('setu-v1',{json.dumps(json.dumps(data))})")
        c.route(lambda u: not u.startswith(URL), lambda r: r.abort())
        pg = c.new_page(); pg.on('pageerror', lambda e: ok(False, f'{w}: page error {e}')); pg.goto(URL)
        return c, pg
    # True when the middle of the element is what a finger would actually hit
    HIT = "e=>{const r=e.getBoundingClientRect();const t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!t&&(e===t||e.contains(t))}"

    only = [int(a) for a in sys.argv[1:]]
    for w, h in [(320, 568), (360, 740), (393, 760), (430, 932)]:
        if only and w not in only: continue
        for scheme in ['light', 'dark']:
            at = f'{w}x{h} {scheme}'
            c, pg = open_app(w, h, has_touch=True, is_mobile=True, color_scheme=scheme)
            for t in TABS:
                pg.get_by_role('tab', name=t).click(); pg.wait_for_timeout(220)
                ok(pg.locator('.app-bar h1').inner_text() == t, f'{at} {t}: title')
                over = pg.evaluate("[...document.querySelectorAll('#setu-app main *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.right>innerWidth+1&&!e.closest('.filter-row,.scroll,.wrap')}).map(e=>e.className||e.tagName).slice(0,3)")
                ok(not over and pg.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'{at} {t}: sideways overflow {over}')
                top = pg.evaluate("Math.min(...[...document.querySelectorAll('main .hero,main .card,main .summary-bar')].filter(e=>e.offsetParent).map(e=>e.getBoundingClientRect().top))")
                ok(top <= 64, f'{at} {t}: gap under the title ({top:.0f}px)')
                bar = pg.locator('.app-bar').bounding_box(); ok(top >= bar['y'] + bar['height'], f'{at} {t}: top card is behind the header')
                small = pg.evaluate("[...document.querySelectorAll('input:not([type=checkbox]):not([type=file]),select,textarea')].filter(e=>e.offsetParent&&parseFloat(getComputedStyle(e).fontSize)<16).length")
                ok(small == 0, f'{at} {t}: {small} fields under 16px make iOS zoom')
                clash = pg.evaluate("[...document.querySelectorAll('.sum-block')].filter(e=>e.scrollWidth>e.clientWidth+1).length")
                ok(clash == 0, f'{at} {t}: totals run into each other')
                pg.evaluate('scrollTo(0,1e6)'); pg.wait_for_timeout(60)
                ok(abs(pg.locator('.app-bar').bounding_box()['y']) < 1, f'{at} {t}: app bar stays on top')
                gap = pg.evaluate("(()=>{const k=[...document.querySelector('#setu-app>main').children].filter(e=>e.textContent.trim()&&!e.matches('.fab')).pop();return document.querySelector('.bottom-nav').getBoundingClientRect().top-k.getBoundingClientRect().bottom})()")
                ok(gap >= 0, f'{at} {t}: last item hidden behind the tab bar by {-gap:.0f}px')
            for el in pg.locator('.nav-item:visible').all():
                ok(el.bounding_box()['height'] >= 44, f'{at}: tab target under 44px')

            # spending sheet: buttons reachable, drag and Escape close it, saving works
            pg.get_by_role('tab', name='Spending').click(); pg.wait_for_timeout(200); pg.evaluate('scrollTo(0,0)')
            fab = pg.get_by_role('button', name='Add spending'); fab.click(); pg.wait_for_timeout(400)
            dlg = pg.get_by_role('dialog')
            for name in ['Add', 'Cancel']:
                ok(dlg.get_by_role('button', name=name, exact=True).evaluate(HIT), f'{at}: sheet "{name}" button is covered')
            ok(pg.evaluate("getComputedStyle(document.documentElement).overflowY") == 'hidden', f'{at}: page scrolls behind the sheet')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(80); ok(dlg.count() == 0, f'{at}: Escape closes the sheet')
            fab.click(); pg.wait_for_timeout(400)
            drag = """(e,d)=>{const r=e.getBoundingClientRect(),y=r.top+12,x=r.left+40,f=(t,yy)=>{const o=new Touch({identifier:1,target:e,clientX:x,clientY:yy});
              e.dispatchEvent(new TouchEvent(t,{touches:t==='touchend'?[]:[o],changedTouches:[o],bubbles:true,cancelable:true}))};f('touchstart',y);f('touchmove',y+d/2);f('touchmove',y+d);f('touchend',y+d)}"""
            dlg.evaluate(drag, 30); pg.wait_for_timeout(350); ok(dlg.count() == 1, f'{at}: a small drag keeps the sheet')
            dlg.evaluate(drag, 160); pg.wait_for_timeout(350); ok(dlg.count() == 0, f'{at}: dragging down closes the sheet')
            fab.click(); pg.wait_for_timeout(350); pg.get_by_label('Amount in pounds').fill('7.25')
            dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(120)
            ok(pg.evaluate("JSON.parse(localStorage.getItem('setu-v1')).items.length") == 26, f'{at}: spend is saved')
            ok(not pg.evaluate("document.documentElement.classList.contains('sheet-open')"), f'{at}: page scrolls again after the sheet')

            # bill sheet in Settings
            pg.get_by_role('tab', name='Settings').click(); pg.get_by_role('button', name='Add a bill').click(); pg.wait_for_timeout(400)
            ok(dlg.get_by_role('button', name='Cancel').evaluate(HIT), f'{at}: bill sheet buttons are covered')
            dlg.get_by_role('button', name='Cancel').click()

            # scroll position per tab; tapping the current tab goes to the top
            pg.get_by_role('tab', name='Home').click(); pg.wait_for_timeout(80); pg.evaluate('scrollTo(0,0)')
            pg.get_by_role('tab', name='Spending').click(); pg.wait_for_timeout(80); pg.evaluate('scrollTo(0,300)')
            pg.get_by_role('tab', name='Home').click(); pg.wait_for_timeout(80)
            ok(pg.evaluate('scrollY') == 0, f'{at}: one tab does not move another')
            pg.get_by_role('tab', name='Spending').click(); pg.wait_for_timeout(120)
            ok(abs(pg.evaluate('scrollY') - 300) < 2, f'{at}: tab keeps its scroll position')
            pg.get_by_role('tab', name='Spending').click(); pg.wait_for_timeout(900)
            ok(pg.evaluate('scrollY') == 0, f'{at}: tapping the current tab goes to the top')

            # month switcher
            m = pg.locator('.month-pill span').inner_text(); pg.get_by_role('button', name='Previous month').locator('visible=true').click()
            ok(pg.locator('.month-pill span').inner_text() != m, f'{at}: month switcher')
            c.close()

    c, pg = open_app(375, 667, data=None, has_touch=True, is_mobile=True)     # first run
    pg.get_by_role('button', name='Set up').click()
    ok(pg.locator('.app-bar h1').inner_text() == 'Settings', 'first run: "Set up" stays in the app'); c.close()
    WIDE = [(768, 1024), (834, 1112), (844, 390), (1024, 768), (1280, 800), (1440, 900), (1920, 1080), (2560, 1440)]
    for w, h in WIDE:
        if only and w not in only: continue
        for scheme in ['light', 'dark']:
            at = f'{w}x{h} {scheme}'
            c, pg = open_app(w, h, color_scheme=scheme)
            nav = pg.locator('.nav-shell').bounding_box()
            ok(nav['x'] == 0 and nav['width'] < 260 and nav['height'] >= h - 1, f'{at}: menu is on the left, full height')
            for el in pg.locator('.nav-item').all():
                r = el.bounding_box(); ok(r['y'] >= 0 and r['y'] + r['height'] <= h, f'{at}: menu item off screen')
            for t in TABS:
                pg.get_by_role('tab', name=t).click(); pg.wait_for_timeout(120)
                ok(pg.locator('.app-bar h1').inner_text() == t, f'{at} {t}: title')
                over = pg.evaluate("[...document.querySelectorAll('#setu-app main *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.right>innerWidth+1}).map(e=>e.className||e.tagName).slice(0,3)")
                ok(not over and pg.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'{at} {t}: sideways overflow {over}')
                cut = pg.evaluate("[...document.querySelectorAll('.sum-block,.metric,.amt,.hright,.bill-amt')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className).slice(0,3)")
                ok(not cut, f'{at} {t}: numbers cut off {cut}')
                box = pg.evaluate("""(()=>{const c=[...document.querySelectorAll('.hero,.card,.summary-bar,.recon-wrap,.bill-list,.day-group')].filter(e=>e.offsetParent).map(e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]});
                  let hit=0;for(let i=0;i<c.length;i++)for(let j=i+1;j<c.length;j++){const a=c[i],b=c[j];if(a[0]<b[2]-1&&b[0]<a[2]-1&&a[1]<b[3]-1&&b[1]<a[3]-1)hit++}
                  return {l:Math.min(...c.map(x=>x[0])),r:Math.max(...c.map(x=>x[2])),top:Math.min(...c.map(x=>x[1])),hit}})()""")
                ok(box['hit'] == 0, f'{at} {t}: {box["hit"]} cards overlap')
                room = w - nav['width']
                ok(box['r'] - box['l'] >= min(room * .9, 1700), f'{at} {t}: content uses only {(box["r"] - box["l"]) / room:.0%} of the width')
                ok(abs((box['l'] - nav['width']) - (w - box['r'])) <= 16, f'{at} {t}: uneven side margins')
                bar = pg.locator('.app-bar').bounding_box(); ok(box['top'] >= bar['y'] + bar['height'], f'{at} {t}: top card is behind the header')
                ok(box['top'] < 140, f'{at} {t}: content starts too low')
                pg.evaluate('scrollTo(0,1e6)'); pg.wait_for_timeout(40)
                y = pg.locator('.nav-shell').bounding_box()['y']; ok(abs(y) < 1, f'{at} {t}: menu scrolls away ({y}px)')
                pg.evaluate('scrollTo(0,0)')
            pg.get_by_role('tab', name='Spending').click(); pg.get_by_role('button', name='Add spending').click(); pg.wait_for_timeout(300)
            dlg = pg.get_by_role('dialog'); r = dlg.bounding_box()
            ok(abs(r['x'] + r['width'] / 2 - w / 2) <= 8 and r['y'] >= 0 and r['y'] + r['height'] <= h, f'{at}: dialog is centred and on screen')
            pg.get_by_label('Amount in pounds').fill('7.25'); dlg.get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(100)
            ok(dlg.count() == 0 and pg.evaluate("JSON.parse(localStorage.getItem('setu-v1')).items.length") == 26, f'{at}: spend is saved')
            pg.get_by_role('tab', name='Home').click()
            ok(pg.get_by_text('Recent spending').is_visible() and pg.get_by_text('£7.25').count() == 1, f'{at}: Home shows recent spending')
            pg.get_by_role('button', name='See all').first.click(); ok(pg.locator('.app-bar h1').inner_text() == 'Spending', f'{at}: "See all" opens the screen')
            pg.keyboard.press('Tab'); c.close()
    c, pg = open_app(1440, 900, data=None)
    ok(pg.get_by_role('button', name='Set up').is_visible() and not pg.locator('.ov').count(), 'first run on a laptop: set-up prompt, no empty cards'); c.close()
    c, pg = open_app(1440, 900); pg.keyboard.press('Tab')
    ok(pg.evaluate("document.activeElement.className").startswith('skip'), 'keyboard: first stop is "Skip to content"'); c.close()
    b.close()
print(f'responsive: {n - len(fails)} passed, {len(fails)} failed'); sys.exit(1 if fails else 0)
