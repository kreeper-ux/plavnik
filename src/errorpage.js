// Страница ошибки рисуется прямо в документе, который Chromium открыл вместо сайта:
// адрес и история вкладки остаются верными, «Обновить» повторяет запрос.
const TEXT = {
  [-105]: ['Сайт не найден', 'Проверьте, нет ли опечатки в адресе. Если адрес верный, возможно, сайт больше не существует.'],
  [-106]: ['Нет подключения к интернету', 'Проверьте кабель или Wi-Fi и обновите страницу.'],
  [-102]: ['Сайт не принял подключение', 'Сервер работает, но отказал в соединении. Попробуйте позже.'],
  [-118]: ['Сайт не отвечает', 'Сервер слишком долго молчит. Обновите страницу или зайдите позже.'],
  [-7]: ['Сайт не отвечает', 'Сервер слишком долго молчит. Обновите страницу или зайдите позже.'],
  [-101]: ['Соединение прервалось', 'Обновите страницу. Если не поможет, проверьте сеть, VPN или прокси.'],
  [-310]: ['Сайт перенаправляет по кругу', 'Удалите данные этого сайта: нажмите на значок слева от адреса.'],
  [-6]: ['Файл не найден', 'Возможно, его переместили или удалили.'],
};
function errorScript(code, url, look, dark) {
  let [title, text] = TEXT[code] || ['Страница не открылась', 'Обновите страницу. Если не поможет, проверьте подключение к интернету.'];
  if (code <= -200 && code > -300) [title, text] = ['Подключение не защищено', 'Сайт прислал неверный сертификат: возможно, кто-то вмешивается в соединение. Плавник не стал открывать страницу, чтобы не раскрыть ваши данные.'];
  let host = url;
  try { host = new URL(url).host || url; } catch {}
  const d = dark || look.incognito;
  const css = `html{color-scheme:${d ? 'dark' : 'light'}}body{margin:0;min-height:100vh;display:grid;place-items:center;background:${look.incognito ? '#1d1838' : dark ? '#0f2e38' : '#e6f0f2'};color:${d ? '#e3f0f2' : '#12323b'};font:16px/1.55 "Segoe UI Variable","Segoe UI",sans-serif}main{width:min(480px,86vw)}h1{font-size:28px;line-height:1.2;margin:0 0 12px;font-weight:650}p{margin:0 0 10px}small{opacity:.7;font-size:13px}button{margin:18px 0 20px;font:600 15px "Segoe UI",sans-serif;padding:10px 20px;border:0;border-radius:10px;background:#c2411f;color:#fff;cursor:pointer}button:focus-visible{outline:3px solid #0e8c97;outline-offset:2px}`;
  const script = `(()=>{const d=document;d.head.replaceChildren();d.body.replaceChildren();d.body.removeAttribute('class');d.title=${JSON.stringify(title)};const e=(t,x,p)=>{const n=d.createElement(t);n.textContent=x;p.append(n);return n};e('style',${JSON.stringify(css)},d.head);const m=e('main','',d.body);e('h1',${JSON.stringify(title)},m);e('p',${JSON.stringify(host)},m).style.fontWeight=600;e('p',${JSON.stringify(text)},m);e('button','Обновить страницу',m).onclick=()=>location.reload();m.append(d.createElement('br'));e('small','Код ошибки: ${Number(code)}',m)})()`;
  return { title, script };
}
module.exports = { errorScript };
