/**
 * Тема «Ритм» (2.0.0): тёмная или светлая. По умолчанию — как в телефоне (светлая днём, тёмная ночью, если так настроено),
 * в «Настройках» программы и в профиле кабинета можно закрепить тёмную или светлую.
 * Подключается в <head> до стилей отрисовки, чтобы экран сразу открылся в нужной теме, без мигания.
 * Ключ хранения — из <meta name="pp-theme-key"> (программа сотрудников и кабинет на одном адресе, выбор у каждого свой).
 */
(function (root) {
  const doc = root.document, meta = doc.querySelector('meta[name="pp-theme-key"]');
  const KEY = (meta && meta.content) || 'rt_theme';
  const MODES = ['auto', 'dark', 'light'];
  const read = () => { try { const v = root.localStorage.getItem(KEY); return MODES.includes(v) ? v : 'auto'; } catch (_) { return 'auto'; } };
  const mq = root.matchMedia ? root.matchMedia('(prefers-color-scheme: dark)') : null;
  const isDark = (m) => (m === 'auto' ? !!(mq && mq.matches) : m === 'dark');
  function apply(m) {
    const el = doc.documentElement;
    if (m === 'auto') el.removeAttribute('data-theme'); else el.setAttribute('data-theme', m);
    // цвет полосы браузера и статус-бара — под фон экрана
    const tc = doc.querySelector('meta[name="theme-color"]');
    if (tc) tc.setAttribute('content', isDark(m) ? '#0c1410' : '#eef2ea');
  }
  let mode = read();
  apply(mode);
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (mode === 'auto') apply(mode); });
  root.RtTheme = {
    MODES,
    get mode() { return mode; },
    get dark() { return isDark(mode); },
    set(m) {
      if (!MODES.includes(m)) return;
      mode = m;
      try { if (m === 'auto') root.localStorage.removeItem(KEY); else root.localStorage.setItem(KEY, m); } catch (_) { /* приватный режим: тема до перезагрузки */ }
      apply(m);
    },
  };
})(window);
