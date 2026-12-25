# Commands

The scripts of a new project call the `react2ap` command. Run it yourself with `npx react2ap <command>`, or with
`bunx react2ap <command>`.

| Command | What it does |
| --- | --- |
| `dev` | opens the plugin in a window and follows your changes |
| `check` | checks `plugin.config.ts` and writes the types for the screen |
| `test` | checks the sound, see [Testing](testing.md) |
| `build` | makes the plugins that hosts load |
| `upgrade-blocks` | moves the blocks to their newest versions; `--dry-run` only shows what would change |
| `info` | prints the versions of the SDK and the engine |

All of them take `--json` for output that programs can read. The exit code is 0 for success, 1 for problems in the
plugin, 2 for wrong usage and 3 for an internal error.

## `dev`

Without options, the plugin runs in a window of its own with the real engine. Changes to the screen show at once. A
change to `plugin.config.ts` also changes the sound, without a compiler. [Your own blocks](own-blocks.md) are compiled
again when their files change.

| Option | What it does |
| --- | --- |
| `--mock` | shows the screen in a browser with made-up data, without the engine |
| `--format <name>` | makes a `clap`, `vst3` or `au` plugin for a DAW, in `.react2ap/dev/<name>/` |
| `--port <n>` | sets the port of the server |

With `--format`, the DAW shows the screen from the server, so keep the command running. Load the plugin again in the DAW
after a change to `plugin.config.ts`.

## `build`

Tests the plugin, builds the screen and writes the plugins to `dist/`.

| Option | What it does | Default |
| --- | --- | --- |
| `--format <list>` | chooses the formats, such as `clap,vst3` | all that the system can make |
| `--skip-tests` | leaves the tests out | |
| `--sign` | signs the plugins, see [Signing](#signing) | |
| `--out <dir>` | sets the folder | `dist` |

| Format | Made on | File |
| --- | --- | --- |
| `clap` | macOS, Windows, Linux | `<name>.clap`; on Windows and Linux in a folder with its `Resources` |
| `vst3` | macOS, Windows, Linux | `<name>.vst3` |
| `au` | macOS | `<name>.component` |
| `auv3` | macOS | `<name>.app`, which holds the Audio Unit extension and runs the plugin on its own |
| `standalone` | Windows, Linux | `<name>.exe`, or `<name>` on Linux, which runs the plugin on its own, in the folder `<name> App` with its `Resources` |

Each system makes only its own plugins, so build on each one that you release for.

The build then checks the plugins with [clap-validator](https://github.com/free-audio/clap-validator),
[pluginval](https://github.com/Tracktion/pluginval) and auval. auval is part of macOS. Install the other two yourself;
without them the build warns that a plugin was not checked. An `auv3` is not checked, because auval sees it only after
its app is installed, and there is no validator for a `standalone` program.

### Run it without a DAW

Open the app that `auv3` makes on macOS, or the program that `standalone` makes on Windows and Linux. It has settings for the audio
devices, the test signal and the tempo, and a keyboard for notes. It keeps the test signal, the tempo, whether the
keyboard is on and the values of the plugin until the next start.

### Try it in a DAW

Copy the plugin to the folder that hosts search:

| Format | macOS | Windows | Linux |
| --- | --- | --- | --- |
| CLAP | `~/Library/Audio/Plug-Ins/CLAP` | `%COMMONPROGRAMFILES%\CLAP` | `~/.clap` |
| VST3 | `~/Library/Audio/Plug-Ins/VST3` | `%COMMONPROGRAMFILES%\VST3` | `~/.vst3` |
| Audio Unit | `~/Library/Audio/Plug-Ins/Components` | | |

On Windows and Linux, copy the whole folder of the CLAP plugin.

### Linux

Plugins run on x64 systems with glibc 2.35 or later, such as Ubuntu 22.04. Their screens need GTK 3 and WebKitGTK 4.1
(`libwebkit2gtk-4.1-0` on Ubuntu and Debian) on the computer of the user, and a DAW that shows X11 windows. Without
them a plugin makes sound but has no window.

## Signing

Systems warn of plugins from unknown developers, or refuse them, so sign what you release. `react2ap build --sign`
reads its settings from environment variables, which keeps them out of the project.

| System | Variable | Value |
| --- | --- | --- |
| macOS | `REACT2AP_SIGN_IDENTITY` | the name of a Developer ID Application certificate |
| macOS | `REACT2AP_NOTARY_PROFILE` | a profile made with `xcrun notarytool store-credentials` |
| Windows | `REACT2AP_SIGN_COMMAND` | a command such as `signtool sign` with its options; the path of the file is added to it |

On macOS the plugins are also notarized by Apple. This needs Apple's command line tools. Linux has no
signatures for plugins, so `--sign` is an error there.

## Installer for Windows

New projects have an example in `installer/` for [Inno Setup](https://jrsoftware.org/isinfo.php) 6.3 or later. It also
installs WebView2, which shows the screen, on systems without it, and puts the standalone program in the start menu.

```sh
npm run installer
npm run installer:signed
```
