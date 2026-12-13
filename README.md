# Demo Simulator

Live demos can go wrong. Prerecorded videos avoid surprises, but they don't wait while you explain a step or answer a question.

**Demo Simulator gives you the reliability of a recording with control over the pace.** Add pause points to your videos, keep talking points in presenter notes, and resume when you're ready. Jump back to revisit a step without restarting.

Arrange several videos into one walkthrough and keep the recordings, pause points, and notes together in a portable `.demosim` file. Everything runs locally, with no account, uploads, or internet connection. Playback is silent, leaving the narration to you.

Presenting with PowerPoint? On Windows and macOS, [PowerPoint integration](docs/user-guide.md#play-demos-from-powerpoint) lets you trigger a demo automatically from a slide, play it with your pause points, and return to the slideshow when you're done.

![Demo Simulator editor with video pause points and presenter notes](docs/screenshot.png)

## Download

Get the latest build from [Releases](https://github.com/markrussinovich/DemoSimulator/releases/latest). No installer or Node.js is required.

| Platform | Download | Run |
| --- | --- | --- |
| Windows (Intel/AMD) | `DemoSimulator-<version>-win-x64.zip` | Extract the whole ZIP and run `DemoSimulator.exe` |
| Windows on ARM | `DemoSimulator-<version>-win-arm64.zip` | Extract the whole ZIP and run `DemoSimulator.exe` |
| macOS (Apple Silicon and Intel) | `DemoSimulator-<version>-mac-universal.zip` | Extract, drag **Demo Simulator.app** to **Applications**, and open it |

Windows executables are code-signed and timestamped; SmartScreen may still warn about a new download. The macOS app is Developer ID–signed and notarized by Apple (macOS downloads start with v1.1.14). To check it:

```sh
spctl -a -vv -t exec "/Applications/Demo Simulator.app"
```

Expect `accepted` and `source=Notarized Developer ID`. Never disable Gatekeeper or strip quarantine to get past a failed check.

## Quick start

1. Choose **New project**, name it, and choose **Add video** (MP4, MOV, or WebM).
2. Seek to a moment and choose **Add pause point**. Add notes with **Presenter notes**.
3. **Save** to a `.demosim` file.
4. Choose **Play project**. Press Space or click to start and to continue past each pause. Escape returns to the editor.

Start with cursor-free recordings: Demo Simulator can't remove a cursor captured in a video.

## Documentation

- [User guide](docs/user-guide.md): editing, presenting, presenter screens, and PowerPoint integration
- [Building and testing](docs/building.md): running from source, packaging, and the test suites
- [Signed releases](docs/releasing.md): the release workflow and Windows/Apple signing setup
- [Privacy policy](PRIVACY.md): local data access, storage, retention, deletion, and PowerPoint integration

## Development insights

The [development session insights (PDF)](insights/report.pdf) cover how this app was built, including the conversation timeline and usage estimates. It was generated with [Agent Session Insights](https://github.com/markrussinovich/agent-session-insights); download the HTML report and player from `insights` for interactive playback.

## License

[MIT](LICENSE). Third-party dependencies retain their own licenses.
