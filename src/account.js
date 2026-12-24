// Аккаунт Плавника: логин и пароль без сервера.
// Закладки, история и настройки лежат в одном файле, зашифрованном ключом из пароля (scrypt + AES-256-GCM).
// Если положить файл в папку облака, другой компьютер с тем же паролем увидит те же данные.
const { app, safeStorage } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { open } = require('./store');
const core = require('./core');

const KDF = { N: 2 ** 17, r: 8, p: 1 };
const HISTORY_MAX = 5000;
const LOCAL_ONLY = ['downloadDir'];
let box, meta;            // реестр аккаунтов на этом компьютере; отметки времени и удалений
let session = null;       // { login, key, salt } — ключ живёт в памяти, на диске его прячет Windows (DPAPI)
let state = { error: '', time: 0 };
let timer;

const fail = (text) => { throw Object.assign(new Error(text), { shown: true }); };
const derive = (password, salt) => new Promise((ok, no) => crypto.scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, { ...KDF, maxmem: 256 * 2 ** 20 }, (e, k) => (e ? no(e) : ok(k))));
const aad = (h) => Buffer.from(JSON.stringify(['plavnik-1', h.login, h.salt]));

function seal(head, key, payload) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(aad(head));
  const data = Buffer.concat([c.update(JSON.stringify(payload), 'utf8'), c.final()]);
  return JSON.stringify({ plavnik: 1, login: head.login, name: head.name, color: head.color, salt: head.salt, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}
function unseal(file, key) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'), { authTagLength: 16 });
  d.setAAD(aad(file));
  d.setAuthTag(Buffer.from(file.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(file.data, 'base64')), d.final()]).toString('utf8'));
}
function readVault(p) {
  const f = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (f.plavnik !== 1 || !/^[\p{L}\d._-]{3,32}$/u.test(f.login) || typeof f.salt !== 'string') fail('Это не файл аккаунта Плавника');
  return f;
}
function writeVault(p, text) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p + '.tmp', text);
  fs.renameSync(p + '.tmp', p);
}
const here = () => box.data.list.find((a) => a.login === box.data.current);
const vaultName = (login) => login + '.plavnik';

// ——— Что лежит в аккаунте и как сливаются два компьютера ———
function local() {
  const settings = Object.fromEntries(Object.entries(core.settings.data).filter(([k]) => !LOCAL_ONLY.includes(k)));
  return { bookmarks: core.bookmarks.data, history: core.history.data.slice(-HISTORY_MAX), settings, settingsAt: meta.data.settingsAt, graves: meta.data.graves, clearedAt: meta.data.clearedAt };
}
function merge(a, b, sync, keepHistory) {
  const graves = { ...b.graves };
  for (const [k, t] of Object.entries(a.graves)) graves[k] = Math.max(t, graves[k] || 0);
  const old = Date.now() - 180 * 864e5;
  for (const k of Object.keys(graves)) if (graves[k] < old) delete graves[k];
  const clearedAt = Math.max(a.clearedAt, b.clearedAt || 0);
  const marks = new Map();
  for (const m of [...b.bookmarks, ...a.bookmarks]) {
    const was = marks.get(m.url), t = m.mod || m.time;
    if (/^[a-z][a-z0-9+.-]*:/i.test(m.url) && !((graves['b:' + m.url] || 0) >= t) && !(was && (was.mod || was.time) > t)) marks.set(m.url, m);
  }
  const visits = new Map();
  for (const h of [...b.history, ...(keepHistory ? a.history : [])]) if (h.time > clearedAt && !graves['h:' + h.time + h.url]) visits.set(h.time + h.url, h);
  const newer = (b.settingsAt || 0) > a.settingsAt ? b : a;
  return {
    bookmarks: sync.bookmarks ? [...marks.values()].sort((x, y) => x.time - y.time) : b.bookmarks,
    history: sync.history ? [...visits.values()].sort((x, y) => x.time - y.time).slice(-HISTORY_MAX) : b.history,
    settings: sync.settings ? newer.settings : b.settings, settingsAt: sync.settings ? newer.settingsAt : b.settingsAt,
    graves, clearedAt,
  };
}
function adopt(m, sync, keepHistory) {
  meta.data.graves = m.graves; meta.data.clearedAt = m.clearedAt; meta.save();
  if (sync.bookmarks && JSON.stringify(m.bookmarks) !== JSON.stringify(core.bookmarks.data)) {
    core.bookmarks.data = m.bookmarks; core.bookmarksChanged();
  }
  if (sync.history && keepHistory) {
    const mine = core.history.data, from = m.history[0]?.time || 0;
    const kept = mine.length > HISTORY_MAX ? mine.filter((h) => h.time < from) : [];
    if (kept.length + m.history.length !== mine.length) { core.history.data = [...kept, ...m.history]; core.history.save(); core.broadcast('history'); }
  }
  if (sync.settings && m.settingsAt > meta.data.settingsAt) {
    for (const [k, v] of Object.entries(m.settings)) if (!LOCAL_ONLY.includes(k) && (k !== 'engine' || m.settings.ownSearch) && JSON.stringify(v) !== JSON.stringify(core.settings.data[k])) core.setSetting(k, v);
    meta.data.settingsAt = m.settingsAt;
    meta.save();
  }
}

