import { desktopCapturer, systemPreferences, type Display, type Rectangle } from 'electron';

export async function captureSlide(display: Display, area: Rectangle): Promise<string | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (process.platform === 'darwin' && !['granted', 'not-determined'].includes(systemPreferences.getMediaAccessStatus('screen'))) return;
    if (area.x < display.bounds.x || area.y < display.bounds.y ||
      area.x + area.width > display.bounds.x + display.bounds.width ||
      area.y + area.height > display.bounds.y + display.bounds.height) return;
    const sources = await Promise.race([
      desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.min(3840, Math.round(display.bounds.width * display.scaleFactor)),
          height: Math.min(2160, Math.round(display.bounds.height * display.scaleFactor))
        }
      }),
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Capture timed out.')), 1500); })
    ]);
    const image = sources.find(source => source.display_id === String(display.id))?.thumbnail;
    if (!image || image.isEmpty()) return;
    const size = image.getSize(), x = size.width / display.bounds.width, y = size.height / display.bounds.height;
    const left = Math.max(0, Math.round((area.x - display.bounds.x) * x));
    const top = Math.max(0, Math.round((area.y - display.bounds.y) * y));
    const width = Math.min(size.width - left, Math.round(area.width * x));
    const height = Math.min(size.height - top, Math.round(area.height * y));
    if (width <= 0 || height <= 0) return;
    return image.crop({ x: left, y: top, width, height }).toDataURL();
  } catch { return; }
  finally { clearTimeout(timer); }
}
