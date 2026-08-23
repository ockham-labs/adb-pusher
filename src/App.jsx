import React, { useEffect, useRef, useState, useCallback } from 'react';

const DEFAULT_DEST = '/sdcard/Download/';

function StatusDot({ status }) {
  const color =
    status === 'device' ? 'bg-phosphor' : status === 'unauthorized' ? 'bg-amber' : 'bg-rust';
  return <span className={`inline-block w-2 h-2 rounded-full ${color} pulse-dot`} />;
}

function Icon({ name, className = 'w-4 h-4' }) {
  const paths = {
    refresh: 'M4 4v5h5M20 20v-5h-5M4 9a8 8 0 0114-5M20 15a8 8 0 01-14 5',
    check: 'M5 13l4 4L19 7',
    x: 'M6 6l12 12M18 6L6 18',
    drop: 'M12 3v12m0 0l-4-4m4 4l4-4M5 21h14',
    folder: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z',
    chevronRight: 'M9 6l6 6-6 6',
    up: 'M12 19V5M5 12l7-7 7 7',
    plus: 'M12 5v14M5 12h14',
    file: 'M6 3h8l4 4v14a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM14 3v4h4',
    trash: 'M4 7h16M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2M6 7l1 13a1 1 0 001 1h8a1 1 0 001-1l1-13',
    download: 'M12 3v12m0 0l-4-4m4 4l4-4M4 21h16'
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={paths[name]} />
    </svg>
  );
}

function normalizeDir(p) {
  if (!p.startsWith('/')) p = '/' + p;
  if (!p.endsWith('/')) p += '/';
  return p.replace(/\/{2,}/g, '/');
}

