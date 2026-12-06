# Building Demo Simulator

[Back to overview and getting started](../README.md) | [Presenting](presenting.md)

## Run from source

Requires Windows or macOS 12 or later, Git, and Node.js 22.12 or later with npm. On Mac, use native Node.js: arm64 for Apple Silicon or x64 for Intel.

Run these commands in PowerShell on Windows or Terminal on Mac:

```sh
git clone https://github.com/markrussinovich/DemoSimulator.git
cd DemoSimulator
npm ci
npm run build
npm start
```

## Test

```sh
npm run lint
npm test
npm run test:regressions
```

Regression tests use a generated WebM fixture. The full `npm run test:e2e` suite also requires two local MP4 recordings in `Samples`, which is excluded from Git; fixture expectations are defined in `tests\e2e\demo.spec.ts`.

`npm run build` includes TypeScript checks. After packaging, use `npm run test:packaged -- regressions.spec.ts` to test the packaged application.

## Package

Close the packaged app before rebuilding it.

### Windows packages

```powershell
npm run package
& '.\Demo Simulator.cmd'
```

The `release` folder contains an installer, ZIP, and unpacked executable for the host architecture. To choose an architecture explicitly after building:

```powershell
npx electron-builder --win --x64 --publish never
npx electron-builder --win --arm64 --publish never
```

Local packages are unsigned; the Windows release workflow signs published builds.

### macOS packages

Build on a Mac:

```sh
npm run package:mac
```

The `release` folder contains a DMG and ZIP for the host architecture, plus **Demo Simulator.app** in `mac-arm64` (Apple Silicon) or `mac` (Intel). To choose an architecture explicitly after building:

```sh
npx electron-builder --mac --arm64 --publish never
npx electron-builder --mac --x64 --publish never
```

Open the DMG and drag the app to Applications, or extract the ZIP and open the app.

Mac packages are ad-hoc signed, not Developer ID signed or notarized. If macOS blocks a downloaded build you trust, use **System Settings > Privacy & Security > Open Anyway**. Do not disable Gatekeeper.

## CI and releases

The [macOS workflow](https://github.com/markrussinovich/DemoSimulator/actions/workflows/macos.yml) builds and tests native Apple Silicon and Intel packages on macOS 15, with a Windows regression guard. Successful runs provide `DemoSimulator-mac-arm64` and `DemoSimulator-mac-x64` artifacts. Physical monitor setups and older supported macOS versions still require real-device testing.

The Windows Release workflow builds, tests, signs, and publishes x64 and ARM64 ZIPs when application changes reach `main`. Documentation-only changes do not create releases. Signing requires Azure Artifact Signing configuration in the GitHub `release` environment.

Versioning follows [SemanticStart](https://github.com/markrussinovich/SemanticStart). Set the major/minor release line in `package.json`; the workflow selects the next patch. To request a specific version or draft:

```sh
gh workflow run release.yml -f version=1.2.0 -f draft=true
```

## Source layout

| Directory | Purpose |
| --- | --- |
| `src\main` | Electron lifecycle, storage, media access, and native integration |
| `src\shared` | Schemas and IPC contracts |
| `src\renderer` | Editor and presentation player |
| `tests` | Unit and Electron tests |
| `scripts` | Packaging and validation tools |

See the [development session insights](../insights/report.pdf), generated with [Agent Session Insights](https://github.com/markrussinovich/agent-session-insights).

[Back to overview and getting started](../README.md)
