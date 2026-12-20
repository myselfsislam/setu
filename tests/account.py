"""Accounts and sync, against a stand-in for Supabase: the same web addresses, status codes and messages.
Used by checklist.py (line 9). Every request is recorded, so the test can say exactly what the server was told."""
import base64, gzip, hashlib, json, re, uuid
from urllib.parse import parse_qs, unquote, urlparse
API = 'https://bdufafdctkrjakmixsuq.supabase.co'
ME, PW, NEW, OLD = 'me@example.com', 'Tulip-Harbour-42', 'Maple-Lantern-77', 'oldpass123'

class Server:
    def __init__(self): self.users, self.rows, self.log, self.sessions, self.fail, self.n, self.confirm, self.jwt = {}, {}, [], {}, None, 0, False, {}
    def attach(self, ctx): ctx.route(API + '/**', self.handle)
    def session(self, u):
        self.n += 1; t = f'acc{self.n}', f'ref{self.n}'; self.sessions[t[0]] = self.sessions[t[1]] = self.jwt[t[0]] = u['id']
        return {'access_token': t[0], 'refresh_token': t[1], 'expires_in': 3600, 'user': {'id': u['id'], 'email': u['email']}}
    def handle(self, route):
        q = route.request; u = urlparse(q.url); p, qs = u.path, parse_qs(u.query); body = json.loads(q.post_data) if q.post_data else {}
        H = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, authorization, apikey, content-type, prefer', 'Access-Control-Allow-Methods': '*'}
        send = lambda code, o=None: route.fulfill(status=code, headers=H, content_type='application/json', body='' if o is None else json.dumps(o))
        if q.method == 'OPTIONS': return send(200, {})
        self.log.append((q.method, p, q.post_data or ''))
        how = self.fail(q.method, p, body) if self.fail else None
        if how == 'before': return route.abort()
        reply = self.answer(q, p, qs, body)
        return route.abort() if how == 'after' else send(*reply)   # 'after': it happened, but the answer got lost
    def answer(self, q, p, qs, body):
        token = q.headers.get('authorization', '')[7:]   # the database accepts a token until it expires, even after the sign-in was ended
        uid = (p.startswith('/rest') and self.jwt.get(token)) or self.sessions.get(token); me = next((x for x in self.users.values() if x['id'] == uid), None)
        if p == '/auth/v1/signup':
            if body['email'] in self.users: return (200, {'id': str(uuid.uuid4()), 'identities': []}) if self.confirm else (422, {'msg': 'User already registered'})
            x = self.users[body['email']] = {'id': str(uuid.uuid4()), 'email': body['email'], 'pw': body['password'], 'ok': not self.confirm}
            return (200, {'id': x['id'], 'email': x['email']}) if self.confirm else (200, self.session(x))
        if p == '/auth/v1/token' and qs['grant_type'] == ['password']:
            x = self.users.get(body['email'])
            if not x or x['pw'] != body['password']: return 400, {'code': 400, 'error_code': 'invalid_credentials', 'msg': 'Invalid login credentials'}
            return (200, self.session(x)) if x['ok'] else (400, {'msg': 'Email not confirmed'})
        if p == '/auth/v1/token':
            uid = self.sessions.pop(body['refresh_token'], None); x = next((x for x in self.users.values() if x['id'] == uid), None)
            return (200, self.session(x)) if x else (400, {'msg': 'Invalid Refresh Token: Refresh Token Not Found'})
        if p == '/auth/v1/recover': return 200, {}
        if not me: return 401, {'msg': 'invalid JWT'}
        if p == '/auth/v1/logout': return 204, None
        if p == '/auth/v1/user':
            if q.method == 'PUT':
                if body['password'] == me['pw']: return 422, {'msg': 'New password should be different from the old password.'}
                me['pw'] = body['password']; mine = q.headers['authorization'][7:]; keep = 'ref' + mine[3:]   # Supabase signs other devices out
                self.sessions = {t: i for t, i in self.sessions.items() if i != uid or t in (mine, keep)}
            return 200, {'id': uid, 'email': me['email']}
        if p == '/rest/v1/vaults':
            row = self.rows.get(uid)
            if q.method == 'POST':
                if body['user_id'] != uid: return 403, {'message': 'row-level security'}
                if row: return 409, {'message': 'duplicate key'}
                self.rows[uid] = self.stamp(body); return 201, [self.rows[uid]]
            if qs['user_id'] != ['eq.' + uid] or not row: return 200, []
            if q.method == 'GET': return 200, [row]
            if q.method == 'DELETE': del self.rows[uid]; return 200, [row]
            if 'updated_at' in qs and unquote(qs['updated_at'][0][3:]) != row['updated_at']: return 200, []
            row.update(self.stamp(body)); return 200, [row]
        return 404, {}
    def stamp(self, b): self.n += 1; return {**b, 'updated_at': b['updated_at'].replace('Z', '') [:23] + f'{self.n % 1000:03d}+00:00'}
    def said(self, *words): return [(m, p) for m, p, b in self.log if any(w in b for w in words)]
    def row(self): return self.rows[self.users[ME]['id']]

