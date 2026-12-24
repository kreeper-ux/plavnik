// Окно браузера: вкладки, раскладка, всплывающие слои, меню и горячие клавиши.
const { BrowserWindow, WebContentsView, session, nativeTheme, clipboard, dialog, shell, app } = require('electron');
const path = require('path');
const core = require('./core');
const { ENGINES, parse, search } = require('./address');
const { errorScript } = require('./errorpage');

const UI = path.join(__dirname, '..', 'ui');
const TABS_H = 42, BAR_H = 46, MARKS_H = 34;
const HOME = 'plavnik://browser/newtab';
const uiPrefs = (ses) => ({ preload: path.join(__dirname, 'preload-ui.js'), session: ses, sandbox: true, contextIsolation: true, backgroundThrottling: false, spellcheck: false, focusOnNavigation: false });
let nextId = 1;
let privateCount = 0;

// Прозрачный слой поверх страницы. Создаётся при первом показе.
class Layer {
  constructor(win, kind) {
    this.win = win; this.kind = kind; this.open = false; this.token = 0;
    this.view = new WebContentsView({ webPreferences: { ...uiPrefs(win.session), transparent: true } });
    this.view.setBackgroundColor('#00000000');
    this.view.setVisible(false);
    this.wc = this.view.webContents;
    win.wireKeys(this.wc);
    win.bw.contentView.addChildView(this.view);
    this.ready = this.wc.loadFile(path.join(UI, 'overlay.html'), { query: { kind } });
  }
  async show(data, bounds) {
    const token = ++this.token;
    this.open = true;
    await this.ready;
    if (token !== this.token || this.win.closed) return;
    this.view.setBounds(bounds);
    this.wc.send('show', { ...data, look: this.win.look() });
    this.win.bw.contentView.addChildView(this.view);
    this.view.setVisible(true);
  }
  update(data) { if (this.open) this.wc.send('update', data); }
  hide() {
    if (!this.open) return;
    this.open = false;
    const token = ++this.token;
    this.wc.send('hide');
    setTimeout(() => { if (token === this.token && !this.win.closed) this.view.setVisible(false); }, 150);
  }
}

class Win {
  constructor({ incognito = false, urls = [], tabs = null, active = 0, bounds, maximized, adopt } = {}) {
    this.incognito = incognito;
    this.session = core.setupSession(incognito ? session.fromPartition('private-' + ++privateCount) : session.defaultSession, incognito);
    this.tabs = []; this.activeId = 0; this.closedTabs = []; this.layers = {}; this.focusedAt = Date.now();
    this.popup = null; this.find = null;
    const last = core.lastWindow();
    if (!bounds && last) { const b = last.bw.getNormalBounds(); bounds = { ...b, x: b.x + 28, y: b.y + 28 }; }
    this.bw = new BrowserWindow({
      width: 1280, height: 820, ...bounds, minWidth: 520, minHeight: 360, show: false,
      title: 'Плавник', icon: path.join(__dirname, '..', 'assets', 'icon.png'),
      titleBarStyle: 'hidden', titleBarOverlay: this.titleBar(), backgroundColor: this.titleBar().color,
      webPreferences: uiPrefs(this.session),
    });
    this.ui = this.bw.webContents;
    core.windows.add(this);
    this.wireKeys(this.ui);
    this.uiReady = this.ui.loadFile(path.join(UI, 'index.html'));
    this.bw.once('ready-to-show', () => { if (maximized) this.bw.maximize(); this.bw.show(); });
    this.bw.on('resize', () => { this.layout(); this.closePopup(); this.hideSuggest(); });
    this.bw.on('will-move', () => this.closePopup());
    this.bw.on('focus', () => { this.focusedAt = Date.now(); });
    this.bw.on('blur', () => { if (this.popup?.light) this.closePopup(); this.hideSuggest(); });
    for (const e of ['enter-full-screen', 'leave-full-screen']) this.bw.on(e, () => { this.layout(); this.push(); });
    this.bw.on('close', () => core.saveSession(this));
    this.bw.on('closed', () => {
      this.closed = true;
      core.windows.delete(this);
      this.popup?.resolve(null);
      for (const t of this.tabs) { this.dropPrompts(t); if (t.wc) { core.tabByWc.delete(t.wcId); if (!t.wc.isDestroyed()) t.wc.close(); } }
      for (const l of Object.values(this.layers)) if (!l.wc.isDestroyed()) l.wc.close();
    });
    this.onTheme = () => this.retheme();
    nativeTheme.on('updated', this.onTheme);
    this.bw.on('closed', () => nativeTheme.off('updated', this.onTheme));

    if (adopt) this.attach(adopt);
    else if (tabs?.length) {
      for (const t of tabs) this.addTab({ ...t, active: false, lazy: true });
      this.activate(this.tabs[Math.min(active, this.tabs.length - 1)].id);
    }
    for (const url of urls) this.addTab({ url });
    if (!this.tabs.length) this.addTab({});
  }

  // ——— Внешний вид ———
  titleBar() {
    const dark = nativeTheme.shouldUseDarkColors;
    return { color: this.incognito ? '#1d1838' : dark ? '#0b242c' : '#c9dde2', symbolColor: this.incognito || dark ? '#dfeef1' : '#12323b', height: TABS_H - 1 };
  }
  retheme() {
    if (this.closed) return;
    this.bw.setTitleBarOverlay(this.titleBar());
    this.bw.setBackgroundColor(this.titleBar().color);
    for (const t of this.tabs) t.view?.setBackgroundColor(this.pageColor(t));
  }
  pageColor(t) { return t.url.startsWith('plavnik:') ? (this.incognito ? '#1d1838' : nativeTheme.shouldUseDarkColors ? '#0f2e38' : '#e6f0f2') : '#ffffff'; }
  look() { const s = core.settings.data; return { accent: s.accent, motion: s.motion, incognito: this.incognito }; }
  settingsChanged() { this.layout(); this.push(); }

