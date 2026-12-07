// Svirac KR-100 – Electron glavni proces (Windows 11)
const { app, BrowserWindow, protocol, net, ipcMain, dialog, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const SRC = path.join(__dirname, 'src');
// gramofon (1723 x 1352) + lijevi izbornik (0.2 širine) + gornja traka (0.095 širine)
const ASPECT = 1.2 / (1352 / 1723 + 0.095);
const AUDIO_EXT = /\.(mp3|wav|flac|ogg|oga|m4a|aac|opus|webm|wma|aif|aiff)$/i;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let deckCount = 0;
const windows = new Set();
// datoteke s kojima je prozor otvoren: prozor ih sam zatraži kad je spreman (ne mogu se izgubiti)
// Datoteke za prozor čuvaju se dok prozor ne bude spreman (dok se učitava, poruke bi se izgubile).
// Explorer za 10 označenih pjesama pokrene program 10 puta: prvi preuzme ostale preko second-instance.
const initialPaths = new Map();
const readyWc = new Set();
function deliverPaths(win, files) {
  const id = win.webContents.id;
  if (readyWc.has(id)) win.webContents.send('open-paths', files);
  else initialPaths.set(id, (initialPaths.get(id) || []).concat(files));
}

function filesFromArgv(argv) {
  return argv.slice(1).filter((a) => !a.startsWith('-') && AUDIO_EXT.test(a) && fs.existsSync(a));
}

function createWindow(initialFiles = []) {
  deckCount += 1;
  const width = 1250;
  const win = new BrowserWindow({
    width, height: Math.round(width / ASPECT),
    minWidth: 640, minHeight: Math.round(640 / ASPECT),
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: true, maximizable: false, fullscreenable: true,
    title: 'Svirac KR-100',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setAspectRatio(ASPECT);
  win.loadURL(`app://svirac/index.html?deck=${deckCount}`);
  const wcId = win.webContents.id;
  if (initialFiles.length) initialPaths.set(wcId, initialFiles);
  if (SELFTEST && deckCount === 1) runSelfTest(win);
  windows.add(win);
  win.on('closed', () => { windows.delete(win); initialPaths.delete(wcId); readyWc.delete(wcId); });
  return win;
}

// Samotest (samo za automatsku provjeru builda): SVIRAC_SELFTEST=putanja.json
// zapiše stanje gramofona nakon učitavanja glazbe i zatvori program.
const SELFTEST = process.env.SVIRAC_SELFTEST;
function runSelfTest(win) {
  const log = [];
  let maxMemMB = 0, loadedAt = null;
  const t0 = Date.now();
  win.webContents.on('console-message', (e, level, message) => log.push(`${e.level ?? level}: ${e.message ?? message}`));
  win.webContents.on('render-process-gone', (_e, d) => log.push(`render-process-gone: ${d.reason}`));
  const tick = async () => {
    let st = null;
    try {
      st = await win.webContents.executeJavaScript(`(() => { const v = window.__svirac; if (!v) return null; const n = v.audio.now(); const sr = v.audio.sampleRate;
        return { has: v.S.hasTrack, type: v.track.type, side: v.track.side, title: v.track.title, artist: v.track.artist, segs: v.track.segs.length,
          lenSec: v.track.len / sr, posSec: n.pos / sr, vel: n.recVel, motor: v.S.motorOn, needle: v.S.needle, rpm: v.S.rpm, sr,
          filled: v.slots.filter(Boolean).length, toasts: v.toasts.slice() }; })()`);
    } catch (err) { log.push('executeJavaScript: ' + err.message); }
    for (const m of app.getAppMetrics()) maxMemMB = Math.max(maxMemMB, Math.round(m.memory.workingSetSize / 1024));
    if (st && st.has && loadedAt == null) loadedAt = (Date.now() - t0) / 1000;
    const minFilled = +(process.env.SVIRAC_SELFTEST_FILLED || 0);
    const done = st && st.has && st.posSec > 3 && st.vel > 0.5 && st.filled >= minFilled && (!minFilled || st.type === 'lp');
    if (done || Date.now() - t0 > 120000) {
      fs.writeFileSync(SELFTEST, JSON.stringify({ ok: !!done, loadedAt, secs: (Date.now() - t0) / 1000, maxMemMB, st, log }, null, 1));
      app.exit(0);
      return;
    }
    setTimeout(tick, 1000);
  };
  win.webContents.once('did-finish-load', () => setTimeout(tick, 1000));
}

app.on('second-instance', (_e, argv) => {
  const files = filesFromArgv(argv);
  const win = [...windows][0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
    if (files.length) deliverPaths(win, files);
  } else earlyPaths.push(...files); // prozor još nije napravljen
});
const earlyPaths = [];

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(SRC, rel));
    if (!file.startsWith(SRC)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow(filesFromArgv(process.argv).concat(earlyPaths.splice(0)));
});

app.on('window-all-closed', () => app.quit());

// ---------- IPC ----------
ipcMain.handle('initial-paths', (e) => {
  readyWc.add(e.sender.id);
  const p = initialPaths.get(e.sender.id) || [];
  initialPaths.delete(e.sender.id);
  return p;
});
const FILTERS = [{ name: 'Glazba', extensions: ['mp3', 'wav', 'flac', 'ogg', 'oga', 'm4a', 'aac', 'opus', 'webm', 'aif', 'aiff'] }, { name: 'Sve datoteke', extensions: ['*'] }];

ipcMain.handle('open-files', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { title: 'Otvori glazbu (više pjesama označi s Ctrl ili Shift, sve s Ctrl+A)', properties: ['openFile', 'multiSelections'], filters: FILTERS });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('open-folder', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  // Windowsov prozor za odabir mape ne prikazuje datoteke, pa se mapa bira klikom na bilo
  // koju pjesmu u njoj: tako se vide mp3 i ostale glazbene datoteke.
  const r = await dialog.showOpenDialog(win, {
    title: 'Otvori mapu: klikni bilo koju pjesmu iz mape – na ploču ide cijela mapa',
    buttonLabel: 'Otvori mapu',
    properties: ['openFile'], filters: FILTERS,
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 0 || out.length > 5000) return; // samo ta mapa, bez podmapa
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const d of ents) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) walk(p, depth + 1);
      else if (AUDIO_EXT.test(d.name)) out.push(p);
    }
  };
  walk(path.dirname(r.filePaths[0]), 0);
  return out;
});

