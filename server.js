// Minimal HTTP server with static hosting and /api/list to browse a data directory.
// Usage: DATA_DIR=/absolute/path/to/pointclouds PORT=8080 node server.js

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const PORT = Number(process.env.PORT) || 8080;
const ROOT = path.resolve(process.cwd());
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data');

function send(res, code, body, headers={}){
  res.writeHead(code, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, headers));
  res.end(body);
}

function contentType(fp){
  const ext = path.extname(fp).toLowerCase();
  switch (ext) {
    case '.html': return 'text/html; charset=utf-8';
    case '.js': return 'application/javascript; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.png': return 'image/png';
    case '.jpg': case '.jpeg': return 'image/jpeg';
    case '.gif': return 'image/gif';
    case '.svg': return 'image/svg+xml';
    case '.ply': return 'application/octet-stream';
    default: return 'application/octet-stream';
  }
}

async function serveFile(res, fsPath){
  try {
    const st = await fsp.stat(fsPath);
    if (st.isDirectory()) {
      // try index.html
      const idx = path.join(fsPath, 'index.html');
      try { await fsp.access(idx); return serveFile(res, idx); } catch {}
      return send(res, 403, 'Directory listing is disabled');
    }
    const ctype = contentType(fsPath);
    res.writeHead(200, { 'Content-Type': ctype, 'Cache-Control': 'no-cache' });
    fs.createReadStream(fsPath).pipe(res);
  } catch (e) {
    if (e.code === 'ENOENT') return send(res, 404, 'Not Found');
    console.error(e);
    send(res, 500, 'Internal Server Error');
  }
}

function safeJoin(base, reqPath){
  const p = path.normalize('/' + (reqPath || ''));
  const fp = path.join(base, p);
  if (!fp.startsWith(base)) return null; // path traversal guard
  return fp;
}

async function listDirTree(dirAbs){
  let entries;
  try {
    entries = await fsp.readdir(dirAbs, { withFileTypes: true });
  } catch (e) {
    if (e && e.code === 'ENOENT') return []; // missing directory → empty tree
    throw e;
  }
  const out = [];
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dirAbs, ent.name);
    const rel = path.relative(DATA_DIR, full).split(path.sep).join('/');
    if (ent.isDirectory()) {
      const children = await listDirTree(full);
      if (children.length > 0) out.push({ type: 'dir', name: ent.name, path: rel, children });
    } else {
      if (ent.name.toLowerCase().endsWith('.ply')) {
        let size = 0;
        try { const st = await fsp.stat(full); size = st.size; } catch {}
        out.push({ type: 'file', name: ent.name, path: rel, size, url: '/data/' + rel });
      }
    }
  }
  out.sort((a,b)=> (a.type===b.type ? a.name.localeCompare(b.name) : (a.type==='dir'?-1:1)));
  return out;
}

const server = http.createServer(async (req, res) => {
  try {
    const parsed = new URL(req.url, 'http://localhost');
    const pathname = parsed.pathname || '/';

    if (pathname === '/api/list') {
      // Return directory tree; handle missing DATA_DIR gracefully
      let exists = true;
      try {
        const st = await fsp.stat(DATA_DIR);
        exists = st && st.isDirectory();
      } catch { exists = false; }
      const tree = exists ? await listDirTree(DATA_DIR) : [];
      const body = JSON.stringify({ root: '/data', tree, exists, dataDir: DATA_DIR }, null, 2);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(body);
    }
    if (pathname.startsWith('/data/')) {
      const rel = pathname.slice('/data'.length);
      const fp = safeJoin(DATA_DIR, rel);
      if (!fp) return send(res, 400, 'Bad path');
      return serveFile(res, fp);
    }

    // static site from ROOT
    let fsPath = safeJoin(ROOT, pathname);
    if (!fsPath) return send(res, 400, 'Bad path');
    if (pathname === '/' || pathname === '') fsPath = path.join(ROOT, 'index.html');
    return serveFile(res, fsPath);
  } catch (e) {
    console.error(e);
    send(res, 500, 'Internal Server Error');
  }
});

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  console.log(`Serving UI from ${ROOT}`);
  console.log(`Serving data from ${DATA_DIR} at /data and listing via /api/list`);
});
