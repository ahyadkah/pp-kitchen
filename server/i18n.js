'use strict';
// Перевод на сервере: тот же переводчик и словари, что в браузере (public/i18n.js, public/i18n/*.js).
// Нужен для того, что уходит клиенту мимо страницы: push-уведомления и SMS.
const path = require('node:path');
const I = require('../public/i18n.js');
for (const l of ['uz', 'en']) { try { require(path.join(__dirname, '..', 'public', 'i18n', l + '.js')); } catch (_) { /* словаря ещё нет — остаётся русский */ } }

const LANGS = Object.keys(I.LANGS);
const norm = (l) => (LANGS.includes(l) ? l : 'ru');
/** Перевести строку (ru — без изменений). */
const tr = (text, lang) => I.tr(text, norm(lang));
/** Для SMS на латинице — обычный апостроф вместо ‘ и ʼ: так сообщение остаётся в кодировке GSM (160 знаков, а не 70). */
const smsSafe = (text) => String(text).replace(/[‘’ʻʼ`]/g, "'");
module.exports = { LANGS, norm, tr, toCyr: I.toCyr, smsSafe };