ipcMain.handle('read-file', async (_e, p) => {
  if (typeof p !== 'string' || !AUDIO_EXT.test(p)) throw new Error('Nepodržana datoteka');
  const buf = await fs.promises.readFile(p);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
});

ipcMain.on('win', (e, action, arg) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  switch (action) {
    case 'minimize': win.minimize(); break;
    case 'close': win.close(); break;
    case 'top': win.setAlwaysOnTop(!!arg); break;
    case 'fullscreen': win.setFullScreen(!win.isFullScreen()); break;
    case 'size': {
      const w = Math.max(640, Math.min(4000, Number(arg) || 1250));
      win.setFullScreen(false);
      win.setSize(w, Math.round(w / ASPECT));
      break;
    }
    case 'new-deck': {
      const n = createWindow();
      const [x, y] = win.getPosition();
      n.setPosition(x + 40, y + 40);
      break;
    }
  }
});

// pomicanje prozora povlačenjem kućišta
const drags = new Map();
ipcMain.on('drag-start', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || win.isFullScreen()) return;
  const c = screen.getCursorScreenPoint();
  const [wx, wy] = win.getPosition();
  const [ww, wh] = win.getSize();
  const off = { x: c.x - wx, y: c.y - wy };
  clearInterval(drags.get(win.id));
  drags.set(win.id, setInterval(() => {
    if (win.isDestroyed()) return;
    const p = screen.getCursorScreenPoint();
    win.setBounds({ x: p.x - off.x, y: p.y - off.y, width: ww, height: wh });
  }, 8));
});
ipcMain.on('drag-end', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  clearInterval(drags.get(win.id)); drags.delete(win.id);
});
