const images = new Map();
let db;
const open = () =>
  (db ??= new Promise((ok, no) => {
    const r = indexedDB.open('pz-images', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('images', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
const store = async (mode, f) => {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction('images', mode),
      q = f(t.objectStore('images'));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => no(t.error);
  });
};
export const artImage = id => images.get(id)?.canvas;
const MAX = 2048;
async function toCanvas(blob) {
  const url = URL.createObjectURL(blob),
    i = new Image();
  try {
    await new Promise((ok, no) => {
      i.onload = ok;
      i.onerror = () => no(new Error('That file could not be read as an image. Try a PNG or JPG.'));
      i.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const w = i.naturalWidth || MAX,
    h = i.naturalHeight || MAX,
    k = Math.min(1, MAX / Math.max(w, h)),
    c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(i, 0, 0, c.width, c.height);
  c.solid = true;
  const d = x.getImageData(0, 0, c.width, c.height).data;
  for (let n = 3; n < d.length; n += 4)
    if (d[n] < 250) {
      c.solid = false;
      break;
    }
  return c;
}
export async function loadArt() {
  for (const r of await store('readonly', s => s.getAll()))
    try {
      images.set(r.id, { id: r.id, name: r.name, canvas: await toCanvas(r.blob) });
    } catch {}
}
export async function addArt(file, id = crypto.randomUUID?.() || String(Date.now() + Math.random())) {
  const canvas = await toCanvas(file),
    name = file.name?.replace(/\.\w+$/, '') || 'Image';
  images.set(id, { id, name, canvas });
  let saved = true;
  try {
    await store('readwrite', s => s.put({ id, name, blob: file }));
  } catch {
    saved = false;
  }
  return { id, saved };
}

const SIDES = {
  front: [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  back: [
    [0, 0, -1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
  left: [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  right: [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  top: [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
};
const CHEST = { y: 0.655, size: 0.144 };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function heldSides(pos) {
  const size = [0, 1, 2].map(k => {
      let a = 1e9,
        b = -1e9;
      for (let i = k; i < pos.length; i += 3) {
        a = Math.min(a, pos[i]);
        b = Math.max(b, pos[i]);
      }
      return b - a;
    }),
    [n, , u] = [0, 1, 2].sort((a, b) => size[a] - size[b]);
  const axis = k => [0, 1, 2].map(i => +(i === k)),
    F = axis(n),
    U = axis(u),
    R = [U[1] * F[2] - U[2] * F[1], U[2] * F[0] - U[0] * F[2], U[0] * F[1] - U[1] * F[0]],
    neg = v => v.map(x => -x);
  return { front: [F, R, U], back: [neg(F), neg(R), U], left: [R, neg(F), U], right: [neg(R), F, U], top: [U, R, neg(F)] };
}

export function stamp(x, art, mesh) {
  const { width: w, height: h } = x.canvas;
  x.save();
  x.globalCompositeOperation = 'source-atop';
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  const sides = Object.keys(SIDES).filter(k => art[k] && artImage(art[k].id));
  if (!sides.length || !mesh) return x.restore();
  const alpha = x.getImageData(0, 0, w, h).data,
    { pos, normal, uv, index } = mesh,
    P = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]],
    N = i => [normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]],
    views = mesh.held ? heldSides(pos) : SIDES;
  for (const side of sides) {
    const [dir, right, up] = views[side],
      a = art[side],
      tris = [];
    let l = 1e9,
      r = -1e9,
      b = 1e9,
      t = -1e9;
    for (let i = 0; i < index.length; i += 3) {
      const v = [index[i], index[i + 1], index[i + 2]];
      if (v.reduce((n, k) => n + dot(N(k), dir), 0) < 0.3) continue;
      const cu = v.reduce((n, k) => n + uv[k * 2], 0) / 3,
        cv = v.reduce((n, k) => n + uv[k * 2 + 1], 0) / 3,
        ou = Math.floor(cu),
        ov = Math.floor(cv);
      if (!alpha[(Math.min(h - 1, ((cv - ov) * h) | 0) * w + Math.min(w - 1, ((cu - ou) * w) | 0)) * 4 + 3]) continue;
      const q = v.map(k => {
        const p = P(k);
        return { a: dot(p, right), b: dot(p, up), u: (uv[k * 2] - ou) * w, v: (uv[k * 2 + 1] - ov) * h };
      });
      tris.push(q);
      for (const p of q) {
        l = Math.min(l, p.a);
        r = Math.max(r, p.a);
        b = Math.min(b, p.b);
        t = Math.max(t, p.b);
      }
    }
    if (!tris.length) continue;
    const img = artImage(a.id),
      chest =
        !mesh.held && (side === 'front' || side === 'back') && l < -0.05 && r > 0.05 && b < CHEST.y - 0.05 && t > CHEST.y + 0.05,
      size = (chest ? CHEST.size : 0.6 * Math.min(r - l, t - b)) * (a.s ?? 1),
      unit = chest ? CHEST.size : Math.min(r - l, t - b);
    const ax = (chest ? 0 : (l + r) / 2) + (a.x || 0) * unit,
      ay = (chest ? CHEST.y : (b + t) / 2) + (a.y || 0) * unit,
      k = size / Math.max(img.width, img.height),
      ang = ((a.r || 0) * Math.PI) / 180,
      cos = Math.cos(ang),
      sin = Math.sin(ang);
    for (const q of tris) {
      const m = q.map(p => {
        const da = p.a - ax,
          db = ay - p.b;
        return [(da * cos + db * sin) / k + img.width / 2, (-da * sin + db * cos) / k + img.height / 2];
      });
      if (m.every(p => p[0] < 0) || m.every(p => p[0] > img.width) || m.every(p => p[1] < 0) || m.every(p => p[1] > img.height))
        continue;
      const [[x0, y0], [x1, y1], [x2, y2]] = m,
        d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(d) < 1e-6) continue;
      const solve = (f0, f1, f2) => {
          const g = ((f1 - f0) * (y2 - y0) - (f2 - f0) * (y1 - y0)) / d,
            e = ((f2 - f0) * (x1 - x0) - (f1 - f0) * (x2 - x0)) / d;
          return [g, e, f0 - g * x0 - e * y0];
        },
        U = solve(q[0].u, q[1].u, q[2].u),
        V = solve(q[0].v, q[1].v, q[2].v);
      const mu = (q[0].u + q[1].u + q[2].u) / 3,
        mv = (q[0].v + q[1].v + q[2].v) / 3;
      x.save();
      x.beginPath();
      q.forEach((p, n) => {
        const e = Math.hypot(p.u - mu, p.v - mv) || 1,
          g = 1 + 1.2 / e;
        x[n ? 'lineTo' : 'moveTo'](mu + (p.u - mu) * g, mv + (p.v - mv) * g);
      });
      x.closePath();
      x.clip();
      x.transform(U[0], V[0], U[1], V[1], U[2], V[2]);
      x.drawImage(img, 0, 0);
      x.restore();
    }
  }
  x.restore();
}
