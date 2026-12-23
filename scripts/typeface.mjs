import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const EM = 1000,
  CAP = 714;

function readFnt(file) {
  const text = fs.readFileSync(file, 'latin1'),
    num = (l, k) => +new RegExp(`\\b${k}=(-?\\d+)`).exec(l)[1],
    lines = text.split('\n');
  return {
    base: num(text, 'base'),
    pages: [...text.matchAll(/file="([^"]+)"/g)].map(m => path.join(path.dirname(file), m[1])),
    chars: lines
      .filter(l => l.startsWith('char '))
      .map(l =>
        Object.fromEntries(
          ['id', 'x', 'y', 'width', 'height', 'xoffset', 'yoffset', 'xadvance', 'page'].map(k => [k, num(l, k)]),
        ),
      ),
  };
}

function trace(at, w, h) {
  const next = new Map(),
    key = p => p.map(v => v.toFixed(4)).join(),
    cut = (a, b) => (0.5 - a) / (b - a);
  for (let y = -1; y < h; y++)
    for (let x = -1; x < w; x++) {
      const a = at(x, y),
        b = at(x + 1, y),
        c = at(x + 1, y + 1),
        d = at(x, y + 1);
      const T = () => [x + 0.5 + cut(a, b), y + 0.5],
        R = () => [x + 1.5, y + 0.5 + cut(b, c)],
        B = () => [x + 0.5 + cut(d, c), y + 1.5],
        L = () => [x + 0.5, y + 0.5 + cut(a, d)],
        go = (p, q) => next.set(key(p()), [p(), q()]);
      const n = (a > 0.5) + (b > 0.5) * 2 + (c > 0.5) * 4 + (d > 0.5) * 8;
      if (n === 1) go(T, L);
      else if (n === 2) go(R, T);
      else if (n === 3) go(R, L);
      else if (n === 4) go(B, R);
      else if (n === 5) (go(T, R), go(B, L));
      else if (n === 6) go(B, T);
      else if (n === 7) go(B, L);
      else if (n === 8) go(L, B);
      else if (n === 9) go(T, B);
      else if (n === 10) (go(R, B), go(L, T));
      else if (n === 11) go(R, B);
      else if (n === 12) go(L, R);
      else if (n === 13) go(T, R);
      else if (n === 14) go(L, T);
    }
  const loops = [];
  while (next.size) {
    const loop = [];
    let k = next.keys().next().value;
    while (next.has(k)) {
      const [p, q] = next.get(k);
      next.delete(k);
      loop.push(p);
      k = key(q);
    }
    loops.push(loop);
  }
  return loops;
}

function thin(l, by) {
  const keep = (a, b) => {
    let far = 0,
      n = -1;
    const [ax, ay] = l[a],
      [bx, by2] = l[b % l.length],
      len = Math.hypot(bx - ax, by2 - ay) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - l[i][1]) - (ax - l[i][0]) * (by2 - ay)) / len;
      if (d > far) {
        far = d;
        n = i;
      }
    }
    return far > by ? [...keep(a, n), ...keep(n, b)] : [l[a]];
  };
  const half = l.length >> 1;
  return [...keep(0, half), ...keep(half, l.length)];
}

const u16 = v => [(v >> 8) & 255, v & 255],
  u32 = v => [...u16(v >>> 16), ...u16(v & 65535)],
  list = a => a.flatMap(u16);

function glyph(loops) {
  if (!loops.length) return { data: [], box: [0, 0, 0, 0], points: 0, contours: 0 };
  const all = loops.flat(),
    xs = all.map(p => p[0]),
    ys = all.map(p => p[1]),
    box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  let end = -1;
  const ends = loops.map(l => (end += l.length)),
    diff = i => all.flatMap((p, k) => u16(p[i] - (k ? all[k - 1][i] : 0))),
    data = [...u16(loops.length), ...list(box), ...list(ends), 0, 0, ...all.map(() => 1), ...diff(0), ...diff(1)];
  while (data.length % 4) data.push(0);
  return { data, box, points: all.length, contours: loops.length };
}

