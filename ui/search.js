'use strict';
const $ = (id) => document.getElementById(id);
const query = (new URLSearchParams(location.search).get('q') || '').trim();
const call = plavnik.call;
let info;
$('logo').append(icon('fin'));
$('fin').append(icon('fin'));
$('search').lastElementChild.append(icon('search'));
$('q').value = query;
$('search').onsubmit = (e) => { e.preventDefault(); const v = $('q').value.trim(); if (v) call('open', v); };

const rich = (list) => list.map((p) => (p.hit ? el('b', {}, p.text) : p.text));
const join = (list) => list.map((p) => p.text).join('');
const badge = (url, ico) => el('i.badge', { ariaHidden: 'true' }, ico ? favicon(ico) : hostOf(url)[0].toUpperCase());
function where(u) {
  const url = new URL(u);
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch {}
  return el('span', {}, el('b', {}, hostOf(u)), path.split('/').filter(Boolean).map((p) => ' › ' + p).join(''));
}
const site = (s) => el('article.hit', {},
  el('a', { href: s.url }, el('div.where', {}, badge(s.url, s.icon), where(s.url)), el('h2', {}, join(s.title).trim() || hostOf(s.url))),
  s.text.length > 0 && el('p', {}, rich(s.text)));
const been = (list) => el('section.been', {}, el('h3', {}, 'Из вашей истории и закладок'),
  list.map((h) => el('a', { href: h.url }, h.icon ? favicon(h.icon) : icon(h.type === 'bookmark' ? 'star' : 'clock'), el('span', {}, h.title), el('small', {}, hostOf(h.url)))));
const others = (title) => el('section.else', {}, el('h2', {}, title),
  el('div.line', {}, info.engines.filter((e) => e.url).map((e) => el('a.btn', { href: e.url + encodeURIComponent(query) }, e.name))),
  el('p.from', {}, 'Сайты находит открытый некоммерческий индекс ', el('a', { href: 'https://mwmbl.org/' }, 'Mwmbl'), ' (CC BY-NC-SA 4.0), справку даёт Википедия.'));
function drawCard(c) {
  $('card').hidden = !c;
  if (!c) return;
  const img = c.image && el(/\.jpe?g(\?|$)/i.test(c.image) ? 'img.photo' : 'img', { src: c.image, alt: '', referrerPolicy: 'no-referrer' });
  if (img) img.onerror = () => img.remove();
  $('card').replaceChildren(...[img, el('div', {}, el('h2', {}, c.title), c.about && !c.text.toLowerCase().includes(c.about.toLowerCase().slice(0, 30)) && el('p.what', {}, c.about), el('p.text', {}, c.text),
    el('a.btn', { href: c.url }, 'Читать в Википедии'), el('small', {}, 'Текст: Википедия, ', el('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/deed.ru' }, 'CC BY-SA 4.0')))].filter(Boolean));
}
function draw(a) {
  const STEP = 12;
  const out = [];
  if (a.local.length) out.push(been(a.local));
  if (a.failed) out.push(el('section.note', {}, el('h1', {}, 'Поиск не ответил'), el('p', {}, 'Проверьте подключение к интернету и повторите. Или откройте этот же запрос в другом поисковике.'), el('button.btn.primary', { onclick: load }, 'Повторить')));
  else if (!a.sites.length) out.push(el('section.note', {}, el('h1', {}, 'Сайтов не нашлось'), el('p', {}, 'Попробуйте другие слова или запрос покороче.')));
  out.push(...a.sites.slice(0, STEP).map(site));
  if (a.sites.length > STEP) {
    const more = el('button.btn.more', { onclick: () => { const rest = a.sites.slice(STEP).map(site); more.replaceWith(...rest); rest[0].querySelector('a').focus(); } }, `Показать ещё ${a.sites.length - STEP}`);
    out.push(more);
  }
  out.push(others(a.sites.length > 4 ? 'Не нашли нужное? Поищите ещё в' : 'Поищите это ещё в'));
  out.forEach((n, i) => { n.style.animationDelay = Math.min(i, 8) * 30 + 'ms'; });
  $('main').className = 'in';
  $('main').replaceChildren(...out);
  drawCard(a.card);
}
async function load() {
  document.body.classList.add('busy');
  try { draw(await call('search', query)); } finally { document.body.classList.remove('busy'); }
}
async function start() {
  info = await call('info');
  applyLook({ ...info.settings, incognito: info.incognito });
  document.title = query ? query + ' — поиск Плавника' : 'Поиск Плавника';
  if (query) load(); else $('q').focus();
}
plavnik.on('settings', (s) => applyLook({ ...s, incognito: info?.incognito }));
start();
