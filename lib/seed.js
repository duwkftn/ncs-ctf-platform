// 가상 대회 진행 상황 만들기 (데모·스크린샷·테스트용). 플래그 검사 없이 기록을 직접 넣는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Seed = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  const TEAMS = [
    ['패킷길잡이', 4, 0.92], ['로그헌터', 3, 0.85], ['방화벽지기', 4, 0.75], ['해시브라운', 2, 0.68],
    ['제로데이즈', 3, 0.6], ['세그폴트', 4, 0.5], ['루트권한', 2, 0.42], ['초보탐정단', 3, 0.3]
  ];
  const NICKS = ['다람쥐', '고슴도치', '수달', '너구리', '부엉이', '여우', '오소리', '족제비', '두더지', '청설모', '삵', '산양',
    '고라니', '반달곰', '담비', '물범', '해달', '펭귄', '카피바라', '미어캣', '알파카', '코알라', '라쿤', '판다', '사막여우'];
  const DIFF = { 쉬움: 0.25, 보통: 0, 어려움: -0.3 };
  // 여러 팀이 빠지는 함정 오답 (관리자 화면의 '같은 오답'에 나온다)
  const TRAPS = { 'NET-1': ['NCS{R04_R09}', 'NCS{R12_R11}'], 'SOC-2': ['NCS{A03_A04_A05}', 'NCS{A01_A03_A05}'], 'GRC-1': ['NCS{AS-07_27_6}', 'NCS{AS-07_27_3}'], 'IR-1': ['NCS{/uploads/2026/11/thumb_0412.php_whoami}'], 'SYS-2': ['NCS{qwer1234}'] };

  // opts: { start(ms), now(ms), seed }
  function seed(core, db, opts) {
    const r = rng(opts.seed || 1414);
    const start = opts.start, end = opts.now;
    const span = end - start;
    const chs = core.bank.units.flatMap((u) => u.challenges);
    let ni = 0, sidN = 0;
    for (const [name, size, skill] of TEAMS) {
      const sids = [];
      for (let i = 0; i < size; i++) {
        const sid = String(20250300 + (sidN++) * 11 + 1);
        db.users[sid] = { sid, nickname: NICKS[ni++ % NICKS.length], teamId: null, createdAt: start - 3600000 };
        sids.push(sid);
      }
      const id = 'T' + String(++db.seq).padStart(3, '0');
      db.teams[id] = { id, name, code: ('ABCDEFGHJK'[db.seq % 10] + 'X' + (1000 + db.seq * 37)).slice(0, 6), members: sids, createdAt: start - 3000000 + db.seq * 1000 };
      sids.forEach((s) => { db.users[s].teamId = id; });
      // 쉬운 문제부터, 실력에 따라 풀 확률과 속도가 다르다
      const order = chs.slice().sort((a, b) => a.points.initial - b.points.initial || r() - 0.5);
      let t = start + Math.floor(r() * 600000);
      for (const c of order) {
        const p = Math.min(0.97, Math.max(0.03, skill + DIFF[c.difficulty] + (r() - 0.5) * 0.2));
        const gap = Math.floor((0.4 + r()) * span / 12 * (1.3 - skill));
        t += gap;
        if (t >= end) break;
        const by = sids[Math.floor(r() * sids.length)];
        const wrongN = Math.floor(r() * 3) + (r() < 0.4 && TRAPS[c.id] ? 1 : 0);
        for (let w = 0; w < wrongN; w++) {
          const traps = TRAPS[c.id];
          const text = traps && r() < 0.7 ? traps[Math.floor(r() * traps.length)] : `NCS{${['모름', 'test', 'flag', 'admin', '123'][Math.floor(r() * 5)]}}`;
          db.subs.push({ teamId: id, sid: sids[Math.floor(r() * sids.length)], cid: c.id, at: t - (wrongN - w) * 45000, correct: false, text });
        }
        if (r() < 1 - p * 0.35 && c.hints.length && r() < 0.35) db.unlocks.push({ teamId: id, sid: by, cid: c.id, hid: 'h1', cost: c.hints[0].cost, at: t - 30000 });
        if (r() < p) {
          db.subs.push({ teamId: id, sid: by, cid: c.id, at: t, correct: true, text: null });
          db.solves.push({ teamId: id, sid: by, cid: c.id, at: t });
        }
      }
    }
    db.subs.sort((a, b) => a.at - b.at);
    db.solves.sort((a, b) => a.at - b.at);
    return db;
  }
  return { seed };
});
