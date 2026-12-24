'use strict';
const PAGES = { account: ['Аккаунт', 'user'], settings: ['Настройки', 'gear'], history: ['История', 'clock'], bookmarks: ['Закладки', 'star'], downloads: ['Загрузки', 'download'] };
const side = document.getElementById('side'), main = document.getElementById('main');
const current = () => location.pathname.slice(1).replace(/\/$/, '');
const call = plavnik.call;
let info;

const mark = el('div', { id: 'mark' });
side.append(el('div.logo', {}, icon('fin'), 'Плавник'), mark, ...Object.entries(PAGES).map(([id, [name, ic]]) => el('a', { href: '/' + id, id: 'to-' + id, onclick: (e) => { if (e.ctrlKey || e.shiftKey) return; e.preventDefault(); if (id !== current()) { history.pushState(null, '', '/' + id); show(); } } }, icon(ic), name)));
onpopstate = () => show();

async function show(quiet) {
  const page = current();
  info = await call('info');
  applyLook({ ...info.settings, incognito: info.incognito });
  document.title = PAGES[page][0];
  for (const a of side.querySelectorAll('a')) { const on = a.id === 'to-' + page; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); if (on) mark.style.transform = `translateY(${a.offsetTop}px)`; }
  const content = await VIEW[page]();
  main.classList.toggle('in', !quiet);
  main.replaceChildren(...content);
  main.querySelectorAll('.seg').forEach((s) => s.fit());
  if (!quiet) scrollTo(0, 0);
}

// ——— Элементы настроек ———
const set = (k, v) => { info.settings[k] = v; return call('set', k, v); };
const row = (title, hint, ...ctl) => el('div.set', {}, el('div', {}, el('b', {}, title), hint && el('small', {}, hint)), ...ctl);
const toggle = (key, title, hint) => { const r = row(title, hint, el('input.switch', { type: 'checkbox', role: 'switch', ariaLabel: title, checked: info.settings[key], onchange: (e) => set(key, e.target.checked) })); return r; };
function seg(key, title, hint, options, after) {
  const glide = el('i');
  const buttons = options.map(([v, label]) => el('button', { onclick: () => { set(key, v); fit(); after?.(v); } }, label));
  const box = el('div.seg', { role: 'group', ariaLabel: title }, glide, buttons);
  const fit = () => buttons.forEach((b, i) => { const on = options[i][0] === info.settings[key]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); if (on) { glide.style.width = b.offsetWidth + 'px'; glide.style.transform = `translateX(${b.offsetLeft}px)`; } });
  box.fit = fit;
  return row(title, hint, box);
}
function pick(key, title, hint, options, conv = String) {
  const s = el('select', { ariaLabel: title, onchange: () => set(key, conv(s.value)) }, options.map(([v, l]) => el('option', { value: v, selected: v === info.settings[key] }, l)));
  return row(title, hint, s);
}
const KEYS = [['Новая вкладка', 'Ctrl+T'], ['Закрыть вкладку', 'Ctrl+W'], ['Вернуть закрытую', 'Ctrl+Shift+T'], ['Следующая вкладка', 'Ctrl+Tab'], ['Вкладка по номеру', 'Ctrl+1…9'], ['Адресная строка', 'Ctrl+L'], ['Приватное окно', 'Ctrl+Shift+N'], ['Найти на странице', 'Ctrl+F'], ['В закладки', 'Ctrl+D'], ['История', 'Ctrl+H'], ['Загрузки', 'Ctrl+J'], ['Масштаб', 'Ctrl+плюс, Ctrl+минус'], ['Во весь экран', 'F11'], ['Инструменты разработчика', 'F12']];

