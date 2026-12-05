// HITO 2 — vuelca las layers de terreno reales de un .TED (texturas vanilla,
// tile/kind/colores, agua) para construir biomas procedurales con datos
// verificados, no inventados. Uso:
//   node tools/dump-terrain-reference.mjs <port> <Data/Art/Maps/xxx.TED>
// Solo depende del servidor local + el juego montado. No toca el núcleo.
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
  u32(p) {
    return this.dv.getUint32(p, true);
  }
  vec(p, n) {
    return Array.from({ length: n }, (_, i) => this.dv.getFloat32(p + i * 4, true));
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
  console.error('usage: node tools/dump-terrain-reference.mjs <port> <map-path>');
  process.exit(1);
}
const url = `http://localhost:${port}/asset/` + map.split('/').map(encodeURIComponent).join('/');
const res = await fetch(url);
if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
const buf = Buffer.from(await res.arrayBuffer());
const r = new R(buf);
const out = { map, size: null, layers: [], water: null, clouds: null };

function parseTerrain(c) {
  const t = { layers: [] };
  for (const k of r.chunks(c.start, c.end)) {
    if (k.type === 0 && !k.container) {
      const head = new Map();
      for (const m of r.minis(k)) head.set(m.type, m);
      const str = id => (head.has(id) ? r.str(head.get(id).start, head.get(id).start + head.get(id).size) : '');
      const f = (id, d) => (head.has(id) && head.get(id).size === 4 ? r.f32(head.get(id).start) : d);
      const v3 = id => (head.has(id) && head.get(id).size === 12 ? r.vec(head.get(id).start, 3) : [1, 1, 1]);
      if (head.has(0)) t.width = r.u32(head.get(0).start);
      t.depth = head.has(1) && head.get(1).size === 4 ? r.u32(head.get(1).start) : t.width;
      t.water = {
        mode: head.has(22) ? r.u32(head.get(22).start) : 0,
        level: f(21, 0),
        reflect: f(23, 0.5),
        tint: v3(26),
        textures: [str(29), str(30), head.has(31) && head.get(31).size > 4 ? str(31) : '']
      };
      t.clouds = { texture: str(14), tile: f(15, 500) };
    } else if (k.type === 2 && k.container) {
      for (const l of r.chunks(k.start, k.end)) {
        if (l.type !== 3) continue;
        const L = {};
        for (const m of r.minis(l)) {
          if (m.size === 4 && [6, 7, 8, 9].includes(m.type))
            L[{ 6: 'shininess', 7: 'tile', 8: 'turn', 9: 'tilt' }[m.type]] = r.f32(m.start);
          else if (m.size === 12 && [10, 11].includes(m.type)) L[m.type === 10 ? 'diffuse' : 'specular'] = r.vec(m.start, 3);
          else if (m.type === 20 && m.size === 4) L.kind = r.u32(m.start);
          else if (m.type === 12) L.texture = r.str(m.start, m.start + m.size);
          else if (m.type === 19) L.bump = r.str(m.start, m.start + m.size);
          else if (m.type === 35 && m.size >= 1) L.hole = r.buf[m.start] !== 0;
        }
        t.layers.push(L);
      }
    }
  }
  return t;
}

(function visit(start, end, depth) {
  for (const c of r.chunks(start, end)) {
    if (c.type === 0x101 && c.container && depth === 1) {
      const t = parseTerrain(c);
      out.size = { width: t.width, depth: t.depth };
      out.layers = t.layers;
      out.water = t.water;
      out.clouds = t.clouds;
    } else if (c.container) visit(c.start, c.end, depth + 1);
  }
})(0, buf.length, 0);

console.log(JSON.stringify(out, null, 1));
