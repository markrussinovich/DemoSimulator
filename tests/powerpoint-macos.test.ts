import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as childProcess from 'node:child_process';
import * as mac from '../src/main/powerpoint-macos';
import { focusPowerPoint, watchPowerPointSlides } from '../src/main/powerpoint';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

vi.mock('node:child_process', { spy: true });

const platform = process.platform;
const snapshot = { available: true, slides: [], windows: [] };
const target = { key: 'a'.repeat(64), slideId: 257 };
afterEach(() => {
  vi.restoreAllMocks(); vi.useRealTimers();
  Object.defineProperty(process, 'platform', { value: platform });
});
describe('macOS PowerPoint observation', () => {
  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    vi.useFakeTimers();
  });
  it('serializes queries, acknowledges an advance, and aborts in-flight work on disarm', async () => {
    let resolveSnapshot!: (value: unknown) => void;
    const bridge = vi.spyOn(mac, 'runMacPowerPoint')
      .mockImplementationOnce(() => new Promise(resolve => { resolveSnapshot = resolve; }))
      .mockResolvedValue(snapshot);
    const onSnapshot = vi.fn(), onError = vi.fn(), onAdvance = vi.fn();
    const observer = watchPowerPointSlides(onSnapshot, onError, onAdvance);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(bridge).toHaveBeenCalledTimes(1);
    observer.advance(target);
    bridge.mockResolvedValueOnce({ ...target, advance: 'advanced' });
    resolveSnapshot(snapshot);
    await vi.advanceTimersByTimeAsync(0);
    expect(onSnapshot).toHaveBeenCalledWith(snapshot);
    await vi.advanceTimersByTimeAsync(250);
    expect(bridge.mock.calls[1].slice(0, 2)).toEqual(['advance', target]);
    expect(onAdvance).toHaveBeenCalledWith({ ...target, advance: 'advanced' });
    const calls = bridge.mock.calls.length;
    observer.stop();
    expect(bridge.mock.calls[0][2]!.aborted).toBe(true);
    observer.advance(target);
    await vi.advanceTimersByTimeAsync(1000);
    expect(bridge).toHaveBeenCalledTimes(calls);
    expect(onError).not.toHaveBeenCalled();
  });
  it('ignores a late response after disarming', async () => {
    let resolveSnapshot!: (value: unknown) => void;
    vi.spyOn(mac, 'runMacPowerPoint').mockImplementation(() => new Promise(resolve => { resolveSnapshot = resolve; }));
    const onSnapshot = vi.fn(), onError = vi.fn();
    const observer = watchPowerPointSlides(onSnapshot, onError);
    await vi.advanceTimersByTimeAsync(0);
    observer.stop(); resolveSnapshot(snapshot);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
  it('stops with an actionable error when automation is denied', async () => {
    const error = new Error('Enable Automation permission');
    const bridge = vi.spyOn(mac, 'runMacPowerPoint').mockRejectedValue(error);
    const onError = vi.fn();
    watchPowerPointSlides(vi.fn(), onError);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    expect(bridge).toHaveBeenCalledTimes(1);
  });
  it('continues past transient unavailability and rejects malformed native responses', async () => {
    vi.spyOn(mac, 'runMacPowerPoint')
      .mockResolvedValueOnce({ ...snapshot, available: false })
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce({ ...snapshot, windows: [{ handle: '../not-a-window' }] });
    const onSnapshot = vi.fn(), onError = vi.fn();
    watchPowerPointSlides(onSnapshot, onError);
    await vi.advanceTimersByTimeAsync(500);
    expect(onSnapshot.mock.calls.map(([value]) => value.available)).toEqual([false, true]);
    expect(onError).toHaveBeenCalledTimes(1);
  });
  it('passes validated focus identity and cancellation to the native bridge', async () => {
    const bridge = vi.spyOn(mac, 'runMacPowerPoint').mockResolvedValue(true);
    const window = { handle: '123', pid: 42, className: 'screenClass' as const, foreground: false,
      bounds: { x: -1512, y: 0, width: 1512, height: 982 } };
    const controller = new AbortController();
    expect(await focusPowerPoint(window, controller.signal)).toBe(true);
    expect(bridge).toHaveBeenCalledWith('focus', { ...window, ownerPid: process.pid }, controller.signal);
    await expect(focusPowerPoint({ ...window, handle: 'not-a-window' })).rejects.toThrow();
    expect(bridge).toHaveBeenCalledTimes(1);
  });
});
describe('macOS automation transport', () => {
  function respond(error: Error | null, stdout = '', stderr = '') {
    return vi.mocked(childProcess.execFile).mockImplementation((_file, _args, _options, callback) => {
      callback!(error, stdout, stderr);
      return {} as childProcess.ChildProcess;
    });
  }
  it('passes data as arguments rather than executable script text', async () => {
    const exec = respond(null, 'true\n');
    const data = { value: '"; do shell script "unexpected"' }, controller = new AbortController();
    expect(await mac.runMacPowerPoint('focus', data, controller.signal)).toBe(true);
    const [file, args, options] = exec.mock.calls[0];
    expect(file).toBe('/usr/bin/osascript');
    expect(args!.slice(-3)).toEqual(['--', 'focus', JSON.stringify(data)]);
    expect(args![3]).not.toContain(data.value);
    expect(options).toMatchObject({ timeout: 8000, signal: controller.signal });
  });
  it('explains Automation permission failures and rejects invalid output', async () => {
    const exec = respond(new Error('Apple Events denied'), '', 'Not authorized to send Apple events (-1743)');
    await expect(mac.runMacPowerPoint('snapshot')).rejects.toThrow('Privacy & Security > Automation');
    exec.mockRestore(); respond(null, 'not json');
    await expect(mac.runMacPowerPoint('snapshot')).rejects.toThrow('invalid automation response');
  });
  it('treats a disappearing slide as transient and does not report a successful advance', async () => {
    respond(new Error('Object vanished'), '', 'The object does not exist (-1728)');
    expect(await mac.runMacPowerPoint('snapshot')).toEqual({ ...snapshot, available: false });
    expect(await mac.runMacPowerPoint('advance', target)).toEqual({ ...target, advance: 'failed' });
  });
});
describe('native macOS slideshow geometry and text', () => {
  function fixture() {
    const bounds = { x: -1280, y: 0, width: 1280, height: 800 };
    const nativeWindow = (id: number, x: number, width: number, height: number) => ({
      kCGWindowNumber: id, kCGWindowOwnerPID: 42, kCGWindowBounds: { X: x, Y: 0, Width: width, Height: height }
    });
    const text = (value: string, visible = true) => ({
      visible: () => visible, hasTextFrame: () => true,
      textFrame: { hasText: () => true, textRange: { content: () => value } },
      shapeType: () => 'shape type text box', hasTable: () => false
    });
    const group = { visible: () => true, hasTextFrame: () => false, hasTable: () => false,
      shapeType: () => 'shape type group', shapes: [text('Demo: grouped')] };
    const table = { visible: () => true, hasTextFrame: () => false, hasTable: () => true,
      shapeType: () => 'shape type table', tableObject: { rows: [{ cells: [{ shape: text('Demo: table') }] }] } };
    const show = {
      bounds: () => bounds, active: () => true, presentation: { fullName: () => '/test/Presentation.pptx' },
      slideshowView: { slideState: () => 'slide show state running',
        slide: { slideID: () => 257, shapes: [text('Demo: hidden', false), group, table] } }
    };
    const ppt = { slideShowWindows: [show], documentWindows: [] as { bounds: () => typeof bounds }[], goToNextSlide: vi.fn() };
    const native = { processIdentifier: 42, activateWithOptions: vi.fn(() => true) };
    const applications = [native];
    const application = vi.fn(() => ppt);
    const foreground = { processIdentifier: 99 };
    const windows = [nativeWindow(111, -1280, 1280, 800), nativeWindow(222, 0, 1920, 1080)];
    const array = <T>(items: T[]) => ({ count: String(items.length), objectAtIndex: (i: number) => items[i] });
    const screens = [{ frame: { origin: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } } },
      { frame: { origin: { x: -1280, y: 280 }, size: { width: 1280, height: 800 } } }];
    const dollar = Object.assign((value: string) => ({ dataUsingEncoding: () => ({ bytes: value, length: value.length }) }), {
      NSUTF8StringEncoding: 4, NSApplicationActivateIgnoringOtherApps: 2,
      NSRunningApplication: { runningApplicationsWithBundleIdentifier: () => array(applications) },
      NSWorkspace: { sharedWorkspace: { frontmostApplication: foreground } },
      NSScreen: { screens: array(screens) },
      CGWindowListCopyWindowInfo: () => windows,
      NSMutableData: { dataWithLength: () => {
        const digest = { bytes: '', mutableBytes: {} as { digest: { bytes: string } }, base64EncodedStringWithOptions: () => ({ js: digest.bytes }) };
        digest.mutableBytes = { digest }; return digest;
      } },
      CC_SHA256: (value: string, _length: number, output: { digest: { bytes: string } }) => {
        output.digest.bytes = createHash('sha256').update(value).digest('base64');
      }
    });
    vi.mocked(childProcess.execFile).mockImplementation((_file, args, _options, callback) => {
      const result = runInNewContext(`${args![3]}\nrun(argv)`, {
        argv: args!.slice(-2), $: dollar, Application: application,
        ObjC: { import: () => {}, bindFunction: () => {}, castRefToObject: (value: unknown) => value, deepUnwrap: (value: unknown) => value }
      });
      callback!(null, result, '');
      return {} as childProcess.ChildProcess;
    });
    return { ppt, native, foreground, show, bounds, windows, nativeWindow, applications, application };
  }
  it.each([
    ['snapshot', snapshot],
    ['advance', { ...target, advance: 'skipped' }],
    ['focus', false]
  ] as const)('handles %s without accessing or launching PowerPoint when it is not running', async (command, expected) => {
    const { applications, application } = fixture();
    applications.length = 0;
    expect(await mac.runMacPowerPoint(command, target)).toEqual(expected);
    expect(application).not.toHaveBeenCalled();
  });
  it('finds grouped/table triggers, ignores hidden shapes, and pairs a separate presenter display in native points', async () => {
    fixture();
    const result = await mac.runMacPowerPoint('snapshot');
    expect(result).toMatchObject({
      available: true, slides: [{ key: createHash('sha256').update('/test/Presentation.pptx').digest('hex'),
        slideId: 257, texts: ['Demo: grouped', 'Demo: table'] }],
      windows: [{ handle: '111', className: 'screenClass', bounds: { x: -1280, y: 0, width: 1280, height: 800 } },
        { handle: '222', className: 'PodiumParent', bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]
    });
  });
  it('does not mistake an ordinary full-screen editing window for Presenter View', async () => {
    const { ppt } = fixture();
    ppt.documentWindows.push({ bounds: () => ({ x: 0, y: 0, width: 1920, height: 1080 }) });
    expect(await mac.runMacPowerPoint('snapshot')).toMatchObject({ windows: [{ handle: '111', className: 'screenClass' }] });
  });
  it('discards mixed slide identity and text when PowerPoint advances during a query', async () => {
    const { show } = fixture();
    show.slideshowView.slide.slideID = vi.fn().mockReturnValueOnce(257).mockReturnValue(258);
    expect(await mac.runMacPowerPoint('snapshot')).toEqual({ available: false, slides: [], windows: [] });
    expect(await mac.runMacPowerPoint('snapshot')).toMatchObject({
      available: true, slides: [{ slideId: 258, texts: ['Demo: grouped', 'Demo: table'] }]
    });
  });
  it('identifies an active windowed slideshow when an editor behind it has identical bounds', async () => {
    const { windows, nativeWindow } = fixture();
    windows.push(nativeWindow(333, -1280, 1280, 800));
    expect(await mac.runMacPowerPoint('snapshot')).toMatchObject({ windows: [
      { handle: '111', className: 'screenClass' }, { handle: '222', className: 'PodiumParent' }
    ] });
  });
  it('returns focus only to a still-existing PowerPoint window while Demo Simulator owns foreground', async () => {
    const { native, foreground } = fixture();
    const target = { handle: '111', pid: 42, ownerPid: 99 };
    expect(await mac.runMacPowerPoint('focus', target)).toBe(true);
    foreground.processIdentifier = 77;
    expect(await mac.runMacPowerPoint('focus', target)).toBe(false);
    foreground.processIdentifier = 99;
    expect(await mac.runMacPowerPoint('focus', { ...target, handle: '999' })).toBe(false);
    expect(native.activateWithOptions).toHaveBeenCalledTimes(1);
  });
  it('advances only a single unchanged trigger slide and never a replacement slideshow', async () => {
    const { ppt, show } = fixture();
    const slide = { key: createHash('sha256').update('/test/Presentation.pptx').digest('hex'), slideId: 257 };
    expect(await mac.runMacPowerPoint('advance', slide)).toMatchObject({ advance: 'advanced' });
    expect(ppt.goToNextSlide).toHaveBeenCalledTimes(1);
    expect(await mac.runMacPowerPoint('advance', { ...slide, slideId: 258 })).toMatchObject({ advance: 'skipped' });
    ppt.slideShowWindows.push(show);
    expect(await mac.runMacPowerPoint('advance', slide)).toMatchObject({ advance: 'skipped' });
    expect(ppt.goToNextSlide).toHaveBeenCalledTimes(1);
  });
});
