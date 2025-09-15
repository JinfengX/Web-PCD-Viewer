// Minimal PLY parser supporting ASCII and binary_little_endian.
// Returns: { positions: Float32Array, colors: Float32Array|null, count: number, bounds: {min:[x,y,z], max:[x,y,z], center:[x,y,z], radius:number} }

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error((label||'操作') + '超时(' + ms + 'ms)')), ms);
    promise.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

export async function parsePLYFromFile(file, opts={}) {
  const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 5000;
  const buf = await withTimeout(file.arrayBuffer(), timeoutMs, '读取文件');
  return parsePLY(buf);
}

export async function parsePLYFromURL(url, opts={}) {
  const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 8000;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const to = setTimeout(() => { try { ctrl && ctrl.abort(); } catch {} }, timeoutMs);
  const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
  clearTimeout(to);
  if (!res.ok) throw new Error(`获取失败: ${res.status} ${res.statusText}`);
  const buf = await res.arrayBuffer();
  return parsePLY(buf);
}

export function parsePLY(arrayBuffer) {
  const u8 = new Uint8Array(arrayBuffer);
  const ascii = new TextDecoder('ascii');

  // Find end_header
  let headerEnd = -1;
  for (let i = 0; i < u8.length - 10; i++) {
    if (u8[i] === 101 && u8[i+1] === 110 && u8[i+2] === 100 && u8[i+3] === 95 && // 'end_'
        u8[i+4] === 104 && u8[i+5] === 101 && u8[i+6] === 97 && u8[i+7] === 100 && u8[i+8] === 101 && u8[i+9] === 114) { // 'header'
      // consume until end of line
      let j = i + 10;
      while (j < u8.length && u8[j] !== 10) j++;
      headerEnd = j + 1; // byte after newline
      break;
    }
  }
  if (headerEnd < 0) throw new Error('PLY: 未找到 end_header');

  const headerStr = ascii.decode(u8.slice(0, headerEnd));
  const header = parseHeader(headerStr);
  if (!header.vertex || header.vertex.count <= 0) {
    throw new Error('PLY: 不包含 vertex 数据');
  }

  const { format, littleEndian, version } = header;
  if (format === 'binary_big_endian') {
    console.warn('PLY: 暂不支持 binary_big_endian，将尝试按 little_endian 解析');
  }

  let res;
  if (format === 'ascii') {
    const bodyStr = new TextDecoder('utf-8').decode(u8.slice(headerEnd));
    res = parseAsciiBody(bodyStr, header.vertex);
  } else {
    const dataView = new DataView(arrayBuffer, headerEnd);
    res = parseBinaryBody(dataView, header.vertex, littleEndian);
  }

  // compute bounds
  const { positions } = res;
  const count = res.count;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[3*i];
    const y = positions[3*i+1];
    const z = positions[3*i+2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let r2 = 0;
  for (let i = 0; i < count; i++) {
    const dx = positions[3*i] - cx;
    const dy = positions[3*i+1] - cy;
    const dz = positions[3*i+2] - cz;
    const d2 = dx*dx + dy*dy + dz*dz;
    if (d2 > r2) r2 = d2;
  }
  const bounds = { min: [minX, minY, minZ], max: [maxX, maxY, maxZ], center: [cx, cy, cz], radius: Math.sqrt(r2) };

  return { ...res, bounds };
}

function parseHeader(text) {
  const lines = text.split(/\r?\n/);
  if (!/^ply\b/.test(lines[0])) throw new Error('不是 PLY 文件');

  let format = null; let version = null; let littleEndian = true;
  const elements = []; // { name, count, properties: [{name, type}]} per element
  let curElem = null;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('comment')) continue;
    if (line.startsWith('format')) {
      const parts = line.split(/\s+/);
      format = parts[1];
      version = parts[2];
      if (format === 'ascii') littleEndian = true;
      else if (format === 'binary_little_endian') littleEndian = true;
      else if (format === 'binary_big_endian') littleEndian = false;
    } else if (line.startsWith('element')) {
      const parts = line.split(/\s+/);
      curElem = { name: parts[1], count: parseInt(parts[2], 10), properties: [] };
      elements.push(curElem);
    } else if (line.startsWith('property')) {
      if (!curElem) continue;
      const parts = line.split(/\s+/);
      // ignore list for now (faces), only handle scalar properties
      if (parts[1] === 'list') {
        curElem.properties.push({ list: true, countType: parts[2], itemType: parts[3], name: parts[4] });
      } else {
        curElem.properties.push({ list: false, type: parts[1], name: parts[2] });
      }
    } else if (line === 'end_header') {
      break;
    }
  }

  const vertex = elements.find(e => e.name === 'vertex');
  return { format, version, littleEndian, elements, vertex };
}

