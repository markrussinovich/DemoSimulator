import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { Store } from '../../src/main/store';
import type { PlaybackOptions, Video } from '../../src/shared/model';

let app: ElectronApplication, page: Page, root: string;
async function launchApp(extraArgs: string[] = []) {
  const packaged = process.env.DEMOSIM_PACKAGED === '1';
  app = await electron.launch({
    executablePath: packaged ? process.env.DEMOSIM_EXECUTABLE ?? path.join(process.cwd(), 'release', 'win-unpacked', 'DemoSimulator.exe') : undefined,
    // Keep screenshot colors independent of the monitor's color profile.
    args: [...(packaged ? [] : ['.']), `--user-data-dir=${path.join(root, 'profile')}`, '--force-color-profile=srgb', ...extraArgs], cwd: process.cwd()
  });
  page = await app.firstWindow();
  page.on('dialog', async dialog => { if (dialog.type() !== 'beforeunload') await dialog.accept(); });
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeEnabled();
}
// Hosted macOS runners keep the VM's real cursor inside fullscreen windows. Chromium replays
// its position whenever the CSS cursor changes, stealing hover from Playwright's pointer.
const hostedMacFullscreenHover = (fullscreen: boolean) =>
  fullscreen && process.platform === 'darwin' && process.env.GITHUB_ACTIONS === 'true';
