/**
 * Ratsion: a day of food on a tray — five lidded containers in eating order:
 * breakfast box, snack cup, the big three-part lunch box, afternoon cup,
 * dinner box. The one under the pointer lifts its lid back to show its
 * compartments; its neighbours slide apart, staggered outwards from it.
 * At rest the lunch lid sits ajar: that is where the eye starts.
 * The slider is the stagger, in ms.
 *
 * На сайте (1.65.0): «Рацион на день» в разделе «Рационы и цены». Подпись даёт номер приёма пищи (0–4),
 * /site/tray.js превращает его в слова на языке страницы. Сделано по правилам Hairline (MIT).
 *
 * The pattern: discrete items, as Riffle. Tweens, a stagger by distance,
 * and a hit test on the rest centres of the lids, so a container sliding
 * away cannot flip the choice.
 */
const {
  Cam, clamp, facing, fit, hull, open, poly, proj, ringAt, rrect, run, seg,
  tdone, tset, tval, tween, disposer, mk, pointer, reflect, register,
} = HL;

// x0..x1 along the row, half-depth d, height h, corner r, kind: box with dividers, or round cup
const K = [
  { w: 40, d: 17, h: 15, r: 6, cup: false, div: [0.58] },
  { w: 26, d: 13, h: 12, r: 13, cup: true, div: [] },
  { w: 52, d: 20, h: 17, r: 7, cup: false, div: [0.52, "y"] },
  { w: 26, d: 13, h: 12, r: 13, cup: true, div: [] },
  { w: 44, d: 18, h: 15, r: 6, cup: false, div: [0.5] },
];
const GAP = 8, OPEN = 19, BACKY = -7, SPREAD = 7, AJAR = 5, RESTY = [-3, 4, 0, 5, -2], WALL = 1.8, LIP = 1.3, LT = 2.4;
let xs = -(K.reduce((s, k) => s + k.w, 0) + GAP * (K.length - 1)) / 2;
for (const k of K) { k.x0 = xs; xs += k.w + GAP; }
const BX0 = K[0].x0 - 14, BX1 = xs - GAP + 14, BY = 28;

/** A footprint and its crease ring; cups get more steps round, so the circle stays smooth. */
const ringsOf = (x0, y0, x1, y1, r, b, n) => [rrect(x0, y0, x1, y1, r, n), rrect(x0 + b, y0 + b, x1 - b, y1 - b, Math.max(0.5, r - b), n)];

