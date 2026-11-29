'use strict';
// 문제마다 증거 파일만 보고 푸는 풀이기를 따로 짜서, 나온 답이 저장된 플래그 해시와 맞는지 확인한다.
// (출제 스크립트의 평문 플래그를 쓰지 않으므로 "파일로 풀 수 있는 문제인가"를 검증한다)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const sha256 = require('../lib/sha256');
const Flag = require('../lib/flag');
const { loadBank } = require('../lib/bank');

const bank = loadBank(path.join(__dirname, '..'));
const ch = Object.fromEntries(bank.units.flatMap((u) => u.challenges).map((c) => [c.id, c]));
const file = (cid, n) => bank.readFile(cid, n);
const lines = (cid, n) => file(cid, n).split('\n').filter((l) => l && !l.startsWith('#'));
const csv = (cid, n) => lines(cid, n).slice(1).map((l) => l.split(','));

const ip2n = (ip) => ip.split('.').reduce((a, o) => a * 256 + Number(o), 0);
function inNet(ip, net) { if (net === 'any') return true; const [b, m] = net.split('/'); const bits = m ? Number(m) : 32; const mask = bits ? 2 ** 32 - 2 ** (32 - bits) : 0; return (ip2n(ip) & mask) >>> 0 === (ip2n(b) & mask) >>> 0; }
const netCovers = (outer, inner) => { if (outer === 'any') return true; if (inner === 'any') return false; const [b, m] = inner.split('/'); const om = Number(outer.split('/')[1] || 32); return Number(m || 32) >= om && inNet(b, outer); };
const ports = (svc) => (svc === 'any' ? null : svc.split('|').map((s) => Number(/\((\d+)/.exec(s)[1])));
const svcCovers = (o, i) => { const a = ports(o), b = ports(i); return a === null || (b !== null && b.every((p) => a.includes(p))); };

const SOLVERS = {
  'SYS-1': () => { const last = (n) => new Set(lines('SYS-1', n).map((l) => l.trim().split(/\s+/).pop())); const base = last('suid_baseline_2026-03.txt'); return `NCS{${[...last('suid_now_2026-11-19.txt')].find((p) => !base.has(p))}}`; },
  'SYS-2': () => { const admin = csv('SYS-2', 'app_users.csv').find((r) => r[1] === 'admin')[2]; return `NCS{${lines('SYS-2', 'wordlist.txt').find((w) => sha256(w) === admin)}}`; },
  'NET-1': () => {
    const rules = csv('NET-1', 'fw_policy.csv').map(([no, src, dst, svc, act]) => ({ no, src, dst, svc, act }));
    const shadow = rules.find((r) => (r.src === 'any' || inNet('8.8.8.8', r.src)) && (r.dst === 'any' || inNet('10.10.1.20', r.dst)) && (r.svc === 'any' || ports(r.svc).includes(443)));
    const red = rules.find((r, j) => rules.slice(0, j).some((o) => o.act === r.act && netCovers(o.src, r.src) && netCovers(o.dst, r.dst) && svcCovers(o.svc, r.svc)) && r.no !== 'R12');
    return `NCS{${shadow.no}_${red.no}}`;
  },
  'NET-2': () => {
    const m = {};
    for (const l of lines('NET-2', 'fw_traffic_2026-11-18_13h.log')) { const src = /src=(\S+)/.exec(l)[1], dpt = /dpt=(\d+)/.exec(l)[1]; (m[src] = m[src] || new Set()).add(dpt); }
    const [ip, set] = Object.entries(m).sort((a, b) => b[1].size - a[1].size)[0];
    return `NCS{${ip}_${set.size}}`;
  },
  'SOC-1': () => { const l = lines('SOC-1', 'auth.log').find((x) => /Accepted password/.test(x) && !/from 10\./.test(x)); const [, u, ip] = /for (\S+) from (\S+)/.exec(l); return `NCS{${u}@${ip}}`; },
  'SOC-2': () => {
    const log = lines('SOC-2', 'web_access_16h.log');
    const hit = csv('SOC-2', 'ids_alerts.csv').filter(([, , src, sig, uri]) => {
      const l = log.find((x) => x.startsWith(src + ' ') && x.includes(uri));
      const [, st, sz] = /" (\d{3}) (\d+) /.exec(l);
      return st === '200' && !/XSS/.test(sig) && Number(sz) > 1000;
    }).map((a) => a[0]).sort();
    return `NCS{${hit.join('_')}}`;
  },
  'IR-1': () => {
    const log = lines('IR-1', 'access_2026-11-18.log');
    const atk = log.find((l) => l.includes('POST /board/upload.php')).split(' ')[0];
    const first = log.find((l) => l.startsWith(atk + ' ') && /\/uploads\/\S+\.php\?c=/.test(l));
    const [, p, c] = /GET (\/uploads\/\S+\.php)\?c=(\S+) HTTP/.exec(first);
    return `NCS{${p}_${decodeURIComponent(c)}}`;
  },
  'IR-2': () => { const bad = lines('IR-2', 'evidence_manifest.txt').map((l) => l.split(/\s+/)).find(([h, f]) => sha256(file('IR-2', f)) !== h); return `NCS{${bad[1]}}`; },
  'APP-1': () => { const n = file('APP-1', 'LoginServlet.java').split('\n').findIndex((l) => /"SELECT .*'" \+ \w+ \+/.test(l)) + 1; return `NCS{CWE-89_L${n}}`; },
  'APP-2': () => {
    const b64 = lines('APP-2', 'intercepted.txt').pop().trim();
    const s = Buffer.from(Buffer.from(b64, 'base64').toString(), 'hex').toString();
    return s.replace(/[a-z]/gi, (c) => { const b = c <= 'Z' ? 65 : 97; return String.fromCharCode((c.charCodeAt(0) - b + 13) % 26 + b); });
  },
  'GRC-1': () => { const rs = csv('GRC-1', 'assets.csv').map((r) => ({ id: r[0], v: r[2] * r[3] * r[4] })).sort((a, b) => b.v - a.v); return `NCS{${rs[0].id}_${rs[0].v}_${rs.filter((x) => x.v > 12).length}}`; },
  'GRC-2': () => {
    const bad = csv('GRC-2', 'backup_inventory.csv').filter(([, , copies, media, off]) => Number(copies) < 3 || media.split('|').length < 2 || !/^yes/.test(off)).map((r) => r[0]);
    return `NCS{${bad.join('_')}}`;
  }
};

test('모든 문제에 풀이기가 있다', () => assert.deepStrictEqual(Object.keys(SOLVERS).sort(), Object.keys(ch).sort()));
for (const [id, solve] of Object.entries(SOLVERS)) {
  test(`${id} ${ch[id].title}: 증거 파일로 푼 답이 플래그와 맞다`, () => {
    const ans = solve();
    assert.ok(Flag.check(ch[id], ans), `${id} 풀이 결과 ${ans}`);
    assert.ok(Flag.check(ch[id], `  ${ans}\n`), '앞뒤 공백은 무시');
    assert.ok(!Flag.check(ch[id], ans.replace('}', 'x}')), '다른 답은 오답');
  });
}

test('문제 파일에 평문 플래그가 없다', () => {
  const fs = require('fs');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'challenges')).filter((x) => x.endsWith('.json'))) {
    const txt = fs.readFileSync(path.join(__dirname, '..', 'challenges', f), 'utf8');
    for (const [id, solve] of Object.entries(SOLVERS)) assert.ok(!txt.includes(solve()), `${f}에 ${id} 플래그`);
  }
});
