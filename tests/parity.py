"""Home in the new app against the old app (legacy.html): same made-up data in, same totals out.
Prereq: npm run build. Usage: python tests/parity.py [random cases, default 40] [seed]
Named cases first, then random finances. Compares the balance, bills paid, spending and money in, and what each investment is worth.
The old app keeps its functions private, so the copy served here exposes one. The file itself isn't changed."""
import concurrent.futures as cf, datetime, functools, http.server, json, os, random, re, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); DIST = ROOT + '/dist'
COUNT = int(sys.argv[1]) if len(sys.argv) > 1 else 40; SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 1
LEGACY = open(ROOT + '/legacy.html').read().replace('window.__setuBills={', 'window.__bp=function(){return bankParts(mKey())};window.__rl=function(){refreshLinked();return S.holdings};window.__setuBills={', 1)
assert '__bp' in LEGACY, 'legacy.html changed: expose bankParts another way'

class H(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path): return super().translate_path(path.replace('/setu/', '/', 1))
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=DIST))
threading.Thread(target=srv.serve_forever, daemon=True).start(); URL = f'http://127.0.0.1:{srv.server_port}/setu/'

NOW = '2026-12-15T10:00:00'
LOANS = ['card', 'personal', 'car', 'home', 'unsecured']
def state(now=NOW, profile=None, **kw):
    p = {'name': 'Test', 'age': 30, 'household': 'single', 'salary': 62000, 'pension': 0, 'rent': 1250, 'rentDay': 1, 'payday': 1, 'moved': '2024-09-02', 'emi': 0,
         'ukItems': [{'id': 'a', 'name': 'Council tax', 'amt': 142, 'day': 5, 'every': 1}, {'id': 'b', 'name': 'Gym', 'amt': 50, 'day': 28, 'every': 1}],
         'indiaItems': [{'id': 'p', 'name': 'Parents', 'amt': 10000, 'day': 2, 'src': 'uk'}, {'id': 'q', 'name': 'Maid', 'amt': 5000, 'src': 'in'}], **(profile or {})}
    p = {k: v for k, v in p.items() if v is not None}
    return now, {'v': 1, 'checks': {}, 'cats': None, 'profile': p, 'startDate': '2025-01-01', 'items': [{'id': 'x', 'date': '2026-12-10', 'cat': 'groceries', 'amt': 40, 'created': 1}],
                 'fxRate': {'rate': 118.1, 'at': now[:10], 'src': 't'}, **kw}
