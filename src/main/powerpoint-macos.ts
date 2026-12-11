import { execFile } from 'node:child_process';

const bridge = `
ObjC.import('AppKit');
ObjC.import('CoreGraphics');
ObjC.bindFunction('CC_SHA256', ['void *', ['void *', 'unsigned int', 'void *']]);
function identity(value) {
  var data = $(value).dataUsingEncoding($.NSUTF8StringEncoding);
  var digest = $.NSMutableData.dataWithLength(32);
  $.CC_SHA256(data.bytes, data.length, digest.mutableBytes);
  var encoded = digest.base64EncodedStringWithOptions(0).js;
  var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', bits = 0, value = 0, hex = '';
  for (var i = 0; i < encoded.length && encoded[i] !== '='; i++) {
    value = (value << 6) | alphabet.indexOf(encoded[i]); bits += 6;
    if (bits >= 8) { bits -= 8; hex += ('0' + ((value >> bits) & 255).toString(16)).slice(-2); }
  }
  return hex;
}
function sameBounds(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) +
    Math.abs(a.width - b.width) + Math.abs(a.height - b.height) < 16;
}
function visibleText(shapes, lines, depth) {
  if (depth > 8) return;
  for (var i = 0, count = Math.min(shapes.length, 1024); i < count && lines.length < 32; i++) {
    var shape = shapes[i];
    if (!shape.visible()) continue;
    if (shape.hasTextFrame() && shape.textFrame.hasText()) {
      String(shape.textFrame.textRange.content()).split(/[\\r\\n\\v]/).forEach(function(line) {
        line = line.trim();
        if (lines.length < 32 && line.length <= 256 && /^Demo:/i.test(line)) lines.push(line);
      });
    }
    if (shape.shapeType() === 'shape type group') visibleText(shape.shapes, lines, depth + 1);
    if (shape.hasTable()) {
      var rows = shape.tableObject.rows;
      for (var row = 0; row < Math.min(rows.length, 100) && lines.length < 32; row++) {
        var cells = rows[row].cells;
        for (var column = 0; column < Math.min(cells.length, 100) && lines.length < 32; column++) {
          visibleText([cells[column].shape], lines, depth + 1);
        }
      }
    }
  }
}
function run(argv) {
  var command = argv[0], target = JSON.parse(argv[1]);
  var apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('com.microsoft.Powerpoint');
  if (apps.count < 1) return JSON.stringify(command === 'snapshot' ? { available: true, slides: [], windows: [] } :
    command === 'focus' ? false : { key: target.key, slideId: target.slideId, advance: 'skipped' });
  var nativeApp = apps.objectAtIndex(0), pid = nativeApp.processIdentifier;
  var raw = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0))) || [];
  var nativeWindows = raw.filter(function(w) {
    return w.kCGWindowOwnerPID === pid && w.kCGWindowBounds.Width > 0 && w.kCGWindowBounds.Height > 0;
  }).map(function(w) {
    var b = w.kCGWindowBounds;
    return { handle: String(w.kCGWindowNumber), pid: pid, className: 'screenClass',
      foreground: $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier === pid,
      bounds: { x: Math.round(b.X), y: Math.round(b.Y), width: Math.round(b.Width), height: Math.round(b.Height) } };
  });
  if (command === 'focus') {
    var foreground = $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
    if (foreground !== target.ownerPid || pid !== target.pid ||
        !nativeWindows.some(function(w) { return w.handle === target.handle; })) return 'false';
    return JSON.stringify(Boolean(nativeApp.activateWithOptions($.NSApplicationActivateIgnoringOtherApps)));
  }
  var ppt = Application('com.microsoft.Powerpoint'), slides = [], windows = [], matching = [];
  for (var i = 0, count = Math.min(ppt.slideShowWindows.length, 16); i < count; i++) {
    var show = ppt.slideShowWindows[i], view = show.slideshowView;
    if (view.slideState() === 'slide show state done') continue;
    var key = identity(String(show.presentation.fullName())), slideId = view.slide.slideID();
    if (command === 'advance') {
      if (key === target.key && slideId === target.slideId) matching.push(view);
      continue;
    }
    var lines = [];
    visibleText(view.slide.shapes, lines, 0);
    // Apple Events resolve the current-slide specifier separately for each property.
    if (view.slide.slideID() !== slideId) return JSON.stringify({ available: false, slides: [], windows: [] });
    slides.push({ key: key, slideId: slideId, texts: lines });
    var bounds = show.bounds();
    var window = nativeWindows.filter(function(w) { return sameBounds(w.bounds, bounds); });
    // A zoomed editor can have identical bounds; CoreGraphics lists the active show's window first.
    if (window.length > 1 && show.active()) window = [window[0]];
    if (window.length === 1) windows.push(window[0]);
  }
  if (command === 'advance') {
    if (matching.length !== 1) return JSON.stringify({ key: target.key, slideId: target.slideId, advance: 'skipped' });
    ppt.goToNextSlide(matching[0]);
    return JSON.stringify({ key: target.key, slideId: target.slideId, advance: 'advanced' });
  }
  if (windows.length === 1) {
    var documents = [];
    for (var i = 0, count = Math.min(ppt.documentWindows.length, 100); i < count; i++) {
      documents.push(ppt.documentWindows[i].bounds());
    }
    var screens = $.NSScreen.screens, mainTop = screens.objectAtIndex(0).frame.size.height;
    var presenters = nativeWindows.filter(function(w) {
      if (windows.some(function(s) { return s.handle === w.handle; }) ||
          documents.some(function(d) { return sameBounds(d, w.bounds); })) return false;
      for (var i = 0; i < screens.count; i++) {
        var f = screens.objectAtIndex(i).frame;
        var b = { x: f.origin.x, y: mainTop - f.origin.y - f.size.height, width: f.size.width, height: f.size.height };
        var slide = windows[0].bounds;
        if (slide.x + slide.width / 2 >= b.x && slide.x + slide.width / 2 < b.x + b.width &&
            slide.y + slide.height / 2 >= b.y && slide.y + slide.height / 2 < b.y + b.height) continue;
        if (Math.abs(w.bounds.x - b.x) < 16 && Math.abs(w.bounds.y - b.y) < 40 &&
            w.bounds.width >= b.width * .9 && w.bounds.height >= b.height * .9) return true;
      }
      return false;
    });
    if (presenters.length === 1) { presenters[0].className = 'PodiumParent'; windows.push(presenters[0]); }
  }
  return JSON.stringify({ available: true, slides: slides, windows: windows });
}
`;

export async function runMacPowerPoint(command: 'snapshot' | 'advance' | 'focus', target: object = {}, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', bridge, '--', command, JSON.stringify(target)],
      { timeout: 8000, maxBuffer: 256 * 1024, encoding: 'utf8', signal }, (error, stdout, stderr) => {
        if (error) {
          const denied = /-1743|not authorized|not permitted/i.test(stderr);
          if (!denied && /-1712|-1728|-600\b/.test(stderr)) {
            if (command === 'snapshot') { resolve({ available: false, slides: [], windows: [] }); return; }
            if (command === 'advance') { resolve({ ...target, advance: 'failed' }); return; }
          }
          reject(new Error(denied
            ? 'Allow Demo Simulator to control Microsoft PowerPoint in System Settings > Privacy & Security > Automation, then re-arm the slide listener.'
            : 'PowerPoint automation is unavailable. Re-arm the slide listener or use manual playback.', { cause: error }));
          return;
        }
        try { resolve(JSON.parse(stdout.trim())); }
        catch (error) { reject(new Error('PowerPoint returned an invalid automation response.', { cause: error })); }
      });
  });
}
