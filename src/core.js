// Общие данные браузера и настройка сессий: история, закладки, загрузки, разрешения.
const { app, session, net, nativeTheme, desktopCapturer, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { open, DEFAULTS } = require('./store');
const { blocked } = require('./blocklist');
const { ENGINES, parse } = require('./address');
const { suggestUrl, forget } = require('./search');

const UI_DIR = path.join(__dirname, '..', 'ui');
const PAGE_FILES = { newtab: 'newtab.html', search: 'search.html', account: 'manage.html', settings: 'manage.html', history: 'manage.html', bookmarks: 'manage.html', downloads: 'manage.html' };

const core = {
  windows: new Set(),
  downloads: [],
  tabByWc: new Map(),
};

core.load = () => {
  core.settings = open('settings', structuredClone(DEFAULTS));
  // Свой поиск появился в 1.2: один раз переводим на него тех, у кого был Google или прежний DuckDuckGo по умолчанию.
  const s = core.settings.data;
  if (!s.ownSearch) { if (s.engine === 'duck' || !ENGINES[s.engine]) s.engine = 'plavnik'; s.ownSearch = true; core.settings.save(); }
  core.history = open('history', []);
  core.bookmarks = open('bookmarks', []);
  core.favicons = open('favicons', {});
  core.permissions = open('permissions', {});
  core.sessionFile = open('session', { windows: [] });
  core.downloadLog = open('downloads', []);
  core.downloads = core.downloadLog.data.map((d) => (d.state === 'completed' ? d : { ...d, state: d.state === 'cancelled' ? 'cancelled' : 'interrupted' }));
  nativeTheme.themeSource = core.settings.data.theme;
};

// ——— Настройки ———
const VALID = {
  theme: ['system', 'light', 'dark'],
  accent: ['koi', 'lagoon', 'kelp', 'medusa', 'amber'],
  motion: ['smooth', 'fast', 'off'],
  bookmarksBar: ['always', 'newtab', 'never'],
  engine: Object.keys(ENGINES),
  startup: ['newtab', 'restore', 'home'],
};
core.setSetting = (key, value) => {
  if (!(key in DEFAULTS)) return;
  if (VALID[key] && !VALID[key].includes(value)) return;
  if (typeof value !== typeof DEFAULTS[key]) return;
  if (key === 'shortcuts') {
    if (!Array.isArray(value)) return;
    value = value.slice(0, 24).map((s) => ({ title: String(s.title).slice(0, 80), url: String(s.url) })).filter((s) => /^https?:/i.test(s.url));
  }
  core.settings.data[key] = value;
  core.settings.save();
  core.account.settingsTouched();
  if (key === 'theme') nativeTheme.themeSource = value;
  if (key === 'spellcheck') for (const s of core.sessions) s.setSpellCheckerEnabled(value);
  core.broadcast('settings', core.settings.data);
  for (const w of core.windows) w.settingsChanged();
};

// Событие всем открытым страницам браузера (настройки, история, …)
core.broadcast = (name, data) => {
  for (const tab of core.tabByWc.values()) if (tab.wc && !tab.wc.isDestroyed() && tab.url.startsWith('plavnik:')) tab.wc.send(name, data);
};

// ——— История ———
core.addHistory = (url, title) => {
  if (!/^https?:/.test(url)) return;
  const list = core.history.data;
  const last = list[list.length - 1];
  if (last && last.url === url) last.time = Date.now();
  else list.push({ url, title: title || url, time: Date.now() });
  if (list.length > 20000) list.splice(0, list.length - 20000);
  core.history.save();
  core.account.touch();
};
core.titleHistory = (url, title) => {
  const list = core.history.data;
  for (let i = list.length - 1; i >= Math.max(0, list.length - 30); i--) {
    if (list[i].url === url) { list[i].title = title; core.history.save(); return; }
  }
};
core.icon = (url) => { try { return core.favicons.data[new URL(url).hostname] || ''; } catch { return ''; } };
core.setIcon = (url, icon) => {
  if (!/^https?:/.test(icon)) return;
  try { core.favicons.data[new URL(url).hostname] = icon; core.favicons.save(); } catch {}
};

// ——— Закладки ———
core.findBookmark = (url) => core.bookmarks.data.find((b) => b.url === url);
core.bookmarksChanged = () => {
  core.bookmarks.save();
  core.account.touch();
  core.broadcast('bookmarks');
  for (const w of core.windows) w.push();
};
core.saveBookmark = (url, title, oldUrl = url) => {
  const existing = core.findBookmark(oldUrl);
  if (existing && oldUrl !== url) core.account.bury('b', oldUrl);
  if (existing) Object.assign(existing, { url, title, mod: Date.now() });
  else core.bookmarks.data.push({ url, title, time: Date.now() });
  core.bookmarksChanged();
};
core.removeBookmark = (url) => {
  core.account.bury('b', url);
  core.bookmarks.data = core.bookmarks.data.filter((b) => b.url !== url);
  core.bookmarksChanged();
};

// ——— Подсказки адресной строки ———
core.local = (text, limit = 5) => {
  const words = text.toLowerCase().trim().split(/\s+/);
  const hit = (x) => { const hay = (x.title + ' ' + x.url).toLowerCase(); return words.every((w) => hay.includes(w)); };
  const bare = (u) => u.replace(/^https?:\/\/(www\.)?/, '');

  const scored = new Map();
  const now = Date.now();
  for (const h of core.history.data) {
    if (!hit(h)) continue;
    const e = scored.get(h.url) || { type: 'history', url: h.url, score: 0 };
    e.title = h.title;
    e.score += 1 / (1 + (now - h.time) / 864e5 / 7);
    scored.set(h.url, e);
  }
  for (const b of core.bookmarks.data) if (hit(b)) {
    scored.set(b.url, { type: 'bookmark', url: b.url, title: b.title, score: (scored.get(b.url)?.score || 0) + 3 });
  }
  for (const e of scored.values()) {
    if (bare(e.url).toLowerCase().startsWith(words[0])) e.score += 10;
    if (new URL(e.url).pathname === '/') e.score += 1;
  }
  return [...scored.values()].sort((a, b) => b.score - a.score).slice(0, limit)
    .map((e) => ({ ...e, icon: core.icon(e.url) }));
};
core.suggest = async (text, win) => {
  const s = core.settings.data;
  const engine = ENGINES[s.engine];
  const target = parse(text, s.engine);
  if (!target) return [];
  const local = core.local(text);
  const from = s.engine === 'plavnik' ? suggestUrl(text.trim()) : engine.s && engine.s + encodeURIComponent(text);

  const first = { type: target.kind, url: target.url, title: text.trim() };
  let remote = [];
  // Запросы к поисковику не отправляем в приватном окне и для явных адресов.
  if (from && s.suggest && !win.incognito && target.kind === 'search') {
    try {
      const r = await win.session.fetch(from, { signal: AbortSignal.timeout(900), credentials: 'omit' });
      const charset = /charset=([\w-]+)/i.exec(r.headers.get('content-type') || '')?.[1] || 'utf-8';
      const json = JSON.parse(new TextDecoder(charset).decode(await r.arrayBuffer()));
      remote = json[1].filter((t) => typeof t === 'string' && t.toLowerCase() !== text.trim().toLowerCase()).slice(0, 5)
        .map((t) => ({ type: 'search', title: t, url: engine.q + encodeURIComponent(t) }));
    } catch {}
  }
  return [first, ...local.filter((e) => e.url !== first.url), ...remote].slice(0, 9);
};

// ——— Загрузки ———
const uniquePath = (dir, name) => {
  const { name: base, ext } = path.parse(name);
  let p = path.join(dir, name);
  const taken = (f) => fs.existsSync(f) || core.downloads.some((d) => d.path === f && d.state === 'progressing');
  for (let i = 1; taken(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
};
const items = new Map();
core.downloadsChanged = (persist) => {
  if (persist) {
    core.downloadLog.data = core.downloads.filter((d) => !d.private).slice(0, 200);
    core.downloadLog.save();
  }
  core.broadcast('downloads');
  for (const w of core.windows) w.downloadsChanged();
};
core.visibleDownloads = (incognito) => core.downloads.filter((d) => incognito || !d.private);
function onDownload(item, wc, incognito) {
  const s = core.settings.data;
  const dir = s.downloadDir && fs.existsSync(s.downloadDir) ? s.downloadDir : app.getPath('downloads');
  const target = uniquePath(dir, item.getFilename());
  if (s.askDownload) item.setSaveDialogOptions({ defaultPath: target });
  else item.setSavePath(target);
  const d = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), name: path.basename(target), path: target, url: item.getURL(), total: item.getTotalBytes(), received: 0, speed: 0, state: 'progressing', time: Date.now(), private: incognito };
  items.set(d.id, item);
  core.downloads.unshift(d);
  let tick = 0;
  const sync = () => {
    if (item.getSavePath()) { d.path = item.getSavePath(); d.name = path.basename(d.path); }
    d.received = item.getReceivedBytes();
    d.total = item.getTotalBytes();
  };
  item.on('updated', (_e, state) => {
    sync();
    d.speed = item.getCurrentBytesPerSecond();
    d.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
    if (Date.now() - tick > 200) { tick = Date.now(); core.downloadsChanged(); }
  });
  item.once('done', (_e, state) => {
    sync();
    d.state = state;
    items.delete(d.id);
    core.downloadsChanged(true);
  });
  core.downloadsChanged(true);
  const tab = wc && core.tabByWc.get(wc.id);
  // Вкладка, открытая только ради файла, больше не нужна.
  if (tab && !wc.getURL() && tab.opener) tab.win.closeTab(tab.id);
  (tab?.win || core.lastWindow())?.showDownloads();
}
core.downloadAction = async (id, action) => {
  const d = core.downloads.find((x) => x.id === id);
  if (!d) return;
  const item = items.get(id);
  if (action === 'pause') { item?.pause(); if (item) d.state = 'paused'; }
  if (action === 'resume') { item?.resume(); if (item) d.state = 'progressing'; }
  if (action === 'cancel') item?.cancel();
  if (action === 'open' && d.state === 'completed') return shell.openPath(d.path);
  if (action === 'folder') return shell.showItemInFolder(d.path);
  if (action === 'retry') core.lastWindow()?.session.downloadURL(d.url);
  if (action === 'retry' || action === 'remove') { item?.cancel(); core.downloads = core.downloads.filter((x) => x !== d); }
  core.downloadsChanged(true);
};
core.clearDownloads = () => { core.downloads = core.downloads.filter((d) => items.has(d.id)); core.downloadsChanged(true); };

core.lastWindow = () => [...core.windows].sort((a, b) => b.focusedAt - a.focusedAt)[0];

// ——— Сессии ———
core.sessions = new Set();
const ALWAYS = ['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'keyboardLock'];
const ASK = { media: 'камеру и микрофон', geolocation: 'ваше местоположение', notifications: 'уведомления', 'clipboard-read': 'буфер обмена', midi: 'MIDI-устройства', midiSysex: 'MIDI-устройства', 'idle-detection': 'данные о вашей активности', 'storage-access': 'свои файлы cookie на этом сайте' };
core.ASK = ASK;

// Вход Google отклоняет браузер, который похож на Chrome, но им не является. Там называем себя полностью: Plavnik и Electron.
const SIGN_IN = ['accounts.google.com', 'accounts.youtube.com'];
core.userAgentFor = (url) => { try { if (SIGN_IN.includes(new URL(url).hostname)) return core.fullUA; } catch {} return app.userAgentFallback; };

const originOf = (u) => { try { return new URL(u).origin; } catch { return ''; } };

core.setupSession = (ses, incognito) => {
  if (core.sessions.has(ses)) return ses;
  core.sessions.add(ses);
  const memory = {}; // решения приватного окна живут только в памяти
  const decisions = () => (incognito ? memory : core.permissions.data);
  ses.plavnikDecisions = decisions;
  ses.setSpellCheckerEnabled(core.settings.data.spellcheck);
  try { ses.setSpellCheckerLanguages(['ru', 'en-US']); } catch {}

  ses.protocol.handle('plavnik', async (req) => {
    const u = new URL(req.url);
    const name = decodeURIComponent(u.pathname).replace(/^\/|\/$/g, '');
    const file = path.join(UI_DIR, PAGE_FILES[name] || name);
    if (u.host !== 'browser' || !file.startsWith(UI_DIR + path.sep) || !fs.existsSync(file)) return new Response('Нет такой страницы', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const r = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(r.headers);
    headers.set('content-security-policy', "default-src 'self'; img-src 'self' https: http: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
    return new Response(r.body, { headers });
  });

  ses.setPermissionRequestHandler(async (wc, permission, done, details) => {
    if (ALWAYS.includes(permission)) return done(true);
    const tab = wc && core.tabByWc.get(wc.id);
    if (!tab) return done(false);
    if (permission === 'openExternal') return done(await tab.win.askExternal(tab, details.externalURL));
    if (!ASK[permission]) return done(false);
    const origin = originOf(details.requestingUrl || wc.getURL());
    const kind = permission === 'media' && details.mediaTypes?.length === 1 ? 'media-' + details.mediaTypes[0] : permission;
    const known = decisions()[origin]?.[kind];
    if (known) return done(known === 'allow');
    const what = kind === 'media-video' ? 'камеру' : kind === 'media-audio' ? 'микрофон' : ASK[permission];
    const answer = await tab.win.askPermission(tab, origin, what);
    if (answer) {
      (decisions()[origin] ??= {})[kind] = answer;
      if (!incognito) core.permissions.save();
    }
    done(answer === 'allow');
  });
  ses.setPermissionCheckHandler((_wc, permission, origin) => {
    if (ALWAYS.includes(permission)) return true;
    const d = decisions()[originOf(origin)] || {};
    if (permission === 'media') return d.media === 'allow' || d['media-video'] === 'allow' || d['media-audio'] === 'allow';
    return d[permission] === 'allow';
  });
  ses.setDisplayMediaRequestHandler(async (req, done) => {
    const wc = require('electron').webContents.fromFrame(req.frame);
    const tab = wc && core.tabByWc.get(wc.id);
    const source = tab && await tab.win.pickScreen(await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } }));
    try { done(source ? { video: source } : null); } catch {}
  });

  ses.webRequest.onBeforeRequest((d, done) => {
    if (!core.settings.data.blockTrackers || d.resourceType === 'mainFrame' || !d.webContentsId) return done({});
    const tab = core.tabByWc.get(d.webContentsId);
    if (!tab || !blocked(d.url, tab.url)) return done({});
    tab.blocked++;
    done({ cancel: true });
  });
  ses.webRequest.onBeforeSendHeaders((d, done) => {
    if (core.settings.data.gpc) { d.requestHeaders['Sec-GPC'] = '1'; d.requestHeaders.DNT = '1'; }
    if (d.resourceType === 'mainFrame') d.requestHeaders['User-Agent'] = core.userAgentFor(d.url);
    done({ requestHeaders: d.requestHeaders });
  });
  ses.on('will-download', (_e, item, wc) => onDownload(item, wc, incognito));
  return ses;
};

core.clearData = async (what, onExit) => {
  const ses = session.defaultSession;
  if (what.includes('history')) { forget(ses); if (!onExit) core.account.cleared(); core.history.data = []; core.history.save(); core.favicons.data = {}; core.favicons.save(); core.broadcast('history'); }
  if (what.includes('cookies')) await ses.clearStorageData();
  if (what.includes('cache')) { await ses.clearCache(); await ses.clearCodeCaches({}); }
  if (what.includes('downloads')) core.clearDownloads();
  if (what.includes('permissions')) { core.permissions.data = {}; core.permissions.save(); }
};

module.exports = core;
core.account = require('./account');
