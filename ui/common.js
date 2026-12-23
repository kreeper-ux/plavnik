'use strict';
const PATHS = {
  back: 'M15 5l-7 7 7 7', forward: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  reload: 'M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4', home: 'M4 11l8-7 8 7M6 10v9h12v-9', star: 'M12 4l2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14', menu: 'M5 7h14M5 12h14M5 17h14', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', open: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.6-1.6',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.5l3 1.8', globe: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16',
  sound: 'M5 10v4h3l4 4V6l-4 4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', mute: 'M5 10v4h3l4 4V6l-4 4zM16 10l4 4M20 10l-4 4', window: 'M4 6h16v12H4zM4 10h16', screen: 'M4 5h16v11H4zM9 20h6M12 16v4',
  mask: 'M4 9c5-2 11-2 16 0 0 5-2 8-5 8-1.6 0-2-2-3-2s-1.4 2-3 2c-3 0-5-3-5-8zM8 12h1.500M14.5 12H16', undo: 'M8 6L4 10l4 4M4 10h10a5 5 0 0 1 0 10h-3', print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5', bar: 'M4 5h16v14H4zM4 10h16M8 7.500h3', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', exit: 'M14 4h5v16h-5M4 12h10M10 8l4 4-4 4',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5', paste: 'M8 5H5v15h14V5h-3M9 3h6v4H9z', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', edit: 'M4 20l1-4L16 5l3 3L8 19z', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01',
  pip: 'M4 5h16v14H4zM12 12h6v5h-6z', check: 'M5 12.500l4.5 4.500L19 7', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', folder: 'M4 6h6l2 2h8v11H4z', pause: 'M9 6v12M15 6v12', play: 'M8 5l11 7-11 7z', file: 'M6 3h8l4 4v14H6zM14 3v4h4', user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20c1-4 4-5.500 7.500-5.500S18.500 16 19.500 20',
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z', brush: 'M14 4l6 6-8 6-4-4zM8 12c-3 0-4 2-4 8 6 0 8-1 8-4', info: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8h.01', power: 'M12 4v8M7.5 7a7 7 0 1 0 9 0',
};
const FIN = 'M2.5 20C8.5 18.5 9 6.5 19.5 3c-2.6 6-1.8 12.5 2 17z';
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', name === 'fin' ? 'i fin' : 'i');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', name === 'fin' ? FIN : PATHS[name] || PATHS.globe);
  s.append(p);
  return s;
}
// el('button.primary', { onclick, title }, ...children) — весь текст вставляется как текст, не как HTML.
function el(sel, props = {}, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const n = document.createElement(tag || 'div');
  if (cls.length) n.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n[k] = v; else if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false));
  return n;
}
function favicon(src, fallback = 'globe') {
  if (!src) return icon(fallback);
  const img = el('img.fav', { src, alt: '', draggable: false, referrerPolicy: 'no-referrer' });
  img.onerror = () => img.replaceWith(icon(fallback));
  return img;
}
function applyLook(look) {
  const d = document.documentElement.dataset;
  d.accent = look.accent; d.motion = look.motion;
  if (look.incognito) d.private = ''; else delete d.private;
}
const still = () => document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return u; } };
function bytes(n) {
  if (!n) return '0 Б';
  const i = Math.min(4, Math.floor(Math.log2(n) / 10));
  return (n / 1024 ** i).toLocaleString('ru', { maximumFractionDigits: i > 1 ? 1 : 0 }) + ' ' + ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'][i];
}
function downloadRow(d, act) {
  const live = d.state === 'progressing' || d.state === 'paused';
  const pct = d.total ? Math.min(100, d.received / d.total * 100) : 0;
  const left = d.speed && d.total ? Math.ceil((d.total - d.received) / d.speed) : 0;
  const time = left > 3600 ? Math.round(left / 3600) + ' ч' : left > 60 ? Math.round(left / 60) + ' мин' : left + ' с';
  const text = { progressing: `${bytes(d.received)}${d.total ? ' из ' + bytes(d.total) : ''}${left ? ', осталось ' + time : ''}`, paused: 'Пауза, ' + bytes(d.received), completed: bytes(d.received || d.total), cancelled: 'Отменено', interrupted: 'Загрузка прервана' }[d.state];
  const b = (name, title, a) => el('button.tool', { title, ariaLabel: title, onclick: (e) => { e.stopPropagation(); act(d.id, a); } }, icon(name));
  return el('div.dl', { ondblclick: () => act(d.id, 'open') },
    icon('file'),
    el('div.dl-main', {}, d.state === 'completed' ? el('button.dl-name', { onclick: () => act(d.id, 'open'), title: 'Открыть файл' }, d.name) : el('div.dl-name', {}, d.name),
      live && el('progress', { max: 100, ...(d.total ? { value: pct } : {}) }), el('div.dl-text', {}, text)),
    d.state === 'progressing' && b('pause', 'Пауза', 'pause'), d.state === 'paused' && b('play', 'Продолжить', 'resume'),
    live && b('close', 'Отменить', 'cancel'), d.state === 'completed' && b('folder', 'Показать в папке', 'folder'),
    (d.state === 'interrupted' || d.state === 'cancelled') && b('reload', 'Скачать снова', 'retry'),
    !live && b('close', 'Убрать из списка', 'remove'));
}
