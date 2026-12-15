/* Ritmo: фитнес-трекер в кабинете клиента — экраны вкладки «Трекер» (Обзор, Питание, Тело, Тренировки, Упражнения)
   и знакомство. Данные — /api/my/fit (server/fit.js); база продуктов, упражнения, прогрессия — public/fitdata.js (RtFit).
   Подключается из public/my.js: RtFitUI(помощники кабинета). Тексты — по-русски, перевод делает public/i18n.js;
   названия продуктов, упражнений и забавных фактов берутся из базы на языке кабинета (помечены data-raw). */
(function (root) {
  'use strict';
  root.RtFitUI = function (h) {
    const { S, $, $$, esc, ic, api, toast, sheet, closeSheet, nf, kgf, fds, fdl, addD, wd, WD, NB, I18 } = h;
    const R = root.RtFit;
    const MEALS = ['Завтрак', 'Перекус', 'Обед', 'Полдник', 'Ужин', 'Другое'];
    const SRC_N = { label: 'этикетка', menu: 'меню', scale: 'взвешено', est: 'на глаз' };
    const g0 = (v) => String(Math.round(+v || 0));
    const g1 = (v) => String(Math.round((+v || 0) * 10) / 10).replace('.', ',');
    const kg1 = (v) => kgf(+v || 0);
    const num = (v) => { const x = Number(String(v ?? '').replace(',', '.').trim()); return String(v ?? '').trim() && Number.isFinite(x) ? x : null; };
    const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round(a / b * 100))) : 0);
    const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const qs = () => (S.cid ? '?cid=' + encodeURIComponent(S.cid) : '');
    const withCid = (b) => ({ cid: S.cid, ...b });

    /* ---------- названия на языке кабинета ---------- */
    const loc = (x) => { const l = I18.lang; return l === 'uz' ? x.uz : l === 'uzc' ? (I18.toCyr ? I18.toCyr(x.uz) : x.uz) : l === 'en' ? x.en : x.ru; };
    const rawS = (s) => `<span data-raw>${esc(s)}</span>`;
    const foodName = (e) => { const fd = e.food_id && R.FOOD.get(e.food_id); return fd ? loc(fd) : e.name; };
    const exName = (ex) => { const x = R.EX.get(ex); return x ? loc(x) : ex; };
    const unitOf = (fd) => (R.LIQUID.has(fd.unit) ? 'мл' : 'г');
    const fold = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[‘’ʻʼ'`]/g, '').replace(/\s+/g, ' ').trim();
    const hay = new Map(R.FOODS.map((x) => [x.id, fold([x.ru, x.uz, x.en, I18.toCyr ? I18.toCyr(x.uz) : ''].join(' | '))]));

    /* ---------- данные ---------- */
    let loading = false;
    async function load() {
      if (loading) return; loading = true;
      try { S.f = await api('GET', '/api/my/fit' + qs()); S.fdays = {}; } catch (e) { if (e.status === 401) { loading = false; return h.relogin(); } S.f = { error: e.message }; }
      loading = false;
      if (TABS_F.has(S.tab)) h.redraw();
    }
    const reset = () => { S.f = null; S.fdays = {}; };
    /** Экраны трекера: им нужны данные /api/my/fit. */
    const TABS_F = new Set(['home', 'food', 'train', 'body']);
    const T = () => S.f.today;
    /** Еда за день: свои записи и рацион Ritmo (последние 28 дней пришли сразу, старше — по запросу). */
    function dayData(d) {
      const f = S.f, from = addD(T(), -27);
      if (d >= from) return { food: f.food.filter((x) => x.date === d), ritmo: f.ritmo[d] || [] };
      if (S.fdays[d]) return S.fdays[d];
      api('GET', `/api/my/fit/day${qs() ? qs() + '&' : '?'}date=${d}`).then((r) => { S.fdays[d] = { food: r.food, ritmo: r.ritmo }; if (S.tab === 'food' && S.fd === d) h.redraw(); }).catch((e) => toast(e.message));
      return null;
    }
    function totalOf(dd) {
      const t = { kcal: 0, p: 0, f: 0, c: 0, n: 0 };
      for (const x of dd.food) { t.kcal += x.kcal; t.p += x.p; t.f += x.f; t.c += x.c; t.n++; }
      for (const m of dd.ritmo) { if (!m.part) continue; t.kcal += m.kcal * m.part; t.p += m.p * m.part; t.f += m.f * m.part; t.c += m.c * m.part; t.n++; }
      const r1 = (v) => Math.round(v * 10) / 10; // как итоги дня на сервере — чтобы «осталось» совпадало с сообщением после записи
      return { kcal: Math.round(t.kcal), p: r1(t.p), f: r1(t.f), c: r1(t.c), n: t.n };
    }
    /** Сколько осталось до нормы — одной фразой (как отвечает коуч после каждой записи). */
    function leftTxt(t, n) {
      if (!n) return '';
      const kl = Math.round(n.kcal - t.kcal), pl = Math.round(n.protein[0] - t.p);
      if (kl > 0 && pl > 0) return `Осталось ${nf(kl)} ккал и ${pl} г белка`;
      if (kl > 0) return `Белок добран. Осталось ${nf(kl)} ккал`;
      return `Норма калорий набрана${kl < -50 ? ` — сверху ${nf(-kl)} ккал` : ''}${pl > 0 ? `. Белка не хватает ${pl} г` : ''}`;
    }
    const paint = (el = document) => { for (const x of $$('[data-w]', el)) x.style.width = Math.max(0, Math.min(100, +x.dataset.w || 0)) + '%'; };

    /* ================= экраны: Главная, Питание, Тренировки, Вес и замеры ================= */
    const WDF = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
    const DOW = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
    const ON_DAY = ['в понедельник', 'во вторник', 'в среду', 'в четверг', 'в пятницу', 'в субботу', 'в воскресенье'];
    const isoWd = (d) => ((wd(d) + 6) % 7) + 1; // 1 — понедельник … 7 — воскресенье
    /** Общая обёртка: загрузка, ошибка, анкета «Мои данные» (открывается поверх любого экрана), полоска идущей тренировки. */
    function shell(fn) {
      if (!S.f) { load(); return '<div class="empty">Загружаю…</div>'; }
      if (S.f.error) return `<div class="empty"><p>${esc(S.f.error)}</p><button class="btn pri" type="button" data-act="f-reload">Повторить</button></div>`;
      if (S.fedit) return vIntro();
      const live = S.f.live && S.tab !== 'train' && S.tab !== 'home' ? `<button class="livebar" type="button" data-tab="train">${ic('fit', 's')}<span class="sp">Идёт тренировка</span><b id="wtimer2">${mmss(Math.max(0, (Date.now() - Date.parse(S.f.live.started_at)) / 1000))}</b></button>` : '';
      return live + fn();
    }
    const needIntro = () => (S.f.profile.done ? '' : `<section class="tile lime"><div class="lbl">${ic('check')} Норма калорий и белка</div>
      <p>Ответьте на несколько вопросов — посчитаем, сколько вам есть, и трекер начнёт считать за вас.</p><button class="btn pri" type="button" data-act="f-edit-profile">Посчитать мою норму</button></section>`);
    const home = () => shell(vHome);
    const food = () => shell(() => `<div class="mhead"><h1>Питание</h1></div>${needIntro()}${vFood()}${vStats()}`);
    const train = () => shell(vTrain);
    const body = () => shell(() => `<div class="mhead brow"><button class="iconbtn sm" type="button" data-tab="home" aria-label="На главную">${ic('left')}</button><h1>Вес и замеры</h1></div>${vBody()}`);

    /* ---------- знакомство ---------- */
    const GOAL_O = [['lose', 'Похудеть'], ['keep', 'Держать вес'], ['gain', 'Набрать массу']];
    const seg = (name, opts, cur, cls = '') => `<div class="seg ${cls}" role="radiogroup">${opts.map(([v, n]) => `<label class="btn"><input type="radio" class="vh" name="${name}" value="${v}"${v === cur ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>`;
    /** Дни недели галочками: «2,4,6». */
    const daysPick = (cur) => `<div class="seg days" role="group" aria-label="Дни тренировок">${DOW.map((n, i) => `<label class="btn"><input type="checkbox" class="vh" name="train_days" value="${i + 1}"${cur.includes(i + 1) ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>`;
    const DAYS_HINT = { '1-2': 'Отметьте 2 дня', '3-4': 'Отметьте 3–4 дня', '5+': 'Отметьте 5 дней' };
    function vIntro() {
      const p = S.f.profile, b = S.f.body[S.f.body.length - 1] || {}, done = p.done;
      const inp = (name, label, val, more = '') => `<label class="f">${label}<input name="${name}" inputmode="decimal" maxlength="5" value="${esc(val ?? '')}"${more}></label>`;
      return `<div class="mhead"><h1>${done ? 'Мои данные' : 'Давайте познакомимся'}</h1><p class="mute">${done ? 'Поменяли вес, цель или режим — пересчитаем норму.' : 'Ответьте на несколько вопросов — посчитаем вашу норму калорий и белка. Дальше трекер будет считать за вас.'}</p></div>
      <section class="card"><form class="form fform" data-form="f-profile" novalidate>
        <div class="f wide">Пол${seg('sex', [['f', 'Женщина'], ['m', 'Мужчина']], p.sex)}</div>
        <label class="f">Возраст, лет<input name="age" inputmode="numeric" maxlength="3" value="${esc(p.age ?? '')}"></label>
        <label class="f">Рост, см<input name="height_cm" inputmode="numeric" maxlength="3" value="${esc(p.height_cm ?? '')}"></label>
        ${inp('weight_kg', 'Вес натощак, кг', p.weight_kg ? kg1(p.weight_kg) : '')}
        <div class="f wide">Цель${seg('goal', GOAL_O, p.goal)}</div>
        ${inp('target_kg', 'Желаемый вес, кг', p.target_kg ? kg1(p.target_kg) : '', ' placeholder="необязательно"')}
        <p class="hint wide">Сколько хотите весить. От этого веса считаем белок: 1,8–2 г на килограмм.</p>
        <div class="f wide">Сколько шагов в день${seg('steps', R.STEPS, p.steps, 'wraps')}</div>
        <div class="f wide">Тренировки в неделю${seg('train_week', R.TRAIN, p.train_week, 'wraps')}</div>
        <div class="f wide tdays">В какие дни удобно тренироваться${daysPick(p.train_days || [])}<span class="hint">${DAYS_HINT[p.train_week] || 'Между тренировками лучше оставлять день отдыха.'}</span></div>
        ${done ? '' : `<div class="f wide"><b class="fsub">Обхваты, см</b><span class="hint">Необязательно, но так виден прогресс, даже когда вес стоит.</span></div>
        ${inp('waist', 'Талия (по пупку)', b.waist ? kg1(b.waist) : '')}${inp('chest', 'Грудь', b.chest ? kg1(b.chest) : '')}${inp('hip', 'Бедро', b.hip ? kg1(b.hip) : '')}${inp('biceps', 'Бицепс', b.biceps ? kg1(b.biceps) : '')}`}
        <label class="f wide">Что обычно едите<input name="usual_food" maxlength="400" placeholder="Например: плов, лагман, самса, чай с сахаром" value="${esc(p.usual_food || '')}"></label>
        <label class="f wide">Аллергии и запреты<input name="allergy" maxlength="200" placeholder="Например: орехи, лактоза" value="${esc(p.allergy || '')}"></label>
        <p class="hint wide">Расчёт ориентировочный (формула Миффлина — Сан Жеора) и не заменяет совет врача.</p>
        <p class="err wide" hidden></p>
        <div class="wide row"><button class="btn pri" type="submit">${done ? 'Сохранить и пересчитать' : 'Посчитать мою норму'}</button>${done || S.d.subs.length ? '<button class="btn ghost" type="button" data-act="f-noedit">Отмена</button>' : ''}</div>
      </form></section>`;
    }
    function normSheet(n) {
      sheet(`<div class="sh"><div><h2 id="sh-title">Ваша норма</h2><div class="sub">Трекер будет сравнивать с ней каждый день</div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <div class="normbig mt"><div><b>${nf(n.kcal)}</b><span>ккал в день</span></div><div><b>${n.protein[0]}–${n.protein[1]}</b><span>г белка</span></div></div>
        <ul class="small whys">${n.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>${(n.warn || []).map((w) => `<p class="warnbox small mt">${esc(w)}</p>`).join('')}
        <div class="row mt"><button class="btn pri" type="button" data-act="close">Понятно</button><button class="btn ghost" type="button" data-act="f-edit-profile">Изменить данные</button></div>`);
    }

    /* ---------- главная ---------- */
    const greet = () => { const h = new Date().getHours(); return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'; };
    function vHome() {
      const f = S.f, Td = T();
      return `<div class="mhead hhead"><p class="mute">${WDF[wd(Td)]}, ${esc(fdl(Td))}</p><h1>${greet()}, <span data-raw>${esc(f.profile.name || '')}</span>!</h1></div>
        ${dayCard()}${f.profile.done ? ringsCard() : needIntro()}${weightCard()}${subCard()}${weekCard()}${remCard()}`;
    }
    /** Какой сегодня день: тренировка (по выбранным дням), выходной, тренировка уже сделана или идёт. */
    function dayCard() {
      const f = S.f, p = f.profile, Td = T(), days = p.train_days || [];
      if (f.live) return `<section class="tile deep day"><div class="lbl">${ic('fit')} Идёт тренировка</div><div class="big m">${f.live.sets.length} подх.</div>
        <button class="btn pri light" type="button" data-tab="train">Продолжить</button></section>`;
      const done = f.workouts.find((w) => w.date === Td);
      if (done) return `<section class="tile green day"><div class="lbl">${ic('check')} Тренировка сделана</div><div class="big m">${nf(done.volume || 0)}<small> кг</small></div>
        <div class="sub">${done.minutes || 0} мин · ${done.sets.length} подх.</div><p>Отличная работа! Теперь отдых и белок — так мышцы восстанавливаются и растут.</p></section>`;
      if (!p.done || !p.train_week || p.train_week === '0') return '';
      if (!days.length) return `<section class="card day"><h2>В какие дни удобно тренироваться?</h2><p class="small mute">${DAYS_HINT[p.train_week] || ''}. Каждый день подскажем, тренировка сегодня или отдых.</p>
        <form class="stack" data-form="f-days" novalidate>${daysPick([])}<p class="err" hidden></p><button class="btn pri" type="submit">Сохранить</button></form></section>`;
      const today = isoWd(Td), nextIn = [1, 2, 3, 4, 5, 6, 7].find((k) => days.includes(((today - 1 + k) % 7) + 1));
      const nextTxt = nextIn === 1 ? 'завтра' : ON_DAY[((today - 1 + nextIn) % 7)];
      if (days.includes(today)) return `<section class="tile deep day"><div class="lbl">${ic('fit')} Сегодня тренировка</div><div class="big m">Тренировочный день</div>
        <p>Разминка 5–10 минут, потом основные упражнения. Перед каждым покажем прошлый результат и цель на сегодня.</p>
        <div class="row"><button class="btn pri light" type="button" data-act="f-wstart">Начать тренировку</button><button class="btn ghost light sm" type="button" data-act="f-daysedit">Дни: ${days.map((d) => DOW[d - 1]).join(', ')}</button></div></section>`;
      const tips = ['Мышцы растут, пока вы отдыхаете. Сон 7–9 часов — лучший помощник.', 'Лёгкая прогулка 30–40 минут ускорит восстановление.', 'Пейте воду: около 30 мл на килограмм веса в день.', 'Растяжка 10 минут вечером снимет напряжение после тренировок.'];
      return `<section class="tile lime day"><div class="lbl">${ic('check')} Сегодня выходной</div><div class="big m">Хорошо отдохни</div>
        <p>${tips[+Td.slice(8) % tips.length]}</p><p class="small">Следующая тренировка — ${nextTxt}.</p>${f.norm ? `<p class="small">Белок всё равно добираем: ${f.norm.protein[0]} г.</p>` : ''}
        <button class="btn ghost sm" type="button" data-act="f-daysedit">Дни: ${days.map((d) => DOW[d - 1]).join(', ')}</button></section>`;
    }
    /** Кольцо прогресса: доля от цели; больше цели — янтарное (для калорий). */
    function ring(v, goal, cls, big, small) {
      const C = 2 * Math.PI * 42, part = goal > 0 ? Math.min(1, v / goal) : 0;
      return `<div class="ring ${cls}${cls === 'kc' && v > goal * 1.1 ? ' over' : ''}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="bg" cx="50" cy="50" r="42"/>
        ${part > 0 ? `<circle class="fg" cx="50" cy="50" r="42" stroke-dasharray="${(C * part).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 50 50)"/>` : ''}</svg><div class="rv"><b>${big}</b><span>${small}</span></div></div>`;
    }
    /** Сводка дня: лимит калорий и цель белка, сколько осталось. */
    function ringsCard() {
      const f = S.f, n = f.norm, t = totalOf(dayData(T()) || { food: [], ritmo: [] });
      if (!n) return '';
      return `<section class="card rings-card"><div class="row"><h2 class="sp">Сегодня</h2><button class="btn ghost sm" type="button" data-act="f-norm">Норма</button></div>
        <div class="rings">${ring(t.kcal, n.kcal, 'kc', nf(t.kcal), `из ${nf(n.kcal)} ккал`)}${ring(t.p, n.protein[0], 'pr', g0(t.p), `из ${n.protein[0]} г белка`)}</div>
        <p class="left">${esc(leftTxt(t, n))}</p>
        <button class="btn pri block" type="button" data-tab="food">${ic('plus', 's')} Записать еду</button></section>`;
    }
    /** Вес: последний, изменение к прошлой неделе и запись сегодняшнего прямо здесь. */
    function weightCard() {
      const ws = S.f.weights, last = ws[ws.length - 1], Td = T(), today = ws.find((w) => w.date === Td), wk = S.f.week, lw = S.f.lastWeek;
      const dw = wk.weight !== null && lw.weight !== null ? wk.weight - lw.weight : null;
      return `<section class="card wcard"><div class="row"><h2 class="sp">Вес</h2><button class="btn ghost sm" type="button" data-tab="body">Все замеры ${ic('right', 's')}</button></div>
        <div class="wnow">${last ? `<b>${kg1(last.kg)}</b><span>кг · ${esc(dayLbl(last.date).toLowerCase())}</span>` : '<span>Запишите вес — покажем, как он меняется по неделям.</span>'}${dw !== null ? `<em class="${dw < 0 ? 'down' : dw > 0 ? 'up' : ''}">${dw < 0 ? '−' : '+'}${kg1(Math.abs(dw))} кг за неделю</em>` : ''}</div>
        <form class="wq" data-form="f-wquick" novalidate><input name="kg" inputmode="decimal" maxlength="5" placeholder="${today ? kg1(today.kg) : 'Вес сегодня, кг'}" aria-label="Вес сегодня, кг"><button class="btn pri" type="submit">${today ? 'Обновить' : 'Записать'}</button></form>
        <p class="err" hidden></p><p class="hint">Утром натощак, после туалета. Смотрим тренд за неделю, а не скачки за день.</p></section>`;
    }
    /** Подписка Ritmo — коротко: сколько дней осталось и когда привезём; без подписки — предложение. */
    function subCard() {
      const live = (S.d.subs || []).filter((s) => s.status === 'on' || s.status === 'soon').sort((a, b) => a.first.localeCompare(b.first)), cur = live[0];
      if (!cur) return `<section class="tile lime fpromo"><div class="lbl">${ic('check')} Питание Ritmo</div><div class="big s">Трекер посчитает всё сам</div>
          <p class="small">Готовый рацион на день под вашу норму: калории, белки, жиры и углеводы каждого блюда сразу в дневнике — записывать ничего не нужно.</p>
          <button class="btn pri" type="button" data-tab="buy">Выбрать рацион</button></section>`;
      const nx = cur.next, ev = nx && (nx.eve === T() ? 'сегодня вечером' : nx.eve === addD(T(), 1) ? 'завтра вечером' : `${WD[wd(nx.eve)]}, ${fdl(nx.eve)}`);
      return `<section class="card subc"><div class="row"><span class="sp"><span class="small mute">Подписка</span><br><b>${esc(cur.name)}</b></span><button class="iconbtn sm" type="button" data-tab="sub" aria-label="Подписка">${ic('right')}</button></div>
        <div class="subkv"><div><b>${cur.left}</b><span>${h.plural(cur.left, 'день питания впереди', 'дня питания впереди', 'дней питания впереди')}</span></div>${ev ? `<div><b>${esc(ev)}</b><span>Привозим с 19:00 до 22:00</span></div>` : ''}</div></section>`;
    }
    function weekCard() {
      const f = S.f, n = f.norm, wk = f.week, lw = f.lastWeek;
      if (!wk.logged && !wk.workouts && wk.weight === null) return '';
      const dw = wk.weight !== null && lw.weight !== null ? wk.weight - lw.weight : null;
      return `<section class="card"><h2>Эта неделя</h2><p class="small mute">${esc(fds(wk.from))} — ${esc(fds(wk.to))}</p>
        <div class="kv">
          <div><span>Калории в среднем</span><b>${wk.kcal === null ? '—' : nf(wk.kcal)}</b>${n && wk.kcal !== null ? `<small>норма ${nf(n.kcal)}</small>` : ''}</div>
          <div><span>Белок в среднем</span><b>${wk.p === null ? '—' : `${wk.p} г`}</b>${n && wk.p !== null ? `<small>норма ${n.protein[0]} г</small>` : ''}</div>
          <div><span>Дней в цели</span><b>${wk.inTarget === null ? '—' : `${wk.inTarget} из ${wk.logged}`}</b><small>калории ±10% и белок</small></div>
          <div><span>Вес в среднем</span><b>${wk.weight === null ? '—' : `${kg1(wk.weight)} кг`}</b>${dw !== null ? `<small class="${dw < 0 ? 'down' : dw > 0 ? 'up' : ''}">${dw < 0 ? '−' : '+'}${kg1(Math.abs(dw))} к прошлой неделе</small>` : ''}</div>
          <div><span>Тренировок</span><b>${wk.workouts}</b>${wk.volume ? `<small>объём ${nf(wk.volume)} кг</small>` : ''}</div>
        </div></section>`;
    }
    function remCard() {
      const f = S.f, pushOn = S.d.push && S.d.push.n > 0;
      if (!f.profile.done) return '';
      return `<section class="card"><div class="row"><b class="sp">Напоминания ${f.profile.remind ? 'включены' : 'выключены'}</b><button class="btn sm" type="button" data-act="f-remind">${f.profile.remind ? 'Выключить' : 'Включить'}</button></div>
          <p class="small mute">В обед — план дня, вечером — добран ли белок, в воскресенье — итоги недели.${f.profile.remind && !pushOn ? ' Чтобы они приходили на телефон, включите уведомления в разделе Новости.' : ''}</p></section>`;
    }
    /** Графики калорий и белка за 14 дней — внизу «Питания». */
    function vStats() {
      const f = S.f, n = f.norm, days = f.days.slice(-14);
      if (!n || !days.some((d) => d.n)) return '';
      return `<section class="card"><h2>Калории за 14 дней</h2>${bars(days.map((d) => ({ d: d.d, v: d.kcal, n: d.n })), n.kcal, 'kcal')}
          <p class="legend3"><span class="ok">в норме ±10%</span><span class="over">больше</span><span class="low">меньше</span></p></section>
        <section class="card"><h2>Белок за 14 дней</h2>${bars(days.map((d) => ({ d: d.d, v: d.p, n: d.n })), n.protein[0], 'p')}</section>`;
    }
    /** Столбики за дни с линией нормы: калории (в норме ±10% — зелёный, больше — янтарный, меньше — светлый), белок (добран — зелёный). */
    function bars(days, target, kind) {
      const W = 340, H = 150, L = 6, Rr = 6, Tp = 14, B = 22, n = days.length, bw = (W - L - Rr) / n;
      const top = Math.max(target * 1.3, ...days.map((d) => d.v)) || 1, y = (v) => Tp + (1 - v / top) * (H - Tp - B);
      const cls = (v) => (!v ? '' : kind === 'p' ? (v >= target * 0.9 ? 'ok' : 'low') : Math.abs(v - target) <= target * 0.1 ? 'ok' : v > target ? 'over' : 'low');
      return `<svg class="fbars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${kind === 'p' ? 'Белок' : 'Калории'} по дням, норма ${nf(target)}">
        ${days.map((d, i) => { const x = L + i * bw + bw * 0.18, w = bw * 0.64; return d.v > 0 ? `<rect class="b ${cls(d.v)}" x="${x.toFixed(1)}" y="${y(d.v).toFixed(1)}" width="${w.toFixed(1)}" height="${(H - B - y(d.v)).toFixed(1)}" rx="3"><title>${fds(d.d)}: ${nf(d.v)}</title></rect>` : `<rect class="b none" x="${x.toFixed(1)}" y="${H - B - 2}" width="${w.toFixed(1)}" height="2"/>`; }).join('')}
        <line class="tl" x1="${L}" x2="${W - Rr}" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}"/><text class="tt" x="${W - Rr}" y="${(y(target) - 4).toFixed(1)}">${nf(target)}</text>
        ${days.map((d, i) => (i % 2 === (n - 1) % 2 ? `<text class="xl" x="${(L + i * bw + bw / 2).toFixed(1)}" y="${H - 6}">${+d.d.slice(8)}</text>` : '')).join('')}
      </svg>`;
    }
    /** Вес по дням и среднее за 7 дней — тренд важнее скачков воды и соли. */
    function wChart(ws) {
      const W = 340, H = 170, L = 38, Rr = 10, Tp = 12, B = 24;
      const t0 = Date.parse(ws[0].date), t1 = Date.parse(ws[ws.length - 1].date), span = Math.max(t1 - t0, 86400000);
      const avg = ws.map((w) => { const a = ws.filter((x) => x.date <= w.date && x.date > addD(w.date, -7)); return { date: w.date, kg: a.reduce((s, x) => s + x.kg, 0) / a.length }; });
      let lo = Math.min(...ws.map((w) => w.kg)), hi = Math.max(...ws.map((w) => w.kg)); const pad = Math.max(0.5, (2 - (hi - lo)) / 2); lo = Math.floor((lo - pad) * 2) / 2; hi = Math.ceil((hi + pad) * 2) / 2;
      const x = (d) => L + (Date.parse(d) - t0) / span * (W - L - Rr), y = (v) => Tp + (hi - v) / (hi - lo) * (H - Tp - B);
      const line = (a) => a.map((w, i) => `${i ? 'L' : 'M'}${x(w.date).toFixed(1)},${y(w.kg).toFixed(1)}`).join(' ');
      return `<svg class="wchart fw" viewBox="0 0 ${W} ${H}" role="img" aria-label="Вес с ${fdl(ws[0].date)} по ${fdl(ws[ws.length - 1].date)}">
        ${[lo, (lo + hi) / 2, hi].map((v) => `<line class="g" x1="${L}" x2="${W - Rr}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="yl" x="${L - 6}" y="${(y(v) + 4).toFixed(1)}">${kg1(v)}</text>`).join('')}
        <path class="raw" d="${line(ws)}"/><path class="ln" d="${line(avg)}"/>
        ${ws.map((w) => `<circle class="pt" cx="${x(w.date).toFixed(1)}" cy="${y(w.kg).toFixed(1)}" r="3"><title>${fdl(w.date)}: ${kg1(w.kg)} кг</title></circle>`).join('')}
        <text class="xl" x="${L}" y="${H - 6}">${fds(ws[0].date)}</text><text class="xl e" x="${W - Rr}" y="${H - 6}">${fds(ws[ws.length - 1].date)}</text>
      </svg>`;
    }

    /* ---------- питание ---------- */
    const dayLbl = (d) => (d === T() ? 'Сегодня' : d === addD(T(), -1) ? 'Вчера' : `${WD[wd(d)]}, ${fdl(d)}`);
    function vFood() {
      const d = S.fd && S.fd <= T() && S.fd >= addD(T(), -60) ? S.fd : (S.fd = T()), n = S.f.norm;
      const bar = `<div class="fdate"><button class="iconbtn sm" type="button" data-act="f-day" data-n="-1" aria-label="Предыдущий день"${d <= addD(T(), -60) ? ' disabled' : ''}>${ic('left')}</button>
        <b class="sp">${esc(dayLbl(d))}</b><button class="iconbtn sm" type="button" data-act="f-day" data-n="1" aria-label="Следующий день"${d >= T() ? ' disabled' : ''}>${ic('right')}</button></div>`;
      const dd = dayData(d);
      if (!dd) return `${bar}<div class="empty">Загружаю…</div>`;
      const t = totalOf(dd);
      const top = `<section class="card fsum"><div class="fsum-k"><b>${nf(t.kcal)}</b>${n ? `<span> из ${nf(n.kcal)} ккал</span>` : '<span> ккал</span>'}</div>
          ${n ? `<div class="bar"><i data-w="${pct(t.kcal, n.kcal)}"></i></div>` : ''}
          <div class="macros"><span>Б <b>${g0(t.p)}</b>${n ? ` / ${n.protein[0]}` : ''} г</span><span>Ж <b>${g0(t.f)}</b> г</span><span>У <b>${g0(t.c)}</b> г</span></div>
          ${n && d === T() ? `<p class="small">${esc(leftTxt(t, n))}</p>` : ''}</section>`;
      const meals = MEALS.map((m) => {
        const rs = dd.ritmo.filter((x) => x.meal === m), es = dd.food.filter((x) => x.meal === m);
        const kc = rs.reduce((a, x) => a + x.kcal * x.part, 0) + es.reduce((a, x) => a + x.kcal, 0);
        if (m === 'Другое' && !es.length) return `<button class="btn ghost sm addother" type="button" data-act="f-add" data-meal="${m}">${ic('plus', 's')} Другое: перекус вне плана, напиток</button>`;
        return `<section class="card fmeal"><div class="mh"><h3>${m}</h3>${kc ? `<span class="small mute">${nf(kc)} ккал</span>` : ''}</div>
          ${rs.length || es.length ? `<ul class="list fl">${rs.map((x) => ritmoRow(x, d)).join('')}${es.map(entryRow).join('')}</ul>` : ''}
          <button class="btn ghost sm" type="button" data-act="f-add" data-meal="${m}">${ic('plus', 's')} Добавить</button></section>`;
      }).join('');
      return `${bar}${top}${meals}<p class="hint">Точнее всего — этикетка или меню, потом вес на кухонных весах, потом оценка на глаз. Ошиблись — нажмите на запись и поправьте.</p>`;
    }
    const mac = (x, k = 1) => `Б ${g0(x.p * k)} · Ж ${g0(x.f * k)} · У ${g0(x.c * k)}`;
    function ritmoRow(x, d) {
      const part = (p, l) => `<button type="button" class="btn sm${x.part === p ? ' on' : ''}" data-act="f-part" data-date="${d}" data-meal="${esc(x.meal)}" data-p="${p}" aria-pressed="${x.part === p}">${l}</button>`;
      return `<li class="fe ritmo"><span class="sp"><span class="t">${esc(x.dish)}</span><br><span class="small mute"><span class="pill ok">${esc(x.plan)}</span> ${nf(x.kcal * x.part)} ккал · ${mac(x, x.part)}</span></span>
        <span class="seg parts" role="group" aria-label="Сколько съели">${part(1, 'Всё')}${part(0.5, '½')}${part(0, 'Не ел')}</span></li>`;
    }
    function entryRow(x) {
      const fd = x.food_id && R.FOOD.get(x.food_id);
      return `<li class="fe"><button type="button" class="feb" data-act="f-edit" data-id="${esc(x.id)}"><span class="sp"><span class="t">${rawS(foodName(x))}</span>${x.grams ? ` <span class="small mute">${nf(x.grams)} ${fd ? unitOf(fd) : 'г'}</span>` : ''}<br>
        <span class="small mute"><b>${nf(x.kcal)} ккал</b> · ${mac(x)} · ${SRC_N[x.src] || ''}</span></span>${ic('edit', 's')}</button></li>`;
    }

    /* ---------- добавить еду ---------- */
    function addSheet(meal) { S.fadd = { meal, tab: 'base', q: '', pick: null }; renderAdd(true); }
    function renderAdd(focus) {
      const A = S.fadd;
      const tabs = [['base', 'Из базы'], ['label', 'Этикетка'], ['port', 'Меню, на глаз']];
      const mealSel = `<label class="f">Приём пищи<select name="meal">${MEALS.map((m) => `<option value="${m}"${m === A.meal ? ' selected' : ''}>${m}</option>`).join('')}</select></label>`;
      let body = '';
      if (A.tab === 'base' && A.pick) body = baseForm(R.FOOD.get(A.pick), mealSel);
      else if (A.tab === 'base') body = `<label class="f fsrch"><span class="vh-t">Поиск</span><input type="search" name="fq" placeholder="Плов, творог, банан…" value="${esc(A.q)}" autocomplete="off" enterkeyhint="search"></label><div id="flist" class="flist">${foodList(A.q)}</div>`;
      else if (A.tab === 'label') body = `<form class="form fform" data-form="f-food" data-mode="label" novalidate>
          <label class="f wide">Название<input name="name" maxlength="80" placeholder="Например, йогурт греческий 2%" required></label>
          <div class="f wide"><b class="fsub">На 100 г — как на этикетке</b></div>
          <label class="f">Калории<input name="kcal" inputmode="decimal" maxlength="6"></label><label class="f">Белки, г<input name="p" inputmode="decimal" maxlength="5"></label>
          <label class="f">Жиры, г<input name="f" inputmode="decimal" maxlength="5"></label><label class="f">Углеводы, г<input name="c" inputmode="decimal" maxlength="5"></label>
          <label class="f">Съели, г<input name="grams" inputmode="decimal" maxlength="5"></label>${mealSel}
          <p class="fprev wide" id="fprev"></p><p class="err wide" hidden></p><button class="btn pri block wide" type="submit">Записать</button></form>`;
      else body = `<form class="form fform" data-form="f-food" data-mode="port" novalidate>
          <label class="f wide">Что съели<input name="name" maxlength="80" placeholder="Например, цезарь с курицей" required></label>
          <div class="f wide">Откуда цифры${seg('src', [['menu', 'Из меню кафе'], ['est', 'Оценка на глаз']], 'menu')}</div>
          <div class="f wide"><b class="fsub">На всю порцию</b></div>
          <label class="f">Калории<input name="kcal" inputmode="decimal" maxlength="6"></label><label class="f">Белки, г<input name="p" inputmode="decimal" maxlength="5"></label>
          <label class="f">Жиры, г<input name="f" inputmode="decimal" maxlength="5"></label><label class="f">Углеводы, г<input name="c" inputmode="decimal" maxlength="5"></label>
          ${mealSel}<p class="hint wide">В ресторане оценивайте честно, без занижения: масло и соусы добавляют 100–300 ккал. Сомневаетесь между 600 и 900 — пишите 900.</p>
          <p class="err wide" hidden></p><button class="btn pri block wide" type="submit">Записать</button></form>`;
      sheet(`<div class="sh"><div><h2 id="sh-title">Добавить еду</h2><div class="sub">${esc(dayLbl(S.fd || T()))} · ${esc(A.meal)}</div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <div class="seg ftabs mt" role="tablist">${tabs.map(([k, n]) => `<button type="button" role="tab" class="btn sm${A.tab === k ? ' on' : ''}" aria-selected="${A.tab === k}" data-act="f-atab" data-t="${k}">${n}</button>`).join('')}</div>
        <div class="mt">${body}</div>`);
      if (focus || A.tab !== 'base' || A.pick) { const i = $('#sh-body input[name=fq], #sh-body input[name=grams], #sh-body input[name=name]'); if (i) i.focus(); }
      preview();
    }
    /** Список продуктов: без запроса — недавние и вся база по разделам; с запросом — совпадения на любом из языков. */
    function foodList(q) {
      const item = (x) => `<li><button type="button" class="fi" data-act="f-pick" data-id="${x.id}"><span class="sp"><span class="t">${rawS(loc(x))}</span><br><span class="small mute">${nf(x.kcal)} ккал на 100 ${unitOf(x)} · ${R.UNITS[x.unit]} ≈ ${nf(x.portion)} ${unitOf(x)}</span></span>${ic('plus', 's')}</button></li>`;
      const fq = fold(q);
      if (fq) {
        const words = fq.split(' ');
        const hits = R.FOODS.filter((x) => words.every((w) => hay.get(x.id).includes(w))).sort((a, b) => (fold(loc(a)).startsWith(fq) ? 0 : 1) - (fold(loc(b)).startsWith(fq) ? 0 : 1)).slice(0, 40);
        return hits.length ? `<ul class="list fl">${hits.map(item).join('')}</ul>` : `<div class="empty small"><p>Не нашли такого в базе.</p><p>Запишите по этикетке или на глаз — вкладки выше.</p></div>`;
      }
      const rec = (S.f.recent || []).slice(0, 8);
      const recent = rec.length ? `<h3>Недавние</h3><ul class="list fl">${rec.map((x, i) => (x.food_id && R.FOOD.get(x.food_id) ? item(R.FOOD.get(x.food_id))
        : `<li><button type="button" class="fi" data-act="f-again" data-i="${i}"><span class="sp"><span class="t">${rawS(x.name)}</span><br><span class="small mute">${nf(x.kcal)} ккал · ${mac(x)} · записать ещё раз</span></span>${ic('plus', 's')}</button></li>`)).join('')}</ul>` : '';
      return recent + Object.entries(R.CATS).map(([k, n]) => `<h3>${n}</h3><ul class="list fl">${R.FOODS.filter((x) => x.cat === k).map(item).join('')}</ul>`).join('');
    }
    function baseForm(fd, mealSel) {
      const u = unitOf(fd), chip = (g, l) => `<button type="button" class="btn sm" data-act="f-g" data-g="${g}">${l ? `<b>${l}</b>` : ''}${nf(g)} ${u}</button>`;
      return `<form class="form fform" data-form="f-food" data-mode="base" novalidate><input type="hidden" name="food_id" value="${fd.id}">
        <div class="f wide"><b class="fpick">${rawS(loc(fd))}</b><span class="small mute">На 100 ${u}: ${nf(fd.kcal)} ккал · ${mac(fd)} · ${R.UNITS[fd.unit]} ≈ ${nf(fd.portion)} ${u}</span></div>
        <label class="f">Сколько, ${u}<input name="grams" inputmode="decimal" maxlength="5" value="${fd.portion}"></label>${mealSel}
        <div class="wide row gchips">${chip(Math.round(fd.portion / 2), '½')}${chip(fd.portion, '1')}${chip(fd.portion * 2, '2')}${fd.portion !== 100 ? chip(100, '') : ''}</div>
        <label class="chk wide"><input type="checkbox" name="scale" value="1"> Взвесил на кухонных весах</label>
        <p class="fprev wide" id="fprev"></p><p class="err wide" hidden></p>
        <div class="wide row"><button class="btn pri" type="submit">Записать</button><button class="btn ghost" type="button" data-act="f-unpick">Другой продукт</button></div></form>`;
    }
    /** Предпросмотр: сколько это калорий и белка, ещё до записи. */
    function preview() {
      const f = $('#sh-body form[data-form=f-food], #sh-body form[data-form=f-food-edit]'), el = $('#fprev'); if (!f || !el) return;
      const v = (k) => (f.elements[k] ? num(f.elements[k].value) : null);
      const mode = f.dataset.mode, g = v('grams');
      let x = null;
      if (mode === 'base') { const fd = R.FOOD.get(f.elements.food_id.value); if (fd && g) x = R.ofFood(fd, g); }
      else if (mode === 'label') { if (v('kcal') !== null && g) { const k = g / 100; x = { kcal: v('kcal') * k, p: (v('p') || 0) * k, f: (v('f') || 0) * k, c: (v('c') || 0) * k }; } }
      el.innerHTML = x ? `= <b>${nf(x.kcal)} ккал</b> · ${mac(x)}` : '';
    }
    function editSheet(id) {
      const x = S.f.food.find((e) => e.id === id) || Object.values(S.fdays).flatMap((d) => d.food).find((e) => e.id === id); if (!x) return;
      const fd = x.food_id && R.FOOD.get(x.food_id);
      const mealSel = `<label class="f">Приём пищи<select name="meal">${MEALS.map((m) => `<option value="${m}"${m === x.meal ? ' selected' : ''}>${m}</option>`).join('')}</select></label>`;
      const fields = fd ? `<input type="hidden" name="food_id" value="${fd.id}"><label class="f">Сколько, ${unitOf(fd)}<input name="grams" inputmode="decimal" maxlength="5" value="${esc(x.grams ?? '')}"></label>${mealSel}
          <label class="chk wide"><input type="checkbox" name="scale" value="1"${x.src === 'scale' ? ' checked' : ''}> Взвесил на кухонных весах</label>`
        : `<label class="f wide">Название<input name="name" maxlength="80" value="${esc(x.name)}"></label><div class="f wide"><b class="fsub">На всю порцию</b></div>
          <label class="f">Калории<input name="kcal" inputmode="decimal" maxlength="6" value="${esc(x.kcal)}"></label><label class="f">Белки, г<input name="p" inputmode="decimal" maxlength="5" value="${esc(g1(x.p))}"></label>
          <label class="f">Жиры, г<input name="f" inputmode="decimal" maxlength="5" value="${esc(g1(x.f))}"></label><label class="f">Углеводы, г<input name="c" inputmode="decimal" maxlength="5" value="${esc(g1(x.c))}"></label>${mealSel}`;
      sheet(`<div class="sh"><div><h2 id="sh-title">${rawS(foodName(x))}</h2><div class="sub">${esc(dayLbl(x.date))} · ${nf(x.kcal)} ккал · ${SRC_N[x.src] || ''}</div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <form class="form fform mt" data-form="f-food-edit" data-mode="${fd ? 'base' : 'port'}" data-id="${esc(x.id)}" novalidate>${fields}
          <p class="fprev wide" id="fprev"></p><p class="err wide" hidden></p>
          <div class="wide row"><button class="btn pri" type="submit">Сохранить</button><span class="sp"></span><button class="btn ghost danger" type="button" data-act="f-fdel" data-id="${esc(x.id)}">${ic('trash', 's')} Удалить</button></div></form>`);
      preview();
    }
    /** После записи — как ответ коуча: что записали, итог дня и сколько осталось. */
    function saidDay(what, day) {
      const n = S.f.norm;
      toast(`${what}. За день ${nf(day.kcal)}${n ? ` из ${nf(n.kcal)}` : ''} ккал, белок ${g0(day.p)}${n ? ` из ${n.protein[0]}` : ''} г.${n && day.d === T() ? ` ${leftTxt(day, n)}.` : ''}`, 6500);
    }

    /* ---------- тело ---------- */
    function vBody() {
      const f = S.f, ws = f.weights, last = ws[ws.length - 1], wk = f.week, lw = f.lastWeek;
      const dw = wk.weight !== null && lw.weight !== null ? wk.weight - lw.weight : null;
      const top = last ? `<section class="tile green"><div class="lbl">Вес</div><div class="big">${kg1(last.kg)}<small> кг</small></div>
          <div class="sub">${wk.weight !== null ? `В среднем за неделю ${kg1(wk.weight)} кг${dw !== null ? ` (${dw < 0 ? '−' : '+'}${kg1(Math.abs(dw))} к прошлой)` : ''}` : ''}</div>
          ${ws.length > 1 ? `<div class="sub">С ${esc(fdl(ws[0].date))}: ${last.kg - ws[0].kg < 0 ? '−' : '+'}${kg1(Math.abs(last.kg - ws[0].kg))} кг</div>` : ''}</section>` : '';
      const chart = ws.length > 1 ? `<section class="card"><h2>Динамика</h2>${wChart(ws.filter((w) => w.date >= addD(T(), -89)).length > 1 ? ws.filter((w) => w.date >= addD(T(), -89)) : ws)}
          <p class="legend3"><span class="pt">взвешивания</span><span class="avg">среднее за 7 дней</span></p></section>` : '';
      const inp = (n, l, ph = '') => `<label class="f">${l}<input name="${n}" inputmode="decimal" maxlength="5"${ph ? ` placeholder="${ph}"` : ''}></label>`;
      const form = `<section class="card"><h2>Записать</h2><p class="small mute">Взвешивайтесь утром натощак, после туалета. Смотрим тренд за неделю: вода и соль дают скачки ±1 кг за день — это не жир.</p>
        <form class="form fform wform" data-form="f-body" novalidate>
          <label class="f">Дата<input type="date" name="date" value="${T()}" max="${T()}" min="${addD(T(), -60)}"></label>
          ${inp('kg', 'Вес, кг', last ? kg1(last.kg) : '70,5')}
          <div class="f wide"><b class="fsub">Обхваты, см</b></div>${inp('waist', 'Талия (по пупку)')}${inp('chest', 'Грудь')}${inp('hip', 'Бедро')}${inp('biceps', 'Бицепс')}
          <details class="wide"><summary><b>Умные весы</b> <span class="small mute">— если есть</span></summary><div class="form wform mt">${inp('fat_pct', 'Жир, %')}${inp('muscle_kg', 'Мышцы, кг')}${inp('water_pct', 'Вода, %')}${inp('visceral', 'Висцеральный жир')}</div></details>
          <p class="err wide" hidden></p><button class="btn pri wide" type="submit">Сохранить</button></form></section>`;
      const dates = [...new Set([...ws.map((w) => w.date), ...f.body.map((b) => b.date)])].sort().reverse();
      const hist = dates.length ? `<section class="card"><h2>Записи</h2><ul class="list wl">${dates.map((d, i) => {
        const w = ws.find((x) => x.date === d), b = f.body.find((x) => x.date === d) || {};
        const prevW = ws.filter((x) => x.date < d).pop(), df = w && prevW ? w.kg - prevW.kg : null;
        const meas = [['waist', 'талия'], ['chest', 'грудь'], ['hip', 'бедро'], ['biceps', 'бицепс']].filter(([k]) => b[k] || (k === 'waist' && w && w.waist_cm)).map(([k, l]) => `${l} ${kg1(b[k] || w.waist_cm)}`);
        const sc = [['fat_pct', 'жир', '%'], ['muscle_kg', 'мышцы', ' кг'], ['water_pct', 'вода', '%'], ['visceral', 'висц.', '']].filter(([k]) => b[k]).map(([k, l, u]) => `${l} ${kg1(b[k])}${u}`);
        const mine = (w && w.by_client) || f.body.some((x) => x.date === d);
        return `<li><span class="dt">${fds(d)}</span><span class="sp">${w ? `<b>${kg1(w.kg)} кг</b>${df !== null && Math.abs(df) >= 0.05 ? ` <span class="small ${df < 0 ? 'down' : 'up'}">${df < 0 ? '−' : '+'}${kg1(Math.abs(df))}</span>` : ''}` : ''}
          ${meas.length ? `<br><span class="small mute">${esc(meas.join(' · '))} см</span>` : ''}${sc.length ? `<br><span class="small mute">${esc(sc.join(' · '))}</span>` : ''}</span>
          ${mine ? `<button class="iconbtn sm" type="button" data-act="f-bdel" data-date="${d}" aria-label="Удалить запись ${fds(d)}">${ic('trash', 's')}</button>` : '<span class="small mute">менеджер</span>'}</li>`;
      }).join('')}</ul></section>` : '';
      return `${top}${form}${chart}${hist}`;
    }

    /* ---------- тренировки ---------- */
    const lastSetsOf = (ex) => { const x = S.f.ex.find((e) => e.ex === ex); return x && x.last ? x.last : null; };
    const setsTxt = (sets) => sets.map((s) => (+s.kg ? `${kg1(s.kg)} × ${s.reps}` : `${s.reps}`)).join(', ');
    function muscleWeek() {
      const mon = addD(T(), -((wd(T()) + 6) % 7)), cnt = {};
      for (const w of [...S.f.workouts, ...(S.f.live ? [S.f.live] : [])]) {
        if (w.date < mon) continue;
        for (const m of new Set(w.sets.map((s) => (R.EX.get(s.ex) || {}).muscle).filter(Boolean))) cnt[m] = (cnt[m] || 0) + 1;
      }
      return cnt;
    }
    function vTrain() {
      const f = S.f;
      if (f.live) return `<div class="mhead"><h1>Тренировка</h1></div>${vLive()}`;
      const tv = ['today', 'hist', 'prog'].includes(S.tv) ? S.tv : 'today';
      const nav = `<div class="seg tnav" role="tablist">${[['today', 'Сегодня'], ['hist', 'История'], ['prog', 'Прогресс']].map(([k, n]) => `<button type="button" role="tab" class="btn sm${tv === k ? ' on' : ''}" aria-selected="${tv === k}" data-act="f-tv" data-v="${k}">${n}</button>`).join('')}</div>`;
      const head = `<div class="mhead"><h1>Тренировки</h1></div>${nav}`;
      if (tv === 'hist') return head + (f.workouts.length ? `<section class="card"><ul class="list wkl">${f.workouts.map((w) => `<li><button type="button" class="feb" data-act="f-wshow" data-id="${esc(w.id)}">
          <span class="dt">${fds(w.date)}</span><span class="sp"><b>${nf(w.volume || 0)} кг</b> <span class="small mute">· ${w.minutes || 0} мин · ${w.sets.length} подх.</span><br>
          <span class="small mute">${[...new Set(w.sets.map((s) => s.ex))].map((e) => rawS(exName(e))).join(', ')}</span></span>${ic('right', 's')}</button></li>`).join('')}</ul></section>`
        : '<div class="empty">Здесь будут ваши тренировки: время, объём и прогресс по каждому упражнению.</div>');
      if (tv === 'prog') return head + vEx();
      const cnt = muscleWeek(), days = f.profile.train_days || [], today = isoWd(T());
      const mus = `<section class="card"><h2>Мышцы на этой неделе</h2><p class="small mute">Цель — каждую мышцу дважды в неделю.</p>
        <div class="mchips">${Object.entries(R.MUSCLES).map(([k, n]) => `<span class="mchip${(cnt[k] || 0) >= 2 ? ' ok' : cnt[k] ? ' half' : ''}">${n} <b>${cnt[k] || 0}</b>/2</span>`).join('')}</div></section>`;
      const rules = `<details class="card"><summary><b>Как тренироваться с прогрессом</b></summary><ul class="small whys mt">
        <li>Прогрессия маленькими шагами: +2,5 кг на базе (+1 кг на изоляции) или +1 повтор.</li>
        <li>Большинство подходов — с запасом 2–3 повтора, без регулярного отказа.</li>
        <li>Отдых: 2–4 минуты на базовых упражнениях, 1–2 минуты на изоляции.</li>
        <li>Каждая мышца — 2 раза в неделю.</li><li>Техника важнее веса.</li></ul></details>`;
      const daysL = days.length ? `<button class="btn ghost light sm" type="button" data-act="f-daysedit">Дни: ${days.map((d) => DOW[d - 1]).join(', ')}</button>` : '<button class="btn ghost light sm" type="button" data-act="f-daysedit">Выбрать дни тренировок</button>';
      return `${head}<section class="tile deep"><div class="lbl">${ic('fit')} ${days.length ? (days.includes(today) ? 'Сегодня тренировка' : 'Сегодня выходной') : 'Тренировка'}</div>
        <p class="small">Перед каждым упражнением покажем прошлый результат и цель на сегодня, между подходами — таймер отдыха.</p>
        <div class="row"><button class="btn pri light" type="button" data-act="f-wstart">Начать тренировку</button>${daysL}</div></section>${mus}${rules}`;
    }
    function vLive() {
      const w = S.f.live, cur = S.fx, vol = R.volume(w.sets, S.f.bodyKg);
      const done = [...new Set(w.sets.map((s) => s.ex))];
      const head = `<section class="tile deep wlive"><div class="lbl">${ic('fit')} Идёт тренировка</div>
        <div class="big m" id="wtimer">${mmss(Math.max(0, (Date.now() - Date.parse(w.started_at)) / 1000))}</div>
        <div class="sub">${w.sets.length} подх. · объём ${nf(vol)} кг</div>
        <div id="rest" class="rest"${S.rest ? '' : ' hidden'}>${restHtml()}</div></section>`;
      let panel;
      if (cur) {
        const last = lastSetsOf(cur), tg = last ? R.nextTarget(cur, last.sets) : null, mine = w.sets.filter((s) => s.ex === cur);
        const prefill = mine.length ? mine[mine.length - 1] : tg || { kg: '', reps: '' };
        panel = `<section class="card wcur"><div class="row"><h2 class="sp">${rawS(exName(cur))}</h2><button class="btn ghost sm" type="button" data-act="f-xpick">Другое упражнение</button></div>
          ${last ? `<p class="small">Прошлый раз, ${esc(fds(last.date))}: <b>${esc(setsTxt(last.sets))}</b></p>` : '<p class="small mute">Первый раз — подберите рабочий вес с запасом 2–3 повтора.</p>'}
          ${tg ? `<p class="goal">Цель сегодня: <b>${tg.kg ? `${kg1(tg.kg)} × ${tg.reps}` : `${tg.reps} повт.`}</b>${tg.up ? ' — вес вверх!' : ''} <span class="small mute">· запас 2–3 повтора</span></p>` : ''}
          <form class="form setf" data-form="f-set" novalidate>
            <label class="f">${(R.EX.get(cur) || {}).kind === 'bw' ? 'Доп. вес, кг' : 'Вес, кг'}<input name="kg" inputmode="decimal" maxlength="5" value="${esc(prefill.kg ? kg1(prefill.kg) : '')}"></label>
            <label class="f">Повторы<input name="reps" inputmode="numeric" maxlength="3" value="${esc(prefill.reps || '')}"></label>
            <p class="err wide" hidden></p><button class="btn pri wide" type="submit">Записать подход</button></form>
          ${mine.length ? `<ol class="sets">${mine.map((s) => `<li><span class="sp">${+s.kg ? `${kg1(s.kg)} кг × ${s.reps}` : `${s.reps} повт.`}</span><button class="iconbtn sm" type="button" data-act="f-sdel" data-id="${esc(s.id)}" aria-label="Удалить подход">${ic('trash', 's')}</button></li>`).join('')}</ol>` : ''}
        </section>`;
      } else panel = exPicker();
      const doneL = done.length ? `<section class="card"><h2>Сделано</h2><ul class="list fl">${done.map((e) => { const ss = w.sets.filter((s) => s.ex === e); return `<li><button type="button" class="feb" data-act="f-xset" data-ex="${esc(e)}"><span class="sp"><span class="t">${rawS(exName(e))}</span><br><span class="small mute">${esc(setsTxt(ss))}</span></span>${ic('right', 's')}</button></li>`; }).join('')}</ul></section>` : '';
      return `${head}${panel}${doneL}<div class="row wend"><button class="btn pri" type="button" data-act="f-wfinish">${ic('check', 's')} Завершить тренировку</button><span class="sp"></span><button class="btn ghost danger sm" type="button" data-act="f-wcancel">Удалить</button></div>`;
    }
    function exPicker() {
      const used = S.f.ex.map((x) => x.ex).slice(0, 6);
      const btn = (ex) => `<button type="button" class="btn sm" data-act="f-xset" data-ex="${esc(ex)}">${rawS(exName(ex))}</button>`;
      return `<section class="card fpk"><h2>Упражнение</h2>${used.length ? `<h3>Недавние</h3><div class="xgrid">${used.map(btn).join('')}</div>` : ''}
        ${Object.entries(R.MUSCLES).map(([k, n]) => `<h3>${n}</h3><div class="xgrid">${R.EXERCISES.filter((x) => x.muscle === k).map((x) => btn(x.ru)).join('')}</div>`).join('')}
        <form class="row mt" data-form="f-xcustom" novalidate><input name="ex" maxlength="60" placeholder="Своё упражнение" class="sp"><button class="btn sm" type="submit">Выбрать</button></form></section>`;
    }
    function restHtml() {
      if (!S.rest) return '';
      const left = Math.max(0, Math.ceil((S.rest.until - Date.now()) / 1000));
      return `<div class="row"><span class="sp">${left ? `Отдых <b>${mmss(left)}</b>` : '<b>Можно следующий подход</b>'}</span>
        <button class="btn sm light" type="button" data-act="f-rest" data-s="-30">−30 с</button><button class="btn sm light" type="button" data-act="f-rest" data-s="30">+30 с</button><button class="btn sm light" type="button" data-act="f-rest" data-s="0">Хватит</button></div>
        <div class="bar light"><i data-w="${pct(S.rest.total - left, S.rest.total)}"></i></div>`;
    }
    let tickT = null;
    function ticker() {
      clearInterval(tickT);
      if (!S.f || !S.f.live) return;
      tickT = setInterval(() => {
        if (!S.f || !S.f.live) return clearInterval(tickT);
        const s = Math.max(0, (Date.now() - Date.parse(S.f.live.started_at)) / 1000);
        for (const id of ['wtimer', 'wtimer2']) { const el = document.getElementById(id); if (el) el.textContent = mmss(s); }
        const r = $('#rest');
        if (r && S.rest) {
          const left = Math.ceil((S.rest.until - Date.now()) / 1000);
          if (left <= 0 && !S.rest.done) { S.rest.done = true; if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
          r.innerHTML = restHtml(); paint(r);
          if (left < -120) { S.rest = null; r.hidden = true; }
        }
      }, 1000);
    }
    /** Итог тренировки: время, объём, сравнение с прошлым разом и забавный факт. */
    function summarySheet(s, title = 'Тренировка завершена') {
      const dv = s.prevVolume ? Math.round((s.volume - s.prevVolume) / s.prevVolume * 100) : null;
      const arrow = (u) => (u === 1 ? '<span class="up2">↑ прогресс</span>' : u === -1 ? '<span class="dn2">↓ ниже</span>' : u === 0 ? '<span class="mute">= как в прошлый раз</span>' : '<span class="mute">первый раз</span>');
      const fn = s.fact ? (s.fact.n >= 10 ? nf(s.fact.n) : g1(s.fact.n)) : '';
      sheet(`<div class="sh"><div><h2 id="sh-title">${title}</h2><div class="sub">${s.sets} подх. · ${s.minutes} мин</div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <div class="normbig mt"><div><b>${nf(s.volume)}</b><span>кг объём</span></div><div><b>${s.minutes}</b><span>мин</span></div></div>
        ${dv !== null ? `<p class="mt">${dv >= 0 ? `Объём на ${dv}% больше прошлой тренировки` : `Объём на ${-dv}% меньше прошлой тренировки`}.</p>` : ''}
        <ul class="list fl mt">${s.exs.map((x) => `<li><span class="sp"><span class="t">${rawS(exName(x.ex))}</span><br><span class="small mute">${x.sets} подх. · лучший ${+x.best.kg ? `${kg1(x.best.kg)} × ${x.best.reps}` : `${x.best.reps} повт.`}${x.prev ? `<span> · было ${+x.prev.kg ? `${kg1(x.prev.kg)} × ${x.prev.reps}` : `${x.prev.reps} повт.`}</span>` : ''}</span></span>${arrow(x.up)}</li>`).join('')}</ul>
        ${s.fact ? `<div class="fact mt"><div class="lbl">Забавный факт</div><p><b>${nf(s.volume)} кг</b> — это <b>${rawS(loc(s.fact))} × ${fn}</b> <span class="small">(один ≈ ${nf(s.fact.kg)} кг)</span></p></div>` : ''}
        <button class="btn pri block mt" type="button" data-act="close">Отлично</button>`);
    }
    /** Прошлая тренировка из истории — тот же итог, посчитанный на странице. */
    function pastSheet(id) {
      const w = S.f.workouts.find((x) => x.id === id); if (!w) return;
      const exs = [...new Set(w.sets.map((s) => s.ex))].map((ex) => {
        const ss = w.sets.filter((s) => s.ex === ex), best = ss.reduce((a, s) => ((R.e1rm(s.kg, s.reps) || s.reps / 1000) > (R.e1rm(a.kg, a.reps) || a.reps / 1000) ? s : a));
        return { ex, sets: ss.length, best, prev: null, up: undefined, txt: setsTxt(ss) };
      });
      const fact = R.FACTS.find((x) => x.id === w.fact);
      sheet(`<div class="sh"><div><h2 id="sh-title">Тренировка ${esc(fdl(w.date))}</h2><div class="sub">${w.sets.length} подх. · ${w.minutes || 0} мин · ${nf(w.volume || 0)} кг</div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <ul class="list fl mt">${exs.map((x) => `<li><span class="sp"><span class="t">${rawS(exName(x.ex))}</span><br><span class="small mute">${esc(x.txt)}</span></span></li>`).join('')}</ul>
        ${fact ? `<div class="fact mt"><div class="lbl">Забавный факт</div><p><b>${nf(w.volume)} кг</b> — это <b>${rawS(loc(fact))} × ${w.volume / fact.kg >= 10 ? nf(w.volume / fact.kg) : g1(w.volume / fact.kg)}</b></p></div>` : ''}
        <div class="row mt"><button class="btn pri" type="button" data-act="close">Закрыть</button><span class="sp"></span><button class="btn ghost danger sm" type="button" data-act="f-wdel" data-id="${esc(w.id)}">${ic('trash', 's')} Удалить</button></div>`);
    }

    /* ---------- упражнения ---------- */
    function vEx() {
      const xs = S.f.ex;
      if (!xs.length) return '<div class="empty">Здесь появятся упражнения после первой тренировки: лучший подход и прирост к прошлому разу.</div>';
      const bestS = (sets) => sets.reduce((a, s) => ((R.e1rm(s.kg, s.reps) || s.reps / 1000) > (R.e1rm(a.kg, a.reps) || a.reps / 1000) ? s : a));
      return `<section class="card"><ul class="list exl">${xs.map((x) => {
        const b1 = x.last && bestS(x.last.sets), b0 = x.prev && bestS(x.prev.sets), tg = x.last && R.nextTarget(x.ex, x.last.sets);
        let delta = '';
        if (b1 && b0) {
          const dk = b1.kg - b0.kg, dr = b1.reps - b0.reps, sc1 = R.e1rm(b1.kg, b1.reps) || b1.reps / 1000, sc0 = R.e1rm(b0.kg, b0.reps) || b0.reps / 1000;
          delta = sc1 > sc0 ? `<span class="up2">↑ ${dk > 0 ? `+${kg1(dk)} кг` : `+${dr} повт.`}</span>` : sc1 < sc0 ? '<span class="dn2">↓ ниже прошлого</span>' : '<span class="mute">= как в прошлый раз</span>';
        }
        return `<li><span class="sp"><span class="t">${rawS(exName(x.ex))}</span> ${delta}<br>
          <span class="small">Лучший: <b>${+x.best.kg ? `${kg1(x.best.kg)} × ${x.best.reps}` : `${x.best.reps} повт.`}</b> <span class="mute">${esc(fds(x.best.date))}</span></span><br>
          <span class="small mute">Последний раз, ${esc(fds(x.last.date))}: <span data-raw>${esc(setsTxt(x.last.sets))}</span></span>
          ${tg ? `<br><span class="small">Цель на следующий раз: <b>${tg.kg ? `${kg1(tg.kg)} × ${tg.reps}` : `${tg.reps} повт.`}</b></span>` : ''}</span></li>`;
      }).join('')}</ul></section>`;
    }

    /* ================= события ================= */
    function after() { paint(); ticker(); }
    async function refresh() { await load(); }
    async function click(t, a) {
      const d = t.dataset;
      if (a === 'f-reload') { S.f = null; return h.redraw(); }
      if (a === 'f-tv') { S.tv = d.v; h.redraw(); return; }
      if (a === 'f-norm') return S.f.norm && normSheet(S.f.norm);
      if (a === 'f-daysedit') return daysSheet();
      if (a === 'f-edit-profile') { closeSheet(); S.fedit = true; if (!TABS_F.has(S.tab)) return h.go('home', true); h.redraw(); window.scrollTo(0, 0); return; }
      if (a === 'f-noedit') { S.fedit = false; return h.redraw(); }
      if (a === 'f-day') { S.fd = addD(S.fd || T(), +d.n); return h.redraw(); }
      if (a === 'f-add') return addSheet(d.meal);
      if (a === 'f-atab') { S.fadd.tab = d.t; S.fadd.pick = null; return renderAdd(); }
      if (a === 'f-pick') { S.fadd.pick = d.id; return renderAdd(); }
      if (a === 'f-unpick') { S.fadd.pick = null; return renderAdd(true); }
      if (a === 'f-g') { const i = $('#sh-body input[name=grams]'); if (i) { i.value = d.g; preview(); } return; }
      if (a === 'f-edit') return editSheet(d.id);
      if (a === 'f-wshow') return pastSheet(d.id);
      if (a === 'f-xpick') { S.fx = null; return h.redraw(); }
      if (a === 'f-xset') { S.fx = d.ex; h.redraw(); const i = $('form[data-form=f-set] input[name=reps]'); if (i) i.scrollIntoView({ block: 'center' }); return; }
      if (a === 'f-rest') { if (!S.rest) return; if (+d.s === 0) { S.rest = null; const r = $('#rest'); if (r) r.hidden = true; return; } S.rest.until += +d.s * 1000; S.rest.total = Math.max(10, S.rest.total + +d.s); S.rest.done = false; const r = $('#rest'); if (r) { r.innerHTML = restHtml(); paint(r); } return; }
      t.disabled = true;
      try {
        if (a === 'f-again') {
          const x = S.f.recent[+d.i], meal = S.fadd.meal;
          const r = await api('POST', '/api/my/fit/food', withCid({ date: S.fd || T(), meal, name: x.name, kcal: x.kcal, p: x.p, f: x.f, c: x.c, grams: x.grams, src: x.src === 'scale' ? 'est' : x.src }));
          closeSheet(); await refresh(); saidDay(`Записал: «${x.name}» — ${nf(r.entry.kcal)} ккал`, r.day); return;
        }
        if (a === 'f-part') { const r = await api('POST', '/api/my/fit/ritmo', withCid({ date: d.date, meal: d.meal, part: +d.p })); await refresh(); if (d.date === T()) saidDay(+d.p === 1 ? 'Отметил: съели всё' : +d.p === 0 ? 'Отметил: не ели' : 'Отметил: половину', r.day); return; }
        if (a === 'f-fdel') { const r = await api('POST', '/api/my/fit/food/delete', withCid({ id: d.id })); closeSheet(); await refresh(); saidDay('Удалил запись', r.day); return; }
        if (a === 'f-bdel') { await api('POST', '/api/my/fit/body/delete', withCid({ date: d.date })); await refresh(); toast('Запись удалена'); return; }
        if (a === 'f-remind') { await api('POST', '/api/my/fit/remind', withCid({ on: !S.f.profile.remind })); await refresh(); toast(S.f.profile.remind ? 'Напоминания включены' : 'Напоминания выключены'); return; }
        if (a === 'f-wstart') { S.fx = null; S.rest = null; await api('POST', '/api/my/fit/workout', withCid({})); await load(); h.go('train'); return; }
        if (a === 'f-sdel') { await api('POST', '/api/my/fit/set/delete', withCid({ id: d.id })); await refresh(); return; }
        if (a === 'f-wfinish') {
          const r = await api('POST', '/api/my/fit/workout/finish', withCid({ workout_id: S.f.live.id }));
          S.fx = null; S.rest = null; await refresh();
          if (r.empty) return toast('Пустая тренировка не сохранена');
          return summarySheet(r.summary);
        }
        if (a === 'f-wcancel') {
          if (!t.dataset.sure) { t.dataset.sure = '1'; t.disabled = false; t.textContent = 'Точно удалить?'; return; }
          await api('POST', '/api/my/fit/workout/delete', withCid({ workout_id: S.f.live.id })); S.fx = null; S.rest = null; await refresh(); toast('Тренировка удалена'); return;
        }
        if (a === 'f-wdel') {
          if (!t.dataset.sure) { t.dataset.sure = '1'; t.disabled = false; t.textContent = 'Точно удалить?'; return; }
          await api('POST', '/api/my/fit/workout/delete', withCid({ workout_id: d.id })); closeSheet(); await refresh(); toast('Тренировка удалена'); return;
        }
      } catch (e) { if (e.status === 401) return h.relogin(); toast(e.message); }
      if (document.contains(t)) t.disabled = false;
    }
    const errIn = (f, m) => { const e = $('.err', f); if (e) { e.textContent = m; e.hidden = !m; } else if (m) toast(m); };
    async function submit(f, kind, data, btn) {
      errIn(f, '');
      if (btn) btn.disabled = true;
      try {
        if (kind === 'f-profile') {
          if (!data.sex) throw new Error('Выберите пол');
          if (!data.goal) throw new Error('Выберите цель');
          if (!data.steps) throw new Error('Сколько шагов в день — выберите примерно');
          if (!data.train_week) throw new Error('Сколько тренировок в неделю — выберите');
          data.train_days = new FormData(f).getAll('train_days').join(',');
          const r = await api('POST', '/api/my/fit/profile', withCid(data));
          const first = !S.f.profile.done;
          S.fedit = false; await refresh(); window.scrollTo(0, 0);
          if (r.norm) normSheet(r.norm); else toast(first ? 'Готово' : 'Сохранено');
          return;
        }
        if (kind === 'f-food') {
          const mode = f.dataset.mode, A = S.fadd;
          const body = { date: S.fd || T(), meal: data.meal || A.meal };
          if (mode === 'base') Object.assign(body, { food_id: data.food_id, grams: data.grams, src: data.scale ? 'scale' : 'est' });
          else if (mode === 'label') Object.assign(body, { name: data.name, per100: true, kcal: data.kcal, p: data.p, f: data.f, c: data.c, grams: data.grams, src: 'label' });
          else Object.assign(body, { name: data.name, kcal: data.kcal, p: data.p, f: data.f, c: data.c, src: data.src || 'menu' });
          const r = await api('POST', '/api/my/fit/food', withCid(body));
          S.fd = body.date; closeSheet(); await refresh();
          saidDay(r.entry.grams ? `Записал: «${foodName(r.entry)}», ${nf(r.entry.grams)} г — ${nf(r.entry.kcal)} ккал` : `Записал: «${foodName(r.entry)}» — ${nf(r.entry.kcal)} ккал`, r.day);
          return;
        }
        if (kind === 'f-food-edit') {
          const body = { id: f.dataset.id, meal: data.meal };
          if (f.dataset.mode === 'base') Object.assign(body, { grams: data.grams, src: data.scale ? 'scale' : 'est' });
          else Object.assign(body, { name: data.name, kcal: data.kcal, p: data.p, f: data.f, c: data.c });
          const r = await api('POST', '/api/my/fit/food/edit', withCid(body));
          closeSheet(); await refresh(); saidDay('Исправил', r.day); return;
        }
        if (kind === 'f-body') { await api('POST', '/api/my/fit/body', withCid(data)); f.reset(); await refresh(); toast('Записал'); return; }
        if (kind === 'f-wquick') {
          if (num(data.kg) === null) throw new Error('Впишите вес, например 72,5');
          await api('POST', '/api/my/fit/body', withCid({ date: T(), kg: data.kg })); await refresh(); toast(`Записал: ${kg1(num(data.kg))} кг`); return;
        }
        if (kind === 'f-days') {
          const days = new FormData(f).getAll('train_days').join(',');
          if (!days) throw new Error('Отметьте хотя бы один день');
          await api('POST', '/api/my/fit/days', withCid({ train_days: days })); closeSheet(); await refresh(); toast('Дни тренировок сохранены'); return;
        }
        if (kind === 'f-xcustom') { const ex = String(data.ex || '').trim(); if (ex.length < 2) throw new Error('Напишите название упражнения'); S.fx = ex; h.redraw(); return; }
        if (kind === 'f-set') {
          const ex = S.fx;
          const r = await api('POST', '/api/my/fit/set', withCid({ workout_id: S.f.live.id, ex, kg: data.kg || 0, reps: data.reps }));
          S.f.live.sets.push(r.set);
          const rest = R.restOf(ex); S.rest = { until: Date.now() + rest * 1000, total: rest, done: false };
          h.redraw();
          const last = lastSetsOf(ex), tg = last ? R.nextTarget(ex, last.sets) : null;
          toast(`Записал: ${+r.set.kg ? `${kg1(r.set.kg)} кг × ${r.set.reps}` : `${r.set.reps} повт`}.${tg && +r.set.kg >= tg.kg && r.set.reps >= tg.reps ? ' Цель выполнена!' : ''} Отдых — ${Math.round(rest / 60 * 10) / 10 === Math.round(rest / 60) ? Math.round(rest / 60) : String(rest / 60).replace('.', ',')} мин.`);
          return;
        }
      } catch (e) {
        if (e.status === 401) return h.relogin();
        errIn(f, e.message);
      } finally { if (btn && document.contains(btn)) btn.disabled = false; }
    }
    function input(t) {
      if (t.name === 'fq' && S.fadd) { S.fadd.q = t.value; const l = $('#flist'); if (l) l.innerHTML = foodList(t.value); return true; }
      if (t.form && (t.form.dataset.form === 'f-food' || t.form.dataset.form === 'f-food-edit')) { preview(); return true; }
      return false;
    }
    /** Дни тренировок — окно с галочками (с главной и из «Тренировок»). */
    function daysSheet() {
      const p = S.f.profile;
      sheet(`<div class="sh"><div><h2 id="sh-title">Дни тренировок</h2><div class="sub">${DAYS_HINT[p.train_week] || 'Между тренировками лучше оставлять день отдыха'}</div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <form class="stack mt" data-form="f-days" novalidate>${daysPick(p.train_days || [])}<p class="err" hidden></p><button class="btn pri" type="submit">Сохранить</button></form>`);
    }
    return { home, food, train, body, TABS_F, after, load, reset, click, submit, input };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
