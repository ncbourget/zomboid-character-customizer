import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { I, mul, inv, trans, scale } from './math.mjs';

const DATA = path.resolve(import.meta.dirname, '../public/data'),
  OUT = path.resolve(import.meta.dirname, '../../decompiled');
const cat = JSON.parse(fs.readFileSync(path.join(DATA, 'catalog.json')));
const meshCache = new Map(),
  texCache = new Map();
function mesh(f) {
  if (!meshCache.has(f)) {
    const b = fs.readFileSync(path.join(DATA, 'mesh', f + '.bin')),
      a = b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
      [, nv, ni, sk] = new Uint32Array(a, 0, 4);
    let o = 16;
    const t = (T, n) => {
      const r = new T(a, o, n);
      o += r.byteLength;
      return r;
    };
    meshCache.set(f, {
      matrix: [...t(Float32Array, 16)],
      pos: t(Float32Array, nv * 3),
      nrm: t(Float32Array, nv * 3),
      uv: t(Float32Array, nv * 2),
      j: t(Uint8Array, nv * 4),
      w: t(Uint8Array, nv * 4),
      idx: t(Uint32Array, ni),
      nv,
      skinned: !!sk,
    });
  }
  return meshCache.get(f);
}
function texture(f, tint, decal) {
  const k = [f, tint, decal].join();
  if (!texCache.has(k))
    texCache.set(
      k,
      (async () => {
        let img = sharp(path.join(DATA, 'tex', f)).ensureAlpha();
        const { width: w } = await img.metadata();
        if (decal) {
          const [df, x, y, dw, dh] = cat.decals[decal],
            s = w / 256;
          img = sharp(
            await img
              .composite([
                {
                  input: await sharp(path.join(DATA, 'tex', df))
                    .resize(Math.round(dw * s), Math.round(dh * s), { fit: 'fill' })
                    .toBuffer(),
                  left: Math.round(x * s),
                  top: Math.round((256 - y - dh) * s),
                },
              ])
              .png()
              .toBuffer(),
          );
        }
        const { data, info } = await img.toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }),
          ch = info.channels;
        if (ch !== 4) throw new Error(`${f}: ${ch} channels`);
        if (tint) for (let i = 0; i < data.length; i++) if (i % 4 < 3) data[i] *= tint[i % 4];
        const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
          .png()
          .toBuffer();
        let mid = 0,
          solid = 0,
          clear = 0;
        for (let i = 3; i < data.length; i += 16) data[i] < 20 ? clear++ : data[i] < 220 ? mid++ : solid++;
        return { png, mode: mid > 0.25 * (mid + solid) ? 'BLEND' : clear + mid ? 'MASK' : 'OPAQUE' };
      })(),
    );
  return texCache.get(k);
}
const names = cat.skeleton.map(b => b.name),
  joints = names.filter(n => cat.ibm[n]);
