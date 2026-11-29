// 데모 모드: fetch 대신 같은 API 로직(lib/api.js)을 브라우저 안에서 돌린다.
// 데이터는 localStorage, 로그인은 sessionStorage. 실제 운영에서는 쓰지 않는다.
(function () {
  'use strict';
  const KEY = 'ncs-ctf-demo-v1', SKEY = 'ncs-ctf-demo-session';
  const q = new URLSearchParams(location.search);
  const S = (name) => { try { return window[name]; } catch (e) { return null; } };
  const ls = S('localStorage'), ss = S('sessionStorage');
  const get = (s, k) => { try { return s ? JSON.parse(s.getItem(k)) : null; } catch (e) { return null; } };
  const set = (s, k, v) => { try { if (s) s.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 불가 */ } };
  const del = (s, k) => { try { if (s) s.removeItem(k); } catch (e) { /* 무시 */ } };

  window.__DEMO_RESET__ = () => { del(ls, KEY); del(ss, SKEY); };
  if (q.has('fresh')) window.__DEMO_RESET__();

  const bank = window.DEMO_BANK;
  const core = Core.createCore(bank);
  let db = get(ls, KEY);
  // 대회가 끝난 데모는 새로 만든다: 3시간 전 시작, 1시간 뒤 동결, 2시간 뒤 종료
  if (!db || (db.config.end && Date.now() > Date.parse(db.config.end))) {
    const now = Date.now(), start = now - 3 * 3600000;
    db = Core.emptyDb({ title: 'NCS CTF 2026 (데모)', start: new Date(start).toISOString(), freeze: new Date(now + 3600000).toISOString(), end: new Date(now + 2 * 3600000).toISOString(), teamMax: 4 });
    Seed.seed(core, db, { start, now });
  }
  const persist = () => set(ls, KEY, db);
  persist();
  let session = get(ss, SKEY);
  const as = q.get('as');
  if (as === 'admin') session = { role: 'admin' };
  else if (as && db.users[as]) session = { role: 'player', sid: as };

  const api = Api.createApi(core, {
    isEnrolled: () => true,
    checkPassword: (pw) => pw === 'demo',
    readFile: (cid, name) => (bank.files[cid] && bank.files[cid][name] != null ? bank.files[cid][name] : null),
    persist
  });
  const clone = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));
  window.__API__ = async function (method, path, body) {
    const u = new URL(path, 'http://demo');
    const ctx = {
      db, session, body: clone(body), query: Object.fromEntries(u.searchParams),
      login(s) { session = s; set(ss, SKEY, s); },
      logout() { session = null; del(ss, SKEY); }
    };
    const r = api.handle(ctx, method, u.pathname);
    return r.text != null ? { status: r.status, text: r.text, filename: r.filename } : { status: r.status, json: clone(r.json) };
  };
})();