def old_vault(pg, data, pw, salt='c2FsdHNhbHRzYWx0c2FsdA'):
    """What the old app saved online: the password itself is the key. Returns the row and the key."""
    return pg.evaluate("""async([d,pw,salt])=>{const e=new TextEncoder(),b=t=>Uint8Array.from(atob(t.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)),u=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
      const k=await crypto.subtle.deriveKey({name:'PBKDF2',salt:b(salt),iterations:250000,hash:'SHA-256'},await crypto.subtle.importKey('raw',e.encode(pw),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},true,['encrypt']);
      const iv=crypto.getRandomValues(new Uint8Array(12)),z=await new Response(new Blob([e.encode(JSON.stringify(d))]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      return {salt,data:'1.'+u(iv)+'.'+u(await crypto.subtle.encrypt({name:'AES-GCM',iv},k,z)),key:u(await crypto.subtle.exportKey('raw',k))}}""", [data, pw, salt])

def check(a, DATA, same, part):
    data = {**DATA, 'recur': [], 'credits': []}; S = a.state
    def dev(sv, d=None, **kw):
        pg = a.open(None, **kw); pg.set_default_timeout(8000); sv.attach(pg.context)
        if d: pg.evaluate("t=>localStorage.setItem('setu-v1',t)", json.dumps(d)); pg.reload()
        return pg
    D = lambda pg: pg.get_by_role('dialog')
    def form(pg): a.tab(pg, 'Settings'); pg.locator('#main').get_by_role('button', name=re.compile('^(Sign in or create|Manage) account|^Sign in or')).click(); D(pg).locator('button.btn').first.wait_for()
    def fill(pg, **kw):
        for k, v in kw.items(): D(pg).get_by_label(re.compile('^' + k.replace('_', ' '))).first.fill(v)
    def press(pg, n): D(pg).get_by_role('button', name=n, exact=True).click()
    def gone(pg): D(pg).wait_for(state='detached')
    def sign_in(pg, pw=PW, wait=True): form(pg); fill(pg, Email=ME, Password=pw); D(pg).locator('form').evaluate('f=>f.requestSubmit()'); wait and gone(pg)
    def alert(pg): D(pg).get_by_role('alert').wait_for(); return D(pg).get_by_role('alert').inner_text()
    def sync(*pages):
        for p in pages:
            p.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); p.wait_for_function("()=>true"); p.wait_for_timeout(350)
    def edit(pg, js): pg.evaluate("f=>{const s=JSON.parse(localStorage.getItem('setu-v1'));new Function('s',f)(s);localStorage.setItem('setu-v1',JSON.stringify(s));window.dispatchEvent(new StorageEvent('storage',{key:'setu-v1'}))}", js)   # as another tab would
    notes = lambda pg: sorted(i['note'] for i in S(pg)['items']); spend = lambda i, n: f"s.items.push({{id:'{i}',date:'2026-12-11',cat:'other',amt:1,note:'{n}'}})"
    close = lambda *P: [p.context.close() for p in P]
    def fresh_account(): sv = Server(); p = dev(sv, data); form(p); D(p).get_by_role('button', name='Create account').first.click(); fill(p, Email=ME.upper(), Password=PW, Type_it_again=PW); D(p).locator('form').evaluate('f=>f.requestSubmit()'); gone(p); return sv, p

    other = {**data, 'profile': {**data['profile'], 'name': 'Phone', 'salary': 30000}, 'items': [{'id': 'm', 'date': '2026-12-12', 'cat': 'other', 'amt': 3, 'note': 'Mine'}], 'holdings': []}

    def old_account():
        sv = Server(); p = dev(sv, None); v = old_vault(p, data, OLD); uid = 'u-old'; sv.users[ME] = {'id': uid, 'email': ME, 'pw': OLD, 'ok': True}; sv.rows[uid] = {'user_id': uid, 'salt': v['salt'], 'data': v['data'], 'updated_at': '2026-12-01T00:00:00+00:00'}; return sv, p, v
    def move(p, pw=OLD, new=NEW): form(p); D(p).get_by_role('button', name=re.compile('before 20 December')).click(); fill(p, Email=ME, Old_password=pw, New_password=new, Type_it_again=new); press(p, 'Update and sign in')

    if part == 0:
        # 1. a new account: the server never gets the password or anything readable; another device gets everything
        sv, one = fresh_account(); same(sv.said(PW), [], 'requests with the password in them'); same(sv.said('Zzsecret', 'Council'), [], 'requests with readable data')
        assert len(sv.users[ME]['pw']) == 43, 'the sign-in key has an unexpected shape'
        two = dev(sv); two.get_by_role('button', name='Sign in instead').click(); fill(two, Email=ME, Password='Tulip-Harbour-41'); D(two).locator('form').evaluate('f=>f.requestSubmit()')
        assert 'don’t match' in alert(two); same(sv.said('Tulip'), [], 'a mistyped password was sent'); fill(two, Password=PW); D(two).locator('form').evaluate('f=>f.requestSubmit()'); gone(two)
        same((S(two)['profile'], S(two)['items'], S(two)['ilr']), (S(one)['profile'], data['items'], data['ilr']), 'data on the second device'); same(len([k for k in sv.log if k[1].endswith('signup')]), 1, 'accounts made')
        # 2. changes on both devices meet, deletions too, also when both save at the same moment
        edit(one, spend('n1', 'From one') + ";s.profile.salary=70000"); edit(two, spend('n2', 'From two') + ";s.items=s.items.filter(x=>x.id!='x');s.profile.ukItems[1].amt=55"); sync(one, two, one)
        for p in (one, two): same((notes(p), S(p)['profile']['salary'], S(p)['profile']['ukItems'][1]['amt']), (['From one', 'From two'], 70000, 55), 'after both changed something')
        hit = []
        def race(m, p, b):
            if m == 'PATCH' and not hit: hit.append(1); sv.row().update(sv.stamp({'updated_at': '2026-12-15T10:00:00.000Z'}))
        sv.fail = race; edit(one, spend('n3', 'Raced')); sync(one); sv.fail = None; sync(two); assert hit and 'Raced' in notes(two), 'a save that lost a race was dropped'
        calls = len(sv.log); sync(one, two); same([x[0] for x in sv.log[calls:]], ['GET', 'GET'], 'requests when nothing changed')
        # 3. offline and a server fault: nothing is lost, and it catches up
        sv.fail = lambda *x: 'before'; edit(one, spend('n4', 'Offline')); sync(one); a.tab(one, 'Settings'); assert one.get_by_text('Trying again soon').count(), 'no word that syncing failed'; sv.fail = None; sync(one, two); assert 'Offline' in notes(two)
        # 5. change the password: the old one stops working, other devices are asked to sign in again, and then carry on
        form(one); press(one, 'Change password'); fill(one, Current_password='nope-nope-nope', New_password=NEW, Type_it_again=NEW); press(one, 'Save new password'); assert 'isn’t right' in alert(one)
        fill(one, Current_password=PW); press(one, 'Save new password'); gone(one); same(sv.said(PW, NEW), [], 'passwords sent'); same(len(json.loads(sv.row()['salt'])['w']), 1, 'ways to open the data'); edit(one, spend('n6', 'After')); edit(two, spend('n7', 'Meanwhile')); sync(one, two)
        a.tab(two, 'Settings'); assert two.get_by_text('Please sign in again').count(), 'the other device is not told to sign in again'; a.tab(two, 'Home'); assert two.locator('#main').get_by_role('button', name='Not syncing').count() and not one.locator('#main').get_by_role('button', name='Not syncing').count(), 'Home does not say which device stopped syncing'; form(two); press(two, 'Sign in again'); fill(two, Email=ME, Password=PW); D(two).locator('form').evaluate('f=>f.requestSubmit()'); assert 'don’t match' in alert(two); fill(two, Password=NEW); D(two).locator('form').evaluate('f=>f.requestSubmit()'); gone(two); sync(one)
        for p in (one, two): assert {'After', 'Meanwhile'} <= set(notes(p)), f'lost after the password change: {notes(p)}'
        # 6. sign out keeps the data here; deleting the online copy is not undone by another device
        n = len(notes(two)); form(two); press(two, 'Sign out'); gone(two); same((len(notes(two)), two.evaluate("Object.keys(localStorage).filter(k=>/sync/.test(k))")), (n, []), 'after signing out')
        sign_in(two, NEW); form(one); press(one, 'Delete my online copy'); press(one, 'Delete online copy'); gone(one); same(sv.rows, {}, 'online copies'); sync(two); same(sv.rows, {}, 'online copies after another device synced'); a.tab(two, 'Settings'); assert two.get_by_text('online copy was deleted').count(); assert 'After' in notes(one) and 'After' in notes(two); same(a.errors, [], 'errors'); close(one, two)

    if part == 1:
        # 7. a device with other data is asked; each answer does what it says
        for label, want, left in (('Use my online data', ('Test', ['Zzsecret shop']), 'Test'), ('Put both together', ('Test', ['Mine', 'Zzsecret shop']), 'Test'), ('Use this device’s data', ('Phone', ['Mine']), 'Phone')):
            sv, one = fresh_account(); p = dev(sv, other); sign_in(p, wait=False); D(p).get_by_text(label).wait_for(); before = sv.row()['data']; press(p, 'Continue'); assert alert(p); same((S(p)['profile']['name'], sv.row()['data'] == before), ('Phone', True), 'before choosing')
            D(p).get_by_text(label).click(); press(p, 'Continue'); gone(p); p.wait_for_timeout(600); same((S(p)['profile']['name'], notes(p)), want, label); sync(p, one); same(S(one)['profile']['name'], left, label + ', on the first device')
            if label.startswith('Use my'):   # changing your mind brings this device's data back, and leaves the online copy alone
                a.tab(p, 'Settings'); p.get_by_role('button', name='Undo restore').click(); p.get_by_role('button', name='Yes, go back').click(); p.wait_for_timeout(500); sync(p, one); same((S(p)['profile']['name'], S(one)['profile']['name'], p.evaluate("localStorage.getItem('setu-sync')")), ('Phone', 'Test', None), 'after undoing')
            close(one, p)

    if part == 2:
        # 8. an account from the old app moves over, from a new device or one still signed in, wherever it stops
        sv, p, _ = old_account(); move(p); gone(p); same((notes(p), sv.said(NEW)), (['Zzsecret shop'], []), 'moved over'); same(sv.said(OLD), [('POST', '/auth/v1/token')], 'where the old password went'); assert sv.users[ME]['pw'] != OLD; q = dev(sv); sign_in(q, NEW); same(notes(q), ['Zzsecret shop'], 'second device'); close(p, q)
        for stop, works in (('first save', OLD), ('first save, answer lost', OLD), ('password', OLD), ('password, answer lost', NEW), ('clean-up', NEW)):
            sv, p, _ = old_account(); seen = []
            def fail(m, path, b):
                if m not in ('PATCH', 'PUT'): return
                seen.append(m); k = len(seen)
                if (k, stop) in ((1, 'first save'), (2, 'password'), (3, 'clean-up')): return 'before'
                if (k, stop) in ((1, 'first save, answer lost'), (2, 'password, answer lost')): return 'after'
            sv.fail = fail; move(p); (gone(p) if stop == 'clean-up' else alert(p)); sv.fail = None; q = dev(sv)
            if works == OLD: move(q); gone(q)
            else: sign_in(q, NEW)
            same((notes(q), sv.said(NEW)), (['Zzsecret shop'], []), f'data after stopping at: {stop}'); close(p, q)
        sv, p, v = old_account(); both = [p, dev(sv)]; s0 = lambda i: {'email': ME, 'uid': 'u-old', 'access': f'acc{i}', 'refresh': f'ref{i}', 'exp': 1797330000000 + 3600000, 'key': v['key'], 'salt': v['salt'], 'pw': 1, 'last': 1}
        for i, x in enumerate(both): sv.sessions[f'acc9{i}'] = sv.sessions[f'ref9{i}'] = 'u-old'; x.evaluate("([d,s])=>{localStorage.setItem('setu-v1',d);localStorage.setItem('setu-sync-base',d);localStorage.setItem('setu-sync',s)}", [json.dumps(data), json.dumps(s0(f'9{i}'))]); x.reload()
        p, q = both; edit(p, spend('k', 'Kept')); sync(p); form(p); press(p, 'Update now'); fill(p, New_password=NEW, Type_it_again=NEW); press(p, 'Save new password'); gone(p); same((sv.said(NEW, OLD), json.loads(p.evaluate("localStorage.getItem('setu-sync')"))['v']), ([], 2), 'updated while signed in')
        edit(q, spend('w', 'Waiting')); sync(q); form(q); press(q, 'Sign in again'); fill(q, Email=ME, Password=NEW); D(q).locator('form').evaluate('f=>f.requestSubmit()'); gone(q); sync(p); same(notes(p), ['Kept', 'Waiting', 'Zzsecret shop'], 'both devices after the update'); close(p, q)

    if part == 3:
        # 9. forgotten password: a device that's still signed in opens the online copy; elsewhere the earlier password does, or it's replaced
        def link(sv, p): s = sv.session(sv.users[ME]); p.goto('about:blank'); p.goto(a.url + f"#access_token={s['access_token']}&expires_in=3600&refresh_token={s['refresh_token']}&token_type=bearer&type=recovery"); D(p).get_by_text(ME).wait_for(); assert 'access_token' not in p.url, 'the token stays in the address'; fill(p, New_password=NEW, Type_it_again=NEW); press(p, 'Save new password')
        sv, one = fresh_account(); form(one); press(one, 'Change password'); press(one, 'Forgot your current password?'); D(one).get_by_text('we’ve sent a link').wait_for(); same(sv.log[-1][1], '/auth/v1/recover', 'asked for a reset email'); link(sv, one); gone(one); same(len(notes(one)), 1, 'data after a reset'); q = dev(sv); sign_in(q, NEW); same(notes(q), ['Zzsecret shop'], 'a new device after a reset'); close(one, q)
        sv, one = fresh_account(); q = dev(sv, other); link(sv, q); D(q).get_by_text('earlier password').first.wait_for(); fill(q, Earlier_password='wrong-wrong'); press(q, 'Unlock'); assert 'isn’t right' in alert(q); before = sv.row()['data']; fill(q, Earlier_password=PW); press(q, 'Unlock'); D(q).get_by_text('Put both together').click(); press(q, 'Continue'); gone(q); same(notes(q), ['Mine', 'Zzsecret shop'], 'unlocked with the earlier password'); close(one, q)
        sv, one = fresh_account(); q = dev(sv, other); link(sv, q); press(q, 'Replace the online copy'); gone(q); r = dev(sv); sign_in(r, NEW); same(notes(r), ['Mine'], 'after replacing'); same(sv.said(PW, NEW), [], 'passwords sent'); close(one, q, r)
        # 10. email confirmation, and links that don't work
        sv = Server(); sv.confirm = True; p = dev(sv, data); form(p); D(p).get_by_role('button', name='Create account').first.click(); fill(p, Email=ME, Password='short', Type_it_again='short'); D(p).locator('form').evaluate('f=>f.requestSubmit()'); assert '10 characters' in alert(p); fill(p, Password=PW, Type_it_again=PW); D(p).locator('form').evaluate('f=>f.requestSubmit()'); D(p).get_by_text('We’ve sent an email').wait_for(); same(p.evaluate("localStorage.getItem('setu-sync')"), None, 'signed in before confirming')
        sv.users[ME]['ok'] = True; p.goto('about:blank'); p.goto(a.url + '#error=access_denied&error_description=Email+link+is+invalid'); assert 'didn’t work' in alert(p); fill(p, Email=ME, Password=PW); D(p).locator('form').evaluate('f=>f.requestSubmit()'); gone(p); same(len(sv.rows), 1, 'online copies after confirming'); same(a.errors, [], 'errors'); close(p)

    phone = {**other, 'profile': {**other['profile'], 'ukItems': []}}; add = lambda p, i, n: edit(p, spend(i, n))
    def tab2(p): o = p.context.new_page(); o.add_init_script("addEventListener('storage',e=>{if(window.deaf)e.stopImmediatePropagation()})"); o.clock.set_fixed_time('2026-12-15T10:00:00'); o.goto(a.url); o.wait_for_timeout(700); return o   # another tab, which can miss changes
    def again(p, pw): form(p); press(p, 'Sign in again'); fill(p, Email=ME, Password=pw); D(p).locator('form').evaluate('f=>f.requestSubmit()')
    def reset_link(p, email=ME): s = sv.session(sv.users[email]); p.goto('about:blank'); p.goto(a.url + f"#access_token={s['access_token']}&expires_in=3600&refresh_token={s['refresh_token']}&token_type=bearer&type=recovery"); D(p).get_by_text(email).wait_for()
    def new_pw(p, pw=NEW): fill(p, New_password=pw, Type_it_again=pw); press(p, 'Save new password')
    if part == 4:
        # 11. the online copy was deleted, then made again elsewhere: signing in again here must not read that as "everything was deleted"
        sv, lap = fresh_account(); q = dev(sv); sign_in(q); form(q); press(q, 'Delete my online copy'); press(q, 'Delete online copy'); gone(q); r = dev(sv); sign_in(r); sync(lap)
        again(lap, PW); gone(lap); same((S(lap)['profile']['name'], notes(lap)), ('Test', ['Zzsecret shop']), 'after the online copy was made again'); sync(r); same(notes(r), ['Zzsecret shop'], 'the new device'); close(lap, q, r)
        # 12. the online copy was replaced by another device's data: this device is asked
        sv, lap = fresh_account(); q = dev(sv, phone); reset_link(q); new_pw(q); D(q).get_by_text('Earlier password').first.wait_for(); press(q, 'Replace the online copy'); gone(q); add(lap, 'u', 'Unsynced'); sync(lap)
        again(lap, NEW); D(lap).get_by_text('Put both together').wait_for(); same(notes(lap), ['Unsynced', 'Zzsecret shop'], 'before choosing'); D(lap).get_by_text('Put both together').click(); press(lap, 'Continue'); gone(lap); sync(q)
        for p in (lap, q): same(notes(p), ['Mine', 'Unsynced', 'Zzsecret shop'], 'after putting both together')
        close(lap, q)
        # 13. going back to data from before signing in never touches the online copy, whatever was chosen, also after signing out and in
        for label in ('Use my online data', 'Put both together'):
            sv, lap = fresh_account(); q = dev(sv, phone)
            if label.startswith('Put'): a.tab(q, 'Settings'); q.get_by_text('Copy or paste as text').click(); q.get_by_label('Paste backup text').fill(json.dumps({**phone, 'items': []})); q.get_by_role('button', name='Restore from text').click(); q.get_by_role('button', name='Restore', exact=True).click(); q.wait_for_timeout(700)
            sign_in(q, wait=False); D(q).get_by_text(label).click(); press(q, 'Continue'); gone(q); q.wait_for_timeout(600); form(q); press(q, 'Sign out'); gone(q); sign_in(q); sync(q, lap); had = notes(lap)
            a.tab(q, 'Settings'); q.get_by_role('button', name='Undo restore').click(); q.get_by_role('button', name='Yes, go back').click(); q.wait_for_timeout(700); sync(q, lap); same((notes(q), S(lap)['profile']['name'], notes(lap), len(S(lap)['holdings']), q.evaluate("localStorage.getItem('setu-sync')")), (['Mine'], 'Test', had, len(data['holdings']), None), 'undo after: ' + label); assert 'Zzsecret shop' in had; close(lap, q)
        # 14. the password of an account that has moved is not sent, even on the form for old accounts
        sv, p, _ = old_account(); move(p); gone(p); q = dev(sv); move(q, NEW, 'Another-Pass-99'); assert 'already updated' in alert(q); same(sv.said(NEW, 'Another'), [], 'passwords sent'); D(q).get_by_role('button', name='Back').click(); fill(q, Email=ME, Password=NEW); D(q).locator('form').evaluate('f=>f.requestSubmit()'); gone(q); same(notes(q), ['Zzsecret shop'], 'signed in after all'); close(p, q)
        same(a.errors, [], 'errors')

    if part == 5:
        # 15. two tabs and another device: nothing comes and goes, and it settles, also with a split plan
        sv, one = fresh_account(); edit(one, "s.split={amt:500,on:{},pct:{}}"); sync(one); o = tab2(one); two = dev(sv); sign_in(two); add(one, 's', 'Side'); sync(one, two)
        for _ in range(3): sync(o, two, one)
        n = len(sv.log); sync(o, one, two, o); same([x[0] for x in sv.log[n:] if x[0] != 'GET'], [], 'uploads with nothing changed')
        for p in (one, two): same((notes(p), S(p)['split']['amt']), (['Side', 'Zzsecret shop'], 500), 'with two tabs open')
        # 16. "Start over" leaves the online copy and other devices alone
        o.close(); had = notes(two); a.tab(one, 'Settings'); one.get_by_role('button', name='Start over').click(); D(one).get_by_role('button', name='Delete everything').click(); one.get_by_role('button', name='Set up').wait_for(); one.wait_for_timeout(600); sync(one, two); same((notes(two), one.evaluate("Object.keys(localStorage).filter(k=>/sync/.test(k))")), (had, []), 'after starting over'); close(one, two)
        # 17. interrupted while updating or resetting on a signed-in device: trying again, or signing in, works
        sv, p, v = old_account(); sv.sessions['acc90'] = sv.sessions['ref90'] = sv.jwt['acc90'] = 'u-old'; p.evaluate("([d,s])=>{localStorage.setItem('setu-v1',d);localStorage.setItem('setu-sync-base',d);localStorage.setItem('setu-sync',s)}", [json.dumps(data), json.dumps({'email': ME, 'uid': 'u-old', 'access': 'acc90', 'refresh': 'ref90', 'exp': 1797330000000 + 3600000, 'key': v['key'], 'salt': v['salt'], 'pw': 1, 'last': 1})]); p.reload()
        form(p); press(p, 'Update now'); fill(p, New_password=OLD + '4', Type_it_again=OLD + '4'); sv.fail = lambda m, *x: 'before' if m == 'PUT' else None; press(p, 'Save new password'); alert(p); sv.fail = None; fill(p, New_password=NEW, Type_it_again=NEW); press(p, 'Save new password'); gone(p); same((notes(p), json.loads(sv.row()['salt'])['id']), (['Zzsecret shop'], v['salt']), 'updated at the second try'); q = dev(sv); sign_in(q, NEW); same(notes(q), ['Zzsecret shop'], 'a new device'); close(p, q)
        for how in ('retry', 'sign in here', 'sign in on a new device'):
            sv, p = fresh_account(); done = []; sv.fail = lambda m, path, b: done.append(1) if m == 'PUT' else 'before' if done else None
            reset_link(p); new_pw(p); p.wait_for_timeout(700); sv.fail = None
            if how == 'retry' and D(p).count(): press(p, 'Save new password'); gone(p)
            if how == 'sign in here': p.goto('about:blank'); p.goto(a.url); sync(p); form(p); D(p).get_by_role('button', name='Sign in again').count() and (press(p, 'Sign in again'), fill(p, Email=ME, Password=NEW), D(p).locator('form').evaluate('f=>f.requestSubmit()'), gone(p))
            q = p if how == 'sign in here' else dev(sv)
            if q is not p: sign_in(q, NEW)
            same(notes(q), ['Zzsecret shop'], 'after an interrupted reset: ' + how); same(sv.said(PW, NEW), [], 'passwords sent'); p.context.close(); q is not p and close(q)
        # 18. a link for someone else's account says so; a link is cleared from the address even when the saved data can't be read
        sv, p = fresh_account(); sv.users['evil@example.com'] = {'id': 'u-evil', 'email': 'evil@example.com', 'pw': 'q', 'ok': True}; reset_link(p, 'evil@example.com'); D(p).get_by_text('different account').wait_for(); same(json.loads(p.evaluate("localStorage.getItem('setu-sync')"))['email'], ME, 'still signed in as')
        p.evaluate("localStorage.setItem('setu-v1','{bad')"); p.goto('about:blank'); p.goto(a.url + '#access_token=SECRET&type=recovery'); p.wait_for_timeout(400); assert 'SECRET' not in p.url, 'the token stays in the address'; close(p); same(a.errors, [], 'errors')

    if part == 6:
        # 19. an empty tab left open while this browser signs in, and then while it syncs
        for deaf in (False, True):
            sv, lap = fresh_account(); p = dev(sv); o = tab2(p); o.evaluate('d=>{window.deaf=d}', deaf)
            sign_in(p); sync(o, p, lap, o)
            for q in (p, lap): same((S(q)['profile']['name'], notes(q), len(S(q)['holdings'])), ('Test', ['Zzsecret shop'], 1), f'after the empty tab synced, deaf={deaf}')
            add(lap, 'l', 'From laptop'); sync(lap, o, p); same(notes(p), ['From laptop', 'Zzsecret shop'], 'still syncing'); close(lap, p)
        # 20. saved data that disappears from one device, while it stays signed in, comes back from the account
        sv, lap = fresh_account(); p = dev(sv); sign_in(p); p.evaluate("localStorage.removeItem('setu-v1')"); p.goto('about:blank'); p.goto(a.url); p.wait_for_timeout(700); sync(p, lap)
        for q in (p, lap): same((S(q)['profile']['name'], notes(q), S(q)['checks']), ('Test', ['Zzsecret shop'], data['checks']), 'after one device lost its data')
        close(lap, p)
        # 21. "forgot password", choosing the password the account already has: it opens, and nothing is replaced
        sv, lap = fresh_account(); q = dev(sv); reset_link(q); new_pw(q, PW); gone(q); same(notes(q), ['Zzsecret shop'], 'after choosing the same password'); sync(lap); same(notes(lap), ['Zzsecret shop'], 'the other device'); close(lap, q)
        # 22. a tab still running an earlier version empties the online copy: a device that has the data puts it back
        sv, lap = fresh_account(); ph = dev(sv); sign_in(ph); q = ph
        sync(q); sv.row().update(sv.stamp({'updated_at': '2026-12-15T10:00:01.000Z', 'data': q.evaluate("""async()=>{const k=JSON.parse(localStorage.getItem('setu-sync')).key,b=t=>Uint8Array.from(atob(t.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)),u=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,''),iv=crypto.getRandomValues(new Uint8Array(12));
          return '0.'+u(iv)+'.'+u(await crypto.subtle.encrypt({name:'AES-GCM',iv},await crypto.subtle.importKey('raw',b(k),'AES-GCM',false,['encrypt']),new TextEncoder().encode(JSON.stringify({v:1,profile:null,items:[],checks:{}}))))}""")}))
        sync(q, lap, q, lap)
        for d in (q, lap): same(((S(d)['profile'] or {}).get('name'), notes(d), len(S(d)['holdings'])), ('Test', ['Zzsecret shop'], 1), 'after the online copy was emptied')
        close(lap, q)
        same(a.errors, [], 'errors')
