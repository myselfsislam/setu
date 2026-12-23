"""What must always work in Setu: one check per line of .foundry/checklist.md, run on the production build.
Prereq: npm run build. Usage: python tests/checklist.py [--write CHECKLIST_FILE] [line ...]
Prints PASS or FAIL per line. --write also fills in the Result column of the checklist.
Exit code 1 if any of the lines run fails. All data here is made up."""
import concurrent.futures as cf, functools, http.server, json, os, re, subprocess, sys, threading
from playwright.sync_api import sync_playwright
import account, quick_add

HERE = os.path.dirname(os.path.abspath(__file__)); DIST = os.path.join(os.path.dirname(HERE), 'dist')
if not os.path.exists(DIST + '/index.html'): sys.exit('Run "npm run build" first')
args = sys.argv[1:]
out_file = args.pop(args.index('--write') + 1) if '--write' in args else None
only = [int(a) for a in args if a.isdigit()]

class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128   # the default, 5, resets connections when a first visit fetches everything at once

class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path): return super().translate_path(path.replace('/setu/', '/', 1))
    def log_message(self, *a): pass

def serve():
    s = Server(('127.0.0.1', 0), functools.partial(H, directory=DIST))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f'http://127.0.0.1:{s.server_port}/setu/'

NOW = '2026-12-15T10:00:00'
BILLS = [{'id': 'a', 'name': 'Council tax', 'amt': 142, 'day': 5, 'every': 1}, {'id': 'b', 'name': 'Gym', 'amt': 50, 'day': 28, 'every': 1},
         {'id': 'c', 'name': 'Car insurance', 'amt': 600, 'day': 3, 'every': 12, 'from': '2026-03'}]
DATA = {'v': 1, 'checks': {'bank': True}, 'cats': None,
        'profile': {'name': 'Test', 'salary': 62000, 'rent': 1250, 'rentDay': 1, 'moved': '2024-09-02', 'ukItems': BILLS,
                    'pension': 0, 'indiaItems': [{'id': 'p', 'name': 'Parents', 'amt': 10000, 'day': 2, 'src': 'uk'}, {'id': 'q', 'name': 'Maid', 'amt': 5000, 'day': 2, 'src': 'in'}]},
        'items': [{'id': 'x', 'date': '2026-12-10', 'cat': 'groceries', 'amt': 40, 'note': 'Zzsecret shop', 'created': 1}],
        'holdings': [{'id': 'h', 'type': 'isa', 'cty': 'uk', 'name': 'Zzsecret ISA', 'value': 15000, 'paid': 12000}],
        # written by the old app; the new one doesn't show these, and must not lose them
        'recur': [{'id': 'r', 'amt': 9}], 'credits': [{'id': 'k', 'amt': 20}], 'startDate': '2025-01-01', 'ilr': {'from': '2024-09-02', 'trips': []}}

class App:
    def __init__(self, pw, url):
        self.pw, self.url, self.b = pw, url, pw.chromium.launch()
    def open(self, data=DATA, w=1280, h=900, fresh=False, **kw):
        c = self.b.new_context(viewport={'width': w, 'height': h}, accept_downloads=True, **kw); self.sent = []; self.errors = []
        if data is not None: c.add_init_script(f"if(!localStorage.getItem('setu-v1'))localStorage.setItem('setu-v1',{json.dumps(json.dumps(data))})")
        c.on('request', lambda r: None if r.url.startswith((self.url, 'blob:', 'data:')) else self.sent.append((r.method, r.url, r.post_data or '')))
        c.route(lambda u: not u.startswith(self.url), lambda r: r.abort())
        pg = c.new_page(); pg.clock.set_fixed_time(NOW); pg.on('pageerror', lambda e: self.errors.append(str(e))); pg.goto(self.url)
        return pg
    def tab(self, pg, name): pg.get_by_role('tab', name=name).click(); pg.wait_for_timeout(200)
    def state(self, pg): return json.loads(pg.evaluate("localStorage.getItem('setu-v1')"))

def same(a, b, what): assert a == b, f'{what}: expected {b!r}, got {a!r}'
def money(t): return float(re.sub(r'[^\d.-]', '', t.replace('−', '-')))

def data_is_kept(a):
    pg = a.open(); a.tab(pg, 'Spending'); pg.get_by_role('button', name='Add spending').click()
    pg.get_by_label('Amount in pounds').fill('7.25'); pg.get_by_role('dialog').get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(200)
    pg.reload(); s = a.state(pg)
    same([i['amt'] for i in s['items'] if i['id'] != 'x'], [7.25], 'new entry after reopening')
    a.tab(pg, 'Spending'); assert pg.get_by_text('£7.25').count(), 'the new entry is not shown after reopening'
    same(s['recur'], [], 'repeating costs from the old app'); same([b['amt'] for b in s['profile']['ukItems'] if b['id'] == 'rec-r'], [9], 'the repeating cost, now a bill')
    s['profile']['ukItems'] = s['profile']['ukItems'][:len(BILLS)]
    for k in DATA:
        if k not in ('items', 'recur'): same(s.get(k), DATA[k], f'"{k}" after saving something else')

