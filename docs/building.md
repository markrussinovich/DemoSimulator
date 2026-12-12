[Home](../README.md) · [User guide](user-guide.md) · **Building and testing** · [Signed releases](releasing.md)

# Building and testing

Prerequisites: Windows or macOS, Git, and Node.js 22.12 or later. PowerPoint integration needs the desktop version of Microsoft PowerPoint. Installing dependencies needs internet access; the built app runs offline.

## Run from source

```sh
git clone https://github.com/markrussinovich/DemoSimulator.git
cd DemoSimulator
npm ci
npm run build
npm start
```

## Package locally

Local packages are unsigned (Windows) or ad-hoc signed (macOS). Use the [release downloads](https://github.com/markrussinovich/DemoSimulator/releases/latest) for signed builds, or see [Signed releases](releasing.md). Close a running packaged app before rebuilding it.

**Windows**

```powershell
npm run package
& '.\Demo Simulator.cmd'
```

This writes an installer, an extract-once ZIP, and `release\win-unpacked\DemoSimulator.exe` to `release\`. `Demo Simulator.cmd` launches the unpacked build. To run on another machine, use the installer or extract the ZIP once and run `DemoSimulator.exe`.

**macOS**

```sh
npm run build
npx electron-builder --mac --dir --config.mac.identity=-
open "release/mac-arm64/Demo Simulator.app"
```

On an Intel Mac the app is in `release/mac/`. Add `--universal` to build both architectures into `release/mac-universal/`.

Keep sample recordings and test decks outside the repository, for example under Documents.

## Tests

| Command | Covers |
| --- | --- |
| `npm run typecheck` | TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (no recordings needed) |
| `npm run test:e2e` | Electron workflow tests against the source build |
| `npm run test:packaged` | The same scenarios against the packaged Windows executable |

The Electron tests cover project lifecycle and cancellation, migration, reordering, timeline editing, keyboard alternatives, layout, frame comparisons, silent playback, pause handling, focus, and presentation.

**Sample recordings.** `test:e2e` and `test:packaged` need two MP4 recordings in `Samples\`, which Git ignores. The first, sorted alphabetically, is expected to be about 101.133 seconds long; update the fixture in `tests/e2e/demo.spec.ts` if yours differs.

**Packaged builds.** To test a build without replacing one that's running:

```powershell
npm run build
npx electron-builder --win nsis zip --config.directories.output=release\updated
$env:DEMOSIM_EXECUTABLE = Join-Path $PWD 'release\updated\win-unpacked\DemoSimulator.exe'
npm run test:packaged
Remove-Item Env:\DEMOSIM_EXECUTABLE
```

On macOS, point the regression tests at a packaged app:

```sh
DEMOSIM_PACKAGED=1 \
DEMOSIM_EXECUTABLE="$PWD/release/mac-arm64/Demo Simulator.app/Contents/MacOS/Demo Simulator" \
npx playwright test regressions.spec.ts
```

**Optional tests**

| Set | To test |
| --- | --- |
| `DEMOSIM_MOV_FILE=/path/to/file.mov` | Import, seeking, save/reopen, and playback of a real H.264 MOV |
| `DEMOSIM_TEST_POWERPOINT=1` (macOS) | PowerPoint triggering, completion, and cancellation in windowed and fullscreen shows; run with `--grep "macOS PowerPoint"` |
| `DEMOSIM_POWERPOINT_FILE=/path/to/deck.pptx` | Use your own deck (with `Demo: <recording name>` on slide 2 and a non-trigger slide 3); the tests use a temporary copy |

The PowerPoint tests create and close their own slideshows. The PowerPoint bridges also have unit tests: `npx vitest run tests/powerpoint.test.ts tests/powerpoint-macos.test.ts`.

**CI coverage.** The release workflow runs the packaged regression tests on both platforms. Some tests are skipped on hosted macOS runners: the audience-monitor tests, because macOS fullscreen needs a real display, and the fullscreen hover tests, because the runner's real cursor interferes with simulated hover. PowerPoint tests run only when opted in. Check multi-monitor playback on a Mac with physical displays.

**Startup time (Windows).** `.\scripts\measure-startup.ps1 -Executable '.\release\win-unpacked\DemoSimulator.exe'`

## Project structure

| Location | Purpose |
| --- | --- |
| `src/main` | Electron lifecycle, dialogs, project storage, media access, PowerPoint bridges |
| `src/shared` | Versioned schemas and typed IPC contracts |
| `src/renderer` | React editor, timeline, presentation player, styles |
| `tests` | Unit and Electron workflow tests |
| `scripts` | Packaging checks, release verification, startup measurement, license notices |

The renderer is sandboxed with context isolation and no Node integration; a narrow preload bridge handles file operations. A saved project is a self-contained archive. On import, archives are limited to 32 GiB, 20,000 entries, and a 16 MiB manifest. Unsafe or duplicate paths, symlinks, unknown schemas, and missing references are rejected.

## Dependency overrides

Overrides in `package.json` keep the packaging toolchain on patched releases of `cross-spawn`, `tar`, `glob`, and `minimatch`. The local `scripts/temp-cleanup` package replaces `rimraf` for the legacy installer's `temp` dependency with Node's `fs.rm`, covering only literal-path cleanup. Keep its root dependency and the `$rimraf` override together. After changing dependencies, run `npm ci`, `npm audit`, the tests, and packaging. Remove an override only once upstream packages no longer need it.

---

[Home](../README.md) · [User guide](user-guide.md) · **Building and testing** · [Signed releases](releasing.md)
