// challenges/*.json 과 book.json 을 읽고 형식을 검사한다 (서버 전용)
const fs = require('fs');
const path = require('path');

function validate(u, file) {
  const e = [];
  const at = (m) => e.push(`${file}: ${m}`);
  if (!/^[a-z]+$/.test(u.id || '')) at('id는 영문 소문자');
  if (!u.name) at('name 없음');
  if (!Array.isArray(u.challenges) || !u.challenges.length) { at('challenges 없음'); return e; }
  for (const c of u.challenges) {
    const w = (m) => at(`${c.id || '?'}: ${m}`);
    if (!/^[A-Z]+-\d+$/.test(c.id || '')) w('id 형식은 ABC-1');
    if (!c.title || !c.description) w('title/description 없음');
    const p = c.points || {};
    if (!(p.initial >= p.minimum && p.minimum > 0 && p.decay > 0)) w('points는 initial ≥ minimum > 0, decay > 0');
    if (!c.flag || !/^[0-9a-f]{64}$/.test(c.flag.hash || '')) w('flag.hash(sha256) 없음');
    if (!Array.isArray(c.files)) w('files 배열 없음');
    for (const f of c.files || []) if (!/^[^/\\]+$/.test(f) || f.startsWith('.')) w(`파일 이름 ${f} 사용 불가`);
    if (!Array.isArray(c.hints)) w('hints 배열 없음');
    for (const h of c.hints || []) if (!/^h\d+$/.test(h.id) || !(h.cost >= 0) || !h.text) w('힌트 형식 오류');
    if (c.chapter == null) w('chapter 없음');
  }
  return e;
}

function loadBank(root) {
  const dir = path.join(root, 'challenges');
  const units = [];
  const errors = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    let u;
    try { u = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (err) { errors.push(`${f}: JSON 오류 ${err.message}`); continue; }
    errors.push(...validate(u, f));
    units.push(u);
  }
  const ids = units.flatMap((u) => (u.challenges || []).map((c) => c.id));
  ids.forEach((id, i) => { if (ids.indexOf(id) !== i) errors.push(`문제 id 중복: ${id}`); });
  for (const u of units) for (const c of u.challenges || []) for (const f of c.files || []) {
    if (!fs.existsSync(path.join(dir, 'files', c.id, f))) errors.push(`${c.id}: 파일 없음 files/${c.id}/${f}`);
  }
  const book = JSON.parse(fs.readFileSync(path.join(root, 'book.json'), 'utf8'));
  for (const u of units) for (const c of u.challenges || []) if (!book.chapters[String(c.chapter)]) errors.push(`${c.id}: book.json에 ${c.chapter}장 없음`);
  const readFile = (cid, name) => {
    const ch = units.flatMap((u) => u.challenges).find((c) => c.id === cid);
    if (!ch || !ch.files.includes(name)) return null; // 허용 목록에 있는 파일만
    return fs.readFileSync(path.join(dir, 'files', cid, name), 'utf8');
  };
  return { units, book, errors, readFile };
}

module.exports = { loadBank, validate };
