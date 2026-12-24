const { app, protocol, ipcMain, Menu, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

app.setName('Plavnik');
const custom = app.commandLine.getSwitchValue('user-data-dir');
app.setPath('userData', custom || path.join(app.getPath('appData'), 'Plavnik'));
app.setAppUserModelId('Plavnik.Browser');
// Сайтам представляемся как Chromium, без служебных меток оболочки: с ними не работают WhatsApp Web и Teams.
const fullUA = app.userAgentFallback;
app.userAgentFallback = app.userAgentFallback.replace(/\s(Electron|Plavnik|plavnik)\/\S+/g, '');
protocol.registerSchemesAsPrivileged([{ scheme: 'plavnik', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const core = require('./core');
core.fullUA = fullUA;
const { Win, HOME } = require('./window');
const { ENGINES, parse } = require('./address');
const { search } = require('./search');
const { flushAll } = require('./store');

if (!app.requestSingleInstanceLock()) app.quit();
else start();

const urlsFrom = (argv) => argv.slice(1).filter((a) => /^https?:\/\//i.test(a) || (/\.(html?|pdf|svg|mhtml)$/i.test(a) && fs.existsSync(a))).map((a) => parse(path.isAbsolute(a) || /^https?:/i.test(a) ? a : path.resolve(a)).url);

// ——— Восстановление вкладок ———
const snapshot = (w) => ({ bounds: w.bw.getNormalBounds(), maximized: w.bw.isMaximized(), active: Math.max(0, w.tabs.indexOf(w.active)), tabs: w.tabs.map((t) => ({ url: t.url, title: t.title, icon: t.icon, pinned: t.pinned })) });
let quitting = false;
let sessionTimer;
core.saveSession = () => {
  if (quitting) return;
  const list = [...core.windows].filter((w) => !w.incognito && !w.closed && w.tabs.length).map(snapshot);
  if (!list.length) return;
  core.sessionFile.data.windows = list;
  core.sessionFile.save();
};
core.scheduleSession = () => { clearTimeout(sessionTimer); sessionTimer = setTimeout(core.saveSession, 800); };

function start() {
  app.on('second-instance', (_e, argv) => {
    const urls = urlsFrom(argv);
    const w = [...core.windows].filter((x) => !x.incognito).sort((a, b) => b.focusedAt - a.focusedAt)[0];
    if (!w || (!urls.length)) return void new Win({ urls });
    for (const url of urls) w.addTab({ url });
    if (w.bw.isMinimized()) w.bw.restore();
    w.bw.focus();
  });
  app.on('before-quit', () => { core.saveSession(); quitting = true; });
  app.on('window-all-closed', () => app.quit());
  let cleaned = false;
  app.on('will-quit', (e) => {
    if (core.settings?.data.clearOnExit && !cleaned) {
      e.preventDefault();
      cleaned = true;
      core.sessionFile.data.windows = [];
      core.sessionFile.save();
      return void core.clearData(['history', 'cookies', 'cache'], true).catch(() => {}).finally(() => app.quit());
    }
    if (core.settings) { core.account.sync(); flushAll(); }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    core.load();
    core.account.load();
    const s = core.settings.data;
    const saved = core.sessionFile.data.windows;
    const urls = urlsFrom(process.argv);
    if (s.startup === 'restore' && saved.length) {
      for (const w of saved) new Win(w);
      for (const url of urls) core.lastWindow().addTab({ url });
      return;
    }
    const pinned = (saved[0]?.tabs || []).filter((t) => t.pinned);
    const place = { bounds: saved[0]?.bounds, maximized: saved[0]?.maximized };
    const home = s.startup === 'home' && parse(s.homepage, s.engine)?.url;
    const w = new Win({ ...place, urls: urls.length ? urls : [home || HOME] });
    pinned.forEach((t, index) => w.addTab({ ...t, index, active: false, lazy: true }));
  });
}

// ——— Команды интерфейса ———
const winOf = (e) => {
  for (const w of core.windows) if (w.ui === e.sender || Object.values(w.layers).some((l) => l.wc === e.sender)) return w;
};
const COMMANDS = {
  newTab: (w) => w.addTab(),
  activate: (w, id) => w.activate(id),
  close: (w, id) => w.closeTab(id),
  move: (w, id, to) => w.moveTab(id, to),
  mute: (w, id) => w.tab(id) && w.mute(w.tab(id)),
  tabMenu: (w, id, at) => w.tabMenu(id, at),
  back: (w) => w.back(),
  forward: (w) => w.forward(),
  historyMenu: (w, dir, at) => w.historyMenu(dir, at),
  reload: (w, hard) => w.reload(hard),
  stop: (w) => w.active.wc.stop(),
  home: (w) => w.goHome(),
  open: (w, text, opts) => w.openInput(text, opts),
  openUrl: (w, url, background) => (background ? w.addTab({ url, active: false }) : w.openInput(url)),
  focusPage: (w) => w.active.wc.focus(),
  star: (w, at) => w.star(at),
  markMenu: (w, url, at) => w.markMenu(url, at),
  siteInfo: (w, at) => w.siteInfo(at),
  mainMenu: (w, at) => w.mainMenu(at),
  downloads: (w) => w.showDownloads(),
  openPage: (w, name) => { w.closePopup(); w.openPage(name); },
  download: (w, id, action) => core.downloadAction(id, action),
  zoom: (w, step) => w.zoom(step),
  fullscreen: (w) => { w.closePopup(); w.fullscreen(); },
  popup: (w, result) => w.closePopup(result),
  showSuggest: (w, items, index, rect) => w.showSuggest(items, index, rect),
  hideSuggest: (w) => w.hideSuggest(),
  pickSuggest: (w, url) => { w.ui.send('picked'); w.openInput(url); },
  find: (w, text, forward, fresh) => w.findNext(text, forward, fresh),
  closeFind: (w) => w.closeFind(),
  fieldMenu: (w, at, sel) => {
    const { clipboard } = require('electron');
    const text = clipboard.readText().trim();
    w.menu([
      { label: 'Вырезать', key: 'Ctrl+X', disabled: !sel, run: () => w.ui.cut() },
      { label: 'Копировать', icon: 'copy', key: 'Ctrl+C', disabled: !sel, run: () => w.ui.copy() },
      { label: 'Вставить', icon: 'paste', key: 'Ctrl+V', disabled: !text, run: () => { w.ui.focus(); w.ui.paste(); } },
      { label: 'Вставить и перейти', disabled: !text, run: () => w.openInput(text) },
    ], at);
  },
};
ipcMain.on('cmd', (e, name, ...args) => { const w = winOf(e); if (w && !w.closed && Object.hasOwn(COMMANDS, name)) COMMANDS[name](w, ...args); });
ipcMain.handle('ask', (e, name, ...args) => { const w = winOf(e); if (w && name === 'suggest') return core.suggest(String(args[0]), w); });

// ——— Внутренние страницы (настройки, история, …) ———
function registerBrowser() {
  const exe = process.execPath;
  const cls = 'HKCU\\Software\\Classes\\PlavnikHTML';
  const cap = 'HKCU\\Software\\Clients\\StartMenuInternet\\Plavnik';
  const rows = [
    [cls, '', 'Plavnik HTML Document'], [cls + '\\DefaultIcon', '', `${exe},0`], [cls + '\\shell\\open\\command', '', `"${exe}" "%1"`],
    [cap, '', 'Plavnik'], [cap + '\\DefaultIcon', '', `${exe},0`], [cap + '\\shell\\open\\command', '', `"${exe}"`],
    [cap + '\\Capabilities', 'ApplicationName', 'Plavnik'], [cap + '\\Capabilities', 'ApplicationDescription', 'Браузер Плавник'],
    ...['http', 'https'].map((p) => [cap + '\\Capabilities\\URLAssociations', p, 'PlavnikHTML']),
    ...['.html', '.htm'].map((p) => [cap + '\\Capabilities\\FileAssociations', p, 'PlavnikHTML']),
    ['HKCU\\Software\\RegisteredApplications', 'Plavnik', 'Software\\Clients\\StartMenuInternet\\Plavnik\\Capabilities'],
  ];
  return Promise.all(rows.map(([k, n, v]) => new Promise((ok, no) => execFile('reg', ['add', k, ...(n ? ['/v', n] : ['/ve']), '/d', v, '/f'], (err) => (err ? no(err) : ok())))));
}
const picked = new Set(); // файлы, которые человек сам выбрал в окне Windows
const PAGE = {
  info: (t) => ({
    settings: core.settings.data, incognito: t.win.incognito,
    engines: Object.entries(ENGINES).map(([id, e]) => ({ id, name: e.name, url: /^https/.test(e.q) ? e.q : '' })),
    downloadDir: core.settings.data.downloadDir || app.getPath('downloads'),
    version: app.getVersion(), chromium: process.versions.chrome, packaged: app.isPackaged,
    icons: Object.fromEntries(core.settings.data.shortcuts.map((s) => [s.url, core.icon(s.url)])),
  }),
  set: (_t, key, value) => core.setSetting(key, value),
  open: (t, text, newTab) => t.win.openInput(String(text), { newTab: !!newTab }),
  search: async (t, text) => ({ ...await search(t.win.session, String(text)), local: t.win.incognito ? [] : core.local(String(text), 3) }),
  history: (_t, query, limit = 200) => {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    const all = core.history.data;
    for (let i = all.length - 1; i >= 0 && out.length < limit; i--) {
      const h = all[i];
      const hay = (h.title + ' ' + h.url).toLowerCase();
      if (words.every((w) => hay.includes(w))) out.push({ ...h, icon: core.icon(h.url) });
    }
    return out;
  },
  removeHistory: (_t, time, url) => { core.history.data = core.history.data.filter((h) => h.time !== time || h.url !== url); core.history.save(); core.account.bury('h', time + url); },
  bookmarks: () => core.bookmarks.data.map((b) => ({ ...b, icon: core.icon(b.url) })),
  saveBookmark: (_t, url, title, old) => { const u = parse(url); if (u?.kind === 'url') core.saveBookmark(u.url, title || u.url, old); return u?.kind === 'url'; },
  removeBookmark: (_t, url) => core.removeBookmark(url),
  downloads: (t) => core.visibleDownloads(t.win.incognito),
  download: (_t, id, action) => core.downloadAction(id, action),
  clearDownloads: () => core.clearDownloads(),
  clear: (_t, what) => core.clearData(what),
  account: () => core.account.info(),
  accountDo: async (t, action, arg) => {
    const A = core.account;
    try {
      if (action === 'create') await A.create(arg);
      else if (action === 'login') await A.login({ ...arg, file: arg.file && picked.has(arg.file) ? arg.file : '' });
      else if (action === 'password') await A.password(arg);
      else if (action === 'sync') A.sync();
      else if (action === 'setSync') A.setSync(arg.kind, arg.on);
      else if (action === 'logout') A.logout();
      else if (action === 'remove') A.remove();
      else if (action === 'home') A.move(A.home());
      else if (action === 'folder') {
        const r = await dialog.showOpenDialog(t.win.bw, { title: 'Папка для файла аккаунта', properties: ['openDirectory', 'createDirectory'] });
        if (!r.canceled) A.move(r.filePaths[0]);
      } else if (action === 'file') {
        const r = await dialog.showOpenDialog(t.win.bw, { title: 'Файл аккаунта', properties: ['openFile'], filters: [{ name: 'Аккаунт Плавника', extensions: ['plavnik'] }] });
        if (r.canceled) return {};
        picked.add(r.filePaths[0]);
        return { file: r.filePaths[0], login: path.basename(r.filePaths[0], '.plavnik') };
      }
      return {};
    } catch (e) { return { error: e.shown ? e.message : 'Не получилось. Попробуйте ещё раз' }; }
  },
  chooseDir: async (t) => {
    const r = await dialog.showOpenDialog(t.win.bw, { properties: ['openDirectory', 'createDirectory'], defaultPath: core.settings.data.downloadDir || app.getPath('downloads') });
    if (!r.canceled) core.setSetting('downloadDir', r.filePaths[0]);
    return core.settings.data.downloadDir || app.getPath('downloads');
  },
  makeDefault: async () => {
    if (!app.isPackaged) return false;
    await registerBrowser();
    await shell.openExternal('ms-settings:defaultapps');
    return true;
  },
};
ipcMain.handle('page', (e, name, ...args) => {
  const t = core.tabByWc.get(e.sender.id);
  if (!t) return; // вкладка уже закрывается
  if (!e.senderFrame?.url.startsWith('plavnik://browser/') || !Object.hasOwn(PAGE, name)) throw new Error('Недоступно');
  return PAGE[name](t, ...args);
});
