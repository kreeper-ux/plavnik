// Адресная строка: что ввёл человек — адрес или поисковый запрос.
const ENGINES = {
  plavnik: { name: 'Плавник', q: 'plavnik://browser/search?q=' },
  duck: { name: 'DuckDuckGo', q: 'https://duckduckgo.com/?q=', s: 'https://duckduckgo.com/ac/?type=list&q=' },
  yandex: { name: 'Яндекс', q: 'https://yandex.ru/search/?text=', s: 'https://suggest.yandex.ru/suggest-ff.cgi?part=' },
  brave: { name: 'Brave Search', q: 'https://search.brave.com/search?q=' },
  bing: { name: 'Bing', q: 'https://www.bing.com/search?q=', s: 'https://api.bing.com/osjson.aspx?query=' },
};
const PAGES = ['newtab', 'account', 'settings', 'history', 'bookmarks', 'downloads'];

const search = (text, engine) => (ENGINES[engine] || ENGINES.plavnik).q + encodeURIComponent(text);

// → { url, kind: 'url' | 'search', guessed } ; guessed = протокол подставили мы
function parse(input, engine) {
  const text = input.trim();
  if (!text) return null;
  if (text.startsWith(ENGINES.plavnik.q)) return { url: text, kind: 'url' };
  const internal = text.match(/^plavnik:\/\/(?:browser\/)?(\w+)\/?$/i);
  if (internal && PAGES.includes(internal[1].toLowerCase())) {
    return { url: 'plavnik://browser/' + internal[1].toLowerCase(), kind: 'url' };
  }
  if (/^(https?|file|view-source):\/*\S/i.test(text) || /^about:blank$/i.test(text) || /^data:\S/i.test(text)) {
    try { return { url: /^view-source/i.test(text) ? text : new URL(text).href, kind: 'url' }; } catch {}
  }
  if (/^[a-z]:[\\/]/i.test(text)) return { url: require('url').pathToFileURL(text).href, kind: 'url' };
  if (!/\s/.test(text) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !text.includes('@')) {
    const host = text.split(/[/?#]/)[0];
    const name = host.replace(/:\d{1,5}$/, '');
    const local = /^localhost$/i.test(name) || name.endsWith('.localhost');
    const ip = /^(\d{1,3}\.){3}\d{1,3}$/.test(name) || /^\[[\da-f:]+\]$/i.test(name);
    const domain = /^([\p{L}\d_]([\p{L}\d_-]*[\p{L}\d])?\.)+(\p{L}{2,}|xn--[a-z\d-]+)\.?$/iu.test(name);
    if (local || ip || domain) {
      try { return { url: new URL((local || ip ? 'http://' : 'https://') + text).href, kind: 'url', guessed: domain }; } catch {}
    }
  }
  return { url: search(text, engine), kind: 'search' };
}

module.exports = { ENGINES, search, parse };
