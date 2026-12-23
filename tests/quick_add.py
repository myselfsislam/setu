"""Adding spending by voice or from a picture of a bill, and hiding amounts. Run by checklist.py. All data here is made up."""
import json, re

# Stands in for the browser's speech service: the test says the words
VOICE = """window.__r=[];window.SpeechRecognition=window.webkitSpeechRecognition=class{constructor(){__r.push(this)}start(){this.on=1}stop(){this.onend()}abort(){this.gone=1}
say(t){this.onresult({results:[[{transcript:t}]]});this.onend()}}"""
def until(pg, js):   # wait_for_function needs eval, which the app's security policy blocks
    for _ in range(200):
        if pg.evaluate(js): return
        pg.wait_for_timeout(50)
    raise AssertionError('never happened: ' + js)

def voice_keeps_up(a, same, data):
    """What real browsers do: stop at a pause, write pounds as lb, never say they stopped, refuse the microphone."""
    pg = a.open(data, w=390, h=844); pg.set_default_timeout(15000); d = pg.get_by_role('dialog'); press = lambda n: d.get_by_role('button', name=n, exact=True).click()
    amounts = lambda: [x.input_value() for x in d.get_by_label('Amount in pounds', exact=True).all()]
    def start(): pg.get_by_role('button', name='Say it').click()
    pg.evaluate(f'()=>{{{VOICE}}}'); start(); press('Start talking'); until(pg, '__r[0]&&__r[0].on')
    pg.evaluate("()=>{__r[0].on=0;__r[0].say('12.5 lb in Tesco')}"); until(pg, '__r[0].on'); same(d.get_by_role('button', name='Done', exact=True).count(), 1, 'still listening after a pause')
    pg.evaluate("__r[0].say('and 3 lb on the bus')"); press('Done'); d.get_by_role('button', name='Add 2').wait_for(); same(amounts(), ['12.50', '3.00'], 'both sides of a pause')
    press('Say more'); until(pg, '__r[1]&&__r[1].on'); pg.evaluate("__r[1].say('lunch 8 pounds')"); d.get_by_role('button', name='Add 3').wait_for()   # finishes by itself
    pg.evaluate("SpeechRecognition.prototype.stop=()=>{}"); press('Say more'); until(pg, '__r[2]&&__r[2].on'); pg.evaluate("__r[2].onresult({results:[[{transcript:'tea'}],[{transcript:'tea 2 pounds'}]]})")
    press('Done'); d.get_by_role('button', name='Add 4').wait_for(); same(amounts()[3], '2.00', 'a browser that never says it stopped'); assert pg.evaluate('__r[2].gone'), 'the microphone stays on'
    press('Cancel'); d.wait_for(state='detached')
    pg.evaluate("SpeechRecognition.prototype.start=function(){setTimeout(()=>{this.onerror({error:'not-allowed'});this.onend()})}"); start(); d.get_by_role('button', name='Start talking').wait_for(); pg.wait_for_timeout(300)
    same(d.get_by_role('alert').count(), 0, 'an error before the button is pressed'); press('Start talking'); d.get_by_text('can’t use the microphone').wait_for(); press('Cancel'); d.wait_for(state='detached')
    pg.evaluate("()=>{SpeechRecognition.available=async()=>'available';SpeechRecognition.prototype.start=function(){if(this.processLocally)setTimeout(()=>{this.onerror({error:'language-not-supported'});this.onend()});else this.on=1}}"); start(); until(pg, '__r.at(-1).on')
    same(a.state(pg)['items'], data['items'], 'saved without Add'); same(a.errors, [], 'errors'); pg.context.close()