def backup_restores_everything(a):
    pg = a.open(); a.tab(pg, 'Settings')
    with pg.expect_download() as d: pg.get_by_role('button', name='Download backup file').click()
    f = d.value.path(); pg2 = a.open(data=None); a.tab(pg2, 'Settings')
    pg2.locator('#backup input[type=file]').set_input_files({'name': 'setu-backup.json', 'mimeType': 'application/json', 'buffer': open(f, 'rb').read()})
    pg2.get_by_role('button', name='Restore', exact=True).click(); pg2.get_by_text('Backup restored').wait_for()
    want = a.state(pg); want.pop('lastBackup', None); assert want['items'] == DATA['items'] and want['holdings'] == DATA['holdings']
    s = a.state(pg2); s.pop('lastBackup', None); same(s, want, 'data on the new device')
    a.tab(pg2, 'Settings'); pg2.get_by_text('Copy or paste as text').click()
    pg2.get_by_label('Paste backup text').fill('{"not":"a backup"}'); pg2.get_by_role('button', name='Restore from text').click()
    assert pg2.get_by_role('alert').count(), 'a wrong file gives no message'
    s = a.state(pg2); s.pop('lastBackup', None); same(s, want, 'data after a wrong file')

def take_home_pay(a):
    def month(g):                                              # England, 2026/27, no pension: GOV.UK bands, worked out separately from the app
        ti = max(0, g - (12570 if g <= 100000 else max(0, 12570 - (g - 100000) / 2)))
        tax = .2 * min(ti, 37700) + .4 * max(0, min(ti, 125140) - 37700) + .45 * max(0, ti - 125140)
        return (g - tax - .08 * max(0, min(g, 50270) - 12570) - .02 * max(0, g - 50270)) / 12
    for g, scot, want in [(g, False, month(g)) for g in (12000, 30000, 50000, 62000, 110000, 150000)] + [(50000, True, (50000 - 8982.05 - .08 * (50000 - 12570)) / 12)]:
        pg = a.open({'v': 1, 'checks': {}, 'cats': None, 'items': [], 'profile': {'salary': g, 'scot': scot, 'pension': 0}})
        got = money(pg.locator('.balance-gbp').inner_text()); pg.context.close()
        assert abs(got - want) <= 1, f'£{g:,}{" in Scotland" if scot else ""}: expected £{want:,.0f} a month, got £{got:,.0f}'
    same(_home(a, salary=50000, scot='false', pension=0), _home(a, salary=50000, scot=False, pension=0), 'the old app\'s "not in Scotland"')
    same(_home(a, salary=50000, pension=''), _home(a, salary=50000, pension=5), 'pension left blank (5% is assumed)')

def _home(a, **profile):
    pg = a.open({'v': 1, 'checks': {}, 'cats': None, 'items': [], 'profile': profile}); v = money(pg.locator('.balance-gbp').inner_text()); pg.context.close(); return v

def home_balance_matches_bills(a):
    r = subprocess.run([sys.executable, HERE + '/parity.py'], capture_output=True, text=True); assert r.returncode == 0, (r.stdout + r.stderr).strip()[-600:]
    pg = a.open({**DATA, 'credits': [], 'recur': []}); hero = {m.locator('.metric-label').inner_text(): money(m.locator('.metric-val').inner_text()) for m in pg.locator('.metric').all()}
    a.tab(pg, 'Bills'); paid = money(pg.locator('.sum-val.paid').inner_text())
    # rate is 129 without a connection: Parents 10,000 rupees comes from UK pay, Maid 5,000 from an Indian account
    assert abs(paid - (1392 + 15000 / 129)) < .02, f'Bills screen, paid so far: {paid}'; paid = round(paid - 5000 / 129)
    same(hero['Bills paid'], paid, 'Home "Bills paid" against the Bills screen')
    a.tab(pg, 'Home'); salary = round((62000 - 12232 - 3250.6) / 12)
    assert abs(money(pg.locator('.balance-gbp').inner_text()) - (salary - paid - 40)) <= 1, 'Home balance is not salary - paid bills - spending'

def pay_day_is_kept(a):
    """Editing something else never moves the month; every day the old app allows is kept."""
    for day in (None, 1, 22, 25, 29, 31):
        prof = {k: v for k, v in {**DATA['profile'], 'payday': day}.items() if v is not None}
        pg = a.open({**DATA, 'recur': [], 'profile': prof}); shows = lambda: (pg.locator('.month-pill span').inner_text(), pg.locator('.balance-gbp').inner_text()); was = shows()
        a.tab(pg, 'Settings'); same(pg.get_by_label('Pay day').input_value(), str(day or 1), 'pay day shown in Settings')
        f = pg.get_by_label('Your name'); f.fill('Another'); f.blur(); a.tab(pg, 'Home')
        same(shows(), was, f'month and balance after changing only the name (pay day {day})'); same(a.state(pg)['profile'].get('payday'), day, 'saved pay day'); pg.context.close()

