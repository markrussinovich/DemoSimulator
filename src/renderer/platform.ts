export const isMac = window.demo.platform === 'darwin';
export const commandKey = isMac ? 'Cmd' : 'Ctrl';
export const playbackShortcut = isMac ? 'Cmd+Shift+Space' : 'Ctrl+Space';
