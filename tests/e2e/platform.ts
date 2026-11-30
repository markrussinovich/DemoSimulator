import path from 'node:path';

export const isMac = process.platform === 'darwin';
export const commandKey = isMac ? 'Meta' : 'Control';
export const playbackShortcut = isMac ? 'Meta+Shift+Space' : 'Control+Space';
export const packagedExecutable = () => process.env.DEMOSIM_EXECUTABLE ?? (isMac
  ? path.join(process.cwd(), 'release', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'Demo Simulator.app', 'Contents', 'MacOS', 'Demo Simulator')
  : path.join(process.cwd(), 'release', process.arch === 'arm64' ? 'win-arm64-unpacked' : 'win-unpacked', 'Demo Simulator.exe'));