def newer_data_is_kept(a):
    """A screen left open never puts its old values back over what another tab or the old app saved since."""
    newer = {**DATA, 'recur': [], 'profile': {**DATA['profile'], 'salary': 70000, 'payday': 22, 'ukItems': BILLS + [{'id': 'z', 'name': 'New bill', 'amt': 9, 'day': 1, 'every': 1}]}, 'split': {'amt': 777, 'cur': 'inr'}}
    put = lambda pg, o: pg.evaluate("t=>localStorage.setItem('setu-v1',t)", json.dumps(o))   # same page, so it gets no storage event: the worst case
    def check(pg, what, **prof):
        s = a.state(pg); same({k: s['profile'].get(k) for k in newer['profile']}, {**newer['profile'], **prof}, what); same(s['split'].get('amt'), 777, what + ', Wealth plan')
    pg = a.open({**DATA, 'recur': []}); a.tab(pg, 'Settings'); put(pg, newer)
    f = pg.get_by_label('Your name'); f.fill('Another'); f.blur(); check(pg, 'after changing the name', name='Another')
    same(pg.get_by_label('Annual salary').input_value(), '70000', 'salary shown after saving'); pg.context.close()
    pg = a.open({**DATA, 'recur': []}); a.tab(pg, 'Settings'); put(pg, newer); pg.get_by_role('button', name='Gym').click(); pg.get_by_role('dialog').get_by_label('Amount').fill('60')
    pg.get_by_role('button', name='Save', exact=True).click()
    same([(b['id'], b['amt']) for b in a.state(pg)['profile']['ukItems']], [('a', 142), ('b', 60), ('c', 600), ('z', 9)], 'bills after changing one'); same(a.state(pg)['profile']['salary'], 70000, 'salary after changing a bill'); pg.context.close()
    # the real journey: Settings, another page, newer data saved meanwhile, Back
    pg = a.open({**DATA, 'recur': []}); a.tab(pg, 'Settings'); pg.get_by_role('link', name='Privacy').click(); pg.wait_for_url('**/privacy.html'); put(pg, newer); pg.go_back(); pg.wait_for_timeout(300)
    a.tab(pg, 'Settings'); f = pg.get_by_label('Your name'); f.fill('Another'); f.blur(); check(pg, 'after coming back from another page', name='Another')
    a.tab(pg, 'Wealth'); same(pg.get_by_label('Total this month').input_value(), '777', 'Wealth plan shown'); pg.context.close()
    # two tabs: the open one follows, but never wipes what is being typed
    pg = a.open({**DATA, 'recur': []}); a.tab(pg, 'Settings'); pg.get_by_label('Your name').fill('Typing'); p2 = pg.context.new_page(); p2.goto(a.url); put(p2, newer); pg.wait_for_timeout(200)
    same(pg.get_by_label('Your name').input_value(), 'Typing', 'half-typed name'); pg.get_by_label('Your name').blur(); check(pg, 'after the other tab saved', name='Typing'); pg.context.close()

def works_without_storage(a):
    c = a.b.new_context(); c.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError')}})"); c.route(lambda u: not u.startswith(a.url), lambda r: r.abort())
    pg = c.new_page(); pg.goto(a.url)
    for t in ['Spending', 'Bills', 'Wealth', 'Settings', 'Home']: a.tab(pg, t); assert pg.locator('#main').count() and pg.locator('#main').inner_text().strip(), f'{t} is blank when the browser blocks storage'
    assert not pg.get_by_text('couldn’t open your saved data').count(), 'recovery screen shown when the browser blocks storage'; c.close()

