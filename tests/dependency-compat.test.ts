import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { promises as fs, closeSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const temp = require('temp') as {
  track(value: boolean): void;
  mkdirSync(options: { dir: string; prefix: string }): string;
  openSync(options: { dir: string; prefix: string }): { path: string; fd: number };
  cleanup(callback: (error: Error | null, counts: { files: number; dirs: number }) => void): void;
  cleanupSync(): { files: number; dirs: number };
};
let root: string | undefined;
afterEach(async () => {
  temp.cleanupSync(); temp.track(false);
  if (root) { await fs.rm(root, { recursive: true, force: true }); root = undefined; }
});
describe('legacy installer temporary-file cleanup', () => {
  it.each(['callback', 'sync'])('preserves %s cleanup with literal paths and no glob dependency', async mode => {
    root = await fs.mkdtemp(path.join(process.cwd(), 'test-temp-cleanup-'));
    temp.track(true);
    const directory = temp.mkdirSync({ dir: root, prefix: 'directory[1]{test}-' });
    const file = temp.openSync({ dir: root, prefix: 'file[1]{test}-' });
    closeSync(file.fd);
    await fs.writeFile(path.join(directory, 'nested.txt'), 'temporary');
    const keep = path.join(root, 'keep.txt');
    await fs.writeFile(keep, 'keep');
    const counts = mode === 'sync' ? temp.cleanupSync() : await new Promise((resolve, reject) =>
      temp.cleanup((error, counts) => error ? reject(error) : resolve(counts)));
    expect(counts).toEqual({ files: 1, dirs: 1 });
    await expect(fs.stat(file.path)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(directory)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(keep, 'utf8')).toBe('keep');
  });
});
