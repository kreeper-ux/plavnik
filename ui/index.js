'use strict';
const $ = (id) => document.getElementById(id);
let state = null;
const nodes = new Map();
let heldWidth = 0;   // пока курсор над полосой, закрытие не меняет ширину: крестик остаётся под мышью
let dragging = null;

for (const [id, name] of Object.entries({ plus: 'plus', back: 'back', forward: 'forward', home: 'home', star: 'star', downloads: 'download', menu: 'menu' })) $(id).append(icon(name));
$('swim').append(icon('fin'));

// ——— Вкладки ———
const PIN = 44;
function tabWidth() {
  const pins = state.tabs.filter((t) => t.pinned).length;
  const rest = state.tabs.length - pins;
  const room = $('strip').clientWidth - 8 - 46 - 60 - pins * PIN;
  return Math.max(34, Math.min(232, heldWidth || Infinity, room / Math.max(1, rest)));
}
function place(order = state.tabs) {
  const w = tabWidth();
  let x = 0;
  for (const t of order) {
    const n = nodes.get(t.id);
    const width = t.pinned ? PIN : w;
    if (!n) continue;
    n.x = x; n.w = width;
    n.el.style.width = width + 'px';
    n.el.classList.toggle('narrow', width < 76);
    if (dragging?.id !== t.id) n.el.style.transform = `translateX(${x}px)`;
    if (t.id === state.active) {
      $('glider').style.width = width + 'px';
      $('glider').style.transform = `translateX(${dragging?.id === t.id ? dragging.x : x}px)`;
    }
    x += width;
  }
  $('tabs').style.width = x + 'px';
}
function makeTab(t) {
  const ico = el('span.ico');
  const name = el('span.name');
  const snd = el('button.snd', { title: 'Звук вкладки', tabIndex: -1, onclick: (e) => { e.stopPropagation(); ui.cmd('mute', t.id); } });
  const x = el('button.x', { title: 'Закрыть (Ctrl+W)', ariaLabel: 'Закрыть вкладку', tabIndex: -1, onclick: () => { heldWidth = nodes.get(t.id).w; ui.cmd('close', t.id); } }, icon('close'));
  const n = el('div.tab.enter', { role: 'tab', tabIndex: 0 }, ico, name, snd, x);
  n.onauxclick = (e) => { if (e.button === 1) { heldWidth = nodes.get(t.id).w; ui.cmd('close', t.id); } };
  n.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
  n.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') ui.cmd('activate', t.id); };
  n.oncontextmenu = (e) => ui.cmd('tabMenu', t.id, { x: e.clientX, y: e.clientY });
  n.onpointerdown = (e) => startDrag(e, t.id);
  return { el: n, ico, name, snd };
}
function startDrag(e, id) {
  if (e.button !== 0 || e.target.closest('.x, .snd')) return;
  if (id !== state.active) ui.cmd('activate', id);
  const n = nodes.get(id);
  const from = e.clientX, base = n.x;
  n.el.setPointerCapture(e.pointerId);
  let order = null;
  n.el.onpointermove = (m) => {
    const dx = m.clientX - from;
    if (!dragging && Math.abs(dx) < 5) return;
    if (!dragging) { dragging = { id, x: base }; n.el.classList.add('drag'); $('glider').style.transition = 'none'; }
    const max = $('tabs').offsetWidth - n.w;
    dragging.x = Math.max(0, Math.min(max, base + dx));
    n.el.style.transform = `translateX(${dragging.x}px)`;
    const me = state.tabs.find((t) => t.id === id);
    const group = state.tabs.filter((t) => t.pinned === me.pinned && t.id !== id);
    const start = me.pinned ? 0 : state.tabs.filter((t) => t.pinned).length * PIN;
    const at = Math.max(0, Math.min(group.length, Math.round((dragging.x - start) / n.w)));
    group.splice(at, 0, me);
    const others = state.tabs.filter((t) => t.pinned !== me.pinned);
    order = me.pinned ? [...group, ...others] : [...others, ...group];
    place(order);
  };
  n.el.onpointerup = n.el.onpointercancel = () => {
    n.el.onpointermove = n.el.onpointerup = n.el.onpointercancel = null;
    if (!dragging) return;
    dragging = null;
    n.el.classList.remove('drag');
    $('glider').style.transition = '';
    if (order) { state.tabs = order; ui.cmd('move', id, order.findIndex((t) => t.id === id)); }
    place();
  };
}
function renderTabs() {
  const live = new Set(state.tabs.map((t) => t.id));
  for (const [id, n] of nodes) if (!live.has(id)) {
    nodes.delete(id);
    n.el.classList.add('gone');
    n.el.style.width = '0px';
    setTimeout(() => n.el.remove(), 280);
  }
  const first = !nodes.size;
  let x = 0;
  const w = tabWidth();
  const fresh = [];
  for (const t of state.tabs) {
    let n = nodes.get(t.id);
    if (!n) {
      n = makeTab(t);
      nodes.set(t.id, n);
      n.el.style.transform = `translateX(${x}px)`;
      n.el.style.width = first ? w + 'px' : '0px';
      $('tabs').append(n.el);
      fresh.push(n.el);
    }
    x += t.pinned ? PIN : w;
    const title = t.title || (t.internal ? 'Новая вкладка' : 'Загрузка…');
    if (n.name.textContent !== title) { n.name.textContent = title; n.el.title = title; }
    const key = t.loading ? '~load' : t.icon || (t.internal ? '~fin' : '~globe');
    if (n.key !== key) {
      n.key = key;
      const i = t.loading ? icon('fin') : favicon(t.icon, t.internal ? 'fin' : 'globe');
      if (t.loading) i.classList.add('load');
      n.ico.replaceChildren(i);
    }
    n.el.classList.toggle('on', t.id === state.active);
    n.el.classList.toggle('pinned', t.pinned);
    n.el.setAttribute('aria-selected', t.id === state.active);
    n.snd.hidden = !(t.audible || t.muted);
    if (n.muted !== t.muted) { n.muted = t.muted; n.snd.replaceChildren(icon(t.muted ? 'mute' : 'sound')); }
  }
  if (first) $('glider').style.transition = 'none';
  void $('tabs').offsetWidth;
  for (const f of fresh) f.classList.remove('enter');
  if (!dragging) place();
  if (first) { void $('glider').offsetWidth; $('glider').style.transition = ''; }
}
$('strip').onpointerleave = () => { if (heldWidth) { heldWidth = 0; place(); } };
addEventListener('resize', () => { heldWidth = 0; if (state) place(); });
$('plus').onclick = () => { heldWidth = 0; ui.cmd('newTab'); };