/** One rounded solid from z0 to z1: its silhouette and the front run of its crease. */
function slab(P, front, ring, inner, z0, z1) {
  return { sil: poly(hull(ringAt(P, ring, z0).concat(ringAt(P, ring, z1)))), cr: open(ringAt(P, run(inner, front), z1)) };
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  const C = Cam(45, 0.5, 1.42);
  fit(C, [[BX0, -BY, -3], [BX1, BY, -3], [BX0, BY, 0], [BX1, -BY, 0], [K[2].x0, BACKY - 20, 17 + OPEN + LT], [BX1, BY, 18]], 200, 170);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  // the tray: a thin plate with a raised rim, and a mirror under it
  const [tr, trIn] = ringsOf(BX0, -BY, BX1, BY, 10, 2.2, 8);
  reflect(svg, g, P, front, tr, -3, 12);
  const tray = slab(P, front, tr, trIn, -3, 0);
  mk("path", { d: tray.sil, class: "sil" }, g);
  mk("path", { d: tray.cr, class: "nf lo" }, g);
  mk("path", { d: open(ringAt(P, run(trIn, (q) => !front(q)), 0)), class: "nf lo" }, g);

  const parts = K.map((k, i) => {
    const grp = mk("g", {}, g);
    const el = (cls) => mk("path", { class: cls }, grp);
    return { k, i, body: el("sil"), bodyCr: el("nf lo"), rim: el("nf lo"), divs: el("nf lo"), lid: el("sil"), lidCr: el("nf lo"), tab: el(""), dx: tween(0), lift: tween(i === 2 ? AJAR : 0), last: "" };
  });

  function draw(p, dx, lift) {
    const k = p.k, key = dx.toFixed(2) + "|" + lift.toFixed(2);
    if (key === p.last) return;
    p.last = key;
    const x0 = k.x0 + dx, x1 = x0 + k.w, y0 = RESTY[p.i] - k.d, y1 = RESTY[p.i] + k.d, n = k.cup ? 14 : 6;
    const [ring, inner] = ringsOf(x0, y0, x1, y1, k.r, WALL, n);
    const b = slab(P, front, ring, inner, 0, k.h);
    p.body.setAttribute("d", b.sil); p.bodyCr.setAttribute("d", b.cr);
    p.rim.setAttribute("d", open(ringAt(P, run(inner, (q) => !front(q)), k.h)));
    // compartments, seen only when the lid is up: a wall across, and on the lunch box a second one in the right part
    let dv = "";
    if (k.div.length) {
      const xa = x0 + k.w * k.div[0];
      dv += seg(P(xa, y0 + WALL, k.h), P(xa, y1 - WALL, k.h));
      if (k.div[1] === "y") dv += seg(P(xa, (y0 + y1) / 2, k.h), P(x1 - WALL, (y0 + y1) / 2, k.h));
    }
    p.divs.setAttribute("d", dv);
    // the lid: a little wider than the box, lifted and drawn back as it opens; boxes have a pull tab at the front, cups a knob
    const zl = k.h + lift, ly = (BACKY * lift) / OPEN;
    const [lr, li] = ringsOf(x0 - LIP, y0 - LIP + ly, x1 + LIP, y1 + LIP + ly, k.r + LIP, 1, n);
    const l = slab(P, front, lr, li, zl, zl + LT);
    p.lid.setAttribute("d", l.sil); p.lidCr.setAttribute("d", l.cr);
    const cx = (x0 + x1) / 2;
    const t = k.cup
      ? slab(P, front, ...ringsOf(cx - 3.5, (y0 + y1) / 2 - 3.5 + ly, cx + 3.5, (y0 + y1) / 2 + 3.5 + ly, 3.5, 0.8, 10), zl + LT, zl + LT + 2.2)
      : slab(P, front, ...ringsOf(cx - 6, y1 + LIP + ly - 1, cx + 6, y1 + LIP + ly + 3.6, 1.8, 0.7, 4), zl + 0.6, zl + 1.8);
    p.tab.setAttribute("d", t.sil);
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    for (const p of parts) { draw(p, tval(p.dx, now), tval(p.lift, now)); if (!tdone(p.dx, now) || !tdone(p.lift, now)) moving = true; }
    return moving;
  });
  bag.add(B.unregister);

  // hit test on the REST centres of the lids: they never move, and nothing draws them
  const centres = K.map((k, i) => P(k.x0 + k.w / 2, RESTY[i], k.h + LT));
  const span = [Math.min(...centres.map((c) => c[1])) - 45, Math.max(...centres.map((c) => c[1])) + 40];
  function hit([x, y]) {
    if (y < span[0] || y > span[1]) return -1;
    let best = -1, bd = 1e9;
    centres.forEach((c, i) => { const d = Math.abs(c[0] - x); if (d < bd) { bd = d; best = i; } });
    return bd < 48 ? best : -1;
  }

  let act = -2;
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act >= 0 ? act : 2;
    act = a;
    parts.forEach((p, i) => {
      const delay = Math.abs(i - from) * stag;
      tset(p.dx, a < 0 ? 0 : i < a ? -SPREAD : i > a ? SPREAD : 0, now, delay);
      tset(p.lift, a < 0 ? (i === 2 ? AJAR : 0) : i === a ? OPEN : 0, now, delay);
      p.lid.classList.toggle("hi", a < 0 ? i === 2 : i === a);
    });
    read.textContent = a < 0 ? "rest" : String(a);
    B.wake();
  }
  setActive(-1);
  for (const p of parts) draw(p, tval(p.dx, 0), tval(p.lift, 0));

  bag.add(pointer(stage, { move: (pt) => setActive(hit(pt)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return { set: (v) => { stag = clamp(v, 0, 120); }, destroy: bag.dispose };
}

hairline({
  name: "ratsion",
  means: "A day of food on a tray: the container under the pointer lifts its lid, and its neighbours slide apart in turn.",
  rules: [1, 2, 5, 8],
  range: [0, 40, 90],
  tour: [[150, 150], [205, 150], [265, 175], null],
  mount,
});
