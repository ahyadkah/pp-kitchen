/* Ritmo: короткие звуки кабинета — синтез через Web Audio, без файлов.
   set — подход записан, rest — отдых закончился, done — тренировка завершена, protein — белок на сегодня добран, take — «принял»,
   add — еда или вес записаны, pay — оплата прошла (подписка, баланс, смена рациона).
   На iPhone звуки страницы подчиняются боковому переключателю: в беззвучном режиме их не слышно.
   Включены по умолчанию; выключаются в профиле или на экране тренировки (localStorage rt_snd = '0').
   На iPhone звук разрешён только после касания экрана — первое касание «будит» звук. */
(function (root) {
  'use strict';
  const KEY = 'rt_snd';
  let ctx = null;
  const get = () => { try { return root.localStorage.getItem(KEY) !== '0'; } catch (_) { return true; } };
  function set(on) { try { root.localStorage.setItem(KEY, on ? '1' : '0'); } catch (_) { /* приватный режим */ } }
  function unlock() {
    try {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();
    } catch (_) { ctx = null; }
    return ctx;
  }
  /* [частота Гц, начало с, длительность с, форма, громкость] */
  const S = {
    set: [[660, 0, 0.09, 'triangle', 0.16], [990, 0.06, 0.08, 'triangle', 0.1]],
    rest: [[880, 0, 0.14, 'sine', 0.22], [880, 0.22, 0.14, 'sine', 0.22], [1175, 0.44, 0.32, 'sine', 0.22]],
    done: [[523, 0, 0.16, 'triangle', 0.2], [659, 0.13, 0.16, 'triangle', 0.2], [784, 0.26, 0.16, 'triangle', 0.2], [1047, 0.39, 0.5, 'triangle', 0.22]],
    protein: [[784, 0, 0.2, 'sine', 0.2], [988, 0.12, 0.2, 'sine', 0.18], [1319, 0.24, 0.55, 'sine', 0.2]],
    take: [[700, 0, 0.08, 'triangle', 0.14], [1050, 0.07, 0.12, 'triangle', 0.14]],
    add: [[880, 0, 0.07, 'sine', 0.16], [1320, 0.05, 0.1, 'sine', 0.12]],
    pay: [[988, 0, 0.09, 'square', 0.07], [1319, 0.08, 0.35, 'square', 0.07], [1976, 0.08, 0.35, 'sine', 0.05]],
  };
  function play(name) {
    if (!get() || !S[name]) return false;
    const c = unlock();
    if (!c) return false;
    if (c.state !== 'running') {
      // звук «проснулся» только что (iPhone): играем, как только включится, но не позже чем через 0,4 с — иначе он прозвучал бы невпопад
      const at = Date.now();
      try { c.resume().then(() => { if (c.state === 'running' && Date.now() - at < 400) tones(c, name); }).catch(() => {}); } catch (_) { return false; }
      return true;
    }
    tones(c, name);
    return true;
  }
  function tones(c, name) {
    const t0 = c.currentTime + 0.01;
    for (const [f, at, dur, type, vol] of S[name]) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t0 + at); o.stop(t0 + at + dur + 0.05);
    }
  }
  if (root.document) {
    // iPhone разрешает звук только по завершённому касанию (touchend, click) — слушаем и их; слушатели пассивные и нажатиям не мешают
    const EV = ['pointerdown', 'touchend', 'click', 'keydown'];
    const wake = () => { if (unlock() && ctx.state === 'running') for (const e of EV) root.document.removeEventListener(e, wake, true); };
    for (const e of EV) root.document.addEventListener(e, wake, { capture: true, passive: true });
  }
  root.RtSound = { play, get on() { return get(); }, set, toggle() { set(!get()); return get(); }, NAMES: Object.keys(S) };
})(typeof globalThis !== 'undefined' ? globalThis : this);
