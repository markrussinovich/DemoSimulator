# Demo Simulator

Live demos can go wrong. Prerecorded videos avoid many surprises, but they don't wait while you explain a step or answer a question.

**Demo Simulator gives you the reliability of a recording with control over the pace.** Add pause points to your videos, keep talking points in presenter notes, and resume when you're ready. Jump back to revisit a step without restarting the demo.

Arrange multiple videos into a walkthrough and keep the recordings, pause points, and notes together in one portable `.demosim` file. Everything runs locally, with no account, uploads, or internet connection required. Playback is silent, leaving the narration to you.

Recorded-cursor removal is not implemented. Start with cursor-free recordings; any cursor already baked into a video remains visible.

![Demo Simulator editor with video pause points and presenter notes](docs/screenshot.png)

## Quickstart

### Download the signed Windows build

1. Open the [latest release](https://github.com/markrussinovich/DemoSimulator/releases/latest).
2. Download `DemoSimulator-<version>-win-x64.zip` for **Intel/AMD PCs**, or `DemoSimulator-<version>-win-arm64.zip` for **Windows on ARM**.
3. Extract the entire ZIP into a folder, keep its files together, and run **`Demo Simulator.exe`**. No installer, Node.js, or source checkout is required.

The executable inside each release ZIP is code-signed and timestamped. To inspect its signature, right-click `Demo Simulator.exe`, choose **Properties > Digital Signatures**, select the signature, and choose **Details**. Windows should report that the digital signature is OK. SmartScreen may still show a reputation warning for a new download.

If no release is listed, the first signed build has not yet been published.

### Run from source

Prerequisites: Windows or macOS 12 or later, Git, and Node.js 22.12 or later with npm. On macOS, use native Node.js for your machine (arm64 on Apple Silicon, x64 on Intel).

```powershell
git clone https://github.com/markrussinovich/DemoSimulator.git
Set-Location DemoSimulator
npm ci
npm run build
npm start
```

Dependency installation requires internet access; the built application runs offline.

Select **New project**, give it a name, and choose **Add video**. Seek to a point, select **Add pause point**, then **Save**. Choose **Play project**, click the video to start, and click again or press Space at each pause to continue.

### macOS builds

Build on a Mac with `npm ci` followed by `npm run package:mac`. The `release` folder contains a `.dmg` and `.zip` for the host architecture, plus `Demo Simulator.app` inside `mac-arm64` (Apple Silicon) or `mac` (Intel). Open the DMG and drag the app to Applications, or extract the ZIP. Keep the application bundle intact.

The **macOS port** GitHub Actions workflow builds and tests native Apple Silicon and Intel packages on macOS 15, with a Windows regression guard. Download the matching `DemoSimulator-mac-arm64` or `DemoSimulator-mac-x64` artifact from a successful run. These are **development builds with ad-hoc signatures, not Developer ID signed or notarized releases**. Gatekeeper may block downloaded builds; only use Apple's **Privacy & Security > Open Anyway** flow if you trust the source. Do not disable Gatekeeper globally. The signed Windows release workflow is unchanged.

Use **Cmd+N/O/S** and **Cmd+Shift+S** for document actions. **Cmd+Shift+Space** toggles playback controls without conflicting with Spotlight's Cmd+Space or the input-source Control+Space shortcut. Native app/Edit/Window menus support Quit, copy/paste, and window management. Closing the editor leaves the app running; click its Dock icon to reopen it, or use **Cmd+Q** to quit. Audience fullscreen stays on its monitor without moving presenter controls to another macOS Space.

Projects use the same portable `.demosim` format on Windows and macOS. Saved project deletion uses the macOS Trash. Cached workspaces are local to each OS; transfer the saved project file, not its cache.

CI checks application launch, document shortcuts, save/open, media decode, pause points, fullscreen/windowed playback, next-video behavior, indicator pixels/settings, focus handling, and simulated audience displays. Physical multi-monitor arrangements, Retina/external-display combinations, OS focus changes, Gatekeeper, and performance still need real-device checks. macOS 12 is the configured minimum; CI runs on macOS 15, not every supported OS version.

### Build a Windows application

```powershell
npm run package
& '.\Demo Simulator.cmd'
```

Packaging creates the direct application, an installer, and an extract-once ZIP in `release\`. Build outputs and sample recordings are not checked into this repository.

### Launch a packaged build

Run **`Demo Simulator.cmd`** from this source folder after packaging, or open **`release\win-unpacked\Demo Simulator.exe`** directly.

For another machine, install **`release\Demo Simulator Setup 1.1.1.exe`**, then use its desktop/Start menu shortcut. Alternatively, extract the 1.1.1 ZIP **once**, keep the extracted files together, and run `Demo Simulator.exe`. Node.js is not needed.

**Do not use the old `Demo Simulator 1.0.0.exe` portable launcher.** That format decompresses Electron into a temporary directory every time it starts, causing the long delay. The new installer and extract-once ZIP avoid this. Startup also no longer waits for the previous project to load before showing the editor shell. Local builds are unsigned; use the signed release downloads above for a signed executable.

Measured interactive launches of the final package were **0.3–1.6 seconds**, compared with **16.2 seconds** for the old portable launcher. Restoring a saved three-video project and decoding its preview took **0.57 seconds**. The first launch immediately after a fresh build was **4.6 seconds**, so startup is not guaranteed to be instantaneous under all conditions. Bundled startup dependencies also reduce the application archive from 14.8 MB to 0.49 MB.

## Create, save and open

1. **New project** (Ctrl+N): creates a blank project immediately, with no workspace setup.
2. Name the project and **Add video**. Imported MP4/WebM files are copied; originals are never edited.
3. Drag video rows to reorder them, or select a video and use **Move up / Move down**. **Remove video** removes only that entry from the project.
4. **Save** (Ctrl+S): choose a `.demosim` file on first save. The single file includes the videos, their order, and all pause points. Later saves update it.
5. **Open project** (Ctrl+O): open a `.demosim` file. **Save as...** (Ctrl+Shift+S) writes an independent copy without changing the prior file.

The header shows saved/unsaved status and the filename. New/Open and closing warn about unsaved edits. Presentation can use unsaved edits without forcing a save. Saving large videos takes time; a floating progress notification allows cancellation and the prior saved file remains intact until the new archive is complete. Progress and error notifications do not move the editor controls.

Projects are cached locally for media playback and reopening after launch. These caches are not the portable project file; use **Save** to preserve and share edits.

## Edit the timeline

- The editor has **one timeline**, with a live playhead and blue pause markers; the selected marker has a contrasting fill and outline. Native video controls are intentionally removed to avoid duplicate seek bars.
- Click or drag the timeline to scrub; the preview and time readout stay synchronized.
- **Double-click the timeline** to add a pause point at that position, or use **Add pause point** at the current playhead. Select a marker to edit its name or exact time in seconds.
- **Drag a pause marker** along the timeline to move it and scrub the video simultaneously.
- **Drag a marker off the timeline and release** to delete it. Escape cancels a drag. A click selects without changing its time.
- Marker keyboard controls: Left/Right moves 33 ms; Shift+Left/Right moves one second; Delete/Backspace deletes. **Delete pause** is also available.
- Dense markers narrow to avoid covering neighbors. Every marker can also be selected from the pause-point dropdown.
- The **Play triangle / Pause bars** button starts or pauses the editor preview. Clicking the preview also toggles playback. Preview honors authored pause points; Play or another click continues past the held point.
- **Reset** (a left arrowhead against a vertical line), to the left of Play/Pause, stops the preview and returns to the beginning. Pauses fire again when replayed after Reset or seeking backward.
- The directional **1 Frame** buttons step backward/forward approximately one frame. Exact stepping is not guaranteed, especially for variable-frame-rate inputs.
- Click outside a marker or its inspector to clear the pause selection. Editing the name/time in the inspector keeps the selection.
- **Presenter notes** toggles the notes editor to the right of the video. Drag its left divider to resize it; the width is remembered across runs. Notes follow the latest pause reached by the playhead while scrubbing or previewing; before the first pause, the panel shows **Video default**. Choose a notes entry to seek to that pause (or the beginning for Video default). Type to customize a pause's notes; **Use video default** resets it to the shared notes. Notes are saved in the project file and hidden by default during presentation.

The preview scales to the available window instead of pushing controls below it. Video margins are black in both the editor and player, in light and dark themes. The video list scrolls within its panel; there are no Prev/Next page controls. Pause details use a single inspector rather than an ever-growing form. All editor controls fit without page scrolling at the supported minimum window size.

## Present

**Play project** plays every video in order. **Play this video** presents only the selected video. Both start on the opening frame, paused, and honor authored pause points. **Fullscreen is enabled by default**; clear the checkbox for windowed presentation. Move the editor to the intended demo monitor before starting.

Keyboard shortcuts below use Windows notation. On macOS, substitute **Cmd** for document **Ctrl** shortcuts and **Cmd+Shift+Space** for playback **Ctrl+Space**.

**Pause/end indicator** is enabled by default for single-screen presentation. A small triangle fills the bottom-right corner: **orange at authored pause points**, **red at each video's end**. It disappears when playback resumes and is not shown for manual or focus-loss pauses, or on an audience monitor. Clear the checkbox beside **Presentation display** to disable it; your choice is remembered across launches on this machine. The video itself is never cropped or rounded.

| Input | Result |
| --- | --- |
| Space | Start/resume, or pause actively playing video |
| Ctrl+Space | Pause and slide open the bottom playback controls; press again to close without resuming |
| Hold mouse at bottom edge for 0.5 seconds | Pause and slide open the timeline |
| Hold mouse at right edge for 0.5 seconds | Pause and slide open the matching presenter notes |
| Enter or primary click on video | Start the opening frame or resume a pause |
| Space or Enter at a non-final video's end | Load and play the next video with one action |
| Primary click at a non-final video's end | Load the next video and pause on its first frame, without the pause/end indicator |
| Switch away | Pause; returning does not resume or advance |
| Escape | Return to editor and stop audio |

The playback controls show pause markers and a draggable position slider, with **Start of video**, **Previous pause**, and **Play** buttons. Click a numbered pause to seek there. **Play** or **Space** resumes and slides the controls away. Seeking backward rearms later pauses; seeking to a pause resumes past that pause. At a non-final video's end, **Next video**, **Space**, or **Enter** loads and plays the next video. Clicking the video instead advances to the next video's first frame and pauses there without the pause/end indicator; click again or press **Space** or **Enter** to start it. The completed video holds its actual final frame until you advance.

Hover-opened panels stay open while the pointer is inside and slide away when it leaves, without resuming playback. Ctrl+Space-opened controls stay open until dismissed or playback resumes. The read-only presentation notes show the latest reached pause's notes (including inherited defaults) and use the editor's remembered width. **Play** or **Space** hides either panel and resumes. Notes opened this way are visible on the presentation screen.

During presentation, the real OS cursor stays hidden over the video, including while paused. It appears only over an open timeline or notes panel and error-recovery buttons; the editor keeps its normal cursors. Video playback is always muted in both the editor and player; original audio tracks remain intact in the project files. The final video holds its last frame; it never loops automatically. Use the playback controls to return to its start, or exit and play again.

### Private presenter screen and audience monitor

Use Windows **Extend** display mode (Win+P), not Duplicate. Keep the editor on your presenter screen, choose another monitor under **Presentation display**, then select **Play project** or **Play this video**.

The audience monitor shows only fullscreen video, with no controls, notes, or status messages. Your main window keeps the full editor plus a private live audience preview, playback controls, current notes, and clear pause-point/end-of-video status. The audience window owns playback and authored pauses; the private preview follows it.

Edit names, notes, pause points, and video order while presenting. These edits apply only to the next presentation; the current presentation keeps its original snapshot, even if you open a different project. Editor preview controls remain separate from audience playback. Use the private presentation controls, or Space/Enter when not typing or focused on an editor control, to control the audience. Moving focus between the two windows does not pause; switching to ZoomIt or another application pauses without automatically resuming.

**Stop presenting** or Escape closes the audience window. When returning to the same project, the editor selects the current video after a mid-video stop, or the next video after an end; it stays on the final video if there is no next one. This selection behavior also applies to single-screen presentation. Reordered videos are matched by identity; a removed video or a different open project is not selected. Disconnecting the audience monitor or moving the editor onto it stops presentation.

## Delete a project

Choose **Delete project** after **Save as...** in the toolbar and confirm. Saved `.demosim` files move to the Windows Recycle Bin or macOS Trash; unsaved projects are discarded. Original video recordings and other recovered projects are preserved. Deleting the last open project returns to the welcome screen.

## Previous projects

Old `.demosim` archives open directly. For the original folder-based version, choose **? > Open a previous-version workspace...** and select its folder.

Each previous playlist becomes a multi-video project, preserving its name, order, repeated entries, and pause points. Standalone videos become one-video projects. When several projects are recovered, select one in **Recovered project** and save each as its own `.demosim` file. Original workspace manifests and recordings are not rewritten.

## Development insights

Explore the [development session insights (PDF)](insights/report.pdf), including the conversation timeline and usage estimates. The report was generated with [Agent Session Insights](https://github.com/markrussinovich/agent-session-insights).

Raw session snapshots and machine-specific discovery data are not included. Download the HTML report and player from `insights` for interactive playback.

## Signed releases

The Release workflow builds, tests, signs, and publishes portable x64 and ARM64 Windows ZIPs when application changes reach `main`. Documentation and insights-only changes do not create releases. Azure Artifact Signing uses GitHub OIDC and the `release` environment; missing signing configuration fails the release instead of shipping unsigned.

Versioning follows [SemanticStart](https://github.com/markrussinovich/SemanticStart): `package.json` sets the major/minor release line and minimum patch. The workflow selects the next patch after the highest existing tag on that line, or uses the package version if the line has no releases. Change the package version to start a new release line. Repeat push events for an already released commit are skipped.

To request an explicit version or rehearse a draft release:

```powershell
gh workflow run release.yml -f version=1.2.0 -f draft=true
```

Leave `version` blank to select the next patch automatically. Signing and signature/timestamp verification happen before ZIP creation and SHA256 checksums. Release downloads contain the executable and required supporting files, not a standalone executable or installer. Local `npm run package` builds are not signed by this workflow.

## Build and validation

```powershell
npm ci
npm run build
npm start
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run package
npm run test:packaged
```

`package` produces a per-user Windows installer, extract-once ZIP, and direct `win-unpacked` executable. `test:packaged` runs the Electron scenarios against the direct packaged executable.

Close the packaged app before rebuilding it. To build and test alongside an open instance without replacing its files:

```powershell
npm run build
npx electron-builder --win nsis zip --config.directories.output=release\updated
$env:DEMOSIM_EXECUTABLE = Join-Path $PWD 'release\updated\win-unpacked\Demo Simulator.exe'
npm run test:packaged
Remove-Item Env:\DEMOSIM_EXECUTABLE
```

Unit tests need no sample recordings. Electron workflow tests use two local MP4s in `Samples\` and a locally generated WebM with audio. The recordings are deliberately excluded from Git: provide two MP4 recordings before running `test:e2e` or `test:packaged`. The current sample workflow expects its first alphabetically sorted recording to have a duration of approximately 101.133 seconds; adjust that fixture metadata in `tests\e2e\demo.spec.ts` when substituting recordings.

Workflows cover document lifecycle and cancellation, old-format migration, drag/reorder, marker move/delete/cancel, keyboard alternatives, responsive layout, frame reference comparisons, silent playback, preview cue stops, focus handling and one-step next-video playback.

For native window startup measurements:

```powershell
.\scripts\measure-startup.ps1 -Executable '.\release\win-unpacked\Demo Simulator.exe'
```

Import limits: 32 GiB compressed/expanded project archive, 20,000 entries, and 16 MiB manifest. Unsafe paths, symlinks, duplicate paths, unsupported schemas and missing references are rejected.

## Project structure

| Location | Purpose |
| --- | --- |
| `src\main` | Electron lifecycle, native dialogs, project storage and media access |
| `src\shared` | Versioned schemas and typed IPC contracts |
| `src\renderer` | React editor, timeline, presentation player and styles |
| `tests` | Unit and Electron workflow tests |
| `scripts` | Packaging validation, startup measurements and bundled license notices |

The renderer is sandboxed with context isolation and no Node integration. A narrow preload bridge handles local file operations. Imported media is managed locally; saving creates a portable archive rather than referencing the original recording path.

## Limits

MP4 (H.264/AAC) and WebM are supported subject to runtime decoding capabilities. HTML video can transiently overshoot before seeking back to a pause point; it is not a frame-exact editing engine. Verify your recording on the demo machine, including physical Alt-Tab and monitor placement.

Recorded-cursor removal, recording, trimming, compositing, transcoding, and cloud services are not included. **A cursor baked into a recording remains visible.**

## License

Licensed under the [MIT License](LICENSE). Third-party dependencies retain their own licenses.
