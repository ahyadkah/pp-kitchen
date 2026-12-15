/* Ritmo: касание = нажатие с первого раза (программа сотрудников и кабинет клиента).
   На iPhone «клик» после касания иногда не приходит (касание засчитано как наведение, кнопка сдвинулась, экран обновился),
   и кнопку приходилось нажимать второй раз. Здесь кнопка срабатывает сразу, как только палец отпущен на ней же
   (сдвиг меньше 10 px, касание короче 0,7 с), а родной клик, если он придёт следом, гасится — двойного нажатия не будет
   и не нажмётся то, что оказалось под пальцем после закрытия окна.
   Только для пальца: мышь и клавиатура работают как обычно. Поля ввода, списки, карта, ссылки на звонок и Telegram и кнопки,
   которым нужен «настоящий» жест (поделиться, разрешить уведомления), идут обычным путём. */
(function (root) {
  'use strict';
  const doc = root.document;
  if (!doc || !root.addEventListener) return;
  const SEL = 'button, [data-act], [data-tab], a[href], summary, label';
  const SKIP = 'input, select, textarea, [contenteditable], .leaflet-container, [data-native], a[target], a[href^="tel:"], a[href^="mailto:"], a[download]';
  const slow = new Set(); // data-act, которым нужен родной жест (Поделиться, разрешение на уведомления)
  let down = null, eat = 0;
  const target = (e) => (e.target && e.target.closest ? e.target.closest(SEL) : null);
  // подпись (label) — только у переключателей (выбор рациона, срока, «да/нет»); подписи полей ввода — обычным путём, чтобы открывалась клавиатура
  const usable = (el) => el && !el.closest(SKIP) && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && !slow.has(el.dataset.act)
    && (el.tagName !== 'LABEL' || !!el.querySelector('input[type=radio]:not(:disabled), input[type=checkbox]:not(:disabled)'));
  root.addEventListener('pointerdown', (e) => {
    eat = 0; down = null;
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    const el = target(e);
    if (usable(el)) down = { el, x: e.clientX, y: e.clientY, t: Date.now() };
  }, true);
  root.addEventListener('pointercancel', () => { down = null; }, true); // палец повёл — это прокрутка, не нажатие
  // всплытие на window — после всех обработчиков страницы для pointerup (они успевают отметить касание)
  root.addEventListener('pointerup', (e) => {
    const d = down; down = null;
    if (!d || e.pointerType !== 'touch') return;
    const el = target(e);
    if (el !== d.el || !usable(el) || !el.isConnected || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || Date.now() - d.t > 700) return;
    eat = Date.now() + 800;
    el.click();
  });
  // родной клик после нашего — гасим (наш собственный, el.click(), — не настоящий и проходит)
  root.addEventListener('click', (e) => {
    if (eat && e.isTrusted && Date.now() < eat) { eat = 0; e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  root.RtTap = { slow };
})(typeof globalThis !== 'undefined' ? globalThis : this);
