# Web PCD Viewer

[Chinese](README.zh-CN.md) | English

A fast, no‑build, in‑browser point‑cloud viewer (PLY) with an optional Node.js server for browsing folders, listing files, and streaming large datasets.

## Features

- PLY support
  - ASCII and binary_little_endian PLY parsing (positions + optional RGBA colors)
  - Bounding sphere/center computed on load
- Rendering and interaction
  - WebGL point rendering (round/square), size slider, dark UI theme
  - Arcball and Turntable camera modes (camera up: Y or Z)
  - Pivot (rotation center): origin / cloud center / custom
  - World axes (solid) and pivot axes (dashed) overlays
  - Optional ground grid (size/step/height)
  - Preserves camera pose and point size when switching files
- File browsing
  - Local: Import files or folders (.ply)
  - Server: folder tree + file list (root shows recursively, sub‑dirs show one level)
  
- Robustness
  - Graceful errors + timeouts for missing/unmounted files and network fetches
  - Path‑safe, symlink‑aware listing on the server (dedupes files by realpath)

## Quick Start

You can use the viewer in two ways: 1) local only (open a file), or 2) with the Node server (browse a dataset folder).

### 1) Local (static server, no API)

Modern browsers often block ES module scripts when opened via `file://`.
Run a lightweight static server, then open the page over `http://`:

```bash
# Option A: Python 3
python3 -m http.server 8080
# Option B: Node
npx serve .
```

Then visit http://localhost:8080/ and use Import to select `.ply` files.

Notes
- Do not open `index.html` with `file://` — module scripts may be blocked.
- Browsers do not expose absolute paths for imported files. Use the Node server mode if you need directory browsing.

### 2) Node server (browse a dataset folder)

The server hosts the UI, lists `.ply` files, and streams file bytes for large datasets.

- Requirements: Node.js 16+
- Start server

```bash
# Linux/macOS
DATA_DIR=/absolute/path/to/your/ply/folder PORT=8080 node server.js

# Windows PowerShell
$env:DATA_DIR='C:\\absolute\\path\\to\\ply'; $env:PORT='8080'; node server.js
```

- Open http://localhost:8080/
- Left: directory tree + file list, Right: WebGL canvas
Security
- The server constrains all access under `DATA_DIR`. It rejects path traversal.
 

## UI Guide

Top toolbar
- Pivot: origin / cloud center / custom
- Fit: fit view to current point cloud
- Reset: reset orientation and distance
- More Settings (tabs)
  - Render: Background, Shape (Round/Square), Size, Sidebar Width
  - Camera: Control Mode (Arcball/Turntable), Up Axis (Y/Z), Do not recenter model
  - Center: Custom pivot X/Y/Z and Set Target
  - Grid: Show Grid (S half size, d step, y height)
  - Axes: World/Pivot axes visibility, Pivot axes style (Dashed/Solid)

Left pane
- Directory tree: directories only, for navigation
- File list: shows `.ply` in the selected directory
  - Root: recursively shows all `.ply` in sub‑directories
  - Sub‑directories: shows one level

Mouse/keys
- Left‑drag: rotate (Arcball/Turntable)
- Right/Middle‑drag: pan
- Wheel: zoom
- ←/→: previous/next file


## Project Structure

```
.
├── index.html        # UI shell
├── style.css         # Dark theme styles
├── src/
│   ├── main.js       # UI wiring: lists, controls, navigation
│   ├── viewer.js     # WebGL viewer (axes, grid, camera, rendering)
│   └── plyParser.js  # PLY parser (ASCII + binary little‑endian)
└── server.js         # Minimal Node server (/api/list, /data, /api/reveal)
```

## Notes

- Tested on modern Chromium/Firefox/Safari. WebGL2 unlocks best quality (e.g., optional EDL).
- No build step required. Just open `index.html`, or run the Node server.

## Credits

This project was developed with the assistance of AI tooling.

## License

This project is open‑sourced under the MIT License.
