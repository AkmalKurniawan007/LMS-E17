// Test helper: resolves next-intl keys against the real message catalogs so
// render tests keep asserting the visible Indonesian (default) or English copy.
// Unknown keys fall back to the key itself, matching the old `k => k` mock.
const fs = require('node:fs');
const path = require('node:path');

const catalogs = {};
function catalog(locale) {
  const lang = locale === 'en' ? 'en' : 'id';
  if (!catalogs[lang]) {
    const file = path.join(__dirname, '..', 'src', 'messages', `${lang}.json`);
    catalogs[lang] = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  }
  return catalogs[lang];
}

function lookup(locale, namespace, key) {
  const parts = (namespace ? `${namespace}.${key}` : key).split('.');
  return parts.reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), catalog(locale));
}

function createTranslator(locale, namespace) {
  const t = (key, values) => {
    const message = lookup(locale, namespace, key);
    if (typeof message !== 'string') return key;
    if (!values) return message;
    return message.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match);
  };
  t.raw = (key) => {
    const message = lookup(locale, namespace, key);
    return message === undefined ? key : message;
  };
  t.rich = (key, values) => t(key, values);
  t.has = (key) => lookup(locale, namespace, key) !== undefined;
  return t;
}

/** Drop-in replacement for the `next-intl` module in transpiled-component tests. */
function nextIntlMock(getLocale = () => 'id') {
  return {
    useLocale: () => getLocale(),
    useTranslations: (namespace) => createTranslator(getLocale(), namespace),
  };
}

module.exports = { createTranslator, nextIntlMock };