  get active() { return this.tabs.find((t) => t.id === this.activeId); }
  tab(id) { return this.tabs.find((t) => t.id === id); }
  marksVisible() {
    const m = core.settings.data.bookmarksBar;
    return m === 'always' || (m === 'newtab' && this.active?.url === HOME);
  }
  chromeHeight() {
    if (this.active?.htmlFull || this.bw.isFullScreen()) return 0;
    return TABS_H + BAR_H + (this.marksVisible() ? MARKS_H : 0);
  }
  layout() {
    if (this.closed) return;
    const { width, height } = this.bw.getContentBounds();
    const top = this.chromeHeight();
    this.active?.view?.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
    if (this.find) this.layers.find?.view.setBounds(this.findBounds());
  }

  // Состояние в интерфейс отправляем пачкой, не чаще раза за кадр.
  push() {
    if (this.pushing || this.closed) return;
    this.pushing = setTimeout(async () => {
      this.pushing = null;
      await this.uiReady;
      if (this.closed) return;
      const a = this.active;
      const nav = a?.wc && !a.wc.isDestroyed() ? a.wc.navigationHistory : null;
      this.bw.setTitle((a?.title || 'Новая вкладка') + ' — Плавник');
      this.ui.send('state', {
        tabs: this.tabs.map((t) => ({ id: t.id, title: t.title, icon: t.icon, loading: t.loading, audible: t.audible, muted: t.muted, pinned: t.pinned, internal: t.url.startsWith('plavnik:') })),
        active: this.activeId,
        url: !a || a.url === HOME ? '' : a.url,
        back: !!nav?.canGoBack(), forward: !!nav?.canGoForward(),
        loading: !!a?.loading,
        zoom: a?.wc && !a.wc.isDestroyed() ? Math.round(a.wc.getZoomFactor() * 100) : 100,
        baseZoom: core.settings.data.defaultZoom,
        failed: !!a?.failed,
        marked: !!a && !!core.findBookmark(a.url),
        marks: core.bookmarks.data.slice(0, 60).map((b) => ({ url: b.url, title: b.title, icon: core.icon(b.url) })),
        marksVisible: this.marksVisible(),
        home: core.settings.data.showHome,
        full: this.bw.isFullScreen(),
        account: core.account.brief(),
        look: this.look(),
      });
    }, 12);
  }