// Синхронный обмен: успевает выполниться и при закрытии браузера.
let busy = false;
function sync() {
  clearTimeout(timer); timer = null;
  const acc = here();
  if (!session || !acc || busy) return;
  busy = true;
  try {
    let remote = null, file = null;
    if (fs.existsSync(acc.vault)) {
      file = readVault(acc.vault);
      if (file.salt !== session.salt) { lock('Пароль сменили на другом компьютере. Войдите с новым паролем'); return; }
      remote = unseal(file, session.key);
      acc.name = file.name; acc.color = file.color;
    } else if (!fs.existsSync(path.dirname(acc.vault))) fail('Папка аккаунта недоступна: ' + path.dirname(acc.vault));
    const keep = !core.settings.data.clearOnExit;
    const empty = { bookmarks: [], history: [], settings: {}, settingsAt: 0, graves: {}, clearedAt: 0 };
    const m = merge(local(), { ...empty, ...remote }, acc.sync, keep);
    adopt(m, acc.sync, keep);
    if (!remote || JSON.stringify(m) !== JSON.stringify(remote)) writeVault(acc.vault, seal({ ...acc, salt: session.salt }, session.key, m));
    state = { error: '', time: Date.now() };
  } catch (e) {
    state.error = e.shown ? e.message : 'Не удалось прочитать файл аккаунта. Попробую ещё раз через минуту';
  } finally {
    busy = false;
    changed();
  }
}
const changed = () => { core.broadcast('account'); for (const w of core.windows) w.push(); };
const touch = () => { if (session && !busy) timer ??= setTimeout(sync, 4000); };

function lock(error = '') {
  session = null;
  const acc = here();
  if (acc) delete acc.saved;
  box.data.current = '';
  box.save();
  state = { error, time: 0 };
  changed();
}
function enter(acc, key, salt) {
  session = { login: acc.login, key, salt };
  // Запомнить вход можно, только если Windows умеет зашифровать ключ.
  if (safeStorage.isEncryptionAvailable()) acc.saved = safeStorage.encryptString(key.toString('base64') + '|' + salt).toString('base64');
  box.data.list = [...box.data.list.filter((a) => a.login !== acc.login), acc];
  box.data.current = acc.login;
  box.save();
  sync();
}
const checkPassword = (p) => { if (typeof p !== 'string' || p.length < 8) fail('Пароль должен быть не короче 8 символов'); };