test.beforeEach(async () => {
  root = await fs.mkdtemp(path.join(process.cwd(), 'test-e2e-regression-'));
  await launchApp();
});
test.afterEach(async () => {
  if (app) {
    if (!page.isClosed()) await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1; });
    await app.close();
  }
  if (root) await fs.rm(root, { recursive: true, force: true });
});
async function saveTo(file: string) {
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, file);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.save-status')).toContainText('Saved');
  await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
}
async function importPlaybackVideo(file = path.join(process.cwd(), 'tests', 'e2e', 'playback.webm')) {
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, file);
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue(path.parse(file).name);
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
}
async function chooseAudienceDisplay() {
  test.skip(process.platform === 'darwin', 'macOS native fullscreen requires a real display, not a synthetic audience monitor.');
  const id = await app.evaluate(({ screen }) => {
    const displays = screen.getAllDisplays();
    const audience = { ...displays[0], id: -4242, label: 'Test audience display' };
    screen.getAllDisplays = () => [...displays, audience];
    screen.emit('display-added', {}, audience);
    return audience.id;
  });
  await page.getByLabel('Presentation display', { exact: true }).selectOption(String(id));
  await expect(page.getByLabel('Fullscreen presentation', { exact: true })).toHaveCount(0);
}
async function startAudience(button = 'Play project') {
  const opened = app.waitForEvent('window');
  await page.getByRole('button', { name: button, exact: true }).click();
  const audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'ready');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('audience=1'))!.isFullScreen())).toBe(true);
  await expect(page.locator('.editor-panel[data-presentation]')).toBeVisible();
  await focusSpeaker();
  return audience;
}
async function focusSpeaker() {
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => {
    const speaker = BrowserWindow.getAllWindows().find(window => !window.webContents.getURL().includes('audience=1'))!;
    if (speaker.isMinimized()) speaker.restore();
    speaker.focus(); speaker.webContents.focus();
    return speaker.isFocused();
  })).toBe(true);
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
}
async function configureOptions(options: Partial<PlaybackOptions>) {
  await page.getByRole('button', { name: 'Options', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Options', exact: true });
  for (const [key, label] of [
    ['fullscreen', 'Fullscreen presentation'], ['startPaused', 'Start demos paused'],
    ['pauseIndicatorEnabled', 'Pause/end indicator'], ['pauseIndicatorOnAnyPause', 'Show indicator on every pause'],
    ['powerPointFade', 'Fade from slide into demo']
  ] as const) {
    if (options[key] !== undefined) await dialog.getByLabel(label, { exact: true }).setChecked(options[key]!);
  }
  if (options.powerPointDelaySeconds !== undefined)
    await dialog.getByLabel('Launch delay (seconds)', { exact: true }).fill(String(options.powerPointDelaySeconds));
  await dialog.getByRole('button', { name: 'Save options', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
test('MOV imports, seeks, round-trips through a project, and plays', async () => {
  const file = process.env.DEMOSIM_MOV_FILE;
  test.skip(!file, 'Set DEMOSIM_MOV_FILE to a local H.264 MOV recording.');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async (_window, options) => {
      if (!options.filters?.some(filter => filter.extensions.includes('mov'))) throw new Error('MOV is missing from the video picker.');
      return { canceled: false, filePaths: [file] };
    };
  }, file!);
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue(path.parse(file!).name);
  const preview = page.locator('.preview');
  await expect(preview).toHaveJSProperty('readyState', 4);
  const seekTime = await preview.evaluate((video: HTMLVideoElement) => video.duration / 2);
  await preview.evaluate((video: HTMLVideoElement, time) => new Promise<void>(resolve => {
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.currentTime = time;
  }), seekTime);
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  const projectFile = path.join(root, 'mov.demosim');
  await saveTo(projectFile);
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, projectFile);
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(preview).toHaveJSProperty('readyState', 4);
  const workspace = await page.evaluate(() => window.demo.currentProject());
  expect(workspace!.catalog.videos[0].media).toMatch(/\.mov$/);
  expect(workspace!.catalog.videos[0].cues[0].time).toBeCloseTo(seekTime, 2);
  const response = await page.evaluate(async media => {
    const response = await fetch(`demo-media://asset/${media}`, { headers: { Range: 'bytes=0-31' } });
    return { status: response.status, type: response.headers.get('content-type'), length: (await response.arrayBuffer()).byteLength };
  }, workspace!.catalog.videos[0].media);
  expect(response).toEqual({ status: 206, type: 'video/quicktime', length: 32 });
  await preview.evaluate((video: HTMLVideoElement) => video.play());
  await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(.1);
  await preview.evaluate((video: HTMLVideoElement) => video.pause());
  await configureOptions({ fullscreen: false });
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const stage = page.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await expect(stage.locator('video')).toHaveJSProperty('readyState', 4);
  await page.keyboard.press('Escape');
  await expect(stage).toHaveCount(0);
});
for (const mode of ['window', 'speaker']) test(`macOS PowerPoint ${mode} show enters a named demo, returns after completion, and cancels without advancing`, async () => {
  test.skip(process.platform !== 'darwin' || process.env.DEMOSIM_TEST_POWERPOINT !== '1',
    'Requires installed PowerPoint and explicit permission to create a temporary slideshow.');
  const apple = async (script: string, ...args: string[]) => (await promisify(execFile)('/usr/bin/osascript',
    ['-e', script, '--', ...args], { encoding: 'utf8', timeout: 15000 })).stdout.trim();
  const media = process.env.DEMOSIM_MOV_FILE ?? path.join(process.cwd(), 'tests', 'e2e', 'playback.webm');
  const deck = process.env.DEMOSIM_POWERPOINT_FILE;
  const deckCopy = deck ? path.join(path.dirname(deck), `DemoSimulator-Test-${randomUUID()}.pptx`) : '';
  if (deck) await fs.copyFile(deck, deckCopy);
  if (deck) {
    execFileSync('/usr/bin/open', ['-a', 'Microsoft PowerPoint', deckCopy], { timeout: 10000 });
    await expect.poll(() => apple(`on run argv
      tell application "Microsoft PowerPoint" to return exists presentation (item 1 of argv)
    end run`, path.basename(deckCopy))).toBe('true');
  }
  const name = deck ? await apple(`on run argv
    tell application "Microsoft PowerPoint"
      set p to presentation (item 1 of argv)
      set show type of slide show settings of p to slide show type ${mode}
      set show with presenter of slide show settings of p to false
      run slide show slide show settings of p
      return name of p
    end tell
  end run`, path.basename(deckCopy)) : await apple(`on run argv
  tell application "Microsoft PowerPoint"
    set p to make new presentation
    repeat with titleText in {"DemoSimulator integration test", item 1 of argv, "Integration complete"}
      set s to make new slide at end of p with properties {layout:slide layout title only}
      set content of text range of text frame of shape 1 of s to titleText as text
    end repeat
    set show type of slide show settings of p to slide show type ${mode}
    set show with presenter of slide show settings of p to false
    run slide show slide show settings of p
    return name of p
  end tell
  end run`, `Demo: ${path.parse(media).name}`);
  const command = (action: string) => apple(`on run argv
    tell application "Microsoft PowerPoint"
      ${action} slideshow view of slide show window of presentation (item 1 of argv)
    end tell
  end run`, name);
  const position = () => apple(`on run argv
    tell application "Microsoft PowerPoint" to return current show position of slideshow view of slide show window of presentation (item 1 of argv)
  end run`, name);
  const activationPolicy = () => execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e',
    `ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationWithProcessIdentifier(${app.process().pid}).activationPolicy`],
  { encoding: 'utf8', timeout: 10000 }).trim();
  try {
    await importPlaybackVideo(media);
    await configureOptions({ startPaused: false });
    await saveTo(path.join(root, 'Native PowerPoint.demosim'));
    await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
    await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toHaveAttribute('title', /Listening for Demo:/);
    const enteredAt = Date.now();
    let createdAfter = 0;
    const opened = app.waitForEvent('window', { timeout: 3000 }).then(audience => { createdAfter = Date.now() - enteredAt; return audience; });
    await command('go to next slide');
    let audience = await opened;
    await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'playing', { timeout: 3000 });
    console.log(`PowerPoint ${mode} trigger: window ${createdAfter} ms, playing ${Date.now() - enteredAt} ms`);
    expect(Date.now() - enteredAt).toBeLessThan(3000);
    expect(await position()).toBe('2');
    expect(execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e',
      'ObjC.import("AppKit"); ObjC.import("CoreGraphics"); var w=ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17,0))); String(w.filter(function(w){return w.kCGWindowBounds.Width>100 && w.kCGWindowBounds.Height>100 && w.kCGWindowLayer>=0})[0].kCGWindowOwnerPID)'],
    { encoding: 'utf8', timeout: 10000 }).trim()).toBe(String(app.process().pid));
    expect(activationPolicy()).toBe('0');
    expect(await app.evaluate(({ BrowserWindow }) => {
      const overlay = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('audience=1'))!;
      return { simple: overlay.isSimpleFullScreen(), native: overlay.isFullScreen() };
    })).toEqual({ simple: true, native: false });
    await audience.locator('video').evaluate((video: HTMLVideoElement) => { video.playbackRate = 8; });
    await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'playlist-ended');
    await audience.keyboard.press('Space');
    await expect.poll(() => audience.isClosed()).toBe(true);
    await expect.poll(position).toBe('3');
    expect(activationPolicy()).toBe('0');
    await expect.poll(() => execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e',
      'ObjC.import("AppKit"); $.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier.js'],
    { encoding: 'utf8', timeout: 10000 }).trim()).toBe('com.microsoft.Powerpoint');
    const reopened = app.waitForEvent('window');
    await command('go to previous slide');
    audience = await reopened;
    await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'playing');
    await audience.keyboard.press('Escape');
    await expect.poll(() => audience.isClosed()).toBe(true);
    expect(await position()).toBe('2');
    expect(activationPolicy()).toBe('0');
    await page.evaluate(() => window.demo.disarmPowerPointTrigger());
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    await app.evaluate(({ app }) => { app.emit('activate', {}, false); });
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => ({
      visible: BrowserWindow.getAllWindows()[0].isVisible(), minimized: BrowserWindow.getAllWindows()[0].isMinimized()
    }))).toEqual({ visible: true, minimized: false });
  } finally {
    await page.evaluate(() => window.demo.disarmPowerPointTrigger());
    await apple(`on run argv
      tell application "Microsoft PowerPoint"
        set p to presentation (item 1 of argv)
        try
          exit slide show slideshow view of slide show window of p
        end try
        close p saving no
      end tell
    end run`, name);
    if (deck) await fs.rm(deckCopy, { force: true });
  }
});
async function mockPowerPoint(detected = true, presenter = false, autoplay = true) {
  if (autoplay) await configureOptions({ startPaused: false });
  await app.evaluate(({ screen, dialog }, { detected, presenter }) => {
    const original = screen.getAllDisplays()[0];
    const speaker = { ...original, id: -5252, label: 'Presenter monitor' };
    const audience = { ...original, id: -4242, label: 'Slideshow monitor' };
    screen.getAllDisplays = () => [speaker, audience];
    screen.getDisplayMatching = bounds => bounds.x === -12345 ? audience : speaker;
    screen.screenToDipRect = (_window, bounds) => bounds;
    const childProcess = process.getBuiltinModule('node:child_process')!;
    childProcess.powerPointCommands = [];
    childProcess.powerPointDialogs = [];
    childProcess.powerPointWindows = detected ? [
      { handle: '111', pid: 424242, className: 'screenClass', foreground: false, bounds: { x: -12345, y: 0, width: 1920, height: 1080 } },
      ...(presenter ? [{ handle: '222', pid: 424242, className: 'PodiumParent', foreground: true, bounds: speaker.bounds }] : [])
    ] : [];
    const execFile = childProcess.execFile;
    childProcess.execFile = (file: string, args: string[], options: unknown, callback: (error: null, stdout: string, stderr: string) => void) => {
      if (!file.toLowerCase().endsWith('\\powershell.exe')) return execFile(file, args, options, callback);
      const command = Buffer.from(args.at(-1)!, 'base64').toString('utf16le');
      childProcess.powerPointCommands.push(command);
      callback(null, command.includes('::Snapshot()') ? JSON.stringify(childProcess.powerPointWindows) : 'true', '');
    };
    const showMessageBox = dialog.showMessageBox.bind(dialog);
    dialog.showMessageBox = async (_window, options) => {
      if (options.message !== 'Choose the PowerPoint slideshow monitor') return showMessageBox(_window, options);
      childProcess.powerPointDialogs.push(options.message);
      throw new Error('Automatic PowerPoint routing must not prompt for a monitor.');
    };
    screen.emit('display-added', {}, audience);
  }, { detected, presenter });
}
async function mockSlideObserver() {
  await app.evaluate(() => {
    const childProcess = process.getBuiltinModule('node:child_process')!;
    const { EventEmitter } = process.getBuiltinModule('node:events')!;
    const { PassThrough } = process.getBuiltinModule('node:stream')!;
    const spawn = childProcess.spawn;
    childProcess.slideObserverStopped = false;
    childProcess.slideAdvances = [];
    childProcess.spawn = (file: string, ...args: unknown[]) => {
      if (!file.toLowerCase().endsWith('\\powershell.exe')) return spawn(file, ...args);
      const child = new EventEmitter();
      child.stdin = new PassThrough();
      child.stdin.on('data', (chunk: Buffer) => childProcess.slideAdvances.push(JSON.parse(chunk.toString())));
      child.stdout = new PassThrough();
      child.kill = () => {
        childProcess.slideObserverStopped = true; child.stdout.destroy(); child.emit('exit', 0); return true;
      };
      childProcess.slideObserver = child;
      process.nextTick(() => child.stdout.write(JSON.stringify({ available: true, slides: [], windows: childProcess.powerPointWindows ?? [] }) + '\n'));
      return child;
    };
  });
}
async function sendSlide(slideId: number, texts: string[]) {
  await app.evaluate((_electron, snapshot) => {
    const childProcess = process.getBuiltinModule('node:child_process')!;
    childProcess.slideObserver.stdout.write(JSON.stringify({ ...snapshot, windows: childProcess.powerPointWindows ?? [] }) + '\n');
  }, { available: true, slides: [{ key: 'a'.repeat(64), slideId, texts }] });
}
for (const width of [900, 1280]) test(`slide listener changes color without moving controls at ${width}px`, async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await saveTo(path.join(root, 'Stable controls.demosim'));
  await mockSlideObserver();
  await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setContentSize(width, 600), width);
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
  await expect(page.getByLabel('Fullscreen presentation', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Pause/end indicator', { exact: true })).toHaveCount(0);
  const listener = page.getByRole('button', { name: 'Slide listener', exact: true });
  const geometry = () => page.evaluate(() => Array.from(document.querySelectorAll(
    '.app-header, .project-bar, .presentation-output, .editor-layout, button'
  )).map(element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  }));
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme);
    await page.mouse.move(2, 2);
    const before = await geometry(), color = await listener.evaluate(element => getComputedStyle(element).backgroundColor);
    await listener.click();
    await expect(listener).toHaveAttribute('aria-pressed', 'true');
    await expect(listener).toBeEnabled();
    await page.mouse.move(2, 2);
    expect(await listener.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(color);
    expect(await geometry()).toEqual(before);
    await sendSlide(1, []);
    await expect(listener).toHaveAttribute('title', /Listening for Demo:/);
    expect(await geometry()).toEqual(before);
    await listener.click();
    await expect(listener).toHaveAttribute('aria-pressed', 'false');
    await expect(listener).toBeEnabled();
    await page.mouse.move(2, 2);
    await expect(listener).toHaveCSS('background-color', color);
    expect(await geometry()).toEqual(before);
  }
});
test('options cancel without changes, validate delays, and persist across launches', async () => {
  const gear = page.getByRole('button', { name: 'Options', exact: true }), help = page.getByRole('button', { name: 'Help', exact: true });
  const gearBounds = (await gear.boundingBox())!, helpBounds = (await help.boundingBox())!;
  expect({ width: gearBounds.width, height: gearBounds.height }).toEqual({ width: helpBounds.width, height: helpBounds.height });
  expect(gearBounds.width).toBe(gearBounds.height);
  await expect(gear.locator('svg')).toBeVisible();
  const open = async () => {
    await page.getByRole('button', { name: 'Options', exact: true }).click();
    return page.getByRole('dialog', { name: 'Options', exact: true });
  };
  let dialog = await open();
  const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme') ?? 'light');
  for (const value of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), value);
    expect(await dialog.evaluate(element => parseFloat(getComputedStyle(element).borderTopWidth))).toBeGreaterThan(1);
    await expect(dialog).toHaveCSS('border-top-color', await gear.evaluate(element => getComputedStyle(element).color));
    expect(await dialog.evaluate(element => getComputedStyle(element).boxShadow)).not.toBe('none');
  }
  await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme);
  await expect(dialog.getByLabel('Start demos paused', { exact: true })).toBeChecked();
  await dialog.getByLabel('Start demos paused', { exact: true }).uncheck();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  dialog = await open();
  await expect(dialog.getByLabel('Start demos paused', { exact: true })).toBeChecked();
  await dialog.getByLabel('Launch delay (seconds)', { exact: true }).fill('-1');
  await dialog.getByRole('button', { name: 'Save options', exact: true }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await configureOptions({ fullscreen: false, startPaused: false, pauseIndicatorOnAnyPause: true, powerPointFade: true, powerPointDelaySeconds: 1.2 });
  await app.close();
  await launchApp();
  dialog = await open();
  await expect(dialog.getByLabel('Fullscreen presentation', { exact: true })).not.toBeChecked();
  await expect(dialog.getByLabel('Start demos paused', { exact: true })).not.toBeChecked();
  await expect(dialog.getByLabel('Show indicator on every pause', { exact: true })).toBeChecked();
  await expect(dialog.getByLabel('Fade from slide into demo', { exact: true })).toBeChecked();
  await expect(dialog.getByLabel('Launch delay (seconds)', { exact: true })).toHaveValue('1.2');
  await dialog.getByLabel('Pause/end indicator', { exact: true }).uncheck();
  await expect(dialog.getByLabel('Show indicator on every pause', { exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
});
test('options migrate the existing local pause-indicator preference', async () => {
  await page.evaluate(() => localStorage.setItem('pause-end-indicator', 'false'));
  await app.close();
  await fs.rm(path.join(root, 'profile', 'options.json'));
  await launchApp();
  await page.getByRole('button', { name: 'Options', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Options', exact: true });
  await expect(dialog.getByLabel('Pause/end indicator', { exact: true })).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(JSON.parse(await fs.readFile(path.join(root, 'profile', 'options.json'), 'utf8')).pauseIndicatorEnabled).toBe(false);
});
test('every-pause indicator includes the initial frame, manual pause, and focus loss', async () => {
  await importPlaybackVideo();
  await configureOptions({ fullscreen: false, pauseIndicatorOnAnyPause: true });
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const stage = page.getByTestId('stage'), indicator = stage.locator('.playback-indicator');
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await expect(indicator).toHaveCSS('background-color', 'rgb(255, 165, 0)');
  await stage.locator('video').evaluate((video: HTMLVideoElement) => { video.playbackRate = .1; });
  await focusSpeaker();
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(indicator).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await expect(indicator).toBeVisible();
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(stage).toHaveAttribute('data-state', 'focus-paused');
  await expect(indicator).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.keyboard.press('Escape');
});
for (const external of [false, true]) test(`Right Arrow resumes paused playback without stealing slider keys (${external ? 'audience' : 'local'})`, async () => {
  await importPlaybackVideo();
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => new Promise<void>(resolve => {
    video.addEventListener('seeked', () => resolve(), { once: true }); video.currentTime = 1;
  }));
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await configureOptions({ fullscreen: false });
  let playback = page;
  if (external) {
    await chooseAudienceDisplay();
    playback = await startAudience('Play this video');
  } else {
    await page.getByRole('button', { name: 'Play this video', exact: true }).click();
    await expect(page.getByTestId('stage')).toHaveAttribute('data-state', 'ready');
    await focusSpeaker();
  }
  const stage = playback.getByTestId('stage'), video = stage.locator('video');
  await video.evaluate((video: HTMLVideoElement) => { video.playbackRate = .1; });
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press('ArrowRight');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await page.keyboard.press('ArrowRight');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await page.keyboard.press('ArrowRight');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await video.evaluate((video: HTMLVideoElement) => { video.currentTime = 1.1; });
  await expect(stage).toHaveAttribute('data-state', 'cue-paused');
  await playback.keyboard.press('ArrowRight');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  if (external) {
    await page.locator('.editor-panel[data-presentation]').getByRole('button', { name: 'Pause playback', exact: true }).click();
    await expect(stage).toHaveAttribute('data-state', 'manually-paused');
    const slider = page.getByRole('slider', { name: 'Video position', exact: true });
    const before = Number(await slider.getAttribute('aria-valuenow'));
    await slider.press('ArrowRight');
    await expect.poll(async () => Number(await slider.getAttribute('aria-valuenow'))).toBeGreaterThan(before);
    await expect(stage).toHaveAttribute('data-state', 'manually-paused');
    await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
  } else {
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(stage).toHaveAttribute('data-state', 'focus-paused');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.keyboard.press('ArrowRight');
    await expect(stage).toHaveAttribute('data-state', 'playing');
    await page.keyboard.press('Control+Space');
    await expect(stage).toHaveAttribute('data-state', 'manually-paused');
    const slider = page.getByRole('slider', { name: 'Playback position', exact: true });
    await page.evaluate(() => window.addEventListener('keydown', event => {
      document.documentElement.dataset.arrowPrevented = String(event.defaultPrevented);
    }, { once: true }));
    await slider.press('ArrowRight');
    await expect(page.locator('html')).toHaveAttribute('data-arrow-prevented', 'false');
    await expect(video).toHaveJSProperty('paused', true);
    await expect(stage).toHaveAttribute('data-state', 'manually-paused');
    await page.keyboard.press('Escape');
  }
});
for (const external of [false, true]) test(`autoplay option starts a manually launched demo on ${external ? 'an audience display' : 'the local display'}`, async () => {
  await importPlaybackVideo();
  await configureOptions({ startPaused: false, fullscreen: false, pauseIndicatorOnAnyPause: true });
  if (external) await chooseAudienceDisplay();
  await focusSpeaker();
  const opened = external ? app.waitForEvent('window') : undefined;
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const playback = opened ? await opened : page;
  await expect(playback.getByTestId('stage')).toHaveAttribute('data-state', 'playing');
  await expect(playback.locator('.playback-indicator')).toHaveCount(0);
  if (external) {
    await expect(playback.locator('button, input, textarea, aside')).toHaveCount(0);
    await page.locator('.editor-panel[data-presentation]').getByRole('button', { name: 'Pause playback', exact: true }).click();
    await expect(playback.getByTestId('stage')).toHaveAttribute('data-state', 'manually-paused');
    await expect(playback.locator('.playback-indicator')).toHaveCount(0);
    await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
    await expect.poll(() => playback.isClosed()).toBe(true);
  } else await playback.keyboard.press('Escape');
});
test('PowerPoint delay cancels on leaving or disarming and launches a stable slide paused by default', async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await configureOptions({ powerPointDelaySeconds: .2, pauseIndicatorOnAnyPause: true });
  await saveTo(path.join(root, 'Delayed.demosim'));
  await mockPowerPoint(true, false, false);
  await mockSlideObserver();
  const arm = () => page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await arm();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(1, []);
  await sendSlide(2, ['Demo: playback']);
  await sendSlide(3, []);
  await new Promise(resolve => setTimeout(resolve, 250));
  await sendSlide(3, []);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await sendSlide(2, ['Demo: playback']);
  await page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true }).click();
  await arm();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(2, ['Demo: playback']);
  await sendSlide(3, []);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await sendSlide(2, ['Demo: playback']);
  const opened = app.waitForEvent('window');
  await new Promise(resolve => setTimeout(resolve, 250));
  await sendSlide(2, ['Demo: playback']);
  const audience = await opened, stage = audience.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await expect(stage.locator('.playback-indicator')).toBeVisible();
  expect(await audience.evaluate(async () => (await window.demo.currentPresentation())!.startPaused)).toBe(true);
  await expect.poll(() => app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('audience=1'))!.isVisible())).toBe(true);
  await audience.waitForTimeout(300);
  await expect(stage.locator('video')).toHaveJSProperty('currentTime', 0);
  await audience.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await audience.keyboard.press('Escape');
  await expect.poll(() => audience.isClosed()).toBe(true);
});
for (const mode of ['paused', 'autoplay', 'unavailable']) test(`PowerPoint slide snapshot fade: ${mode}`, async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await configureOptions({ powerPointFade: true, startPaused: mode !== 'autoplay' });
  await saveTo(path.join(root, 'Fade.demosim'));
  await mockPowerPoint(true, false, false);
  await mockSlideObserver();
  await app.evaluate(({ desktopCapturer, nativeImage, BrowserWindow }, mode) => {
    const state = process.getBuiltinModule('node:child_process')!;
    desktopCapturer.getSources = async () => {
      state.captureBeforeHide = BrowserWindow.getAllWindows().every(window => window.isVisible());
      if (mode === 'unavailable') throw new Error('Screen capture unavailable');
      return [{ display_id: '-4242', thumbnail: nativeImage.createFromBitmap(Buffer.alloc(8 * 8 * 4, 255), { width: 8, height: 8 }) }] as never;
    };
  }, mode);
  await app.context().addInitScript(() => {
    document.addEventListener('animationstart', event => {
      if (!(event.target instanceof HTMLImageElement) || !event.target.classList.contains('slide-transition')) return;
      const video = document.querySelector('video')!;
      document.documentElement.dataset.fadeStart = JSON.stringify({
        state: document.querySelector<HTMLElement>('.stage')!.dataset.state,
        paused: video.paused, time: video.currentTime, imageWidth: event.target.naturalWidth
      });
    });
  });
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: playback']);
  const audience = await opened, stage = audience.getByTestId('stage');
  if (mode !== 'unavailable') {
    await expect.poll(() => audience.evaluate(() => document.documentElement.dataset.fadeStart)).toBe(
      JSON.stringify({ state: 'ready', paused: true, time: 0, imageWidth: 8 }));
  }
  await expect(stage).toHaveAttribute('data-state', mode === 'autoplay' ? 'playing' : 'ready');
  await expect(audience.locator('.slide-transition')).toHaveCount(0);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.captureBeforeHide)).toBe(true);
  expect(await audience.evaluate(async () => (await window.demo.currentPresentation())!.transitionImage)).toBeUndefined();
  if (mode === 'autoplay')
    await expect.poll(() => stage.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(.1);
  else {
    await audience.waitForTimeout(300);
    await expect(stage.locator('video')).toHaveJSProperty('currentTime', 0);
    if (mode === 'unavailable') expect(await audience.evaluate(() => document.documentElement.dataset.fadeStart)).toBeUndefined();
  }
  await audience.keyboard.press('Escape');
  await expect.poll(() => audience.isClosed()).toBe(true);
});
test('PowerPoint cancels a stale launch while awaiting its slide snapshot', async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await configureOptions({ powerPointFade: true });
  await saveTo(path.join(root, 'Stale snapshot.demosim'));
  await mockPowerPoint(true, false, false);
  await mockSlideObserver();
  await app.evaluate(({ desktopCapturer }) => {
    desktopCapturer.getSources = () => new Promise(resolve => {
      process.getBuiltinModule('node:child_process')!.finishCapture = resolve;
    });
  });
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(1, []);
  await sendSlide(2, ['Demo: playback']);
  await expect.poll(() => app.evaluate(() => !!process.getBuiltinModule('node:child_process')!.finishCapture)).toBe(true);
  await sendSlide(3, []);
  await app.evaluate(() => process.getBuiltinModule('node:child_process')!.finishCapture([]));
  await expect(page.getByRole('button', { name: 'Options', exact: true })).toBeEnabled();
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});
test('PowerPoint slide listener respects cancelled saves, disarms on project change, and has no monitor advisory', async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await expect(page.getByRole('button', { name: 'Copy PowerPoint link', exact: true })).toHaveCount(0);
  await mockSlideObserver();
  await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: true }); });
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true })).toBeEnabled();
  expect(await app.evaluate(() => !!process.getBuiltinModule('node:child_process')!.slideObserver)).toBe(false);
  await saveTo(path.join(root, 'Armed.demosim'));
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await expect(page.getByText('Choose another monitor for private presenter controls.', { exact: true })).toHaveCount(0);
  const armed = (await page.evaluate(() => window.demo.currentProject()))!;
  await expect(page.evaluate(({ projectId, videoId }) => window.demo.startPowerPointDemo(projectId, videoId, false, true),
    { projectId: armed.projectId!, videoId: randomUUID() })).rejects.toThrow('not in this project');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeEnabled();
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.slideObserverStopped)).toBe(true);
  await expect(page.evaluate(({ projectId, videoId }) => window.demo.startPowerPointDemo(projectId, videoId, false, true),
    { projectId: armed.projectId!, videoId: armed.catalog.videos[0].id })).rejects.toThrow('Arm this project');
});
test('PowerPoint slide listener disarms when selecting another recovered project', async () => {
  test.skip(process.platform !== 'win32');
  const source = await Store.open(path.join(root, 'legacy-slide-listener'));
  const media = await source.importMedia(path.join(process.cwd(), 'tests', 'e2e', 'playback.webm'), new AbortController().signal, () => {});
  const video: Video = { id: randomUUID(), name: 'ACI', media: media.media, duration: 5, width: 320, height: 180, cues: [] };
  const projects = [
    { id: randomUUID(), name: 'Armed project', videos: [video.id] },
    { id: randomUUID(), name: 'Other project', videos: [video.id] }
  ];
  await source.save({ version: 2, videos: [video], projects });
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, source.path);
  await page.getByRole('button', { name: 'Open a previous-version workspace...', exact: true }).click();
  await saveTo(path.join(root, 'Recovered.demosim'));
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await page.getByLabel('Recovered project', { exact: true }).selectOption(projects[1].id);
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true })).toBeVisible();
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.slideObserverStopped)).toBe(true);
});
test('PowerPoint visible slide text autoplays only the named video and does not restart until re-entered', async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await page.getByLabel('Video name', { exact: true }).fill('ACI');
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  await page.getByLabel('Video name', { exact: true }).fill('Blob rdma');
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await saveTo(path.join(root, 'Named.demosim'));
  await mockPowerPoint(true, true);
  await page.getByLabel('Presentation display', { exact: true }).selectOption('-4242');
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(1, ['Demo: Unknown']);
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toHaveAttribute('title', /Listening for Demo:/);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  let opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: Blob rdma']);
  let audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'cue-paused');
  expect(await audience.evaluate(async () => (await window.demo.currentPresentation())!.videos.map(video => video.name))).toEqual(['Blob rdma']);
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('Blob rdma');
  await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
  await expect(page.getByLabel('Live audience preview', { exact: true })).toHaveCount(0);
  await sendSlide(2, ['Demo: Blob rdma']);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await sendSlide(3, []);
  opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: Blob rdma']);
  audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'cue-paused');
  await page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true }).click();
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.slideObserverStopped)).toBe(true);
  await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
});
for (const fullscreen of [true, false]) test(`PowerPoint slide triggers autoplay locally with fullscreen ${fullscreen}`, async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await page.getByLabel('Video name', { exact: true }).fill('ACI');
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  await page.getByLabel('Video name', { exact: true }).fill('Blob rdma');
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await saveTo(path.join(root, 'Local.demosim'));
  await mockPowerPoint();
  await app.evaluate(({ screen }) => {
    process.getBuiltinModule('node:child_process')!.powerPointWindows[0].bounds = screen.getAllDisplays()[0].bounds;
  });
  if (fullscreen) await app.evaluate(({ screen }) => {
    const [local, external] = screen.getAllDisplays();
    screen.getAllDisplays = () => [local];
    screen.emit('display-removed', {}, external);
  });
  else {
    await configureOptions({ fullscreen: false });
    await configureOptions({ pauseIndicatorEnabled: false });
  }
  await expect(page.getByLabel('Presentation display', { exact: true })).toHaveValue('');
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await app.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows()[0];
    const calls: string[] = [];
    process.getBuiltinModule('node:child_process')!.powerPointEditorCalls = calls;
    for (const method of ['show', 'focus', 'restore', 'hide', 'minimize'] as const) {
      const original = main[method].bind(main);
      main[method] = () => {
        calls.push(method === 'minimize' ? `minimize-${main.isVisible() ? 'visible' : 'hidden'}` : method); original();
      };
    }
  });
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: Blob rdma']);
  const audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'cue-paused');
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-index', '0');
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-controls-open', 'false');
  await expect(audience.locator('.playback-indicator:not(.ended)')).toHaveCount(fullscreen ? 1 : 0);
  expect(await audience.evaluate(async () => (await window.demo.currentPresentation())!.videos.map(video => video.name))).toEqual(['Blob rdma']);
  expect(await app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    const overlay = windows.find(window => window.webContents.getURL().includes('audience=1'))!;
    const main = windows.find(window => window !== overlay)!;
    return { windows: windows.length, fullscreen: overlay.isFullScreen(), topmost: overlay.isAlwaysOnTop(), editorMinimized: main.isMinimized() };
  })).toEqual({ windows: 2, fullscreen, topmost: true, editorMinimized: true });
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointEditorCalls)).toEqual(['hide', 'minimize-hidden']);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointDialogs)).toEqual([]);
  const stage = audience.getByTestId('stage');
  const drawer = audience.getByRole('region', { name: 'Playback controls', exact: true });
  const notes = audience.getByRole('complementary', { name: 'Presenter notes', exact: true });
  await expect.poll(() => audience.evaluate(() => document.hasFocus())).toBe(true);
  await audience.locator('.stage video').evaluate((video: HTMLVideoElement) => { video.playbackRate = .1; });
  await audience.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await audience.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const { width, height } = await audience.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await audience.mouse.move(width / 2, height - 2);
  await audience.clock.runFor(499);
  await expect(drawer).toHaveCount(0);
  await audience.clock.runFor(1);
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await audience.clock.runFor(2000);
  await expect(drawer).toBeVisible();
  await audience.mouse.move(width / 2, height / 2);
  await expect(drawer).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await audience.mouse.move(width - 2, height / 2);
  await audience.clock.runFor(500);
  await expect(notes).toBeVisible();
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await audience.mouse.move(width - 40, height / 2);
  await audience.clock.runFor(2000);
  await expect(notes).toBeVisible();
  await audience.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(notes).toBeVisible();
  await audience.mouse.move(width / 2, height / 2);
  await expect(notes).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await audience.locator('.stage video').evaluate((video: HTMLVideoElement) => { video.playbackRate = 8; });
  await expect(stage).toHaveAttribute('data-state', 'playlist-ended');
  await expect(audience.locator('.playback-indicator.ended')).toHaveCount(fullscreen ? 1 : 0);
  await audience.keyboard.press('Escape');
  await expect.poll(() => audience.isClosed()).toBe(true);
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('Blob rdma');
  await expect(page.getByLabel('Presentation display', { exact: true })).toHaveValue('');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop())).toBe(false);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointEditorCalls)).toEqual(['hide', 'minimize-hidden']);
  await expect.poll(() => app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointCommands.some((command: string) =>
    command.includes('::Focus(111, 424242,')))).toBe(true);
  await page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true }).click();
  await focusSpeaker();
  await configureOptions({ startPaused: true });
  await page.getByRole('button', { name: 'Play project', exact: true }).click();
  await expect(page.getByTestId('stage')).toHaveAttribute('data-state', 'ready');
  await page.keyboard.press('Escape');
});
test('PowerPoint fullscreen overlay stays hidden until video readiness without a late fullscreen transition', async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await page.getByLabel('Video name', { exact: true }).fill('ACI');
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await saveTo(path.join(root, 'No flash.demosim'));
  await mockPowerPoint();
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await app.evaluate(({ app: electronApp, protocol }, fixture) => {
    const childProcess = process.getBuiltinModule('node:child_process')!;
    const fs = process.getBuiltinModule('node:fs')!;
    childProcess.releaseVideoRequests = [];
    childProcess.videoRequestHeld = false;
    childProcess.holdVideoRequests = true;
    protocol.unhandle('demo-media');
    protocol.handle('demo-media', async () => {
      childProcess.videoRequestHeld = true;
      if (childProcess.holdVideoRequests) await new Promise<void>(resolve => childProcess.releaseVideoRequests.push(resolve));
      return new Response(await fs.promises.readFile(fixture), { headers: { 'Content-Type': 'video/webm' } });
    });
    electronApp.once('browser-window-created', (_event, overlay) => {
      let loaded = false;
      childProcess.overlayFullscreenChanges = [];
      overlay.webContents.once('did-finish-load', () => {
        loaded = true;
        childProcess.overlayAtLoad = { fullscreen: overlay.isFullScreen(), visible: overlay.isVisible() };
      });
      overlay.on('enter-full-screen', () => { if (loaded) childProcess.overlayFullscreenChanges.push('enter'); });
      overlay.on('leave-full-screen', () => { if (loaded) childProcess.overlayFullscreenChanges.push('leave'); });
    });
  }, path.join(process.cwd(), 'tests', 'e2e', 'playback.webm'));
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: ACI']);
  const audience = await opened;
  await expect.poll(() => app.evaluate(() => process.getBuiltinModule('node:child_process')!.videoRequestHeld)).toBe(true);
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'loading');
  expect(await app.evaluate(({ BrowserWindow }) => {
    const overlay = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('audience=1'))!;
    return { fullscreen: overlay.isFullScreen(), visible: overlay.isVisible() };
  })).toEqual({ fullscreen: true, visible: false });
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.overlayAtLoad))
    .toEqual({ fullscreen: true, visible: false });
  await app.evaluate(() => {
    const childProcess = process.getBuiltinModule('node:child_process')!;
    childProcess.holdVideoRequests = false;
    for (const release of childProcess.releaseVideoRequests) release();
  });
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'cue-paused');
  await expect(audience.getByRole('region', { name: 'Playback controls', exact: true })).toHaveCount(0);
  await expect(audience.getByRole('complementary', { name: 'Presenter notes', exact: true })).toHaveCount(0);
  expect(await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('audience=1'))!.isVisible())).toBe(true);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.overlayFullscreenChanges)).toEqual([]);
  await audience.keyboard.press('Escape');
  await expect.poll(() => audience.isClosed()).toBe(true);
});
for (const legacy of [false, true]) test(`PowerPoint warm launch prepares legacy cache ${legacy} and reuses observer window detection`, async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await saveTo(path.join(root, 'Warm.demosim'));
  const originalPath = (await page.evaluate(() => window.demo.currentProject()))!.path;
  const metadataFile = await app.evaluate(({ app }) => process.getBuiltinModule('node:path')!.join(app.getPath('userData'), 'workspace.json'));
  await app.close();
  if (legacy) {
    const metadata = JSON.parse(await fs.readFile(metadataFile, 'utf8'));
    delete metadata.fileVersion;
    await fs.writeFile(metadataFile, JSON.stringify(metadata));
  }
  await launchApp();
  await mockPowerPoint();
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  const preparedPath = (await page.evaluate(() => window.demo.currentProject()))!.path;
  expect(preparedPath === originalPath).toBe(!legacy);
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  const started = Date.now();
  await sendSlide(2, ['Demo: playback']);
  const audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'playing');
  console.log(`PowerPoint warm trigger to playback: ${Date.now() - started} ms (observer layout reused)`);
  expect((await page.evaluate(() => window.demo.currentProject()))!.path).toBe(preparedPath);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointCommands)).toEqual([]);
  await audience.keyboard.press('Escape');
  await expect.poll(() => audience.isClosed()).toBe(true);
});
test('PowerPoint slide launch reloads a saved file changed outside the app instead of using stale media', async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  const file = path.join(root, 'Changed.demosim');
  await saveTo(file);
  const original = (await page.evaluate(() => window.demo.currentProject()))!;
  await mockPowerPoint();
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  const source = await Store.open(path.join(root, 'replacement'));
  const media = await source.importMedia(path.join(process.cwd(), 'tests', 'e2e', 'playback.webm'), new AbortController().signal, () => {});
  const video: Video = { id: original.catalog.videos[0].id, name: 'Updated saved video', media: media.media, duration: 5, width: 320, height: 180,
    cues: [{ id: randomUUID(), name: 'Pause', time: 1 }] };
  const project = { id: original.projectId!, name: 'Updated saved project', videos: [video.id] };
  await source.save({ version: 2, videos: [video], projects: [project] });
  await source.exportBundle(project.id, file, new AbortController().signal, () => {});
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: playback']);
  const audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'cue-paused');
  expect((await page.evaluate(() => window.demo.currentProject()))!.path).not.toBe(original.path);
  expect(await audience.evaluate(async () => (await window.demo.currentPresentation())!.videos.map(video => video.name))).toEqual(['Updated saved video']);
  await audience.keyboard.press('Escape');
  await expect.poll(() => audience.isClosed()).toBe(true);
});
for (const input of ['click', 'a', 'Space', 'ArrowRight']) test(`PowerPoint finished video advances the slideshow on ${input}`, async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await saveTo(path.join(root, 'Return.demosim'));
  await mockPowerPoint();
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: playback']);
  const audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'playlist-ended');
  await expect(audience.locator('.playback-indicator.ended')).toHaveCount(1);
  expect(audience.isClosed()).toBe(false);
  if (input === 'click') await audience.getByTestId('stage').click({ position: { x: 10, y: 10 } });
  else {
    await audience.keyboard.down(input);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2);
    expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointCommands.some((command: string) =>
      command.includes('::Focus(')))).toBe(false);
    expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.slideAdvances)).toEqual([]);
    await audience.keyboard.up(input);
  }
  await expect.poll(() => audience.isClosed()).toBe(true);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
  await expect.poll(() => app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointCommands.some((command: string) =>
    command.includes('::Focus(111, 424242,')))).toBe(true);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.slideAdvances))
    .toEqual([{ type: 'advance', key: 'a'.repeat(64), slideId: 2 }]);
});
for (const exit of ['changed-slide', 'replacement', 'disarmed'] as const) test(`PowerPoint completed demo does not advance after ${exit}`, async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await saveTo(path.join(root, 'No advance.demosim'));
  await mockPowerPoint();
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: playback']);
  const audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'playlist-ended');
  if (exit === 'changed-slide') await sendSlide(3, []);
  if (exit === 'disarmed') await page.evaluate(() => window.demo.disarmPowerPointTrigger());
  if (exit === 'replacement') {
    const id = await audience.evaluate(async () => (await window.demo.currentPresentation())!.id);
    await page.evaluate(id => window.demo.stopPresentation(id, false), id);
  } else await audience.keyboard.press('Space');
  await expect.poll(() => audience.isClosed()).toBe(true);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.slideAdvances)).toEqual([]);
});
test('PowerPoint Presenter View automatically routes both monitors, autoplays, and restores presenter focus', async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  const file = path.join(root, 'PowerPoint.demosim'); await saveTo(file);
  await mockPowerPoint(true, true);
  await expect(page.getByLabel('Presentation display', { exact: true })).toHaveValue('');
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: playback']);
  const audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'cue-paused');
  await expect.poll(() => audience.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(1, 2);
  await expect(page.getByLabel('Presentation display', { exact: true })).toHaveValue('-4242');
  await expect(page.getByRole('textbox', { name: 'Presenter notes', exact: true })).toBeVisible();
  await expect(page.getByLabel('Live audience preview', { exact: true })).toHaveCount(1);
  await expect(audience.locator('body')).toHaveText('');
  await expect(audience.locator('.playback-indicator')).toHaveCount(0);
  expect(await audience.evaluate(async () => {
    const session = (await window.demo.currentPresentation())!;
    return { local: session.local, displayId: session.displayId };
  })).toEqual({ local: false, displayId: -4242 });
  expect(await app.evaluate(({ screen, BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows().find(window => !window.webContents.getURL().includes('audience=1'))!;
    return screen.getDisplayMatching(main.getBounds()).id;
  })).toBe(-5252);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointDialogs)).toEqual([]);
  await focusSpeaker();
  await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
  await expect(page.getByLabel('Live audience preview', { exact: true })).toHaveCount(0);
  await expect.poll(() => app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointCommands.some((command: string) =>
    command.includes('::Focus(222, 424242,')))).toBe(true);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop())).toBe(false);
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.slideAdvances)).toEqual([]);
});
for (const layout of ['no-presenter', 'same-monitor', 'unavailable'] as const) test(`PowerPoint ${layout} layout automatically uses single-screen playback despite a selected extended output`, async () => {
  test.skip(process.platform !== 'win32');
  await importPlaybackVideo();
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  const file = path.join(root, 'Single screen.demosim'); await saveTo(file);
  await mockPowerPoint(layout !== 'unavailable', layout === 'same-monitor');
  if (layout === 'same-monitor') await app.evaluate(() => {
    const windows = process.getBuiltinModule('node:child_process')!.powerPointWindows;
    windows[1].bounds = windows[0].bounds;
  });
  await page.getByLabel('Presentation display', { exact: true }).selectOption('-4242');
  await mockSlideObserver();
  await page.getByRole('button', { name: 'Slide listener', pressed: false, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Slide listener', pressed: true, exact: true })).toBeEnabled();
  await sendSlide(1, []);
  const opened = app.waitForEvent('window');
  await sendSlide(2, ['Demo: playback']);
  const audience = await opened;
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'cue-paused');
  await expect(page.getByLabel('Presentation display', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('playback');
  await expect(audience.locator('.playback-indicator:not(.ended)')).toHaveCount(1);
  expect(await audience.evaluate(async () => {
    const session = (await window.demo.currentPresentation())!;
    return { local: session.local, displayId: session.displayId };
  })).toEqual({ local: true, displayId: layout === 'unavailable' ? -5252 : -4242 });
  expect(await app.evaluate(() => process.getBuiltinModule('node:child_process')!.powerPointDialogs)).toEqual([]);
  await audience.keyboard.press('Escape');
  await expect.poll(() => audience.isClosed()).toBe(true);
});
test('main player controls audience playback, keeps notes private, and restores editing on stop', async () => {
  await importPlaybackVideo();
  await page.getByLabel('Video name', { exact: true }).fill('First clip');
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  await page.getByRole('textbox', { name: 'Presenter notes', exact: true }).fill('Private opening notes');
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await page.getByRole('textbox', { name: 'Presenter notes', exact: true }).fill('Private pause notes');
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(2);
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  await page.getByLabel('Video name', { exact: true }).fill('Second clip');
  await configureOptions({ fullscreen: false });
  await chooseAudienceDisplay();
  await expect(page.getByLabel('Pause/end indicator', { exact: true })).toHaveCount(0);
  let audience = await startAudience();
  let stage = audience.getByTestId('stage');
  const controls = page.locator('.editor-panel[data-presentation]');
  const liveNotes = page.getByRole('textbox', { name: 'Presenter notes', exact: true });
  await expect(liveNotes).toHaveValue('Private opening notes');
  await expect(liveNotes).not.toBeEditable();
  await expect(page.locator('.presenter-session')).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(1);
  await expect(page.getByTestId('timeline')).toHaveCount(1);
  await expect(page.locator('.transport')).toHaveCount(1);
  await expect(audience.locator('body')).toHaveText('');
  await expect(audience.locator('button, input, textarea, aside')).toHaveCount(0);
  await audience.keyboard.press('Control+Space');
  await expect(audience.locator('button, input, textarea, aside')).toHaveCount(0);
  await expect(page.locator('.video-list button').first()).toBeDisabled();
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('First clip');
  await expect(page.getByLabel('Video name', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Move down', exact: true })).toBeDisabled();
  await audience.locator('.stage video').evaluate((video: HTMLVideoElement) => { video.playbackRate = 8; });
  await focusSpeaker();
  await controls.getByRole('button', { name: 'Play playback', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'cue-paused');
  await expect(stage.locator('video')).toHaveCSS('clip-path', 'none');
  await expect(stage.locator('.playback-indicator')).toHaveCount(0);
  await expect(controls.getByRole('status', { name: 'Presentation status' })).toHaveText('Paused at Pause 1');
  await expect(liveNotes).toHaveValue('Private pause notes');
  await expect.poll(() => page.getByLabel('Live audience preview', { exact: true })
    .evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(1, 2);
  await expect.poll(() => audience.locator('.stage video').evaluate((video: HTMLVideoElement) => Math.abs(video.currentTime - 1))).toBeLessThan(.001);
  await expect(page.getByRole('slider', { name: 'Video position', exact: true })).toHaveAttribute('aria-valuenow', '1');
  const marker = page.getByRole('slider', { name: 'Pause point 1: Pause 1', exact: true });
  await marker.press('Delete');
  await expect(marker).toHaveAttribute('aria-valuenow', '1');
  await expect(controls.getByRole('status', { name: 'Presentation status' })).toHaveText('Paused at Pause 1');
  await controls.getByRole('button', { name: 'Play playback', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'item-ended');
  await expect(stage.locator('video')).toHaveCSS('clip-path', 'none');
  await expect(stage.locator('.playback-indicator')).toHaveCount(0);
  await expect(controls.getByRole('status', { name: 'Presentation status' })).toHaveText('Video ended - next video available');
  await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
  await expect(controls).toHaveCount(0);
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('Second clip');
  await expect(page.locator('.video-list button').last()).toHaveAttribute('aria-current', 'true');
  await page.locator('.video-list button').first().click();
  await page.getByLabel('Video name', { exact: true }).fill('Edited for next time');
  await liveNotes.fill('Edited opening notes');
  await page.getByLabel('Selected pause point', { exact: true }).selectOption({ label: '1. Pause 1' });
  await page.getByLabel('Pause name', { exact: true }).fill('Renamed for next time');
  await page.getByRole('button', { name: 'Move down', exact: true }).click();
  await page.getByLabel('Presentation display', { exact: true }).selectOption('');
  expect(await page.evaluate(() => window.demo.getOptions())).toMatchObject({ pauseIndicatorEnabled: true, fullscreen: false });
  await page.getByLabel('Presentation display', { exact: true }).selectOption('-4242');
  await page.locator('.video-list button').last().click();
  audience = await startAudience('Play this video');
  stage = audience.getByTestId('stage');
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('Edited for next time');
  await expect(liveNotes).toHaveValue('Edited opening notes');
  await audience.locator('.stage video').evaluate((video: HTMLVideoElement) => { video.playbackRate = 8; });
  await controls.getByRole('button', { name: 'Play playback', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'cue-paused');
  await expect(controls.getByRole('status', { name: 'Presentation status' })).toHaveText('Paused at Renamed for next time');
  await controls.getByRole('button', { name: 'Play playback', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'playlist-ended');
  await expect(stage.locator('video')).toHaveCSS('clip-path', 'none');
  await expect(stage.locator('.playback-indicator')).toHaveCount(0);
  await expect(controls.getByRole('button', { name: 'Play playback', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
  await expect(controls).toHaveCount(0);
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('Edited for next time');
});
test('second-monitor focus stays active between its windows, pauses outside, and stops on display disconnect', async () => {
  await importPlaybackVideo();
  await chooseAudienceDisplay();
  const audience = await startAudience();
  const stage = audience.getByTestId('stage');
  const controls = page.locator('.editor-panel[data-presentation]');
  await page.getByLabel('Project name', { exact: true }).fill('Editable project');
  await page.getByLabel('Project name', { exact: true }).press('Space');
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await audience.locator('.stage video').evaluate((video: HTMLVideoElement) => { video.playbackRate = .1; });
  await controls.getByRole('button', { name: 'Play playback', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('audience=1'))!.focus();
  });
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await app.evaluate(async ({ BrowserWindow }) => {
    const other = new BrowserWindow({ width: 200, height: 200, title: 'Focus test', webPreferences: { nodeIntegration: false } });
    await other.loadURL('data:text/html,Focus test');
    other.focus();
  });
  await expect(stage).toHaveAttribute('data-state', 'focus-paused');
  await expect(controls.getByRole('status', { name: 'Presentation status' })).toHaveText('Paused - switched away');
  await app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    const speaker = windows.find(window => !window.webContents.getURL().includes('audience=1') && !window.webContents.getURL().startsWith('data:'))!;
    windows.find(window => window.webContents.getURL().startsWith('data:'))!.destroy();
    speaker.focus();
  });
  await expect(stage).toHaveAttribute('data-state', 'focus-paused');
  await controls.getByRole('button', { name: 'Play playback', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await app.evaluate(({ screen }) => {
    const displays = screen.getAllDisplays();
    const removed = displays.find(display => display.id === -4242)!;
    screen.getAllDisplays = () => displays.filter(display => display.id !== -4242);
    screen.emit('display-removed', {}, removed);
  });
  await expect(controls).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Audience display disconnected');
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('Editable project ');
  await chooseAudienceDisplay();
  await startAudience();
  await app.evaluate(({ screen, BrowserWindow }) => {
    const audience = screen.getAllDisplays().find(display => display.id === -4242)!;
    screen.getDisplayMatching = () => audience;
    BrowserWindow.getAllWindows().find(window => !window.webContents.getURL().includes('audience=1'))!.emit('move');
  });
  await expect(controls).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Presenter window moved to the audience display');
});
test('second-monitor snapshot media survives changing projects and is cleaned up after stopping', async () => {
  await importPlaybackVideo();
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(2);
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  const source = (await page.evaluate(() => window.demo.currentProject()))!.path;
  await chooseAudienceDisplay();
  const audience = await startAudience();
  const stage = audience.getByTestId('stage');
  const controls = page.locator('.editor-panel[data-presentation]');
  // Keep native discard-dialog focus restoration out of this media-lifetime test.
  await page.evaluate(() => { window.confirm = () => true; });
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(2);
  await expect(controls).toBeVisible();
  await expect(page.locator('.preview-area').getByLabel('Live audience preview', { exact: true })).toBeVisible();
  await fs.access(source);
  await audience.locator('.stage video').evaluate((video: HTMLVideoElement) => { video.playbackRate = 8; });
  await focusSpeaker();
  await controls.getByRole('button', { name: 'Play playback', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'item-ended');
  await controls.getByRole('button', { name: 'Next video', exact: true }).click();
  await expect(stage).toHaveAttribute('data-index', '1');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(page.locator('.video-list button').last()).toHaveAttribute('aria-current', 'true');
  await expect(page.getByLabel('Live audience preview', { exact: true })).toHaveJSProperty('paused', false);
  await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
  await expect(controls).toHaveCount(0);
  await expect(page.locator('.video-list li')).toHaveCount(0);
  await expect.poll(() => fs.access(source).then(() => true, () => false)).toBe(false);
});
test('stopping single-screen presentation after a video ends selects the next editor video', async () => {
  await importPlaybackVideo();
  await page.getByLabel('Video name', { exact: true }).fill('First clip');
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(2);
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  await page.getByLabel('Video name', { exact: true }).fill('Second clip');
  await page.locator('.video-list button').first().click();
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const stage = page.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].focus(); BrowserWindow.getAllWindows()[0].webContents.focus(); });
  await page.locator('.stage video').evaluate((video: HTMLVideoElement) => { video.playbackRate = 8; });
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playlist-ended');
  await page.keyboard.press('Escape');
  await expect(stage).toHaveCount(0);
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('Second clip');
});
for (const outcome of ['project', 'empty', 'error'] as const) {
test(`startup hides the empty-project screen until restoration resolves (${outcome})`, async () => {
  if (outcome === 'project') {
    await page.getByRole('button', { name: 'New project', exact: true }).click();
    await page.getByLabel('Project name', { exact: true }).fill('Restored startup project');
    await saveTo(path.join(root, 'startup.demosim'));
  }
  const workspace = await page.evaluate(() => window.demo.currentProject());
  await app.evaluate(({ ipcMain }, { workspace, fail }) => {
    ipcMain.removeHandler('project:current');
    ipcMain.handle('project:current', () => new Promise((resolve, reject) => {
      ipcMain.once('test:restore-ready', () => {
        if (fail) reject(new Error('Startup restore failed.'));
        else resolve(workspace);
      });
    }));
  }, { workspace, fail: outcome === 'error' });
  await page.reload();
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeDisabled();
  await expect(page.locator('.notice[role="status"]')).toContainText('Loading...');
  await expect(page.locator('.welcome')).toHaveCount(0);
  await expect(page.getByLabel('Project name', { exact: true })).toHaveCount(0);
  await app.evaluate(({ ipcMain }) => ipcMain.emit('test:restore-ready'));
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeEnabled();
  await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
  if (outcome === 'project') {
    await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('Restored startup project');
    await expect(page.locator('.welcome')).toHaveCount(0);
  } else {
    await expect(page.locator('.welcome')).toBeVisible();
    if (outcome === 'error') await expect(page.getByRole('alert')).toContainText('Startup restore failed.');
  }
});
}
for (const picker of ['project', 'video', 'legacy'] as const) {
test(`file picker does not show loading before selection and cancellation (${picker})`, async () => {
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await saveTo(path.join(root, 'picker.demosim'));
  await app.evaluate(({ dialog, ipcMain }) => {
    dialog.showOpenDialog = () => new Promise(resolve => {
      ipcMain.once('test:file-picked', (_event, result) => resolve(result));
    });
  });
  try {
    if (picker === 'legacy') {
      await page.getByRole('button', { name: 'Help', exact: true }).click();
      await page.getByRole('button', { name: 'Open a previous-version workspace...', exact: true }).click();
    } else {
      await page.getByRole('button', { name: picker === 'project' ? 'Open project' : 'Add video', exact: true }).click();
    }
    await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeDisabled();
    await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
  } finally {
    await app.evaluate(({ ipcMain }) => ipcMain.emit('test:file-picked', {}, { canceled: true, filePaths: [] }));
  }
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeEnabled();
  await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('Untitled project');
});
}
test('project loading starts after file selection and remains visible while reading the file', async () => {
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const file = path.join(root, 'picker.demosim');
  await saveTo(file);
  await app.evaluate(({ dialog, ipcMain }) => {
    dialog.showOpenDialog = () => new Promise(resolve => {
      ipcMain.once('test:file-picked', (_event, result) => {
        if (!result.canceled) {
          const fs = process.getBuiltinModule('fs').promises;
          const mkdir = fs.mkdir;
          fs.mkdir = (async (...args: Parameters<typeof mkdir>) => {
            fs.mkdir = mkdir;
            await new Promise<void>(resolve => ipcMain.once('test:load-ready', resolve));
            return mkdir(...args);
          }) as typeof mkdir;
        }
        resolve(result);
      });
    });
  });
  try {
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeDisabled();
    await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
    await app.evaluate(({ ipcMain }, file) => ipcMain.emit('test:file-picked', {}, { canceled: false, filePaths: [file] }), file);
    await expect(page.locator('.notice[role="status"]')).toContainText('Loading...');
    await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeDisabled();
  } finally {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.emit('test:file-picked', {}, { canceled: true, filePaths: [] });
      ipcMain.emit('test:load-ready');
    });
  }
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeEnabled();
  await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
test('project playback controls stay beside the name and Play is disabled without videos', async () => {
  await importPlaybackVideo();
  const play = page.getByRole('button', { name: 'Play project', exact: true });
  await expect(play).toBeEnabled();
  for (const width of [1280, 900]) {
    await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setContentSize(width, 700), width);
    await expect.poll(() => page.locator('.project-bar').evaluate(element => {
      const name = element.querySelector('input[aria-label="Project name"]')!.getBoundingClientRect();
      const play = element.querySelector('button')!.getBoundingClientRect();
      const status = element.querySelector('.save-status')!.getBoundingClientRect();
      return {
        besideName: play.left >= name.right && play.left - name.right <= 32,
        order: status.left >= play.right,
        fits: element.scrollWidth <= element.clientWidth
      };
    })).toEqual({ besideName: true, order: true, fits: true });
  }
  await page.getByRole('button', { name: 'Remove video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(0);
  await expect(play).toBeDisabled();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(play).toBeDisabled();
});
test('deleting an unsaved project supports cancellation and stays deleted after restart', async () => {
  const files = page.getByRole('navigation', { name: 'Project files', exact: true });
  const deleteButton = files.getByRole('button', { name: 'Delete project', exact: true });
  await expect(deleteButton).toBeDisabled();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(deleteButton).toBeEnabled();
  expect(await deleteButton.evaluate(element => ({
    previous: element.previousElementSibling?.textContent,
    next: element.nextElementSibling?.getAttribute('aria-label')
  }))).toEqual({ previous: 'Save as...', next: 'Options' });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 600));
  expect(await page.locator('.app-header').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.getByLabel('Project name', { exact: true }).fill('');
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
  });
  await page.getByRole('button', { name: 'Delete project', exact: true }).click();
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Delete project', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.demo.currentProject())).not.toBeNull();
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
  });
  await page.getByRole('button', { name: 'Delete project', exact: true }).click();
  await expect(page.locator('.welcome')).toBeVisible();
  expect(await page.evaluate(() => window.demo.currentProject())).toBeNull();
  await app.close();
  await launchApp();
  await expect(page.locator('.welcome')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete project', exact: true })).toBeDisabled();
});
test('deleting a saved project uses the Recycle Bin and preserves edits when recycling fails', async () => {
  await importPlaybackVideo();
  const recording = path.join(process.cwd(), 'tests', 'e2e', 'playback.webm');
  const original = await fs.readFile(recording);
  const file = path.join(root, 'delete-me.demosim');
  await saveTo(file);
  const saved = await fs.readFile(file);
  await page.getByLabel('Project name', { exact: true }).fill('Unsaved project edits');
  await app.evaluate(({ dialog, shell }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
    shell.trashItem = async () => { throw new Error('Recycle Bin is unavailable.'); };
  });
  await page.getByRole('button', { name: 'Delete project', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Recycle Bin is unavailable.');
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('Unsaved project edits');
  expect((await page.evaluate(() => window.demo.currentProject()))!.filePath).toBe(file);
  expect(await fs.readFile(file)).toEqual(saved);
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await app.evaluate(({ shell }) => {
    shell.trashItem = async file => {
      (globalThis as typeof globalThis & { trashedProject?: string }).trashedProject = file;
    };
  });
  await page.getByRole('button', { name: 'Delete project', exact: true }).click();
  await expect(page.locator('.welcome')).toBeVisible();
  expect(await app.evaluate(() => (globalThis as typeof globalThis & { trashedProject?: string }).trashedProject)).toBe(file);
  expect(await fs.readFile(recording)).toEqual(original);
});
test('deleting a recovered project preserves other projects, their edits, shared media, and saved files', async () => {
  const source = await Store.open(path.join(root, 'legacy-delete'));
  const media = await source.importMedia(path.join(process.cwd(), 'tests', 'e2e', 'playback.webm'), new AbortController().signal, () => {});
  const video: Video = { id: randomUUID(), name: 'Shared recording', media: media.media, duration: 5, width: 320, height: 180, cues: [] };
  const projects = [
    { id: randomUUID(), name: 'Keep this project', videos: [video.id] },
    { id: randomUUID(), name: 'Delete this project', videos: [video.id] }
  ];
  await source.save({ version: 2, videos: [video], projects });
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, source.path);
  await page.getByRole('button', { name: 'Open a previous-version workspace...', exact: true }).click();
  const file = path.join(root, 'keep.demosim');
  await saveTo(file);
  const saved = await fs.readFile(file);
  await page.getByLabel('Project name', { exact: true }).fill('Edited remaining project');
  await page.getByLabel('Recovered project', { exact: true }).selectOption(projects[1].id);
  await app.evaluate(({ dialog, shell }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false });
    shell.trashItem = async () => { throw new Error('Must not recycle another project file.'); };
  });
  await page.getByRole('button', { name: 'Delete project', exact: true }).click();
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue('Edited remaining project');
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue(video.name);
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  await expect(page.locator('.save-status')).toContainText('Unsaved changes');
  const current = await page.evaluate(() => window.demo.currentProject());
  expect(current!.catalog.projects).toEqual([{ ...projects[0], name: 'Edited remaining project' }]);
  expect(current!.catalog.videos).toEqual([expect.objectContaining({ id: video.id })]);
  expect(await fs.readFile(file)).toEqual(saved);
  expect((await Store.open(source.path)).snapshot().catalog.projects).toEqual(projects);
});
test('saving another recovered project prompts for its own file and cannot overwrite the first', async () => {
  const source = await Store.open(path.join(root, 'legacy'));
  const projects = [
    { id: randomUUID(), name: 'First recovered project', videos: [] },
    { id: randomUUID(), name: 'Second recovered project', videos: [] }
  ];
  await source.save({ version: 2, videos: [], projects });
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, source.path);
  await page.getByRole('button', { name: 'Open a previous-version workspace...', exact: true }).click();
  await expect(page.getByLabel('Project name', { exact: true })).toHaveValue(projects[0].name);
  const firstFile = path.join(root, 'first.demosim');
  await saveTo(firstFile);
  const original = createHash('sha256').update(await fs.readFile(firstFile)).digest('hex');
  await page.getByLabel('Recovered project', { exact: true }).selectOption(projects[1].id);
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true, filePath: undefined });
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
  await expect(page.locator('.save-status')).toContainText('Unsaved changes');
  expect(createHash('sha256').update(await fs.readFile(firstFile)).digest('hex')).toBe(original);
  const secondFile = path.join(root, 'second.demosim');
  await saveTo(secondFile);
  expect(createHash('sha256').update(await fs.readFile(firstFile)).digest('hex')).toBe(original);
  const reopened = await Store.open(path.join(root, 'reopened'));
  await reopened.importBundle(secondFile, false, new AbortController().signal, () => {});
  expect(reopened.snapshot().catalog.projects).toEqual([projects[1]]);
});
test('removing an invalid video allows saving while preserving repeated and shared videos', async () => {
  const source = await Store.open(path.join(root, 'workspace'));
  const file = path.join(root, 'source.webm');
  await fs.writeFile(file, 'placeholder media: decoding is not needed for this document test');
  const media = await source.importMedia(file, new AbortController().signal, () => {});
  const video: Video = { id: randomUUID(), name: 'Shared video', media: media.media, duration: 5, width: 320, height: 180, cues: [] };
  const disposable = { ...video, id: randomUUID(), name: 'Disposable video' };
  const projects = [
    { id: randomUUID(), name: 'Active project', videos: [disposable.id, video.id, video.id] },
    { id: randomUUID(), name: 'Other project', videos: [video.id] }
  ];
  await source.save({ version: 2, videos: [disposable, video], projects });
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, source.path);
  await page.getByRole('button', { name: 'Open a previous-version workspace...', exact: true }).click();
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue(disposable.name);
  await page.getByLabel('Video name', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Remove video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(2);
  await page.getByRole('button', { name: 'Remove video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(0);
  await saveTo(path.join(root, 'empty-active.demosim'));
  const current = await page.evaluate(() => window.demo.currentProject());
  expect(current!.catalog.videos).toEqual([expect.objectContaining({ id: video.id })]);
  await page.getByLabel('Recovered project', { exact: true }).selectOption(projects[1].id);
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue(video.name);
});
test('presentation error buttons support native Enter and Space activation', async () => {
  const source = await Store.open(path.join(root, 'broken-media'));
  const file = path.join(root, 'broken.mp4');
  await fs.writeFile(file, 'invalid video');
  const media = await source.importMedia(file, new AbortController().signal, () => {});
  const video: Video = { id: randomUUID(), name: 'Broken recording', media: media.media, duration: 5, width: 320, height: 180, cues: [] };
  await source.save({ version: 2, videos: [video], projects: [{ id: randomUUID(), name: 'Playback error', videos: [video.id] }] });
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, source.path);
  await page.getByRole('button', { name: 'Open a previous-version workspace...', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await configureOptions({ fullscreen: false });
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  await expect(page.getByTestId('stage')).toHaveAttribute('data-state', 'error');
  await page.locator('.stage video').evaluate(element => {
    element.dataset.reloads = '0';
    element.addEventListener('loadstart', () => { element.dataset.reloads = String(Number(element.dataset.reloads) + 1); });
  });
  await page.getByRole('button', { name: 'Restart', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.stage video')).toHaveAttribute('data-reloads', '1');
  await expect(page.getByTestId('stage')).toHaveAttribute('data-state', 'error');
  await page.getByRole('button', { name: 'Return to editor', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('stage')).toHaveCount(0);
});
test('timeline uses normal cursors and seeking recovers after repeated drags and file operations', async () => {
  const source = await Store.open(path.join(root, 'timeline'));
  const file = path.join(root, 'timeline.mp4');
  await fs.writeFile(file, 'placeholder media: decoding is not needed for this pointer test');
  const media = await source.importMedia(file, new AbortController().signal, () => {});
  const video: Video = { id: randomUUID(), name: 'Timeline cursors', media: media.media, duration: 5, width: 320, height: 180, cues: [] };
  await source.save({ version: 2, videos: [video], projects: [{ id: randomUUID(), name: 'Timeline', videos: [video.id] }] });
  await app.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, source.path);
  await page.getByRole('button', { name: 'Open a previous-version workspace...', exact: true }).click();
  const timeline = page.getByTestId('timeline'), playhead = page.getByRole('slider', { name: 'Video position', exact: true });
  const preview = page.locator('.preview');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(timeline).toHaveCSS('cursor', 'default');
  await expect(playhead).toHaveCSS('cursor', 'default');
  const duration = Number(await playhead.getAttribute('aria-valuemax'));
  const timeAt = (fraction: number) => Math.round(duration * fraction * 1000) / 1000;
  const track = (await timeline.boundingBox())!;
  await timeline.evaluate(element => element.addEventListener('pointerdown', event => { element.dataset.pointer = String(event.pointerId); }));
  await page.mouse.click(track.x + track.width * .3, track.y + 30);
  await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(timeAt(.3), 3);
  for (const fraction of [.6, .2, .8, .6]) {
    const marker = (await playhead.boundingBox())!;
    await page.mouse.move(marker.x + marker.width / 2, marker.y + marker.height / 2);
    await page.mouse.down();
    await expect(timeline).toHaveCSS('cursor', 'default');
    await page.mouse.move(track.x + track.width * fraction, track.y + 30, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(timeAt(fraction), 3);
    expect(await timeline.evaluate(element => element.hasPointerCapture(Number(element.dataset.pointer)))).toBe(false);
  }
  await expect(playhead).toHaveCSS('cursor', 'default');
  const moved = (await playhead.boundingBox())!;
  await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2);
  await page.mouse.down();
  await timeline.dispatchEvent('pointercancel', { pointerId: Number(await timeline.getAttribute('data-pointer')) });
  expect(await timeline.evaluate(element => element.hasPointerCapture(Number(element.dataset.pointer)))).toBe(false);
  await page.mouse.up();
  await page.mouse.click(track.x + track.width * .4, track.y + 30);
  await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(timeAt(.4), 3);
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = () => new Promise(resolve => {
      (globalThis as typeof globalThis & { finishSaveDialog?: () => void }).finishSaveDialog = () => resolve({ canceled: true, filePath: undefined });
    });
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(playhead).toHaveAttribute('aria-disabled', 'true');
  await page.mouse.dblclick(track.x + track.width * .7, track.y + 30);
  await expect(page.locator('.pause-marker')).toHaveCount(0);
  await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(timeAt(.4), 3);
  await app.evaluate(() => {
    const pending = globalThis as typeof globalThis & { finishSaveDialog?: () => void };
    pending.finishSaveDialog!(); delete pending.finishSaveDialog;
  });
  await expect(playhead).toHaveAttribute('aria-disabled', 'false');
  await page.mouse.click(track.x + track.width * .7, track.y + 30);
  await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(timeAt(.7), 3);
});
test('double-clicking the timeline adds and selects pause points without duplicating markers', async () => {
  await importPlaybackVideo();
  const timeline = page.getByTestId('timeline'), track = (await timeline.boundingBox())!;
  const firstX = Math.round(track.x + track.width * .3), secondX = Math.round(track.x + track.width * .6);
  const timeAt = (x: number) => Math.round((x - track.x) / track.width * 5000) / 1000;
  await page.mouse.click(track.x + track.width * .2, track.y + 30);
  await expect(page.locator('.pause-marker')).toHaveCount(0);
  await page.mouse.dblclick(firstX, track.y + 30);
  await expect(page.locator('.pause-marker')).toHaveCount(1);
  await expect(page.getByLabel('Pause time', { exact: true })).toHaveValue(String(timeAt(firstX)));
  await expect(page.locator('.pause-marker')).toHaveClass(/selected/);
  await page.locator('.pause-marker').dblclick();
  await expect(page.locator('.pause-marker')).toHaveCount(1);
  await page.mouse.dblclick(secondX, track.y + 30);
  await expect(page.locator('.pause-marker')).toHaveCount(2);
  await expect(page.getByLabel('Pause time', { exact: true })).toHaveValue(String(timeAt(secondX)));
  await page.mouse.dblclick(secondX, track.y + 30);
  await expect(page.locator('.pause-marker')).toHaveCount(2);
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await saveTo(path.join(root, 'double-click.demosim'));
  const current = await page.evaluate(() => window.demo.currentProject());
  expect(current!.catalog.videos[0].cues.map(cue => cue.time)).toEqual([timeAt(firstX), timeAt(secondX)]);
});
test('presentation keeps the cursor hidden over video even while paused or a panel is open', async () => {
  await importPlaybackVideo();
  const preview = page.locator('.preview');
  await preview.evaluate((video: HTMLVideoElement) => { video.currentTime = 2; });
  await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(2);
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await configureOptions({ fullscreen: false });
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const stage = page.getByTestId('stage'), video = page.locator('.stage video');
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].focus(); BrowserWindow.getAllWindows()[0].webContents.focus(); });
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  await expect(video).toHaveCSS('cursor', 'none');
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(video).toHaveCSS('cursor', 'none');
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await expect(video).toHaveCSS('cursor', 'none');
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'cue-paused');
  await expect(video).toHaveCSS('cursor', 'none');
  await page.keyboard.press('Control+Space');
  const drawer = page.getByRole('region', { name: 'Playback controls', exact: true });
  await expect(drawer).toHaveCSS('cursor', 'default');
  await expect(drawer.getByRole('slider')).toHaveCSS('cursor', 'default');
  await expect(drawer.getByRole('button', { name: 'Play', exact: true })).toHaveCSS('cursor', 'pointer');
  await expect(video).toHaveCSS('cursor', 'none');
  await page.keyboard.press('Control+Space');
  await page.keyboard.press('Enter');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(video).toHaveCSS('cursor', 'none');
  await page.keyboard.press('Escape');
  await expect(page.locator('.preview')).toHaveCSS('cursor', 'auto');
});
test('presenter notes toggle beside the video, stay separate across videos, and are hidden by default in presentation', async () => {
  await importPlaybackVideo();
  const toggle = page.getByRole('button', { name: 'Presenter notes', exact: true });
  const notes = page.getByRole('textbox', { name: 'Presenter notes', exact: true });
  const firstNotes = 'Opening talking points\nExplain the architecture.';
  const secondNotes = 'Different video, different talking points.';
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(notes).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await notes.fill(firstNotes);
  await page.getByRole('button', { name: 'Close presenter notes', exact: true }).click();
  await expect(notes).toHaveCount(0);
  await toggle.click();
  await expect(notes).toHaveValue(firstNotes);
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await expect(page.getByLabel('Use video default', { exact: true })).toBeChecked();
  for (const [width, height] of [[900, 560], [1280, 760]]) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height), { width, height });
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
    const playButton = (await page.getByRole('button', { name: 'Play this video', exact: true }).boundingBox())!;
    const videoName = (await page.getByLabel('Video name', { exact: true }).boundingBox())!;
    expect(playButton.x + playButton.width).toBeLessThanOrEqual(videoName.x);
    const geometry = await page.evaluate(() => {
      const preview = document.querySelector('.preview-area')!.getBoundingClientRect();
      const panel = document.querySelector('.presenter-notes')!.getBoundingClientRect();
      return {
        beside: panel.left >= preview.right && Math.abs(panel.top - preview.top) < 1,
        clipped: ['.preview-area', '.presenter-notes', '.presenter-notes textarea', '.timeline-panel', '.transport', '.cue-inspector', 'footer'].some(selector => {
          const rect = document.querySelector(selector)!.getBoundingClientRect();
          return rect.bottom > innerHeight + 1 || rect.top < 0 || rect.right > innerWidth + 1 || rect.left < 0 || rect.height <= 0;
        }),
        overflow: document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth
      };
    });
    expect(geometry).toEqual({ beside: true, clipped: false, overflow: false });
  }
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(2);
  await expect(notes).toHaveValue('');
  await notes.fill(secondNotes);
  await page.locator('.video-list li').first().getByRole('button').click();
  await expect(notes).toHaveValue(firstNotes);
  const file = path.join(root, 'video-notes.demosim');
  await saveTo(file);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, file);
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(notes).toHaveValue(firstNotes);
  await page.locator('.video-list li').last().getByRole('button').click();
  await expect(notes).toHaveValue(secondNotes);
  await configureOptions({ fullscreen: false });
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  await expect(page.getByTestId('stage')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByRole('complementary', { name: 'Presenter notes', exact: true })).toHaveCount(0);
  await expect(notes).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(notes).toHaveValue(secondNotes);
});
test('pause notes inherit video defaults, customize on typing, and reset to inherited notes', async () => {
  await importPlaybackVideo();
  for (const time of [1, 2]) {
    await page.locator('.preview').evaluate((video: HTMLVideoElement, time) => { video.currentTime = time; }, time);
    await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  const scope = page.getByLabel('Notes for', { exact: true });
  const notes = page.getByRole('textbox', { name: 'Presenter notes', exact: true });
  const inherit = page.getByLabel('Use video default', { exact: true });
  await scope.selectOption('');
  await notes.fill('Shared talking points.');
  await scope.selectOption({ label: '1. Pause 1' });
  await expect(inherit).toBeChecked();
  await expect(notes).toHaveValue('Shared talking points.');
  await notes.fill('Explain this pause differently.\nKeep this line break.');
  await expect(inherit).not.toBeChecked();
  await expect(page.getByLabel('Pause time', { exact: true })).toHaveValue('1');
  await scope.selectOption('');
  await notes.fill('Updated default talking points.');
  await scope.selectOption({ label: '1. Pause 1' });
  await expect(notes).toHaveValue('Explain this pause differently.\nKeep this line break.');
  await scope.selectOption({ label: '2. Pause 2' });
  await expect(inherit).toBeChecked();
  await expect(notes).toHaveValue('Updated default talking points.');
  await notes.fill('');
  await expect(inherit).not.toBeChecked();
  await inherit.check();
  await expect(notes).toHaveValue('Updated default talking points.');
  const file = path.join(root, 'pause-notes.demosim');
  await saveTo(file);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, file);
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await scope.selectOption({ label: '1. Pause 1' });
  await expect(inherit).not.toBeChecked();
  await expect(notes).toHaveValue('Explain this pause differently.\nKeep this line break.');
  await scope.selectOption({ label: '2. Pause 2' });
  await expect(inherit).toBeChecked();
  await expect(notes).toHaveValue('Updated default talking points.');
});
test('notes follow the latest reached pause when scrubbing backward, forward, and playing the preview', async () => {
  await importPlaybackVideo();
  for (const time of [1, 2]) {
    await page.locator('.preview').evaluate((video: HTMLVideoElement, time) => { video.currentTime = time; }, time);
    await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  const scope = page.getByLabel('Notes for', { exact: true });
  const notes = page.getByRole('textbox', { name: 'Presenter notes', exact: true });
  await scope.selectOption('');
  await notes.fill('Video default notes.');
  const [firstId] = await scope.selectOption({ label: '1. Pause 1' });
  await notes.fill('First pause notes.');
  const [secondId] = await scope.selectOption({ label: '2. Pause 2' });
  await notes.fill('Second pause notes.');
  const track = (await page.getByTestId('timeline').boundingBox())!;
  for (const [fraction, expected, id] of [
    [.1, 'Video default notes.', ''], [.3, 'First pause notes.', firstId],
    [.5, 'Second pause notes.', secondId], [.3, 'First pause notes.', firstId], [.1, 'Video default notes.', '']
  ] as const) {
    await page.mouse.click(track.x + track.width * fraction, track.y + 30);
    await expect(notes).toHaveValue(expected);
    await expect(scope).toHaveValue(id);
  }
  const marker = (await page.getByRole('slider', { name: 'Video position', exact: true }).boundingBox())!;
  await page.mouse.move(marker.x + marker.width / 2, marker.y + marker.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * .3, track.y + 30);
  await expect(notes).toHaveValue('First pause notes.');
  await page.mouse.move(track.x + track.width * .5, track.y + 30);
  await expect(notes).toHaveValue('Second pause notes.');
  await page.mouse.up();
  await page.mouse.click(track.x + track.width * .3, track.y + 30);
  await notes.fill('Edited first pause after scrubbing.');
  await scope.selectOption('');
  await expect(notes).toHaveValue('Video default notes.');
  const playhead = page.getByRole('slider', { name: 'Video position', exact: true });
  await playhead.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(notes).toHaveValue('Edited first pause after scrubbing.');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(notes).toHaveValue('Second pause notes.');
  await page.getByRole('button', { name: 'Previous frame', exact: true }).click();
  await expect(notes).toHaveValue('Edited first pause after scrubbing.');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(notes).toHaveValue('Video default notes.');
  await page.getByRole('button', { name: 'Play preview', exact: true }).click();
  await expect(notes).toHaveValue('Edited first pause after scrubbing.');
  await expect(page.locator('.preview')).toHaveJSProperty('paused', true);
  await page.getByRole('button', { name: 'Play preview', exact: true }).click();
  await expect(notes).toHaveValue('Second pause notes.');
});
test('one main player resizes and controls audience seeking, frame steps, reset, and playback', async () => {
  await importPlaybackVideo();
  await chooseAudienceDisplay();
  const audience = await startAudience();
  let preview = page.locator('.preview-layout');
  let divider = page.getByRole('separator', { name: 'Resize video preview' });
  const live = page.getByLabel('Live audience preview', { exact: true });
  await expect(page.locator('.preview-area').getByLabel('Live audience preview', { exact: true })).toBeVisible();
  await expect(page.locator('.presenter-session')).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(1);
  await expect(page.getByTestId('timeline')).toHaveCount(1);
  await expect(page.locator('.transport')).toHaveCount(1);
  await page.getByRole('button', { name: 'Previous frame', exact: true }).click();
  await expect.poll(() => audience.locator('.stage video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(0, 2);
  await page.getByRole('button', { name: 'Next frame', exact: true }).click();
  await expect.poll(() => audience.locator('.stage video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(1 / 30, 2);
  await page.getByRole('button', { name: 'Previous frame', exact: true }).click();
  await expect.poll(() => live.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(0, 2);
  const timeline = page.getByTestId('timeline');
  const timelineBounds = (await timeline.boundingBox())!;
  await timeline.click({ position: { x: timelineBounds.width * .4, y: 30 } });
  await expect.poll(() => live.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(1.5);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect.poll(() => live.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(0, 2);
  await timeline.click({ position: { x: timelineBounds.width * .4, y: 30 } });
  await expect.poll(() => live.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(1.5);
  const position = await live.evaluate((video: HTMLVideoElement) => video.currentTime);
  const visibleVideoHeight = () => live.evaluate((video: HTMLVideoElement) =>
    Math.min(video.clientHeight, video.clientWidth * video.videoHeight / video.videoWidth));
  await divider.press('Home');
  const initialHeight = (await preview.boundingBox())!.height;
  const initialVideoHeight = await visibleVideoHeight();
  await page.screenshot({ path: test.info().outputPath('preview-before.png') });
  const handle = (await divider.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 160, { steps: 4 });
  await page.mouse.up();
  await expect(divider).not.toBeFocused();
  await page.mouse.move(20, 20);
  await expect(divider).toHaveCSS('outline-style', 'none');
  await expect(divider).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect.poll(async () => (await preview.boundingBox())!.height).toBeCloseTo(initialHeight + 160, 0);
  expect(await visibleVideoHeight()).toBeGreaterThan(initialVideoHeight * 1.3);
  await expect(page.locator('.preview')).toHaveJSProperty('paused', true);
  await expect.poll(() => live.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(position, 2);
  await page.screenshot({ path: test.info().outputPath('preview-enlarged.png') });
  await divider.press('ArrowDown');
  await expect(divider).toBeFocused();
  await expect(divider).toHaveCSS('outline-style', 'solid');
  const rememberedHeight = initialHeight + 176;
  await expect.poll(async () => (await preview.boundingBox())!.height).toBeCloseTo(rememberedHeight, 0);
  await audience.locator('.stage video').evaluate((video: HTMLVideoElement) => { video.playbackRate = .1; });
  await page.getByRole('button', { name: 'Play playback', exact: true }).click();
  await expect(audience.getByTestId('stage')).toHaveAttribute('data-state', 'playing');
  await expect(page.getByRole('slider', { name: 'Video position', exact: true })).toHaveAttribute('aria-valuenow', /[1-9]/);
  await page.getByRole('button', { name: 'Pause playback', exact: true }).click();
  await expect(live).toHaveJSProperty('paused', true);
  await page.getByRole('button', { name: 'Stop presenting', exact: true }).click();
  await expect(live).toHaveCount(0);
  await expect(page.locator('.preview')).toBeVisible();
  await saveTo(path.join(root, 'preview-height.demosim'));
  await app.close();
  await launchApp();
  preview = page.locator('.preview-layout');
  divider = page.getByRole('separator', { name: 'Resize video preview' });
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('playback');
  await expect.poll(async () => (await preview.boundingBox())!.height).toBeCloseTo(rememberedHeight, 0);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 600));
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(600);
  await divider.press('End');
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  const fittedHeight = await page.locator('.preview').evaluate((video: HTMLVideoElement) =>
    Math.min(innerHeight * .8, video.clientWidth * video.videoHeight / video.videoWidth + 2));
  await expect.poll(async () => Math.abs((await preview.boundingBox())!.height - fittedHeight)).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Next frame', exact: true }).click();
  await expect.poll(() => page.locator('.preview').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Add pause point', exact: true })).toBeInViewport();
  await divider.press('Home');
  await expect.poll(async () => (await preview.boundingBox())!.height).toBe(140);
  await divider.dblclick();
  await expect(preview).not.toHaveClass(/resized/);
  expect(await page.evaluate(() => localStorage.getItem('video-preview-height'))).toBeNull();
});
test('preview height is capped to the fitted video after restoring, dragging, and changing available width', async () => {
  await importPlaybackVideo();
  await saveTo(path.join(root, 'preview-height-cap.demosim'));
  await page.evaluate(() => localStorage.setItem('video-preview-height', '10000'));
  await page.reload();
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('playback');
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1000, 900));
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1000);
  const preview = page.locator('.preview-layout');
  const divider = page.getByRole('separator', { name: 'Resize video preview' });
  const excessHeight = () => page.locator('.preview').evaluate((video: HTMLVideoElement) => {
    const height = video.parentElement!.getBoundingClientRect().height;
    const fitted = Math.min(innerHeight * .8, video.clientWidth * video.videoHeight / video.videoWidth + 2);
    return Math.abs(height - fitted);
  });
  await expect.poll(excessHeight).toBeLessThanOrEqual(1);
  await divider.press('Home');
  const handle = (await divider.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 1000, { steps: 4 });
  await page.mouse.up();
  await expect.poll(excessHeight).toBeLessThanOrEqual(1);
  const cappedHeight = (await preview.boundingBox())!.height;
  await divider.press('ArrowDown');
  await expect.poll(async () => (await preview.boundingBox())!.height).toBe(cappedHeight);
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  await expect.poll(excessHeight).toBeLessThanOrEqual(1);
  await page.getByRole('separator', { name: 'Resize presenter notes' }).press('End');
  await expect.poll(excessHeight).toBeLessThanOrEqual(1);
  expect((await preview.boundingBox())!.height).toBeLessThan(cappedHeight);
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  await expect.poll(excessHeight).toBeLessThanOrEqual(1);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 600));
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(900);
  await expect.poll(excessHeight).toBeLessThanOrEqual(1);
});
test('notes keep fixed spacing, resize within bounds, and remember width across application runs', async () => {
  await importPlaybackVideo();
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  const scope = page.getByLabel('Notes for', { exact: true });
  const notes = page.getByRole('textbox', { name: 'Presenter notes', exact: true });
  const pauseTop = (await notes.boundingBox())!.y;
  await scope.selectOption('');
  expect((await notes.boundingBox())!.y).toBe(pauseTop);
  const panel = page.getByRole('complementary', { name: 'Presenter notes', exact: true });
  const divider = page.getByRole('separator', { name: 'Resize presenter notes' });
  const originalWidth = (await panel.boundingBox())!.width;
  const handle = (await divider.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 - 96, handle.y + handle.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await panel.boundingBox())!.width).toBe(originalWidth + 96);
  await divider.press('ArrowLeft');
  const rememberedWidth = originalWidth + 112;
  await expect.poll(async () => (await panel.boundingBox())!.width).toBe(rememberedWidth);
  const file = path.join(root, 'notes-width.demosim');
  await saveTo(file);
  await app.close();
  await launchApp();
  await expect(page.getByLabel('Video name', { exact: true })).toHaveValue('playback');
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  const reopened = page.getByRole('complementary', { name: 'Presenter notes', exact: true });
  await expect.poll(async () => (await reopened.boundingBox())!.width).toBe(rememberedWidth);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 560));
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(900);
  const reopenedDivider = page.getByRole('separator', { name: 'Resize presenter notes' });
  await reopenedDivider.press('End');
  const geometry = await page.evaluate(() => ({
    preview: document.querySelector('.preview-area')!.getBoundingClientRect().width,
    panelRight: document.querySelector('.presenter-notes')!.getBoundingClientRect().right,
    overflow: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight
  }));
  expect(geometry.preview).toBeGreaterThanOrEqual(160);
  expect(geometry.panelRight).toBeLessThanOrEqual(900);
  expect(geometry.overflow).toBe(false);
  await reopenedDivider.press('Home');
  await expect.poll(async () => (await reopened.boundingBox())!.width).toBe(220);
});
test('pause/end indicator setting persists and disables cue and end markers', async () => {
  await importPlaybackVideo();
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 1; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await saveTo(path.join(root, 'indicator-setting.demosim'));
  const option = () => page.evaluate(async () => (await window.demo.getOptions())!.pauseIndicatorEnabled);
  expect(await option()).toBe(true);
  await configureOptions({ pauseIndicatorEnabled: false });
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await app.close();
  await launchApp();
  expect(await option()).toBe(false);
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const stage = page.getByTestId('stage');
  const video = page.locator('.stage video');
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await focusSpeaker();
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'cue-paused');
  await expect(stage.locator('.playback-indicator')).toHaveCount(0);
  await page.keyboard.press('Space');
  await video.evaluate((element: HTMLVideoElement) => { element.currentTime = element.duration; });
  await expect(stage).toHaveAttribute('data-state', 'playlist-ended');
  await expect(stage.locator('.playback-indicator')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await configureOptions({ pauseIndicatorEnabled: true });
  await app.close();
  await launchApp();
  expect(await option()).toBe(true);
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  await expect(page.getByTestId('stage')).toHaveAttribute('data-state', 'ready');
  await focusSpeaker();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('stage')).toHaveAttribute('data-state', 'cue-paused');
  await expect(page.locator('.playback-indicator')).toHaveCSS('background-color', 'rgb(255, 165, 0)');
  await page.keyboard.press('Escape');
});
for (const fullscreen of [false, true]) {
test(`playback drawer pauses, seeks, navigates pauses, resumes, and restarts the final video (fullscreen: ${fullscreen})`, async () => {
  test.skip(hostedMacFullscreenHover(fullscreen), 'Real cursor replay breaks synthetic hover in fullscreen on hosted macOS runners.');
  await importPlaybackVideo();
  expect(await page.evaluate(async () => (await window.demo.getOptions())!.pauseIndicatorEnabled)).toBe(true);
  for (const time of [1, 3]) {
    await page.locator('.preview').evaluate((video: HTMLVideoElement, time) => { video.currentTime = time; }, time);
    await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  }
  await configureOptions({ fullscreen });
  if (!fullscreen) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 560));
  const playedColor = await page.locator('.timeline-fill').evaluate(element => getComputedStyle(element).backgroundColor);
  const editorRail = await page.locator('.timeline-rail').evaluate(element => {
    const style = getComputedStyle(element);
    return { color: style.backgroundColor, height: style.height };
  });
  const editorMarker = page.locator('.pause-marker').first();
  const markerStyle = await editorMarker.evaluate(element => {
    const style = getComputedStyle(element);
    return { color: style.backgroundColor, text: style.color, height: style.height };
  });
  await editorMarker.hover();
  const markerHoverColor = await editorMarker.evaluate(element => getComputedStyle(element).backgroundColor);
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const stage = page.getByTestId('stage');
  const video = page.locator('.stage video');
  const drawer = page.getByRole('region', { name: 'Playback controls', exact: true });
  const indicator = stage.locator('.playback-indicator');
  const indicatorPixel = async () => {
    const bounds = (await indicator.boundingBox())!;
    const png = await page.screenshot({ clip: { x: bounds.x + bounds.width - 4, y: bounds.y + bounds.height - 4, width: 1, height: 1 }, scale: 'css' });
    return app.evaluate(({ nativeImage }, png) =>
      [...nativeImage.createFromBuffer(Buffer.from(png, 'base64')).toBitmap().subarray(0, 3)].reverse(), png.toString('base64'));
  };
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await expect(video).toHaveCSS('clip-path', 'none');
  await expect(indicator).toHaveCount(0);
  await expect(drawer).toHaveCount(0);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].focus(); BrowserWindow.getAllWindows()[0].webContents.focus(); });
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await page.keyboard.press('Control+Space');
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await expect(video).toHaveCSS('clip-path', 'none');
  await expect(indicator).toHaveCount(0);
  await expect(drawer).toBeVisible();
  await expect.poll(() => drawer.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return {
      onscreen: bounds.top >= 0 && bounds.bottom <= innerHeight + 1,
      narrow: bounds.height < 130, fillsWidth: Math.abs(bounds.width - innerWidth) < 1
    };
  })).toEqual({ onscreen: true, narrow: true, fillsWidth: true });
  await expect(video).toHaveJSProperty('paused', true);
  await expect(video).toHaveCSS('cursor', 'none');
  await expect(drawer).toHaveCSS('cursor', 'default');
  for (const name of ['Start of video', 'Previous pause', 'Play']) {
    const button = drawer.getByRole('button', { name, exact: true });
    await expect(button).toHaveText('');
    await expect(button).toHaveAttribute('title', name);
    await expect(button.locator('svg')).toBeVisible();
  }
  await expect(drawer.getByRole('button', { name: /^Seek to pause / })).toHaveCount(2);
  await expect(drawer.locator('.timeline-rail')).toHaveCSS('background-color', editorRail.color);
  await expect(drawer.locator('.timeline-rail')).toHaveCSS('height', editorRail.height);
  const railContrast = await drawer.locator('.timeline-rail').evaluate(element => {
    const luminance = (color: string) => {
      const [r, g, b] = color.match(/[\d.]+/g)!.slice(0, 3).map(value => {
        const channel = Number(value) / 255;
        return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
      });
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const rail = luminance(getComputedStyle(element).backgroundColor);
    const background = luminance(getComputedStyle(element.closest('.playback-controls')!).backgroundColor);
    return (Math.max(rail, background) + .05) / (Math.min(rail, background) + .05);
  });
  expect(railContrast).toBeGreaterThanOrEqual(3);
  const playbackMarker = drawer.locator('.playback-cue').first();
  await expect(playbackMarker).toHaveCSS('background-color', markerStyle.color);
  await expect(playbackMarker).toHaveCSS('color', markerStyle.text);
  await expect(playbackMarker).toHaveCSS('height', markerStyle.height);
  await playbackMarker.hover();
  await expect(playbackMarker).toHaveCSS('background-color', markerHoverColor);
  const slider = drawer.getByRole('slider', { name: 'Playback position', exact: true });
  const fill = drawer.locator('.timeline-fill');
  await expect(fill).toHaveCSS('background-color', playedColor);
  const expectPlayedTrack = () => expect.poll(() => fill.evaluate(element => {
    const rail = element.parentElement!.querySelector('.timeline-rail')!;
    const input = element.parentElement!.querySelector('input')!;
    return Math.abs(element.getBoundingClientRect().width - rail.getBoundingClientRect().width * Number(input.value) / Number(input.max));
  })).toBeLessThan(1);
  await expectPlayedTrack();
  await drawer.getByRole('button', { name: 'Seek to pause 2: Pause 2', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await expect(video).toHaveJSProperty('currentTime', 3);
  await expectPlayedTrack();
  await drawer.getByRole('button', { name: 'Previous pause', exact: true }).click();
  await expect(video).toHaveJSProperty('currentTime', 1);
  await expectPlayedTrack();
  await drawer.getByRole('button', { name: 'Previous pause', exact: true }).click();
  await expect(video).toHaveJSProperty('currentTime', 0);
  await expectPlayedTrack();
  const track = (await slider.boundingBox())!;
  await page.mouse.move(track.x + track.width * .1, track.y + track.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(2);
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeLessThan(3);
  await expectPlayedTrack();
  await drawer.getByRole('button', { name: 'Previous pause', exact: true }).click();
  await expect(video).toHaveJSProperty('currentTime', 1);
  await drawer.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(drawer).toHaveCount(0);
  await page.keyboard.press('Control+Space');
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await page.keyboard.press('Control+Space');
  await expect(drawer).toHaveCount(0);
  await expect(video).toHaveJSProperty('paused', true);
  await page.keyboard.press('Control+Space');
  await drawer.getByRole('button', { name: 'Start of video', exact: true }).click();
  await page.keyboard.press('Space');
  await expect(drawer).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-state', 'cue-paused');
  await expect(video).toHaveCSS('clip-path', 'none');
  await expect(indicator).toHaveCSS('background-color', 'rgb(255, 165, 0)');
  await expect(indicator).toHaveCSS('clip-path', 'polygon(100% 0px, 100% 100%, 0px 100%)');
  expect(await indicatorPixel()).toEqual([255, 165, 0]);
  expect(await indicator.evaluate(element => {
    const bounds = element.getBoundingClientRect(), stage = element.parentElement!.getBoundingClientRect();
    const right = stage.right - bounds.right, bottom = stage.bottom - bounds.bottom;
    return { small: bounds.width <= 40 && bounds.height <= 40, fillsCorner: Math.abs(right) < .01 && Math.abs(bottom) < .01 };
  })).toEqual({ small: true, fillsCorner: true });
  expect(await stage.evaluate(element => {
    const stage = element.getBoundingClientRect(), video = element.querySelector('video')!.getBoundingClientRect();
    return { width: video.width - stage.width, height: video.height - stage.height };
  })).toEqual({ width: 0, height: 0 });
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => Math.abs(element.currentTime - 1))).toBeLessThan(.001);
  const triangle = (await indicator.boundingBox())!;
  await page.mouse.click(triangle.x + triangle.width - 4, triangle.y + triangle.height - 4);
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(video).toHaveCSS('clip-path', 'none');
  await expect(indicator).toHaveCount(0);
  await page.keyboard.press('Control+Space');
  await drawer.getByRole('button', { name: 'Seek to pause 2: Pause 2', exact: true }).click();
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playlist-ended');
  await expect(video).toHaveCSS('clip-path', 'none');
  await expect(indicator).toHaveCSS('background-color', 'rgb(255, 0, 0)');
  expect(await indicatorPixel()).toEqual([255, 0, 0]);
  await page.keyboard.press('Control+Space');
  await expectPlayedTrack();
  await drawer.getByRole('button', { name: 'Start of video', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await expect(indicator).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-index', '0');
  await expect(video).toHaveJSProperty('currentTime', 0);
  await drawer.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(video).toHaveCSS('clip-path', 'none');
  await expect(drawer).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(stage).toHaveCount(0);
});
}
for (const { external, input } of [
  { external: false, input: 'space' },
  { external: false, input: 'enter' },
  { external: false, input: 'click' },
  { external: true, input: 'space' }
]) {
test(`final media update cannot rewind to an unconsumed cue and advances to the next video (external: ${external}, resume: ${input})`, async () => {
  await importPlaybackVideo();
  await page.locator('.preview').evaluate((video: HTMLVideoElement) => { video.currentTime = 4; });
  await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(2);
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  const secondMedia = await page.locator('.preview').getAttribute('src');
  let playback = page;
  if (external) {
    await chooseAudienceDisplay();
    playback = await startAudience();
  } else {
    await page.getByRole('button', { name: 'Play project', exact: true }).click();
    await focusSpeaker();
  }
  const stage = playback.getByTestId('stage');
  const video = playback.locator('.stage video');
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await video.evaluate((element: HTMLVideoElement) => { element.playbackRate = .1; });
  if (external) await page.getByRole('button', { name: 'Play playback', exact: true }).click();
  else await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await video.evaluate((element: HTMLVideoElement) => {
    element.currentTime = element.duration;
    element.dispatchEvent(new Event('timeupdate'));
  });
  await expect(stage).toHaveAttribute('data-state', 'item-ended');
  await expect(video).toHaveCSS('clip-path', 'none');
  if (external) await expect(stage.locator('.playback-indicator')).toHaveCount(0);
  else await expect(stage.locator('.playback-indicator')).toHaveCSS('background-color', 'rgb(255, 0, 0)');
  await expect(video).toHaveJSProperty('ended', true);
  expect(await video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBe(5);
  await video.evaluate((element: HTMLVideoElement) => { element.dispatchEvent(new Event('timeupdate')); });
  await expect(stage).toHaveAttribute('data-index', '0');
  await expect(stage).toHaveAttribute('data-state', 'item-ended');
  if (external) await page.getByRole('button', { name: 'Next video', exact: true }).click();
  else if (input === 'click') await video.click();
  else await page.keyboard.press(input === 'enter' ? 'Enter' : 'Space');
  await expect(stage).toHaveAttribute('data-index', '1');
  await expect(stage).toHaveAttribute('data-state', input === 'click' ? 'ready' : 'playing');
  await expect(video).toHaveCSS('clip-path', 'none');
  await expect(stage.locator('.playback-indicator')).toHaveCount(0);
  await expect(video).toHaveJSProperty('paused', input === 'click');
  expect((await video.getAttribute('src'))!.split('?')[0]).toBe(secondMedia);
  if (input === 'click') {
    await expect(video).toHaveJSProperty('currentTime', 0);
    await expect(stage.locator('.cover')).toHaveCount(0);
    await video.click();
    await expect(stage).toHaveAttribute('data-state', 'playing');
    await expect(stage).toHaveAttribute('data-index', '1');
    await expect(video).toHaveJSProperty('paused', false);
  }
});
}
test('two-video playback advances without restarting and edge hover recovers after focus returns', async () => {
  await importPlaybackVideo();
  const firstSource = await page.locator('.preview').getAttribute('src');
  await page.getByRole('button', { name: 'Add video', exact: true }).click();
  await expect(page.locator('.video-list li')).toHaveCount(2);
  await expect(page.locator('.preview')).toHaveJSProperty('readyState', 4);
  const secondSource = await page.locator('.preview').getAttribute('src');
  expect(secondSource).not.toBe(firstSource);
  await page.getByRole('button', { name: 'Play project', exact: true }).click();
  const stage = page.getByTestId('stage');
  const video = page.locator('.stage video');
  const drawer = page.getByRole('region', { name: 'Playback controls', exact: true });
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await expect(video).toHaveAttribute('src', firstSource!);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].focus(); BrowserWindow.getAllWindows()[0].webContents.focus(); });
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await video.evaluate((element: HTMLVideoElement) => { element.playbackRate = 8; });
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'item-ended');
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.mouse.move(width / 2, height - 2);
  await page.clock.runFor(250);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.clock.runFor(1000);
  await expect(drawer).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.clock.runFor(499);
  await expect(drawer).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Next video', exact: true })).toBeEnabled();
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-index', '1');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(video).toHaveAttribute('src', secondSource!);
  await expect(video).toHaveJSProperty('paused', false);
  await expect(stage).toHaveAttribute('data-state', 'playlist-ended');
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-index', '1');
  await expect(video).toHaveAttribute('src', secondSource!);
  await expect(video).toHaveJSProperty('paused', true);
});
for (const fullscreen of [false, true]) {
test(`presentation edge dwell opens panels after half a second and dismisses without resuming (fullscreen: ${fullscreen})`, async () => {
  test.skip(hostedMacFullscreenHover(fullscreen), 'Real cursor replay breaks synthetic hover in fullscreen on hosted macOS runners.');
  await importPlaybackVideo();
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  await page.getByRole('textbox', { name: 'Presenter notes', exact: true }).fill('Default presentation talking points.');
  await configureOptions({ fullscreen });
  if (!fullscreen) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 560));
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const stage = page.getByTestId('stage');
  const video = page.locator('.stage video');
  const drawer = page.getByRole('region', { name: 'Playback controls', exact: true });
  const notes = page.getByRole('complementary', { name: 'Presenter notes', exact: true });
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].focus(); BrowserWindow.getAllWindows()[0].webContents.focus(); });
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.mouse.move(width / 2, height / 2);
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await page.mouse.move(width / 2, height - 2);
  await page.clock.runFor(250);
  await page.mouse.move(width / 2, height / 2);
  await page.clock.runFor(1000);
  await expect(drawer).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await page.mouse.move(width / 2, height - 2);
  await page.clock.runFor(499);
  await expect(drawer).toHaveCount(0);
  await page.mouse.move(width / 2 + 20, height - 2);
  await page.clock.runFor(1);
  await expect(drawer).toBeVisible();
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await expect(video).toHaveJSProperty('paused', true);
  await expect(video).toHaveCSS('cursor', 'none');
  await expect(drawer).toHaveCSS('cursor', 'default');
  await page.mouse.move(width / 2, height - 45);
  await page.clock.runFor(1200);
  await expect(drawer).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.clock.runFor(1200);
  await expect(drawer).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(drawer).toBeVisible();
  await page.mouse.move(width / 2, height / 2);
  await expect(drawer).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-state', 'manually-paused');
  await page.mouse.move(width - 2, height / 2);
  await page.clock.runFor(499);
  await expect(notes).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(notes).toBeVisible();
  await expect(notes).toHaveCSS('cursor', 'default');
  await expect(video).toHaveCSS('cursor', 'none');
  await expect(notes.getByText('Video default', { exact: true })).toBeVisible();
  await expect(notes.getByText('Default presentation talking points.', { exact: true })).toBeVisible();
  await expect.poll(() => notes.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= innerHeight + 1 && bounds.right <= innerWidth + 1 && Math.abs(bounds.width - 260) < 1;
  })).toBe(true);
  await page.mouse.move(width - 40, height / 2);
  await expect(notes).toBeVisible();
  await page.mouse.move(width / 2, height / 2);
  await expect(notes).toHaveCount(0);
  await expect(video).toHaveJSProperty('paused', true);
  await page.mouse.move(width - 2, height / 2);
  await page.clock.runFor(500);
  await expect(notes).toBeVisible();
  await page.keyboard.press('Space');
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(notes).toBeVisible();
  await page.clock.runFor(1500);
  await expect(notes).toBeVisible();
  await page.mouse.move(width / 2, height / 2);
  await expect(notes).toHaveCount(0);
  await page.mouse.move(width / 2, height - 2);
  await page.clock.runFor(250);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.clock.runFor(1000);
  await expect(drawer).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-state', 'focus-paused');
  await expect(stage.locator('.playback-indicator')).toHaveCount(0);
  await page.keyboard.press('Escape');
});
}
test('presentation hover notes follow pause overrides, inherited defaults, and blank notes while keyboard controls stay pinned', async () => {
  await importPlaybackVideo();
  for (const time of [1, 2, 3]) {
    await page.locator('.preview').evaluate((video: HTMLVideoElement, time) => { video.currentTime = time; }, time);
    await page.getByRole('button', { name: 'Add pause point', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Presenter notes', exact: true }).click();
  const scope = page.getByLabel('Notes for', { exact: true });
  const editorNotes = page.getByRole('textbox', { name: 'Presenter notes', exact: true });
  await scope.selectOption('');
  await editorNotes.fill('Inherited talking points.');
  await scope.selectOption({ label: '1. Pause 1' });
  await editorNotes.fill('Custom first-pause talking points.');
  await scope.selectOption({ label: '3. Pause 3' });
  await editorNotes.fill('');
  await page.getByRole('separator', { name: 'Resize presenter notes' }).press('ArrowLeft');
  await configureOptions({ fullscreen: false });
  await page.getByRole('button', { name: 'Play this video', exact: true }).click();
  const stage = page.getByTestId('stage');
  const drawer = page.getByRole('region', { name: 'Playback controls', exact: true });
  const notes = page.getByRole('complementary', { name: 'Presenter notes', exact: true });
  await expect(stage).toHaveAttribute('data-state', 'ready');
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].focus(); BrowserWindow.getAllWindows()[0].webContents.focus(); });
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  for (const [index, expected] of [[1, 'Custom first-pause talking points.'], [2, 'Inherited talking points.'], [3, 'No notes for this section.']] as const) {
    await page.keyboard.press('Control+Space');
    await page.mouse.move(width / 2, height / 2);
    await page.clock.runFor(1500);
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: `Seek to pause ${index}: Pause ${index}`, exact: true }).click();
    await expect(stage).toHaveAttribute('data-state', 'manually-paused');
    await page.mouse.move(width - 2, height / 2);
    await page.clock.runFor(1000);
    await expect(notes).toBeVisible();
    await expect(drawer).toHaveCount(0);
    await expect(notes.getByText(`${index}. Pause ${index}`, { exact: true })).toBeVisible();
    await expect(notes.getByText(expected, { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect.poll(async () => (await notes.boundingBox())!.width).toBe(276);
    if (index < 3) {
      await notes.getByRole('button', { name: 'Close presenter notes', exact: true }).click();
      await expect(notes).toHaveCount(0);
      await expect(stage).toHaveAttribute('data-state', 'manually-paused');
    }
  }
  await notes.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(stage).toHaveAttribute('data-state', 'playing');
  await expect(notes).toBeVisible();
  await page.mouse.move(width / 2, height / 2);
  await expect(notes).toHaveCount(0);
  await page.keyboard.press('Escape');
});