const VIEW = {
  account: accountView,
  settings() {
    const s = info.settings;
    const dots = el('div.dots', {}, [['koi', 'Кои'], ['lagoon', 'Лагуна'], ['kelp', 'Водоросли'], ['medusa', 'Медуза'], ['amber', 'Янтарь']].map(([id, name]) => {
      const b = el('button.dot' + (s.accent === id ? '.on' : ''), { title: name, ariaLabel: name, onclick: () => { set('accent', id); for (const d of dots.children) d.classList.toggle('on', d === b); } }, icon('check'));
      b.dataset.accent = id;
      return b;
    }));
    const home = el('input', { type: 'text', value: s.homepage, placeholder: 'Стартовая страница', ariaLabel: 'Адрес домашней страницы', onchange: () => set('homepage', home.value.trim()) });
    const dir = el('small', {}, info.downloadDir);
    const dirRow = row('Папка для загрузок', '', el('button.btn', { onclick: async () => { dir.textContent = await call('chooseDir'); } }, 'Выбрать папку'));
    dirRow.firstChild.append(dir);
    const kinds = [['history', 'История посещений'], ['cookies', 'Cookie и данные сайтов: вы выйдете из аккаунтов'], ['cache', 'Кеш: картинки и файлы'], ['downloads', 'Список загрузок: сами файлы останутся'], ['permissions', 'Доступы сайтов']];
    const boxes = kinds.map(([v, l], i) => el('label', {}, el('input', { type: 'checkbox', value: v, checked: i < 3 }), l));
    const said = el('span', { role: 'status' });
    const wipe = el('button.btn.primary', { onclick: async () => { const what = boxes.map((b) => b.firstChild).filter((c) => c.checked).map((c) => c.value); if (!what.length) { said.textContent = 'Отметьте, что удалить'; return; } wipe.disabled = true; said.textContent = 'Удаляю…'; await call('clear', what); wipe.disabled = false; said.textContent = 'Удалено'; } }, 'Удалить данные');
    const def = el('button.btn', { onclick: async () => { const ok = await call('makeDefault').catch(() => false); def.textContent = ok ? 'Выберите Plavnik в окне Windows' : 'Работает только в собранной версии'; } }, 'Сделать основным');
    return [
      el('h1', {}, 'Настройки'),
      el('h2', { style: 'margin-top:0' }, 'Внешний вид'),
      seg('theme', 'Тема', 'Сайты с тёмной темой тоже подстроятся', [['system', 'Как в Windows'], ['light', 'Светлая'], ['dark', 'Тёмная']]),
      row('Цвет плавника', 'Кнопки, загрузка и выделение', dots),
      seg('motion', 'Анимации', '', [['smooth', 'Плавные'], ['fast', 'Быстрые'], ['off', 'Выключены']]),
      seg('bookmarksBar', 'Панель закладок', '', [['always', 'Всегда'], ['newtab', 'На новой вкладке'], ['never', 'Скрыта']]),
      pick('defaultZoom', 'Масштаб страниц', 'Для вкладок, которые вы откроете дальше', [75, 80, 90, 100, 110, 125, 150, 175, 200].map((v) => [v, v + '%']), Number),
      el('h2', {}, 'Поиск'),
      pick('engine', 'Поисковая система', 'Плавник показывает результаты на своей странице. Сайты для него находит открытый индекс Mwmbl', info.engines.map((e) => [e.id, e.name])),
      toggle('suggest', 'Подсказки поисковика', 'Текст из адресной строки отправляется поисковику, пока вы печатаете. Для Плавника это Википедия'),
      el('h2', {}, 'При запуске'),
      seg('startup', 'Открывать', '', [['newtab', 'Новую вкладку'], ['restore', 'Прошлые вкладки'], ['home', 'Домашнюю страницу']]),
      row('Домашняя страница', 'Адрес сайта. Пустое поле — стартовая страница', home),
      toggle('showHome', 'Кнопка «Домой» на панели'),
      row('Браузер по умолчанию', 'Ссылки из других программ будут открываться в Плавнике', def),
      el('h2', {}, 'Приватность'),
      toggle('blockTrackers', 'Блокировать трекеры', 'Базовый список рекламных и следящих сетей. Если сайт работает странно, попробуйте выключить'),
      toggle('gpc', 'Просить сайты не продавать мои данные', 'Сигналы Global Privacy Control и Do Not Track'),
      toggle('clearOnExit', 'Удалять историю и cookie при выходе', 'Прошлые вкладки тоже не сохранятся'),
      el('div.checks', {}, el('b', { style: 'font-weight:520' }, 'Удалить данные сейчас'), boxes, el('div.line', {}, wipe, said)),
      el('h2', {}, 'Загрузки и язык'),
      dirRow,
      toggle('askDownload', 'Спрашивать, куда сохранить файл'),
      toggle('spellcheck', 'Проверять правописание', 'Русский и английский'),
      el('h2', {}, 'Горячие клавиши'),
      el('div.keys', {}, KEYS.map(([a, b]) => el('div', {}, a, el('kbd', {}, b)))),
      el('h2', {}, 'О браузере'),
      row(`Плавник ${info.version}`, `Движок Chromium ${info.chromium}`),
    ];
  },
  async history() {
    const list = el('div');
    let limit = 200;
    const search = el('input', { type: 'search', placeholder: 'Найти в истории', ariaLabel: 'Найти в истории', oninput: () => { limit = 200; fill(); } });
    const fill = async () => {
      const items = await call('history', search.value, limit);
      const out = [];
      let day = '';
      const today = new Date().toDateString(), yest = new Date(Date.now() - 864e5).toDateString();
      for (const h of items) {
        const d = new Date(h.time), key = d.toDateString();
        if (key !== day) { day = key; out.push(el('h3', {}, key === today ? 'Сегодня' : key === yest ? 'Вчера' : d.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' }))); }
        const r = el('div.item', {}, el('time', {}, d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })), favicon(h.icon), el('a', { href: h.url, title: h.url }, el('b', {}, h.title || h.url), el('small', {}, hostOf(h.url))),
          el('button.tool', { title: 'Удалить из истории', ariaLabel: 'Удалить из истории', onclick: () => { call('removeHistory', h.time, h.url); r.classList.add('gone'); setTimeout(() => r.remove(), 220); } }, icon('close')));
        out.push(r);
      }
      if (items.length === limit) out.push(el('button.btn', { style: 'margin-top:16px', onclick: () => { limit += 400; fill(); } }, 'Показать ещё'));
      list.replaceChildren(...(out.length ? out : [el('p.empty', {}, search.value ? 'Ничего не нашлось. Попробуйте другое слово из названия или адреса.' : 'Здесь появятся сайты, которые вы откроете. Приватные окна в историю не попадают.')]));
    };
    await fill();
    return [el('div.head', {}, el('h1', {}, 'История'), el('button.btn', { onclick: (e) => confirmTwice(e.currentTarget, 'Удалить всю историю?', async () => { await call('clear', ['history']); fill(); }) }, 'Удалить всё')), search, list];
  },
  async bookmarks() {
    const list = el('div');
    let all = await call('bookmarks');
    const search = el('input', { type: 'search', placeholder: 'Найти в закладках', ariaLabel: 'Найти в закладках', oninput: () => fill() });
    const editor = (b, after) => {
      const title = el('input', { type: 'text', value: b?.title || '', placeholder: 'Название', ariaLabel: 'Название' });
      const url = el('input', { type: 'text', value: b?.url || '', placeholder: 'example.com', ariaLabel: 'Адрес' });
      const f = el('form.edit', { onsubmit: async (e) => { e.preventDefault(); if (await call('saveBookmark', url.value, title.value, b?.url)) after(); else { url.focus(); url.select(); } } }, title, url, el('button.btn.primary', {}, 'Сохранить'), el('button.btn', { type: 'button', onclick: after }, 'Отмена'));
      setTimeout(() => title.focus());
      return f;
    };
    const reload = async () => { all = await call('bookmarks'); fill(); };
    const fill = () => {
      const q = search.value.toLowerCase();
      const rows = all.filter((b) => (b.title + b.url).toLowerCase().includes(q)).map((b) => {
        const r = el('div.item', {}, favicon(b.icon), el('a', { href: b.url, title: b.url }, el('b', {}, b.title), el('small', {}, hostOf(b.url))),
          el('button.tool', { title: 'Изменить', ariaLabel: 'Изменить', onclick: () => r.replaceWith(editor(b, reload)) }, icon('edit')),
          el('button.tool', { title: 'Удалить', ariaLabel: 'Удалить', onclick: () => { call('removeBookmark', b.url); r.classList.add('gone'); } }, icon('trash')));
        return r;
      });
      list.replaceChildren(...(rows.length ? rows : [el('p.empty', {}, q ? 'Ничего не нашлось.' : 'Закладок пока нет. Откройте сайт и нажмите звёздочку в адресной строке или Ctrl+D.')]));
    };
    fill();
    return [el('div.head', {}, el('h1', {}, 'Закладки'), el('button.btn', { onclick: () => { if (!list.querySelector('.edit')) list.prepend(editor(null, reload)); } }, 'Добавить закладку')), search, list];
  },
  async downloads() {
    const items = await call('downloads');
    return [el('div.head', {}, el('h1', {}, 'Загрузки'), items.length > 0 && el('button.btn', { onclick: () => call('clearDownloads') }, 'Очистить список')),
      ...(items.length ? items.map((d) => downloadRow(d, (id, a) => call('download', id, a))) : [el('p.empty', {}, 'Здесь появятся файлы, которые вы скачаете.')])];
  },
};
// ——— Аккаунт ———
let mode = '', draft = {};
async function accountView() {
  const a = await call('account');
  const said = el('p.said', { role: 'status' }, a.error);
  const go = async (action, arg) => {
    said.textContent = '';
    main.classList.add('wait');
    const r = await call('accountDo', action, arg);
    main.classList.remove('wait');
    if (r.error) { said.textContent = r.error; return null; }
    return r;
  };
  const field = (name, label, props = {}, hint) => el('label.field', {}, el('span', {}, label), el('input', { name, type: 'text', spellcheck: false, value: draft[name] || '', ...props }), hint && el('small', {}, hint));
  const face = (u) => { const b = el('span.face', {}, [...u.name][0].toUpperCase()); b.dataset.accent = u.color; return b; };
  const vals = (f) => Object.fromEntries(new FormData(f));

  if (!a.me) {
    mode ||= a.known.length ? 'login' : 'create';
    const swap = (m) => { mode = m; draft = {}; show(true); };
    const create = () => {
      let color = 'koi';
      const dots = el('div.dots', { role: 'group', ariaLabel: 'Цвет аккаунта' }, ['koi', 'lagoon', 'kelp', 'medusa', 'amber'].map((id) => { const b = el('button.dot' + (id === color ? '.on' : ''), { type: 'button', ariaLabel: id, onclick: () => { color = id; for (const d of dots.children) d.classList.toggle('on', d === b); } }, icon('check')); b.dataset.accent = id; return b; }));
      return el('form.panel', { onsubmit: async (e) => {
        e.preventDefault();
        const v = vals(e.target);
        if (v.password !== v.again) { said.textContent = 'Пароли не совпадают'; return; }
        if (await go('create', { ...v, color })) show();
      } }, field('name', 'Имя', { maxLength: 40, autocomplete: 'off' }), field('login', 'Логин', { required: true, autocomplete: 'off' }), field('password', 'Пароль', { type: 'password', required: true }, 'Не короче 8 символов. Восстановить его нельзя: данные зашифрованы, и ключа нет ни у кого, кроме вас.'), field('again', 'Пароль ещё раз', { type: 'password', required: true }),
      el('div.field', {}, el('span', {}, 'Цвет'), dots), said, el('div.line', {}, el('button.btn.primary', {}, 'Создать аккаунт'), el('button.btn', { type: 'button', onclick: () => swap('login') }, 'У меня уже есть')));
    };
    const login = () => {
      const f = el('form.panel', { onsubmit: async (e) => { e.preventDefault(); if (await go('login', { ...vals(f), file: draft.file })) { draft = {}; show(); } } },
        a.known.length > 0 && el('div.known', {}, a.known.map((u) => el('button.who', { type: 'button', onclick: () => { delete draft.file; f.elements.login.value = u.login; f.elements.password.focus(); } }, face(u), el('span', {}, u.name)))),
        field('login', 'Логин', { required: true, readOnly: !!draft.file, autocomplete: 'off' }), field('password', 'Пароль', { type: 'password', required: true }), said,
        el('div.line', {}, el('button.btn.primary', {}, 'Войти'), el('button.btn', { type: 'button', onclick: () => swap('create') }, 'Создать новый')),
        el('div.other', {}, el('b', {}, 'Аккаунт с другого компьютера'), el('p', {}, draft.file ? 'Выбран файл ' + draft.file : 'Выберите файл аккаунта (.plavnik) в папке облака или на флешке.'), el('button.btn', { type: 'button', onclick: async () => { const r = await go('file'); if (r?.file) { draft = r; await show(true); main.querySelector('[name=password]').focus(); } } }, 'Выбрать файл')));
      return f;
    };
    return [el('h1', {}, mode === 'create' ? 'Создайте аккаунт Плавника' : 'Вход в Плавник'), el('p.lead', {}, 'Закладки, история и настройки хранятся под вашим паролем. Через папку облака их увидят и другие ваши компьютеры. Почта и телефон не нужны.'), mode === 'create' ? create() : login()];
  }

  const me = a.me;
  const sw = (kind, title) => row(title, '', el('input.switch', { type: 'checkbox', role: 'switch', ariaLabel: title, checked: me.sync[kind], onchange: (e) => go('setSync', { kind, on: e.target.checked }) }));
  const pass = el('form.panel', { hidden: true, onsubmit: async (e) => { e.preventDefault(); const v = vals(pass); if (v.password !== v.again) { said.textContent = 'Пароли не совпадают'; return; } if (await go('password', v)) { pass.hidden = true; pass.reset(); said.textContent = 'Пароль изменён. На других компьютерах нужно войти заново'; } } },
    field('old', 'Текущий пароль', { type: 'password', required: true }), field('password', 'Новый пароль', { type: 'password', required: true }), field('again', 'Новый пароль ещё раз', { type: 'password', required: true }), el('div.line', {}, el('button.btn.primary', {}, 'Сменить пароль'), el('button.btn', { type: 'button', onclick: () => { pass.hidden = true; } }, 'Отмена')));
  return [
    el('div.me', {}, face(me), el('div', {}, el('h1', {}, me.name), el('small', {}, me.login))), said,
    el('h2', { style: 'margin-top:0' }, 'Что хранить в аккаунте'), sw('bookmarks', 'Закладки'), sw('history', 'История'), sw('settings', 'Настройки и сайты стартовой страницы'),
    el('h2', {}, 'Другие компьютеры'),
    row(me.own ? 'Аккаунт хранится только на этом компьютере' : 'Аккаунт лежит в папке', me.own ? 'Выберите папку OneDrive, Google Диска, Яндекс Диска или Dropbox. На другом компьютере откройте «Вход» и укажите файл из этой папки. Файл зашифрован: облако увидит только логин и имя.' : me.folder,
      el('button.btn', { onclick: async () => { if (await go('folder')) show(true); } }, me.own ? 'Выбрать папку' : 'Сменить'), !me.own && el('button.btn', { onclick: async () => { if (await go('home')) show(true); } }, 'Вернуть сюда')),
    row('Синхронизация', a.time ? 'Последний раз: ' + new Date(a.time).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : 'Ещё не было', el('button.btn', { onclick: async () => { if (await go('sync')) show(true); } }, 'Синхронизировать')),
    el('h2', {}, 'Безопасность'), row('Пароль', '', el('button.btn', { onclick: () => { pass.hidden = false; pass.elements.old.focus(); } }, 'Сменить пароль')), pass,
    row('Выйти', 'Закладки и история останутся на этом компьютере', el('button.btn', { onclick: async () => { if (await go('logout')) { mode = 'login'; show(); } } }, 'Выйти')),
    row('Удалить аккаунт', 'Сотрёт файл аккаунта. Данные в браузере останутся', el('button.btn', { onclick: (e) => confirmTwice(e.currentTarget, 'Удалить навсегда?', async () => { if (await go('remove')) { mode = ''; show(); } }) }, 'Удалить')),
  ];
}
function confirmTwice(b, text, run) {
  if (b.dataset.sure) { delete b.dataset.sure; b.textContent = b.was; return run(); }
  b.was = b.textContent; b.dataset.sure = 1; b.textContent = text;
  setTimeout(() => { if (b.dataset.sure) { delete b.dataset.sure; b.textContent = b.was; } }, 4000);
}
plavnik.on('settings', (s) => { applyLook({ ...s, incognito: info?.incognito }); document.querySelectorAll('.seg').forEach((x) => x.fit()); });
plavnik.on('account', () => current() === 'account' && !main.classList.contains('wait') && !main.querySelector('.panel:not([hidden])') && show(true));
plavnik.on('downloads', () => current() === 'downloads' && show(true));
plavnik.on('history', () => current() === 'history' && show(true));
plavnik.on('bookmarks', () => current() === 'bookmarks' && !document.querySelector('.edit') && show(true));
document.fonts.ready.then(() => document.querySelectorAll('.seg').forEach((x) => x.fit()));
show();