def saved_data_is_never_lost(a):
    pay_day_is_kept(a); newer_data_is_kept(a); works_without_storage(a)
    good = json.dumps(DATA); key = "localStorage.getItem('setu-v1')"
    def raw(text, copy=None):                                   # opens the app on exactly this stored text
        pg = a.open(data=None); pg.evaluate("([t,c])=>{localStorage.setItem('setu-v1',t);if(c)localStorage.setItem('setu-v1-before-restore',c)}", [text, copy]); pg.reload(); pg.wait_for_timeout(300); return pg
    for bad in (good[:-25], good.replace('"v": 1', '"v": 2', 1), 'not json', json.dumps({**DATA, 'items': [None]})):
        pg = raw(bad); pg.get_by_text('couldn’t open your saved data').wait_for(); same(pg.evaluate(key), bad, 'unreadable data after opening')
        with pg.expect_download() as d: pg.get_by_role('button', name='Download a copy').click()
        same(open(d.value.path(), encoding='utf-8').read(), bad, 'the downloaded copy')
    pg.locator('#backup input[type=file]').set_input_files({'name': 'b.json', 'mimeType': 'application/json', 'buffer': good.encode()})
    pg.get_by_role('button', name='Restore', exact=True).click(); pg.get_by_text('Backup restored').wait_for(); same(a.state(pg)['holdings'], DATA['holdings'], 'restored from the recovery screen'); pg.context.close()
    crash = json.dumps({**DATA, 'dismissedNudges': 5}); pg = raw(crash, good); pg.get_by_text('couldn’t open your saved data').wait_for(); pg.get_by_text('Copy or paste as text').click()
    pg.get_by_label('Paste backup text').fill(json.dumps({**DATA, 'profile': {**DATA['profile'], 'name': 'Third'}})); pg.get_by_role('button', name='Restore from text').click(); pg.get_by_role('button', name='Restore', exact=True).click(); pg.get_by_text('Backup restored').wait_for()
    same(pg.evaluate("localStorage.getItem('setu-v1-before-restore')"), good, 'the good copy after a restore from the recovery screen'); pg.context.close()
    pg = raw(good[:-25], good); pg.get_by_role('button', name='Undo restore').click(); pg.get_by_role('button', name='Yes, go back').click(); pg.locator('.balance-gbp').wait_for(); pg.context.close()
    # starting again leaves nothing behind, and never deletes data that was repaired meanwhile
    pg = raw('{"cut', good); pg.evaluate("['setu-sync','setu-sync-base','setu-v1-before-sync'].forEach(k=>localStorage.setItem(k,'{}'))"); pg.get_by_role('button', name='Start again').click(); pg.get_by_role('button', name='Delete and start again').click(); pg.get_by_role('button', name='Set up').wait_for()
    same(pg.evaluate("Object.keys(localStorage).filter(k=>/^setu-(v1|sync)/.test(k))"), [], 'left after starting again'); pg.context.close()
    pg = raw('{"cut'); pg.get_by_role('button', name='Start again').click(); pg.evaluate("t=>localStorage.setItem('setu-v1',t)", json.dumps({**DATA, 'recur': []})); pg.get_by_role('button', name='Delete and start again').click(); pg.locator('.balance-gbp').wait_for(); same(a.state(pg)['holdings'], DATA['holdings'], 'data repaired in another tab'); pg.context.close()
    # a damaged backup is refused; a wrong one can be undone; "Start over" in the old app leaves nothing behind
    pg = a.open({**DATA, 'recur': []}); before = a.state(pg); a.tab(pg, 'Settings'); pg.get_by_text('Copy or paste as text').click()
    def paste(o): pg.get_by_label('Paste backup text').fill(json.dumps(o)); pg.get_by_role('button', name='Restore from text').click()
    for x in ({'items': [None]}, {'items': [{'id': '1', 'amt': 1}]}, {'cats': {'a': 1}}, {'profile': {'ukItems': [None]}}): paste({**DATA, **x}); assert pg.get_by_role('alert').count(), f'damaged backup accepted: {x}'
    same(a.state(pg), before, 'data after damaged backups'); other = {'v': 1, 'profile': {'name': 'Wrong', 'salary': 1}}
    def restore_other(): paste(other); pg.get_by_role('button', name='Restore', exact=True).click(); pg.get_by_text('Backup restored').wait_for(); same(a.state(pg)['profile']['name'], 'Wrong', 'restored'); a.tab(pg, 'Settings')
    restore_other(); pg.get_by_role('button', name='Undo restore').click(); pg.get_by_role('button', name='Yes, go back').click(); pg.locator('.balance-gbp').wait_for(); same(a.state(pg), before, 'data after Undo restore')
    pg.context.close(); pg = raw(good); a.tab(pg, 'Settings'); pg.get_by_text('Copy or paste as text').click(); restore_other()
    pg.evaluate("localStorage.removeItem('setu-v1')"); pg.reload(); pg.wait_for_timeout(200); same(pg.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('setu-v1'))"), [], 'left after Start over')

def fits_every_screen(a):
    sizes = [['320', '360', '393', '430'], ['768', '834', '844', '1024'], ['1280', '1440'], ['1920', '2560']]
    with cf.ThreadPoolExecutor(2) as ex:                       # two at a time, so a small laptop isn't overloaded
        for r in ex.map(lambda s: subprocess.run([sys.executable, HERE + '/responsive.py', *s], capture_output=True, text=True), sizes):
            assert r.returncode == 0, (r.stdout + r.stderr).strip()[:600]

def nothing_leaves_the_device(a):
    pg = a.open(); pg.wait_for_timeout(500)
    for t in ['Spending', 'Bills', 'Wealth', 'Settings', 'Home']: a.tab(pg, t)
    a.tab(pg, 'Spending'); pg.get_by_role('button', name='Add spending').click(); pg.get_by_label('Amount in pounds').fill('7.25')
    pg.get_by_role('dialog').get_by_role('button', name='Add', exact=True).click(); pg.wait_for_timeout(300)
    same({(m, u, b) for m, u, b in a.sent}, {('GET', 'https://api.frankfurter.dev/v1/latest?base=GBP&symbols=INR', '')}, 'requests that leave the device')
    same(pg.context.cookies(), [], 'cookies')

