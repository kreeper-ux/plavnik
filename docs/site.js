'use strict';
// Ссылка скачивает файл сама; окно только подсказывает следующие шаги.
for (const a of document.querySelectorAll('.get')) a.addEventListener('click', () => document.getElementById('thanks').showModal());
if (!/Windows/.test(navigator.userAgent)) document.querySelector('.sys').textContent = 'Плавник работает только на компьютерах с Windows 10 и 11';

let color = '#e8502a';
const swatches = document.querySelectorAll('.pick button');
for (const b of swatches) {
  b.style.setProperty('--c', b.dataset.c);
  b.onclick = () => {
    for (const x of swatches) x.setAttribute('aria-pressed', x === b);
    color = b.dataset.c;
    document.documentElement.style.setProperty('--fin', color);
    document.querySelector('.logo svg').style.fill = color;
    draw();
  };
}

const back = document.getElementById('back'), front = document.getElementById('front');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const fin = new Path2D('M2.5 20C8.5 18.5 9 6.5 19.5 3c-2.6 6-1.8 12.5 2 17z');
let W, H, t = 0, last = 0, x = 0, v = 0, face = 1, goal = null, seen = true, raf = 0;
function size() {
  const r = Math.min(2, devicePixelRatio);
  W = back.clientWidth; H = back.clientHeight;
  for (const c of [back, front]) { c.width = W * r; c.height = H * r; c.getContext('2d').setTransform(r, 0, 0, r, 0, 0); }
  x ||= W * 0.2;
  draw();
}
const level = (px, layer) => H * [0.56, 0.66, 0.76][layer] + Math.sin(px * 0.005 + t * 0.6 + layer * 2) * 11 + Math.sin(px * 0.012 - t * 0.85 + layer) * 5 - Math.exp(-((px - x) ** 2) / 3000) * Math.min(12, Math.abs(v) * 0.05);
function wave(g, layer, fill) {
  g.beginPath(); g.moveTo(0, H);
  for (let p = 0; p <= W + 8; p += 8) g.lineTo(p, level(p, layer));
  g.lineTo(W, H); g.fillStyle = fill; g.fill();
}
function draw() {
  const b = back.getContext('2d'), f = front.getContext('2d');
  b.clearRect(0, 0, W, H); f.clearRect(0, 0, W, H);
  wave(b, 0, '#8dbcc7');
  f.globalAlpha = 0.72; wave(f, 1, '#4f93a3'); f.globalAlpha = 1;
  const s = Math.max(2.6, Math.min(4.6, W / 300));
  f.save(); f.translate(x, level(x, 2) + 8); f.rotate((level(x + 24, 2) - level(x - 24, 2)) / 60); f.scale(s * face, s); f.translate(-12, -20); f.fillStyle = color; f.fill(fin); f.restore();
  wave(f, 2, '#1d5563');
}
function step(now) {
  raf = 0;
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now; t += dt;
  const to = goal ?? W * (0.5 + 0.4 * Math.sin(t * 0.2 - 0.8));
  v = Math.max(-460, Math.min(460, v + ((to - x) * 1.5 - v * 2.1) * dt));
  x += v * dt;
  if (Math.abs(v) > 6) face += (Math.sign(v) - face) * Math.min(1, dt * 5);
  draw(); wake();
}
function wake() { if (!raf && seen && !document.hidden && !still.matches) raf = requestAnimationFrame(step); }
let idle;
addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; goal = e.clientX; clearTimeout(idle); idle = setTimeout(() => { goal = null; }, 4000); });
new IntersectionObserver((e) => { seen = e[0].isIntersecting; wake(); }).observe(front);
document.addEventListener('visibilitychange', wake);
new ResizeObserver(size).observe(back);
