const I = require('../../../public/i18n.js');
const fs = require('fs');
const D = JSON.parse(fs.readFileSync(__dirname + '/data.json', 'utf8'));
const map = {};
for (const l of fs.readFileSync(__dirname + '/../../../i18n/dishes.txt', 'utf8').split('\n')) {
  if (!l.includes('¦')) continue; const [ru, uz] = l.split('¦').map((s) => s.trim()); map[ru] = I.toCyr(uz);
}
const out = {}; const miss = [];
for (const d of D.dishes) { if (map[d.title]) out[d.title] = map[d.title]; else miss.push(d.title); }
fs.writeFileSync(__dirname + '/titles_auto.json', JSON.stringify(out, null, 1));
console.log(Object.keys(out).length, 'missing', miss);
for (const [k, v] of Object.entries(out)) console.log(v);