BILL = """<body style="margin:0;background:#fff"><div style="width:340px;padding:24px;font:16px monospace"><center><b style="font-size:26px">TESCO</b><br>Express</center>
<table width=100%>{}</table><p>18/11/2026 18:42</p></div>"""
ROWS = [('Milk 2L', '1.65'), ('Bread', '2.35'), ('Subtotal', '4.00'), ('Savings', '-0.50'), ('TOTAL', '£3.50'), ('CASH', '£10.00'), ('CHANGE', '£6.50')]
SEEN = """()=>{const o=[];for(const e of document.querySelectorAll('#setu-app main *')){for(const a of e.attributes)if(/^(title|aria-.*|placeholder|alt)$/.test(a.name))o.push(a.value);
for(const n of e.childNodes)if(n.nodeType===3)o.push(n.data);if(e.matches('input[type=number]')&&e.value&&getComputedStyle(e).webkitTextSecurity!=='disc')o.push('typed £'+e.value);
const s=e.getAttribute('style')||'';if(/(width|height|flex-grow|--y):/.test(s)&&getComputedStyle(e).visibility!=='hidden')o.push('bar £1 '+e.className)}return o}"""

def amounts_can_be_hidden(a, same, data):
    H = [{'id': 'h', 'type': 'isa', 'cty': 'uk', 'name': 'ISA', 'value': 15432, 'paid': 12345}, {'id': 'm', 'type': 'mf', 'cty': 'in', 'name': 'Fund', 'value': 543210, 'paid': 432100},
         {'id': 'i', 'type': 'mf', 'cty': 'in', 'src': 'indmoney', 'ac': 'in_mf', 'name': 'Other fund', 'value': 234567, 'paid': 198765, 'units': 1234.5, 'asOf': '2026-12-01'}]
    data = {**data, 'holdings': H, 'profile': {**data['profile'], 'ukDebts': [{'id': 'd', 'type': 'card', 'name': 'Amex', 'bal': 876, 'pay': 65.43, 'day': 3}]}}
    for w in (390, 1280):
        pg = a.open(data, w=w); tabs = ['Home', 'Bills', 'Wealth', 'Settings']
        def shown(t):   # £12, ₹1,200, 34%, 1,234.5
            a.tab(pg, t); pg.wait_for_timeout(250)
            fixed = r'£1 = ₹[\d.]+|^[\d.]+ \(live\)$|₹100\b|₹1\.25L|12\.5%|at least 5%|fit 100%|^100%$|£1\b(?=\))|\(yr \d+\)'   # the same for everyone
            return [x for x in (re.sub(fixed, '', x) for x in pg.evaluate(SEEN)) if re.search(r'[£₹]\s?\d|\d%|\d[\d,]*\.\d', x)]
        for t in tabs: assert shown(t), f'{t}: this check sees no amounts, so it proves nothing'
        a.tab(pg, 'Spending'); spend = pg.locator('main').inner_text(); a.tab(pg, 'Home'); pg.get_by_role('button', name='Hide amounts').click()
        for again in (False, True):
            if again: pg.reload(); pg.locator('.balance-gbp').wait_for()
            for t in tabs: same(shown(t), [], f'{w}px, amounts still showing on {t}')
            a.tab(pg, 'Spending'); same(pg.locator('main').inner_text(), spend, 'Spending while hidden')
        a.tab(pg, 'Wealth'); pg.get_by_role('button', name='Hide amounts').click(); assert shown('Wealth') and shown('Home'), 'amounts do not come back'
        same((a.state(pg)['holdings'], a.errors), (H, []), 'data and errors'); pg.context.close()

