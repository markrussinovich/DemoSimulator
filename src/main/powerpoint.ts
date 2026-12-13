import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { z } from 'zod';
import { runMacPowerPoint } from './powerpoint-macos';

const windowSchema = z.object({
  handle: z.string().regex(/^[1-9]\d{0,18}$/), pid: z.number().int().positive(),
  className: z.enum(['screenClass', 'PodiumParent']), foreground: z.boolean(),
  bounds: z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive() })
});
export type PowerPointWindow = z.infer<typeof windowSchema>;
export function powerPointWindows(windows: PowerPointWindow[]) {
  const slides = windows.filter(window => window.className === 'screenClass');
  const slideshow = slides.length === 1 ? slides[0] : slides.find(window => window.foreground);
  if (!slideshow) return null;
  const presenters = windows.filter(window => window.className === 'PodiumParent' && window.pid === slideshow.pid);
  const presenter = presenters.length === 1 ? presenters[0] : presenters.find(window => window.foreground);
  return { slideshow, presenter };
}

// EnumWindows returns only top-level windows: Presenter View's nested screenClass is excluded.
const bridge = `
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class DemoPowerPoint {
  public delegate bool EnumProc(IntPtr window, IntPtr param);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  public class Window {
    public string Handle, ClassName;
    public int Pid, X, Y, Width, Height;
    public bool Foreground;
  }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr param);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
  static Window Read(IntPtr handle) {
    uint pid; GetWindowThreadProcessId(handle, out pid);
    var name = new StringBuilder(256); GetClassName(handle, name, name.Capacity);
    if (name.ToString() != "screenClass" && name.ToString() != "PodiumParent") return null;
    try { if (!String.Equals(Process.GetProcessById((int)pid).ProcessName, "POWERPNT", StringComparison.OrdinalIgnoreCase)) return null; }
    catch (ArgumentException) { return null; }
    Rect rect;
    if (!GetWindowRect(handle, out rect) || rect.Right <= rect.Left || rect.Bottom <= rect.Top) return null;
    return new Window { Handle=handle.ToInt64().ToString(), Pid=(int)pid, ClassName=name.ToString(),
      X=rect.Left, Y=rect.Top, Width=rect.Right-rect.Left, Height=rect.Bottom-rect.Top,
      Foreground=handle == GetForegroundWindow() };
  }
  public static Window[] Snapshot() {
    var previous = SetThreadDpiAwarenessContext(new IntPtr(-4));
    try {
      var windows = new List<Window>();
      EnumWindows((handle, param) => {
        if (IsWindowVisible(handle) && !IsIconic(handle)) {
          var window = Read(handle); if (window != null) windows.Add(window);
        }
        return true;
      }, IntPtr.Zero);
      return windows.ToArray();
    } finally { if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous); }
  }
  public static bool Focus(long handle, int pid, int ownerPid) {
    uint foregroundPid; GetWindowThreadProcessId(GetForegroundWindow(), out foregroundPid);
    if (foregroundPid != ownerPid) return false;
    var target = new IntPtr(handle); var window = Read(target);
    if (window == null || window.Pid != pid || !IsWindowVisible(target)) return false;
    if (IsIconic(target)) ShowWindow(target, 9);
    return SetForegroundWindow(target);
  }
}
'@
`;

async function runBridge(command: string, signal?: AbortSignal) {
  const script = `$ErrorActionPreference = 'Stop'\n${bridge}\n${command}`;
  const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise<string>((resolve, reject) => {
    execFile(executable, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 8000, maxBuffer: 256 * 1024, encoding: 'utf8', signal },
      (error, stdout) => error ? reject(new Error('PowerPoint window detection is unavailable.', { cause: error })) : resolve(stdout.trim()));
  });
}

export async function readPowerPointWindows(): Promise<PowerPointWindow[]> {
  if (process.platform === 'darwin') return slideSnapshotSchema.parse(await runMacPowerPoint('snapshot')).windows;
  if (process.platform !== 'win32') return [];
  const result = await runBridge(`
$windows = @([DemoPowerPoint]::Snapshot() | ForEach-Object {
  @{ handle=$_.Handle; pid=$_.Pid; className=$_.ClassName; foreground=$_.Foreground;
     bounds=@{ x=$_.X; y=$_.Y; width=$_.Width; height=$_.Height } }
})
ConvertTo-Json -InputObject $windows -Compress -Depth 4`);
  return windowSchema.array().max(100).parse(JSON.parse(result));
}