function parseAsciiBody(text, vertexElem) {
  const lines = text.split(/\r?\n/);
  const count = vertexElem.count;
  const props = vertexElem.properties.filter(p => !p.list);

  const idxX = findPropIndex(props, ['x']);
  const idxY = findPropIndex(props, ['y']);
  const idxZ = findPropIndex(props, ['z']);
  if (idxX < 0 || idxY < 0 || idxZ < 0) throw new Error('PLY: 缺少 x/y/z');

  const idxR = findPropIndex(props, ['red','r']);
  const idxG = findPropIndex(props, ['green','g']);
  const idxB = findPropIndex(props, ['blue','b']);
  const idxA = findPropIndex(props, ['alpha','a']);

  const positions = new Float32Array(count * 3);
  const colors = (idxR>=0 && idxG>=0 && idxB>=0) ? new Float32Array(count * 4) : null;

  let lineIdx = 0;
  let written = 0;
  for (let i = 0; i < lines.length && written < count; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const x = parseFloat(parts[idxX]);
    const y = parseFloat(parts[idxY]);
    const z = parseFloat(parts[idxZ]);
    positions[3*written] = x;
    positions[3*written+1] = y;
    positions[3*written+2] = z;
    if (colors) {
      const r = parseFloat(parts[idxR]);
      const g = parseFloat(parts[idxG]);
      const b = parseFloat(parts[idxB]);
      const a = (idxA>=0 && parts[idxA] !== undefined) ? parseFloat(parts[idxA]) : 255;
      colors[4*written] = (r>1? r/255 : r);
      colors[4*written+1] = (g>1? g/255 : g);
      colors[4*written+2] = (b>1? b/255 : b);
      colors[4*written+3] = (a>1? a/255 : a);
    }
    written++;
    lineIdx++;
  }
  return { positions, colors, count };
}

function parseBinaryBody(dv, vertexElem, littleEndian) {
  const count = vertexElem.count;
  const props = vertexElem.properties.filter(p => !p.list);
  const readers = props.map(p => makeReader(p.type));
  const stride = readers.reduce((s, r) => s + r.size, 0);

  const idxX = findPropIndex(props, ['x']);
  const idxY = findPropIndex(props, ['y']);
  const idxZ = findPropIndex(props, ['z']);
  if (idxX < 0 || idxY < 0 || idxZ < 0) throw new Error('PLY: 缺少 x/y/z');
  const idxR = findPropIndex(props, ['red','r']);
  const idxG = findPropIndex(props, ['green','g']);
  const idxB = findPropIndex(props, ['blue','b']);
  const idxA = findPropIndex(props, ['alpha','a']);

  const positions = new Float32Array(count * 3);
  const colors = (idxR>=0 && idxG>=0 && idxB>=0) ? new Float32Array(count * 4) : null;

  let offset = 0;
  for (let i = 0; i < count; i++) {
    let off = offset;
    const values = new Array(readers.length);
    for (let p = 0; p < readers.length; p++) {
      const r = readers[p];
      values[p] = r.read(dv, off, littleEndian);
      off += r.size;
    }
    positions[3*i] = Number(values[idxX]);
    positions[3*i+1] = Number(values[idxY]);
    positions[3*i+2] = Number(values[idxZ]);
    if (colors) {
      const r = values[idxR];
      const g = values[idxG];
      const b = values[idxB];
      const a = (idxA>=0) ? values[idxA] : 255;
      colors[4*i] = (r>1? r/255 : r);
      colors[4*i+1] = (g>1? g/255 : g);
      colors[4*i+2] = (b>1? b/255 : b);
      colors[4*i+3] = (a>1? a/255 : a);
    }
    offset += stride;
  }
  return { positions, colors, count };
}

function findPropIndex(props, names) {
  const lower = names.map(n => n.toLowerCase());
  for (let i = 0; i < props.length; i++) {
    if (lower.includes(props[i].name.toLowerCase())) return i;
  }
  return -1;
}

function makeReader(type) {
  switch (type) {
    case 'char': case 'int8': return { size: 1, read: (dv, o) => dv.getInt8(o) };
    case 'uchar': case 'uint8': return { size: 1, read: (dv, o) => dv.getUint8(o) };
    case 'short': case 'int16': return { size: 2, read: (dv, o, le) => dv.getInt16(o, le) };
    case 'ushort': case 'uint16': return { size: 2, read: (dv, o, le) => dv.getUint16(o, le) };
    case 'int': case 'int32': return { size: 4, read: (dv, o, le) => dv.getInt32(o, le) };
    case 'uint': case 'uint32': return { size: 4, read: (dv, o, le) => dv.getUint32(o, le) };
    case 'float': case 'float32': return { size: 4, read: (dv, o, le) => dv.getFloat32(o, le) };
    case 'double': case 'float64': return { size: 8, read: (dv, o, le) => dv.getFloat64(o, le) };
    default:
      // fallback assume float32
      return { size: 4, read: (dv, o, le) => dv.getFloat32(o, le) };
  }
}
