// Ritmo: перевод интерфейса — общий для программы, кабинета клиента и сервера (push, SMS).
// Тексты в коде пишутся по-русски. Словари ru → uz (латиница) и ru → en лежат в public/i18n/uz.js и en.js;
// узбекская кириллица получается из латиницы автоматически (toCyr).
// Фраза ищется целиком; числа, даты, дни недели и названия в «ёлочках» подставляются как {1}, {2}…,
// поэтому «Доставлено 6 из 12» и «Доставлено 3 из 24» — одна запись словаря «Доставлено {1} из {2}».
// Если целиком не нашлось — переводятся части между « · », « — », «. », «: ». Чего нет в словаре, остаётся по-русски.
(function (root) {
  'use strict';
  const LANGS = { ru: 'Русский', uz: 'O‘zbekcha', uzc: 'Ўзбекча', en: 'English' };
  const HTML_LANG = { ru: 'ru', uz: 'uz', uzc: 'uz-Cyrl', en: 'en' };
  const MON_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const MONS_RU = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const MON_UZ = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
  const MONS_UZ = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
  const MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD_RU = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const WD_UZ = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];
  const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const CYR = /[А-Яа-яЁё]/;

  // ---------- узбекская латиница → кириллица ----------
  /** Слова, которые остаются латиницей: названия, бренды, сокращения. */
  const KEEP = new Set(['Ritmo', 'ritmo', 'Payme', 'Click', 'Uzum', 'Telegram', 'Instagram', 'SMS', 'Eskiz', 'Railway', 'iPhone', 'iOS', 'Android', 'Safari', 'Chrome', 'Google', 'Yandex',
    'OpenStreetMap', 'Ocean', 'GPS', 'CSV', 'JSON', 'Excel', 'PDF', 'push', 'Push', 'Wi-Fi', 'ID', 'Start', 'Lite', 'Balance', 'Standard', 'Pro', 'Max', 'Ultra', 'Duo', 'Morning',
    'Xprinter', 'XP-365B', 'Windows', 'macOS', 'VAPID', 'Miflin', 'Mifflin', 'San', 'Jeor', 'BotFather', 'Business', 'Prepare', 'Complete', 'Variables', 'GitHub', 'Claude', 'Nominatim', 'QR']);
  const L2C = { a: 'а', b: 'б', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х', y: 'й', z: 'з', c: 'с', w: 'в' };
  const VOW = /[aeiouаеиоуёюяэў‘'ʻ’]/i;
  function wordToCyr(w) {
    if (KEEP.has(w) || /^[A-Z0-9-]{2,}$/.test(w) || /^[A-Z][a-z]+[A-Z]/.test(w)) return w;
    const up = w[0] !== w[0].toLowerCase(), all = w.length > 1 && w === w.toUpperCase();
    const s = w.toLowerCase().replace(/[‘’ʻʼ`]/g, '\'');
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i], n = s[i + 1], prev = out[out.length - 1];
      if ((c === 'o' || c === 'g') && n === '\'') { out += c === 'o' ? 'ў' : 'ғ'; i++; continue; }
      if (c === 's' && n === 'h') { out += 'ш'; i++; continue; }
      if (c === 'c' && n === 'h') { out += 'ч'; i++; continue; }
      if (c === 'y' && n && 'aoue'.includes(n)) {
        if (n === 'e') { out += 'е'; i++; continue; }
        if (n === 'o' && s[i + 2] === '\'') { out += 'йў'; i += 2; continue; }
        out += { a: 'я', o: 'ё', u: 'ю' }[n]; i++; continue;
      }
      if (c === 'e') { out += !prev || VOW.test(prev) ? 'э' : 'е'; continue; }
      if (c === '\'') { out += 'ъ'; continue; }
      out += L2C[c] || c;
    }
    if (all) return out.toUpperCase();
    return up ? out[0].toUpperCase() + out.slice(1) : out;
  }
  function toCyr(text) { return String(text).replace(/\{[^}]*\}|«[^»]*»|“[^”]*”|[A-Za-z][A-Za-z‘’ʻʼ'`-]*/g, (m) => (m[0] === '{' || m[0] === '«' || m[0] === '“' ? m : m.split('-').map(wordToCyr).join('-'))); }

  // ---------- словари ----------
  const DICT = root.RT_DICT || (root.RT_DICT = {});
  const cache = { uz: new Map(), uzc: new Map(), en: new Map() };
  const dictOf = (lang) => DICT[lang === 'uzc' ? 'uz' : lang] || {};

  // ---------- числа, даты, названия ----------
  const TOKEN = new RegExp([
    '«[^«»]*»',
    // названия рационов — как есть: «Ritmo Lite, 12 дней» → «{1}, {2} дней»
    'Ritmo (?:Start|Lite|Balance|Standard|Pro|Max|Ultra|Duo|Morning)\\b',
    // телефоны: +998 90 123 45 67 и 90 123 45 67 — как есть (иначе «90 123» прочитается как число 90123)
    '\\+\\d[\\d\\s\\u00a0()-]{6,}\\d|\\b\\d{2}[\\s\\u00a0]\\d{3}[\\s\\u00a0]\\d{2}[\\s\\u00a0]\\d{2}\\b',
    `(\\d{1,2})[\\s\\u00a0](${MON_RU.join('|')}|${MONS_RU.join('|')})(?![а-яё])`,
    `(^|[^А-Яа-яЁё])(${WD_RU.join('|')})(?![А-Яа-яЁё])`,
    '\\d+(?:[\\s\\u00a0]\\d{3})*(?:[.,]\\d+)?',
  ].join('|'), 'g');
  /** Текст → ключ словаря и значения: «Осталось 6 из 12 · до 14 дек» → «Осталось {1} из {2} · до {3}». */
  function normalize(text) {
    const vals = [];
    // без ретроспективных проверок (?<=…): старый Safari на iPhone их не понимает
    const key = text.replace(TOKEN, (m, day, mon, pre, wd) => {
      if (m[0] === '«') vals.push({ t: 'q', v: m.slice(1, -1) });
      else if (m[0] === 'R') vals.push({ t: 'p', v: m });
      else if (m[0] === '+' || (m.length >= 12 && !day && !wd && /^\d{2}\s\d{3}\s/.test(m.replace(/\u00a0/g, ' ')))) vals.push({ t: 'p', v: m });
      else if (day) { const full = MON_RU.includes(mon); vals.push({ t: 'd', day: +day, m: full ? MON_RU.indexOf(mon) : MONS_RU.indexOf(mon), full }); }
      else if (wd) { vals.push({ t: 'w', v: WD_RU.indexOf(wd) }); return `${pre}{${vals.length}}`; }
      else vals.push({ t: 'n', v: m });
      return `{${vals.length}}`;
    }).replace(/[\u00a0\u202f]/g, ' ');
    return { key, vals };
  }
  /** Числа пишутся по-русски: «1 640», «78,4». По-английски — «1,640», «78.4». */
  const num = (v, lang) => (lang === 'en' ? v.replace(/,/g, '.').replace(/[\s\u00a0]/g, ',') : v);
  function val(x, lang) {
    if (x.t === 'n') return num(x.v, lang);
    if (x.t === 'p') return x.v;
    if (x.t === 'd') return lang === 'en' ? `${x.day} ${(x.full ? MON_EN : MONS_EN)[x.m]}` : `${x.day}-${(x.full ? MON_UZ : MONS_UZ)[x.m]}`;
    if (x.t === 'w') return (lang === 'en' ? WD_EN : WD_UZ)[x.v];
    const inner = tr(x.v, lang);
    return lang === 'en' ? `“${inner}”` : `«${inner}»`;
  }
  /** Подставить значения; «a|b» — английское число: a при 1, иначе b (по первому числу во фразе). */
  function fill(tpl, vals, lang) {
    let t = tpl;
    if (t.includes('|')) {
      const n = vals.find((x) => x.t === 'n');
      const one = n && +String(n.v).replace(/[\s ]/g, '').replace(',', '.') === 1;
      const parts = t.split('|'); t = one ? parts[0] : parts[1];
    }
    if (lang === 'uzc') t = toCyr(t);
    return t.replace(/\{(\d+)\}/g, (m, i) => { const x = vals[+i - 1]; if (!x) return m; const v = val(x, lang === 'uzc' ? 'uz' : lang); if (lang !== 'uzc') return v;
      if (x.t === 'd' || x.t === 'w') return toCyr(v);
      // «Подписка» → «Обуна»: переведённое слово в кавычках — тоже кириллицей; не найденное в словаре (название) — как есть
      if (x.t === 'q' && v.slice(1, -1) !== x.v) return `«${toCyr(v.slice(1, -1))}»`;
      return v; });
  }
  // если целой фразы нет в словаре — переводим по предложениям, потом по частям между «·» и «—»
  const SEP1 = /([.!?:;]\s+)/;
  const SEP2 = /( · | — | – )/;
  const SEP3 = /(, )/; // списки: «гречка 60, куриное филе 120»
  const NUM_TAIL = /^([\s\S]*?[А-Яа-яЁё%)])(\s+\d[\d\s.,]*)$/; // «гречка 60» → «гречка» + « 60»
  const has = (D, k) => Object.prototype.hasOwnProperty.call(D, k);
  /** Список через запятую переводим, только если переведён каждый пункт: «Яблоко, грецкий орех» — название блюда, не трогаем. */
  const allParts = (parts, lang) => { const o = parts.map((p, i) => (i % 2 || !CYR.test(p) ? p : trCore(p, lang))); return o.every((x, i) => i % 2 || !CYR.test(parts[i]) || x !== parts[i]) ? o.join('') : null; };
  const byParts = (parts, lang) => parts.map((p, i) => (i % 2 ? p : p && CYR.test(p) ? trCore(p, lang) : p)).join('');
  function trCore(core, lang) {
    const C = cache[lang];
    if (C.has(core)) return C.get(core);
    const D = dictOf(lang);
    let out = null;
    const { key, vals } = normalize(core);
    if (has(D, key)) out = fill(D[key], vals, lang);
    else if (!CYR.test(key)) out = fill(key, vals, lang);
    else if (has(D, key + '.')) out = fill(D[key + '.'], vals, lang).replace(/\.$/, ''); // «…техкарт» перед «. »
    else {
      // «· Поддержание», «(ключ)», «Обед:» — знаки по краям не мешают найти перевод
      const edge = core.match(/^([\s·•,;:(—–-]*)([\s\S]*?)([\s:;,.)·—–-]*)$/);
      let parts;
      if (edge && (edge[1] || edge[3]) && CYR.test(edge[2]) && (out = edge[1] + trCore(edge[2], lang) + edge[3]) !== core) { /* перевели середину */ }
      else if ((parts = core.split(SEP1)).length > 1) out = byParts(parts, lang);
      else if ((parts = core.split(SEP2)).length > 1) out = byParts(parts, lang);
      else if ((parts = core.split(SEP3)).length > 1) out = allParts(parts, lang) || core;
      else if ((parts = core.match(NUM_TAIL))) { const h = trCore(parts[1], lang); out = h !== parts[1] ? h + parts[2] : core; }
      else out = core;
      if (missing && out === core) missing.add(key);
    }
    if (C.size > 5000) C.clear();
    C.set(core, out);
    return out;
  }
  /** Перевести одну строку на язык lang (ru — без изменений). */
  function tr(text, lang) {
    lang = lang || current;
    if (text == null) return text;
    const s = String(text);
    if (lang === 'ru' || !cache[lang] || !CYR.test(s)) return s;
    const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return m[1] + trCore(m[2], lang) + m[3];
  }

  // ---------- выбор языка ----------
  // у кабинета клиента и у программы сотрудников — свой выбор языка (один адрес сайта, разные люди на одном телефоне)
  const KEY = (() => { try { const m = root.document && root.document.querySelector('meta[name="pp-lang-key"]'); return (m && m.content) || 'rt_lang'; } catch (_) { return 'rt_lang'; } })();
  const get = (k) => { try { return root.localStorage && root.localStorage.getItem(k); } catch (_) { return null; } };
  const put = (k, v) => { try { root.localStorage.setItem(k, v); } catch (_) { /* приватный режим */ } };
  function detect() {
    const saved = get(KEY);
    if (saved && LANGS[saved]) return saved;
    // программа сотрудников по умолчанию по-русски: другой язык — только если человек сам его выбрал
    if (KEY !== 'rt_lang') return 'ru';
    // кабинет клиента: узбекский телефон — узбекский; английский только по выбору (в Намангане телефоны часто на английском)
    const nav = (root.navigator && (root.navigator.languages || [root.navigator.language])) || [];
    for (const l of nav) {
      const x = String(l || '').toLowerCase();
      if (x.startsWith('uz-cyrl')) return 'uzc';
      if (x.startsWith('uz')) return 'uz';
      if (x.startsWith('ru')) return 'ru';
    }
    return 'ru';
  }
  let current = root.document ? detect() : 'ru';
  let missing = get('rt_i18n_collect') === '1' ? new Set() : null; // сбор фраз без перевода (для пополнения словаря)

  // ---------- перевод страницы на лету ----------
  const ATTRS = ['placeholder', 'aria-label', 'title', 'alt', 'data-l'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT']);
  const done = new WeakMap();
  const skipped = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { if (SKIP.has(e.tagName) || e.hasAttribute('data-raw') || e.isContentEditable) return true; } return false; };
  function trText(n) {
    const v = n.nodeValue;
    if (!v || done.get(n) === v || !CYR.test(v) || skipped(n.parentElement)) return;
    const out = tr(v);
    done.set(n, out);
    if (out !== v) n.nodeValue = out;
  }
  const doneA = new WeakMap(); // уже переведённые значения атрибутов (кириллица узбекского не переводится второй раз)
  function trAttrs(el) {
    if (skipped(el)) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a); if (!v || !CYR.test(v)) continue;
      const seen = doneA.get(el); if (seen && seen[a] === v) continue;
      const o = tr(v); doneA.set(el, { ...(seen || {}), [a]: o }); if (o !== v) el.setAttribute(a, o);
    }
  }
  function walk(node) {
    if (node.nodeType === 3) return trText(node);
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeType === 1) { if (SKIP.has(node.tagName)) return; trAttrs(node); }
    const w = root.document.createTreeWalker(node, 5);
    for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) trText(n); else trAttrs(n); }
  }
  let observer = null;
  function bind() {
    const d = root.document; if (!d) return;
    d.documentElement.lang = HTML_LANG[current];
    if (current === 'ru' || observer) return;
    walk(d.body);
    if (CYR.test(d.title)) d.title = tr(d.title);
    observer = new root.MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') trText(m.target);
        else if (m.type === 'attributes') trAttrs(m.target);
        else for (const n of m.addedNodes) walk(n);
      }
      if (CYR.test(d.title)) d.title = tr(d.title);
    });
    observer.observe(d.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  // ---------- загрузка словаря ----------
  function loadDict(lang) {
    const base = lang === 'uzc' ? 'uz' : lang;
    if (lang === 'ru' || DICT[base]) return Promise.resolve();
    const meta = root.document.querySelector(`meta[name="pp-dict-${base}"]`);
    return new Promise((ok) => {
      const s = root.document.createElement('script');
      s.src = meta ? meta.content : `/i18n/${base}.js`;
      s.onload = ok; s.onerror = ok;
      root.document.head.append(s);
    });
  }
  /** Перед первым показом экрана: загрузить словарь и включить перевод страницы. */
  function ready() { return loadDict(current).then(() => { if (root.document.body) bind(); else root.document.addEventListener('DOMContentLoaded', bind); }); }
  /** Сменить язык: запоминаем и перезагружаем страницу (так переводится всё, включая уже открытые окна). */
  function set(lang, reload = true) { if (!LANGS[lang]) return; put(KEY, lang); current = lang; if (reload && root.location) root.location.reload(); }
  function collect() { missing = missing || new Set(); return missing; }

  const api = { LANGS, tr, toCyr, normalize, ready, set, collect, get lang() { return current; }, use(l) { if (LANGS[l]) current = l; }, months: { MON_UZ, MONS_UZ, MON_EN, MONS_EN } };
  root.RtI18n = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
