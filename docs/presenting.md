# Presenting with Demo Simulator

[Back to overview and getting started](../README.md) | [Building](building.md)

## Prepare your project

Add MP4 or WebM recordings and drag video rows to set their order. **Play project** presents all videos; **Play this video** presents only the selection.

### Pauses

Click or drag the timeline to scrub. **Add pause point** places a pause at the playhead; double-clicking the timeline places one where you clicked.

Select a marker to edit its name or exact time. Drag it to move it, or drag it off the timeline to delete it. Escape cancels a drag. With a marker selected, Left/Right moves it 33 ms, Shift+Left/Right moves it one second, and Delete/Backspace removes it. The pause-point dropdown helps select crowded markers.

The preview honors pause points. **Play/Pause** resumes past a held pause, **Reset** returns to the beginning, and the **1 Frame** buttons step backward or forward.

### Notes

Open **Presenter notes** to add shared **Video default** notes or notes for individual pauses. Notes follow the latest pause reached; select a notes entry to seek there. **Use video default** resets a pause to the shared notes.

Drag the notes divider to resize the panel, or the handle below the preview to resize the video. These sizes are remembered.

### Save and share

**Save** creates a `.demosim` file containing the recordings, pauses, and notes. **Save as...** creates an independent copy. Imported recordings are copied; originals are not edited.

Use Ctrl+N/O/S and Ctrl+Shift+S on Windows, or Cmd+N/O/S and Cmd+Shift+S on Mac, for New/Open/Save/Save as. **Delete project** moves a saved file to the Windows Recycle Bin or macOS Trash.

Older `.demosim` files open directly. For a folder-based workspace, choose **? > Open a previous-version workspace...** and save each recovered project separately.

## Control playback

Playback opens paused and fullscreen by default. Clear **Fullscreen** for a windowed player.

| Input | Action |
| --- | --- |
| Space | Start, resume, or pause |
| Enter or click the video | Start or resume |
| Ctrl+Space (Windows), Cmd+Shift+Space (Mac) | Pause and open playback controls; press again to close |
| Hold the mouse at the bottom edge for 0.5 seconds | Pause and open the timeline |
| Hold the mouse at the right edge for 0.5 seconds | Pause and open presenter notes |
| Switch to another application | Pause; returning does not resume |
| Escape | Exit presentation |

Use the playback controls to seek, jump to a pause, or return to the start. Keyboard-opened controls close when playback resumes; hover-opened panels stay open until the pointer leaves. Notes opened on a single screen are visible to your audience.

At a video's end, Space or Enter plays the next video. Clicking instead loads the next video paused on its first frame. The final video holds its last frame until you exit or seek.

The optional **Pause/end indicator** shows an orange triangle at an authored pause and a red triangle at a video's end. It is not shown for manual pauses or on an audience monitor. The cursor stays hidden over the video and appears over open controls.

## Keep notes private on a second monitor

1. Extend the desktop instead of mirroring it: use Win+P > **Extend** on Windows, or **System Settings > Displays** on Mac.
2. Keep the editor on your presenter monitor and select the audience monitor under **Presentation display**.
3. Start playback.

The audience sees fullscreen video without controls, notes, or indicators. Control playback and view private notes in the editor. Moving focus between these two windows does not pause; switching to another application does.

**Stop presenting** or Escape closes the audience window and returns to editing. On Mac, closing the editor leaves the app running; use its Dock icon to reopen it or Cmd+Q to quit.

## PowerPoint (Windows)

Automatic slide-triggered playback is available on Windows only. On Mac, use the normal presentation controls.

1. Start Demo Simulator, open a saved project, and choose **Arm slide listener**.
2. Add a visible line such as **Demo: ACI** to a PowerPoint slide, using the video's name.
3. Start PowerPoint's Slide Show and enter that slide. The named video plays over PowerPoint without bringing the editor forward.

Names are case-insensitive and must identify one video. Arming while already on a trigger slide does not start it; leave and re-enter the slide.

For a clickable launch button, put the `Demo:` text on a separate slide and link to it using PowerPoint's **Place in This Document** option. Hide the trigger slide if it should be skipped during normal progression. No macro or add-in is required.

Playback follows PowerPoint's monitor layout, regardless of Demo Simulator's **Presentation display**:

- With Presenter View on a separate monitor, the slideshow monitor shows fullscreen video without controls or notes. Restore the minimized Demo Simulator editor for private controls.
- Otherwise, the demo uses the slideshow monitor with the normal fullscreen, indicator, and edge-hover controls.

When the demo finishes, click or press a key such as Space or Right Arrow to dismiss it and advance PowerPoint once. This requires the listener to remain armed and PowerPoint to still be on the trigger slide. Exiting before completion returns without advancing.

**Disarm slide listener**, changing projects or the saved project path, or quitting stops the listener. Arm it again after restarting Demo Simulator. To present on another computer, open the `.demosim` file there and arm the listener. If PowerPoint automation is unavailable, use manual playback.

## Before presenting

Test playback, pause points, and monitor placement on the presentation machine. Codec support varies, and pause points and frame stepping are not frame-exact.

Playback is muted. Demo Simulator does not record, trim, transcode, or remove recorded cursors; use cursor-free recordings if you do not want a pointer visible in the video.

[Back to overview and getting started](../README.md)
