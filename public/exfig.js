/* Ritmo: рисунки упражнений — человечек в двух положениях (старт и середина движения) с плавной анимацией
   между ними (SVG, без картинок) и карта мышц спереди и сзади. Общий для кабинета и тестов: RtExFig.
   Положение — точки суставов на сцене 200×150, вид сбоку, лицом вправо; пол — y = 142.
   hd — голова, n — шея и плечи, e/w — локоть и кисть, h — таз, k — колено, a — щиколотка, t — носок.
   e2, w2, k2, a2, t2 — дальние рука и нога (рисуются бледнее), если они двигаются иначе. */
(function (root) {
  'use strict';
  const J = ['hd', 'n', 'e', 'w', 'h', 'k', 'a', 't'];
  /** «100,22 100,36 …» по порядку J, дальше — пары «e2=90,60». */
  function P(s) {
    const parts = s.trim().split(/\s+/), o = {};
    let i = 0;
    for (const p of parts) {
      if (p.includes('=')) { const [k, v] = p.split('='); o[k] = v.split(',').map(Number); continue; }
      o[J[i++]] = p.split(',').map(Number);
    }
    return o;
  }
  /* Подставки: скамья, турник, стойка блока, тренажёр. */
  const PROP = {
    bench: '<rect class="xp" x="58" y="104" width="84" height="8" rx="4"/><rect class="xp" x="66" y="112" width="6" height="30"/><rect class="xp" x="128" y="112" width="6" height="30"/>',
    benchlow: '<rect class="xp" x="50" y="112" width="60" height="8" rx="4"/><rect class="xp" x="56" y="120" width="6" height="22"/><rect class="xp" x="98" y="120" width="6" height="22"/>',
    incline: '<line class="xpb" x1="112" y1="112" x2="80" y2="70"/><line class="xpb" x1="108" y1="113" x2="144" y2="113"/><rect class="xp" x="110" y="116" width="6" height="26"/><rect class="xp" x="136" y="116" width="6" height="26"/><rect class="xp" x="84" y="84" width="6" height="58"/>',
    seat: '<rect class="xp" x="74" y="98" width="40" height="8" rx="4"/><rect class="xp" x="90" y="106" width="6" height="36"/>',
    bar: '<line class="xb" x1="40" y1="7" x2="160" y2="7"/>',
    lowbar: '<line class="xb" x1="40" y1="70" x2="170" y2="70"/><rect class="xp" x="44" y="70" width="5" height="72"/><rect class="xp" x="160" y="70" width="5" height="72"/>',
    rack: '<rect class="xp" x="160" y="6" width="8" height="136" rx="2"/>',
    rack2: '<rect class="xp" x="138" y="-8" width="8" height="150" rx="2"/><line class="xb" x1="124" y1="-4" x2="140" y2="-4"/>',
    rowbench: '<rect class="xp" x="96" y="106" width="72" height="8" rx="4"/><rect class="xp" x="102" y="114" width="6" height="28"/><rect class="xp" x="156" y="114" width="6" height="28"/>',
    dips: '<line class="xb" x1="70" y1="78" x2="140" y2="78"/><rect class="xp" x="128" y="78" width="6" height="64"/>',
    pad: '<rect class="xp" x="60" y="92" width="70" height="8" rx="4"/><rect class="xp" x="92" y="100" width="6" height="42"/>',
    hyper: '<line class="xpb" x1="58" y1="74" x2="84" y2="88"/><circle class="xp" cx="38" cy="62" r="5"/><line class="xb" x1="38" y1="66" x2="58" y2="112"/><rect class="xp" x="76" y="92" width="6" height="50"/><rect class="xp" x="50" y="110" width="6" height="32"/>',
    press: '<line class="xpb" x1="98" y1="126" x2="64" y2="84"/><line class="xpb" x1="96" y1="127" x2="112" y2="127"/><line class="xb" x1="118" y1="118" x2="168" y2="68"/><rect class="xp" x="92" y="130" width="6" height="12"/><rect class="xp" x="160" y="72" width="6" height="70"/>',
  };
  /* Позы. dur — секунд на повтор. eq: bar — штанга сбоку (диск у кисти), db — гантель, db2 — две гантели (и у дальней руки),
     cable — трос от точки pull к кисти, plate — диск на тазе (ягодичный мост), bw — без веса. */
  const F = {
    squat: { a: P('104,20 100,34 86,46 93,36 100,80 102,108 100,136 112,138'), b: P('112,47 104,60 88,72 96,62 80,102 114,104 100,136 112,138'), eq: 'bar', dur: 3.2 },
    goblet: { a: P('104,20 100,34 104,52 108,44 100,80 102,108 100,136 112,138'), b: P('110,48 104,62 110,80 112,70 82,104 116,104 100,136 112,138'), eq: 'db', dur: 3.2 },
    bwsquat: { a: P('104,20 100,34 108,52 112,70 100,80 102,108 100,136 112,138'), b: P('110,48 104,62 124,64 142,64 82,104 116,104 100,136 112,138'), eq: 'bw', dur: 3 },
    legpress: { a: P('62,73 72,84 84,104 94,114 100,118 94,91 121,97 127,92'), b: P('62,73 72,84 84,104 94,114 100,118 114,94 138,80 144,75'), eq: 'sled', prop: 'press', dur: 3 },
    hinge: { a: P('104,20 100,34 100,58 100,80 100,80 102,108 100,136 112,138'), b: P('140,52 126,56 124,80 122,104 90,80 98,108 100,136 112,138'), eq: 'bar', dur: 3.4 },
    deadlift: { a: P('130,70 118,76 113,102 108,127 80,96 104,110 100,136 112,138'), b: P('104,20 100,34 100,58 100,80 100,80 102,108 100,136 112,138'), eq: 'bar', dur: 3.4 },
    dbhinge: { a: P('104,20 100,34 100,58 100,80 100,80 102,108 100,136 112,138'), b: P('140,52 126,56 124,80 122,104 90,80 98,108 100,136 112,138'), eq: 'db', dur: 3.4 },
    lunge: { a: P('100,20 98,34 98,58 98,80 98,80 100,108 98,136 110,138 k2=96,108 a2=96,136 t2=108,138'), b: P('100,42 98,56 98,80 98,102 98,102 124,104 124,136 136,138 k2=82,132 a2=58,132 t2=54,141'), eq: 'db2', dur: 3.2 },
    split: { a: P('104,24 102,38 102,62 102,84 100,84 112,112 112,136 124,138 k2=86,104 a2=62,104 t2=56,98'), b: P('104,42 102,56 102,80 102,102 100,104 126,108 116,136 128,138 k2=84,132 a2=62,106 t2=56,100'), eq: 'db2', prop: 'benchlow', dur: 3.2 },
    revlunge: { a: P('100,20 98,34 106,52 114,62 98,80 100,108 98,136 110,138 k2=96,108 a2=96,136 t2=108,138'), b: P('100,42 98,56 108,72 116,82 98,102 124,104 124,136 136,138 k2=82,132 a2=58,132 t2=54,141'), eq: 'bw', dur: 3 },
    bridge: { a: P('54,128 66,132 84,136 98,136 100,134 122,112 132,136 144,138'), b: P('54,128 66,130 84,134 98,134 100,108 124,104 132,136 144,138'), eq: 'bw', dur: 2.8 },
    hipthrust: { a: P('64,96 72,106 80,120 96,124 98,130 124,112 132,136 144,138'), b: P('64,96 72,104 80,118 96,110 102,106 126,104 132,136 144,138'), eq: 'plate', prop: 'benchlow', dur: 2.8 },
    legext: { a: P('84,46 86,60 92,80 102,92 88,100 116,100 116,128 126,132'), b: P('84,46 86,60 92,80 102,92 88,100 116,100 142,98 148,88'), eq: 'pad', prop: 'seat', dur: 2.6 },
    legcurl: { a: P('46,84 58,92 54,100 66,102 92,96 120,96 146,94 154,86'), b: P('46,84 58,92 54,100 66,102 92,96 120,96 108,72 114,64'), eq: 'pad', prop: 'pad', dur: 2.6 },
    calf: { a: P('104,20 100,34 100,58 100,80 100,80 102,108 100,136 112,138'), b: P('104,12 100,26 100,50 100,72 100,72 102,100 100,128 112,138'), eq: 'db', dur: 2.2 },
    bench: { a: P('54,92 66,98 72,74 72,52 108,100 128,108 132,136 140,138'), b: P('54,92 66,98 80,108 72,92 108,100 128,108 132,136 140,138'), eq: 'bar', prop: 'bench', dur: 3 },
    dbbench: { a: P('54,92 66,98 72,74 72,52 108,100 128,108 132,136 140,138'), b: P('54,92 66,98 56,104 66,90 108,100 128,108 132,136 140,138'), eq: 'db', prop: 'bench', dur: 3 },
    incline: { a: P('80,58 90,68 93,46 96,24 118,104 136,108 136,136 144,138'), b: P('80,58 90,68 84,84 103,68 118,104 136,108 136,136 144,138'), eq: 'bar', prop: 'incline', dur: 3 },
    fly: { a: P('54,92 66,98 70,74 72,52 108,100 128,108 132,136 140,138'), b: P('54,92 66,98 60,110 70,114 108,100 128,108 132,136 140,138'), eq: 'db', prop: 'bench', dur: 3 },
    pushup: { a: P('152,90 140,96 140,118 140,140 100,106 74,118 50,128 44,138'), b: P('156,118 142,122 124,128 140,140 100,128 74,132 50,136 44,141'), eq: 'bw', dur: 2.6 },
    kneepush: { a: P('144,92 132,98 132,120 132,140 98,114 82,140 62,136 56,126'), b: P('150,120 136,124 120,128 132,140 98,130 82,140 62,136 56,126'), eq: 'bw', dur: 2.6 },
    pike: { a: P('136,108 128,98 132,118 136,136 100,62 76,98 56,132 48,136'), b: P('128,128 122,116 114,106 136,136 100,74 76,104 56,132 48,136'), eq: 'bw', dur: 2.6 },
    dips: { a: P('104,30 100,44 100,62 104,78 100,88 106,112 92,124 88,118'), b: P('110,50 104,64 86,70 104,78 98,106 104,130 90,138 86,132'), eq: 'bw', prop: 'dips', dur: 2.8 },
    benchdip: { a: P('84,50 80,64 72,82 70,104 86,104 116,104 140,136 150,138'), b: P('84,72 80,86 62,92 70,104 84,124 116,112 140,136 150,138'), eq: 'bw', prop: 'benchlow', dur: 2.6 },
    pullup: { a: P('100,40 100,54 100,31 100,8 100,98 102,122 94,138 98,141'), b: P('102,16 100,30 82,20 100,8 100,74 102,98 94,114 98,117'), eq: 'bw', prop: 'bar', dur: 3 },
    latpull: { a: P('96,48 94,62 100,38 102,14 94,104 122,104 124,136 134,138'), b: P('94,48 92,62 84,74 96,62 94,104 122,104 124,136 134,138'), eq: 'cable', pull: [102, 4], prop: 'seat', dur: 2.8 },
    row: { a: P('140,52 126,56 128,80 128,104 90,80 98,108 100,136 112,138'), b: P('140,52 126,56 108,72 118,86 90,80 98,108 100,136 112,138'), eq: 'bar', dur: 2.6 },
    dbrow: { a: P('149,64 136,70 136,92 136,116 94,78 90,106 88,134 98,138 e2=142,88 w2=148,105 k2=104,103 a2=130,104 t2=136,98'), b: P('149,64 136,70 118,64 124,84 94,78 90,106 88,134 98,138 e2=142,88 w2=148,105 k2=104,103 a2=130,104 t2=136,98'), eq: 'db', prop: 'rowbench', dur: 2.6 },
    cablerow: { a: P('92,60 92,74 114,76 136,78 82,112 110,104 130,126 136,118'), b: P('88,60 88,74 74,84 98,86 82,112 110,104 130,126 136,118'), eq: 'cable', pull: [176, 80], prop: 'seatlow', dur: 2.6 },
    invrow: { a: P('150,96 138,96 138,82 140,70 100,108 72,122 46,132 40,140'), b: P('150,80 138,80 124,92 140,70 100,92 72,112 46,132 40,140'), eq: 'bw', prop: 'lowbar', dur: 2.6 },
    ohp: { a: P('104,20 100,34 108,50 110,36 100,80 102,108 100,136 112,138'), b: P('104,20 100,34 104,20 102,6 100,80 102,108 100,136 112,138'), eq: 'bar', dur: 3 },
    dbpress: { a: P('94,46 92,60 100,76 102,60 94,104 122,104 124,136 134,138'), b: P('94,46 92,60 96,44 98,26 94,104 122,104 124,136 134,138'), eq: 'db', prop: 'seat', dur: 3 },
    lateral: { a: P('100,20 100,34 104,58 104,80 100,80 98,108 98,136 108,138 e2=96,58 w2=96,80'), b: P('100,20 100,34 122,40 142,38 100,80 98,108 98,136 108,138 e2=78,40 w2=58,38'), eq: 'db2', front: true, dur: 2.6 },
    revfly: { a: P('140,52 126,56 126,80 126,104 90,80 98,108 100,136 112,138'), b: P('140,52 126,56 120,62 114,64 90,80 98,108 100,136 112,138'), eq: 'db', dur: 2.6 },
    facepull: { a: P('104,20 100,34 116,40 132,40 100,80 102,108 100,136 112,138'), b: P('104,20 100,34 90,30 104,22 100,80 102,108 100,136 112,138'), eq: 'cable', pull: [176, 26], prop: 'rack', dur: 2.6 },
    curl: { a: P('104,20 100,34 100,58 104,80 100,80 102,108 100,136 112,138'), b: P('104,20 100,34 100,58 112,40 100,80 102,108 100,136 112,138'), eq: 'bar', dur: 2.4 },
    dbcurl: { a: P('104,20 100,34 100,58 104,80 100,80 102,108 100,136 112,138'), b: P('104,20 100,34 100,58 112,40 100,80 102,108 100,136 112,138'), eq: 'db', dur: 2.4 },
    pushdown: { a: P('104,20 100,34 100,58 116,48 100,80 102,108 100,136 112,138'), b: P('104,20 100,34 100,58 104,82 100,80 102,108 100,136 112,138'), eq: 'cable', pull: [124, -2], prop: 'rack2', dur: 2.4 },
    french: { a: P('54,92 66,98 72,74 72,52 108,100 128,108 132,136 140,138'), b: P('54,92 66,98 72,74 52,78 108,100 128,108 132,136 140,138'), eq: 'bar', prop: 'bench', dur: 2.6 },
    dbext: { a: P('94,46 92,60 94,36 96,16 94,104 122,104 124,136 134,138'), b: P('94,46 92,60 94,36 80,52 94,104 122,104 124,136 134,138'), eq: 'db', prop: 'seat', dur: 2.6 },
    crunch: { a: P('52,124 64,130 80,122 92,112 98,134 118,112 132,136 144,138'), b: P('66,106 76,116 84,104 92,96 98,134 118,112 132,136 144,138'), eq: 'bw', dur: 2.4 },
    legraise: { a: P('100,40 100,54 100,31 100,8 100,98 102,122 100,138 106,141'), b: P('100,40 100,54 100,31 100,8 100,98 126,90 150,84 154,76'), eq: 'bw', prop: 'bar', dur: 3 },
    deadbug: { a: P('60,124 72,128 72,108 72,88 106,130 106,108 128,108 132,100 e2=72,108 w2=72,88 k2=106,108 a2=128,108 t2=132,100'), b: P('60,124 72,128 56,120 40,118 106,130 106,108 128,108 132,100 e2=72,108 w2=72,88 k2=128,124 a2=152,128 t2=158,120'), eq: 'bw', dur: 3 },
    superman: { a: P('146,126 134,130 150,132 166,134 96,132 72,134 48,134 42,128'), b: P('148,112 136,120 152,112 168,104 96,132 72,128 48,120 42,114'), eq: 'bw', dur: 2.6 },
    hyper: { a: P('103,128 98,116 87,108 91,117 80,78 60,66 40,56 34,48'), b: P('128,105 117,98 103,98 112,103 80,78 60,66 40,56 34,48'), eq: 'bw', prop: 'hyper', dur: 3 },
  };
  /** Упражнение → поза. */
  const OF = {
    squat: 'squat', legpress: 'legpress', goblet: 'goblet', bw_squat: 'bwsquat', rdl: 'hinge', deadlift: 'deadlift', db_rdl: 'dbhinge', hipthrust: 'hipthrust', bridge: 'bridge',
    lunge: 'lunge', split: 'split', rev_lunge: 'revlunge', legext: 'legext', legcurl: 'legcurl', calf: 'calf', bench: 'bench', db_bench: 'dbbench', incline: 'incline', fly: 'fly',
    pushup: 'pushup', knee_push: 'kneepush', dips: 'dips', pullup: 'pullup', latpull: 'latpull', row: 'row', db_row: 'dbrow', cable_row: 'cablerow', inv_row: 'invrow',
    hyper: 'hyper', superman: 'superman', ohp: 'ohp', db_press: 'dbpress', pike: 'pike', lateral: 'lateral', rev_fly: 'revfly', facepull: 'facepull', curl: 'curl',
    db_curl: 'dbcurl', hammer: 'dbcurl', french: 'french', pushdown: 'pushdown', db_ext: 'dbext', bench_dip: 'benchdip', crunch: 'crunch', legraise: 'legraise', deadbug: 'deadbug',
  };
  PROP.seatlow = '<rect class="xp" x="66" y="112" width="40" height="8" rx="4"/><rect class="xp" x="82" y="120" width="6" height="22"/><rect class="xp" x="130" y="112" width="6" height="30"/>';

  const SPL = 'calcMode="spline" keyTimes="0;0.5;1" keySplines="0.45 0 0.55 1;0.45 0 0.55 1"';
  const anim = (attr, a, b, dur) => (a === b ? '' : `<animate attributeName="${attr}" values="${a};${b};${a}" dur="${dur}s" repeatCount="indefinite" ${SPL}/>`);
  /** Отрезок между двумя точками, которые меняются от позы A к позе B. */
  function seg(cls, p1a, p2a, p1b, p2b, dur) {
    return `<line class="${cls}" x1="${p1a[0]}" y1="${p1a[1]}" x2="${p2a[0]}" y2="${p2a[1]}">${anim('x1', p1a[0], p1b[0], dur)}${anim('y1', p1a[1], p1b[1], dur)}${anim('x2', p2a[0], p2b[0], dur)}${anim('y2', p2a[1], p2b[1], dur)}</line>`;
  }
  function dot(cls, r, pa, pb, dur, dx = 0, dy = 0) {
    return `<circle class="${cls}" r="${r}" cx="${pa[0] + dx}" cy="${pa[1] + dy}">${anim('cx', pa[0] + dx, pb[0] + dx, dur)}${anim('cy', pa[1] + dy, pb[1] + dy, dur)}</circle>`;
  }
  /** Рисунок упражнения: SVG-строка. Нет позы — null. */
  function figure(id) {
    const f = F[OF[id]];
    if (!f) return null;
    const A = f.a, B = f.b, d = f.dur || 3, g = (o, k, fb) => o[k] || o[fb];
    let far = '';
    if (A.k2) far += seg('xl far', A.h, A.k2, B.h, B.k2 || A.k2, d) + seg('xl far', A.k2, A.a2, B.k2 || A.k2, B.a2 || A.a2, d) + seg('xf far', A.a2, A.t2, B.a2 || A.a2, B.t2 || A.t2, d);
    if (A.e2) far += seg('xa far', A.n, A.e2, B.n, B.e2 || A.e2, d) + seg('xa far', A.e2, A.w2, B.e2 || A.e2, B.w2 || A.w2, d);
    let eq = '';
    if (f.eq === 'bar') eq = dot('xw', 13, A.w, B.w, d) + dot('xw2', 4, A.w, B.w, d);
    if (f.eq === 'db' || f.eq === 'db2') eq = dot('xd', 6, A.w, B.w, d) + (f.eq === 'db2' && A.w2 ? dot('xd far', 6, A.w2, B.w2 || A.w2, d) : '');
    if (f.eq === 'plate') eq = dot('xw', 12, A.h, B.h, d, 0, -12);
    if (f.eq === 'pad') eq = dot('xd', 5, A.a, B.a, d, 3, -2);
    if (f.eq === 'sled') { const pl = (p) => [[p[0] - 8, p[1] - 8], [p[0] + 12, p[1] + 12]]; const [a1, a2] = pl([A.a[0] + 4, A.a[1] - 4]), [b1, b2] = pl([B.a[0] + 4, B.a[1] - 4]); eq = seg('xpl', a1, a2, b1, b2, d); }
    if (f.eq === 'cable') eq = seg('xc', f.pull, A.w, f.pull, B.w, d) + dot('xd', 4, A.w, B.w, d);
    const body = seg('xt', A.n, A.h, B.n, B.h, d) + seg('xl', A.h, A.k, B.h, B.k, d) + seg('xl', A.k, A.a, B.k, B.a, d) + seg('xf', A.a, A.t, B.a, B.t, d)
      + seg('xa', A.n, A.e, B.n, B.e, d) + seg('xa', A.e, A.w, B.e, B.w, d) + dot('xh', 9, A.hd, B.hd, d);
    return `<svg class="xfig" viewBox="0 -16 200 166" role="img" aria-hidden="true"><line class="xg" x1="8" y1="142" x2="192" y2="142"/>${PROP[f.prop] || ''}${far}${g(f, 'eqBack', '') || ''}${body}${eq}</svg>`;
  }

  /* ---------- карта мышц ---------- */
  /** Мышцы: название на трёх языках. */
  const MUS = {
    chest: ['Грудные', 'Ko‘krak', 'Chest'], fdelt: ['Передняя дельта', 'Old deltasimon', 'Front delts'], sdelt: ['Средняя дельта', 'O‘rta deltasimon', 'Side delts'],
    rdelt: ['Задняя дельта', 'Orqa deltasimon', 'Rear delts'], biceps: ['Бицепс', 'Bitseps', 'Biceps'], triceps: ['Трицепс', 'Tritseps', 'Triceps'],
    forearm: ['Предплечья', 'Bilak', 'Forearms'], abs: ['Пресс', 'Qorin pressi', 'Abs'], obliq: ['Косые мышцы живота', 'Qiyshiq qorin mushaklari', 'Obliques'],
    lats: ['Широчайшие', 'Keng orqa mushaklari', 'Lats'], traps: ['Трапеция', 'Trapetsiya', 'Traps'], lowback: ['Поясница', 'Bel', 'Lower back'],
    glutes: ['Ягодицы', 'Dumba mushaklari', 'Glutes'], quads: ['Передняя поверхность бедра', 'Sonning old qismi', 'Quads'],
    hams: ['Задняя поверхность бедра', 'Sonning orqa qismi', 'Hamstrings'], calves: ['Икры', 'Boldir', 'Calves'], adduct: ['Внутренняя поверхность бедра', 'Sonning ichki qismi', 'Inner thighs'],
  };
  /* Силуэт и зоны мышц: спереди (x 0–90) и сзади (x 110–200). */
  const SIL = (x) => `<g transform="translate(${x} 0)"><circle class="bm-s" cx="45" cy="14" r="10"/><path class="bm-s" d="M33 26 Q45 30 57 26 L72 32 Q78 36 78 46 L82 92 Q83 100 79 100 L74 74 L70 50 L66 52 L64 92 Q66 98 64 104 L60 176 Q60 184 54 184 L50 184 L47 110 L43 110 L40 184 L36 184 Q30 184 30 176 L26 104 Q24 98 26 92 L24 52 L20 50 L16 74 L11 100 Q7 100 8 92 L12 46 Q12 36 18 32 Z"/></g>`;
  const ZF = {
    chest: '<path d="M27 38 Q36 34 44 38 L44 52 Q35 56 27 50 Z"/><path d="M63 38 Q54 34 46 38 L46 52 Q55 56 63 50 Z"/>',
    fdelt: '<ellipse cx="20" cy="40" rx="6" ry="7"/><ellipse cx="70" cy="40" rx="6" ry="7"/>',
    sdelt: '<ellipse cx="16" cy="42" rx="3.5" ry="6"/><ellipse cx="74" cy="42" rx="3.5" ry="6"/>',
    biceps: '<ellipse cx="17" cy="57" rx="4.5" ry="9"/><ellipse cx="73" cy="57" rx="4.5" ry="9"/>',
    forearm: '<ellipse cx="13" cy="80" rx="3.5" ry="10"/><ellipse cx="77" cy="80" rx="3.5" ry="10"/>',
    abs: '<rect x="37" y="56" width="16" height="36" rx="5"/>',
    obliq: '<path d="M28 58 L35 60 L35 90 L29 92 Z"/><path d="M62 58 L55 60 L55 90 L61 92 Z"/>',
    quads: '<path d="M28 108 Q36 104 43 112 L42 150 Q36 156 31 150 Z"/><path d="M62 108 Q54 104 47 112 L48 150 Q54 156 59 150 Z"/>',
    adduct: '<path d="M40 112 L44 114 L43 140 L40 136 Z"/><path d="M50 112 L46 114 L47 140 L50 136 Z"/>',
    calves: '<ellipse cx="35" cy="166" rx="3.5" ry="9"/><ellipse cx="55" cy="166" rx="3.5" ry="9"/>',
  };
  const ZB = {
    traps: '<path d="M33 28 Q45 24 57 28 L52 46 L45 50 L38 46 Z"/>',
    rdelt: '<ellipse cx="20" cy="40" rx="6" ry="7"/><ellipse cx="70" cy="40" rx="6" ry="7"/>',
    sdelt: '<ellipse cx="16" cy="42" rx="3.5" ry="6"/><ellipse cx="74" cy="42" rx="3.5" ry="6"/>',
    triceps: '<ellipse cx="17" cy="57" rx="4.5" ry="9"/><ellipse cx="73" cy="57" rx="4.5" ry="9"/>',
    forearm: '<ellipse cx="13" cy="80" rx="3.5" ry="10"/><ellipse cx="77" cy="80" rx="3.5" ry="10"/>',
    lats: '<path d="M27 46 L40 52 L42 78 L30 70 Z"/><path d="M63 46 L50 52 L48 78 L60 70 Z"/>',
    lowback: '<rect x="37" y="74" width="16" height="18" rx="4"/>',
    glutes: '<ellipse cx="36" cy="104" rx="9" ry="9"/><ellipse cx="54" cy="104" rx="9" ry="9"/>',
    hams: '<path d="M29 116 Q36 112 42 118 L42 150 Q36 156 31 150 Z"/><path d="M61 116 Q54 112 48 118 L48 150 Q54 156 59 150 Z"/>',
    calves: '<ellipse cx="35" cy="164" rx="5" ry="11"/><ellipse cx="55" cy="164" rx="5" ry="11"/>',
  };
  /** Карта мышц: основные — ярко, помогают — светлее. */
  function bodymap(prim, sec) {
    const cls = (k) => (prim.includes(k) ? 'bm-p' : sec.includes(k) ? 'bm-2' : 'bm-z');
    const zs = (Z, x) => `<g transform="translate(${x} 0)">${Object.entries(Z).map(([k, d]) => `<g class="${cls(k)}">${d}</g>`).join('')}</g>`;
    return `<svg class="bmap" viewBox="0 0 200 190" role="img" aria-hidden="true">${SIL(0)}${zs(ZF, 0)}${SIL(110)}${zs(ZB, 110)}</svg>`;
  }

  const api = { figure, bodymap, MUS, POSE_OF: OF, POSES: F };
  root.RtExFig = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
