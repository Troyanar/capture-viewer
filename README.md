# Capture Viewer

A lightweight desktop viewer for capture cards, built as a slim replacement for Elgato Studio when all you want is to *watch and hear* your console. Tested with the Elgato Game Capture 4K60 Pro MK.2; any card that shows up as a video input should work (the device is matched by name, see `MATCH` in `app.js`).

Not affiliated with Elgato or Corsair.

## Features

- **Video:** 1080p60 or 4K60 straight from the card; scaling modes fit / fill / stretch / 1:1.
- **Audio:** volume 0–200 %, mute, audio delay 0–500 ms (lip sync), balance, level meter, selectable output device.
- **View modes:** starts maximized with a normal window frame (taskbar stays visible), borderless fullscreen, picture-in-picture, always on top. The control bar and cursor hide after 2.5 s without mouse movement.
- **Clips:** instant replay (save the last 30/60/120 s) and manual recording, saved as MP4 (H.264 + AAC) to `Videos/Capture Viewer` (folder can be changed).
- Settings are remembered between sessions.

## Keyboard shortcuts

| Key | Action |
|---|---|
| F / F11 / double-click | Fullscreen |
| Esc | Leave fullscreen / close panel |
| P | Picture-in-picture |
| T | Always on top |
| M | Mute |
| ↑ / ↓ | Volume ±5 % |
| C | Save instant replay clip |
| R | Start/stop recording |
| H / right-click | Toggle control bar on/off (stays off until toggled back) |
| Click into picture | Close open panels |

Only one app can use a capture card at a time: close Elgato Studio / OBS before starting.

## Run from source

    npm install
    node node_modules/electron/install.js   # only if npm skipped Electron's download
    npm start

## Build

    npm run dist

Windows output in `dist/`: NSIS installer (per-user, no admin) and a portable EXE. Builds are unsigned, so SmartScreen will warn on first start.

## Linux

The capture card needs a V4L2 driver on Linux. Build on a Linux machine with `npm run dist -- --linux` (AppImage and deb). Not tested on Linux yet.
