"""Phone layout of the Svelte app (production build). Prereq: npm run build. Usage: python tests/phone.py [width ...]
Checks, at four phone sizes in light and dark: no sideways scroll, app bar stays on top, nothing hidden behind the tab bar
at the end of a page, fields don't trigger iOS zoom, tap targets, sheets sit above the tab bar, close by drag and Escape,
each tab keeps its scroll position; and that the phone styles don't leak to 768px and up."""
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
                small = pg.evaluate("[...document.querySelectorAll('input:not([type=checkbox]):not([type=file]),select,textarea')].filter(e=>e.offsetParent&&parseFloat(getComputedStyle(e).fontSize)<16).length")
                ok(small == 0, f'{at} {t}: {small} fields under 16px make iOS zoom')
                clash = pg.evaluate("[...document.querySelectorAll('.sum-block')].filter(e=>e.scrollWidth>e.clientWidth+1).length")
                ok(clash == 0, f'{at} {t}: totals run into each other')
                pg.evaluate('scrollTo(0,1e6)'); pg.wait_for_timeout(60)
                ok(abs(pg.locator('.app-bar').bounding_box()['y']) < 1, f'{at} {t}: app bar stays on top')
                gap = pg.evaluate("(()=>{const k=[...document.querySelector('#setu-app>main').children].filter(e=>e.textContent.trim()&&!e.matches('.fab')).pop();return document.querySelector('.bottom-nav').getBoundingClientRect().top-k.getBoundingClientRect().bottom})()")
                ok(gap >= 0, f'{at} {t}: last item hidden behind the tab bar by {-gap:.0f}px')
            for el in pg.locator('.nav-item').all():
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
    for w in (768, 1280):
        c, pg = open_app(w, 900)
        ok(not pg.locator('.app-bar').is_visible() and pg.locator('.month-bar').is_visible(), f'{w}: phone layout leaked to a wide screen'); c.close()
    b.close()
print(f'phone: {n - len(fails)} passed, {len(fails)} failed'); sys.exit(1 if fails else 0)