function build(glyphs, name) {
  const made = glyphs.map(g => ({ ...g, ...glyph(g.loops) })),
    n = made.length,
    up = 1069,
    down = 293;
  let at = 0;
  const loca = [0, ...made.map(g => (at += g.data.length))].flatMap(u32),
    ink = made.filter(g => g.points),
    wide = Math.max(...made.map(g => g.advance)),
    box = [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](...ink.map(g => g.box[i])));
  const coded = made.map((g, i) => [g.id, i]).slice(1),
    runs = coded.reduce((r, [c, i]) => {
      const l = r.at(-1);
      if (l && l.end === c - 1 && l.first + (c - l.start) === i) l.end = c;
      else r.push({ start: c, end: c, first: i });
      return r;
    }, []);
  runs.push({ start: 65535, end: 65535, first: 0 });
  const s = runs.length,
    pow = 2 ** Math.floor(Math.log2(s)),
    sub = [
      ...list([4, 16 + s * 8, 0, s * 2, pow * 2, Math.log2(pow), (s - pow) * 2]),
      ...list(runs.map(r => r.end)),
      0,
      0,
      ...list(runs.map(r => r.start)),
      ...list(runs.map(r => (r.start === 65535 ? 1 : r.first - r.start))),
      ...list(runs.map(() => 0)),
    ];
  const names = [name, 'Regular', name, name, 'Version 1.0', name.replace(/ /g, '')].map((t, i) => [
      i + 1,
      [...t].flatMap(c => u16(c.charCodeAt(0))),
    ]),
    text = names.flatMap(([, b]) => b);
  let from = 0;
  const tables = {
    'OS/2': [
      ...list([
        4,
        Math.round(made.reduce((a, g) => a + g.advance, 0) / n),
        600,
        5,
        0,
        650,
        600,
        0,
        75,
        650,
        600,
        0,
        350,
        50,
        322,
        0,
      ]),
      ...Array(10).fill(0),
      ...u32(3),
      ...u32(0),
      ...u32(0),
      ...u32(0),
      ...[...'NONE'].map(c => c.charCodeAt(0)),
      ...list([64, coded[0][0], coded.at(-1)[0], up, -down, 0, up, down]),
      ...u32(1),
      ...u32(0),
      ...list([536, CAP, 0, 32, 1]),
    ],
    cmap: [...list([0, 1, 3, 1]), ...u32(12), ...sub],
    glyf: made.flatMap(g => g.data),
    head: [
      ...u32(0x10000),
      ...u32(0x10000),
      ...u32(0),
      ...u32(0x5f0f3cf5),
      ...list([11, EM]),
      ...Array(16).fill(0),
      ...list(box),
      ...list([0, 8, 2, 1, 0]),
    ],
    hhea: [...u32(0x10000), ...list([up, -down, 0, wide, 0, 0, box[2], 1, 0, 0, 0, 0, 0, 0, 0, n])],
    hmtx: made.flatMap(g => list([g.advance, g.box[0]])),
    loca,
    maxp: [
      ...u32(0x10000),
      ...list([n, Math.max(...made.map(g => g.points)), Math.max(...made.map(g => g.contours)), 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0]),
    ],
    name: [
      ...list([0, names.length, 6 + names.length * 12]),
      ...names.flatMap(([id, b]) => {
        const r = list([3, 1, 1033, id, b.length, from]);
        from += b.length;
        return r;
      }),
      ...text,
    ],
    post: [...u32(0x30000), ...u32(0), ...list([-100, 50]), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0)],
  };
  const tags = Object.keys(tables),
    p2 = 2 ** Math.floor(Math.log2(tags.length)),
    sum = b => {
      let t = 0;
      for (let i = 0; i < b.length; i += 4) t = (t + b.readUInt32BE(i)) >>> 0;
      return t;
    },
    bytes = tags.map(t => {
      const b = Buffer.from(tables[t]);
      return [t, b.length, Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)])];
    });
  let off = 12 + tags.length * 16;
  const head = [...u32(0x10000), ...list([tags.length, p2 * 16, Math.log2(p2), (tags.length - p2) * 16])];
  for (const [t, len, b] of bytes) {
    head.push(...[...t].map(c => c.charCodeAt(0)), ...u32(sum(b)), ...u32(off), ...u32(len));
    off += b.length;
  }
  const file = Buffer.concat([Buffer.from(head), ...bytes.map(b => b[2])]),
    headAt = 12 + tags.length * 16 + bytes.slice(0, tags.indexOf('head')).reduce((a, b) => a + b[2].length, 0);
  file.writeUInt32BE((0xb1b0afba - sum(file)) >>> 0, headAt + 8);
  return file;
}

export async function makeFont(dir, out) {
  const sizes = ['1x', '2x', '3x', '4x'].flatMap(s =>
      ['Small', 'Medium', 'Large'].map(f => readFnt(path.join(dir, s, `zomboid${f}.fnt`))),
    ),
    big = sizes.at(-1),
    pages = await Promise.all(big.pages.map(p => sharp(p).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  const shape = c => {
    const { data, info } = pages[c.page],
      ink = (x, y) =>
        x < 0 || y < 0 || x >= c.width || y >= c.height ? 0 : data[((c.y + y) * info.width + c.x + x) * 4 + 3] / 255;
    return trace(ink, c.width, c.height).map(l => l.map(([x, y]) => [x + c.xoffset, big.base - y - c.yoffset]));
  };
  const H = shape(big.chars.find(c => c.id === 72)).flat(),
    low = Math.min(...H.map(p => p[1])),
    scale = CAP / (Math.max(...H.map(p => p[1])) - low),
    lines = sizes.map(s => s.chars.reduce((a, c) => a + c.xadvance, 0)),
    whole = lines.reduce((a, b) => a + b, 0) / lines.at(-1);
  const glyphs = big.chars
    .filter(c => c.id >= 32 && (c.id < 592 || (c.id > 8191 && c.id < 8500)))
    .sort((a, b) => a.id - b.id)
    .map(c => ({
      id: c.id,
      advance: Math.round((sizes.reduce((a, s) => a + (s.chars.find(o => o.id === c.id)?.xadvance || 0), 0) / whole) * scale),
      loops: shape(c)
        .filter(l => l.length > 4)
        .map(l => thin(l, 0.06).map(([x, y]) => [Math.round(x * scale), Math.round((y - low) * scale)]))
        .filter(l => l.length > 2),
    }));
  fs.writeFileSync(out, build([{ id: -1, advance: 600, loops: [] }, ...glyphs], 'Zomboid UI'));
  return { glyphs: glyphs.length, scale };
}
