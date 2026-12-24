// JSON-хранилище: чтение при старте, отложенная атомарная запись.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const files = new Map();

function open(name, fallback) {
  const file = path.join(app.getPath('userData'), name + '.json');
  let data = fallback;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    // Повреждённый файл не затираем молча: оставляем копию.
    if (e.code !== 'ENOENT') try { fs.copyFileSync(file, file + '.broken'); } catch {}
  }
  if (!Array.isArray(fallback)) data = { ...fallback, ...data };
  const box = { data, file, timer: null };
  box.flush = () => {
    if (!box.timer) return;
    clearTimeout(box.timer);
    box.timer = null;
    fs.writeFileSync(file + '.tmp', JSON.stringify(box.data));
    fs.renameSync(file + '.tmp', file);
  };
  box.save = () => { box.timer ??= setTimeout(box.flush, 600); };
  files.set(name, box);
  return box;
}

const flushAll = () => { for (const f of files.values()) f.flush(); };

const DEFAULTS = {
  theme: 'system',
  accent: 'koi',
  motion: 'smooth',
  bookmarksBar: 'newtab',
  showHome: false,
  homepage: '',
  engine: 'plavnik',
  suggest: true,
  startup: 'newtab',
  downloadDir: '',
  askDownload: false,
  blockTrackers: true,
  gpc: true,
  clearOnExit: false,
  defaultZoom: 100,
  spellcheck: true,
  shortcuts: [
    { title: 'YouTube', url: 'https://www.youtube.com/' },
    { title: 'Википедия', url: 'https://ru.wikipedia.org/' },
    { title: 'Карты', url: 'https://www.openstreetmap.org/' },
    { title: 'GitHub', url: 'https://github.com/' },
    { title: 'Хабр', url: 'https://habr.com/' },
  ],
};

module.exports = { open, flushAll, DEFAULTS };
