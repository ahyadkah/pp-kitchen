'use strict';
// Сборка словарей: i18n/*.txt → public/i18n/uz.js и public/i18n/en.js.
// Строка файла: «русская фраза ¦ узбекский (латиница) ¦ английский». {1}, {2} — числа, даты, дни недели и «названия»
// по порядку во фразе (переводчик может переставлять их). В английском «a|b» — единственное и множественное число.
// Пустой перевод — фраза остаётся по-русски. Строки с # — комментарии. Запуск: node tools/i18n-build.js
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'i18n');
function read() {
  const out = { uz: {}, en: {} }, seen = new Map(), problems = [];
  for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith('.txt')).sort()) {
    fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').forEach((line, i) => {
      if (!line.trim() || line.trim().startsWith('#')) return;
      const parts = line.split(' ¦ ');
      const where = `${f}:${i + 1}`;
      if (parts.length !== 3) { problems.push(`${where}: нужно три части через « ¦ »`); return; }
      const [ru, uz, en] = parts.map((x) => x.trim());
      if (seen.has(ru)) problems.push(`${where}: повтор фразы из ${seen.get(ru)} — «${ru}»`);
      seen.set(ru, where);
      const ph = new Set(ru.match(/\{\d+\}/g) || []);
      for (const [l, t] of [['uz', uz], ['en', en]]) {
        if (!t) continue;
        for (const p of t.match(/\{\d+\}/g) || []) if (!ph.has(p)) problems.push(`${where}: в переводе ${l} лишняя подстановка ${p}`);
        out[l][ru] = t;
      }
    });
  }
  return { out, problems };
}
/** Текст файла словаря для языка l. */
function render(out, l) {
  const body = Object.keys(out[l]).sort().map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(out[l][k])},`).join('\n');
  const head = `// Создано tools/i18n-build.js из i18n/*.txt — правьте там, а не здесь.\n(globalThis.RT_DICT = globalThis.RT_DICT || {}).${l} = {\n`;
  return `${head}${body}\n};\nif (typeof module !== 'undefined') module.exports = globalThis.RT_DICT.${l};\n`;
}
const FILE = (l) => path.join(ROOT, 'public', 'i18n', `${l}.js`);
function build() {
  const { out, problems } = read();
  if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
  fs.mkdirSync(path.join(ROOT, 'public', 'i18n'), { recursive: true });
  for (const l of ['uz', 'en']) fs.writeFileSync(FILE(l), render(out, l));
  return { uz: Object.keys(out.uz).length, en: Object.keys(out.en).length, problems };
}
if (require.main === module) { const r = build(); console.log(`uz: ${r.uz}, en: ${r.en}${r.problems.length ? `, ошибок: ${r.problems.length}` : ''}`); }
module.exports = { read, build, render, FILE };
