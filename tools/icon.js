// Рисует assets/icon.png и icon.ico: npm run icon
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'assets');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><defs><clipPath id="c"><rect x="8" y="8" width="240" height="240" rx="62"/></clipPath></defs><g clip-path="url(#c)"><rect width="256" height="256" fill="#d9ebef"/><path transform="translate(22 14) scale(8.900)" fill="#e8502a" d="M2.500 20C8.500 18.500 9 6.500 19.500 3c-2.600 6-1.800 12.500 2 17z"/><path d="M0 176c36-22 62-22 96-4s70 18 104 0 40-14 56-8v92H0z" fill="#2f8391"/><path d="M0 208c40 16 70 14 108-2s86-18 148 4v46H0z" fill="#12505e"/></g></svg>`;
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 256, height: 256, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;overflow:hidden">${svg}`));
  await new Promise((r) => setTimeout(r, 600));
  const img = nativeImage.createFromBuffer((await w.webContents.capturePage()).toPNG());
  const pngs = [16, 24, 32, 48, 64, 128, 256].map((s) => [s, img.resize({ width: s, height: s, quality: 'best' }).toPNG()]);
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let at = head.length;
  pngs.forEach(([s, p], i) => { const o = 6 + i * 16; head[o] = head[o + 1] = s % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(p.length, o + 8); head.writeUInt32LE(at, o + 12); at += p.length; });
  fs.writeFileSync(path.join(out, 'icon.png'), pngs.at(-1)[1]);
  fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([head, ...pngs.map((p) => p[1])]));
  app.quit();
});
