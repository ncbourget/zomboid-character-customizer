import { asset } from './character.js';

let info, data;
const layout = new Map();
export const loadList = () =>
  (info ??= fetch(asset('animations.json'))
    .then(r => {
      if (!r.ok) throw new Error('animations.json is missing. Run "npm run extract" again.');
      return r.json();
    })
    .catch(e => {
      info = null;
      throw e;
    }));
export const loadData = () =>
  (data ??= fetch(asset('animations.bin'))
    .then(async r => {
      if (!r.ok) throw new Error('Animations failed to load.');
      return new Int16Array(await r.arrayBuffer());
    })
    .catch(e => {
      data = null;
      throw e;
    }));
export const seconds = (list, c) => (c.n - 1) / list.fps;

function tracks(list, c) {
  if (!layout.has(c)) {
    let p = c.at;
    layout.set(
      c,
      list.bones.map((_, i) => {
        const f = +c.f[i],
          R = p,
          T = R + 4 * (f & 1 ? c.n : 1);
        p = T + 3 * (f & 2 ? c.n : 1) + 3 * (f & 4 ? c.n : 1);
        return [R, f & 1, T, f & 2];
      }),
    );
  }
  return layout.get(c);
}
export function applyClip(rig, list, V, c, time) {
  const x = Math.min(Math.max(time * list.fps, 0), c.n - 1),
    a = Math.floor(x),
    b = Math.min(a + 1, c.n - 1),
    u = x - a;
  tracks(list, c).forEach(([R, rm, T, tm], i) => {
    if (list.bones[i] === 'Translation_Data') return;
    const n = rig.bones[list.bones[i]],
      v = (o, m, k, j) => {
        const s = m ? k : 0,
          p = V[o + a * s + j];
        return p + (V[o + b * s + j] - p) * u;
      };
    n.quaternion.set(v(R, rm, 4, 0), v(R, rm, 4, 1), v(R, rm, 4, 2), v(R, rm, 4, 3)).normalize();
    n.position.set(v(T, tm, 3, 0), v(T, tm, 3, 1), v(T, tm, 3, 2)).divideScalar(list.unit);
    n.scale.set(1, 1, 1);
  });
  rig.root.updateMatrixWorld(true);
}

