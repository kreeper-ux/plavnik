'use strict';
let data = null;
const root = document.body;
const done = (r) => ui.cmd('popup', r);

// Держим карточку в пределах окна.
function put(card, at) {
  root.replaceChildren(card);
  const w = card.offsetWidth, h = card.offsetHeight;
  let x = at ? (at.right ? at.x - w : at.x) : (data.width - w) / 2;
  let y = at ? at.y : Math.max(60, data.height * 0.2);
  if (at && !at.right && x + w > data.width - 8) x = data.menu ? at.x - w : data.width - w - 8;
  if (y + h > data.height - 8) y = Math.max(8, data.height - h - 8);
  if (at?.right) card.style.right = Math.max(8, data.width - at.x) + 'px'; else card.style.left = Math.max(8, x) + 'px';
  card.style.top = y + 'px';
  card.style.maxHeight = data.height - 16 + 'px';
  card.style.transformOrigin = at?.right ? '100% 0' : '0 0';
}
const SHOW = {
  menu() {
    const zoom = (v) => el('div.zoomrow', {}, el('span', {}, 'Масштаб'),
      el('button.tool', { title: 'Мельче', onclick: () => ui.cmd('zoom', -1) }, icon('minus')), el('output', { id: 'zoom' }, v + '%'),
      el('button.tool', { title: 'Крупнее', onclick: () => ui.cmd('zoom', 1) }, icon('plus')), el('button.tool', { title: 'Во весь экран (F11)', onclick: () => ui.cmd('fullscreen') }, icon('full')));
    const hasIcons = data.items.some((i) => i.icon);
    const card = el('div.card.menu', { role: 'menu' }, data.items.map((i, n) => i.sep ? el('div.sep') : i.heading ? el('div.heading', {}, i.heading) : i.zoom ? zoom(i.zoom)
      : el('button.row' + (i.danger ? '.danger' : '') + (i.strong ? '.strong' : ''), { role: 'menuitem', disabled: !!i.disabled, onclick: () => done(n) },
        i.icon ? icon(i.icon) : hasIcons && el('i.gap'), el('span', {}, i.label), i.checked && icon('check'), i.key && el('kbd', {}, i.key))));
    put(card, data.at);
    root.tabIndex = -1; root.style.outline = '0'; root.focus();
  },
  dialog() {
    const fields = (data.fields || []).map((f) => el('input', { name: f.name, value: f.value || '', type: f.type || 'text', spellcheck: false }));
    const send = (id) => done({ id, values: Object.fromEntries(fields.map((i) => [i.name, i.value])) });
    const card = el('form.card.dialog', { role: 'dialog', onsubmit: (e) => { e.preventDefault(); const p = data.buttons.find((b) => b.primary); if (p && fields.length) send(p.id); } },
      el('h2', {}, data.title), data.text && el('p', {}, data.text), fields.map((i, n) => el('label', {}, data.fields[n].label, i)),
      el('div.actions', {}, data.buttons.map((b) => el('button.btn' + (b.primary ? '.primary' : ''), { type: 'button', onclick: () => send(b.id) }, b.label))));
    // Enter в поле должен отправлять форму, хотя кнопки у нас не submit.
    for (const i of fields) i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); card.onsubmit(e); } };
    put(card, data.at);
    if (fields[0]) { fields[0].focus(); fields[0].select(); } else { root.tabIndex = -1; root.style.outline = '0'; root.focus(); }
  },
  downloads(again) {
    const card = el('div.card.downloads', {}, el('h2', {}, 'Загрузки'),
      data.list.length ? data.list.map((d) => downloadRow(d, (id, a) => ui.cmd('download', id, a))) : el('p.empty', {}, 'Пока ничего не скачано.'),
      el('div.sep'), el('button.row', { onclick: () => ui.cmd('openPage', 'downloads') }, icon('download'), el('span', {}, 'Все загрузки')));
    if (again) card.style.animation = 'none';
    put(card, data.at);
  },
  suggest(again) {
    root.replaceChildren(el('div.card.suggest' + (again ? '.again' : ''), {}, data.items.map((i, n) => el('div.hit' + (n === data.index ? '.on' : ''), { onmousedown: (e) => { e.preventDefault(); if (e.button === 0) ui.cmd('pickSuggest', i.url); } },
      i.icon ? favicon(i.icon) : icon({ search: 'search', url: 'globe', bookmark: 'star', history: 'clock' }[i.type]), el('b', {}, i.title), el('small', {}, i.type === 'history' || i.type === 'bookmark' ? i.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : '')))));
  },
  find() {
    const out = el('output');
    const input = el('input', { value: data.text, placeholder: 'Найти на странице', spellcheck: false, ariaLabel: 'Найти на странице' });
    input.oninput = () => ui.cmd('find', input.value, true, true);
    input.onkeydown = (e) => { if (e.key === 'Enter') ui.cmd('find', input.value, !e.shiftKey, false); };
    const b = (n, t, f) => el('button.tool', { title: t, ariaLabel: t, onclick: f }, icon(n));
    root.replaceChildren(el('div.card.find', {}, input, out, b('up', 'Предыдущее', () => ui.cmd('find', input.value, false, false)), b('down', 'Следующее', () => ui.cmd('find', input.value, true, false)), b('close', 'Закрыть', () => ui.cmd('closeFind'))));
    input.focus(); input.select();
    if (input.value) input.oninput();
  },
  status() { root.replaceChildren(el('div.pill.status', {}, data.text)); },
  toast() { root.replaceChildren(el('div.pill.toast', { role: 'status' }, data.text)); },
};
ui.on('show', (d) => {
  const again = data && !root.classList.contains('leave') && data.type === d.type;
  data = { ...d, menu: d.type === 'menu' };
  root.classList.remove('leave');
  applyLook(d.look);
  SHOW[d.type](again);
});
ui.on('hide', () => root.classList.add('leave'));
ui.on('update', (d) => {
  Object.assign(data, d);
  if (d.zoom) { const z = document.getElementById('zoom'); if (z) z.textContent = d.zoom + '%'; }
  if (d.list) SHOW.downloads(true);
  if ('of' in d) { const o = document.querySelector('.find output'); if (o) { o.textContent = d.of == null ? '' : d.of ? `${d.at} из ${d.of}` : 'Не найдено'; o.parentNode.classList.toggle('none', d.of === 0); } }
});
const pops = new URLSearchParams(location.search).get('kind') === 'popup';
if (pops) {
  onmousedown = (e) => { if (!e.target.closest('.card')) done(null); };
  oncontextmenu = (e) => e.preventDefault();
  onkeydown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...document.querySelectorAll('.menu .row:not(:disabled)')];
    if (!rows.length) return;
    e.preventDefault();
    const i = rows.indexOf(document.activeElement);
    rows[e.key === 'ArrowDown' ? (i + 1) % rows.length : (i <= 0 ? rows.length : i) - 1].focus();
  };
}