def everyday_money_is_edited(a):
    """Every form for everyday money and investments, then the old app opens the result and agrees."""
    data = {**DATA, 'recur': [], 'credits': [], 'startDate': '2026-11-01', 'months': {}, 'holdings': DATA['holdings'] + [{'id': 'fd', 'type': 'fd', 'cty': 'in', 'name': 'Old deposit', 'value': 50000, 'paid': 50000, 'hist': [['2026-11-01', 50000]]}]}
    pg = a.open(data, w=390, h=844); pg.set_default_timeout(6000); dlg = pg.get_by_role('dialog'); S = lambda: a.state(pg)
    def go(tab, *names):
        a.tab(pg, tab)
        for n in names: pg.locator('#main').get_by_role('button', name=n).first.click()
        dlg.locator('input,button.btn,ul button').first.wait_for()
    def fill(**kw):
        for k, v in kw.items(): dlg.get_by_label(k.replace('_', ' '), exact=True).first.fill(str(v))
    def choose(label, v): dlg.get_by_label(label, exact=True).first.select_option(v)
    def press(n): dlg.get_by_role('button', name=n, exact=True).click(); pg.wait_for_timeout(120)
    def closed(what): same(dlg.count(), 0, what + ': form still open')
    go('Settings', 'Add an India payment'); fill(Payment_name='Insurance', Amount_each_month=2500); choose('Paid from', 'in'); press('Add'); closed('India payment')
    go('Settings', 'Parents'); fill(Amount_each_month=12000); press('Save')
    same([(x['name'], x['amt'], x['src']) for x in S()['profile']['indiaItems']], [('Parents', 12000, 'uk'), ('Maid', 5000, 'in'), ('Insurance', 2500, 'in')], 'India payments')
    go('Settings', 'Add a loan or card'); fill(Still_owed=900, Monthly_payment=45); press('In the UK (£)'); choose('Type', 'card'); fill(**{'Name (optional)': 'Amex'}); press('Add'); closed('UK card')
    go('Settings', 'Add a loan or card'); choose('Type', 'home'); fill(Still_owed=3000000, Monthly_payment=25000); press('Add')
    p = S()['profile']; same((p['ukDebts'][0]['pay'], p['debts']['home']['emi'], p['emi'], sorted(p['debts'])), (45, 25000, 25000, ['car', 'card', 'home', 'personal', 'unsecured']), 'loans')
    go('Settings', 'Home loan'); press('Remove'); same(S()['profile']['emi'], 0, 'loan removed'); go('Settings', 'Add a loan or card'); choose('Type', 'car'); fill(Monthly_payment=9000); press('Add')
    go('Home', 'Add the salary you got'); fill(Salary_you_received=3900, Left_from_last_month=100); fill(Date_it_arrived='2026-10-01'); press('Save'); assert dlg.get_by_role('alert').count(), 'a far-off pay date is accepted'
    fill(Date_it_arrived='2026-12-02'); press('Save'); closed('salary'); same(S()['months']['2026-12'], {'salary': 3900, 'carry': 100, 'paidOn': '2026-12-02'}, 'salary')
    go('Spending', 'Money in'); fill(Amount_received=75.5, Where_from='Shop'); press('Add money in'); dlg.get_by_role('button', name='Change Shop').click(); fill(Amount_received=80); press('Save change'); press('Cancel')
    same([(c['amt'], c['note'], c['date']) for c in S()['credits']], [(80, 'Shop', NOW[:10])], 'other money in')
    go('Spending', 'Budgets'); fill(Groceries=300); press('Save'); s = S(); same((s['profile']['everyday'], s['cats'][0]['budget']), (660, 300), 'category budget')
    a.tab(pg, 'Settings'); f = pg.get_by_label('Monthly spending budget'); f.fill('1320'); f.blur(); same([c['budget'] for c in S()['cats']], [600, 240, 180, 180, 120], 'categories after a new total')
    go('Spending', 'Export')
    with pg.expect_download() as d: press('All my spending')
    same(open(d.value.path(), encoding='utf-8').read().split('\n')[1:], ['2026-12-10,Zzsecret shop,Groceries,40.00,5160,'], 'spreadsheet')
    # investments: typed in, changed, live fund, live share, removed and undone
    go('Wealth', 'Add an investment'); dlg.get_by_role('button', name='EPF, PPF').click(); fill(Name='My EPF', Worth_today=100000); press('Add'); closed('EPF')
    same([(h['type'], h['value'], h['paid'], h['rate'], h['hist']) for h in S()['holdings'] if h['name'] == 'My EPF'], [('epf', 100000, 100000, 8.25, [[NOW[:10], 100000]])], 'EPF')
    go('Wealth', 'Old deposit'); fill(**{'Money added since (optional)': 1000}); press('Save'); same([(h['value'], h['paid'], len(h['hist'])) for h in S()['holdings'] if h['id'] == 'fd'], [(51000, 51000, 2)], 'money added')
    asked = []; ctx = pg.context
    def fund(r): asked.append(r.request.url); r.fulfill(json=[{'schemeCode': 11, 'schemeName': 'Test Flexi Cap Fund - Direct Plan - Growth'}] if 'search' in r.request.url else {'meta': {'scheme_name': 'T'}, 'data': [{'date': '14-12-2026', 'nav': '20'}, {'date': '01-12-2026', 'nav': '10'}]})
    ctx.route('https://api.mfapi.in/**', fund); ctx.route('**/news.json*', lambda r: r.fulfill(json={'prices': {}, 'stocks': {'dates': ['2026-12-14'], 's': {'TCS': {'n': 'Tata Consultancy Services Ltd.', 'c': [3000], 'l': 3100, 'lt': '2026-12-15', 'd1': 1}}}}))
    go('Wealth', 'Add an investment'); dlg.get_by_role('button', name='Mutual fund or SIP').click(); fill(Search='flexi'); dlg.get_by_role('button', name='Test Flexi').click(); choose('What to add', 'lump'); fill(Amount=1000, Date_bought='2026-12-01'); press('Add'); closed('fund'); pg.wait_for_timeout(400)
    h = next(h for h in S()['holdings'] if h.get('src') == 'mf'); same((h['name'], h['value'], h['paid'], h['tx'][0]['units']), ('Test Flexi Cap Fund', 2000, 1000, 100), 'live fund')
    same(sorted(asked), ['https://api.mfapi.in/mf/11', 'https://api.mfapi.in/mf/search?q=flexi'], 'what the fund price service is asked')
    go('Wealth', 'Add an investment'); dlg.get_by_role('button', name='Shares in India').click(); fill(Search='tcs'); dlg.get_by_role('button', name='Tata Consultancy').click(); fill(Number_of_shares=10, Average_price_paid=2500); press('Add'); pg.wait_for_timeout(300)
    h = next(h for h in S()['holdings'] if h.get('src') == 'stk'); same((h['value'], h['paid']), (31000, 25000), 'live share')
    go('Wealth', 'Tata Consultancy'); fill(Number_of_shares=2, Price_per_share=3000); press('Add purchase'); same(next(h['value'] for h in S()['holdings'] if h.get('src') == 'stk'), 37200, 'after buying more'); n = len(S()['holdings'])
    press('Remove'); same(len(S()['holdings']), n - 1, 'removed'); pg.get_by_test_id('toast-undo').click(); same(len(S()['holdings']), n, 'after Undo')
    same(a.errors, [], 'errors'); now = money(_show(a, pg)); s = S()
    same((s['items'], s['profile']['ukItems'], s['ilr']), (data['items'], BILLS, data['ilr']), 'everything else')
    pg.context.close()
    # prices that arrive late never cancel an Undo, and never keep data someone asked to delete; a long visit gets new prices
    LF = {'id': 'm', 'cty': 'in', 'type': 'mf', 'src': 'mf', 'code': '11', 'name': 'Fund', 'value': 1000, 'paid': 1000, 'hist': [], 'tx': [{'id': 't', 'd': '2026-12-01', 'amt': 1000}]}; SH = {'id': 's', 'cty': 'in', 'type': 'shares', 'src': 'stk', 'code': 'TCS', 'name': 'TCS', 'value': 100, 'paid': 100, 'hist': [], 'tx': [], 'hold': {'d': '2026-12-01', 'units': 1, 'paid': 100}}
    late = {**data, 'holdings': data['holdings'] + [LF, SH, {'id': 'z', 'name': 'No country', 'type': 'pension', 'value': 5, 'paid': 5, 'hist': []}]}; held, price = [], [100]
    def slow(what):
        nonlocal pg, dlg
        held.clear(); pg = a.open(None); pg.set_default_timeout(6000); dlg = pg.get_by_role('dialog'); pg.context.route('https://api.mfapi.in/**', held.append)
        pg.context.route('**/news.json*', lambda r: r.fulfill(json={'stocks': {'dates': ['2026-12-14'], 's': {'TCS': {'n': 'TCS', 'c': [1], 'l': price[0], 'lt': '2026-12-15'}}}}))
        pg.evaluate("t=>localStorage.setItem('setu-v1',t)", json.dumps(late)); pg.reload(); a.tab(pg, 'Wealth'); pg.wait_for_timeout(300); same(len(held), 1, what + ': price requests')
    def arrive(): held[0].fulfill(json={'data': [{'date': '14-12-2026', 'nav': '20'}, {'date': '01-12-2026', 'nav': '10'}]}); pg.wait_for_timeout(300)
    worth = lambda i: next(h['value'] for h in S()['holdings'] if h['id'] == i)
    slow('undo'); go('Wealth', 'Old deposit'); press('Remove'); arrive(); pg.get_by_test_id('toast-undo').click(); pg.wait_for_timeout(200); same((worth('fd'), worth('m'), worth('s')), (50000, 2000, 100), 'Undo after a late price')
    go('Wealth', 'No country'); same(dlg.count(), 1, 'an investment without a country opens'); press('Cancel')
    price[0] = 250; pg.clock.set_fixed_time('2026-12-18T10:00:00'); a.tab(pg, 'Home'); a.tab(pg, 'Wealth'); pg.wait_for_timeout(400); same(worth('s'), 250, 'share price three days later, same visit'); pg.context.close()
    slow('start over'); go('Settings', 'Start over'); arrive(); press('Delete everything'); pg.get_by_role('button', name='Set up').wait_for(); same(pg.evaluate("localStorage.getItem('setu-v1')"), None, 'data after a late price'); pg.context.close()
    # start over: cancelling keeps everything, confirming leaves nothing of the person's behind
    pg = a.open(data=None); pg.set_default_timeout(6000); dlg = pg.get_by_role('dialog'); pg.evaluate("t=>{localStorage.setItem('setu-v1',t);localStorage.setItem('setu-sync','{}')}", json.dumps(data)); pg.reload(); go('Settings', 'Start over'); assert dlg.get_by_text('online copy stays').count(), 'no word about the online copy'
    press('Cancel'); same(S()['holdings'][0]['id'], 'h', 'after Cancel'); go('Settings', 'Start over'); dlg.get_by_role('button', name='Delete everything').click(); pg.get_by_role('button', name='Set up').wait_for()
    same(pg.evaluate("Object.keys(localStorage).filter(k=>/^setu-(v1|sync)/.test(k))"), [], 'left after starting over'); pg.context.close()

