// 플래그 정규화와 해시. 문제 파일에는 해시만 둔다: sha256(문제ID + "\n" + 플래그)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sha256'));
  else root.Flag = factory(root.sha256);
})(typeof self !== 'undefined' ? self : this, function (sha256) {
  'use strict';
  function normalize(flag, caseInsensitive) {
    let f = String(flag == null ? '' : flag).normalize('NFKC').trim();
    if (caseInsensitive) f = f.toLowerCase();
    return f;
  }
  function flagHash(cid, flag, caseInsensitive) { return sha256(cid + '\n' + normalize(flag, caseInsensitive)); }
  function check(ch, submitted) { return flagHash(ch.id, submitted, ch.flag.caseInsensitive) === ch.flag.hash; }
  return { normalize, flagHash, check };
});
