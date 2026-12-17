<div align="center">
  <img src="assets/icon.png" width="72" alt="">
  <h1>Control</h1>
  <p><strong>A personal time tracker for Windows</strong></p>
  <p>Pick a day. See which apps you used, when you switched between them, and where your browser time went.</p>
  <p><a href="https://github.com/redukeee-hse/control/releases/download/v0.5.3/Control-Setup-0.5.3.exe"><img src="docs/download.svg" width="302" height="48" alt="Download Control for Windows x64"></a></p>
  <p><sub><a href="https://github.com/redukeee-hse/control/releases/tag/v0.5.3">v0.5.3 · Release notes and SHA-256</a> &nbsp; · &nbsp; Russian UI &nbsp; · &nbsp; Unsigned installer</sub></p>
  <p><a href="#try-it">Try it</a> &nbsp; · &nbsp; <a href="#how-time-is-counted">How it works</a> &nbsp; · &nbsp; <a href="#privacy">Privacy</a> &nbsp; · &nbsp; <a href="#how-control-was-made">About the project</a></p>
</div>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/light.png">
  <img src="docs/day.png" width="100%" alt="Daily overview showing a timeline, time by app and a breakdown of websites in Comet">
</picture>

<p align="center"><sub>Control 0.5.3 · All screenshots use generated demo data.</sub></p>

## Why Control

I wanted to look back at yesterday and see where my time went. A total for the browser only answered part of that question. An hour on a course and an hour on social media looked identical. That’s why Control lets me open a day, see the apps I used and break down time in Comet by website.

## Explore a day

| [Reports](docs/reports.png) | [Goals](docs/goals.png) |
| --- | --- |
| [![Time by application in a selected period](docs/reports.png)](docs/reports.png) | [![Daily targets and website limits](docs/goals.png)](docs/goals.png) |
| Choose a date range, inspect sessions and export a CSV. | Set a daily target or a limit for an app or website. |

Use the [weekly view](docs/week.png) to compare days. For work that spans several apps, start a [task timer](docs/tasks.png) and group related tasks by project.

## Try it

**Install on Windows x64.** [Download the installer](https://github.com/redukeee-hse/control/releases/download/v0.5.3/Control-Setup-0.5.3.exe) and run it. The installer is unsigned, so Windows may display a SmartScreen warning. You can compare the file’s SHA-256 with the [release notes](https://github.com/redukeee-hse/control/releases/tag/v0.5.3) before running it.

**Preview without tracking.** Download the repository and open [renderer/index.html](renderer/index.html) in a browser. The preview generates sample activity in memory. You can explore the timeline without installing Electron or reading your Windows activity.

**Run from source.** Use Windows x64, Node.js 24 and npm. The build script uses the 64-bit .NET Framework C# compiler and WPF assemblies installed with Windows.

```powershell
git clone https://github.com/redukeee-hse/control.git
cd control
npm ci
npm start
```

Tracking starts when the desktop app opens. Use **Пауза** to pause it. Closing the window leaves Control in the system tray. Choose **Выход** from the tray menu to quit.

| Command | Result |
| --- | --- |
| `npm test` | Run the tracker and exclusion tests. |
| `npm run pack` | Build an unpacked Windows app for local testing. |
| `npm run dist` | Build an installer and a portable executable in `dist/`. Local builds are unsigned by default. |

## How time is counted

The [Windows adapter](src/win.js) identifies the foreground app. The [tracker](src/tracker.js) keeps totals in seconds and groups activity into minutes for the timeline. Locking the PC stops tracking. After the idle timeout, an active YouTube tab in Comet can still count as viewing time. Control does not check whether the video is playing.

With Comet tracking enabled, a [C# helper](scripts/CometAddress.cs) reads the active address using Windows UI Automation. It passes the hostname to Control. Background tabs do not get their own time. Website time is part of the browser total, so adding the two would double-count it.

## Privacy

Control works without an account. The [local store](src/store.js) saves app names and executable paths, daily activity, tasks and settings as **unencrypted JSON** in `%APPDATA%\control-tracker\data` by default. Website history stores hostnames. Site icons come from Comet’s local favicon cache.

Use **Настройки → Не учитывать** to exclude an app. Review exports, logs and screenshots before sharing them. They can reveal your activity even when the underlying files stay on your computer.

## How Control was made

I came up with the idea, explained why I wanted it and described how it should work. AI tools designed the interface and wrote all of the code, including the tests. I used the app on my own PC and gave feedback that shaped each revision.
