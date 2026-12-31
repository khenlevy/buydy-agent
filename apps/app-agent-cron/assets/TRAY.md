The macOS menu-bar helper on Apple Silicon is a native arm64 build of
`felixhao28/systray-portable` at commit `6eddc917bf39fcc0d95b57a0741d0c065fbd1e23`.
`systray2@2.1.4` ships only an x86_64 `tray_darwin_release`, which this Mac
cannot run without Rosetta.

SHA-256 of `tray_darwin_arm64`:
`4b3bf8dded8b41a709b6b2c70488e1b49a617fd9be519e7f237f4503905eee58`

## Icon

The tray icon is the B of Buydy. `tray-b.svg` is the source. macOS uses `trayTemplate@2x.png`: 36 px
marked 144 dpi, so it draws at 18 pt and stays sharp on Retina. `trayTemplate.png` (16 px) and
`tray.ico` (one 32 px PNG, Windows) are rendered from the same SVG with `@resvg/resvg-js` and
system fonts. macOS shows the PNG as a template icon, so it follows the menu bar's color.

## Item dots

`tray-dot-*.svg` are the sources of `trayDot-*@2x.png` (32 px, Windows; macOS draws them as text).
Green: working. Blue: loading. Orange: paused, or needs attention. Red: signed out or not trading.
