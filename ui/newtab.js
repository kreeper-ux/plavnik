'use strict';
const $ = (id) => document.getElementById(id);
let info;
$('search').lastElementChild.append(icon('search'));
$('brand').append(icon('fin'));
$('search').onsubmit = (e) => {
  e.preventDefault();
  const v = $('q').value.trim();
  if (!v) return;
  dive();
  setTimeout(() => plavnik.call('open', v), still() ? 0 : 180);
};
$('water').onpointerdown = (e) => splash(e.clientX);

function render() {
  const s = info.settings;
  applyLook({ ...s, incognito: info.incognito });
  $('q').placeholder = 'Искать в интернете или ввести адрес';
  $('note').hidden = !info.incognito;
  $('sites').hidden = info.incognito;
  if (info.incognito) { $('title').textContent = 'Приватное окно'; document.title = 'Приватная вкладка'; }
  $('sites').replaceChildren(...s.shortcuts.map((x, i) => el('div.site', {},
    el('a', { href: x.url, title: x.url, draggable: false }, el('span.badge', {}, info.icons[x.url] ? favicon(info.icons[x.url]) : [...x.title][0]?.toUpperCase() || '?'), el('span', {}, x.title)),
    el('button.pen', { title: 'Изменить', ariaLabel: 'Изменить ' + x.title, onclick: () => edit(i) }, icon('edit')))),
  el('div.site', {}, el('button.add', { onclick: () => edit(-1) }, el('span.badge', {}, icon('plus')), el('span', {}, 'Добавить'))));
  colors();
}
function edit(i) {
  const d = $('edit'), f = d.firstElementChild, list = info.settings.shortcuts;
  f.elements.title.value = list[i]?.title || '';
  f.elements.url.value = list[i]?.url || '';
  $('drop').hidden = i < 0;
  $('bad').hidden = true;
  f.onsubmit = (e) => {
    const next = [...list];
    const act = e.submitter.value;
    if (act === 'drop') next.splice(i, 1);
    if (act === 'save') {
      let url = f.elements.url.value.trim();
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      try { if (!new URL(url).hostname.includes('.') && !/localhost/.test(url)) throw 0; url = new URL(url).href; } catch { e.preventDefault(); $('bad').hidden = false; return; }
      next.splice(i < 0 ? next.length : i, 1, { title: f.elements.title.value.trim(), url });
    }
    if (act !== 'cancel') plavnik.call('set', 'shortcuts', next);
  };
  d.showModal();
}
const load = async () => { info = await plavnik.call('info'); render(); };
plavnik.on('settings', load);
load();

// ——— Вода. Плавник плывёт за курсором, при поиске ныряет, от щелчка расходятся круги. ———
const cv = $('water'), g = cv.getContext('2d');
let W = 0, H = 0, col = {}, t = 0, last = 0, raf = 0;
const fin = { x: 0, v: 0, face: 1, depth: 1, target: null };
let rings = [];
const shape = new Path2D(FIN);
function colors() {
  // light-dark() вычисляем через реальный элемент: canvas переменных CSS не понимает
  const probe = el('i');
  document.body.append(probe);
  for (const k of ['water1', 'water2', 'water3', 'accent']) { probe.style.color = `var(--${k})`; col[k] = getComputedStyle(probe).color; }
  probe.remove();
  if (still()) draw(); else wake();
}
function size() {
  const r = devicePixelRatio;
  W = innerWidth; H = innerHeight;
  cv.width = W * r; cv.height = H * r;
  g.setTransform(r, 0, 0, r, 0, 0);
  fin.x ||= W * 0.72;
  if (still()) draw();
}
function level(x, layer) {
  const s = [1, 0.8, 1.2][layer];
  let y = Math.sin(x * 0.006 * s + t * 0.55 + layer * 2) * 9 + Math.sin(x * 0.013 * s - t * 0.8 + layer) * 4;
  const d = x - fin.x;
  y -= Math.exp(-d * d / 2600) * Math.min(12, Math.abs(fin.v) * 0.05) * (1 - fin.depth * 0.6);          // горб перед плавником
  const back = -d * Math.sign(fin.v || 1);
  if (back > 0) y += Math.sin(back * 0.07) * Math.exp(-back / 170) * Math.min(9, Math.abs(fin.v) * 0.045); // след
  for (const r of rings) { const e = Math.abs(x - r.x) - r.age * 260; y += Math.sin(e * 0.06) * Math.exp(-e * e / 5000) * 16 * Math.exp(-r.age * 1.7); }
  return H * [0.7, 0.745, 0.8][layer] + y;
}
function wave(layer, color) {
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W + 8; x += 8) g.lineTo(x, level(x, layer));
  g.lineTo(W, H);
  g.fillStyle = color;
  g.fill();
}
function draw() {
  g.clearRect(0, 0, W, H);
  wave(0, col.water1);
  const y = level(fin.x, 1);
  g.save();
  g.translate(fin.x, y + 8 + fin.depth * 74);
  g.rotate((level(fin.x + 24, 1) - level(fin.x - 24, 1)) / 60 + fin.v * 0.0004);
  g.scale(3.1 * fin.face, 3.1);
  g.translate(-12, -20);
  g.fillStyle = col.accent;
  g.fill(shape);
  g.restore();
  wave(1, col.water2);
  wave(2, col.water3);
}
function step(now) {
  raf = 0;
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now; t += dt;
  // Без курсора плавник сам неторопливо ходит туда-сюда.
  const goal = fin.target ?? W * (0.5 + 0.36 * Math.sin(t * 0.16 + 0.9));
  fin.v += ((goal - fin.x) * 1.6 - fin.v * 2.1) * dt;
  fin.v = Math.max(-420, Math.min(420, fin.v));
  fin.x += fin.v * dt;
  if (Math.abs(fin.v) > 6) fin.face += (Math.sign(fin.v) - fin.face) * Math.min(1, dt * 5);
  fin.depth += ((fin.diving ? 1 : 0) - fin.depth) * Math.min(1, dt * (fin.diving ? 9 : 2.6));
  rings = rings.filter((r) => (r.age += dt) < 3);
  draw();
  wake();
}
function wake() { if (!raf && !document.hidden && !still()) raf = requestAnimationFrame(step); }
function splash(x) {
  if (still()) return;
  rings.push({ x, age: 0 });
  dive();
  setTimeout(() => { fin.x = x; fin.v = 0; rings.push({ x, age: 0 }); fin.diving = false; }, 520);
}
function dive() { fin.diving = true; setTimeout(() => { fin.diving = false; }, 1500); }
let idle;
addEventListener('pointermove', (e) => { fin.target = e.clientX; clearTimeout(idle); idle = setTimeout(() => { fin.target = null; }, 4000); });
addEventListener('visibilitychange', () => { last = performance.now(); wake(); });
addEventListener('resize', size);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', colors);
if (still()) fin.depth = 0;
size();