const account = {
  load() {
    box = open('accounts', { list: [], current: '' });
    meta = open('sync', { settingsAt: 0, graves: {}, clearedAt: 0 });
    const acc = here();
    if (acc?.saved) try {
      const [key, salt] = safeStorage.decryptString(Buffer.from(acc.saved, 'base64')).split('|');
      session = { login: acc.login, key: Buffer.from(key, 'base64'), salt };
    } catch {}
    if (!session && box.data.current) lock('Войдите снова');
    if (session) sync();
    setInterval(sync, 60000).unref();
  },
  sync, touch,
  bury(kind, key) { meta.data.graves[kind + ':' + key] = Date.now(); meta.save(); touch(); },
  cleared() { meta.data.clearedAt = Date.now(); meta.save(); touch(); },
  settingsTouched() { if (busy) return; meta.data.settingsAt = Date.now(); meta.save(); touch(); },
  brief() { const a = session && here(); return a ? { name: a.name, color: a.color } : null; },
  info() {
    const a = session && here();
    return {
      me: a ? { login: a.login, name: a.name, color: a.color, folder: path.dirname(a.vault), own: path.dirname(a.vault) === account.home(), sync: a.sync } : null,
      known: box.data.list.map((x) => ({ login: x.login, name: x.name, color: x.color })),
      error: state.error, time: state.time,
    };
  },
  home: () => path.join(app.getPath('userData'), 'accounts'),
  async create({ name, login, password, color }) {
    login = String(login || '').trim().toLowerCase();
    name = String(name || '').trim().slice(0, 40) || login;
    if (!/^[\p{L}\d._-]{3,32}$/u.test(login) || /^\.|\.$/.test(login)) fail('Логин: от 3 до 32 букв или цифр, можно точку, дефис и подчёркивание');
    checkPassword(password);
    const vault = path.join(account.home(), vaultName(login));
    if (box.data.list.some((a) => a.login === login) || fs.existsSync(vault)) fail('Такой логин на этом компьютере уже есть');
    const salt = crypto.randomBytes(16).toString('base64');
    const key = await derive(password, salt);
    fs.mkdirSync(account.home(), { recursive: true });
    enter({ login, name, color: ['koi', 'lagoon', 'kelp', 'medusa', 'amber'].includes(color) ? color : 'koi', vault, sync: { bookmarks: true, history: true, settings: true } }, key, salt);
  },
  // file — путь к файлу аккаунта с другого компьютера, если его ещё нет в списке
  async login({ login, password, file }) {
    login = String(login || '').trim().toLowerCase();
    const known = box.data.list.find((a) => a.login === login);
    const vault = file || known?.vault;
    if (!vault) fail('На этом компьютере нет такого логина. Если аккаунт создан на другом, выберите его файл');
    let f;
    try { f = readVault(vault); } catch (e) { fail(e.shown ? e.message : 'Файл аккаунта не найден или повреждён: ' + vault); }
    const key = await derive(String(password || ''), f.salt);
    try { unseal(f, key); } catch { await new Promise((r) => setTimeout(r, 700)); fail('Неверный пароль'); }
    enter({ login: f.login, name: f.name, color: f.color, vault, sync: known?.sync || { bookmarks: true, history: true, settings: true } }, key, f.salt);
  },
  logout() { sync(); lock(); },
  setSync(kind, on) { const a = here(); if (a && kind in a.sync) { a.sync[kind] = !!on; box.save(); sync(); } },
  async password({ old, password }) {
    const a = here();
    if (!a || !session) fail('Сначала войдите');
    checkPassword(password);
    sync();
    const f = readVault(a.vault);
    const payload = unseal(f, session.key);
    const check = await derive(String(old || ''), f.salt);
    if (!crypto.timingSafeEqual(check, session.key)) fail('Текущий пароль неверный');
    const salt = crypto.randomBytes(16).toString('base64');
    const key = await derive(password, salt);
    writeVault(a.vault, seal({ ...a, salt }, key, payload));
    enter(a, key, salt);
  },
  // Перенос файла в папку облака (или обратно). Чужой файл с тем же логином не затираем.
  move(dir) {
    const a = here();
    if (!a || !session) return;
    const to = path.join(dir, vaultName(a.login));
    if (to === a.vault) return;
    if (fs.existsSync(to)) {
      const f = readVault(to);
      if (f.salt !== session.salt) fail('В этой папке уже есть другой аккаунт с таким логином');
    } else { sync(); writeVault(to, fs.readFileSync(a.vault, 'utf8')); }
    const from = a.vault;
    a.vault = to;
    box.save();
    sync();
    if (!state.error) try { fs.unlinkSync(from); } catch {}
  },
  remove() {
    const a = here();
    if (!a || !session) return;
    const vault = a.vault;
    lock();
    box.data.list = box.data.list.filter((x) => x !== a);
    box.save();
    try { fs.unlinkSync(vault); } catch {}
    changed();
  },
};
module.exports = account;