def data_is_recoverable(a):
    backup_restores_everything(a); saved_data_is_never_lost(a)

def _show(a, pg): a.tab(pg, 'Home'); return pg.locator('.balance-gbp').inner_text()

def new_user_can_set_up(a):
    pg = a.open(data=None, w=390, h=844); pg.get_by_role('button', name='Set up').click()
    same(pg.locator('.app-bar h1').inner_text(), 'Settings', '"Set up" opens')
    f = pg.locator('#main input[type=number]').first; f.focus(); f.blur(); a.tab(pg, 'Home')
    assert pg.get_by_text('Already use Setu?').count(), 'leaving a field empty counts as having data'
    a.tab(pg, 'Settings'); f.fill('30000'); f.blur(); hint = money(re.search(r'£[\d,]+', pg.locator('#main .hint').filter(has_text='take-home').inner_text())[0]); a.tab(pg, 'Home')
    same(money(pg.locator('.balance-gbp').inner_text()), hint, 'monthly pay on Home against Settings'); assert 1900 < hint < 2093, f'take-home pay of 30,000 with 5% pension: {hint}'
    pg.reload(); same(money(pg.locator('.balance-gbp').inner_text()), hint, 'monthly pay after reopening')
    same(pg.get_by_role('button', name='Set up').count(), 0, 'set-up prompts left'); same(a.errors, [], 'errors')

