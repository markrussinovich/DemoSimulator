# Demo Simulator

Present prerecorded demos at your own pace. Add pause points, keep talking points in presenter notes, and arrange videos into a walkthrough. Save the recordings, pauses, and notes together in a portable `.demosim` file.

Demo Simulator runs on **Windows and macOS**, offline and without an account. Playback is silent so you can narrate live.

![Demo Simulator editor with pause points and presenter notes](docs/screenshot.png)

## Get started

### Install

**Windows:** Open the [latest release](https://github.com/markrussinovich/DemoSimulator/releases/latest). Download the `win-x64` ZIP for Intel/AMD PCs or `win-arm64` ZIP for Windows on ARM. Extract it and run **`Demo Simulator.exe`**. Windows release executables are code-signed.

**macOS 12 or later:** Download the Apple Silicon (`DemoSimulator-mac-arm64`) or Intel (`DemoSimulator-mac-x64`) artifact from a successful [macOS build](https://github.com/markrussinovich/DemoSimulator/actions/workflows/macos.yml). Open the DMG and drag **Demo Simulator** to Applications. These development builds are not notarized; see [macOS installation notes](docs/building.md#macos-packages).

### Make your first demo

1. Choose **New project**, name it, and **Add video** to import an MP4 or WebM recording.
2. Seek to a step you want to explain, then choose **Add pause point** or double-click the timeline.
3. Open **Presenter notes** to add talking points.
4. **Save** the project, then choose **Play project**.
5. Click or press Space to start. At each pause, explain the step and press Space to continue. Escape returns to the editor.

Add more videos and drag their rows to set the playback order. Share the saved `.demosim` file to move the demo between Windows and Mac.

## Guides

- **[Presenting](docs/presenting.md):** edit pauses and notes, use playback controls, keep notes private on a second monitor, and launch demos from PowerPoint on Windows.
- **[Building](docs/building.md):** run from source, test, package, and release Windows and macOS builds.

## License

[MIT](LICENSE). Third-party dependencies retain their own licenses.
