import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

type Execute = (file: string, args: string[]) => string;
const { verifyMacRelease } = createRequire(import.meta.url)('../scripts/verify-macos-release.cjs') as {
  verifyMacRelease(app: string, team: string, execute: Execute): void;
};
const app = '/release/Demo Simulator.app';
const team = 'ABCDEFGHIJ';
const signed = [
  'Authority=Developer ID Application: Test Developer (ABCDEFGHIJ)',
  'TeamIdentifier=ABCDEFGHIJ',
  'CodeDirectory v=20500 size=123 flags=0x10000(runtime)',
  'Timestamp=Dec 10, 2026 at 12:00:00'
].join('\n');
const executeFor = (details = signed) => vi.fn((_file: string, args: string[]) => args.includes('--display') ? details : '');

describe('macOS release verification', () => {
  it('accepts a signed universal app only after notarization and Gatekeeper checks', () => {
    const execute = executeFor();
    verifyMacRelease(app, team, execute);
    expect(execute).toHaveBeenCalledWith('/usr/bin/lipo', [
      `${app}/Contents/MacOS/Demo Simulator`, '-verify_arch', 'x86_64', 'arm64'
    ]);
    expect(execute).toHaveBeenCalledWith('/usr/bin/xcrun', ['stapler', 'validate', app]);
    expect(execute).toHaveBeenCalledWith('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=2', app]);
  });
  it.each([
    [signed.replace(/^Authority=.+\n/m, 'Signature=adhoc\n'), 'Developer ID Application'],
    [signed.replace(`TeamIdentifier=${team}`, 'TeamIdentifier=ZYXWVUTSRQ'), 'signing team'],
    [signed.replace('flags=0x10000(runtime)', 'flags=0x0(none)'), 'Hardened runtime'],
    [signed.replace(/^Timestamp=.+$/m, ''), 'secure timestamp'],
    [signed.replace(/^Timestamp=.+$/m, 'Timestamp=none'), 'secure timestamp']
  ])('rejects invalid signing details before notarization checks', (details, error) => {
    const execute = executeFor(details);
    expect(() => verifyMacRelease(app, team, execute)).toThrow(error);
    expect(execute).not.toHaveBeenCalledWith('/usr/bin/xcrun', expect.anything());
  });
  it.each(['/usr/bin/codesign', '/usr/bin/lipo', '/usr/bin/xcrun', '/usr/sbin/spctl'])('fails closed when %s rejects the app', command => {
    const execute: Execute = (file, args) => {
      if (file === command) throw new Error('Verification failed');
      return args.includes('--display') ? signed : '';
    };
    expect(() => verifyMacRelease(app, team, execute)).toThrow('Verification failed');
  });
});