def spending_by_voice_or_picture(a, same, data):
    c = a.b.new_context(device_scale_factor=2); p = c.new_page(); p.set_content(BILL.format(''.join(f'<tr><td>{x}<td align=right>{y}' for x, y in ROWS))); bill = p.locator('div').screenshot(); c.close()
    pick = lambda buf, mime='image/png': {'name': 'bill', 'mimeType': mime, 'buffer': buf}
    pg = a.open(data, w=390, h=844); pg.set_default_timeout(20000); d = pg.get_by_role('dialog'); new = lambda: [(x['amt'], x.get('note'), x['cat'], x['date']) for x in a.state(pg)['items'][len(data['items']):]]
    press = lambda n: d.get_by_role('button', name=n, exact=True).click(); field = lambda n: d.get_by_label(n, exact=True)
    pg.evaluate(f'()=>{{{VOICE}}}'); pg.get_by_role('button', name='Say it').click(); d.get_by_role('button', name='Start talking').wait_for(); same(pg.evaluate('__r.length'), 0, 'the microphone before anyone asks')
    press('Start talking'); until(pg, '__r[0]&&__r[0].on'); pg.evaluate("__r[0].say('I spent twelve pounds fifty at Tesco and 3 pounds on the bus yesterday')")
    d.get_by_role('button', name='Add 2').wait_for(); same(new(), [], 'saved before Add'); d.get_by_role('button', name='Remove this one').nth(1).click(); field('What for').fill('Big shop')
    press('Say more'); until(pg, '__r[1]&&__r[1].on'); pg.evaluate("__r[1].say('lunch 8 pounds')"); press('Add 2'); d.wait_for(state='detached')
    want = [(12.5, 'Big shop', 'groceries', '2026-12-14'), (8, 'Lunch', 'eating', '2026-12-15')]; same(new(), want, 'spending by voice')
    pg.get_by_role('button', name='Say it').click(); until(pg, '__r[2]&&__r[2].on'); pg.keyboard.press('Escape'); d.wait_for(state='detached'); assert pg.evaluate('__r[2].gone'), 'the microphone stays on after closing'
    # a picture: without a connection the first time, then for real, then again with no connection
    a.tab(pg, 'Spending'); scan = pg.locator('#main input[type=file]'); until(pg, "!!navigator.serviceWorker.controller"); pg.reload(); a.tab(pg, 'Spending'); pg.wait_for_timeout(800)
    stop = lambda r: r.abort(); pg.context.route('**/reader7/**', stop); scan.set_input_files(pick(bill)); d.get_by_role('alert').wait_for(); assert 'couldn’t load' in d.inner_text(), 'no word about the missing connection'
    pg.context.unroute('**/reader7/**', stop); press('Try again'); until(pg, "document.querySelector('fieldset input')?.value==='3.50'"); same([field(n).input_value() for n in ('Amount in pounds', 'What for', 'Category', 'Date')], ['3.50', 'Tesco', 'groceries', '2026-11-18'], 'read from the bill')
    press('Add'); d.wait_for(state='detached'); want.append((3.5, 'Tesco', 'groceries', '2026-11-18')); same(new(), want, 'spending from a bill')
    scan.set_input_files(pick(b'%PDF-1.4 no picture')); d.get_by_role('alert').wait_for(); assert 'can’t open this file' in d.inner_text() and not d.get_by_role('button', name='Try again').count(), 'a file that is not a picture'; press('Cancel')
    scan.set_input_files(pick(bill)); pg.keyboard.press('Escape'); d.wait_for(state='detached'); pg.wait_for_timeout(1500); same(new(), want, 'closed while reading')
    pg.context.set_offline(True); scan.set_input_files(pick(bill)); d.get_by_text('You already have £3.50 for Tesco').wait_for(); press('Cancel'); pg.context.set_offline(False)
    c = a.b.new_context(); p = c.new_page(); p.goto(a.url + 'privacy.html'); p.evaluate("Promise.all(['setu-reader7','setu-v1-old'].map(k=>caches.open(k))).then(()=>0)"); p.goto(a.url); until(p, '!!navigator.serviceWorker.controller')
    until(p, "caches.has('setu-v1-old').then(x=>!x)"); assert p.evaluate("caches.has('setu-reader7')"), 'an update throws the bill reader away'; c.close()
    same(({u for m, u, b in a.sent}, [b for m, u, b in a.sent if b]), ({'https://api.frankfurter.dev/v1/latest?base=GBP&symbols=INR'}, []), 'requests that leave the device'); same(a.state(pg)['items'][:len(data['items'])], data['items'], 'earlier spending'); same(a.errors, [], 'errors'); pg.context.close()