export async function focusPowerPoint(window: PowerPointWindow, signal?: AbortSignal): Promise<boolean> {
  if (process.platform === 'darwin')
    return z.boolean().parse(await runMacPowerPoint('focus', { ...windowSchema.parse(window), ownerPid: process.pid }, signal));
  if (process.platform !== 'win32') return false;
  const target = windowSchema.parse(window);
  return JSON.parse(await runBridge(`[DemoPowerPoint]::Focus(${target.handle}, ${target.pid}, ${process.pid}) | ConvertTo-Json -Compress`, signal)) === true;
}

const slideTargetSchema = z.object({
  key: z.string().regex(/^[a-f0-9]{64}$/), slideId: z.number().int().positive()
});
export type PowerPointSlideTarget = z.infer<typeof slideTargetSchema>;
const advanceResultSchema = slideTargetSchema.extend({ advance: z.enum(['advanced', 'skipped', 'failed']) });
type AdvanceResult = z.infer<typeof advanceResultSchema>;
const slideSnapshotSchema = z.object({
  available: z.boolean(),
  windows: windowSchema.array().max(100),
  slides: z.array(slideTargetSchema.extend({
    texts: z.array(z.string().max(256)).max(32)
  })).max(16)
});
export type PowerPointSlideSnapshot = z.infer<typeof slideSnapshotSchema>;
type NamedVideo = { id: string; name: string };

export function slideDemo(texts: string[], videos: NamedVideo[]) {
  const names = new Set(texts.flatMap(text => text.split(/[\r\n\v]/)).map(text => /^Demo:\s*(.+)$/i.exec(text.trim())?.[1].trim().toLowerCase())
    .filter((name): name is string => !!name));
  const matches = videos.filter(video => names.has(video.name.trim().toLowerCase()));
  if (matches.length > 1 || (matches.length && names.size > 1))
    throw new Error('The PowerPoint slide matches multiple videos. Use one Demo: line and unique video names.');
  return matches[0]?.id ?? null;
}

export class PowerPointSlideTrigger {
  private previous?: Map<string, number>;
  private pending?: { launch: PowerPointSlideTarget & { videoId: string }; due: number };
  update(snapshot: PowerPointSlideSnapshot, videos: NamedVideo[], delay = 0, now = Date.now()) {
    const pending = this.pending;
    this.pending = undefined;
    if (!snapshot.available) return null;
    const previous = this.previous;
    this.previous = new Map(snapshot.slides.map(slide => [slide.key, slide.slideId]));
    // Arming on an existing trigger slide must not immediately start playback.
    if (!previous) return null;
    const matches = snapshot.slides.filter(slide => previous.get(slide.key) !== slide.slideId)
      .flatMap(slide => {
        const videoId = slideDemo(slide.texts, videos);
        return videoId ? [{ videoId, key: slide.key, slideId: slide.slideId }] : [];
      });
    const pendingVisible = pending && snapshot.slides.some(slide => slide.key === pending.launch.key &&
      slide.slideId === pending.launch.slideId && slideDemo(slide.texts, videos) === pending.launch.videoId);
    if (matches.length > 1 || (pendingVisible && matches.some(match => match.key !== pending.launch.key || match.slideId !== pending.launch.slideId))) {
      throw new Error('Multiple PowerPoint slideshows requested a demo. Use one slideshow at a time.');
    }
    const next = matches[0] ? { launch: matches[0], due: now + delay } : pending;
    if (!next || !snapshot.slides.some(slide => slide.key === next.launch.key && slide.slideId === next.launch.slideId &&
      slideDemo(slide.texts, videos) === next.launch.videoId)) return null;
    if (now < next.due) { this.pending = next; return null; }
    return next.launch;
  }
}

