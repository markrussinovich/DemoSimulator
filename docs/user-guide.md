[Home](../README.md) · **User guide** · [Building and testing](building.md) · [Signed releases](releasing.md)

# User guide

- [Projects](#projects)
- [Edit the timeline](#edit-the-timeline)
- [Present](#present)
- [Present to a separate audience monitor](#present-to-a-separate-audience-monitor)
- [Play demos from PowerPoint](#play-demos-from-powerpoint)
- [Supported media and limits](#supported-media-and-limits)

On macOS, use Command wherever this guide says Ctrl for menu shortcuts (New, Open, Save).

## Projects

| Action | How |
| --- | --- |
| New project (Ctrl+N) | Creates a blank project immediately |
| Add video | Copies an MP4, MOV, or WebM file into the project; the original is never modified |
| Reorder | Drag video rows, or use **Move up** / **Move down** |
| Remove video | Removes that entry from the project only |
| Save (Ctrl+S) | Writes one `.demosim` file containing the videos, their order, pause points, and notes |
| Save as… (Ctrl+Shift+S) | Writes an independent copy |
| Open project (Ctrl+O) | Opens a `.demosim` file |
| Delete project | Moves the saved file to the Recycle Bin or Trash (unsaved projects are discarded); original recordings are untouched |

The header shows the filename and whether there are unsaved changes; New, Open, and closing warn before discarding them. You can present unsaved edits without saving first. Saving large videos shows a cancellable progress notification, and the previous file stays intact until the new one is complete.

Videos are embedded copies, so editing the original recording doesn't change the project. To update a video, re-import it and save. Demo Simulator also caches projects locally for playback and reopening, but only the saved `.demosim` file is portable.

**Previous versions.** Older `.demosim` files open directly. To import a workspace folder from the original folder-based version, choose **? > Open a previous-version workspace…**. Each playlist becomes a multi-video project, preserving its name, order, repeated entries, and pause points; standalone videos become one-video projects. When several are recovered, pick each under **Recovered project** and save it as its own file. The original workspace isn't modified.

## Edit the timeline

The editor has a single timeline with a live playhead and blue pause markers.

- **Scrub:** click or drag the timeline. The preview and time readout follow.
- **Add a pause:** double-click the timeline, or choose **Add pause point** at the playhead.
- **Edit a pause:** select its marker (or choose it from the pause-point list) to change its name or exact time.
- **Move a pause:** drag its marker; the video scrubs with it. Escape cancels the drag.
- **Delete a pause:** drag its marker off the timeline and release, press Delete/Backspace, or choose **Delete pause**.
- **Keyboard:** with a marker selected, Left/Right moves it 33 ms and Shift+Left/Right moves it one second.
- **Preview:** Play/Pause (or clicking the video) previews playback and stops at pause points; play again to continue. **Reset** returns to the start. The **1 Frame** buttons step approximately one frame and aren't exact for variable-frame-rate videos.

**Presenter notes** opens a notes panel beside the video. Each pause can have its own notes; before the first pause, and for any pause without custom notes, the panel shows the video's **Video default** notes. The panel follows the playhead. Choose an entry to jump to it, type to customize a pause, or check **Use video default** to reset it. Drag the panel's left edge to resize it.

Drag the handle below the preview to enlarge it, use Up/Down or Home/End while it has focus, or double-click it to restore automatic sizing. The preview never grows past the video's aspect ratio or 80% of the window. Panel and preview sizes are remembered between sessions.

## Present

**Play project** plays every video in order; **Play this video** plays only the selected one. Playback starts paused on the first frame by default, including demos launched from PowerPoint. Clear **Start demos paused** in **Options** to play automatically. Presentations are fullscreen by default; clear **Fullscreen presentation** for a window. Move the editor to the demo monitor before starting.

| Input | Result |
| --- | --- |
| Space | Start or resume; pause if playing |
| Right Arrow, Enter, or click the video | Start or resume (Right Arrow does not pause active playback) |
| Ctrl+Space | Pause and open the playback controls; press again to close them without resuming |
| Hold the pointer at the bottom edge for 0.5 s | Pause and open the playback controls |
| Hold the pointer at the right edge for 0.5 s | Pause and open the presenter notes |
| Space, Right Arrow, or Enter at the end of a video | Play the next video |
| Click at the end of a video | Load the next video, paused on its first frame |
| Switch to another app | Pause; returning doesn't resume |
| Escape | Return to the editor |

The playback controls include a position slider, numbered pause markers you can click to jump to, and **Start of video**, **Previous pause**, and **Play** buttons. Seeking backward re-arms the pauses after that point. Panels opened by hovering stay open while the pointer is over them and close when it leaves, without changing playback. Panels opened with Ctrl+Space stay until you close them or resume. Notes shown here are read-only and visible to anyone watching that screen.

**Pause/end indicator** (on by default) shows a small triangle in the bottom-right corner: orange at a pause point, red at the end of a video. In **Options**, check **Show indicator on every pause** to also show orange on the initial frame, manual pauses, and focus-loss pauses. Indicators are never shown on a separate audience monitor.

The **Options** gear beside Help groups playback and PowerPoint settings, including fullscreen and the pause/end indicator. Save applies them; Cancel or Escape discards edits. Options are remembered on this computer, independently of project files, and can't be changed while presenting.

The mouse pointer is hidden over the video and appears only over open panels. Videos are always muted (original audio is preserved in the file), and the last video holds its final frame rather than looping.

## Present to a separate audience monitor

To keep notes and controls private:

1. Extend your desktop rather than mirroring it: Windows **Win+P > Extend**, or **System Settings > Displays** on macOS.
2. Keep the editor on your screen and choose the other monitor under **Presentation display**.
3. Choose **Play project** or **Play this video**.

The audience sees only fullscreen video. The editor's player becomes the remote control: its timeline, Reset, Play/Pause, frame steps, pause selector, and presenter notes all follow the audience view. Select a pause or notes entry to jump there; at the end of a video, Play becomes **Next video**. Editing is disabled until you stop. Space, Right Arrow, and Enter (outside text fields and other controls) also control the audience. Right Arrow still seeks when a timeline slider has focus. Moving between Demo Simulator's windows doesn't pause playback; switching to another application does.

**Stop presenting** or Escape ends the presentation, as does disconnecting the audience monitor or moving the editor onto it. Afterward, the editor selects the video you stopped in, or the next one if a video had just finished. This also applies to single-screen presentations.

## Play demos from PowerPoint

Demo Simulator can reveal a video automatically when a slideshow reaches a trigger slide. This works on Windows and macOS with the desktop version of PowerPoint.

**Set up a deck**

1. Add a visible line such as `Demo: ACI` to a slide, where `ACI` is a video's name in your project. Matching ignores case. Text boxes, grouped shapes, and table cells work; a slide with several demo lines, or a name that matches several videos, is rejected.
2. Optionally, launch demos from a button instead: put the trigger on its own (optionally hidden) slide, link a button to it with **Place in This Document**, and add a button on the trigger slide that links back.

**Present**

1. Start Demo Simulator, open the saved project, and click **Slide listener** to arm it. The button fills with color while armed; hover over it for slideshow status, or click it again to disarm. On macOS, allow Demo Simulator to control PowerPoint. If you denied it, enable it under **System Settings > Privacy & Security > Automation** and arm again.
2. Run the slideshow. Arriving at a trigger slide reveals that video, with its pause points, over the slideshow. By default it waits on the first frame: press Space, Right Arrow, or click to play. Clear **Start demos paused** in **Options** for automatic playback.
3. After the video ends, click or press any key (including Space or Right Arrow) to return. The slideshow advances to the next slide if it's still on the trigger slide. Pressing Escape or **Stop presenting** before the end returns without advancing.

With Presenter View on a separate monitor, the video fills the slideshow monitor without controls, notes, or indicators. Otherwise it plays over the slideshow using your **Fullscreen presentation** and **Pause/end indicator** settings, with the usual hover panels. The editor stays minimized; restore it from the taskbar or **Window > Demo Simulator** if you need its controls.

In **Options > PowerPoint**, set **Launch delay (seconds)** from 0 to 60 to let the trigger slide settle before switching (default 0). Leaving that slide, losing slideshow observation, or disarming cancels a pending launch; re-enter to try again. Enable **Fade from slide into demo** for a 250 ms fade from a snapshot of the slideshow display into the video's first frame. If automatic playback is enabled, it begins after the fade. Reduced-motion settings suppress the visual animation.

Snapshots can include anything visible on the slideshow display, so keep unrelated windows off it. They stay in memory only, are not saved or uploaded, and are released after the transition or when playback closes. On macOS, enable **System Settings > Privacy & Security > Screen Recording** for Demo Simulator. If permission or capture is unavailable, the demo opens without a fade.

**Good to know**

- Demo Simulator must be running and armed; it attaches to PowerPoint but never starts it. Arming isn't remembered between launches.
- Arming while already on a trigger slide doesn't start the video; leave the slide and return.
- Clicking the armed **Slide listener** button, opening another project, saving to a different file, or quitting all disarm it.
- To present on another computer, copy the `.demosim` file there, open it, and arm. Triggers use video names, not file paths. If you move or rename the project, reopen it and arm again.
- If automation is unavailable, play the project manually.

## Supported media and limits

- MP4 (H.264/AAC), MOV (H.264), and WebM play if the system can decode them. MOV files using other codecs, such as ProRes, need conversion to H.264.
- Playback can briefly overshoot a pause point before snapping back; this is not a frame-exact editor.
- Demo Simulator doesn't record, trim, transcode, or remove a cursor captured in a recording. Dismiss on-screen dialogs and turn off cursor capture before recording, and check each clip before importing it.
- Rehearse on the presentation machine, including monitor placement and app switching.

---

[Home](../README.md) · **User guide** · [Building and testing](building.md) · [Signed releases](releasing.md)
