import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, screen, session, shell } from 'electron';
import path from 'node:path';
import { promises as fs, createReadStream, type Stats } from 'node:fs';
import { Readable } from 'node:stream';
import { randomUUID, createHash } from 'node:crypto';
import { Store } from './store';
import { captureSlide } from './transition';
import { focusPowerPoint, powerPointWindows,
  PowerPointSlideTrigger, watchPowerPointSlides, type PowerPointWindow, type PowerPointSlideTarget, type PowerPointSlideSnapshot } from './powerpoint';
import { catalogSchema, playbackOptionsSchema, playbackResultSchema, presentationCommandSchema, presentationStateSchema, videoSchema,
  type Catalog, type PlaybackOptions, type PlaybackResult, type PresentationSession, type PresentationState, type Workspace, type PowerPointTriggerState } from '../shared/model';

// Keep fullscreen controls above video instead of using a separate Windows video overlay.
if (process.platform === 'win32') app.commandLine.appendSwitch('disable_direct_composition_video_overlays', '1');
protocol.registerSchemesAsPrivileged([{ scheme: 'demo-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
const profileArgument = process.argv.find(argument => argument.startsWith('--user-data-dir='));
if (profileArgument) app.setPath('userData', path.resolve(profileArgument.slice('--user-data-dir='.length)));
const locked = app.requestSingleInstanceLock();
if (!locked) app.quit();
let window: BrowserWindow;
let slideListenerReady = false;
if (locked) app.on('second-instance', () => {
  if (window && !window.isDestroyed()) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); }
});
let store: Store | undefined;
let projectFile: string | undefined;
let projectFileVersion: { file: string; catalog: string } | undefined;
let selectedProjectId: string | undefined;
let restoring: Promise<void> = Promise.resolve();
let busy = false;
let cancellation: AbortController | undefined;
let options: PlaybackOptions | undefined;
const currentOptions = () => options ?? playbackOptionsSchema.parse({});
let presentation: {
  session: PresentationSession; window: BrowserWindow; source: Store; media: Map<string, string>;
  state?: PresentationState; stop?: Promise<void>; finishStop?: () => void; timeout?: ReturnType<typeof setTimeout>;
  autoStart?: boolean; prepared?: boolean; revealed?: boolean; transitionImage?: string;
  readyToShow?: boolean; powerPointReturn?: PowerPointWindow; returnFocus?: boolean; powerPointSlide?: PowerPointSlideTarget;
} | undefined;
let focusTimer: ReturnType<typeof setTimeout> | undefined;
let powerPointFocus: AbortController | undefined;
let powerPointTrigger: {
  projectId: string; file: string; observer: ReturnType<typeof watchPowerPointSlides>;
  windows: PowerPointWindow[]; slides: PowerPointSlideSnapshot['slides']; launch?: PowerPointSlideTarget & { videoId: string }
} | undefined;
let triggerState: PowerPointTriggerState = { projectId: null, slideshow: false };
function publishTriggerState(state: PowerPointTriggerState) {
  triggerState = state;
  if (window && !window.isDestroyed()) window.webContents.send('powerpoint:trigger-state', state);
}
function disarmPowerPointTrigger(error?: string) {
  powerPointTrigger?.observer.stop(); powerPointTrigger = undefined;
  if (window && !window.isDestroyed()) window.webContents.setBackgroundThrottling(true);
  publishTriggerState({ projectId: null, slideshow: false, error });
}
const applicationFocused = () => !!((window && !window.isDestroyed() && window.isFocused()) ||
  (presentation && !presentation.window.isDestroyed() && presentation.window.isFocused()));
function sendFocus() {
  clearTimeout(focusTimer);
  const focused = applicationFocused();
  if (window && !window.isDestroyed()) window.webContents.send('window:focus', focused);
  presentation?.window.webContents.send('window:focus', focused);
}
function queueFocus() {
  clearTimeout(focusTimer);
  focusTimer = setTimeout(sendFocus, 0);
}
function presentationDisplays() {
  const speaker = screen.getDisplayMatching(window.isMinimized() ? window.getNormalBounds() : window.getBounds()).id;
  return screen.getAllDisplays().filter(display => display.id !== speaker).map(display => ({
    id: display.id, label: display.label || `Display ${display.id}`, width: display.size.width, height: display.size.height
  }));
}
function autoStartPresentation() {
  const current = presentation;
  if (!current?.prepared || current.revealed || current.state?.state !== 'ready' || !current.readyToShow) return;
  if (current.autoStart && !current.window.isVisible()) {
    if (process.platform === 'darwin') app.focus({ steal: true });
    current.window.show(); current.window.focus();
  }
  if (!current.revealed && (!current.autoStart || applicationFocused())) {
    current.revealed = true;
    current.autoStart = false;
    sendFocus();
    current.window.webContents.send('presentation:reveal');
  }
}
function restorePowerPointFocus(returnWindow: PowerPointWindow) {
  powerPointFocus?.abort();
  const controller = new AbortController(); powerPointFocus = controller;
  void focusPowerPoint(returnWindow, controller.signal).then(restored => {
    if (!controller.signal.aborted && !restored && !window.isDestroyed() && applicationFocused())
      window.webContents.send('powerpoint:focus-error', 'PowerPoint is still open. Switch back to it to continue the slideshow.');
  }).catch(() => {
    if (!controller.signal.aborted && !window.isDestroyed() && applicationFocused())
      window.webContents.send('powerpoint:focus-error', 'Could not restore PowerPoint focus. Switch back to its slideshow to continue.');
  });
}
function closePresentation(reason?: string, result?: PlaybackResult) {
  const current = presentation;
  if (!current) return;
  const returnFocus = current.returnFocus && current.powerPointReturn && applicationFocused();
  const advance = current.returnFocus && result?.state === 'playlist-ended' && applicationFocused()
    && current.powerPointSlide && powerPointTrigger?.slides.some(slide =>
      slide.key === current.powerPointSlide!.key && slide.slideId === current.powerPointSlide!.slideId);
  presentation = undefined;
  clearTimeout(current.timeout);
  if (!current.window.isDestroyed()) { current.window.hide(); current.window.destroy(); }
  if (!window.isDestroyed()) window.webContents.send('presentation:stopped', {
    id: current.session.id, result: result ?? (current.state && { index: current.state.index, state: current.state.state }), reason
  });
  if (advance) powerPointTrigger?.observer.advance(current.powerPointSlide!);
  if (returnFocus) {
    restorePowerPointFocus(current.powerPointReturn!);
  }
  current.finishStop?.();
  if (store?.path !== current.source.path) setTimeout(() => { void removeDraft(current.source); }, 250).unref();
  queueFocus();
}
function requestPresentationStop() {
  const current = presentation;
  if (!current) return Promise.resolve();
  if (!current.stop) {
    current.stop = new Promise<void>(resolve => { current.finishStop = resolve; });
    current.timeout = setTimeout(() => closePresentation(), 1500);
    current.window.webContents.send('presentation:command', { kind: 'stop' });
  }
  return current.stop;
}
async function operation<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (busy) throw new Error('Another file operation is in progress.');
  busy = true; cancellation = new AbortController();
  try { return await fn(cancellation.signal); }
  finally { busy = false; cancellation = undefined; window?.webContents.send('operation:progress', ''); }
}
const progress = (message: string) => window.webContents.send('operation:progress', message);
const requiredStore = () => { if (!store) throw new Error('Create or open a project first.'); return store; };
const snapshot = (): Workspace | null => store ? { ...store.snapshot(), filePath: projectFile, projectId: selectedProjectId } : null;
async function remember() {
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(path.join(app.getPath('userData'), 'workspace.json'), JSON.stringify({
    path: requiredStore().path, filePath: projectFile, projectId: selectedProjectId, fileVersion: projectFileVersion
  }));
}
function fileVersion(stat: Stats) { return `${stat.size}:${stat.mtimeMs}:${stat.birthtimeMs}:${stat.ino}`; }
function catalogVersion(source: Store) {
  return createHash('sha256').update(JSON.stringify(source.snapshot().catalog)).digest('hex');
}
function canReuseProject(file: string, stat: Stats) {
  return !!store && !store.snapshot().recovery && projectFile?.toLowerCase() === file.toLowerCase() &&
    projectFileVersion?.file === fileVersion(stat) && projectFileVersion.catalog === catalogVersion(store);
}
async function draft() {
  const directory = path.join(app.getPath('userData'), 'projects', randomUUID());
  return Store.open(directory);
}
async function removeDraft(previous: Store) {
  if (presentation?.source.path === previous.path) return;
  const root = path.join(app.getPath('userData'), 'projects');
  if (path.dirname(previous.path).toLowerCase() !== root.toLowerCase() ||
    !/^[a-f0-9-]{36}$/.test(path.basename(previous.path))) return;
  await fs.rm(previous.path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
}
async function activate(next: Store, filePath?: string, version?: string) {
  const previous = store;
  store = next; projectFile = filePath;
  projectFileVersion = version ? { file: version, catalog: catalogVersion(next) } : undefined;
  selectedProjectId = next.snapshot().catalog.projects[0]?.id;
  if (powerPointTrigger && (powerPointTrigger.file !== filePath || powerPointTrigger.projectId !== selectedProjectId)) disarmPowerPointTrigger();
  await remember();
  if (previous && previous.path !== next.path) await removeDraft(previous);
  return snapshot();
}

async function loadProjectFile(file: string, signal: AbortSignal) {
  progress('Loading...');
  const next = await draft();
  try {
    await next.importBundle(file, false, signal, progress);
    if (!next.snapshot().catalog.projects.length) throw new Error('This file contains no projects.');
  } catch (error) { await removeDraft(next); throw error; }
  return next;
}
async function openProjectFile(file: string, signal: AbortSignal) {
  const stat = await fs.stat(file);
  return (await activate(await loadProjectFile(file, signal), file, fileVersion(stat)))!;
}

function windowedBounds(display: Electron.Display) {
  const normal = window.getNormalBounds();
  return screen.getDisplayMatching(normal).id === display.id ? normal : {
    x: display.workArea.x, y: display.workArea.y,
    width: Math.min(normal.width, display.workArea.width), height: Math.min(normal.height, display.workArea.height)
  };
}
async function startPresentation(displayId: number, value: unknown, powerPointReturn?: PowerPointWindow, autoStart = false, localFullscreen?: boolean, pauseIndicatorEnabled = true, powerPointSlide?: PowerPointSlideTarget, transitionImage?: string) {
  if (presentation) throw new Error('Stop the current presentation before starting another.');
  powerPointFocus?.abort();
  const display = screen.getAllDisplays().find(display => display.id === displayId);
  const local = localFullscreen !== undefined;
  if (!display || (!local && !presentationDisplays().some(display => display.id === displayId)))
    throw new Error('Choose a connected monitor other than the presenter monitor.');
  const videos = videoSchema.array().min(1).max(10000).parse(value);
  const source = requiredStore();
  const trigger = powerPointTrigger;
  const media = new Map(await Promise.all([...new Set(videos.map(video => video.media))].map(async media => [media, await source.mediaPath(media)] as const)));
  if (powerPointSlide && (trigger !== powerPointTrigger || !trigger?.slides.some(slide =>
    slide.key === powerPointSlide.key && slide.slideId === powerPointSlide.slideId))) return null;
  // Loading a hidden renderer behind fullscreen PowerPoint can stall for seconds.
  if (process.platform === 'darwin' && autoStart) app.focus({ steal: true });
  const windowed = windowedBounds(display);
  const audience = new BrowserWindow({
    ...(local && !localFullscreen ? windowed : display.bounds),
    show: false, frame: false, fullscreen: process.platform !== 'darwin' && autoStart && (localFullscreen ?? true),
    autoHideMenuBar: true, skipTaskbar: process.platform === 'win32' && autoStart, title: 'Demo Simulator - Audience',
    backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false,
      sandbox: true, backgroundThrottling: false }
  });
  if (process.platform === 'darwin' && autoStart && (localFullscreen ?? true)) audience.setSimpleFullScreen(true);
  audience.setMenu(null);
  audience.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  audience.webContents.on('will-navigate', event => event.preventDefault());
  const session: PresentationSession = {
    id: randomUUID(), displayId, videos, focused: applicationFocused(), local, returnOnEnd: autoStart, pauseIndicatorEnabled,
    startPaused: currentOptions().startPaused, pauseIndicatorOnAnyPause: currentOptions().pauseIndicatorOnAnyPause
  };
  presentation = { session, window: audience, source, media, autoStart, powerPointReturn, returnFocus: true, powerPointSlide, transitionImage };
  audience.once('ready-to-show', () => {
    if (presentation?.window !== audience) return;
    presentation.readyToShow = true; autoStartPresentation();
  });
  if (autoStart) {
    window.hide();
    window.minimize();
    audience.setAlwaysOnTop(true, 'screen-saver');
    if (process.platform === 'darwin') audience.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true, skipTransformProcessType: true
    });
  }
  audience.on('focus', () => { sendFocus(); autoStartPresentation(); }); audience.on('blur', queueFocus);
  audience.on('closed', () => { if (presentation?.window === audience) closePresentation(); });
  audience.webContents.on('render-process-gone', () => {
    if (presentation?.window === audience) closePresentation('Audience playback stopped unexpectedly. Start the presentation again.');
  });
  try {
    await audience.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { query: { audience: '1' } });
    if (presentation?.window !== audience) throw new Error('The audience display was closed while starting.');
    if (!autoStart) { audience.setFullScreen(localFullscreen ?? true); audience.showInactive(); }
    sendFocus(); autoStartPresentation();
    return session;
  } catch (error) {
    if (presentation?.window === audience) { presentation.returnFocus = false; closePresentation(); }
    if (autoStart && !window.isDestroyed()) { window.restore(); window.show(); window.focus(); }
    throw error;
  }
}

