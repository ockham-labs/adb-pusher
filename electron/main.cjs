const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile, spawn } = require('child_process');

const isDev = process.env.NODE_ENV === 'development';

let mainWindow = null;

// ---- persisted settings (survives app restarts) ------------------------
// Stored as plain JSON in Electron's per-app userData folder, e.g.
// ~/Library/Application Support/ADB Pusher/settings.json on macOS.
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
  } catch {
    return {};
  }
}

function writeSettings(patch) {
  const current = readSettings();
  const updated = { ...current, ...patch };
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(updated, null, 2));
  } catch (err) {
    console.warn('[settings] could not write settings.json:', err.message);
  }
  return updated;
}

ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (event, patch) => writeSettings(patch));

// Resolve the adb binary. Homebrew installs it to one of these on Apple
// Silicon / Intel Macs; falls back to just "adb" and relies on PATH.
function resolveAdbPath() {
  const candidates = [
    '/opt/homebrew/bin/adb',
    '/usr/local/bin/adb',
    'adb'
  ];
  for (const c of candidates) {
    if (c === 'adb') return c;
    if (fs.existsSync(c)) return c;
  }
  return 'adb';
}

const ADB = resolveAdbPath();

function createWindow() {
  const win = new BrowserWindow({
    width: 860,
    height: 640,
    minWidth: 640,
    minHeight: 480,
    backgroundColor: '#0d1210',
    titleBarStyle: 'hiddenInset',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow = win;
  win.on('closed', () => {
    mainWindow = null;
  });

  if (isDev) {
    win.loadURL('http://localhost:5173');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---- adb devices -----------------------------------------------------
ipcMain.handle('adb:devices', () => {
  return new Promise((resolve) => {
    execFile(ADB, ['devices', '-l'], (err, stdout) => {
      if (err) {
        resolve({ ok: false, error: err.message, devices: [] });
        return;
      }
      const lines = stdout.split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
      const devices = lines.map((line) => {
        const [id, status, ...rest] = line.split(/\s+/);
        const modelMatch = rest.join(' ').match(/model:(\S+)/);
        return {
          id,
          status,
          model: modelMatch ? modelMatch[1].replace(/_/g, ' ') : id
        };
      });
      resolve({ ok: true, devices });
    });
  });
});

// ---- native file picker -------------------------------------------------
ipcMain.handle('dialog:selectFiles', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    // Combining openFile + openDirectory lets the same dialog pick a
    // mix of individual files and whole folders — adb push handles
    // directories recursively on its own, same as drag-and-drop does.
    properties: ['openFile', 'openDirectory', 'multiSelections']
  });
  if (result.canceled) return { canceled: true, paths: [] };
  return { canceled: false, paths: result.filePaths };
});

// ---- shared adb transfer runner (used by both push and pull) -----------
// Streams progress back to the renderer: a live 'pushing'/'pulling' event
// with percent as adb reports it (it writes lines like "[ 45%] filename"
// during the transfer), then a final 'done'/'error' event. adb also
// prints a summary line once finished — e.g. "42.1 MB/s (52428800 bytes
// in 1.087s)" — which we parse out and attach as `speed` so the UI can
// show real throughput rather than us estimating it ourselves.
const SPEED_RE = /([\d.]+\s*[KMGT]?B\/s)/i;
const PERCENT_RE = /\[\s*(\d{1,3})%\]/;

function formatSpeed(bytesPerSec) {
  if (!isFinite(bytesPerSec) || bytesPerSec <= 0) return null;
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let val = bytesPerSec;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(1)} ${units[i]}`;
}

function runAdbTransfer({ direction, deviceId, localArg, remoteArg, fileSize, fileName, sender, active }) {
  const progressChannel = direction === 'push' ? 'adb:push-progress' : 'adb:pull-progress';
  const inProgressStatus = direction === 'push' ? 'pushing' : 'pulling';

  return new Promise((resolve) => {
    const args =
      direction === 'push'
        ? ['-s', deviceId, 'push', localArg, remoteArg]
        : ['-s', deviceId, 'pull', remoteArg, localArg];
    const child = spawn(ADB, args);
    active.child = child;
    let combinedOutput = '';
    let lastPercent = -1;
    let lastBytes = 0;
    let lastTime = Date.now();

    const handleChunk = (buf) => {
      const text = buf.toString();
      combinedOutput += text;

      // adb overwrites its progress line with \r; check the most
      // recent one in this chunk for a percentage to report live.
      const percentMatches = text.match(new RegExp(PERCENT_RE, 'g'));
      if (percentMatches && percentMatches.length > 0) {
        const last = percentMatches[percentMatches.length - 1];
        const percent = parseInt(last.match(PERCENT_RE)[1], 10);
        if (percent !== lastPercent) {
          const now = Date.now();
          const bytesNow = fileSize > 0 ? (percent / 100) * fileSize : 0;
          const deltaTime = (now - lastTime) / 1000;
          const deltaBytes = bytesNow - lastBytes;
          const liveSpeed =
            fileSize > 0 && deltaTime > 0 ? formatSpeed(deltaBytes / deltaTime) : null;

          lastPercent = percent;
          lastBytes = bytesNow;
          lastTime = now;

          sender.send(progressChannel, {
            fileName,
            status: inProgressStatus,
            percent,
            liveSpeed
          });
        }
      }
    };

    child.stdout.on('data', handleChunk);
    child.stderr.on('data', handleChunk);

    child.on('close', (code) => {
      if (code === 0) {
        const speedMatch = combinedOutput.match(SPEED_RE);
        resolve({ fileName, status: 'done', speed: speedMatch ? speedMatch[1] : null });
      } else if (active.cancelled) {
        resolve({ fileName, status: 'error', message: 'Cancelled by user' });
      } else {
        resolve({
          fileName,
          status: 'error',
          message: combinedOutput.trim() || `exit code ${code}`
        });
      }
    });

    child.on('error', (err) => {
      resolve({ fileName, status: 'error', message: err.message });
    });
  });
}

// Tracks the currently-running push batch so a cancel request from the
// renderer can kill the in-flight adb process and stop remaining files
// in the queue from starting.
let activePush = null; // { cancelled: boolean, child: ChildProcess | null }

ipcMain.handle('adb:cancel-push', () => {
  if (activePush) {
    activePush.cancelled = true;
    if (activePush.child) {
      activePush.child.kill();
    }
  }
  return { ok: true };
});

ipcMain.handle('adb:push', async (event, { deviceId, localPaths, destPath }) => {
  const sender = event.sender;
  const results = [];
  activePush = { cancelled: false, child: null };

  for (let i = 0; i < localPaths.length; i += 1) {
    if (activePush.cancelled) break;

    const localPath = localPaths[i];
    const fileName = path.basename(localPath);
    let fileSize = 0;
    try {
      fileSize = fs.statSync(localPath).size;
    } catch {
      fileSize = 0;
    }

    sender.send('adb:push-progress', { fileName, status: 'pushing', percent: 0 });

    const result = await runAdbTransfer({
      direction: 'push',
      deviceId,
      localArg: localPath,
      remoteArg: destPath,
      fileSize,
      fileName,
      sender,
      active: activePush
    });

    sender.send('adb:push-progress', result);
    results.push(result);
  }

  // Anything still left in the queue when we broke out early (cancelled
  // before it even started) needs its own event too, so the renderer's
  // queue/log state doesn't get stuck showing it as pending forever.
  if (activePush.cancelled) {
    for (let i = results.length; i < localPaths.length; i += 1) {
      const fileName = path.basename(localPaths[i]);
      const cancelledResult = { fileName, status: 'error', message: 'Cancelled by user' };
      sender.send('adb:push-progress', cancelledResult);
      results.push(cancelledResult);
    }
  }

  activePush = null;
  return results;
});

// ---- adb pull with progress ---------------------------------------------
// Mirrors adb:push above, but downloads from device to Mac instead. Each
// item is { remotePath, localPath, fileName, isFolder }. For files we
// query the remote size first (via `stat`) so we can show a live speed
// estimate the same way push does; folders skip that (percent-only, plus
// the final actual speed adb reports once done).
let activePull = null; // { cancelled: boolean, child: ChildProcess | null }

ipcMain.handle('adb:cancel-pull', () => {
  if (activePull) {
    activePull.cancelled = true;
    if (activePull.child) {
      activePull.child.kill();
    }
  }
  return { ok: true };
});

function getRemoteFileSize(deviceId, remotePath) {
  return new Promise((resolve) => {
    const remoteCmd = `stat -c%s ${shellQuote(remotePath)} 2>/dev/null`;
    execFile(ADB, ['-s', deviceId, 'shell', remoteCmd], (err, stdout) => {
      const n = parseInt((stdout || '').trim(), 10);
      resolve(Number.isFinite(n) ? n : 0);
    });
  });
}

ipcMain.handle('adb:pull', async (event, { deviceId, items }) => {
  const sender = event.sender;
  const results = [];
  activePull = { cancelled: false, child: null };

  for (let i = 0; i < items.length; i += 1) {
    if (activePull.cancelled) break;

    const { remotePath, localPath, fileName, isFolder } = items[i];
    const fileSize = isFolder ? 0 : await getRemoteFileSize(deviceId, remotePath);

    sender.send('adb:pull-progress', { fileName, status: 'pulling', percent: 0 });

    const result = await runAdbTransfer({
      direction: 'pull',
      deviceId,
      localArg: localPath,
      remoteArg: remotePath,
      fileSize,
      fileName,
      sender,
      active: activePull
    });

    sender.send('adb:pull-progress', result);
    results.push(result);
  }

  if (activePull.cancelled) {
    for (let i = results.length; i < items.length; i += 1) {
      const fileName = items[i].fileName;
      const cancelledResult = { fileName, status: 'error', message: 'Cancelled by user' };
      sender.send('adb:pull-progress', cancelledResult);
      results.push(cancelledResult);
    }
  }

  activePull = null;
  return results;
});

// ---- native dialogs for choosing where pulled files land on the Mac ----
ipcMain.handle('dialog:selectSaveFile', async (event, { defaultName }) => {
  const result = await dialog.showSaveDialog(mainWindow, { defaultPath: defaultName });
  if (result.canceled || !result.filePath) return { canceled: true };
  return { canceled: false, path: result.filePath };
});

ipcMain.handle('dialog:selectFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || result.filePaths.length === 0) return { canceled: true };
  return { canceled: false, path: result.filePaths[0] };
});

// ---- adb shell: list directory on device ------------------------------
// Used by the destination folder browser. Uses `find -L <path> -mindepth 1
// -maxdepth 1 -type d` rather than `ls -p`. Two reasons:
//   1. `find -L` follows symlinks when deciding what counts as a
//      directory — ROM libraries very often use symlinked subfolders
//      (e.g. pointing at an SD card), and plain `ls -p` marks symlinks
//      with "@" instead of "/", which silently hid them from the browser.
//   2. `find` reliably emits one full path per line regardless of
//      device/ls-implementation quirks, which is more consistent across
//      Android's toybox than parsing `ls` classification characters.
function shellQuote(str) {
  return `'${str.replace(/'/g, `'\\''`)}'`;
}

ipcMain.handle('adb:listdir', (event, { deviceId, dirPath }) => {
  return new Promise((resolve) => {
    const normalized = dirPath.replace(/\/+$/, '') || '/';
    const q = shellQuote(normalized);
    // One shell round-trip: list dirs, print a marker, then list files.
    const remoteCmd =
      `find -L ${q} -mindepth 1 -maxdepth 1 -type d 2>/dev/null; ` +
      `echo '---FILES---'; ` +
      `find -L ${q} -mindepth 1 -maxdepth 1 -type f 2>/dev/null`;

    execFile(
      ADB,
      ['-s', deviceId, 'shell', remoteCmd],
      { maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const [dirSection = '', fileSection = ''] = stdout.split('---FILES---');

        const toNames = (section) =>
          section
            .split('\n')
            .map((l) => l.replace(/\r$/, '').trim())
            .filter(Boolean)
            .map((full) => full.slice(full.lastIndexOf('/') + 1))
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b));

        const folders = toNames(dirSection);
        const files = toNames(fileSection);

        // `find` can exit non-zero on a permission error for one child
        // while still successfully listing everything else — only treat
        // this as a real failure if we got nothing at all back.
        if (err && folders.length === 0 && files.length === 0) {
          resolve({ ok: false, error: (stderr || err.message).trim() });
          return;
        }

        resolve({ ok: true, folders, files });
      }
    );
  });
});

// ---- adb shell: delete a file or folder on device ----------------------
ipcMain.handle('adb:delete', (event, { deviceId, targetPath }) => {
  return new Promise((resolve) => {
    const remoteCmd = `rm -r ${shellQuote(targetPath)}`;
    execFile(ADB, ['-s', deviceId, 'shell', remoteCmd], (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, error: (stderr || err.message).trim() });
        return;
      }
      resolve({ ok: true });
    });
  });
});

// ---- adb shell: create a new folder on device --------------------------
ipcMain.handle('adb:mkdir', (event, { deviceId, dirPath }) => {
  return new Promise((resolve) => {
    const remoteCmd = `mkdir -p ${shellQuote(dirPath)}`;
    execFile(ADB, ['-s', deviceId, 'shell', remoteCmd], (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, error: (stderr || err.message).trim() });
        return;
      }
      resolve({ ok: true });
    });
  });
});