function glb(name, m, tex, s = 1) {
  const chunks = [],
    views = [],
    accessors = [];
  let len = 0;
  const view = (b, target) => {
    b = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
    views.push({ buffer: 0, byteOffset: len, byteLength: b.length, target });
    const pad = (4 - (b.length % 4)) % 4;
    chunks.push(b, Buffer.alloc(pad));
    len += b.length + pad;
    return views.length - 1;
  };
  const acc = (a, type, componentType, count, target, extra) =>
    accessors.push({ bufferView: view(a, target), componentType, count, type, ...extra }) - 1;
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  m.pos.forEach((v, i) => {
    lo[i % 3] = Math.min(lo[i % 3], v);
    hi[i % 3] = Math.max(hi[i % 3], v);
  });
  const attributes = {
    POSITION: acc(m.pos, 'VEC3', 5126, m.nv, 34962, { min: lo, max: hi }),
    NORMAL: acc(m.nrm, 'VEC3', 5126, m.nv, 34962),
    TEXCOORD_0: acc(m.uv, 'VEC2', 5126, m.nv, 34962),
  };
  const j = {
    asset: { version: '2.0', generator: 'zomboid-character-customizer' },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    materials: [{ name, doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 } }],
  };
  if (m.skinned) {
    attributes.JOINTS_0 = acc(
      m.j.map((b, i) => (m.w[i] ? joints.indexOf(names[b]) : 0)),
      'VEC4',
      5121,
      m.nv,
      34962,
    );
    attributes.WEIGHTS_0 = acc(m.w, 'VEC4', 5121, m.nv, 34962, { normalized: true });
    const world = [],
      at = {};
    cat.skeleton.forEach((b, i) => {
      const par = b.parent,
        pw = par < 0 ? I() : world[par];
      if (cat.ibm[b.name]) world[i] = inv(cat.ibm[b.name]);
      else {
        const v = cat.poses[0].nodes[i],
          [x, y, z, w] = v.slice(3, 7);
        world[i] = mul(
          pw,
          mul(
            trans(...v),
            mul(
              [
                1 - 2 * (y * y + z * z),
                2 * (x * y + z * w),
                2 * (x * z - y * w),
                0,
                2 * (x * y - z * w),
                1 - 2 * (x * x + z * z),
                2 * (y * z + x * w),
                0,
                2 * (x * z + y * w),
                2 * (y * z - x * w),
                1 - 2 * (x * x + y * y),
                0,
                0,
                0,
                0,
                1,
              ],
              scale(...v.slice(7)),
            ),
          ),
        );
      }
      if (b.name.endsWith('Nub')) return;
      at[i] = j.nodes.push({ name: b.name, matrix: mul(inv(pw), world[i]).map((v, k) => (k % 4 === 3 ? +(k === 15) : v)) }) - 1;
      if (par >= 0) (j.nodes[at[par]].children ??= []).push(at[i]);
      else j.scenes[0].nodes.push(at[i]);
    });
    const ibm = new Float32Array(joints.flatMap(n => cat.ibm[n].map((v, k) => (k % 4 === 3 ? +(k === 15) : v))));
    j.skins = [{ joints: joints.map(n => at[names.indexOf(n)]), inverseBindMatrices: acc(ibm, 'MAT4', 5126, joints.length) }];
    j.scenes[0].nodes.push(j.nodes.push({ name, mesh: 0, skin: 0 }) - 1);
  } else j.scenes[0].nodes.push(j.nodes.push({ name, mesh: 0, matrix: mul(m.matrix, scale(s)) }) - 1);
  j.meshes = [
    {
      name,
      primitives: [
        {
          attributes,
          indices: acc(m.nv < 65536 ? new Uint16Array(m.idx) : m.idx, 'SCALAR', m.nv < 65536 ? 5123 : 5125, m.idx.length, 34963),
          material: 0,
        },
      ],
    },
  ];
  if (tex) {
    j.images = [{ bufferView: view(tex.png), mimeType: 'image/png', name }];
    j.textures = [{ source: 0 }];
    j.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
    j.materials[0].alphaMode = tex.mode;
  }
  views.forEach(v => v.target ?? delete v.target);
  Object.assign(j, { buffers: [{ byteLength: len }], bufferViews: views, accessors });
  let js = Buffer.from(JSON.stringify(j));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const h = Buffer.alloc(20),
    c = Buffer.alloc(8);
  h.write('glTF');
  h.writeUInt32LE(2, 4);
  h.writeUInt32LE(28 + js.length + len, 8);
  h.writeUInt32LE(js.length, 12);
  h.write('JSON', 16);
  c.writeUInt32LE(len, 0);
  c.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([h, js, c, ...chunks]);
}
const clean = s =>
    s
      .replace(/[^\w .'-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^\.+/, '')
      .trim(),
  jobs = [];
const add = (dir, name, id, f, tex, o = {}) =>
  f &&
  jobs.push(async () => {
    const d = path.join(OUT, ...dir.map(clean));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(
      path.join(d, clean(id ? `${name} - ${id}` : name) + '.glb'),
      glb(name, mesh(f), tex && (await texture(tex, o.tint, o.decal)), o.scale),
    );
  });
for (const i of cat.items) {
  const id = i.id.split('.').pop(),
    c = cat.clothing[i.cloth],
    list = i.hand || i.world || [];
  list.forEach((k, v) => {
    const m = cat.models[k];
    add(['Items', i.cat], i.name, id + (v ? '_' + (v + 1) : ''), m.mesh, m.tex || (c || cat.clothing[i.hr || i.hl])?.tex[0], {
      scale: m.scale,
      tint: i.color,
    });
  });
  if (c)
    for (const [s, n] of [
      ['m', 'Male'],
      ['f', 'Female'],
    ])
      add(['Worn', n, i.cat], i.name, id, c[s], c.tex[0], { decal: c.decals?.[0] });
  else if (!list.length && i.hr) add(['Items', i.cat], i.name, id, cat.clothing[i.hr]?.m, cat.clothing[i.hr]?.tex[0]);
}
for (const [s, n] of [
  ['m', 'Male'],
  ['f', 'Female'],
]) {
  cat.body[s].skins.forEach((t, k) => add(['Characters'], `${n} skin ${k + 1}`, '', cat.body[s].mesh, t));
  for (const h of cat.hair[s]) add(['Hair', n], h.name, h.id, h.mesh, h.tex);
}
for (const b of cat.beards) add(['Beards'], b.name, b.id, b.mesh, b.tex);
const total = jobs.length;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (jobs.length) await jobs.shift()();
  }),
);
console.log(`${total} GLB files written to ${OUT}`);