function FolderBrowser({
  deviceId,
  initialPath,
  mode = 'destination', // 'destination' (pick a push target) | 'browse' (pull files/folders down)
  pullingNames = [],
  onStopPull,
  onCancel,
  onSelect,
  onPullFile,
  onPullFolder
}) {
  const [currentPath, setCurrentPath] = useState(normalizeDir(initialPath || '/sdcard/'));
  const [folders, setFolders] = useState([]);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null); // { name, kind: 'folder'|'file' } | null
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async (p) => {
    setLoading(true);
    setError('');
    const res = await window.electronAPI.listDir(deviceId, p);
    setLoading(false);
    if (res.ok) {
      setFolders(res.folders);
      setFiles(res.files || []);
    } else {
      setError(res.error || 'Could not list this folder');
      setFolders([]);
      setFiles([]);
    }
  }, [deviceId]);

  useEffect(() => {
    load(currentPath);
  }, [currentPath, load]);

  const goInto = (name) => setCurrentPath((p) => normalizeDir(p + name));

  const goUp = () => {
    const trimmed = currentPath.replace(/\/$/, '');
    const parent = trimmed.substring(0, trimmed.lastIndexOf('/')) || '/';
    setCurrentPath(normalizeDir(parent));
  };

  const createFolder = async () => {
    if (!newFolderName.trim()) return;
    const target = normalizeDir(currentPath + newFolderName.trim());
    const res = await window.electronAPI.mkdir(deviceId, target);
    if (res.ok) {
      setNewFolderName('');
      setShowNewFolder(false);
      load(currentPath);
    } else {
      setError(res.error || 'Could not create folder');
    }
  };

  const performDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    const target =
      confirmDelete.kind === 'folder'
        ? normalizeDir(currentPath + confirmDelete.name)
        : currentPath + confirmDelete.name;
    const res = await window.electronAPI.deleteEntry(deviceId, target);
    setDeleting(false);
    setConfirmDelete(null);
    if (res.ok) {
      load(currentPath);
    } else {
      setError(res.error || 'Could not delete');
    }
  };

  const segments = currentPath.split('/').filter(Boolean);
  const isEmpty = folders.length === 0 && files.length === 0;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 font-mono">
      <div className="bg-panel border border-line rounded-xl w-[480px] max-h-[70vh] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-line">
          <p className="text-[10px] uppercase tracking-wider text-paper/40">
            {mode === 'browse' ? 'browse device' : 'choose destination'}
          </p>
          <div className="flex items-center gap-1 mt-1 text-xs flex-wrap">
            <button onClick={() => setCurrentPath('/')} className="text-phosphor hover:underline">/</button>
            {segments.map((seg, i) => (
              <React.Fragment key={i}>
                <span className="text-paper/30">/</span>
                <button
                  onClick={() => setCurrentPath(normalizeDir('/' + segments.slice(0, i + 1).join('/')))}
                  className="text-phosphor hover:underline"
                >
                  {seg}
                </button>
              </React.Fragment>
            ))}
          </div>
        </div>

        {mode === 'browse' && pullingNames.length > 0 && (
          <div className="px-4 py-2 border-b border-line bg-amber/5 flex items-center justify-between">
            <span className="text-xs text-amber font-mono flex items-center gap-1.5">
              <Icon name="refresh" className="w-3 h-3 animate-spin" />
              pulling {pullingNames.length} item{pullingNames.length === 1 ? '' : 's'}&hellip;
            </span>
            <button
              onClick={onStopPull}
              className="text-xs text-rust border border-rust/40 rounded-full px-2.5 py-1 font-mono hover:bg-rust/10"
            >
              stop
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-2 py-2">
          {currentPath !== '/' && (
            <button
              onClick={goUp}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm text-paper/60 hover:bg-line/50 hover:text-paper"
            >
              <Icon name="up" className="w-3.5 h-3.5" />
              ..
            </button>
          )}

          {loading && <p className="text-xs text-paper/30 px-2 py-2">loading&hellip;</p>}
          {!loading && error && <p className="text-xs text-rust/80 px-2 py-2">{error}</p>}
          {!loading && !error && isEmpty && (
            <p className="text-xs text-paper/30 px-2 py-2">this folder is empty</p>
          )}

          {!loading &&
            folders.map((name) => {
              const isPulling = pullingNames.includes(name);
              return (
                <div
                  key={`d-${name}`}
                  className="group flex items-center gap-2 pl-[7px] pr-2 py-1.5 rounded text-sm text-paper/80 border-l-2 border-transparent hover:border-phosphor hover:bg-line/60"
                >
                  <button
                    onClick={() => goInto(name)}
                    className="flex items-center gap-2 flex-1 min-w-0 group-hover:text-phosphor group-hover:font-semibold"
                  >
                    <Icon name="folder" className="w-3.5 h-3.5 text-paper/40 shrink-0 group-hover:text-phosphor" />
                    <span className="truncate">{name}</span>
                  </button>
                  {mode === 'browse' && (
                    <button
                      onClick={() => onPullFolder(currentPath, name)}
                      disabled={isPulling}
                      className="text-paper/25 hover:text-phosphor shrink-0 disabled:opacity-40"
                      title="Pull folder to Mac"
                    >
                      <Icon
                        name={isPulling ? 'refresh' : 'download'}
                        className={`w-3.5 h-3.5 ${isPulling ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                  <button
                    onClick={() => setConfirmDelete({ name, kind: 'folder' })}
                    className="text-paper/25 hover:text-rust shrink-0"
                    title="Delete folder"
                  >
                    <Icon name="trash" className="w-3.5 h-3.5" />
                  </button>
                  <Icon name="chevronRight" className="w-3 h-3 text-paper/20 shrink-0" />
                </div>
              );
            })}

          {!loading &&
            files.map((name) => {
              const isPulling = pullingNames.includes(name);
              return (
                <div
                  key={`f-${name}`}
                  className="group flex items-center gap-2 pl-[7px] pr-2 py-1.5 rounded text-sm text-paper/50 border-l-2 border-transparent hover:border-amber hover:bg-line/60"
                >
                  <Icon name="file" className="w-3.5 h-3.5 text-paper/30 shrink-0 group-hover:text-amber" />
                  <span className="truncate flex-1 min-w-0 group-hover:text-paper group-hover:font-semibold">
                    {name}
                  </span>
                  {mode === 'browse' && (
                    <button
                      onClick={() => onPullFile(currentPath, name)}
                      disabled={isPulling}
                      className="text-paper/25 hover:text-phosphor shrink-0 disabled:opacity-40"
                      title="Pull file to Mac"
                    >
                      <Icon
                        name={isPulling ? 'refresh' : 'download'}
                        className={`w-3.5 h-3.5 ${isPulling ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                  <button
                    onClick={() => setConfirmDelete({ name, kind: 'file' })}
                    className="text-paper/25 hover:text-rust shrink-0"
                    title="Delete file"
                  >
                    <Icon name="trash" className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}

          {showNewFolder ? (
            <div className="flex items-center gap-1.5 px-2 py-1.5">
              <input
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && createFolder()}
                placeholder="folder name"
                className="flex-1 bg-ink border border-line rounded px-2 py-1 text-xs text-paper outline-none"
              />
              <button onClick={createFolder} className="text-xs text-phosphor px-2 py-1">
                add
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowNewFolder(true)}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm text-paper/40 hover:text-phosphor hover:bg-line/50"
            >
              <Icon name="plus" className="w-3.5 h-3.5" />
              new folder
            </button>
          )}
        </div>

        <div className="px-4 py-3 border-t border-line flex items-center justify-between gap-2">
          <span className="text-xs text-paper/40 truncate">{currentPath}</span>
          <div className="flex gap-2 shrink-0">
            {mode === 'browse' ? (
              <>
                <button
                  onClick={onCancel}
                  className="text-xs text-paper/60 hover:text-paper border border-line rounded-full px-3 py-1.5"
                >
                  close
                </button>
                <button
                  onClick={() => onPullFolder(currentPath, null)}
                  disabled={currentPath === '/' || isEmpty}
                  className="text-xs text-ink bg-phosphor hover:bg-phosphor/90 rounded-full px-3 py-1.5 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  pull this whole folder
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={onCancel}
                  className="text-xs text-paper/60 hover:text-paper border border-line rounded-full px-3 py-1.5"
                >
                  cancel
                </button>
                <button
                  onClick={() => onSelect(currentPath)}
                  className="text-xs text-ink bg-phosphor hover:bg-phosphor/90 rounded-full px-3 py-1.5 font-semibold"
                >
                  use this folder
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[60]">
          <div className="bg-panel border border-rust/40 rounded-xl w-80 p-4">
            <p className="text-sm text-paper font-mono">
              Delete <span className="text-rust font-semibold">{confirmDelete.name}</span>
              {confirmDelete.kind === 'folder' ? ' and everything inside it' : ''}?
            </p>
            <p className="text-xs text-paper/40 font-mono mt-1">This cannot be undone.</p>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setConfirmDelete(null)}
                disabled={deleting}
                className="text-xs text-paper/60 hover:text-paper border border-line rounded-full px-3 py-1.5 disabled:opacity-40"
              >
                cancel
              </button>
              <button
                onClick={performDelete}
                disabled={deleting}
                className="text-xs text-ink bg-rust hover:bg-rust/90 rounded-full px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                {deleting ? 'deleting…' : 'delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [devices, setDevices] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [destPath, setDestPath] = useState(DEFAULT_DEST);
  const [isDragging, setIsDragging] = useState(false);
  const [log, setLog] = useState([]); // {fileName, status, message, ts, direction}
  const [queue, setQueue] = useState([]); // pending display list while pushing
  const [pullQueue, setPullQueue] = useState([]); // pending list while pulling (drives per-row spinners)
  const [browserOpen, setBrowserOpen] = useState(false);
  const [pullBrowserOpen, setPullBrowserOpen] = useState(false);
  const [justFinished, setJustFinished] = useState(null); // {requested, succeeded, failed} | null — brief banner
  const pollRef = useRef(null);

  const refreshDevices = useCallback(async () => {
    const res = await window.electronAPI.listDevices();
    if (res.ok) {
      setDevices(res.devices);
      setSelectedId((prev) => {
        if (prev && res.devices.some((d) => d.id === prev)) return prev;
        return res.devices[0]?.id ?? '';
      });
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    pollRef.current = setInterval(refreshDevices, 3000);
    return () => clearInterval(pollRef.current);
  }, [refreshDevices]);

  // Restore the last-used destination folder, if any, once on startup.
  useEffect(() => {
    window.electronAPI.getSettings().then((settings) => {
      if (settings.lastDestPath) {
        setDestPath(settings.lastDestPath);
      }
    });
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onPushProgress((data) => {
      // Replace this file's existing log line (if any) rather than
      // appending a second one — one row per file that updates in place
      // as it moves from "copying" to "done"/"error".
      setLog((prev) => {
        const withoutExisting = prev.filter((e) => e.fileName !== data.fileName);
        return [...withoutExisting, { ...data, direction: 'push', ts: new Date().toLocaleTimeString() }];
      });
      if (data.status !== 'pushing') {
        setQueue((prev) => prev.filter((f) => f !== data.fileName));
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI.onPullProgress((data) => {
      setLog((prev) => {
        const withoutExisting = prev.filter((e) => e.fileName !== data.fileName);
        return [...withoutExisting, { ...data, direction: 'pull', ts: new Date().toLocaleTimeString() }];
      });
      if (data.status !== 'pulling') {
        setPullQueue((prev) => prev.filter((f) => f !== data.fileName));
      }
    });
    return unsubscribe;
  }, []);

  const runPush = useCallback(
    async (paths, names) => {
      if (paths.length === 0) return;
      setQueue(names);
      setJustFinished(null);
      const results = await window.electronAPI.pushFiles(selectedId, paths, destPath);

      const requested = paths.length;
      const succeeded = results.filter((r) => r.status === 'done').length;
      const failed = results.filter((r) => r.status === 'error').length;
      const summary = { requested, succeeded, failed };

      setJustFinished(summary);
      setTimeout(() => setJustFinished(null), 5000);

      // Also drop a permanent summary line into the log, distinct from
      // the per-file rows, so the reconciliation survives after the
      // banner fades and after the log fills up with later transfers.
      setLog((prev) => [
        ...prev,
        { isSummary: true, ...summary, ts: new Date().toLocaleTimeString() }
      ]);
    },
    [selectedId, destPath]
  );

  const handleDrop = useCallback(
    async (e) => {
      e.preventDefault();
      setIsDragging(false);
      if (!selectedId) return;

      const files = Array.from(e.dataTransfer.files);
      const paths = files.map((f) => window.electronAPI.getPathForFile(f));
      const names = files.map((f) => f.name);
      await runPush(paths, names);
    },
    [selectedId, runPush]
  );

  const handleBrowse = useCallback(async () => {
    if (!selectedId) return;
    const res = await window.electronAPI.selectFiles();
    if (res.canceled || res.paths.length === 0) return;
    const names = res.paths.map((p) => p.split('/').pop());
    await runPush(res.paths, names);
  }, [selectedId, runPush]);

  const handleStop = useCallback(async () => {
    await window.electronAPI.cancelPush();
  }, []);

  const runPull = useCallback(async (items) => {
    if (items.length === 0) return;
    setPullQueue(items.map((i) => i.fileName));
    const results = await window.electronAPI.pullFiles(selectedId, items);

    const requested = items.length;
    const succeeded = results.filter((r) => r.status === 'done').length;
    const failed = results.filter((r) => r.status === 'error').length;

    setLog((prev) => [
      ...prev,
      {
        isSummary: true,
        direction: 'pull',
        requested,
        succeeded,
        failed,
        ts: new Date().toLocaleTimeString()
      }
    ]);
  }, [selectedId]);

  const handlePullFile = useCallback(
    async (currentPath, name) => {
      const remotePath = currentPath + name;
      const res = await window.electronAPI.selectSaveFile(name);
      if (res.canceled) return;
      await runPull([{ remotePath, localPath: res.path, fileName: name, isFolder: false }]);
    },
    [runPull]
  );

  const handlePullFolder = useCallback(
    async (currentPath, name) => {
      // name is null when pulling the currently-open folder itself
      // (the "pull this whole folder" footer button).
      const remotePath = (name ? normalizeDir(currentPath + name) : currentPath).replace(/\/$/, '');
      const folderName = name || currentPath.split('/').filter(Boolean).pop() || 'root';
      const res = await window.electronAPI.selectFolder();
      if (res.canceled) return;
      await runPull([{ remotePath, localPath: res.path, fileName: folderName, isFolder: true }]);
    },
    [runPull]
  );

  const handleStopPull = useCallback(async () => {
    await window.electronAPI.cancelPull();
  }, []);

  const selectedDevice = devices.find((d) => d.id === selectedId);
  const connected = selectedDevice?.status === 'device';

  return (
    <div className="h-full flex flex-col font-sans select-none">
      {/* title bar spacer for macOS traffic lights */}
      <div className="h-9 shrink-0 [-webkit-app-region:drag]" />

      <div className="flex-1 flex flex-col px-6 pb-6 gap-4 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-mono text-sm tracking-[0.2em] text-phosphor glow-text uppercase">ADB Pusher</h1>
            <p className="text-xs text-paper/50 mt-0.5">macOS &rarr; Android, over USB</p>
          </div>
          <button
            onClick={refreshDevices}
            className="flex items-center gap-1.5 text-xs text-paper/60 hover:text-phosphor border border-line rounded-full px-3 py-1.5 transition-colors"
          >
            <Icon name="refresh" className="w-3.5 h-3.5" />
            rescan
          </button>
        </div>

        {/* Device + destination row */}
        <div className="grid grid-cols-[1fr_1fr] gap-3">
          <div className="bg-panel border border-line rounded-lg px-3 py-2.5">
            <label className="text-[10px] uppercase tracking-wider text-paper/40 font-mono">device</label>
            {devices.length === 0 ? (
              <p className="text-sm text-rust/80 mt-1 font-mono">no device detected</p>
            ) : (
              <div className="flex items-center gap-2 mt-1">
                <StatusDot status={selectedDevice?.status} />
                <select
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="bg-transparent text-sm text-paper font-mono outline-none flex-1 cursor-pointer"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id} className="bg-panel">
                      {d.model} ({d.status})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="bg-panel border border-line rounded-lg px-3 py-2.5">
            <label className="text-[10px] uppercase tracking-wider text-paper/40 font-mono">destination on device</label>
            <button
              onClick={() => connected && setBrowserOpen(true)}
              disabled={!connected}
              className="flex items-center gap-2 text-sm text-paper font-mono outline-none w-full mt-1 text-left disabled:opacity-40 disabled:cursor-not-allowed hover:text-phosphor"
            >
              <Icon name="folder" className="w-3.5 h-3.5 text-paper/40 shrink-0" />
              <span className="truncate">{destPath}</span>
            </button>
          </div>
        </div>

        <button
          onClick={() => connected && setPullBrowserOpen(true)}
          disabled={!connected}
          className="flex items-center justify-center gap-2 text-xs text-paper/60 hover:text-phosphor border border-line hover:border-phosphor/40 rounded-lg px-3 py-2 font-mono disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Icon name="download" className="w-3.5 h-3.5" />
          pull files from device&hellip;
        </button>

        {browserOpen && (
          <FolderBrowser
            deviceId={selectedId}
            initialPath={destPath === DEFAULT_DEST ? '/storage/' : destPath}
            onCancel={() => setBrowserOpen(false)}
            onSelect={(p) => {
              setDestPath(p);
              setBrowserOpen(false);
              window.electronAPI.setSettings({ lastDestPath: p });
            }}
          />
        )}

        {pullBrowserOpen && (
          <FolderBrowser
            deviceId={selectedId}
            initialPath="/storage/"
            mode="browse"
            pullingNames={pullQueue}
            onStopPull={handleStopPull}
            onCancel={() => setPullBrowserOpen(false)}
            onPullFile={handlePullFile}
            onPullFolder={handlePullFolder}
          />
        )}

        {/* Drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex-1 min-h-[140px] rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-colors
            ${isDragging ? 'border-phosphor bg-phosphor/5' : 'border-line bg-panel/40'}
            ${!connected ? 'opacity-40 pointer-events-none' : ''}`}
        >
          <Icon name="drop" className={`w-7 h-7 ${isDragging ? 'text-phosphor' : 'text-paper/30'}`} />
          <p className="text-sm text-paper/60 font-mono">
            {connected ? 'drop files to push' : 'connect a device to enable'}
          </p>

          {connected && queue.length === 0 && (
            <>
              <p className="text-[11px] text-paper/30 font-mono">or</p>
              <button
                onClick={handleBrowse}
                className="text-xs text-phosphor border border-phosphor/40 rounded-full px-3 py-1.5 font-mono hover:bg-phosphor/10"
              >
                browse files or folders&hellip;
              </button>
            </>
          )}

          {queue.length > 0 && (
            <div className="flex items-center gap-3">
              <p className="text-xs text-amber font-mono">{queue.length} file(s) copying&hellip;</p>
              <button
                onClick={handleStop}
                className="text-xs text-rust border border-rust/40 rounded-full px-2.5 py-1 font-mono hover:bg-rust/10"
              >
                stop
              </button>
            </div>
          )}

          {queue.length === 0 && justFinished && (
            <p
              className={`text-xs font-mono flex items-center gap-1.5 ${
                justFinished.failed > 0 ? 'text-rust' : 'text-phosphor'
              }`}
            >
              <Icon name={justFinished.failed > 0 ? 'x' : 'check'} className="w-3.5 h-3.5" />
              {justFinished.failed > 0
                ? `${justFinished.succeeded}/${justFinished.requested} copied, ${justFinished.failed} failed`
                : `${justFinished.succeeded}/${justFinished.requested} file${
                    justFinished.requested === 1 ? '' : 's'
                  } copied to device`}
            </p>
          )}
        </div>

        {/* Transfer log */}
        <div className="h-40 shrink-0 bg-ink border border-line rounded-lg overflow-hidden flex flex-col">
          <div className="px-3 py-1.5 border-b border-line flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-paper/40 font-mono">transfer log</span>
            {log.length > 0 && (
              <button
                onClick={() => setLog([])}
                className="text-[10px] uppercase tracking-wider text-paper/30 hover:text-rust font-mono"
              >
                clear
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-2 font-mono text-xs space-y-1.5">
            {log.length === 0 && <p className="text-paper/30">no transfers yet</p>}
            {log
              .slice()
              .reverse()
              .map((entry, i) => {
                if (entry.isSummary) {
                  const allOk = entry.failed === 0;
                  const verb = entry.direction === 'pull' ? 'downloaded' : 'copied';
                  return (
                    <div
                      key={`summary-${i}`}
                      className={`flex items-center gap-2 border-t border-line/70 pt-1.5 mt-0.5 ${
                        allOk ? 'text-phosphor' : 'text-rust'
                      }`}
                    >
                      <span className="text-paper/30 w-16 shrink-0">{entry.ts}</span>
                      <Icon name={allOk ? 'check' : 'x'} className="w-3 h-3 shrink-0" />
                      <span className="font-semibold">
                        {entry.requested} requested · {entry.succeeded} {verb}
                        {entry.failed > 0 ? ` · ${entry.failed} failed` : ''}
                      </span>
                    </div>
                  );
                }

                const inProgress = entry.status === 'pushing' || entry.status === 'pulling';
                const isPull = entry.direction === 'pull';
                const progressWord = isPull ? 'downloading' : 'copying';
                const doneWord = isPull ? 'downloaded' : 'copied';

                return (
                  <div key={i} className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-paper/30 w-16 shrink-0">{entry.ts}</span>
                      {inProgress && (
                        <Icon name="refresh" className="w-3 h-3 text-amber shrink-0 animate-spin" />
                      )}
                      {entry.status === 'done' && (
                        <Icon name="check" className="w-3 h-3 text-phosphor shrink-0" />
                      )}
                      {entry.status === 'error' && (
                        <Icon name="x" className="w-3 h-3 text-rust shrink-0" />
                      )}
                      <span className="text-paper/80 truncate flex-1">{entry.fileName}</span>
                      <span
                        className={`shrink-0 text-[11px] font-semibold ${
                          inProgress ? 'text-amber' : entry.status === 'done' ? 'text-phosphor' : 'text-rust'
                        }`}
                      >
                        {inProgress &&
                          (entry.percent > 0
                            ? `${progressWord}… ${entry.percent}%${entry.liveSpeed ? ` · ${entry.liveSpeed}` : ''}`
                            : `${progressWord}…`)}
                        {entry.status === 'done' &&
                          (entry.speed ? `${doneWord} ✓ · ${entry.speed}` : `${doneWord} ✓`)}
                        {entry.status === 'error' && 'failed'}
                      </span>
                    </div>
                    {inProgress && entry.percent > 0 && (
                      <div className="pl-[4.75rem] pr-1">
                        <div className="h-0.5 bg-line rounded-full overflow-hidden">
                          <div
                            className="h-full bg-amber transition-all duration-200"
                            style={{ width: `${entry.percent}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {entry.status === 'error' && entry.message && (
                      <p className="text-rust/70 pl-[4.75rem] truncate">{entry.message}</p>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
}
