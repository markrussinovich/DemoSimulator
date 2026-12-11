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
3. Extract the entire ZIP into a folder, keep its files together, and run **`DemoSimulator.exe`**. No installer, Node.js, or source checkout is required.

The executable inside each release ZIP is code-signed and timestamped. To inspect its signature, right-click `DemoSimulator.exe`, choose **Properties > Digital Signatures**, select the signature, and choose **Details**. Windows should report that the digital signature is OK. SmartScreen may still show a reputation warning for a new download.

If no release is listed, the first signed build has not yet been published.

### Download the signed macOS build

1. Open the [latest release](https://github.com/markrussinovich/DemoSimulator/releases/latest).
2. Download `DemoSimulator-<version>-mac-universal.zip`. The same download runs on **Apple Silicon and Intel Macs**.
3. Extract the ZIP, drag **Demo Simulator.app** into **Applications**, and open it.

The release app is Developer ID-signed, timestamped, and notarized by Apple, with the notarization ticket attached for offline verification. macOS can still show its normal first-open confirmation and request Automation permission for PowerPoint. Do not disable Gatekeeper or remove quarantine to bypass a failed verification. macOS downloads are available starting with v1.1.14.

To inspect the signature, run this in Terminal after moving the app to Applications:

```sh
spctl -a -vv -t exec "/Applications/Demo Simulator.app"
```

It should report `accepted`, `source=Notarized Developer ID`, and `origin=Developer ID Application: MARK EUGENE RUSSINOVICH (TARB95G26L)`.

### Run from source

Prerequisites: Windows or macOS, Git, and Node.js 22.12 or later with npm. PowerPoint integration requires the installed desktop version of Microsoft PowerPoint.

On Windows:

```powershell
git clone https://github.com/markrussinovich/DemoSimulator.git
Set-Location DemoSimulator
npm ci
npm run build
npm start
```

On macOS:

```sh
git clone https://github.com/markrussinovich/DemoSimulator.git
cd DemoSimulator
npm ci
npm run build
npm start
```

Dependency installation requires internet access; the built application runs offline.

Select **New project**, give it a name, and choose **Add video**. Seek to a point, select **Add pause point**, then **Save**. Choose **Play project**, click the video to start, and click again or press Space at each pause to continue.

### Build a Windows application

```powershell
npm run package
& '.\Demo Simulator.cmd'
```

Packaging creates the direct application, an installer, and an extract-once ZIP in `release\`. Build outputs and sample recordings are not checked into this repository.

### Build and launch a macOS application

```sh
npm run build
npx electron-builder --mac --dir --config.mac.identity=-
open "release/mac-arm64/Demo Simulator.app"
```

The path above is for Apple Silicon; on an Intel Mac, use `release/mac/Demo Simulator.app`. This creates a local, ad-hoc-signed app, not an Apple Developer ID-signed or notarized distribution. Add `--universal` to build both architectures in `release/mac-universal/Demo Simulator.app`. Close the packaged app before rebuilding it; launch it again afterward to load main-process changes. Keep recordings and test decks outside the checkout, for example in a folder under Documents.

### Launch a packaged Windows build

Run **`Demo Simulator.cmd`** from this source folder after packaging, or open **`release\win-unpacked\DemoSimulator.exe`** directly.

For another machine, install **`release\Demo Simulator Setup 1.1.1.exe`**, then use its desktop/Start menu shortcut. Alternatively, extract the 1.1.1 ZIP **once**, keep the extracted files together, and run `DemoSimulator.exe`. Node.js is not needed.

**Do not use the old `Demo Simulator 1.0.0.exe` portable launcher.** That format decompresses Electron into a temporary directory every time it starts, causing the long delay. The new installer and extract-once ZIP avoid this. Startup also no longer waits for the previous project to load before showing the editor shell. Local builds are unsigned; use the signed release downloads above for a signed executable.

Measured interactive launches of the final package were **0.3–1.6 seconds**, compared with **16.2 seconds** for the old portable launcher. Restoring a saved three-video project and decoding its preview took **0.57 seconds**. The first launch immediately after a fresh build was **4.6 seconds**, so startup is not guaranteed to be instantaneous under all conditions. Bundled startup dependencies also reduce the application archive from 14.8 MB to 0.49 MB.

## Create, save and open

1. **New project** (Ctrl+N): creates a blank project immediately, with no workspace setup.
2. Name the project and **Add video**. Imported MP4/WebM/MOV files are copied; originals are never edited.
3. Drag video rows to reorder them, or select a video and use **Move up / Move down**. **Remove video** removes only that entry from the project.
4. **Save** (Ctrl+S): choose a `.demosim` file on first save. The single file includes the videos, their order, and all pause points. Later saves update it.
5. **Open project** (Ctrl+O): open a `.demosim` file. **Save as...** (Ctrl+Shift+S) writes an independent copy without changing the prior file.

The header shows saved/unsaved status and the filename. New/Open and closing warn about unsaved edits. Presentation can use unsaved edits without forcing a save. Saving large videos takes time; a floating progress notification allows cancellation and the prior saved file remains intact until the new archive is complete. Progress and error notifications do not move the editor controls.

Projects are cached locally for media playback and reopening after launch. These caches are not the portable project file; use **Save** to preserve and share edits.

Imported videos are embedded copies: editing or replacing the original MOV/MP4/WebM does not update an existing project. Reimport the revised recording and save the project. On Mac, use Command+N, Command+O, and Command+S for New, Open, and Save.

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

Drag the handle below the video preview down to enlarge it, including while presenting on another monitor. Its height is remembered across runs and capped at the video's aspect-ratio height for the available width (or 80% of the window height, if smaller). The cap adjusts when the window, notes panel, or video changes. You can also focus the handle and use Up/Down, or Home/End for the smallest/largest size. Double-click it to restore automatic sizing. When enlarged, the editor panel scrolls to keep the timeline and controls accessible.

By default, the preview scales to the available window instead of pushing controls below it. Video margins are black in both the editor and player, in light and dark themes. The video list scrolls within its panel; there are no Prev/Next page controls. Pause details use a single inspector rather than an ever-growing form. With automatic preview sizing, all editor controls fit without page scrolling at the supported minimum window size.

## Present

**Play project** plays every video in order. **Play this video** presents only the selected video. Both start on the opening frame, paused, and honor authored pause points. **Fullscreen is enabled by default**; clear the checkbox for windowed presentation. Move the editor to the intended demo monitor before starting.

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

The playback controls show pause markers and a draggable position slider, with **Start of video**, **Previous pause**, and **Play** buttons. Click a numbered pause to seek there. **Play** or **Space** resumes; keyboard-opened controls slide away, while hover-opened controls stay until the pointer leaves. Seeking backward rearms later pauses; seeking to a pause resumes past that pause. At a non-final video's end, **Next video**, **Space**, or **Enter** loads and plays the next video. Clicking the video instead advances to the next video's first frame and pauses there without the pause/end indicator; click again or press **Space** or **Enter** to start it. The completed video holds its actual final frame until you advance.

Hover-opened panels stay open while the pointer is inside, including after resuming playback or changing focus, and slide away when it leaves without changing playback. The notes' **Close** button explicitly dismisses them. Ctrl+Space-opened controls stay open until dismissed or playback resumes. The read-only presentation notes show the latest reached pause's notes (including inherited defaults) and use the editor's remembered width. Notes opened this way are visible on the presentation screen.

During presentation, the real OS cursor stays hidden over the video, including while paused. It appears only over an open timeline or notes panel and error-recovery buttons; the editor keeps its normal cursors. Video playback is always muted in both the editor and player; original audio tracks remain intact in the project files. The final video holds its last frame; it never loops automatically. Use the playback controls to return to its start, or exit and play again.

Mouse movement and clicks still work while the cursor is hidden. A stationary pointer or permission dialog visible inside the recording is part of the video, not a live control; Demo Simulator cannot remove either. Dismiss recording-related dialogs before capturing, disable cursor capture, and inspect the resulting clip before importing it.

### Private presenter screen and audience monitor

Use Windows **Extend** display mode (Win+P), not Duplicate, or configure an extended rather than mirrored display in macOS **System Settings > Displays**. Keep the editor on your presenter screen, choose another monitor under **Presentation display**, then select **Play project** or **Play this video**.

The audience monitor shows only fullscreen video, with no controls, notes, or status messages. Your **main player** controls it directly: the existing video, timeline, Reset, Play/Pause, frame-step buttons, pause selector, and Presenter notes all follow audience playback. There is no separate presentation toolbar, timeline, or video preview. Drag the handle below the video to resize it; the height is remembered. The audience window owns playback and authored pauses; the main player's muted video follows it.

While presenting, scrub the main timeline, select a pause marker or notes entry to seek, or use **Previous pause**. At a video's end, the main Play button becomes **Next video**; the final video stays stopped. Presenter notes are read-only and video/cue/order editing is disabled until you stop, so the one set of controls always matches what the audience sees. The presentation keeps its original snapshot even if you open a different project. Space/Enter outside text fields and buttons also control the audience. Moving focus between the two windows does not pause; switching to ZoomIt or another application pauses without automatically resuming.

**Stop presenting** or Escape closes the audience window. When returning to the same project, the editor selects the current video after a mid-video stop, or the next video after an end; it stays on the final video if there is no next one. This selection behavior also applies to single-screen presentation. Reordered videos are matched by identity; a removed video or a different open project is not selected. Disconnecting the audience monitor or moving the editor onto it stops presentation.

### Play a demo from PowerPoint (Windows and macOS)

Start Demo Simulator, open your saved project, and choose **Arm slide listener**. Put a visible line such as **Demo: ACI** on a PowerPoint slide, using the video's name from that project. Entering that slide during Slide Show starts only that video, with its authored pauses, in a video-only overlay without bringing the editor forward. Names are matched case-insensitively; ambiguous names or multiple demo lines are rejected. Text boxes, grouped text, and table cells are supported.

To launch from a button, put the trigger text on a separate slide and link a shape or button to it using PowerPoint's **Place in This Document** option. You can hide the trigger slide from normal progression and add a Return button linking back. No external application hyperlink, macro, or add-in is needed.

PowerPoint-triggered playback automatically follows PowerPoint's layout, independently of Demo Simulator's **Presentation display** selection. When **Presenter View** and the slideshow occupy different monitors, fullscreen video covers PowerPoint's slideshow monitor without exposing controls, notes, or pause/end indicators. Otherwise playback uses a single-screen overlay on the slideshow monitor (or Demo Simulator's monitor if detection is unavailable), following the **Fullscreen** checkbox and the saved **Pause/end indicator** setting just like normal playback. Hover at the bottom edge for playback controls or the right edge for notes; the panels pause playback when opened and stay open until the pointer leaves, even after **Play** or **Space** resumes. The existing main player stays minimized; restore it from the Windows taskbar or macOS **Window > Demo Simulator** if you need its controls or private notes. Unsaved edits and existing playback require confirmation before replacement.

Automatic layout detection uses native window geometry rather than localized window titles. Windows converts physical window bounds to Electron display coordinates for mixed-DPI displays; macOS uses native display points. The slide observer refreshes the layout alongside slide text, so demo launch reuses the latest detection. Unavailable or ambiguous layout detection falls back to single-screen playback.

After the final video ends, click anywhere in the video overlay or press a key, including Space or Right Arrow, to dismiss it and return to PowerPoint. While the listener remains armed, this also advances the original slideshow to its next slide, but only if it is still on the slide that triggered the demo. PowerPoint's normal end-of-show behavior applies if that was the last slide. The dismiss input is consumed rather than forwarded to the slideshow, so it does not advance twice. Escape or **Stop presenting** before the video finishes returns without advancing. The editor stays minimized when returning to PowerPoint. Windows may restrict foreground activation; if it cannot be restored, switch back to PowerPoint manually.

Demo Simulator must already be running and explicitly armed. The listener attaches to an existing PowerPoint instance through Windows COM automation or macOS Apple Events; it does not start PowerPoint or change system security settings. On Mac, allow the request to control Microsoft PowerPoint. If denied, enable it under **System Settings > Privacy & Security > Automation**, then re-arm the listener. When running from source, the request may be attributed to Electron or the terminal host. Accessibility and Screen Recording permission are not required. If automation is unavailable, use manual playback. Arming while already on a trigger slide does not start playback: leave and re-enter it. Repeated polling, temporary automation interruptions, and stopping on the same slide do not restart the demo. Triggers encountered during an existing audience presentation or file operation are ignored. **Disarm slide listener** stops observation; changing projects, saving to a different file, or quitting also disarms it. Arming is not retained between app launches.

Arming prepares an uncached single-project file before listening. Subsequent launches reuse its validated extracted media while the saved file and loaded catalog remain unchanged; an externally changed file is reloaded. Slide and layout detection poll every 100 ms on Windows and 250 ms after each native query on Mac; creating the video window and decoding its first frame still take a small amount of time. On Mac, the overlay covers the slideshow without entering a separate fullscreen Space, and Demo Simulator remains available in the Dock and Command+Tab. Playback starts on the trigger slide; do not advance again to start it. The observer retries if a slide changes while its text is being read, avoiding mismatched trigger and return-slide identities.

To use the deck on another computer, copy the `.demosim` project there, start Demo Simulator, open it, and arm the listener. Trigger slides reference video names, not file paths. If you move or rename the project file, reopen it and re-arm the listener.

## Delete a project

Choose **Delete project** after **Save as...** in the toolbar and confirm. Saved `.demosim` files move to the Windows Recycle Bin or macOS Trash; unsaved projects are discarded. Original video recordings and other recovered projects are preserved. Deleting the last open project returns to the welcome screen.

## Previous projects

Old `.demosim` archives open directly. For the original folder-based version, choose **? > Open a previous-version workspace...** and select its folder.

Each previous playlist becomes a multi-video project, preserving its name, order, repeated entries, and pause points. Standalone videos become one-video projects. When several projects are recovered, select one in **Recovered project** and save each as its own `.demosim` file. Original workspace manifests and recordings are not rewritten.

## Development insights

Explore the [development session insights (PDF)](insights/report.pdf), including the conversation timeline and usage estimates. The report was generated with [Agent Session Insights](https://github.com/markrussinovich/agent-session-insights).

Raw session snapshots and machine-specific discovery data are not included. Download the HTML report and player from `insights` for interactive playback.

## Signed releases

The Release workflow builds, tests, signs, and publishes portable x64 and ARM64 Windows ZIPs and one universal macOS app ZIP when application changes reach `main`. Documentation and insights-only changes do not create releases. All three downloads share one version and are published only after both platforms pass. Missing signing or notarization configuration fails the release instead of shipping unsigned or publishing only one platform.

Windows uses Azure Artifact Signing with GitHub OIDC and the `release` environment. macOS uses a Developer ID Application certificate, hardened runtime, and Apple notarization with an App Store Connect team API key. Both the main app and its helpers retain the Electron and PowerPoint entitlements in `scripts/entitlements.mac.plist`.

Versioning follows [SemanticStart](https://github.com/markrussinovich/SemanticStart): `package.json` sets the major/minor release line and minimum patch. The workflow selects the next patch after the highest existing tag on that line, or uses the package version if the line has no releases. Change the package version to start a new release line. Repeat push events for an already released commit are skipped.

To request an explicit version or rehearse a draft release:

```powershell
gh workflow run release.yml -f version=1.2.0 -f draft=true
```

Leave `version` blank to select the next patch automatically. Signing and signature/timestamp verification happen before ZIP creation and SHA256 checksums. The macOS job also verifies both CPU architectures, the stapled notarization ticket, and Gatekeeper acceptance. ZIP creation uses `ditto` to preserve the app bundle, executable permissions, and symbolic links. The publishing job checks all three downloads against their checksums before creating or updating the release. Windows downloads contain the executable and supporting files; the macOS download contains the complete `.app`. Neither is an installer. Local builds are not signed by this workflow.

### One-time Apple signing setup

An Apple Developer Program membership alone is not a signing identity. Create these credentials before running the updated release workflow:

1. In **Keychain Access > Certificate Assistant > Request a Certificate from a Certificate Authority**, create a CSR using **Saved to disk**. As the account holder, open [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/certificates/list), create a **Developer ID Application** certificate using that CSR, download the `.cer`, and import it into the same Mac's keychain. Do not choose Apple Development or Mac App Distribution. A Developer ID Installer certificate is not needed for this ZIP distribution.
2. In Keychain Access **My Certificates**, confirm the Developer ID Application identity expands to show its private key. Export that identity and private key together as a password-protected `.p12`. Keep an encrypted backup outside the repository. Exporting only the `.cer` is insufficient.
3. In [App Store Connect > Users and Access > Integrations > App Store Connect API](https://appstoreconnect.apple.com/access/integrations/api), request API access if necessary, then create a **Team Key** with **App Manager** access. Record its **Key ID** and **Issuer ID**, and download the `.p8` private key; Apple allows this download only once. This workflow requires a team key, not an individual key.
4. Find your 10-character **Team ID** in your [Apple Developer account membership details](https://developer.apple.com/account). It must match the Developer ID certificate's team, and the API key must belong to that team.
5. In this GitHub repository's **Settings > Environments > release**, add the following environment secrets and variable. Restrict deployment branches to `main` and configure reviewers as appropriate.

If the certificate and private key appear in Keychain but `security find-identity -v -p codesigning` does not recognize the identity, check that Apple's [Developer ID G2 intermediate certificate](https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer) is installed. Download it from [Apple PKI](https://www.apple.com/certificateauthority/) and import it into the same keychain. Leave certificate trust settings at **Use System Defaults**; do not work around a missing chain by setting **Always Trust**.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `MACOS_CERTIFICATE_P12` | Base64-encoded contents of the exported `.p12` |
| Secret | `MACOS_CERTIFICATE_PASSWORD` | Password chosen for that `.p12` export |
| Secret | `APPLE_API_KEY_P8` | Complete raw `.p8` contents, including PEM headers and newlines; not base64 |
| Secret | `APPLE_API_KEY_ID` | App Store Connect team key's Key ID |
| Secret | `APPLE_API_ISSUER` | App Store Connect team's Issuer ID (UUID) |
| Variable | `APPLE_TEAM_ID` | Developer Team ID matching the certificate |

For example, copy the certificate encoding directly to the clipboard rather than printing it:

```sh
base64 -i "/path/to/DeveloperID.p12" | pbcopy
```

Paste it only into the GitHub secret field. Never paste private keys or passwords into issues, chat, logs, or source files. Certificate/key export patterns are ignored by Git as a safeguard, not a substitute for keeping them outside the checkout.

The workflow imports the certificate into electron-builder's temporary keychain and writes the notarization key to a runner-only file with owner-only permissions. electron-builder cleans up its imported keychain, and an `always()` step removes the `.p8`. Signing errors, notarization rejection, missing tickets, or a mismatched Team ID prevent publishing.

Run a **draft** release first and inspect the Actions results before publishing it. A later run for the same version uploads into the existing release and leaves it a draft, so delete the draft (its tag is not created until publication) before running the public release, or publish the verified draft directly. To verify the extracted download on a Mac with Xcode command-line tools, from this checkout:

```sh
APPLE_TEAM_ID=YOURTEAMID \
node scripts/verify-macos-release.cjs "/Applications/Demo Simulator.app"
```

This rejects ad-hoc signatures, missing timestamps, non-universal executables, invalid notarization tickets, and Gatekeeper failures. It does not sign or modify the app. Apple setup references: [CSR creation](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/), [Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/), and [notarization](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow).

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

Dependency overrides keep the packaging toolchain on patched `cross-spawn`, `tar`, `glob` (through updated Electron archive helpers), and `minimatch` releases. Legacy consumers retain compatible minimatch 3.x/5.x APIs. The local `rimraf` dependency in `scripts/temp-cleanup` replaces only the callback/synchronous literal-path cleanup used by the legacy installer's `temp` package with Node's `fs.rm`; it is not a general-purpose rimraf or glob replacement. Keep its root dependency and `$rimraf` override together so clean installs resolve it correctly. Its compatibility tests cover both cleanup paths. After dependency changes, run `npm ci`, `npm audit`, the tests, and packaging; do not remove these overrides until upstream dependencies no longer need them.

Close the packaged app before rebuilding it. To build and test alongside an open instance without replacing its files:

```powershell
npm run build
npx electron-builder --win nsis zip --config.directories.output=release\updated
$env:DEMOSIM_EXECUTABLE = Join-Path $PWD 'release\updated\win-unpacked\DemoSimulator.exe'
npm run test:packaged
Remove-Item Env:\DEMOSIM_EXECUTABLE
```

Unit tests need no sample recordings. Electron workflow tests use two local MP4s in `Samples\` and a locally generated WebM with audio. The recordings are deliberately excluded from Git: provide two MP4 recordings before running `test:e2e` or `test:packaged`. The current sample workflow expects its first alphabetically sorted recording to have a duration of approximately 101.133 seconds; adjust that fixture metadata in `tests\e2e\demo.spec.ts` when substituting recordings.

The optional MOV workflow test uses `DEMOSIM_MOV_FILE` pointing to a local H.264 MOV recording outside the repository. It verifies import, seeking, project save/reopen, and playback.

On macOS with PowerPoint installed, set `DEMOSIM_TEST_POWERPOINT=1` and run `npx playwright test regressions.spec.ts --grep "macOS PowerPoint"` after building. These opt-in tests create and close their own temporary slideshows and verify playback within three seconds on the trigger slide, completion/advance, and early cancellation in windowed and fullscreen PowerPoint shows. Set `DEMOSIM_MOV_FILE` to test a real recording. Optionally set `DEMOSIM_POWERPOINT_FILE` to a saved deck in Documents with `Demo: <recording name>` on slide 2 and a non-trigger slide 3; tests use and remove a temporary copy beside it without modifying the original.

To test the locally packaged Apple Silicon app:

```sh
DEMOSIM_PACKAGED=1 \
DEMOSIM_EXECUTABLE="$PWD/release/mac-arm64/Demo Simulator.app/Contents/MacOS/Demo Simulator" \
DEMOSIM_TEST_POWERPOINT=1 \
npx playwright test tests/e2e/regressions.spec.ts --grep "macOS PowerPoint"
```

These workflows use isolated app profiles. The native macOS bridge also has unit coverage for grouped/table trigger text, window matching, Automation errors, cancellation, slide-transition consistency, and guarded advancement. Run it with `npx vitest run tests/powerpoint.test.ts tests/powerpoint-macos.test.ts`.

The macOS release job runs the shared packaged regressions. Synthetic secondary-monitor tests are Windows-only because macOS native fullscreen requires a real display/Space; verify multi-monitor playback on a Mac with physical displays. Native PowerPoint tests remain opt-in and are not run on hosted release runners.

Workflows cover document lifecycle and cancellation, old-format migration, drag/reorder, marker move/delete/cancel, keyboard alternatives, responsive layout, frame reference comparisons, silent playback, preview cue stops, focus handling and one-step next-video playback.

For native window startup measurements:

```powershell
.\scripts\measure-startup.ps1 -Executable '.\release\win-unpacked\DemoSimulator.exe'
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

MP4 (H.264/AAC), MOV (H.264), and WebM are supported subject to runtime decoding capabilities. MOV is a container; recordings using other codecs, such as ProRes, may need conversion to H.264. HTML video can transiently overshoot before seeking back to a pause point; it is not a frame-exact editing engine. Verify your recording on the demo machine, including physical Alt-Tab and monitor placement.

Recorded-cursor removal, recording, trimming, compositing, transcoding, and cloud services are not included. **A cursor baked into a recording remains visible.**

## License

Licensed under the [MIT License](LICENSE). Third-party dependencies retain their own licenses.
