# Demo Simulator privacy policy

Last updated: December 13, 2026

This policy applies to the Demo Simulator desktop application for Windows and macOS distributed by the [Demo Simulator project](https://github.com/markrussinovich/DemoSimulator).

**Demo Simulator processes your demo content locally. It does not upload that content, send usage analytics or crash reports, or provide accounts, advertising, tracking, or cloud synchronization.** Authoring and playback do not require an internet connection. Local processing still involves accessing and storing information that may be personal or confidential.

## Information the application accesses and why

- **Videos and projects you choose to open or import.** The application reads video files and `.demosim` projects so you can edit and present them. It uses filenames, file paths, file metadata, video duration and dimensions, project and video names, pause points, and presenter notes. Imported videos are copied into an app-managed project cache; the original recordings are not modified. Embedded video copies retain their original audio even though playback is muted.
- **Workspace and preferences.** The application stores the current workspace location, saved project path, selected project, and file/catalog fingerprints so it can reopen the prior workspace and detect changed files. Local preferences include preview height, presenter-notes panel width, fullscreen mode, paused starts, pause/end indicators, and PowerPoint fade and launch delay options. Presentation options are stored in `options.json` in the application data folder. Electron, the application's desktop framework, also maintains local browser storage and caches.
- **Displays and window state.** The application reads connected display identifiers, labels, dimensions, and window/focus information to place the editor and audience view and to pause playback when focus changes.
- **Optional PowerPoint integration.** When you arm the slide listener, the application accesses running PowerPoint slideshows through local operating-system automation. This is described below.

These features do not require you to supply an identity, email address, or account. However, the videos, notes, names, slide text, and paths you use may themselves contain personal information.

## Where information is stored

**Saved projects.** A `.demosim` file is a portable archive containing the project's videos, names, pause points, and presenter notes. It is written to the location you choose. **Save as** creates a separate copy.

**Application data.** Working copies of imported media and project catalogs are stored in the application's data folder. This includes `projects` subfolders, `catalog.json`, recovery copies named `catalog.backup.json`, and a `workspace.json` file used to reopen the prior workspace. Imported media is copied to disk even before you save a `.demosim` file.

The default data folder is:

| Platform | Application data folder |
| --- | --- |
| Windows | `%APPDATA%\demo-simulator` |
| macOS | `~/Library/Application Support/demo-simulator` |

A custom `--user-data-dir` launch argument changes this location. The portable Windows distribution still uses the application data folder; its working data is not confined to the folder containing the executable.

## Retention and deletion

There is no developer-operated server copy or server-side retention period. Local data remains on your device until the application cleans it up or you delete it:

- Closing the application normally retains the current workspace cache so it can be reopened on the next launch.
- Switching to a new or different project normally attempts to remove the previous workspace cache once it is no longer in use for playback. Interrupted operations, crashes, or cleanup failures can leave cached files behind.
- Removing a video or changing or deleting notes is not a secure-erasure operation. Copied media and older catalog recovery copies may remain in the cache. Previously saved or separately exported `.demosim` files are not changed until you save over them or delete them.
- **Delete project** moves the current saved project file, if any, to the Recycle Bin or Trash. An unsaved project is discarded. When no projects remain in that workspace, the application also attempts to remove its cache and clears the remembered workspace. If other recovered projects remain, their workspace and recovery data remain. Original recordings and other saved copies are not deleted.
- To remove all of Demo Simulator's cached projects, remembered workspace, and preferences, quit the application and delete its application data folder listed above (or your custom data folder). This can permanently discard unsaved work. Deleting the application executable or app bundle alone does not clear this data.

Delete any saved `.demosim` files, original recordings, older workspace folders, and other copies separately if you no longer want them. Empty the Recycle Bin or Trash to remove files placed there. Operating-system backups, file-history tools, and synchronization services can retain additional copies under their own settings. The application does not securely overwrite deleted data.

## PowerPoint integration

The slide listener is optional and is not armed automatically between launches. While armed, it reads visible text on current slideshow slides to identify `Demo:` trigger lines and match them to video names in your project. This includes text in supported grouped shapes and table cells. It also reads slide identifiers and presentation file paths, deriving an in-memory identifier from each path.

The application reads PowerPoint process/window identifiers, window bounds, and focus information to select the presentation display and return focus. On macOS, PowerPoint automation requires your permission under **System Settings > Privacy & Security > Automation**. You can revoke that permission there.

This information is processed locally. The application does not copy PowerPoint presentation files or slide text into the saved project, maintain an on-disk history of observed slides, or transmit the observations to the developer. It can advance the slideshow after a completed demo is dismissed; it does not edit the presentation's contents.

**Optional slide fade.** If you enable **Fade from slide into demo**, the application requests display thumbnails locally and uses a snapshot of the slideshow display for the transition. A snapshot can include other visible windows or personal content on that display. The thumbnails and transition image are held in memory only, are not written to project files or saved as screenshots, and are not transmitted. The transition image is released after the fade or when playback closes. On macOS, this requires Screen Recording permission under **System Settings > Privacy & Security**; you can revoke it there. Without permission or a usable capture, playback opens without a fade.

Click the armed **Slide listener** button or quit the application to stop observation. Opening another project or saving to a different project file also disarms the listener.

## Transmission, sharing, and other software

Demo Simulator does not send your videos, notes, project data, file paths, PowerPoint observations, or usage information to the developer or third parties. It does not sell this information or automatically attach it to support requests.

You control any sharing of `.demosim` files and recordings. A project you share contains its embedded videos and presenter notes; anyone with access to that file can access that content. Notes shown during playback may also be visible to your audience, depending on your presentation settings.

Files you place on network drives or in cloud-synchronized folders may be transferred by your operating system or storage provider. PowerPoint, operating-system services, GitHub downloads and issue pages, and package managers have their own data practices. Those activities are separate from Demo Simulator's local processing.

## Protecting local data

Demo Simulator does not encrypt project archives or its application data folder. Access depends on your device's file permissions and other protections. Use appropriate access controls, disk encryption, and backup/sharing settings for sensitive material. Do not treat a `.demosim` file as a protected or password-encrypted container.

## Questions and policy changes

For questions about this policy, use the project's [GitHub issue tracker](https://github.com/markrussinovich/DemoSimulator/issues). Issues are public; do not include private recordings, presenter notes, credentials, or other sensitive information.

Changes to this policy will be published at this same URL with an updated date. The repository's file history records earlier versions.
