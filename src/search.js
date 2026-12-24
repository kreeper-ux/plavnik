// Поиск Плавника: сайты из открытого некоммерческого индекса Mwmbl, справка из Википедии.
// Запрос уходит только им, без cookie. Ответы держим в памяти сессии, чтобы «Назад» срабатывал сразу.
const WEB = 'https://api.mwmbl.org/api/v1/search/?s=';
const caches = new WeakMap();

const plain = (s) => String(s || '').normalize('NFD').replace(/\u0301/g, '').normalize('NFC').toLowerCase().replace(/ё/g, 'е');
const words = (s) => plain(s).match(/[\p{L}\d]+/gu) || [];
// «теоремы» и «теорема» — одно слово: сравниваем начало, окончания не важны.
const same = (a, b) => { const n = Math.max(3, Math.min(a.length, b.length) - 2); return a === b || (Math.abs(a.length - b.length) < 4 && Math.min(a.length, b.length) > 3 && a.slice(0, n) === b.slice(0, n)); };
// Справку показываем, только если статья ровно о том, что спросили.
const about = (title, query) => {
  const q = words(query);
  return [title, title.split(',')[0]].some((t) => {
    const w = words(t.replace(/\(.*?\)/g, ''));
    return w.length === q.length && q.every((x) => w.some((y) => same(x, y)));
  });
};

const wikiLang = (t) => (/[\u0590-\u05ff]/.test(t) ? 'he' : /[іїєґ]/i.test(t) ? 'uk' : 'ru');
const suggestUrl = (t) => `https://${wikiLang(t)}.wikipedia.org/w/api.php?action=opensearch&format=json&limit=6&search=${encodeURIComponent(t)}`;

async function get(ses, url, ms) {
  const r = await ses.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

const bare = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const parts = (list) => (Array.isArray(list) ? list : []).map((p) => ({ text: String(p.value || ''), hit: !!p.is_bold }));
async function web(ses, query) {
  const seen = new Set();
  const out = [];
  for (const r of await get(ses, WEB + encodeURIComponent(query), 9000)) {
    if (!/^https?:\/\//i.test(r.url) || !URL.canParse(r.url) || seen.has(bare(r.url))) continue;
    seen.add(bare(r.url));
    out.push({ url: r.url, title: parts(r.title), text: parts(r.extract) });
  }
  return out;
}

async function article(ses, lang, query) {
  const p = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, generator: 'search', gsrsearch: query, gsrlimit: 3, gsrprop: 'redirecttitle', prop: 'extracts|pageimages|info|description', exintro: 1, explaintext: 1, exchars: 300, exlimit: 3, piprop: 'thumbnail', pithumbsize: 480, inprop: 'url' });
  const pages = (await get(ses, `https://${lang}.wikipedia.org/w/api.php?${p}`, 5000)).query?.pages || [];
  const hit = pages.sort((a, b) => a.index - b.index).find((x) => x.extract && (about(x.title, query) || (x.redirecttitle && about(x.redirecttitle, query))));
  return hit && { title: hit.title, about: hit.description || '', text: hit.extract.replace(/\u0301/g, '').replace(/\s*\n+\s*/g, ' '), url: hit.fullurl, image: hit.thumbnail?.source || '' };
}
async function wiki(ses, query) {
  const lang = wikiLang(query);
  const langs = /[\p{Script=Cyrillic}\u0590-\u05ff]/u.test(query) ? [lang] : [lang, 'en'];
  const found = await Promise.all(langs.map((l) => article(ses, l, query).catch(() => null)));
  return found.find(Boolean) || null;
}

async function search(ses, query) {
  query = query.trim().slice(0, 400);
  if (!query) return { sites: [], card: null, failed: false };
  if (!caches.has(ses)) caches.set(ses, new Map());
  const cache = caches.get(ses);
  if (cache.has(query)) return cache.get(query);
  const [sites, card] = await Promise.all([web(ses, query).catch(() => null), wiki(ses, query).catch(() => null)]);
  const answer = { sites: sites || [], card, failed: !sites };
  if (sites) {
    cache.set(query, answer);
    if (cache.size > 40) cache.delete(cache.keys().next().value);
  }
  return answer;
}

const forget = (ses) => caches.delete(ses);

module.exports = { search, suggestUrl, about, forget };