function powerPointOutput() {
  const displays = screen.getAllDisplays();
  const detected = powerPointWindows(powerPointTrigger?.windows ?? []);
  const current = screen.getDisplayMatching(window.getNormalBounds());
  const displayFor = (bounds: Electron.Rectangle) => screen.getDisplayMatching(
    process.platform === 'win32' ? screen.screenToDipRect(null, bounds) : bounds);
  const audience = detected ? displayFor(detected.slideshow.bounds) : current;
  const presenter = detected?.presenter && displayFor(detected.presenter.bounds);
  const speaker = displays.find(display => display.id === presenter?.id && display.id !== audience.id);
  const local = !speaker;
  return { audience, speaker: speaker ?? current, local, returnWindow: local ? detected?.slideshow : detected?.presenter };
}

async function createWindow() {
  window = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, title: 'Demo Simulator',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  window.setMenu(null);
  window.webContents.on('did-start-loading', () => { slideListenerReady = false; });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('will-prevent-unload', event => {
    if (busy) {
      dialog.showMessageBoxSync(window, { type: 'info', message: 'A file operation is in progress.', detail: 'Wait for it to finish or cancel it before closing.' });
      return;
    }
    const choice = dialog.showMessageBoxSync(window, {
      type: 'question', buttons: ['Keep editing', 'Discard and close'], defaultId: 0, cancelId: 0,
      message: 'Discard unsaved project changes?'
    });
    if (choice === 1) event.preventDefault();
  });
  window.on('enter-full-screen', () => window.webContents.send('window:fullscreen', true));
  window.on('leave-full-screen', () => window.webContents.send('window:fullscreen', false));
  window.on('blur', queueFocus);
  window.on('focus', sendFocus);
  window.on('move', () => {
    if (window.isDestroyed()) return;
    if (presentation && !presentation.session.local &&
      presentation.session.displayId === screen.getDisplayMatching(window.isMinimized() ? window.getNormalBounds() : window.getBounds()).id)
      closePresentation('Presenter window moved to the audience display. Presentation stopped.');
    window.webContents.send('presentation:displays', presentationDisplays());
  });
  window.on('closed', () => { disarmPowerPointTrigger(); closePresentation(); });
  await window.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}