def debts(**k): return {x: {'bal': 0, 'emi': 0, **k.get(x, {})} for x in LOANS}
NAMED = {
    'nothing special': state(),
    'other money in': state(credits=[{'id': 'k', 'amt': 200, 'date': '2026-12-09', 'created': 1}, {'id': 'l', 'amt': 70, 'date': '2026-11-09', 'created': 1}]),
    'India loan from UK pay': state(profile={'debts': debts(home={'emi': 20000, 'src': 'uk', 'day': 5}, car={'emi': 9000, 'src': 'in', 'day': 5})}),
    'India loan as one old total': state(profile={'emi': 15000, 'plBal': 90000}),
    'bill skipped this month': state(skip={'2026-12': {'uk:a': 1}}),
    'India bill marked unpaid': state(pay={'2026-12': {'item:p': {'st': 'unpaid'}}}),
    'bill paid with another amount': state(pay={'2026-12': {'uk:b': {'st': 'paid', 'amt': 55}}}),
    'salary early': state(months={'2026-12': {'salary': 3900, 'paidOn': '2026-11-28'}}, items=[{'id': 'e', 'date': '2026-11-29', 'cat': 'groceries', 'amt': 70, 'created': 2}]),
    'salary late': state(months={'2026-12': {'salary': 3900, 'paidOn': '2026-12-04'}}, items=[{'id': 'e', 'date': '2026-12-02', 'cat': 'groceries', 'amt': 70, 'created': 2}]),
    'salary 15 days early across the clock change': state('2026-10-14T10:00:00', {'payday': 31, 'rentDay': 22}, months={'2026-10': {'salary': 0, 'paidOn': '2026-10-16'}}),
    'month without a salary': state(months={'2026-12': {'salary': 0, 'carry': 100}}),
    'UK bills as one total': state(profile={'ukItems': None, 'bills': 300}),
    'India as one total': state(profile={'indiaItems': None, 'indiaOther': 20000, 'sip': 10000}),
    'oldest India total': state(profile={'indiaItems': None, 'emi': None, 'india': 20000}),
    'repeating cost': state(recur=[{'id': 'r', 'amt': 30, 'day': 4, 'name': 'Films', 'cat': 'fun'}]),
    'repeating cost already logged': state(recur=[{'id': 'r', 'amt': 30, 'day': 4, 'name': 'Films'}], items=[{'id': 'x', 'rid': 'r', 'date': '2026-12-04', 'cat': 'eating', 'amt': 30, 'created': 1}]),
    'Scotland as text, blank pension': state(profile={'scot': 'true', 'pension': ''}),
    'bills not paid automatically': state(profile={'autoPaid': False}),
}
def rand(r):
    now = f'2026-{r.randint(1, 12):02}-{r.randint(1, 28):02}T{r.choice([10, 20])}:00:00'; y, m = 2026, int(now[5:7])
    months = [f'2026-{k:02}' for k in range(1, 13)] + ['2025-12', '2027-01']; near = [x for x in months if abs((int(x[:4]) - y) * 12 + int(x[5:]) - m) <= 1]
    day = lambda: f'{r.choice(near)}-{r.randint(1, 28):02}'; maybe = lambda p, v: v if r.random() < p else None
    uk = [{'id': f'u{i}', 'name': f'UK {i}', 'amt': r.randint(5, 400), 'day': r.randint(1, 31), 'every': r.choice([1, 1, 3, 6, 12]), 'from': r.choice(['', r.choice(months)])} for i in range(r.randint(0, 5))]
    ind = [{'id': f'n{i}', 'name': f'India {i}', 'amt': r.randint(500, 40000), 'kind': r.choice(['cost', 'invest']), 'from': r.choice(['', r.choice(months)]),
            **({'src': r.choice(['uk', 'in'])} if r.random() < .7 else {}), **({'day': r.randint(1, 31)} if r.random() < .7 else {})} for i in range(r.randint(0, 4))]
    keys = ['rent'] + ['uk:' + x['id'] for x in uk] + ['item:' + x['id'] for x in ind] + ['debt:home', 'ukd:z']
    mark = lambda: {k: r.choice([{'st': 'unpaid'}, {'st': 'paid'}, {'st': 'paid', 'amt': r.randint(1, 900)}]) for k in keys if r.random() < .25}
    prof = {'salary': r.choice([0, 18000, 34000, 62000, 110000, 140000]), 'pension': r.choice(['', 0, 5, '8']), 'scot': r.choice([True, False, 'true', 'false', None]), 'payday': r.choice([1, 1, 15, 25, 28, 31]),
            'rent': r.choice([0, 900, 1400]), 'rentDay': r.randint(1, 28), 'rentFrom': r.choice(['', r.choice(months)]), 'ukItems': uk, 'indiaItems': ind, 'autoPaid': r.choice([True, True, False, None]),
            'debts': debts(home={'emi': r.choice([0, 21000]), 'src': r.choice(['uk', 'in']), 'day': r.randint(1, 31), 'from': r.choice(['', r.choice(months)])}),
            'ukDebts': maybe(.3, [{'id': 'z', 'type': 'loan', 'name': 'Loan', 'pay': 80, 'day': r.randint(1, 28)}])}
    extra = {'months': maybe(.5, {k: {'salary': r.choice([0, 3200.55]), 'carry': r.choice([0, 250, -40]), **({'paidOn': day()} if r.random() < .6 else {})} for k in near}),
             'credits': maybe(.5, [{'id': f'c{i}', 'amt': r.randint(5, 300), 'date': day(), 'created': i} for i in range(3)]), 'skip': maybe(.4, {k: {x: 1 for x in keys if r.random() < .2} for k in near}),
             'pay': maybe(.6, {k: mark() for k in near}), 'bankAdj': maybe(.3, {k: r.randint(-90, 90) for k in near}), 'startDate': r.choice(['2025-01-01', now[:10], None]),
             'recur': maybe(.2, [{'id': 'r', 'amt': 30, 'day': r.randint(1, 31), 'name': 'Films'}])}
    d0 = datetime.date.fromisoformat(now[:10]); back = lambda a, b: str(d0 - datetime.timedelta(r.randint(a, b))); at = int(datetime.datetime.fromisoformat(now).timestamp() * 1000)
    def prices(): p = r.uniform(20, 900); return [[str(d0 - datetime.timedelta(k)), round(p := p * r.uniform(.97, 1.04), 4)] for k in range(700, 0, -r.choice([1, 3, 7]))]
    codes = {'mf': '100', 'etf': 'VWRP.L', 'stk': 'TCS'}; hs = []
    for i in range(r.randint(0, 5)):
        src = r.choice(['mf', 'etf', 'stk', None, None])
        if src:
            one = lambda j: {'id': f't{j}', 'd': back(0, 720), 'amt': r.randint(50, 9000), **({'units': r.randint(1, 40)} if src == 'stk' else {})}
            h = {'src': src, 'code': codes[src] if r.random() < .9 else 'none', 'cty': 'uk' if src == 'etf' else 'in', 'type': {'mf': 'mf', 'etf': 'isa', 'stk': 'shares'}[src], 'value': 777, 'paid': 700, 'hist': [], 'tx': sorted((one(j) for j in range(r.randint(0, 4))), key=lambda t: t['d'])}
            if r.random() < .5: h['hold'] = {'d': back(0, 500), 'paid': r.choice([0, 4000]), **({'units': 12} if src == 'stk' else {'value': 5000})}
            if src != 'stk' and r.random() < .5: h['sip'] = {'amt': 250, 'day': r.randint(1, 31), 'start': back(0, 600)}
        else: v = r.randint(0, 90000); h = {'cty': r.choice(['in', 'uk']), 'type': r.choice(['epf', 'ppf', 'fd', 'nps', 'savings']), 'value': v, 'paid': v, 'hist': [[back(1, 600), v]], **({'rate': r.choice(['', 0, 6.5])} if r.random() < .7 else {})}
        hs.append({'id': f'h{i}', 'name': f'H{i}', **h})
    extra.update(holdings=hs, etfAt=at, etfList=[], px={f'{k}:{c}': {'at': at, 'name': k, 'cur': 'GBP' if k == 'etf' else 'INR', 'pts': prices()} for k, c in codes.items()})
    return state(now, prof, items=[{'id': f'i{i}', 'date': min(day(), now[:10]), 'cat': r.choice(['groceries', 'eating', 'invest']), 'amt': round(r.uniform(1, 90), 2), 'created': i} for i in range(r.randint(0, 8))],
                 **{k: v for k, v in extra.items() if v is not None})

