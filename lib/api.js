// API 라우팅과 권한. 세션 저장·영속화·파일 읽기는 호출하는 쪽(server.js, demo/shim.js)이 맡는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core'));
  else root.Api = factory(root.Core);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const STUDENT_ID = /^\d{8,10}$/; // 학번 형식 [임의]

  // hooks: { isEnrolled(sid), checkPassword(pw), readFile(cid, name) -> string|null, persist() }
  function createApi(core, hooks) {
    const routes = [];
    const on = (method, re, role, fn, mutates) => routes.push({ method, re, role, fn, mutates });
    const ok = (json, status) => ({ status: status || 200, json });

    on('GET', /^\/api\/me$/, null, (c) => {
      if (!c.session) return ok({ role: null });
      if (c.session.role === 'admin') return ok({ role: 'admin', config: c.db.config, phase: core.phase(c.db) });
      return ok(core.me(c.db, c.session.sid));
    });
    on('POST', /^\/api\/login$/, null, (c) => {
      const sid = String((c.body && c.body.studentId) || '').trim();
      if (!STUDENT_ID.test(sid)) throw C.httpErr(400, '학번은 숫자 8~10자리입니다');
      if (!hooks.isEnrolled(sid)) throw C.httpErr(403, '참가 명단에 없는 학번입니다');
      const r = core.login(c.db, sid, c.body && c.body.nickname);
      c.login({ role: 'player', sid });
      return ok(r);
    }, true);
    on('POST', /^\/api\/admin\/login$/, null, (c) => {
      if (!hooks.checkPassword(String((c.body && c.body.password) || ''))) throw C.httpErr(401, '비밀번호가 맞지 않습니다');
      c.login({ role: 'admin' });
      return ok({ role: 'admin' });
    });
    on('POST', /^\/api\/logout$/, null, (c) => { c.logout(); return ok({ ok: true }); });

    // 참가자
    const P = 'player';
    on('POST', /^\/api\/team\/create$/, P, (c) => ok(core.createTeam(c.db, c.session.sid, c.body && c.body.name)), true);
    on('POST', /^\/api\/team\/join$/, P, (c) => ok(core.joinTeam(c.db, c.session.sid, c.body && c.body.code)), true);
    on('POST', /^\/api\/team\/leave$/, P, (c) => ok(core.leaveTeam(c.db, c.session.sid)), true);
    on('GET', /^\/api\/team$/, P, (c) => ok(core.myTeam(c.db, c.session.sid)));
    on('GET', /^\/api\/challenges$/, P, (c) => ok(core.listChallenges(c.db, c.session.sid)));
    on('GET', /^\/api\/challenges\/([A-Z]+-\d+)$/, P, (c, m) => ok(core.getChallenge(c.db, c.session.sid, m[1])));
    on('POST', /^\/api\/challenges\/([A-Z]+-\d+)\/hints\/(h\d+)$/, P, (c, m) => ok(core.unlockHint(c.db, c.session.sid, m[1], m[2])), true);
    on('POST', /^\/api\/challenges\/([A-Z]+-\d+)\/submit$/, P, (c, m) => ok(core.submit(c.db, c.session.sid, m[1], c.body && c.body.flag)), true);
    on('GET', /^\/api\/files\/([A-Z]+-\d+)\/([^/]+)$/, 'any', (c, m) => {
      const admin = c.session.role === 'admin';
      if (!admin) core.getChallenge(c.db, c.session.sid, m[1]); // 시작 전·숨김·팀 없음이면 여기서 막힌다
      const ch = core.chById[m[1]];
      const name = decodeURIComponent(m[2]);
      if (!ch || !ch.files.includes(name)) throw C.httpErr(404, '파일을 찾을 수 없습니다');
      const text = hooks.readFile(ch.id, name);
      if (text == null) throw C.httpErr(404, '파일을 찾을 수 없습니다');
      return { status: 200, text, type: 'text/plain; charset=utf-8', filename: name };
    });
    on('GET', /^\/api\/scoreboard$/, 'any', (c) => ok(core.scoreboard(c.db, c.session.role === 'admin')));

    // 관리자
    const A = 'admin';
    on('GET', /^\/api\/admin\/overview$/, A, (c) => ok(core.overview(c.db)));
    on('PUT', /^\/api\/admin\/config$/, A, (c) => ok(core.setConfig(c.db, c.body || {})), true);
    on('PUT', /^\/api\/admin\/challenges\/([A-Z]+-\d+)$/, A, (c, m) => ok(core.setVisible(c.db, m[1], !!(c.body && c.body.visible))), true);
    on('GET', /^\/api\/admin\/submissions$/, A, (c) => ok(core.submissions(c.db, Number(c.query.limit) || 200)));
    on('GET', /^\/api\/admin\/challenges$/, A, (c) => ok(core.listChallenges(c.db, null, true)));
    on('GET', /^\/api\/admin\/ncs$/, A, (c) => ok(core.ncsReport(c.db)));
    on('GET', /^\/api\/admin\/ncs\.csv$/, A, (c) => ({ status: 200, text: core.ncsCsv(c.db), type: 'text/csv; charset=utf-8', filename: 'NCS_성취.csv' }));

    function handle(ctx, method, path) {
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = path.match(r.re);
        if (!m) continue;
        try {
          if (r.role) {
            if (!ctx.session) throw C.httpErr(401, '로그인이 필요합니다');
            if (r.role !== 'any' && ctx.session.role !== r.role) throw C.httpErr(403, '권한이 없습니다');
          }
          const res = r.fn(ctx, m);
          if (r.mutates) hooks.persist();
          return res;
        } catch (e) {
          if (e.status) { if (r.mutates) hooks.persist(); return ok(Object.assign({ error: e.message }, e.extra || {}), e.status); }
          throw e;
        }
      }
      return ok({ error: '없는 경로입니다' }, 404);
    }
    return { handle };
  }

  return { createApi, STUDENT_ID };
});
