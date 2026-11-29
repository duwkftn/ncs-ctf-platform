// 화면: 참가자(로그인·팀·문제·순위·내 팀) / 관리자(대회 설정·문제 통계·제출 기록·NCS 성취)
(function () {
  'use strict';
  const app = document.getElementById('app');
  const nav = document.getElementById('nav');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (t) => (t == null ? '-' : new Date(t).toLocaleString('ko-KR', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  const toLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const dur = (ms) => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h}시간 ${String(m).padStart(2, '0')}분 ${String(s % 60).padStart(2, '0')}초`; };
  // 문제 설명: 문단·`코드`·**굵게**만 지원 (나머지는 그대로 이스케이프)
  const md = (t) => esc(t).split(/\n{2,}/).map((p) => `<p>${p.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')}</p>`).join('');
  let me = { role: null };
  let timers = [];
  const every = (fn, ms) => { fn(); timers.push(setInterval(fn, ms)); };

  async function raw(method, path, body) {
    if (window.__API__) return window.__API__(method, path, body);
    const r = await fetch(path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    const type = r.headers.get('content-type') || '';
    if (type.includes('application/json')) return { status: r.status, json: await r.json() };
    const fm = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') || '');
    return { status: r.status, text: await r.text(), filename: fm ? decodeURIComponent(fm[1]) : null };
  }
  async function call(method, path, body) {
    const r = await raw(method, path, body);
    if (r.status === 401 && !/login$/.test(path)) { me = { role: null }; renderNav(); location.hash = path.includes('/admin/') ? '#/admin/login' : '#/login'; throw new Error('로그인이 필요합니다'); }
    if (r.status >= 400) { const e = new Error((r.json && r.json.error) || '요청 실패 (' + r.status + ')'); e.data = r.json; e.status = r.status; throw e; }
    return r.json !== undefined ? r.json : r;
  }
  function download(text, filename, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain;charset=utf-8' }));
    a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function fail(e) { app.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p><a href="#/">처음으로</a></div>`; }
  function setWidths(root) { root.querySelectorAll('[data-w]').forEach((el) => { el.style.width = Math.max(0, Math.min(100, Number(el.dataset.w))) + '%'; }); }

  function renderNav() {
    const h = location.hash;
    const link = (href, label) => `<a href="${href}" class="${h.startsWith(href) ? 'on' : ''}">${label}</a>`;
    if (me.role === 'player') nav.innerHTML = `${link('#/challenges', '문제')}${link('#/scoreboard', '순위')}${link('#/team', '내 팀')}<span class="who">${esc(me.nickname)}${me.team ? ` · ${esc(me.team.name)}` : ''}</span><button type="button" data-act="logout">로그아웃</button>`;
    else if (me.role === 'admin') nav.innerHTML = `${link('#/admin/overview', '운영')}${link('#/admin/subs', '제출 기록')}${link('#/admin/ncs', 'NCS 성취')}${link('#/scoreboard', '순위(실시간)')}<span class="who">관리자</span><button type="button" data-act="logout">로그아웃</button>`;
    else nav.innerHTML = '';
  }
  nav.addEventListener('click', async (e) => {
    if (e.target.dataset.act !== 'logout') return;
    await call('POST', '/api/logout', {});
    me = { role: null }; renderNav(); location.hash = '#/login';
  });

  async function route() {
    timers.forEach(clearInterval); timers = [];
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    renderNav();
    try {
      if (!parts.length) { location.replace(me.role === 'admin' ? '#/admin/overview' : me.role === 'player' ? (me.team ? '#/challenges' : '#/team') : '#/login'); return; }
      if (parts[0] === 'login') return viewLogin();
      if (parts[0] === 'admin') {
        if (parts[1] === 'login') return viewAdminLogin();
        if (me.role !== 'admin') { location.replace('#/admin/login'); return; }
        if (parts[1] === 'subs') return await viewSubs();
        if (parts[1] === 'ncs') return await viewNcs();
        return await viewOverview();
      }
      if (parts[0] === 'scoreboard' && me.role) return await viewScoreboard();
      if (me.role !== 'player') { location.replace('#/login'); return; }
      if (parts[0] === 'team') return await viewTeam();
      if (!me.team) { location.replace('#/team'); return; }
      if (parts[0] === 'challenges') return await viewChallenges();
      if (parts[0] === 'c') return await viewChallenge(parts[1]);
      location.replace('#/');
    } catch (e) {
      if (e.data && e.data.needTeam) { location.replace('#/team'); return; }
      fail(e);
    }
  }
  window.addEventListener('hashchange', route);

  // 대회 상태 줄
  function phaseBar(cfg, phase) {
    const el = document.createElement('div');
    el.className = 'phase';
    const tick = () => {
      const t = Date.now(), s = cfg.start ? Date.parse(cfg.start) : null, e = cfg.end ? Date.parse(cfg.end) : null, f = cfg.freeze ? Date.parse(cfg.freeze) : null;
      let txt;
      if (s && t < s) txt = `<span class="badge warn">시작 전</span> 시작까지 ${dur(s - t)}`;
      else if (e && t >= e) txt = '<span class="badge">대회 종료</span> 제출이 닫혔습니다';
      else txt = `<span class="badge ok">진행 중</span> ${e ? `종료까지 ${dur(e - t)}` : '종료 시각 미정'}${f ? (t >= f ? ' · <span class="badge bad">순위표 동결</span>' : ` · 동결까지 ${dur(f - t)}`) : ''}`;
      el.innerHTML = txt;
    };
    every(tick, 1000);
    return el;
  }

  // ── 로그인·팀 ────────────────────────────────────────
  function viewLogin() {
    app.innerHTML = `<form class="card narrow" id="f"><h1>NCS CTF 참가</h1>
      <p class="muted small">학번으로 들어갑니다. 처음이면 순위표에 보일 닉네임을 정하세요.</p>
      <label for="sid">학번</label><input id="sid" inputmode="numeric" autocomplete="username" required pattern="\\d{8,10}" placeholder="${window.DEMO ? '예: 20269999' : '숫자 8~10자리'}">
      <div id="nickRow" hidden><label for="nick">닉네임 (2~16자)</label><input id="nick" maxlength="16"></div>
      <div class="row"><button class="primary" type="submit">입장</button><span class="spacer"></span><a href="#/admin/login" class="small">관리자</a></div>
      <p class="err" id="msg" role="alert"></p></form>`;
    const f = document.getElementById('f');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { studentId: f.sid.value.trim() };
      if (!document.getElementById('nickRow').hidden) body.nickname = f.nick.value.trim();
      try { me = await call('POST', '/api/login', body); location.hash = me.team ? '#/challenges' : '#/team'; }
      catch (err) {
        if (err.data && err.data.needNickname) { document.getElementById('nickRow').hidden = false; f.nick.focus(); }
        document.getElementById('msg').textContent = err.message;
      }
    });
    f.sid.focus();
  }
  function viewAdminLogin() {
    app.innerHTML = `<form class="card narrow" id="f"><h1>관리자 로그인</h1>
      <label for="pw">비밀번호</label><input id="pw" type="password" autocomplete="current-password" required ${window.DEMO ? 'placeholder="데모: demo"' : ''}>
      <div class="row"><button class="primary" type="submit">로그인</button><span class="spacer"></span><a href="#/login" class="small">참가자</a></div>
      <p class="err" id="msg" role="alert"></p></form>`;
    const f = document.getElementById('f');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await call('POST', '/api/admin/login', { password: f.pw.value }); me = await call('GET', '/api/me'); location.hash = '#/admin/overview'; }
      catch (err) { document.getElementById('msg').textContent = err.message; }
    });
    f.pw.focus();
  }
  async function viewTeam() {
    me = await call('GET', '/api/me'); renderNav();
    if (!me.team) {
      app.innerHTML = `<h1>팀</h1><p class="muted">팀으로 참가합니다(최대 ${me.config.teamMax}명). 혼자 하려면 1인 팀을 만드세요.</p>
        <div class="grid2"><form class="card" id="cf"><h2>팀 만들기</h2><label for="tn">팀 이름 (2~20자)</label><input id="tn" maxlength="20" required><button class="primary" type="submit">만들기</button></form>
        <form class="card" id="jf"><h2>팀 참가</h2><label for="jc">참가 코드 (6자)</label><input id="jc" maxlength="6" required autocomplete="off"><button class="primary" type="submit">참가</button></form></div>
        <p class="err" id="msg" role="alert"></p>`;
      const go = (path, body) => async (e) => { e.preventDefault(); try { me = await call('POST', path, body()); location.hash = '#/challenges'; } catch (err) { document.getElementById('msg').textContent = err.message; } };
      document.getElementById('cf').addEventListener('submit', go('/api/team/create', () => ({ name: document.getElementById('tn').value })));
      document.getElementById('jf').addEventListener('submit', go('/api/team/join', () => ({ code: document.getElementById('jc').value })));
      return;
    }
    const t = await call('GET', '/api/team');
    app.innerHTML = `<h1>${esc(t.team.name)}</h1>
      <div class="card row"><div><div class="muted small">팀 점수</div><div class="big">${t.score}</div></div>
        <div><div class="muted small">참가 코드 (팀원에게 알려 주기)</div><div class="code-box">${esc(t.team.code)}</div></div>
        <div><div class="muted small">팀원</div>${t.team.members.map((m) => `<span class="badge">${esc(m.nickname)}</span>`).join(' ')}</div>
        <span class="spacer"></span>${!t.solves.length && !t.unlocks.length ? '<button type="button" id="leave">팀 나가기</button>' : ''}</div>
      <h2>능력단위별 해결</h2>
      <div class="card">${t.byUnit.map((u) => `<div class="unit-row"><span>${esc(u.name)}</span><div class="bar"><i data-w="${u.total ? (u.solved / u.total) * 100 : 0}"></i></div><span class="small">${u.solved} / ${u.total}</span></div>`).join('')}</div>
      <h2>푼 문제 <span class="badge">${t.solves.length}</span></h2>
      ${t.solves.length ? `<div class="table-wrap"><table><tr><th>시각</th><th>문제</th><th>능력단위</th><th>푼 사람</th><th>현재 점수</th></tr>${t.solves.map((s) => `<tr><td>${fmt(s.at)}</td><td><a href="#/c/${s.cid}">${esc(s.cid)} ${esc(s.title)}</a></td><td>${esc(s.unit)}</td><td>${esc(s.by)}</td><td>${s.value}</td></tr>`).join('')}</table></div>` : '<p class="muted">아직 없습니다.</p>'}
      ${t.unlocks.length ? `<h2>연 힌트</h2><p class="small">${t.unlocks.map((x) => `${esc(x.cid)} ${esc(x.hid)} −${x.cost} (${esc(x.by)})`).join(' · ')}</p>` : ''}`;
    setWidths(app);
    const lv = document.getElementById('leave');
    if (lv) lv.addEventListener('click', async () => { if (!confirm('팀을 나갈까요?')) return; me = await call('POST', '/api/team/leave', {}); route(); });
  }

  // ── 문제 ─────────────────────────────────────────────
  const DIFF = { 쉬움: 'ok', 보통: 'warn', 어려움: 'bad' };
  async function viewChallenges() {
    const r = await call('GET', '/api/challenges');
    app.innerHTML = '<h1>문제</h1>';
    app.appendChild(phaseBar(me.config, r.phase));
    const wrap = document.createElement('div');
    wrap.className = 'units';
    wrap.innerHTML = r.units.map((u) => `<section class="unit"><h2>${esc(u.name)}</h2>${u.challenges.map((c) => `
      <a class="chal ${c.solved ? 'solved' : ''}" href="#/c/${c.id}">
        <div class="row"><b>${esc(c.title)}</b><span class="spacer"></span><span class="pts">${c.value}</span></div>
        <div class="row small"><span class="badge ${DIFF[c.difficulty]}">${c.difficulty}</span><span class="muted">${esc(c.id)} · ${c.solves}팀 해결</span>${c.solved ? '<span class="badge ok">✔ 해결</span>' : ''}</div>
        ${c.firstBlood ? `<div class="small muted">🩸 ${esc(c.firstBlood.team)}</div>` : ''}</a>`).join('')}</section>`).join('');
    app.appendChild(wrap);
  }
  async function viewChallenge(cid) {
    const c = await call('GET', '/api/challenges/' + encodeURIComponent(cid));
    const b = c.book;
    app.innerHTML = `<p><a href="#/challenges">← 문제 목록</a></p>
      <article class="card">
        <div class="row"><h1>${esc(c.title)}</h1><span class="spacer"></span><span class="pts big">${c.value}</span></div>
        <div class="row small"><span class="badge ${DIFF[c.difficulty]}">${c.difficulty}</span><span class="badge">${esc(c.unit)}</span><span class="muted">${esc(c.id)} · ${c.solves}팀 해결 · 처음 ${c.initial}점에서 해결 팀이 늘수록 내려감</span></div>
        <p class="small muted">수행준거(요약): ${esc(c.criteria)}</p>
        <div class="desc">${md(c.description)}</div>
        ${c.files.length ? `<h2>파일</h2><div class="row">${c.files.map((f) => `<button type="button" class="file" data-file="${esc(f)}">⬇ ${esc(f)}</button>`).join('')}</div>` : ''}
        <h2>힌트</h2>
        ${c.hints.length ? c.hints.map((h) => h.unlocked ? `<div class="hint open">💡 ${md(h.text)}</div>` : `<div class="hint"><button type="button" data-hint="${h.id}">힌트 ${h.id.slice(1)} 열기 (−${h.cost}점)</button></div>`).join('') : '<p class="muted small">없음</p>'}
        <h2>플래그 제출</h2>
        ${c.solved ? `<p class="badge ok">✔ ${esc(c.solved.by)}님이 ${fmt(c.solved.at)}에 풀었습니다</p>`
          : `<form id="ff" class="row"><input id="flag" placeholder="NCS{...}" autocomplete="off" maxlength="200" class="grow" aria-label="플래그"><button class="primary" type="submit" ${c.phase !== 'running' ? 'disabled' : ''}>제출</button></form>
             <p class="small muted" id="left">${c.cooldown.waitMs ? `오답이 많아 ${Math.ceil(c.cooldown.waitMs / 1000)}초 기다려야 합니다` : `1분 안에 오답 ${c.cooldown.left}번 더 낼 수 있습니다`}</p>`}
        <p id="res" role="status"></p>
        <div class="refs">📗 『${esc(b.title)}』 ${b.chapter}장 ${esc(b.chapterTitle)}${b.page ? ` p.${b.page}` : ''}${b.url ? ` · <a href="${esc(b.url)}" target="_blank" rel="noopener">${b.chapter}장 실습 도구 열기 ↗</a>` : ''}</div>
      </article>`;
    app.querySelectorAll('[data-file]').forEach((btn) => btn.addEventListener('click', async () => {
      const r = await raw('GET', `/api/files/${c.id}/${encodeURIComponent(btn.dataset.file)}`);
      if (r.status !== 200) { alert((r.json && r.json.error) || '내려받기 실패'); return; }
      download(r.text, r.filename || btn.dataset.file);
    }));
    app.querySelectorAll('[data-hint]').forEach((btn) => btn.addEventListener('click', async () => {
      const h = c.hints.find((x) => x.id === btn.dataset.hint);
      if (!confirm(`힌트를 열면 팀 점수에서 ${h.cost}점이 빠집니다. 열까요?`)) return;
      try { await call('POST', `/api/challenges/${c.id}/hints/${h.id}`, {}); viewChallenge(cid); } catch (e) { alert(e.message); }
    }));
    const ff = document.getElementById('ff');
    if (ff) ff.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = document.getElementById('res');
      try {
        const r = await call('POST', `/api/challenges/${c.id}/submit`, { flag: document.getElementById('flag').value });
        if (r.correct) { res.innerHTML = `<span class="badge ok big">${esc(r.message)}</span>`; setTimeout(() => viewChallenge(cid), 1200); }
        else { res.innerHTML = `<span class="badge bad">${esc(r.message)}</span>`; document.getElementById('left').textContent = `1분 안에 오답 ${r.cooldown.left}번 더 낼 수 있습니다`; }
      } catch (err) { res.innerHTML = `<span class="badge bad">${esc(err.message)}</span>`; }
    });
  }

  // ── 순위표 ───────────────────────────────────────────
  function chart(sb) {
    const W = 900, H = 300, L = 48, R = 12, T = 12, B = 28;
    const x0 = sb.start ? Date.parse(sb.start) : Math.min(...sb.series.flatMap((s) => s.points.map((p) => p[0])), sb.now);
    const xEnd = sb.frozen && sb.freeze ? Date.parse(sb.freeze) : Math.min(sb.now, sb.end ? Date.parse(sb.end) : sb.now);
    const x1 = Math.max(xEnd, x0 + 60000);
    const yMax = Math.max(100, ...sb.series.flatMap((s) => s.points.map((p) => p[1])));
    const X = (t) => L + ((t - x0) / (x1 - x0)) * (W - L - R), Y = (v) => T + (1 - Math.max(0, v) / yMax) * (H - T - B);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${Y(yMax * f)}" y2="${Y(yMax * f)}" class="grid"/><text x="${L - 6}" y="${Y(yMax * f) + 4}" class="ax" text-anchor="end">${Math.round(yMax * f)}</text>`).join('');
    const ticks = [0, 0.5, 1].map((f) => { const t = x0 + (x1 - x0) * f; return `<text x="${X(t)}" y="${H - 8}" class="ax" text-anchor="${f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}">${new Date(t).toLocaleTimeString('ko-KR', { hour12: false, hour: '2-digit', minute: '2-digit' })}</text>`; }).join('');
    const lines = sb.series.map((s, i) => {
      let d = '', prev = null;
      for (const [t, v] of s.points) { const px = X(Math.max(t, x0)), py = Y(v); d += prev ? ` H${px.toFixed(1)} V${py.toFixed(1)}` : `M${px.toFixed(1)} ${py.toFixed(1)}`; prev = py; }
      d += ` H${X(x1).toFixed(1)}`;
      return `<path d="${d}" class="ln c${i}"><title>${esc(s.name)}</title></path>`;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="상위 ${sb.series.length}팀 점수 추이">${grid}${ticks}${lines}</svg>
      <div class="legend">${sb.series.map((s, i) => `<span><i class="sw c${i}"></i>${esc(s.name)}</span>`).join('')}</div>`;
  }
  async function viewScoreboard() {
    const box = document.createElement('div');
    app.innerHTML = '<h1>순위표</h1>';
    if (me.config) app.appendChild(phaseBar(me.config));
    app.appendChild(box);
    const draw = async () => {
      const sb = await call('GET', '/api/scoreboard');
      const myId = me.team && me.team.id;
      box.innerHTML = `${sb.frozen ? `<p class="badge bad">${fmt(sb.freeze)}부터 순위표가 동결되었습니다. 이후 해결은 대회가 끝난 뒤 공개됩니다.</p>` : ''}
        <div class="card">${sb.series.length ? chart(sb) : '<p class="muted">아직 해결한 팀이 없습니다.</p>'}</div>
        <div class="table-wrap"><table><tr><th>순위</th><th>팀</th><th>인원</th><th>해결</th><th>점수</th><th class="hide-sm">마지막 해결</th></tr>
        ${sb.teams.map((t) => `<tr class="${t.id === myId ? 'mine' : ''}"><td>${t.rank}</td><td>${esc(t.name)}</td><td>${t.members}</td><td>${t.solved}</td><td><b>${t.score}</b></td><td class="hide-sm">${fmt(t.lastAt)}</td></tr>`).join('')}</table></div>
        <p class="small muted">동점이면 마지막 해결이 빠른 팀이 위. 점수 = 푼 문제의 현재 점수 합 − 힌트 비용. 30초마다 새로 고침.</p>`;
    };
    await draw();
    timers.push(setInterval(() => draw().catch(() => {}), 30000));
  }

  // ── 관리자 ───────────────────────────────────────────
  async function viewOverview() {
    const o = await call('GET', '/api/admin/overview');
    const c = o.config;
    app.innerHTML = `<h1>대회 운영</h1>
      <div class="row small"><span class="badge">${o.phase === 'before' ? '시작 전' : o.phase === 'ended' ? '종료' : '진행 중'}</span><span>참가자 ${o.counts.users}명 · 팀 ${o.counts.teams} · 해결 ${o.counts.solves} · 제출 ${o.counts.subs}</span></div>
      <form class="card grid-form" id="cfg"><h2>대회 설정</h2>
        <label>대회 이름 <input name="title" value="${esc(c.title)}" maxlength="60"></label>
        <label>시작 <input type="datetime-local" name="start" value="${toLocalInput(c.start)}"></label>
        <label>순위 동결 <input type="datetime-local" name="freeze" value="${toLocalInput(c.freeze)}"></label>
        <label>종료 <input type="datetime-local" name="end" value="${toLocalInput(c.end)}"></label>
        <label>팀 정원 <input type="number" name="teamMax" min="1" max="10" value="${c.teamMax}"></label>
        <div class="row"><button class="primary" type="submit">저장</button><span class="err small" id="cmsg" role="alert"></span></div></form>
      <h2>문제별 현황</h2>
      <div class="table-wrap"><table><tr><th>공개</th><th>문제</th><th>능력단위</th><th>현재 점수</th><th>해결</th><th>제출/오답</th><th>힌트</th><th class="hide-sm">퍼스트 블러드</th></tr>
      ${o.challenges.map((x) => `<tr class="${x.visible ? '' : 'dim'}"><td><input type="checkbox" data-vis="${x.id}" ${x.visible ? 'checked' : ''} aria-label="${esc(x.id)} 공개"></td>
        <td><b>${esc(x.id)}</b> ${esc(x.title)} <span class="badge ${DIFF[x.difficulty]}">${x.difficulty}</span></td><td class="small">${esc(x.unit)}</td><td>${x.value}</td><td>${x.solves}</td>
        <td>${x.attempts} / ${x.wrong}</td><td>${x.unlocks}</td><td class="small hide-sm">${x.firstBlood ? `${esc(x.firstBlood.team)} ${fmt(x.firstBlood.at)}` : '-'}</td></tr>`).join('')}</table></div>
      <h2>팀</h2>
      <div class="table-wrap"><table><tr><th>팀</th><th>팀원</th><th>해결</th><th>점수</th></tr>
      ${o.teams.map((t) => `<tr><td>${esc(t.name)}</td><td class="small">${t.members.map((m) => `${esc(m.nickname)}(${esc(m.sid)})`).join(', ')}</td><td>${t.solved}</td><td>${t.score}</td></tr>`).join('')}</table></div>
      <h2>여러 팀이 낸 같은 오답 <span class="badge">${o.sharedWrong.length}</span></h2>
      <p class="small muted">답을 공유했거나 같은 함정에 빠졌다는 단서입니다. 함정이라면 문제 설명을 다듬고, 공유가 의심되면 제출 기록을 확인하세요.</p>
      ${o.sharedWrong.length ? `<div class="table-wrap"><table><tr><th>문제</th><th>오답</th><th>팀</th></tr>${o.sharedWrong.map((w) => `<tr><td>${esc(w.cid)}</td><td><code>${esc(w.text)}</code></td><td class="small">${w.teams.map(esc).join(', ')}</td></tr>`).join('')}</table></div>` : ''}`;
    const f = document.getElementById('cfg');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const iso = (v) => (v ? new Date(v).toISOString() : null);
      try { await call('PUT', '/api/admin/config', { title: f.title.value, start: iso(f.start.value), freeze: iso(f.freeze.value), end: iso(f.end.value), teamMax: f.teamMax.value }); viewOverview(); }
      catch (err) { document.getElementById('cmsg').textContent = err.message; }
    });
    app.querySelectorAll('[data-vis]').forEach((cb) => cb.addEventListener('change', async () => { await call('PUT', '/api/admin/challenges/' + cb.dataset.vis, { visible: cb.checked }); viewOverview(); }));
  }
  async function viewSubs() {
    const list = await call('GET', '/api/admin/submissions?limit=300');
    app.innerHTML = `<h1>제출 기록 <span class="badge">최근 ${list.length}</span></h1>
      <div class="table-wrap"><table><tr><th>시각</th><th>팀</th><th>제출자</th><th>문제</th><th>결과</th><th>오답 내용</th></tr>
      ${list.map((s) => `<tr><td class="small">${fmt(s.at)}</td><td>${esc(s.team)}</td><td class="small">${esc(s.nickname)}</td><td>${esc(s.cid)}</td><td>${s.correct ? '<span class="badge ok">정답</span>' : '<span class="badge bad">오답</span>'}</td><td>${s.text ? `<code>${esc(s.text)}</code>` : ''}</td></tr>`).join('')}</table></div>
      <p class="small muted">정답 플래그는 저장하지 않습니다(해시 비교만).</p>`;
  }
  async function viewNcs() {
    const r = await call('GET', '/api/admin/ncs');
    app.innerHTML = `<div class="row"><h1>NCS 능력단위 성취</h1><span class="spacer"></span><button type="button" id="csv">CSV 내려받기</button></div>
      <p class="small muted">칸 = 학생이 직접 푼 문제 / 팀이 푼 문제 / 전체. 능력단위 문제의 절반 이상을 <b>직접</b> 풀면 성취로 표시합니다(과정평가 참고 자료, 기준은 임의).</p>
      <div class="table-wrap"><table><tr><th>학번</th><th>닉네임</th><th>팀</th>${r.units.map((u) => `<th>${esc(u.name)}</th>`).join('')}<th>성취</th></tr>
      ${r.rows.map((x) => `<tr><td>${esc(x.sid)}</td><td>${esc(x.nickname)}</td><td class="small">${esc(x.team)}</td>${x.cells.map((c) => `<td class="${c.achieved ? 'ach' : ''}">${c.solved}/${c.teamSolved}/${c.total}</td>`).join('')}<td><b>${x.achievedUnits}</b> / ${r.units.length}</td></tr>`).join('')}</table></div>`;
    document.getElementById('csv').addEventListener('click', async () => { const res = await raw('GET', '/api/admin/ncs.csv'); download(res.text, res.filename || 'NCS_성취.csv', 'text/csv;charset=utf-8'); });
  }

  (async function start() {
    if (window.DEMO) {
      const b = document.getElementById('demo-banner');
      b.hidden = false;
      b.innerHTML = '데모 모드: 서버 없이 브라우저 안에서 같은 대회 로직이 돕니다(실제 운영은 <code>node server.js</code>, 플래그는 해시로만 저장). 학번 아무거나(숫자 8~10자리) · 관리자 비밀번호 <b>demo</b> · 가상 8팀이 진행 중인 대회 <button type="button" id="reset">데모 초기화</button>';
      document.getElementById('reset').addEventListener('click', () => { window.__DEMO_RESET__(); location.hash = '#/login'; location.reload(); });
    }
    try { me = await call('GET', '/api/me'); } catch (e) { me = { role: null }; }
    route();
  })();
})();