if (locked) app.whenReady().then(async () => {
  try { options = playbackOptionsSchema.parse(JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'options.json'), 'utf8'))); }
  catch { /* Missing or invalid preferences use the defaults. */ }
  if (process.platform === 'darwin') {
    app.setActivationPolicy('regular');
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }
    ]));
  }
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  protocol.handle('demo-media', async request => {
    try {
      const url = new URL(request.url);
      const media = url.pathname.slice(1);
      if (url.hostname !== 'asset' || !/^[a-f0-9-]+\.(mp4|webm|mov)$/.test(media)) return new Response('Not found', { status: 404 });
      const presentationId = url.searchParams.get('presentation');
      const file = presentationId ? (presentation?.session.id === presentationId && presentation.media.get(media)) : await requiredStore().mediaPath(media);
      if (!file) return new Response('Media unavailable', { status: 404 });
      const size = (await fs.stat(file)).size;
      const range = request.headers.get('range');
      let start = 0, end = size - 1;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
        if (!match[1]) start = Math.max(0, size - Number(match[2]));
        else { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])); }
      }
      if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      const headers: Record<string, string> = {
        'Content-Type': media.endsWith('.mov') ? 'video/quicktime' : media.endsWith('.mp4') ? 'video/mp4' : 'video/webm',
        'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1),
        'Access-Control-Allow-Origin': '*'
      };
      if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      const stream = createReadStream(file, { start, end });
      return new Response(Readable.toWeb(stream) as ReadableStream, { status: range ? 206 : 200, headers });
    } catch { return new Response('Media unavailable', { status: 404 }); }
  });
  ipcMain.handle('project:current', async () => { await restoring; return snapshot(); });
  ipcMain.handle('project:new', () => operation(async () => {
    const next = await draft();
    await next.save({ version: 2, videos: [], projects: [{ id: randomUUID(), name: 'Untitled project', videos: [] }] });
    return activate(next);
  }));
  ipcMain.handle('project:open', () => operation(async signal => {
    const result = await dialog.showOpenDialog(window, { title: 'Open demo project', filters: [{ name: 'Demo Simulator project', extensions: ['demosim'] }], properties: ['openFile'] });
    if (result.canceled) return null;
    return openProjectFile(result.filePaths[0], signal);
  }));
  ipcMain.handle('project:legacy', () => operation(async signal => {
    const result = await dialog.showOpenDialog(window, { title: 'Open previous-version workspace folder', properties: ['openDirectory'] });
    if (result.canceled) return null;
    progress('Loading...');
    await fs.access(path.join(result.filePaths[0], 'catalog.json'));
    const source = await Store.open(result.filePaths[0]);
    const next = await draft();
    try { await next.copyFrom(source, signal, progress); }
    catch (error) { await removeDraft(next); throw error; }
    return activate(next);
  }));
  ipcMain.handle('project:save', (_event, value, id, saveAs) => operation(async signal => {
    const catalog = catalogSchema.parse(value);
    const project = catalog.projects.find(project => project.id === id);
    if (!project || typeof saveAs !== 'boolean') throw new Error('Invalid project save.');
    let destination = id === selectedProjectId ? projectFile : undefined;
    if (!destination || saveAs) {
      const result = await dialog.showSaveDialog(window, {
        title: 'Save demo project', defaultPath: destination ?? `${project.name.replace(/[<>:"/\\|?*]/g, '_')}.demosim`,
        filters: [{ name: 'Demo Simulator project (includes videos)', extensions: ['demosim'] }]
      });
      if (result.canceled || !result.filePath) return null;
      destination = result.filePath;
    }
    // Keep recovery data separate from the user's portable document.
    await requiredStore().exportBundle(id, destination, signal, progress, catalog);
    await requiredStore().save(catalog);
    projectFile = destination; selectedProjectId = id;
    projectFileVersion = { file: fileVersion(await fs.stat(destination)), catalog: catalogVersion(requiredStore()) };
    if (powerPointTrigger && (powerPointTrigger.file !== destination || powerPointTrigger.projectId !== id)) disarmPowerPointTrigger();
    await remember();
    return snapshot();
  }));
  ipcMain.handle('project:delete', (_event, value: Catalog, id: string) => operation(async signal => {
    const current = requiredStore();
    const original = current.snapshot().catalog;
    const project = original.projects.find(project => project.id === id);
    if (!project || !Array.isArray(value?.projects) || !Array.isArray(value?.videos) ||
      !value.projects.some(project => project.id === id)) throw new Error('Project no longer exists.');
    const projects = value.projects.filter(project => project.id !== id);
    const used = new Set(projects.flatMap(project => project.videos));
    const remaining = catalogSchema.parse({ ...value, projects, videos: value.videos.filter(video => used.has(video.id)) });
    const file = id === selectedProjectId ? projectFile : undefined;
    const name = value.projects.find(project => project.id === id)!.name.trim() || project.name;
    const result = await dialog.showMessageBox(window, {
      type: 'warning', buttons: ['Cancel', 'Delete project'], defaultId: 0, cancelId: 0, noLink: true,
      message: `Delete "${name}"?`,
      detail: `${file ? `The project file will be moved to the Recycle Bin:\n${file}` : 'This unsaved project will be discarded.'}\n\nUnsaved changes will be discarded. Original video recordings and other projects will not be deleted.`
    });
    if (result.response !== 1) return false;
    signal.throwIfAborted();
    disarmPowerPointTrigger();
    const previousFile = projectFile, previousId = selectedProjectId;
    try {
      if (remaining.projects.length) {
        await current.save(remaining);
        projectFile = undefined; selectedProjectId = remaining.projects[0].id;
        await remember();
      } else {
        await fs.rm(path.join(app.getPath('userData'), 'workspace.json'), { force: true });
      }
      if (file) {
        const stat = await fs.lstat(file).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        if (stat && !stat.isFile()) throw new Error('The project path is no longer a regular file.');
        if (stat) await shell.trashItem(file);
      }
    } catch (error) {
      projectFile = previousFile; selectedProjectId = previousId;
      if (remaining.projects.length) await current.save(original);
      await remember();
      throw error;
    }
    if (!remaining.projects.length) {
      store = undefined; projectFile = undefined; selectedProjectId = undefined;
      await removeDraft(current);
    }
    return true;
  }));
  ipcMain.handle('media:import', () => operation(async signal => {
    const result = await dialog.showOpenDialog(window, { filters: [{ name: 'Demo video (cursor-free)', extensions: ['mp4', 'webm', 'mov'] }], properties: ['openFile'] });
    if (result.canceled) return null;
    progress('Loading...');
    return requiredStore().importMedia(result.filePaths[0], signal, progress);
  }));
  ipcMain.handle('operation:cancel', () => cancellation?.abort());
  ipcMain.handle('window:fullscreen', (_event, enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid fullscreen request.');
    window.setFullScreen(enabled);
  });
  const requireSpeaker = (sender: Electron.WebContents) => {
    if (sender !== window.webContents) throw new Error('This operation is available only in the presenter window.');
  };
  ipcMain.handle('options:get', event => { requireSpeaker(event.sender); return options ?? null; });
  ipcMain.handle('options:save', async (event, value) => {
    requireSpeaker(event.sender);
    const next = playbackOptionsSchema.parse(value);
    const file = path.join(app.getPath('userData'), 'options.json'), temp = `${file}.${randomUUID()}.tmp`;
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    try { await fs.writeFile(temp, JSON.stringify(next), { flag: 'wx' }); await fs.rename(temp, file); }
    finally { await fs.rm(temp, { force: true }); }
    options = next;
    return next;
  });
  ipcMain.handle('powerpoint:trigger-state', event => {
    requireSpeaker(event.sender); slideListenerReady = true; return triggerState;
  });
  ipcMain.handle('powerpoint:disarm-trigger', event => { requireSpeaker(event.sender); disarmPowerPointTrigger(); });
  ipcMain.handle('powerpoint:arm-trigger', (event, id) => operation(async signal => {
    requireSpeaker(event.sender);
    if (process.platform !== 'win32' && process.platform !== 'darwin') throw new Error('PowerPoint slide observation is supported on Windows and macOS.');
    if (!projectFile || id !== selectedProjectId || !requiredStore().snapshot().catalog.projects.some(project => project.id === id))
      throw new Error('Save this project before arming its slide listener.');
    disarmPowerPointTrigger();
    const stat = await fs.stat(projectFile);
    if (!canReuseProject(projectFile, stat) && requiredStore().snapshot().catalog.projects.length === 1) {
      const next = await loadProjectFile(projectFile, signal);
      if (next.snapshot().catalog.projects[0]?.id !== id) {
        await removeDraft(next); throw new Error('The saved project changed. Open it again before arming the listener.');
      }
      await activate(next, projectFile, fileVersion(stat));
    }
    const file = projectFile, gate = new PowerPointSlideTrigger();
    const observer = watchPowerPointSlides(snapshot => {
      if (powerPointTrigger?.observer !== observer) return;
      powerPointTrigger.windows = snapshot.windows;
      powerPointTrigger.slides = snapshot.available ? snapshot.slides : [];
      if (powerPointTrigger.launch && !powerPointTrigger.slides.some(slide =>
        slide.key === powerPointTrigger!.launch!.key && slide.slideId === powerPointTrigger!.launch!.slideId))
        powerPointTrigger.launch = undefined;
      const slideshow = snapshot.available && snapshot.slides.length > 0;
      if (triggerState.slideshow !== slideshow) publishTriggerState({ projectId: id, slideshow });
      const catalog = requiredStore().snapshot().catalog;
      const project = catalog.projects.find(project => project.id === id);
      const videos = project?.videos.map(id => catalog.videos.find(video => video.id === id)!) ?? [];
      try {
        const launch = gate.update(snapshot, videos, currentOptions().powerPointDelaySeconds * 1000);
        if (!launch || busy || presentation || !slideListenerReady) return;
        powerPointTrigger.launch = launch;
        window.webContents.send('powerpoint:slide-launch', { projectId: id, videoId: launch.videoId });
      } catch (error) { window.webContents.send('powerpoint:focus-error', String(error)); }
    }, error => { if (powerPointTrigger?.observer === observer) disarmPowerPointTrigger(error.message); },
    result => {
      if (powerPointTrigger?.observer === observer && result.advance === 'failed')
        window.webContents.send('powerpoint:focus-error', 'Could not advance the PowerPoint slide. Advance it manually.');
    });
    powerPointTrigger = { projectId: id, file, observer, windows: [], slides: [] };
    window.webContents.setBackgroundThrottling(false);
    publishTriggerState({ projectId: id, slideshow: false });
    return snapshot()!;
  }));
  ipcMain.handle('powerpoint:start', (event, projectId: string, videoId: string, fullscreen: boolean, pauseIndicatorEnabled: boolean) => operation(async signal => {
    requireSpeaker(event.sender);
    if (typeof fullscreen !== 'boolean' || typeof pauseIndicatorEnabled !== 'boolean') throw new Error('Invalid PowerPoint playback output.');
    if (process.platform !== 'win32' && process.platform !== 'darwin') throw new Error('PowerPoint slide playback is supported on Windows and macOS.');
    if (!powerPointTrigger || powerPointTrigger.projectId !== projectId) throw new Error('Arm this project before starting a slide demo.');
    const file = powerPointTrigger.file;
    if (presentation) throw new Error('Stop the current presentation before launching another demo.');
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error('The armed demo is no longer a project file.');
    const output = powerPointOutput();
    signal.throwIfAborted();
    const area = output.local ? undefined : output.speaker.workArea;
    if (area && (area.width < 900 || area.height < 600)) throw new Error('The presenter monitor must provide at least 900 x 600 pixels of workspace.');
    const reuse = canReuseProject(file, stat);
    const next = reuse ? requiredStore() : await loadProjectFile(file, signal);
    const catalog = next.snapshot().catalog;
    const project = reuse ? catalog.projects.find(project => project.id === selectedProjectId) : catalog.projects[0];
    if (project?.id !== projectId) { if (!reuse) await removeDraft(next); throw new Error('The saved project changed. Open it again and re-arm the listener.'); }
    if (!project?.videos.length) { if (!reuse) await removeDraft(next); throw new Error('This demo project has no videos.'); }
    if (!project.videos.includes(videoId)) { if (!reuse) await removeDraft(next); throw new Error('The slide demo is not in this project.'); }
    const workspace = reuse ? snapshot()! : (await activate(next, file, fileVersion(stat)))!;
    const videos = [workspace.catalog.videos.find(video => video.id === videoId)!];
    const slide = powerPointTrigger?.launch?.videoId === videoId ? powerPointTrigger.launch : undefined;
    if (!slide) return null;
    const trigger = powerPointTrigger;
    const transitionImage = currentOptions().powerPointFade && powerPointWindows(trigger?.windows ?? [])
      ? await captureSlide(output.audience, output.local && !fullscreen ? windowedBounds(output.audience) : output.audience.bounds)
      : undefined;
    if (powerPointTrigger !== trigger || !powerPointTrigger?.slides.some(current => current.key === slide.key && current.slideId === slide.slideId))
      return null;
    if (powerPointTrigger) powerPointTrigger.launch = undefined;
    if (output.local) {
      signal.throwIfAborted();
      const session = await startPresentation(output.audience.id, videos, output.returnWindow, true, fullscreen, pauseIndicatorEnabled, slide, transitionImage);
      return session ? { workspace, session } : null;
    }
    const old = window.isMinimized() ? window.getNormalBounds() : window.getBounds();
    const width = Math.min(old.width, area!.width), height = Math.min(old.height, area!.height);
    window.hide();
    window.minimize();
    window.setBounds({ x: area!.x + Math.floor((area!.width - width) / 2), y: area!.y + Math.floor((area!.height - height) / 2), width, height });
    try {
      signal.throwIfAborted();
      const session = await startPresentation(output.audience.id, videos,
        output.returnWindow, true, undefined, pauseIndicatorEnabled, slide, transitionImage);
      return session ? { workspace, session } : null;
    } catch (error) { return { workspace, session: null, error: String(error) }; }
  }));
  ipcMain.handle('presentation:displays', event => { requireSpeaker(event.sender); return presentationDisplays(); });
  ipcMain.handle('presentation:start', (event, displayId, value) => operation(async () => {
    requireSpeaker(event.sender);
    return startPresentation(displayId, value);
  }));
  ipcMain.handle('presentation:current', event => {
    if (event.sender !== presentation?.window.webContents) return null;
    return { ...presentation.session, focused: applicationFocused(), transitionImage: presentation.transitionImage };
  });
  ipcMain.on('presentation:prepared', (event, id) => {
    if (event.sender !== presentation?.window.webContents || id !== presentation.session.id) return;
    presentation.prepared = true;
    presentation.transitionImage = undefined;
    autoStartPresentation();
  });
  ipcMain.handle('presentation:state', (event, id) => {
    requireSpeaker(event.sender);
    return presentation && presentation.session.id === id ? presentation.state ?? null : null;
  });
  ipcMain.on('presentation:state', (event, value) => {
    if (event.sender !== presentation?.window.webContents) return;
    const parsed = presentationStateSchema.safeParse(value);
    if (!parsed.success || parsed.data.id !== presentation.session.id || parsed.data.index >= presentation.session.videos.length) return;
    presentation.state = parsed.data;
    if (presentation.autoStart && parsed.data.state === 'error') { closePresentation(parsed.data.error); return; }
    autoStartPresentation();
    window.webContents.send('presentation:state', parsed.data);
  });
  ipcMain.handle('presentation:command', (event, id, value) => {
    requireSpeaker(event.sender);
    if (!presentation || presentation.session.id !== id) throw new Error('This presentation has stopped.');
    const command = presentationCommandSchema.parse(value);
    if (command.kind === 'stop') return requestPresentationStop();
    sendFocus();
    presentation.window.webContents.send('presentation:command', command);
  });
  ipcMain.handle('presentation:stop', (event, id, returnToPowerPoint = true) => {
    requireSpeaker(event.sender);
    if (typeof returnToPowerPoint !== 'boolean') throw new Error('Invalid presentation stop request.');
    if (presentation && presentation.session.id === id) { presentation.returnFocus = returnToPowerPoint; return requestPresentationStop(); }
  });
  ipcMain.handle('presentation:finish', (event, id, value) => {
    if (event.sender !== presentation?.window.webContents || id !== presentation.session.id) return;
    const result = playbackResultSchema.parse(value);
    if (result.index >= presentation.session.videos.length) throw new Error('Invalid playback position.');
    closePresentation(undefined, result);
  });
  const updateDisplays = () => {
    if (window && !window.isDestroyed()) window.webContents.send('presentation:displays', presentationDisplays());
  };
  screen.on('display-added', updateDisplays);
  screen.on('display-metrics-changed', updateDisplays);
  screen.on('display-removed', (_event, display) => {
    if (presentation?.session.displayId === display.id) closePresentation('Audience display disconnected. Presentation stopped.');
    updateDisplays();
  });
  restoring = (async () => {
    try {
      const remembered = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'workspace.json'), 'utf8'));
      if (typeof remembered.path !== 'string' || !(await fs.stat(remembered.path)).isDirectory()) return;
      store = await Store.open(remembered.path);
      if (typeof remembered.filePath === 'string') projectFile = remembered.filePath;
      if (typeof remembered.projectId === 'string') selectedProjectId = remembered.projectId;
      if (typeof remembered.fileVersion?.file === 'string' && typeof remembered.fileVersion?.catalog === 'string')
        projectFileVersion = remembered.fileVersion;
    } catch { /* The welcome screen remains usable when the prior project is unavailable. */ }
  })();
  await createWindow();
  if (process.platform === 'darwin') app.on('activate', () => {
    if (presentation) {
      if (!presentation.autoStart) { presentation.window.show(); presentation.window.focus(); }
      return;
    }
    if (!window.isDestroyed()) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); }
  });
});
app.on('window-all-closed', () => app.quit());