  // ——— Вкладки ———
  addTab({ url = HOME, title = '', icon = '', active = true, pinned = false, opener = null, index, lazy = false, webContents = null, guessed = false, focusBar } = {}) {
    const t = { id: nextId++, win: this, url, title, icon, pinned, opener, loading: false, audible: false, muted: false, blocked: 0, prompts: [], view: null, wc: null };
    if (index == null) {
      const from = opener ? this.tabs.findIndex((x) => x.id === opener) : -1;
      index = from < 0 ? this.tabs.length : from + 1;
      while (from >= 0 && this.tabs[index]?.opener === opener) index++;
    }
    const pins = this.tabs.filter((x) => x.pinned).length;
    index = pinned ? Math.min(index, pins) : Math.max(index, pins);
    this.tabs.splice(index, 0, t);
    if (webContents) this.build(t, webContents);
    else if (!lazy) { this.build(t); this.go(t, url, guessed); }
    if (active) this.activate(t.id, focusBar ?? url === HOME);
    this.changed();
    return t;
  }
  tabPrefs() {
    return { preload: path.join(__dirname, 'preload-tab.js'), session: this.session, sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true, spellcheck: true, focusOnNavigation: false, zoomFactor: core.settings.data.defaultZoom / 100 };
  }
  build(t, adopted) {
    t.view = new WebContentsView(adopted ? { webContents: adopted } : { webPreferences: this.tabPrefs() });
    t.wc = t.view.webContents;
    t.wcId = t.wc.id;
    t.view.setBackgroundColor(this.pageColor(t));
    t.view.setVisible(false);
    core.tabByWc.set(t.wcId, t);
    this.bw.contentView.addChildView(t.view, 0);
    this.wire(t);
  }
  // t.win может смениться, если вкладку перенесли в другое окно, — поэтому везде t.win.
  wire(t) {
    const wc = t.wc;
    this.wireKeys(wc, t);
    const push = () => t.win.push();
    wc.on('did-start-loading', () => { t.loading = true; push(); });
    wc.on('did-stop-loading', () => { t.loading = false; push(); });
    // Имя браузера для скриптов страницы входа Google (заголовок самого перехода ставит core).
    // Через эмуляцию, а не setUserAgent: тот посреди переадресации роняет процесс.
    const introduce = (d) => {
      if (!d.isMainFrame || d.isSameDocument) return;
      try {
        if (core.userAgentFor(d.url) !== core.fullUA) { if (wc.debugger.isAttached()) wc.debugger.detach(); return; }
        if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
        wc.debugger.sendCommand('Emulation.setUserAgentOverride', { userAgent: core.fullUA, ...(core.uaHints && { userAgentMetadata: core.uaHints }) }).catch(() => {});
      } catch {}
    };
    wc.on('did-start-navigation', introduce);
    wc.on('did-redirect-navigation', introduce);
    // Настоящие сведения о версии движка: без них эмуляция сделала бы navigator.userAgentData пустым.
    wc.on('dom-ready', async () => {
      if (core.uaHints) return;
      const code = "navigator.userAgentData?.getHighEntropyValues(['architecture','bitness','fullVersionList','model','platformVersion','wow64'])";
      core.uaHints ??= await wc.executeJavaScriptInIsolatedWorld(999, [{ code }]).catch(() => null);
    });
    wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) { t.blocked = 0; t.win.dropPrompts(t); } });
    wc.on('did-navigate', (_e, url, code) => {
      t.url = url; t.icon = core.icon(url); t.title = ''; t.failed = false;
      t.view.setBackgroundColor(t.win.pageColor(t));
      if (!t.win.incognito && code < 400) core.addHistory(url, '');
      t.win.layout();
      if (t.id === t.win.activeId) t.win.closeFind();
      t.win.changed();
    });
    wc.on('did-navigate-in-page', (_e, url, main) => {
      if (!main) return;
      t.url = url;
      if (!t.win.incognito) core.addHistory(url, wc.getTitle());
      t.win.layout(); t.win.changed();
    });
    wc.on('page-title-updated', (_e, title) => {
      if (t.failed) return;
      t.title = title;
      if (!t.win.incognito) core.titleHistory(t.url, title);
      t.win.changed();
    });
    wc.on('page-favicon-updated', (_e, icons) => {
      t.icon = icons[0] || '';
      if (!t.win.incognito) core.setIcon(t.url, t.icon);
      push();
    });
    wc.on('did-fail-load', (_e, code, _d, url, main) => {
      if (!main || code === -3) return;
      if (t.guessed === url && [-101, -102, -107, -118, -324].includes(code) && url.startsWith('https:')) {
        t.guessed = null;
        return void wc.loadURL(url.replace('https:', 'http:')).catch(() => {});
      }
      t.url = url; t.failed = true; t.icon = '';
      const page = errorScript(code, url, t.win.look(), nativeTheme.shouldUseDarkColors);
      t.title = page.title;
      wc.executeJavaScript(page.script).catch(() => {});
      push();
    });
    wc.on('audio-state-changed', (e) => { t.audible = e.audible; push(); });
    wc.on('update-target-url', (_e, url) => { if (t.id === t.win.activeId) t.win.status(url); });
    wc.on('zoom-changed', (_e, dir) => t.win.zoom(dir === 'in' ? 1 : -1));
    wc.on('found-in-page', (_e, r) => t.win.layers.find?.update({ at: r.activeMatchOrdinal, of: r.matches }));
    wc.on('input-event', (_e, i) => { if (/^(mouseDown|rawKeyDown|keyDown|touchStart|pointerDown)$/.test(i.type)) t.touched = Date.now(); });
    wc.on('focus', () => { t.win.hideSuggest(); });
    wc.on('context-menu', (_e, p) => t.win.pageMenu(t, p));
    wc.on('enter-html-full-screen', () => { t.htmlFull = true; t.win.wasFull = t.win.bw.isFullScreen(); t.win.bw.setFullScreen(true); t.win.layout(); });
    wc.on('leave-html-full-screen', () => { t.htmlFull = false; if (!t.win.wasFull) t.win.bw.setFullScreen(false); t.win.layout(); });
    wc.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') { t.loading = false; t.crashed = true; t.title = 'Страница упала'; t.win.toast('Страница перестала работать. Обновите её: Ctrl+R'); push(); } });
    wc.on('will-prevent-unload', (e) => {
      const r = dialog.showMessageBoxSync(t.win.bw, { type: 'question', message: 'Уйти со страницы?', detail: 'Несохранённые изменения могут пропасть.', buttons: ['Уйти', 'Остаться'], defaultId: 1, cancelId: 1, noLink: true });
      if (r === 0) e.preventDefault();
    });
    const guard = (d) => { if (/^(plavnik|file):/i.test(d.url) && !/^(plavnik|file):/i.test(d.initiator?.url || wc.getURL())) d.preventDefault(); };
    wc.on('will-frame-navigate', guard);
    wc.on('will-redirect', (d) => { if (/^(plavnik|file):/i.test(d.url)) d.preventDefault(); });
    wc.on('login', (e, _d, info, done) => {
      e.preventDefault();
      t.win.dialog({ title: 'Вход на ' + info.host, text: 'Сайт просит имя пользователя и пароль.', fields: [{ name: 'user', label: 'Имя пользователя' }, { name: 'pass', label: 'Пароль', type: 'password' }], buttons: [{ id: 'ok', label: 'Войти', primary: true }, { id: '', label: 'Отмена' }] })
        .then((r) => (r?.id ? done(r.values.user, r.values.pass) : done()));
    });
    wc.on('destroyed', () => { core.tabByWc.delete(t.wcId); t.win.removeTab(t); });
    wc.setWindowOpenHandler(({ url, disposition, features }) => {
      const win = t.win;
      if (/^(mailto|tel|tg|skype|zoommtg):/i.test(url)) { win.askExternal(t, url); return { action: 'deny' }; }
      const internal = t.url.startsWith('plavnik:');
      if (/^(file|plavnik|javascript):/i.test(url) && !internal) return { action: 'deny' };
      // Окна без недавнего действия человека — почти всегда реклама.
      if (!internal && Date.now() - (t.touched || 0) > 4000) { win.toast('Сайт пытался открыть всплывающее окно. Плавник его заблокировал'); return { action: 'deny' }; }
      if (disposition === 'new-window' && !features) { new Win({ incognito: win.incognito, urls: [url] }); return { action: 'deny' }; }
      return {
        action: 'allow', outlivesOpener: true,
        overrideBrowserWindowOptions: { webPreferences: win.tabPrefs() },
        createWindow: (o) => win.addTab({ url, webContents: o.webContents || null, active: disposition !== 'background-tab', opener: t.id, focusBar: false }).wc,
      };
    });
  }
  go(t, url, guessed) {
    if (!t.wc) this.build(t);
    t.guessed = guessed ? url : null;
    t.crashed = false;
    t.url = url;
    if (t.id === this.activeId) this.layout(); // панель закладок могла скрыться
    t.wc.loadURL(url).catch(() => {});
  }
  activate(id, focusBar = false) {
    const t = this.tab(id);
    if (!t) return;
    const prev = this.active;
    this.closePopup(); this.closeFind(); this.status('');
    if (!t.wc) { this.build(t); this.go(t, t.url); }
    this.activeId = id;
    t.usedAt = Date.now();
    this.layout();
    t.view.setVisible(true);
    if (prev && prev !== t) prev.view?.setVisible(false);
    if (focusBar) this.focusBar(); else t.wc.focus();
    this.changed();
    this.nextPrompt();
  }
  closeTab(id) {
    const t = this.tab(id);
    if (!t) return;
    if (!t.wc || t.wc.isDestroyed() || t.crashed) { const wc = t.wc; this.removeTab(t); if (wc && !wc.isDestroyed()) wc.close(); return; }
    t.wc.close({ waitForBeforeUnload: true });
  }
  removeTab(t) {
    const i = this.tabs.indexOf(t);
    if (i < 0 || this.closed) return;
    this.dropPrompts(t);
    if (t.htmlFull) this.bw.setFullScreen(false);
    if (t.url !== HOME && !t.moved) this.closedTabs.push({ url: t.url, title: t.title, icon: t.icon, pinned: t.pinned, index: i });
    if (this.closedTabs.length > 30) this.closedTabs.shift();
    this.tabs.splice(i, 1);
    if (t.view && !t.moved) try { this.bw.contentView.removeChildView(t.view); } catch {}
    if (!this.tabs.length) return void this.bw.close();
    if (this.activeId === t.id) {
      const opener = this.tab(t.opener);
      const near = this.tabs[i]?.opener === t.opener && t.opener ? this.tabs[i] : null;
      this.activate((near || opener || this.tabs[i] || this.tabs[i - 1]).id);
    }
    this.changed();
  }
  attach(t) {
    t.win = this; t.moved = false; t.opener = null;
    this.tabs.push(t);
    this.bw.contentView.addChildView(t.view, 0);
    this.activate(t.id);
  }
  detach(t) {
    if (this.tabs.length < 2) return;
    if (!t.wc) this.build(t);
    t.moved = true;
    this.bw.contentView.removeChildView(t.view);
    this.removeTab(t);
    new Win({ incognito: this.incognito, adopt: t });
  }
  moveTab(id, to) {
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [t] = this.tabs.splice(i, 1);
    const pins = this.tabs.filter((x) => x.pinned).length;
    this.tabs.splice(t.pinned ? Math.min(to, pins) : Math.max(to, pins), 0, t);
    this.changed();
  }
  pin(t) { t.pinned = !t.pinned; const i = this.tabs.indexOf(t); this.tabs.splice(i, 1); this.tabs.splice(this.tabs.filter((x) => x.pinned).length, 0, t); this.changed(); }
  reopen() {
    const c = this.closedTabs.pop();
    if (c) this.addTab({ ...c, focusBar: false });
  }
  cycle(step) { const i = this.tabs.indexOf(this.active); this.activate(this.tabs[(i + step + this.tabs.length) % this.tabs.length].id); }
  changed() { this.push(); core.scheduleSession(); }

  // ——— Навигация ———
  openInput(text, { newTab = false } = {}) {
    const r = parse(text, core.settings.data.engine);
    if (!r) return;
    this.hideSuggest();
    if (newTab) this.addTab({ url: r.url, guessed: r.guessed, focusBar: false });
    else { this.go(this.active, r.url, r.guessed); this.active.wc.focus(); }
    this.push();
  }
  openPage(name) {
    const url = 'plavnik://browser/' + name;
    const same = this.tabs.find((t) => t.url === url);
    if (same) return this.activate(same.id);
    if (this.active.url === HOME) { this.go(this.active, url); this.active.wc.focus(); } else this.addTab({ url });
  }
  back() { const n = this.active.wc.navigationHistory; if (n.canGoBack()) n.goBack(); }
  forward() { const n = this.active.wc.navigationHistory; if (n.canGoForward()) n.goForward(); }
  reload(hard) { const t = this.active; t.crashed = false; hard ? t.wc.reloadIgnoringCache() : t.wc.reload(); }
  goHome() { const h = parse(core.settings.data.homepage, core.settings.data.engine); this.go(this.active, h ? h.url : HOME); }
  focusBar() { this.ui.focus(); this.uiReady.then(() => this.closed || this.ui.send('focus-bar')); }
  zoom(step) {
    const wc = this.active.wc;
    const steps = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
    const now = Math.round(wc.getZoomFactor() * 100);
    const next = step === 0 ? core.settings.data.defaultZoom : step > 0 ? steps.find((s) => s > now) || 500 : steps.findLast((s) => s < now) || 25;
    wc.setZoomFactor(next / 100);
    this.push();
    this.layers.popup?.update({ zoom: next });
    if (!this.popup) this.toast(`Масштаб ${next}%`);
  }
  fullscreen() { this.bw.setFullScreen(!this.bw.isFullScreen()); if (this.bw.isFullScreen()) this.toast('Полноэкранный режим. Выйти: F11'); }
  async savePage() {
    const name = (this.active.title || 'Страница').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 100);
    const r = await dialog.showSaveDialog(this.bw, { defaultPath: path.join(app.getPath('downloads'), name + '.html'), filters: [{ name: 'Веб-страница целиком', extensions: ['html'] }, { name: 'Один файл', extensions: ['mhtml'] }] });
    if (!r.canceled) this.active.wc.savePage(r.filePath, r.filePath.endsWith('.mhtml') ? 'MHTML' : 'HTMLComplete').then(() => this.toast('Страница сохранена'), () => this.toast('Не удалось сохранить страницу'));
  }

  // ——— Слои ———
  layer(kind) { return (this.layers[kind] ??= new Layer(this, kind)); }
  // light — слой закрывается сам при потере фокуса окна
  openPopup(data, light = true) {
    this.closePopup();
    this.hideSuggest();
    return new Promise((resolve) => {
      this.popup = { resolve, light, type: data.type };
      const { width, height } = this.bw.getContentBounds();
      const l = this.layer('popup');
      l.show({ ...data, width, height }, { x: 0, y: 0, width, height }).then(() => { if (this.popup) l.wc.focus(); });
    });
  }
  closePopup(result = null) {
    const p = this.popup;
    if (!p) return;
    this.popup = null;
    const hadFocus = this.layers.popup.wc.isFocused();
    this.layers.popup.hide();
    if (hadFocus) this.active?.wc?.focus();
    p.resolve(result);
    setTimeout(() => this.closed || this.nextPrompt(), 200);
  }
  async menu(items, at) {
    items = items.filter(Boolean);
    const i = await this.openPopup({ type: 'menu', at, items: items.map(({ run, ...x }) => x) });
    if (i != null) items[i]?.run?.();
  }
  dialog(spec, at) { return this.openPopup({ type: 'dialog', at, ...spec }, false); }
  showSuggest(items, index, rect) {
    if (!items.length || this.popup) return this.hideSuggest();
    this.layer('suggest').show({ type: 'suggest', items, index }, { x: Math.round(rect.x) - 12, y: Math.round(rect.y), width: Math.round(rect.width) + 24, height: items.length * 40 + 12 + 24 });
  }
  hideSuggest() { this.layers.suggest?.hide(); }
  status(text) {
    if (this.toasting || (!text && !this.layers.hud)) return;
    clearTimeout(this.statusTimer);
    if (!text) { this.statusTimer = setTimeout(() => this.toasting || this.layers.hud.hide(), 120); return; }
    this.hud({ type: 'status', text: decode(text).slice(0, 160) });
  }
  toast(text) {
    clearTimeout(this.toasting);
    this.hud({ type: 'toast', text });
    this.toasting = setTimeout(() => { this.toasting = null; this.closed || this.layers.hud.hide(); }, 3200);
  }
  hud(data) {
    const { width, height } = this.bw.getContentBounds();
    const w = Math.min(width, Math.max(120, data.text.length * 8.4 + 48));
    const toast = data.type === 'toast';
    this.layer('hud').show(data, toast ? { x: Math.round((width - w) / 2), y: height - 76, width: Math.round(w), height: 60 } : { x: 0, y: height - 32, width: Math.round(w), height: 32 });
  }
  findBounds() { const { width } = this.bw.getContentBounds(); return { x: Math.max(0, width - 404), y: this.chromeHeight(), width: 384, height: 72 }; }
  openFind() {
    this.find = true;
    const l = this.layer('find');
    l.show({ type: 'find', text: this.findText || '' }, this.findBounds()).then(() => { if (this.find) l.wc.focus(); });
  }
  closeFind() {
    if (!this.find) return;
    this.find = null;
    this.layers.find.hide();
    if (this.active?.wc && !this.active.wc.isDestroyed()) { this.active.wc.stopFindInPage('keepSelection'); this.active.wc.focus(); }
  }
  findNext(text, forward = true, fresh = false) {
    this.findText = text;
    if (!text) { this.active.wc.stopFindInPage('clearSelection'); return this.layers.find?.update({ at: 0, of: null }); }
    this.active.wc.findInPage(text, { forward, findNext: fresh });
  }

  // ——— Запросы сайтов ———
  prompt(t, spec) {
    return new Promise((resolve) => { t.prompts.push({ spec, resolve }); this.nextPrompt(); });
  }
  async nextPrompt() {
    const t = this.active;
    const p = t?.prompts[0];
    if (!p || this.popup || this.closed) return;
    const r = await this.dialog(p.spec, { x: 128, y: TABS_H + BAR_H - 4 });
    if (t.prompts[0] !== p) return;
    t.prompts.shift();
    p.resolve(r?.id || null);
  }
  dropPrompts(t) {
    const list = t.prompts.splice(0);
    if (list.length && this.popup?.type === 'dialog' && t.id === this.activeId) this.closePopup();
    for (const p of list) p.resolve(null);
  }
  askPermission(t, origin, what) {
    return this.prompt(t, { title: origin.replace(/^https?:\/\//, ''), text: `Сайт хочет использовать ${what}. Решение можно изменить, нажав на значок слева от адреса.`, buttons: [{ id: 'allow', label: 'Разрешить', primary: true }, { id: 'deny', label: 'Запретить' }] });
  }
  async askExternal(t, url) {
    const scheme = url.split(':')[0];
    const ok = (await this.prompt(t, { title: 'Открыть другое приложение?', text: `Сайт хочет открыть ссылку «${scheme}:» в приложении на этом компьютере.`, buttons: [{ id: 'open', label: 'Открыть', primary: true }, { id: '', label: 'Отмена' }] })) === 'open';
    if (ok && /^(mailto|tel|tg|skype|zoommtg):/i.test(url)) shell.openExternal(url).catch(() => {});
    return ok;
  }
  async pickScreen(sources) {
    const t = this.active;
    let picked = null;
    await this.menu([{ heading: 'Что показать сайту?' }, ...sources.slice(0, 14).map((s) => ({ label: s.name.slice(0, 60), icon: s.id.startsWith('screen') ? 'screen' : 'window', run: () => { picked = s; } }))], { x: 128, y: TABS_H + BAR_H - 4 });
    return t === this.active ? picked : null;
  }

  // ——— Меню ———
  mainMenu(at) {
    const s = core.settings.data;
    this.menu([
      { label: 'Новая вкладка', icon: 'plus', key: 'Ctrl+T', run: () => this.addTab() },
      { label: 'Новое окно', icon: 'window', key: 'Ctrl+N', run: () => new Win() },
      { label: 'Приватное окно', icon: 'mask', key: 'Ctrl+Shift+N', run: () => new Win({ incognito: true }) },
      { sep: true },
      { label: core.account.brief()?.name || 'Войти в аккаунт', icon: 'user', run: () => this.openPage('account') },
      { sep: true },
      { zoom: Math.round(this.active.wc.getZoomFactor() * 100) },
      { sep: true },
      { label: 'История', icon: 'clock', key: 'Ctrl+H', run: () => this.openPage('history') },
      { label: 'Закладки', icon: 'star', key: 'Ctrl+Shift+O', run: () => this.openPage('bookmarks') },
      { label: 'Загрузки', icon: 'download', key: 'Ctrl+J', run: () => this.openPage('downloads') },
      { label: 'Вернуть закрытую вкладку', icon: 'undo', key: 'Ctrl+Shift+T', disabled: !this.closedTabs.length, run: () => this.reopen() },
      { sep: true },
      { label: 'Найти на странице', icon: 'search', key: 'Ctrl+F', run: () => this.openFind() },
      { label: 'Печать', icon: 'print', key: 'Ctrl+P', run: () => this.active.wc.print() },
      { label: 'Сохранить страницу', icon: 'save', key: 'Ctrl+S', run: () => this.savePage() },
      { label: 'Инструменты разработчика', icon: 'code', key: 'F12', run: () => this.active.wc.toggleDevTools() },
      { label: 'Панель закладок', icon: 'bar', key: 'Ctrl+Shift+B', checked: s.bookmarksBar === 'always', run: () => this.toggleMarks() },
      { sep: true },
      { label: 'Настройки', icon: 'gear', run: () => this.openPage('settings') },
      { label: 'Выйти', icon: 'exit', run: () => app.quit() },
    ], at);
  }
  toggleMarks() { core.setSetting('bookmarksBar', core.settings.data.bookmarksBar === 'always' ? 'newtab' : 'always'); }
  tabMenu(id, at) {
    const t = this.tab(id);
    if (!t) return;
    const i = this.tabs.indexOf(t);
    const closeAll = (list) => { for (const x of list.filter((x) => !x.pinned)) this.closeTab(x.id); };
    this.menu([
      { label: 'Новая вкладка справа', icon: 'plus', run: () => this.addTab({ index: i + 1 }) },
      { label: 'Обновить', icon: 'reload', run: () => t.wc?.reload() },
      { label: 'Дублировать', icon: 'copy', run: () => this.addTab({ url: t.url, title: t.title, index: i + 1, focusBar: false }) },
      { label: t.pinned ? 'Открепить' : 'Закрепить', icon: 'pin', run: () => this.pin(t) },
      { label: t.muted ? 'Включить звук' : 'Выключить звук', icon: t.muted ? 'sound' : 'mute', disabled: !t.wc, run: () => this.mute(t) },
      { label: 'Перенести в новое окно', icon: 'window', disabled: this.tabs.length < 2, run: () => this.detach(t) },
      { sep: true },
      { label: 'Закрыть', icon: 'close', key: 'Ctrl+W', run: () => this.closeTab(id) },
      { label: 'Закрыть остальные', disabled: this.tabs.length < 2, run: () => closeAll(this.tabs.filter((x) => x !== t)) },
      { label: 'Закрыть вкладки справа', disabled: i === this.tabs.length - 1, run: () => closeAll(this.tabs.slice(i + 1)) },
      { label: 'Вернуть закрытую вкладку', icon: 'undo', key: 'Ctrl+Shift+T', disabled: !this.closedTabs.length, run: () => this.reopen() },
    ], at);
  }
  mute(t) { t.muted = !t.muted; t.wc?.setAudioMuted(t.muted); this.push(); }
  markMenu(url, at) {
    const b = core.findBookmark(url);
    if (!b) return;
    this.menu([
      { label: 'Открыть в новой вкладке', icon: 'plus', run: () => this.addTab({ url, active: false }) },
      { label: 'Открыть в новом окне', icon: 'window', run: () => new Win({ urls: [url] }) },
      { label: 'Открыть в приватном окне', icon: 'mask', run: () => new Win({ incognito: true, urls: [url] }) },
      { sep: true },
      { label: 'Изменить', icon: 'edit', run: () => this.editBookmark(url, b.title, at) },
      { label: 'Удалить', icon: 'trash', danger: true, run: () => core.removeBookmark(url) },
    ], at);
  }
  async editBookmark(url, title, at, fresh) {
    const r = await this.dialog({ title: fresh ? 'Закладка добавлена' : 'Изменить закладку', fields: [{ name: 'title', label: 'Название', value: title }, { name: 'url', label: 'Адрес', value: url }], buttons: [{ id: 'save', label: 'Готово', primary: true }, { id: 'remove', label: 'Удалить' }] }, at);
    if (r?.id === 'remove') return core.removeBookmark(url);
    if (r?.id === 'save' && r.values.url) core.saveBookmark(parse(r.values.url).url, r.values.title || r.values.url, url);
  }
  star(at) {
    const t = this.active;
    if (t.url === HOME) return this.toast('Откройте сайт, чтобы добавить его в закладки');
    const known = core.findBookmark(t.url);
    if (!known) core.saveBookmark(t.url, t.title || t.url);
    this.editBookmark(t.url, known?.title || t.title || t.url, at || { x: this.bw.getContentBounds().width - 420, y: TABS_H + BAR_H - 4 }, !known);
  }
  async siteInfo(at) {
    const t = this.active;
    if (t.url.startsWith(ENGINES.plavnik.q)) return this.dialog({ title: 'Поиск Плавника', text: 'Страницу рисует сам браузер. Запрос отправляется в открытый индекс Mwmbl и Википедию, без cookie. В историю он не попадает.', buttons: [{ id: 'ok', label: 'Понятно', primary: true }] }, at);
    if (t.url.startsWith('plavnik:')) return this.dialog({ title: 'Страница Плавника', text: 'Это встроенная страница браузера. Она хранится на вашем компьютере.', buttons: [{ id: 'ok', label: 'Понятно', primary: true }] }, at);
    const u = new URL(t.url);
    const all = this.session.plavnikDecisions();
    const mine = Object.entries(all[u.origin] || {});
    const names = { 'media-video': 'камера', 'media-audio': 'микрофон', media: 'камера и микрофон', geolocation: 'местоположение', notifications: 'уведомления', 'clipboard-read': 'буфер обмена' };
    const lines = [
      u.protocol === 'https:' ? (t.failed ? 'Безопасное соединение не установлено.' : 'Соединение зашифровано: данные нельзя прочитать по пути.') : u.protocol === 'file:' ? 'Это файл на вашем компьютере.' : 'Соединение не зашифровано. Не вводите здесь пароли и данные карт.',
      `Заблокировано трекеров на странице: ${t.blocked}.`,
      mine.length ? 'Доступы: ' + mine.map(([k, v]) => `${names[k] || k} ${v === 'allow' ? 'разрешено' : 'запрещено'}`).join(', ') + '.' : '',
    ].filter(Boolean);
    const web = /^https?:/.test(u.protocol);
    const r = await this.dialog({ title: u.host || 'Файл', text: lines.join('\n'), buttons: [mine.length && { id: 'reset', label: 'Сбросить доступы' }, web && { id: 'clear', label: 'Удалить данные сайта' }, { id: '', label: 'Закрыть' }].filter(Boolean) }, at);
    if (r?.id === 'reset') { delete all[u.origin]; core.permissions.save(); t.wc.reload(); }
    if (r?.id === 'clear') { await this.session.clearData({ origins: [u.origin] }); t.wc.reload(); this.toast('Данные сайта удалены'); }
  }
  pageMenu(t, p) {
    const wc = t.wc;
    const at = { x: p.x, y: p.y + this.chromeHeight() };
    const link = /^(https?|file|plavnik):/.test(p.linkURL) ? p.linkURL : '';
    const sel = p.selectionText.trim();
    const e = p.editFlags;
    const items = [];
    const group = (...g) => { g = g.filter(Boolean); if (g.length) { if (items.length) items.push({ sep: true }); items.push(...g); } };
    if (p.misspelledWord) group(...p.dictionarySuggestions.slice(0, 4).map((w) => ({ label: w, strong: true, run: () => wc.replaceMisspelling(w) })), { label: 'Добавить в словарь', run: () => this.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
    if (link) group(
      { label: 'Открыть в новой вкладке', icon: 'plus', run: () => this.addTab({ url: link, active: false, opener: t.id }) },
      { label: 'Открыть в новом окне', icon: 'window', run: () => new Win({ incognito: this.incognito, urls: [link] }) },
      !this.incognito && { label: 'Открыть в приватном окне', icon: 'mask', run: () => new Win({ incognito: true, urls: [link] }) },
      { label: 'Скопировать адрес ссылки', icon: 'copy', run: () => clipboard.writeText(link) },
      { label: 'Сохранить ссылку как файл', icon: 'download', run: () => wc.downloadURL(link) });
    if (p.mediaType === 'image' && p.srcURL) group(
      { label: 'Открыть картинку в новой вкладке', icon: 'image', run: () => this.addTab({ url: p.srcURL, opener: t.id, focusBar: false }) },
      { label: 'Сохранить картинку', icon: 'download', run: () => wc.downloadURL(p.srcURL) },
      { label: 'Скопировать картинку', icon: 'copy', run: () => wc.copyImageAt(p.x, p.y) });
    if (p.mediaType === 'video') group({ label: 'Картинка в картинке', icon: 'pip', run: () => wc.executeJavaScript(`document.elementsFromPoint(${p.x},${p.y}).find(e=>e.tagName==='VIDEO')?.requestPictureInPicture()`, true).catch(() => {}) });
    if (p.isEditable) group(
      { label: 'Отменить', icon: 'undo', key: 'Ctrl+Z', disabled: !e.canUndo, run: () => wc.undo() },
      { label: 'Вырезать', key: 'Ctrl+X', disabled: !e.canCut, run: () => wc.cut() },
      { label: 'Копировать', icon: 'copy', key: 'Ctrl+C', disabled: !e.canCopy, run: () => wc.copy() },
      { label: 'Вставить', icon: 'paste', key: 'Ctrl+V', disabled: !e.canPaste, run: () => wc.paste() },
      { label: 'Вставить без форматирования', key: 'Ctrl+Shift+V', disabled: !e.canPaste, run: () => wc.pasteAndMatchStyle() },
      { label: 'Выделить всё', key: 'Ctrl+A', run: () => wc.selectAll() });
    else if (sel) group({ label: 'Копировать', icon: 'copy', key: 'Ctrl+C', run: () => wc.copy() });
    if (sel) group({ label: `Искать «${sel.length > 26 ? sel.slice(0, 26) + '…' : sel}» в интернете`, icon: 'search', run: () => this.addTab({ url: search(sel, core.settings.data.engine), opener: t.id, focusBar: false }) });
    if (!link && !sel && !p.isEditable && p.mediaType === 'none') {
      const n = wc.navigationHistory;
      group({ label: 'Назад', icon: 'back', key: 'Alt+←', disabled: !n.canGoBack(), run: () => this.back() },
        { label: 'Вперёд', icon: 'forward', key: 'Alt+→', disabled: !n.canGoForward(), run: () => this.forward() },
        { label: 'Обновить', icon: 'reload', key: 'Ctrl+R', run: () => this.reload() });
      group({ label: 'Сохранить страницу', icon: 'save', key: 'Ctrl+S', run: () => this.savePage() }, { label: 'Печать', icon: 'print', key: 'Ctrl+P', run: () => wc.print() });
      if (/^https?:/.test(t.url)) group({ label: 'Код страницы', icon: 'code', key: 'Ctrl+U', run: () => this.viewSource() });
    }
    group({ label: 'Исследовать элемент', icon: 'code', run: () => wc.inspectElement(p.x, p.y) });
    this.menu(items, at);
  }
  viewSource() { this.addTab({ url: 'view-source:' + this.active.url, opener: this.activeId, focusBar: false }); }
  historyMenu(dir, at) {
    const n = this.active.wc.navigationHistory;
    const cur = n.getActiveIndex();
    const all = n.getAllEntries().map((e, i) => ({ ...e, i }));
    const list = dir < 0 ? all.slice(0, cur).reverse() : all.slice(cur + 1);
    if (list.length) this.menu(list.slice(0, 12).map((e) => ({ label: (e.title || e.url).slice(0, 60), run: () => n.goToIndex(e.i) })), at);
  }
  showDownloads() {
    const { width } = this.bw.getContentBounds();
    this.openPopup({ type: 'downloads', at: { x: width - 56, y: TABS_H + BAR_H - 4, right: true }, list: core.visibleDownloads(this.incognito).slice(0, 6) });
  }
  downloadsChanged() {
    const list = core.visibleDownloads(this.incognito);
    if (this.popup?.type === 'downloads') this.layers.popup.update({ list: list.slice(0, 6) });
    const live = list.filter((d) => d.state === 'progressing');
    const total = live.reduce((a, d) => a + d.total, 0);
    this.uiReady.then(() => this.closed || this.ui.send('downloads', { active: live.length, progress: total ? live.reduce((a, d) => a + d.received, 0) / total : 0 }));
    this.bw.setProgressBar(live.length ? (total ? live.reduce((a, d) => a + d.received, 0) / total : 2) : -1);
  }

  // ——— Клавиши. input.code не зависит от раскладки: Ctrl+T работает и на русской. ———
  wireKeys(wc, tab) {
    wc.on('before-input-event', (e, i) => {
      if (i.type !== 'keyDown') return;
      const win = tab ? tab.win : this;
      if (win.closed) return;
      const k = (i.control || i.meta ? 'C-' : '') + (i.alt ? 'A-' : '') + (i.shift ? 'S-' : '') + i.code;
      const a = win.active;
      const run = {
        'C-KeyT': () => win.addTab(), 'C-KeyN': () => new Win(), 'C-S-KeyN': () => new Win({ incognito: true }),
        'C-KeyW': () => win.closeTab(win.activeId), 'C-F4': () => win.closeTab(win.activeId), 'C-S-KeyW': () => win.bw.close(),
        'C-S-KeyT': () => win.reopen(), 'C-Tab': () => win.cycle(1), 'C-S-Tab': () => win.cycle(-1), 'C-PageDown': () => win.cycle(1), 'C-PageUp': () => win.cycle(-1),
        'C-KeyL': () => win.focusBar(), 'A-KeyD': () => win.focusBar(), F6: () => win.focusBar(), 'C-KeyK': () => win.focusBar(),
        'C-KeyR': () => win.reload(), F5: () => win.reload(), 'C-S-KeyR': () => win.reload(true), 'C-F5': () => win.reload(true),
        'A-ArrowLeft': () => win.back(), 'A-ArrowRight': () => win.forward(), 'A-Home': () => win.goHome(),
        'C-KeyF': () => win.openFind(), F3: () => (win.find ? win.findNext(win.findText) : win.openFind()), 'S-F3': () => win.find && win.findNext(win.findText, false),
        'C-KeyD': () => win.star(), 'C-KeyH': () => win.openPage('history'), 'C-KeyJ': () => win.openPage('downloads'), 'C-S-KeyO': () => win.openPage('bookmarks'), 'C-S-KeyB': () => win.toggleMarks(),
        'C-Equal': () => win.zoom(1), 'C-S-Equal': () => win.zoom(1), 'C-NumpadAdd': () => win.zoom(1), 'C-Minus': () => win.zoom(-1), 'C-NumpadSubtract': () => win.zoom(-1), 'C-Digit0': () => win.zoom(0), 'C-Numpad0': () => win.zoom(0),
        'C-KeyP': () => a.wc.print(), 'C-KeyS': () => win.savePage(), 'C-KeyU': () => win.viewSource(), 'C-Comma': () => win.openPage('settings'),
        F11: () => win.fullscreen(), F12: () => a.wc.toggleDevTools(), 'C-S-KeyI': () => a.wc.toggleDevTools(), 'C-S-KeyJ': () => a.wc.openDevTools(),
        'C-S-Delete': () => win.openPage('settings'),
      }[k];
      const digit = /^C-(?:Digit|Numpad)([1-9])$/.exec(k);
      if (run || digit) {
        e.preventDefault();
        if (i.isAutoRepeat && !/Tab|Equal|Minus|Arrow|Page|F3|Numpad/.test(k)) return;
        if (digit) { const t = digit[1] === '9' ? win.tabs.at(-1) : win.tabs[digit[1] - 1]; if (t) win.activate(t.id); } else run();
      } else if (k === 'Escape') {
        if (win.popup) { e.preventDefault(); win.closePopup(); } else if (win.find) { e.preventDefault(); win.closeFind(); } else if (tab?.loading) wc.stop();
      }
    });
  }
}

const decode = (u) => { try { return decodeURI(u); } catch { return u; } };

module.exports = { Win, HOME };
