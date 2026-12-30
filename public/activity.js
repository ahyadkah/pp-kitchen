/**
 * Активность для нормы калорий (2.6.0). Один файл для сайта, сервера (server/domain.js), кабинета, трекера
 * и карточки клиента в программе сотрудников — чтобы норма везде считалась одинаково.
 *
 * Норма = обмен веществ (Миффлин — Сан Жеор) × коэффициент «работы и быта» + спорт в среднем за день.
 *   Работа и быт (без тренировок): сидячая 1,2 · на ногах 1,375 · физический труд 1,55.
 *   Спорт: за занятие (MET − 1) × вес, кг × часы — расход сверх покоя (покой уже в обмене × коэффициент),
 *   за день — всё за неделю / 7. MET — из таблицы энергозатрат Compendium of Physical Activities
 *   (у каждого вида два темпа: спокойный и интенсивный).
 * Старые анкеты без «работы и быта» считаются, как раньше: обмен × уровень активности (min…max).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RtAct = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  /** Работа и быт: ключ, название, подсказка, коэффициент к обмену веществ. */
  const LIFE = [
    ['sit', 'Сидячая', 'офис, учёба, за рулём', 1.2],
    ['feet', 'На ногах', 'продавец, повар, учитель, дом и дети', 1.375],
    ['labor', 'Физический труд', 'стройка, склад, поле', 1.55],
  ];
  /** Виды спорта: ключ, название, MET спокойно, MET интенсивно, как назвать темп, обычные минуты и раз в неделю. */
  const SPORTS = [
    ['walk', 'Ходьба', 3.5, 4.8, 'прогулочный шаг', 'быстрый шаг', 30, 5],
    ['swim', 'Плавание', 6.0, 8.3, 'спокойно', 'в хорошем темпе', 45, 2],
    ['run', 'Бег', 7.0, 9.8, 'трусцой', 'быстро', 30, 3],
    ['bike', 'Велосипед', 5.8, 8.0, 'спокойно', 'быстро', 45, 3],
    ['gym', 'Силовые в зале', 3.5, 6.0, 'с отдыхом', 'интенсивно', 60, 3],
    ['fit', 'Фитнес и HIIT', 5.0, 8.0, 'групповые занятия', 'HIIT, кроссфит', 45, 3],
    ['yoga', 'Йога, пилатес', 2.5, 4.0, 'спокойно', 'силовая йога', 60, 2],
    ['football', 'Футбол', 7.0, 10.0, 'с друзьями', 'на результат', 90, 2],
    ['volley', 'Волейбол', 3.0, 6.0, 'с друзьями', 'на результат', 60, 2],
    ['basket', 'Баскетбол', 6.0, 8.0, 'броски, разминка', 'игра', 60, 2],
    ['tennis', 'Теннис', 5.0, 8.0, 'парный', 'одиночный', 60, 2],
    ['wrestle', 'Борьба, кураш', 6.0, 10.3, 'техника', 'спарринги', 90, 3],
    ['box', 'Бокс, единоборства', 5.5, 7.8, 'мешок, техника', 'спарринги', 60, 3],
    ['dance', 'Танцы', 5.0, 7.3, 'спокойно', 'зумба, интенсивно', 60, 2],
  ];
  const LIFE_K = Object.fromEntries(LIFE.map((x) => [x[0], x[3]]));
  const LIFE_T = { sit: 'сидячая работа', feet: 'работа на ногах', labor: 'физический труд' };
  const SP = new Map(SPORTS.map((x) => [x[0], { k: x[0], name: x[1], met: [x[2], x[3]], pace: [x[4], x[5]], min: x[6], times: x[7] }]));
  const MINS = [15, 20, 30, 45, 60, 75, 90, 120, 150, 180];
  const TIMES = Array.from({ length: 14 }, (_, i) => i + 1);
  const MAX = SPORTS.length;

  /** Список занятий из чего угодно (JSON-строка, массив): только известные виды, без повторов, раз в неделю 1–14, минут 10–300. */
  function clean(v) {
    let a = v;
    if (typeof a === 'string') { try { a = a ? JSON.parse(a) : []; } catch (_) { a = []; } }
    if (!Array.isArray(a)) return [];
    const seen = new Set(), out = [];
    for (const x of a) {
      const d = x && SP.get(String(x.k));
      if (!d || seen.has(d.k)) continue;
      const n = Math.round(+x.n), min = Math.round(+x.min);
      if (!(n >= 1 && n <= 14) || !(min >= 10 && min <= 300)) continue;
      seen.add(d.k); out.push({ k: d.k, n, min, hi: x.hi === true || x.hi === 1 || x.hi === '1' ? 1 : 0 });
    }
    return out.slice(0, MAX);
  }
  /** Ккал за одно занятие сверх покоя: (MET − 1) × вес × часы. */
  function session(s, kg) {
    const d = s && SP.get(s.k);
    return d && kg > 0 ? (d.met[s.hi ? 1 : 0] - 1) * kg * s.min / 60 : 0;
  }
  /** Спорт в среднем за день: всё за неделю / 7. */
  const perWeek = (list, kg) => clean(list).reduce((a, s) => a + session(s, kg) * s.n, 0);
  const perDay = (list, kg) => perWeek(list, kg) / 7;
  /** Расход за день по новой анкете: null — не выбрана «работа и быт». */
  function tdee(bmr, life, list, kg) {
    const k = LIFE_K[life];
    if (!k || !(bmr > 0)) return null;
    const base = bmr * k, sport = perDay(list, kg), week = perWeek(list, kg);
    return { k, base, sport, week, tdee: base + sport, pal: (base + sport) / bmr };
  }
  /** Один уровень «как раньше» (min…max) по итоговому коэффициенту — для мест, где нужен уровень: направление «Спорт», старые записи. */
  const level = (pal) => (pal < 1.3 ? 'min' : pal < 1.46 ? 'low' : pal < 1.64 ? 'mid' : pal < 1.81 ? 'high' : 'max');
  /** Обмен веществ по Миффлину — Сан Жеору. */
  const bmrOf = (sex, age, h, kg) => 10 * kg + 6.25 * h - 5 * age + (sex === 'm' ? 5 : -161);

  /** Кусочки подписи «сидячая работа · плавание 2 × 45 мин»: [[текст, число-подпись]] — каждый переводится отдельно. */
  function parts(life, list) {
    const out = [];
    if (LIFE_T[life]) out.push([LIFE_T[life], '']);
    for (const s of clean(list)) out.push([SP.get(s.k).name, `${s.n} × ${s.min} мин`]);
    return out;
  }
  const nf = (n) => String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  /** Как посчитан расход — строки для объяснения нормы (сайт, кабинет, трекер, карточка клиента). */
  function explain(bmr, t) {
    if (!t) return [];
    const lw = { 1.2: 'сидячая работа', 1.375: 'работа на ногах', 1.55: 'физический труд' }[t.k];
    const out = [`Обмен веществ ${nf(bmr)} ккал × ${String(t.k).replace('.', ',')} — ${lw}: ${nf(t.base)} ккал.`];
    if (t.sport >= 1) out.push(`Спорт и прогулки — в среднем +${nf(t.sport)} ккал в день (${nf(t.week)} ккал за неделю).`);
    return out;
  }

  /** Анкета из параметров адреса (сайт без скрипта, /api/site/pick): life=sit&sp=walk&sp=swim&sp_n_walk=5&sp_m_walk=30&sp_t_walk=1. */
  function fromQuery(q, getAll) {
    const ks = getAll ? getAll('sp') : [].concat(q.sp || []);
    const sports = clean(ks.map(String).map((k) => {
      const d = SP.get(k);
      return d && { k, n: +q[`sp_n_${k}`] || d.times, min: +q[`sp_m_${k}`] || d.min, hi: q[`sp_t_${k}`] === '1' ? 1 : 0 };
    }).filter(Boolean));
    return { life: LIFE_K[q.life] ? q.life : '', sports };
  }

  // ================= разметка и поведение (браузер) =================
  const escD = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  /** Блок «Активность» для формы. flavor: 'app' — программа сотрудников и кабинет (кнопки .seg .btn), 'site' — сайт.
      T переводит текст (на сайте — на сервере; в программе и кабинете текст переводит i18n.js на странице). */
  function html(o) {
    const { life = '', sports = [], flavor = 'app', T = (x) => x } = o || {};
    const t = (x) => escD(T(x));
    const list = clean(sports), on = new Map(list.map((s) => [s.k, s]));
    const lifeSeg = flavor === 'site'
      ? `<div class="seg ax-life" role="radiogroup" aria-label="${t('Работа и быт')}">${LIFE.map(([v, n, h]) => `<label><input type="radio" name="life" value="${v}"${v === life ? ' checked' : ''}><span class="t">${t(n)}</span><span class="h">${t(h)}</span></label>`).join('')}</div>`
      : `<div class="seg wraps ax-life" role="radiogroup" aria-label="${t('Работа и быт')}">${LIFE.map(([v, n, h]) => `<label class="btn${v === life ? ' on' : ''}"><input type="radio" class="vh" name="life" value="${v}"${v === life ? ' checked' : ''}><span>${t(n)}</span><span class="hint">${t(h)}</span></label>`).join('')}</div>`;
    const chip = (d) => `<label class="ax-chip"><input type="checkbox" name="sp" value="${d[0]}"${on.has(d[0]) ? ' checked' : ''}><span>${t(d[1])}</span></label>`;
    const row = (d) => {
      const k = d[0], s = on.get(k) || { n: d[7], min: d[6], hi: 0 }, off = on.has(k) ? '' : ' disabled';
      return `<div class="ax-row" data-sp="${k}"${on.has(k) ? '' : ' hidden'}>
        <div class="ax-rh"><b>${t(d[1])}</b><span class="ax-kc" data-sp-kc></span></div>
        <label class="ax-f">${t('Раз в неделю')}<select name="sp_n_${k}"${off}>${TIMES.map((n) => `<option value="${n}"${n === s.n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="ax-f">${t('Минут за раз')}<select name="sp_m_${k}"${off}>${[...new Set([...MINS, s.min])].sort((a, b) => a - b).map((m) => `<option value="${m}"${m === s.min ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
        <label class="ax-f">${t('Темп')}<select name="sp_t_${k}"${off}><option value="0">${t(d[4])}</option><option value="1"${s.hi ? ' selected' : ''}>${t(d[5])}</option></select></label>
      </div>`;
    };
    // шаблоны подсказок с числом: переводим с образцом 777 и ставим на его место {1} (переводчик сам меняет числа и слова вокруг)
    const tn = (x) => escD(String(T(x.replace('{1}', '777'))).replace('777', '{1}'));
    return `<div class="ax" data-ax data-t-kc="${tn('≈ {1} ккал за раз')}" data-t-sum="${tn('Спорт и прогулки добавляют ≈ {1} ккал в день')}">
      <div class="ax-g"><span class="ax-l">${t('Работа и быт')}</span>${lifeSeg}</div>
      <div class="ax-g"><span class="ax-l">${t('Спорт и прогулки')}</span><span class="ax-h">${t('Отметьте всё, чем занимаетесь регулярно, — посчитаем расход каждого занятия. Ходьбу по работе не отмечайте: она уже учтена выше.')}</span>
        <div class="ax-chips" role="group" aria-label="${t('Спорт и прогулки')}">${SPORTS.map(chip).join('')}</div>
        <div class="ax-rows">${SPORTS.map(row).join('')}</div>
        <p class="ax-sum" data-ax-sum hidden></p>
      </div>
    </div>`;
  }
  /** Ответы из формы: { life, sports }. */
  function read(root) {
    const el = root && root.querySelector('input[name="life"]:checked');
    const sports = root ? [...root.querySelectorAll('input[name="sp"]:checked')].map((c) => {
      const k = c.value, d = SP.get(k), v = (p) => { const s = root.querySelector(`[name="sp_${p}_${k}"]`); return s ? s.value : ''; };
      return d && { k, n: +v('n') || d.times, min: +v('m') || d.min, hi: v('t') === '1' ? 1 : 0 };
    }).filter(Boolean) : [];
    return { life: el ? el.value : '', sports: clean(sports) };
  }
  /** Оживить блок: отмеченный вид — показать его строку; при вводе — сколько ккал занятие и спорт за день.
      kgOf — откуда взять вес (поле формы); без веса считать нечего — подсказки пустые. */
  function bind(root, kgOf) {
    const ax = root && (root.matches && root.matches('[data-ax]') ? root : root.querySelector('[data-ax]'));
    if (!ax || ax.dataset.axOn) return;
    ax.dataset.axOn = '1';
    const tpl = (s, v) => s.replace('{1}', nf(v));
    const upd = () => {
      const kg = +String(kgOf ? kgOf() || '' : '').trim().replace(',', '.') || 0, ok = kg >= 30 && kg <= 300;
      const { sports } = read(ax);
      ax.querySelectorAll('.ax-row').forEach((r) => {
        const s = sports.find((x) => x.k === r.dataset.sp), el = r.querySelector('[data-sp-kc]');
        if (el) el.textContent = s && ok ? tpl(ax.dataset.tKc || '≈ {1} ккал за раз', session(s, kg)) : '';
      });
      const day = ok ? perDay(sports, kg) : 0, sum = ax.querySelector('[data-ax-sum]');
      if (sum) { sum.hidden = !(day >= 1); sum.textContent = day >= 1 ? tpl(ax.dataset.tSum || 'Спорт и прогулки добавляют ≈ {1} ккал в день', day) : ''; }
    };
    ax.addEventListener('change', (e) => {
      const c = e.target.closest('input[name="sp"]');
      if (c) {
        const r = ax.querySelector(`.ax-row[data-sp="${c.value}"]`);
        if (r) { r.hidden = !c.checked; r.querySelectorAll('select').forEach((s) => { s.disabled = !c.checked; }); }
      }
      upd();
    });
    const form = ax.closest('form');
    if (form) form.addEventListener('input', (e) => { if (e.target.name === 'weight_kg') upd(); });
    upd();
  }

  return { LIFE, LIFE_K, SPORTS, SP, MINS, TIMES, clean, session, perDay, perWeek, tdee, level, bmrOf, parts, explain, fromQuery, html, read, bind };
});
