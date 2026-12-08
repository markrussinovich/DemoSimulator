import { describe, expect, it } from 'vitest';
import { powerPointWindows, readPowerPointWindows, slideDemo, PowerPointSlideTrigger,
  watchPowerPointSlides, type PowerPointSlideSnapshot, type PowerPointWindow } from '../src/main/powerpoint';

describe('PowerPoint visible slide triggers', () => {
  const videos = [{ id: 'aci', name: 'ACI' }, { id: 'blob', name: 'Blob rdma' }];
  const frame = (slideId: number, texts: string[], available = true): PowerPointSlideSnapshot =>
    ({ available, windows: [], slides: [{ key: 'a'.repeat(64), slideId, texts }] });
  it('matches a complete visible line, including multiline text and case differences', () => {
    expect(slideDemo(['Title\rDemo: aci\rDetails'], videos)).toBe('aci');
    expect(slideDemo([' Demo: Blob rdma '], videos)).toBe('blob');
    expect(slideDemo(['Mention Demo: ACI here', 'Demo: Unknown'], videos)).toBeNull();
  });
  it('rejects multiple demo lines and duplicate video names without guessing', () => {
    expect(() => slideDemo(['Demo: ACI', 'Demo: Blob rdma'], videos)).toThrow('multiple videos');
    expect(() => slideDemo(['Demo: ACI'], [...videos, { id: 'another', name: 'aci' }])).toThrow('multiple videos');
  });
  it('fires once on entering a slide, not on arming, polling, or temporary COM unavailability', () => {
    const gate = new PowerPointSlideTrigger();
    expect(gate.update(frame(1, ['Demo: ACI']), videos)).toBeNull();
    expect(gate.update(frame(2, ['Demo: Blob rdma']), videos)).toEqual({ videoId: 'blob', key: 'a'.repeat(64), slideId: 2 });
    expect(gate.update(frame(2, ['Demo: Blob rdma']), videos)).toBeNull();
    expect(gate.update(frame(0, [], false), videos)).toBeNull();
    expect(gate.update(frame(2, ['Demo: Blob rdma']), videos)).toBeNull();
    expect(gate.update(frame(3, []), videos)).toBeNull();
    expect(gate.update(frame(2, ['Demo: Blob rdma']), videos)).toEqual({ videoId: 'blob', key: 'a'.repeat(64), slideId: 2 });
  });
  it('does not guess between simultaneous requests from multiple slideshow windows', () => {
    const gate = new PowerPointSlideTrigger();
    gate.update({ available: true, windows: [], slides: [] }, videos);
    expect(() => gate.update({ available: true, windows: [], slides: [
      ...frame(1, ['Demo: ACI']).slides,
      { key: 'b'.repeat(64), slideId: 1, texts: ['Demo: Blob rdma'] }
    ] }, videos)).toThrow('Multiple PowerPoint slideshows');
  });
  it.runIf(process.platform === 'win32' || process.platform === 'darwin')('starts and stops the native observer without launching PowerPoint', async () => {
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const snapshot = await new Promise<PowerPointSlideSnapshot>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('PowerPoint observer timed out.')), 10000);
        stop = watchPowerPointSlides(resolve, reject).stop;
      });
      expect(typeof snapshot.available).toBe('boolean');
      expect(Array.isArray(snapshot.slides)).toBe(true);
      expect(Array.isArray(snapshot.windows)).toBe(true);
    } finally { clearTimeout(timer); stop(); }
  }, 12000);
  it.runIf(process.platform === 'win32' || process.platform === 'darwin')('native observer acknowledges an advance for an unrelated slideshow without advancing it', async () => {
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await new Promise<string>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('PowerPoint advance acknowledgement timed out.')), 10000);
        const observer = watchPowerPointSlides(() => {}, reject, result => resolve(result.advance));
        stop = observer.stop;
        observer.advance({ key: '0'.repeat(64), slideId: 1 });
      });
      expect(result).toBe('skipped');
    } finally { clearTimeout(timer); stop(); }
  }, 12000);
});
const slideshow: PowerPointWindow = {
  handle: '111', pid: 42, className: 'screenClass', foreground: false,
  bounds: { x: 1920, y: 0, width: 1920, height: 1080 }
};
const presenter: PowerPointWindow = { ...slideshow, handle: '222', className: 'PodiumParent', foreground: true };
describe('PowerPoint windows', () => {
  it('pairs the slideshow with its own Presenter View rather than another PowerPoint process', () => {
    expect(powerPointWindows([slideshow, { ...presenter, pid: 43 }, presenter])).toEqual({ slideshow, presenter });
  });
  it('does not guess when multiple slideshows are open', () => {
    expect(powerPointWindows([slideshow, { ...slideshow, handle: '333', pid: 43 }])).toBeNull();
    expect(powerPointWindows([presenter])).toBeNull();
  });
  it('uses the foreground slideshow when multiple slideshows are open', () => {
    const selected = { ...slideshow, foreground: true };
    expect(powerPointWindows([selected, { ...slideshow, handle: '333', pid: 43 }, presenter])).toEqual({ slideshow: selected, presenter });
  });
  it.runIf(process.platform === 'win32')('compiles and executes the native Windows window probe', async () => {
    const windows = await readPowerPointWindows();
    expect(Array.isArray(windows)).toBe(true);
    expect(windows.every(window => ['screenClass', 'PodiumParent'].includes(window.className))).toBe(true);
  }, 12000);
});