money = lambda t: float(re.sub(r'[^\d.-]', '', t.replace('−', '-')))
def compare(cases):
    bad = []
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, (now, data) in cases:
            def page(path):
                c = b.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block', timezone_id='Europe/London')
                c.add_init_script(f"if(!localStorage.getItem('setu-v1'))localStorage.setItem('setu-v1',{json.dumps(json.dumps(data))})")
                c.route(lambda u: not u.startswith(URL), lambda r: r.abort()); c.route('**/legacy.html', lambda r: r.fulfill(content_type='text/html', body=LEGACY))
                pg = c.new_page(); pg.clock.set_fixed_time(now); pg.goto(URL + path); return pg
            try:
                o = page('legacy.html'); old = o.evaluate('__bp()'); worth = o.evaluate('__rl()') if data.get('holdings') else []; o.context.close()
                n = page(''); hero = {m.locator('.metric-label').inner_text(): money(m.locator('.metric-val').inner_text()) for m in n.locator('.metric').all()}
                got = {'balance': money(n.locator('.balance-gbp').inner_text()), 'bills paid': hero['Bills paid'], 'spent': hero['Spent'], 'money in': money(n.locator('.hero-sub').inner_text())}; n.get_by_role('tab', name='Spending').click(); n.wait_for_timeout(60)
                got['Spending tab'] = money(n.locator('.sum-val').first.inner_text())
                if worth:
                    n.get_by_role('tab', name='Wealth').click()
                    def wrong():   # what differs from the old app, if anything
                        mine = {h['id']: h for h in json.loads(n.evaluate("localStorage.getItem('setu-v1')"))['holdings']}
                        return next((f"investment {h}: {k} new {mine[h['id']][k]}, old {h[k]}" for h in worth for k in ('value', 'paid') if abs(mine[h['id']][k] - h[k]) > .01 * max(1, abs(h[k]) / 1e5)), None)
                    for _ in range(50):   # the values are worked out after the page opens; a slow machine gets up to 5 seconds
                        if not (off := wrong()): break
                        n.wait_for_timeout(100)
                    if off: raise AssertionError(off)
                n.context.close()
                diff = {k: f'new {got[k]:.0f}, old {v:.2f}' for k, v in {'balance': old['bank'], 'bills paid': old['paid'], 'spent': old['spent'], 'money in': old['moneyIn'], 'Spending tab': old['spent']}.items() if abs(got[k] - v) > .51}
            except Exception as e: diff = {'error': str(e)[:200]}
            if diff: bad.append((name, diff))
        b.close()
    return bad

r = random.Random(SEED); cases = list(NAMED.items()) + [(f'random {i} (seed {SEED})', rand(r)) for i in range(COUNT)]
with cf.ThreadPoolExecutor(3) as ex: bad = [x for part in ex.map(compare, [cases[i::3] for i in range(3)]) for x in part]
for name, diff in bad: print('DIFF', name, diff)
print(f'parity: {len(cases) - len(bad)} of {len(cases)} cases match the old app'); sys.exit(1 if bad else 0)