const slideObserver = `
function Release-Com($value) {
  if ($null -ne $value -and [Runtime.InteropServices.Marshal]::IsComObject($value)) {
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($value)
  }
}
function Advance-Slide($command) {
  $powerPoint = $null; $shows = $null; $matchingViews = @()
  try {
    try { $powerPoint = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application') }
    catch { return $false }
    $shows = $powerPoint.SlideShowWindows
    for ($index = 1; $index -le [Math]::Min($shows.Count, 16); $index++) {
      $show = $null; $view = $null; $slide = $null; $presentation = $null
      try {
        $show = $shows.Item($index); $view = $show.View; $slide = $view.Slide; $presentation = $show.Presentation
        $key = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes([string]$presentation.FullName))).Replace('-', '').ToLowerInvariant()
        if ($key -eq $command.key -and $slide.SlideID -eq $command.slideId) {
          $matchingViews += $view; $view = $null
        }
      } finally { Release-Com $presentation; Release-Com $slide; Release-Com $view; Release-Com $show }
    }
    if ($matchingViews.Count -ne 1) { return $false }
    [void]$matchingViews[0].Next()
    return $true
  } finally {
    foreach ($view in $matchingViews) { Release-Com $view }
    Release-Com $shows; Release-Com $powerPoint
  }
}
function Read-Shape($shape, $lines, $depth) {
  if ($depth -gt 8 -or $lines.Count -ge 32 -or $shape.Visible -eq 0) { return }
  $frame = $null; $range = $null; $items = $null; $table = $null
  try {
    if ($shape.HasTextFrame -eq -1) {
      $frame = $shape.TextFrame
      if ($frame.HasText -eq -1) {
        $range = $frame.TextRange
        foreach ($line in ([string]$range.Text -split '[\\r\\n\\x0b]')) {
          $line = $line.Trim()
          if ($line.Length -le 256 -and $line -match '^Demo:' -and $lines.Count -lt 32) { [void]$lines.Add($line) }
        }
      }
    }
    if ($shape.Type -eq 6) {
      $items = $shape.GroupItems
      Read-Shapes $items $lines ($depth + 1)
    } elseif ($shape.HasTable -eq -1) {
      $table = $shape.Table
      $rows = $null; $columns = $null
      try {
        $rows = $table.Rows; $columns = $table.Columns
        for ($row = 1; $row -le [Math]::Min($rows.Count, 100); $row++) {
          for ($column = 1; $column -le [Math]::Min($columns.Count, 100) -and $lines.Count -lt 32; $column++) {
            $cell = $null; $cellShape = $null
            try { $cell = $table.Cell($row, $column); $cellShape = $cell.Shape; Read-Shape $cellShape $lines ($depth + 1) }
            finally { Release-Com $cellShape; Release-Com $cell }
          }
        }
      } finally { Release-Com $columns; Release-Com $rows }
    }
  } finally { Release-Com $table; Release-Com $items; Release-Com $range; Release-Com $frame }
}
function Read-Shapes($shapes, $lines, $depth) {
  for ($index = 1; $index -le [Math]::Min($shapes.Count, 1024) -and $lines.Count -lt 32; $index++) {
    $shape = $null
    try { $shape = $shapes.Item($index); Read-Shape $shape $lines $depth }
    finally { Release-Com $shape }
  }
}
$hash = [Security.Cryptography.SHA256]::Create()
$inputReader = [IO.StreamReader]::new([Console]::OpenStandardInput())
$inputLine = $inputReader.ReadLineAsync()
while ($true) {
  if ($inputLine.IsCompleted) {
    $line = $inputLine.Result
    if ($null -eq $line) { break }
    $command = $null
    try { if ($line.Length -le 4096) { $command = $line | ConvertFrom-Json } } catch {}
    if ($null -ne $command -and $command.type -eq 'advance' -and $command.key -match '^[a-f0-9]{64}$' -and $command.slideId -gt 0) {
      $status = 'skipped'
      try { if (Advance-Slide $command) { $status = 'advanced' } } catch { $status = 'failed' }
      ConvertTo-Json -InputObject @{ advance=$status; key=$command.key; slideId=$command.slideId } -Compress
    }
    $inputLine = $inputReader.ReadLineAsync()
  }
  $powerPoint = $null; $shows = $null
  try {
    $windows = @([DemoPowerPoint]::Snapshot() | ForEach-Object {
      @{ handle=$_.Handle; pid=$_.Pid; className=$_.ClassName; foreground=$_.Foreground;
         bounds=@{ x=$_.X; y=$_.Y; width=$_.Width; height=$_.Height } }
    })
    $powerPoint = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
    $shows = $powerPoint.SlideShowWindows
    $slides = @()
    for ($index = 1; $index -le [Math]::Min($shows.Count, 16); $index++) {
      $show = $null; $view = $null; $slide = $null; $shapes = $null; $presentation = $null
      try {
        $show = $shows.Item($index); $view = $show.View; $slide = $view.Slide; $shapes = $slide.Shapes
        $presentation = $show.Presentation
        $key = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes([string]$presentation.FullName))).Replace('-', '').ToLowerInvariant()
        $lines = New-Object 'System.Collections.Generic.List[string]'
        Read-Shapes $shapes $lines 0
        $slides += @{ key=$key; slideId=([int]$slide.SlideID); texts=@($lines.ToArray()) }
      } finally { Release-Com $presentation; Release-Com $shapes; Release-Com $slide; Release-Com $view; Release-Com $show }
    }
    ConvertTo-Json -InputObject @{ available=$true; slides=@($slides); windows=@($windows) } -Compress -Depth 4
  } catch {
    ConvertTo-Json -InputObject @{ available=$false; slides=@(); windows=@() } -Compress
  } finally { Release-Com $shows; Release-Com $powerPoint }
  Start-Sleep -Milliseconds 100
}
`;

