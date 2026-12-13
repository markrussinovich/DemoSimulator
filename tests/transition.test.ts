import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { Display } from 'electron';
import { desktopCapturer } from 'electron';
import { captureSlide } from '../src/main/transition';

vi.mock('electron', () => ({ desktopCapturer: { getSources: vi.fn() }, systemPreferences: { getMediaAccessStatus: () => 'granted' } }));
const display = { id: 42, bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 2 } as Display;
const crop = vi.fn(() => ({ toDataURL: () => 'data:image/png;base64,slide' }));
const image = { isEmpty: () => false, getSize: () => ({ width: 3840, height: 2160 }), crop };
describe('PowerPoint transition capture', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.useRealTimers(); });
  it('selects only the slideshow display and crops a windowed reveal in display coordinates', async () => {
    vi.mocked(desktopCapturer.getSources).mockResolvedValue([
      { display_id: '99', thumbnail: { ...image, crop: () => { throw new Error('Wrong display'); } } },
      { display_id: '42', thumbnail: image }
    ] as never);
    expect(await captureSlide(display, { x: -1800, y: 100, width: 900, height: 600 })).toBe('data:image/png;base64,slide');
    expect(crop).toHaveBeenCalledWith({ x: 240, y: 200, width: 1800, height: 1200 });
  });
  it.each(['missing', 'empty'])('falls back without capturing another display when %s', async mode => {
    vi.mocked(desktopCapturer.getSources).mockResolvedValue([
      { display_id: mode === 'missing' ? '99' : '42', thumbnail: { ...image, isEmpty: () => true } }
    ] as never);
    expect(await captureSlide(display, display.bounds)).toBeUndefined();
    expect(crop).not.toHaveBeenCalled();
  });
  it('falls back when capture is denied or fails', async () => {
    vi.mocked(desktopCapturer.getSources).mockRejectedValue(new Error('Permission denied'));
    expect(await captureSlide(display, display.bounds)).toBeUndefined();
  });
  it('does not stretch a partial snapshot when a window spans multiple displays', async () => {
    expect(await captureSlide(display, { x: -2000, y: 0, width: 900, height: 600 })).toBeUndefined();
    expect(desktopCapturer.getSources).not.toHaveBeenCalled();
  });
  it('bounds capture time and ignores a late result', async () => {
    vi.useFakeTimers();
    let finish!: (sources: never) => void;
    vi.mocked(desktopCapturer.getSources).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const result = captureSlide(display, display.bounds);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await result).toBeUndefined();
    finish([{ display_id: '42', thumbnail: image }] as never);
    await Promise.resolve();
    expect(crop).not.toHaveBeenCalled();
  });
});