export function addAnimations(glb, list, V, clips) {
  if (!clips.length) return glb;
  const h = new DataView(glb),
    jl = h.getUint32(12, true),
    j = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jl))),
    bin = new Uint8Array(glb, 28 + jl, h.getUint32(20 + jl, true));
  const node = Object.fromEntries(j.nodes.map((n, i) => [n.name, i])),
    nb = list.bones.length;

  const keysOf = c => c.V || V,
    rest = list.bones.map(b => (j.nodes[node[b]].translation || [0, 0, 0]).map(v => v * list.unit)),
    moves = list.bones.map((_, i) =>
      clips.some(c => {
        const t = tracks(list, c)[i];
        return t[3] || [0, 1, 2].some(k => Math.abs(keysOf(c)[t[2] + k] - rest[i][k]) > 2);
      }),
    );
  const sizes = list.bones.map((_, i) => clips.some(c => c.sizes?.[i])),
    size1 = sizes.some(Boolean)
      ? clips.flatMap(c => list.bones.flatMap((_, i) => (sizes[i] ? c.sizes?.[i] || [1, 1, 1] : [])))
      : [];
  let nr = 0,
    nt = 0;
  for (const c of clips)
    tracks(list, c).forEach(([, rm, , tm], i) => {
      nr += rm ? c.n : 1;
      if (moves[i]) nt += tm ? c.n : 1;
    });
  const rot = new Int16Array(nr * 4),
    pos = new Float32Array(nt * 3),
    scl = Float32Array.from(size1),
    most = Math.max(...clips.map(c => c.n)),
    time = Float32Array.from({ length: most }, (_, i) => i / list.fps);
  const base = Math.ceil(bin.length / 4) * 4,
    view = (at, len) => j.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: len }) - 1,
    atT = base,
    atR = atT + time.byteLength,
    atP = atR + rot.byteLength,
    atS = atP + pos.byteLength;
  const vT = view(atT, time.byteLength),
    vR = view(atR, rot.byteLength),
    vP = view(atP, pos.byteLength),
    times = new Map(),
    still = new Map(),
    vS = scl.length ? view(atS, scl.byteLength) : 0;
  let r = 0,
    t = 0,
    z = 0;
  const acc = a => j.accessors.push(a) - 1,
    timeOf = n => {
      if (!times.has(n))
        times.set(n, acc({ bufferView: vT, componentType: 5126, count: n, type: 'SCALAR', min: [0], max: [time[n - 1]] }));
      return times.get(n);
    };
  const keys = (V, from, k, n, moving) => {
    const id = moving ? '' : k + ':' + V.subarray(from, from + k).join();
    if (!moving && still.has(id)) return still.get(id);
    const m = moving ? n : 1;
    let out;
    if (k === 4) {
      rot.set(V.subarray(from, from + m * 4), r);
      out = acc({ bufferView: vR, byteOffset: r * 2, componentType: 5122, normalized: true, count: m, type: 'VEC4' });
      r += m * 4;
    } else {
      for (let i = 0; i < m * 3; i++) pos[t + i] = V[from + i] / list.unit;
      out = acc({ bufferView: vP, byteOffset: t * 4, componentType: 5126, count: m, type: 'VEC3' });
      t += m * 3;
    }
    if (!moving) still.set(id, out);
    return out;
  };
  j.animations = clips.map(c => {
    const channels = [],
      samplers = [],
      add = (i, path, output, n) =>
        channels.push({ sampler: samplers.push({ input: timeOf(n), output }) - 1, target: { node: node[list.bones[i]], path } }),
      tr = tracks(list, c);
    for (let i = 0; i < nb; i++) {
      const [R, rm, T, tm] = tr[i];
      add(i, 'rotation', keys(keysOf(c), R, 4, c.n, rm), rm ? c.n : 1);
      if (moves[i]) add(i, 'translation', keys(keysOf(c), T, 3, c.n, tm), tm ? c.n : 1);
      if (sizes[i])
        add(i, 'scale', acc({ bufferView: vS, byteOffset: z++ * 12, componentType: 5126, count: 1, type: 'VEC3' }), 1);
    }
    return { name: c.id, channels, samplers };
  });
  const size = atS + scl.byteLength;
  j.buffers[0].byteLength = size;
  const js = new TextEncoder().encode(JSON.stringify(j)),
    jp = Math.ceil(js.length / 4) * 4,
    out = new Uint8Array(28 + jp + size),
    d = new DataView(out.buffer);
  d.setUint32(0, 0x46546c67, true);
  d.setUint32(4, 2, true);
  d.setUint32(8, out.length, true);
  d.setUint32(12, jp, true);
  d.setUint32(16, 0x4e4f534a, true);
  out.fill(32, 20, 20 + jp);
  out.set(js, 20);
  d.setUint32(20 + jp, size, true);
  d.setUint32(24 + jp, 0x4e4942, true);
  const o = 28 + jp;
  out.set(bin, o);
  for (const [at, a] of [
    [atT, time],
    [atR, rot],
    [atP, pos],
    [atS, scl],
  ])
    out.set(new Uint8Array(a.buffer), o + at);
  return out.buffer;
}

export function poseClip(rig, list, name) {
  const V = new Int16Array(list.bones.length * 10),
    put = (v, k) => Math.max(-32767, Math.min(32767, Math.round(v * k)));
  list.bones.forEach((b, i) => {
    const n = rig.bones[b],
      q = n.quaternion.clone().normalize(),
      p = n.position;
    V.set(
      [q.x, q.y, q.z, q.w].map(v => put(v, 32767)),
      i * 10,
    );
    V.set(
      [p.x, p.y, p.z].map(v => put(v, list.unit)),
      i * 10 + 4,
    );
  });
  return {
    id: name,
    n: 1,
    at: 0,
    f: list.bones.map(() => 0),
    V,
    sizes: list.bones.map(b => {
      const s = rig.bones[b].scale.toArray();
      return s.some(v => Math.abs(v - 1) > 1e-4) ? s : null;
    }),
  };
}