// ——— Полоса загрузки ———
let swim = null;
function progress(on) {
  const box = $('swim');
  if (on === !!swim) return;
  if (on) {
    box.classList.add('go');
    const o = { duration: still() ? 1 : 9000, easing: 'cubic-bezier(.05,.7,.2,1)', fill: 'forwards' };
    const w = box.clientWidth * 0.86;
    swim = [box.firstChild.animate({ transform: ['scaleX(0)', 'scaleX(.86)'] }, o), box.lastChild.animate({ transform: ['translateX(0)', `translateX(${w}px)`] }, o)];
  } else {
    const [a, b] = swim;
    swim = null;
    const at = new DOMMatrix(getComputedStyle(box.firstChild).transform).a;
    const o = { duration: still() ? 1 : 260, easing: 'ease-out', fill: 'forwards' };
    a.cancel(); b.cancel();
    box.firstChild.animate({ transform: [`scaleX(${at})`, 'scaleX(1)'] }, o);
    box.lastChild.animate({ transform: [`translateX(${at * box.clientWidth}px)`, `translateX(${box.clientWidth + 14}px)`] }, o);
    box.classList.remove('go');
  }
}

// ——— Адресная строка ———
const url = $('url');
let items = [], index = 0, typed = '', seq = 0, editing = false, lastUrl = null, lastActive = null;
// На странице нашего поиска в строке виден сам запрос, а не служебный адрес.
const shown = () => { const m = /^plavnik:\/\/browser\/search\?q=(.*)$/.exec(state.url); try { return m ? decodeURIComponent(m[1]) : state.url; } catch { return state.url; } };
function showUrl() {
  const u = shown();
  url.value = u;
  const m = u === state.url && /^(https?:\/\/)(?:www\.)?([^/?#]+)(.*)$/.exec(u);
  let rest = m ? m[3] : u;
  if (u === state.url) try { rest = decodeURI(rest); } catch {}
  $('pretty').replaceChildren(...(u !== state.url ? [el('b', {}, u)] : m ? [m[1] === 'http://' ? 'http://' : '', el('b', {}, m[2]), rest === '/' ? '' : rest] : [rest.replace(/^plavnik:\/\/browser\//, 'plavnik://')]));
}
function closeList() { seq++; items = []; index = 0; ui.cmd('hideSuggest'); }
function drawList() {
  const r = $('omni').getBoundingClientRect();
  ui.cmd('showSuggest', items, index, { x: r.x, y: r.bottom - 8, width: r.width });
}
url.onfocus = () => setTimeout(() => { if (!editing) url.select(); }, 0);
url.onblur = () => { setTimeout(() => { if (document.activeElement !== url || !document.hasFocus()) { closeList(); if (!editing) showUrl(); } }, 160); if (url.value === '' || url.value === shown()) editing = false; };
url.oninput = async (e) => {
  editing = true;
  typed = url.value;
  if (!typed.trim()) return closeList();
  const my = ++seq;
  const list = await ui.ask('suggest', typed);
  if (my !== seq || document.activeElement !== url) return;
  items = list; index = 0;
  // Дописываем адрес, на который человек уже ходил: «gi» → «github.com»
  const best = list[1];
  if (e.inputType === 'insertText' && best && best.type !== 'search' && url.selectionStart === typed.length && !/\s/.test(typed)) {
    const bare = best.url.replace(/^https?:\/\/(www\.)?/, '');
    const host = bare.split('/')[0];
    if (host.toLowerCase().startsWith(typed.toLowerCase()) && host.length > typed.length) {
      url.value = typed + host.slice(typed.length);
      url.setSelectionRange(typed.length, url.value.length);
      items = [{ type: 'url', title: host, url: best.url.split('/').slice(0, 3).join('/') + '/', icon: best.icon }, ...list.filter((i) => new URL(i.url).pathname !== '/' || hostOf(i.url) !== host.replace(/^www\./, ''))].slice(0, 9);
    }
  }
  drawList();
};
url.onkeydown = (e) => {
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
    e.preventDefault();
    index = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    const i = items[index];
    url.value = index === 0 ? typed : i.type === 'search' ? i.title : i.url;
    drawList();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const text = url.value;
    const pick = items[index];
    const go = pick && (index > 0 || (text !== typed && pick.type === 'url')) ? pick.url : e.ctrlKey && /^[\w-]+$/.test(text) ? `https://www.${text}.com/` : text;
    editing = false;
    closeList();
    url.blur();
    ui.cmd('open', go, { newTab: e.altKey });
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (items.length) { url.value = typed; closeList(); } else { editing = false; showUrl(); url.blur(); ui.cmd('focusPage'); }
  }
};
url.oncontextmenu = (e) => { e.preventDefault(); ui.cmd('fieldMenu', { x: e.clientX, y: e.clientY }, url.selectionStart !== url.selectionEnd); };
ui.on('picked', () => { editing = false; items = []; url.blur(); });
ui.on('focus-bar', () => { url.focus(); url.select(); });

// ——— Кнопки ———
const under = (n, right) => { const r = n.getBoundingClientRect(); return { x: right ? r.right : r.x, y: r.bottom + 4, right: !!right }; };
$('back').onclick = () => ui.cmd('back');
$('forward').onclick = () => ui.cmd('forward');
$('back').oncontextmenu = (e) => ui.cmd('historyMenu', -1, under(e.currentTarget));
$('forward').oncontextmenu = (e) => ui.cmd('historyMenu', 1, under(e.currentTarget));
$('reload').onclick = (e) => (state.loading ? ui.cmd('stop') : ui.cmd('reload', e.shiftKey));
$('home').onclick = () => ui.cmd('home');
$('site').onclick = (e) => ui.cmd('siteInfo', under(e.currentTarget));
$('star').onclick = (e) => ui.cmd('star', under(e.currentTarget, true));
$('zoom').onclick = () => ui.cmd('zoom', 0);
$('downloads').onclick = () => ui.cmd('downloads');
$('account').onclick = () => ui.cmd('openPage', 'account');
$('menu').onclick = (e) => ui.cmd('mainMenu', under(e.currentTarget, true));

function renderMarks() {
  $('marks').hidden = !state.marksVisible;
  if (!state.marksVisible) return;
  const key = JSON.stringify(state.marks);
  if (key === renderMarks.key) return;
  renderMarks.key = key;
  $('marks').replaceChildren(...(state.marks.length ? state.marks.map((b) => el('button', {
    title: b.title + '\n' + b.url,
    onclick: (e) => ui.cmd('openUrl', b.url, e.ctrlKey),
    onauxclick: (e) => e.button === 1 && ui.cmd('openUrl', b.url, true),
    oncontextmenu: (e) => ui.cmd('markMenu', b.url, { x: e.clientX, y: e.clientY }),
  }, favicon(b.icon), el('span', {}, b.title))) : [el('p', {}, 'Здесь будут закладки. Нажмите звёздочку в адресной строке, чтобы добавить сайт.')]));
}

ui.on('state', (s) => {
  const was = state;
  state = s;
  applyLook(s.look);
  document.body.classList.toggle('full', s.full);
  renderTabs();
  $('back').disabled = !s.back;
  $('forward').disabled = !s.forward;
  if (!was || was.loading !== s.loading) {
    $('reload').replaceChildren(icon(s.loading ? 'close' : 'reload'));
    $('reload').title = s.loading ? 'Остановить (Esc)' : 'Обновить (Ctrl+R)';
  }
  if (was && was.active !== s.active && swim) { for (const a of swim) a.cancel(); swim = null; $('swim').classList.remove('go'); }
  progress(s.loading);
  $('home').hidden = !s.home;
  $('private').hidden = !s.look.incognito;
  if (lastUrl !== s.url || lastActive !== s.active) {
    if (lastActive !== s.active) { editing = false; }
    lastUrl = s.url; lastActive = s.active;
    if (!editing) showUrl();
  }
  const kind = !s.url ? 'fin' : s.failed ? 'info' : s.url.startsWith('https:') ? 'lock' : s.url.startsWith('http:') ? 'open' : s.url.startsWith('plavnik:') ? 'fin' : 'info';
  if ($('site').dataset.kind !== kind) { $('site').dataset.kind = kind; $('site').replaceChildren(icon(kind)); $('site').classList.toggle('bad', kind === 'open'); }
  if (was && was.active === s.active && was.url === s.url && !was.marked && s.marked) { $('star').classList.remove('pop'); void $('star').offsetWidth; $('star').classList.add('pop'); }
  $('star').classList.toggle('on', s.marked);
  $('star').hidden = !s.url;
  $('zoom').hidden = s.zoom === s.baseZoom;
  $('zoom').textContent = s.zoom + '%';
  const who = JSON.stringify(s.account);
  if ($('account').dataset.who !== who) {
    $('account').dataset.who = who;
    const b = s.account && el('b', {}, [...s.account.name][0].toUpperCase());
    if (b) b.dataset.accent = s.account.color;
    $('account').replaceChildren(b || icon('user'));
    $('account').title = s.account ? 'Аккаунт: ' + s.account.name : 'Войти в аккаунт';
  }
  renderMarks();
});
ui.on('downloads', (d) => { $('downloads').hidden = false; $('downloads').classList.toggle('busy', d.active > 0); $('downloads').style.setProperty('--p', d.progress); });
