/* QR-код без библиотек: ссылка на кабинет клиента на наклейках.
   Байтовый режим (UTF-8), версии 1–10, уровни коррекции L/M/Q/H, маска — с наименьшим «штрафом» по стандарту ISO/IEC 18004.
   RtQR.matrix(text, 'M') → { size, dark(x, y) }; RtQR.svgPath(...) → путь для <svg>. Работает и в браузере, и в Node (тесты). */
(function (root) {
  'use strict';
  const ECL = { L: 0, M: 1, Q: 2, H: 3 };
  const FORMAT_BITS = [1, 0, 3, 2]; // L, M, Q, H — так они записываются в формат
  // число байт коррекции в блоке и число блоков (индекс — версия; 0 не используется)
  const ECC_PER_BLOCK = [
    [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
    [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
    [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
    [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
  ];
  const BLOCKS = [
    [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
    [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
    [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
    [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
  ];
  const MAX_VER = 10;

  const rawModules = (v) => {
    let r = (16 * v + 128) * v + 64;
    if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
    return r;
  };
  const dataCodewords = (v, e) => Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[e][v] * BLOCKS[e][v];

  // ---------- Рид — Соломон над GF(256) ----------
  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
    return z & 0xff;
  }
  function rsDivisor(deg) {
    const r = new Array(deg).fill(0); r[deg - 1] = 1;
    let root = 1;
    for (let i = 0; i < deg; i++) {
      for (let j = 0; j < deg; j++) { r[j] = gfMul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; }
      root = gfMul(root, 0x02);
    }
    return r;
  }
  function rsRemainder(data, div) {
    const r = new Array(div.length).fill(0);
    for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= gfMul(c, f); }); }
    return r;
  }

  // ---------- данные ----------
  function utf8(text) {
    if (typeof TextEncoder !== 'undefined') return [...new TextEncoder().encode(text)];
    return [...Buffer.from(text, 'utf8')];
  }
  function codewords(bytes, v, e) {
    const bits = [];
    const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
    for (const b of bytes) put(b, 8);
    const cap = dataCodewords(v, e) * 8;
    put(0, Math.min(4, cap - bits.length));
    while (bits.length % 8) bits.push(0);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    for (let pad = 0xec; out.length < cap / 8; pad ^= 0xec ^ 0x11) out.push(pad);
    // блоки, коррекция и чередование
    const nb = BLOCKS[e][v], eccLen = ECC_PER_BLOCK[e][v], raw = Math.floor(rawModules(v) / 8);
    const nShort = nb - (raw % nb), shortLen = Math.floor(raw / nb), div = rsDivisor(eccLen), blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
      const dat = out.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1)); k += dat.length;
      const ecc = rsRemainder(dat, div);
      if (i < nShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    const res = [];
    for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - eccLen || j >= nShort) res.push(b[i]); });
    return res;
  }

  // ---------- матрица ----------
  function build(v, e, cw, mask) {
    const n = v * 4 + 17, M = [], F = [];
    for (let y = 0; y < n; y++) { M.push(new Array(n).fill(false)); F.push(new Array(n).fill(false)); }
    const set = (x, y, d) => { M[y][x] = d; F[y][x] = true; };
    for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(n - 4, 3); finder(3, n - 4);
    if (v > 1) {
      const na = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (na * 2 - 2)) * 2, pos = [6];
      for (let p = n - 7; pos.length < na; p -= step) pos.splice(1, 0, p);
      for (let i = 0; i < na; i++) for (let j = 0; j < na; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
    // формат (уровень коррекции и маска) — дважды
    const fd = (FORMAT_BITS[e] << 3) | mask;
    let rem = fd; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const fb = ((fd << 10) | rem) ^ 0x5412, bit = (i) => ((fb >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
    if (v >= 7) {
      let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const vb = (v << 12) | r;
      for (let i = 0; i < 18; i++) { const d = ((vb >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, d); set(b, a, d); }
    }
    // данные зигзагом снизу вверх
    let i = 0;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - vert : vert;
        if (!F[y][x] && i < cw.length * 8) { M[y][x] = ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
      }
    }
    const MASKS = [
      (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
      (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
    ];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!F[y][x] && MASKS[mask](x, y)) M[y][x] = !M[y][x];
    return M;
  }

  /** «Штраф» маски по четырём правилам стандарта: чем меньше, тем легче код читается камерой. */
  function penalty(M) {
    const n = M.length; let p = 0;
    const lines = [];
    for (let y = 0; y < n; y++) lines.push(M[y].map((d) => (d ? '1' : '0')).join(''));
    for (let x = 0; x < n; x++) lines.push(M.map((r) => (r[x] ? '1' : '0')).join(''));
    for (const s of lines) {
      for (const m of s.match(/0{5,}|1{5,}/g) || []) p += m.length - 2;
      for (const pat of ['10111010000', '00001011101']) { let k = s.indexOf(pat); while (k >= 0) { p += 40; k = s.indexOf(pat, k + 1); } }
    }
    let dark = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (M[y][x]) dark++;
      if (x < n - 1 && y < n - 1 && M[y][x] === M[y][x + 1] && M[y][x] === M[y + 1][x] && M[y][x] === M[y + 1][x + 1]) p += 3;
    }
    const total = n * n;
    p += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return p;
  }

  /** Матрица QR для текста: { size, version, dark(x, y) }. */
  function matrix(text, level) {
    const e = ECL[level || 'M'] ?? 1, bytes = utf8(String(text));
    let v = 1;
    while (v <= MAX_VER && bytes.length + (v < 10 ? 2 : 3) > dataCodewords(v, e)) v++;
    if (v > MAX_VER) throw new Error('QR: текст слишком длинный');
    const cw = codewords(bytes, v, e);
    let best = null, bestP = Infinity;
    for (let m = 0; m < 8; m++) { const M = build(v, e, cw, m), pp = penalty(M); if (pp < bestP) { bestP = pp; best = M; } }
    return { size: best.length, version: v, dark: (x, y) => best[y][x] };
  }

  /** Путь SVG из квадратиков-модулей: <svg viewBox="0 0 size size"><path d="…"/></svg>. */
  function svgPath(q) {
    let d = '';
    for (let y = 0; y < q.size; y++) {
      for (let x = 0; x < q.size; x++) {
        if (!q.dark(x, y)) continue;
        let w = 1; while (x + w < q.size && q.dark(x + w, y)) w++;
        d += `M${x} ${y}h${w}v1h-${w}z`; x += w - 1;
      }
    }
    return d;
  }
  /** Готовый SVG; quiet — белое поле вокруг в модулях (по стандарту 4, на наклейке хватает 2 — вокруг и так белое). */
  function svg(text, opts) {
    const o = opts || {}, q = matrix(text, o.level || 'M'), z = o.quiet == null ? 2 : o.quiet, s = q.size + 2 * z;
    return `<svg class="${o.cls || 'qr'}" viewBox="${-z} ${-z} ${s} ${s}" shape-rendering="crispEdges" aria-hidden="true"><path d="${svgPath(q)}"/></svg>`;
  }

  const api = { matrix, svgPath, svg };
  root.RtQR = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