export function watchPowerPointSlides(onSnapshot: (snapshot: PowerPointSlideSnapshot) => void, onError: (error: Error) => void,
  onAdvance?: (result: AdvanceResult) => void) {
  if (process.platform === 'darwin') {
    let stopped = false, timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const advances: PowerPointSlideTarget[] = [];
    const poll = async () => {
      try {
        while (!stopped && advances.length) {
          const result = advanceResultSchema.parse(await runMacPowerPoint('advance', advances.shift()!, controller.signal));
          if (!stopped) onAdvance?.(result);
        }
        if (stopped) return;
        const snapshot = slideSnapshotSchema.parse(await runMacPowerPoint('snapshot', {}, controller.signal));
        if (!stopped) onSnapshot(snapshot);
      } catch (error) {
        if (!stopped) { stopped = true; controller.abort(); onError(error instanceof Error ? error : new Error(String(error))); }
      }
      if (!stopped) timer = setTimeout(() => { void poll(); }, 250);
    };
    timer = setTimeout(() => { void poll(); }, 0);
    return {
      stop: () => { stopped = true; clearTimeout(timer); controller.abort(); },
      advance: (slide: PowerPointSlideTarget) => { if (!stopped) advances.push(slideTargetSchema.parse(slide)); }
    };
  }
  const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)\n${bridge}\n${slideObserver}`;
  const child = spawn(executable, ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  let buffer = '', stopped = false;
  const fail = () => {
    if (stopped) return;
    stopped = true; child.kill();
    onError(new Error('PowerPoint slide observation stopped. Re-arm the listener; if automation is blocked, use manual playback.'));
  };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    if (stopped) return;
    buffer += chunk;
    if (buffer.length > 256 * 1024) { fail(); return; }
    let end: number;
    while ((end = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, end).trim(); buffer = buffer.slice(end + 1);
      if (!line) continue;
      let message: PowerPointSlideSnapshot | AdvanceResult;
      try { message = z.union([slideSnapshotSchema, advanceResultSchema]).parse(JSON.parse(line)); }
      catch { fail(); return; }
      if ('advance' in message) onAdvance?.(message);
      else onSnapshot(message);
    }
  });
  child.on('error', fail);
  child.on('exit', fail);
  child.stdin.on('error', fail);
  return {
    stop: () => { stopped = true; child.kill(); },
    advance: (slide: PowerPointSlideTarget) => {
      if (stopped || !child.stdin.writable) return;
      child.stdin.write(JSON.stringify({ type: 'advance', ...slideTargetSchema.parse(slide) }) + '\n');
    }
  };
}