def bills_by_month(a):
    pg = a.open(); a.tab(pg, 'Bills'); pg.get_by_role('button', name='Mark as paid: Gym').click(); pg.wait_for_timeout(100)
    same(money(pg.locator('.sum-val.paid').inner_text()) if pg.locator('.sum-val.paid').count() else 'all paid', 'all paid', 'after paying the last bill')
    pg.reload(); a.tab(pg, 'Bills'); assert pg.get_by_role('button', name='Mark as unpaid: Gym').count(), 'the bill is unpaid again after reopening'
    same(pg.get_by_text('Car insurance').count(), 0, 'a yearly bill shown in a month when it is not due')

def update_arrives(a):
    """A new version shows on the next visit, although the host says pages may be reused for 10 minutes."""
    newer = [False]
    class C(H):
        def end_headers(self): self.send_header('Cache-Control', 'max-age=600'); super().end_headers()
        def do_GET(self):
            path = self.path.split('?')[0].removeprefix('/setu/')
            if not newer[0] or path not in ('', 'index.html', 'sw.js'): return super().do_GET()
            t = open(f"{DIST}/{path or 'index.html'}").read(); t = t.replace("VERSION = '", "VERSION = 'next-") if path == 'sw.js' else t.replace('</head>', '<meta name="test-version" content="next"></head>')
            self.send_response(200); self.send_header('Content-Type', 'text/javascript' if path == 'sw.js' else 'text/html'); self.end_headers(); self.wfile.write(t.encode())
    s = Server(('127.0.0.1', 0), functools.partial(C, directory=DIST)); threading.Thread(target=s.serve_forever, daemon=True).start()
    b = a.pw.chromium.launch(args=['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])   # no routes here: they switch the browser's own cache off
    pg = b.new_page(); url = f'http://127.0.0.1:{s.server_port}/setu/'; pg.goto(url); assert pg.evaluate("Promise.race([navigator.serviceWorker.ready.then(()=>1),new Promise(f=>setTimeout(()=>f(0),15000))])"), 'offline use is not set up on the first visit'; pg.wait_for_timeout(800)
    newer[0] = True; pg.goto('about:blank'); pg.goto(url)
    assert pg.locator('meta[name=test-version]').count(), 'the old version still opens after an update'
    pg.wait_for_function("caches.keys().then(k=>k.length==1&&k[0].startsWith('next-'))", timeout=8000); s.shutdown(); s.server_close(); pg.goto('about:blank'); pg.goto(url)
    assert pg.locator('meta[name=test-version]').count() and pg.locator('#main').count(), 'without a connection, the old version opens after an update'; b.close()

def opens_offline(a):
    update_arrives(a)
    pg = a.open(); pg.wait_for_timeout(2500)                     # one visit only
    pg.goto(a.url + 'legacy.html'); same(pg.url, a.url, 'a bookmark to the removed old app opens'); assert pg.locator('.balance-gbp').count(), 'no data after opening an old bookmark'
    a.server.shutdown(); a.server.server_close()                # really gone, not just simulated
    try: pg.reload(timeout=5000)
    except Exception: raise AssertionError('the app does not open without a connection')
    assert pg.locator('.balance-gbp').count(), 'the app does not open without a connection'
    a.tab(pg, 'Settings'); pg.get_by_role('button', name='Add a bill').click(); pg.get_by_label('Bill name').wait_for(timeout=5000)

def data_is_kept_and_opens_offline(a): data_is_kept(a); opens_offline(a)
def account_and_sync(a):
    def part(n):   # each with its own browser
        with sync_playwright() as pw: b = App(pw, a.url); account.check(b, DATA, same, n); b.b.close()
    with cf.ThreadPoolExecutor(4) as ex: [f.result() for f in [ex.submit(part, n) for n in range(7)]]

def rate_is_kept_fresh(a):
    """The balance uses the £/₹ rate, so an app left open must not keep an old one: two devices would show different balances."""
    pg = a.open(); rate = [121.4]; asked = []; bal = lambda: pg.locator('.balance-gbp').inner_text()
    pg.context.route('**/api.frankfurter.dev/**', lambda r: (asked.append(1), r.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*'}, content_type='application/json', body=json.dumps({'rates': {'INR': rate[0]}, 'date': '2026-12-15'}))))
    back = lambda at: (pg.clock.set_fixed_time(at), pg.evaluate("()=>{document.dispatchEvent(new Event('visibilitychange'))}"), pg.wait_for_timeout(400))
    pg.reload(); pg.wait_for_timeout(400); first = bal(); rate[0] = 90; back('2026-12-15T10:05:00'); same((bal(), len(asked)), (first, 1), 'after 5 minutes')
    back('2026-12-15T10:20:00'); left_open = bal(); pg.reload(); pg.wait_for_timeout(400); assert left_open != first, 'the balance still uses the old rate'; same(left_open, bal(), 'left open, against opened again'); pg.context.close()

def balance_matches(a): home_balance_matches_bills(a); rate_is_kept_fresh(a)
def private(a): nothing_leaves_the_device(a); quick_add.amounts_can_be_hidden(a, same, DATA)
def money_is_added_and_edited(a): everyday_money_is_edited(a); quick_add.voice_keeps_up(a, same, DATA); quick_add.spending_by_voice_or_picture(a, same, DATA)

LINES = {1: data_is_kept_and_opens_offline, 2: data_is_recoverable, 3: take_home_pay, 4: balance_matches, 5: fits_every_screen, 6: private, 7: new_user_can_set_up, 8: bills_by_month, 9: account_and_sync, 10: money_is_added_and_edited}
def run(n):
    srv, url = serve()
    try:
        with sync_playwright() as pw:
            a = App(pw, url); a.server = srv
            try: LINES[n](a); return n, ''
            finally: a.b.close()
    except Exception as e: return n, (str(e).strip() or repr(e))[:600]

with cf.ThreadPoolExecutor(3) as ex: results = dict(ex.map(run, only or LINES))
for n, why in sorted(results.items()): print(f'{"FAIL" if why else "PASS"}  {n}  {LINES[n].__name__}{": " + why if why else ""}')
if out_file:
    t = open(out_file).read()
    for n, why in results.items():
        t, hits = re.subn(rf'(?m)^(\| {n} \|.*\| )[^|]*\|$', rf'\g<1>{"FAIL" if why else "PASS"} |', t)
        if hits != 1: print(f'CAUTION: no single line {n} in {out_file}')
    open(out_file, 'w').write(t)
print(f'checklist: {sum(not w for w in results.values())} of {len(results)} lines pass'); sys.exit(1 if any(results.values()) else 0)
