// Diagnoses reference-map environments: names, lights, raw strings,
// weather and fog. Resolving landSkies needs db (browser), but the raw
// candidate model names are visible here. Usage:
//   node tools/dump-environments.mjs <port> <Data/Art/Maps/xxx.TED>
class R {
  constructor(buf) {
    this.buf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    this.dv = new DataView(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength);
  }
  *chunks(start = 0, end = this.buf.length) {
    let p = start;
    while (p + 8 <= end) {
      const type = this.dv.getUint32(p, true);
      const raw = this.dv.getUint32(p + 4, true);
      const size = raw & 0x7fffffff;
      if (p + 8 + size > end) return;
      yield { type, container: raw >>> 31 === 1, start: p + 8, end: p + 8 + size };
      p += 8 + size;
    }
  }
  *minis(c) {
    let p = c.start;
    while (p + 2 <= c.end) {
      const type = this.buf[p],
        size = this.buf[p + 1];
      yield { type, start: p + 2, size };
      p += 2 + size;
    }
  }
  f32(p) {
    return this.dv.getFloat32(p, true);
  }
  str(start, end) {
    let s = '';
    for (let i = start; i < end; i++) {
      const c = this.buf[i];
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  }
}

const [port, map] = process.argv.slice(2);
if (!port || !map) {
  console.error('usage: node tools/dump-environments.mjs <port> <map-path>');
  process.exit(1);
}
const url = `http://localhost:${port}/asset/` + map.split('/').map(encodeURIComponent).join('/');
const res = await fetch(url);
if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
const buf = Buffer.from(await res.arrayBuffer());
const r = new R(buf);

function envAt(c) {
  const strings = [];
  let name = '';
  for (const k of r.minis(c)) {
    if (k.size === 4 || k.size === 12) continue;
    const s = r.str(k.start, k.start + k.size);
    if (k.type === 0x14) name = s;
    else if (k.size > 3) strings.push(`[${k.type}] ${s}`);
  }
  return { name, strings };
}

const out = [];
(function visit(start, end, depth) {
  for (const c of r.chunks(start, end)) {
    if (c.type === 0x06 && !c.container && depth >= 2) out.push(envAt(c));
    else if (c.container) visit(c.start, c.end, depth + 1);
  }
})(0, buf.length, 0);

console.log(JSON.stringify({ map, environments: out }, null, 1));
