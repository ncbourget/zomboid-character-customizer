import * as THREE from 'three';
import { stamp, artImage } from './art.js';

const BASE = (import.meta.env?.BASE_URL ?? '/') + 'data/';
export let cat;
export async function loadCatalog() {
  const r = await fetch(BASE + 'catalog.json');
  if (!r.ok) throw new Error('catalog.json is missing. Run "npm run extract" first.');
  cat = await r.json();
  return cat;
}
export const asset = p => BASE + p;

const memo = fn => {
  const m = new Map();
  return k => {
    if (!m.has(k)) {
      const p = fn(k);
      p.catch(() => m.delete(k));
      m.set(k, p);
    }
    return m.get(k);
  };
};
export const loadImage = memo(
  f =>
    new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error('Texture failed to load: ' + f));
      i.src = BASE + 'tex/' + f;
    }),
);
const loadMesh = memo(async f => {
  const r = await fetch(`${BASE}mesh/${f}.bin`);
  if (!r.ok) throw new Error('Model failed to load: ' + f);
  const b = await r.arrayBuffer(),
    [magic, nv, ni, skinned] = new Uint32Array(b, 0, 4);
  if (magic !== 0x4d5a50) throw new Error('Model failed to load: ' + f);
  let o = 16;
  const take = (T, n) => {
    const a = new T(b, o, n);
    o += a.byteLength;
    return a;
  };
  const matrix = new THREE.Matrix4().fromArray(take(Float32Array, 16)),
    g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(take(Float32Array, nv * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(take(Float32Array, nv * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(take(Float32Array, nv * 2), 2));
  const J = take(Uint8Array, nv * 4),
    W = take(Uint8Array, nv * 4),
    idx = take(Uint32Array, ni);
  if (skinned) {
    const map = jointMap();
    g.setAttribute(
      'skinIndex',
      new THREE.BufferAttribute(
        J.map((j, i) => (W[i] ? map[j] : 0)),
        4,
      ),
    );
    g.setAttribute(
      'skinWeight',
      new THREE.BufferAttribute(
        Float32Array.from(W, w => w / 255),
        4,
      ),
    );
  }
  g.setIndex(new THREE.BufferAttribute(nv < 65536 ? new Uint16Array(idx) : idx, 1));
  return { g, matrix, skinned: !!skinned };
});

const joints = () => cat.skeleton.map(b => b.name).filter(n => cat.ibm[n]);
let jm;
const jointMap = () => (jm ??= (j => cat.skeleton.map(b => Math.max(0, j.indexOf(b.name))))(joints()));
export function makeRig(poseName, arms) {
  const names = joints(),
    bones = {},
    root = new THREE.Group();
  root.name = 'Armature';
  const keep = cat.skeleton.map(b => !b.name.endsWith('Nub'));
  cat.skeleton.forEach((b, i) => {
    if (!keep[i]) return;
    const n = (bones[b.name] = new THREE.Bone());
    n.name = b.name;
    let p = b.parent;
    while (p >= 0 && !keep[p]) p = cat.skeleton[p].parent;
    (p < 0 ? root : bones[cat.skeleton[p].name]).add(n);
  });
  const skeleton = new THREE.Skeleton(
    names.map(n => bones[n]),
    names.map(n => new THREE.Matrix4().fromArray(cat.ibm[n])),
  );
  const rig = { root, bones, skeleton, held: {} };
  setPose(rig, poseName, arms);
  return rig;
}
export function setPose(rig, name, arms = {}) {
  const p = cat.poses.find(p => p.name === name);
  cat.skeleton.forEach((b, i) => {
    const n = rig.bones[b.name];
    if (!n) return;
    if (p || !cat.ibm[b.name]) {
      const v = (p || cat.poses[0]).nodes[i];
      n.position.fromArray(v, 0);
      n.quaternion.fromArray(v, 3);
      n.scale.fromArray(v, 7);
      n.updateMatrixWorld(true);
      return;
    }
    n.parent.matrixWorld
      .clone()
      .invert()
      .multiply(new THREE.Matrix4().fromArray(cat.ibm[b.name]).invert())
      .decompose(n.position, n.quaternion, n.scale);
    n.updateMatrixWorld(true);
  });
  for (const side in arms) {
    const { hand, ...own } = (arms[side].startsWith('mirror-') ? mirrored(arms[side].slice(7)) : cat.holds[arms[side]])[side],
      [s, prop] = side === 'right' ? ['R', 'Bip01_Prop1'] : ['L', 'Bip01_Prop2'];
    for (const b in own) {
      const n = rig.bones[b];
      if (n) {
        n.position.fromArray(own[b], 0);
        n.quaternion.fromArray(own[b], 3);
        n.scale.fromArray(own[b], 7);
      }
    }
    rig.root.updateMatrixWorld(true);
    const n = rig.bones[prop];
    n.updateMatrix();
    n.parent.matrixWorld
      .clone()
      .invert()
      .multiply(rig.bones[`Bip01_${s}_Hand`].matrixWorld)
      .multiply(new THREE.Matrix4().fromArray(hand).invert())
      .multiply(n.matrix)
      .decompose(n.position, n.quaternion, n.scale);
  }
  rig.root.updateMatrixWorld(true);
}

export function adjust(rig, { rig: moved = {}, hands }) {
  const at = b => rig.bones[b].matrixWorld,
    grip = [
      ['Bip01_Prop1', 'Bip01_R_Hand'],
      ['Bip01_Prop2', 'Bip01_L_Hand'],
    ].map(([p, h]) => [p, h, at(h).clone().invert().multiply(at(p))]);
  rig.base = Object.fromEntries(
    Object.entries(rig.bones).map(([b, n]) => [b, { p: n.position.clone(), q: n.quaternion.clone(), s: n.scale.clone() }]),
  );
  const on = (n, d) => {
    if (d?.p) n.position.add(new THREE.Vector3(...d.p));
    if (d?.q) n.quaternion.multiply(new THREE.Quaternion(...d.q));
    if (d?.s) n.scale.multiply(new THREE.Vector3(...d.s));
  };
  for (const b in moved) if (rig.bones[b]) on(rig.bones[b], moved[b]);
  if (Object.keys(moved).length) {
    rig.root.updateMatrixWorld(true);
    for (const [p, h, rel] of grip) {
      const n = rig.bones[p];
      n.parent.matrixWorld.clone().invert().multiply(at(h)).multiply(rel).decompose(n.position, n.quaternion, n.scale);
    }
  }
  for (const side in rig.held) {
    const n = rig.held[side];
    n.position.set(0, 0, 0);
    n.quaternion.identity();
    n.scale.set(1, 1, 1);
    on(n, hands[side]?.rig);
  }
  rig.root.updateMatrixWorld(true);
}

const order = l => cat.locations.indexOf(l);
export const conflicts = (a, b) =>
  (a === b && !cat.multi.includes(a)) || cat.exclusive.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
export function autoPose(state) {
  if (state.base) return state.base.pose;
  if (state.body) return 'Zombie idle';
  const it = byId(state.hands.right?.id);
  if (!it || it.slot) return 'Idle';
  return (
    {
      rifle: 'Aim rifle',
      handgun: 'Aim handgun',
      spear: 'Spear',
      heavy: 'Heavy weapon',
      bat: it.two ? 'Idle, two-handed' : 'Idle',
    }[it.anim] || 'Idle'
  );
}

const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1),
  FLIPZ = new THREE.Matrix4().makeScale(1, 1, -1),
  mirrors = {};
function mirrored(name) {
  if (mirrors[name]) return mirrors[name];
  const other = b =>
      b.replace(/_([LR])_/, (_, s) => (s === 'L' ? '_R_' : '_L_')).replace(/Prop([12])$/, (_, n) => 'Prop' + (3 - n)),
    bind = b => new THREE.Matrix4().fromArray(cat.ibm[b]).invert(),
    turn = b =>
      FLIP.clone()
        .multiply(bind(other(b)))
        .invert()
        .multiply(bind(b));
  const local = v =>
      new THREE.Matrix4().compose(
        new THREE.Vector3(...v.slice(0, 3)),
        new THREE.Quaternion(...v.slice(3, 7)),
        new THREE.Vector3(...v.slice(7)),
      ),
    list = m => {
      const p = new THREE.Vector3(),
        q = new THREE.Quaternion(),
        k = new THREE.Vector3();
      m.decompose(p, q, k);
      return [...p.toArray(), ...q.toArray(), ...k.toArray()];
    },
    out = {};
  for (const [side, from] of [
    ['right', 'left'],
    ['left', 'right'],
  ]) {
    const { hand, ...own } = cat.holds[name][from],
      res = (out[side] = {}),
      root = turn('Bip01').invert(),
      end = other(`Bip01_${side === 'right' ? 'L' : 'R'}_Hand`);
    for (const b in own) {
      const to = other(b),
        i = cat.skeleton.findIndex(x => x.name === to),
        up = cat.skeleton[cat.skeleton[i].parent].name;
      if (!cat.ibm[to] || !cat.ibm[other(to)]) continue;
      res[to] = list(
        turn(up)
          .invert()
          .multiply(local(own[b]))
          .multiply(/Prop/.test(to) ? FLIPZ : turn(to)),
      );
    }
    res.hand = root.clone().multiply(new THREE.Matrix4().fromArray(hand)).multiply(turn(end)).toArray();
  }
  return (mirrors[name] = out);
}

export function holdArms(state, name) {
  if (state.base && state.pose === 'Auto') return state.base.arms;
  if (state.pose !== 'Auto' && !['Idle', 'Walk', 'Run', 'Sit on ground'].includes(name)) return {};
  const { right, left } = state.hands,
    r = byId(right?.id),
    l = byId(left?.id),
    out = {},
    shown = i => i && (modelsOf(i).length || i.hr || i.hl);
  const reads = (i, w, side) => shown(i) && i.read && !carried(i, side, w);
  if (reads(r, right, 'right')) {
    out.right = 'mirror-read-' + r.read;
    if (!shown(l)) out.left = out.right;
  } else if (shown(r) && r.hold && !carried(r, 'right', right)) {
    out.right = r.hold;
    if (r.both) out.left = r.hold;
  }
  if (reads(l, left, 'left')) {
    out.left = 'read-' + l.read;
    if (!shown(r)) out.right = out.left;
  } else if (shown(l) && l.hold && !carried(l, 'left', left)) out.left = (name === 'Aim handgun' ? 'gun-' : '') + l.hold;
  return out;
}
let ids;
export const byId = id => (ids ??= new Map(cat.items.map(i => [i.id, i]))).get(id);

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
const hasArt = art => !!art && Object.values(art).some(a => artImage(a?.id));

async function surface(file, bone) {
  const { g, matrix, skinned } = await loadMesh(file),
    m = skinned
      ? new THREE.Matrix4()
      : bone
        ? new THREE.Matrix4()
            .fromArray(cat.ibm[bone] || cat.ibm.Bip01_Head)
            .invert()
            .multiply(matrix)
        : matrix,
    at = g.attributes;
  return {
    held: !skinned && !bone,
    pos: at.position.clone().applyMatrix4(m).array,
    normal: at.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m)).array,
    uv: at.uv.array,
    index: g.index.array,
  };
}

const pixels = new Map(),
  alphas = f => {
    if (!pixels.has(f))
      pixels.set(
        f,
        loadImage(f).then(i => {
          const c = canvas(256, 256),
            x = c.getContext('2d');
          x.drawImage(i, 0, 0, 256, 256);
          return x.getImageData(0, 0, 256, 256).data;
        }),
      );
    return pixels.get(f);
  };
const chance = (seed, n) => {
  let h = Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(n + 7, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
};
const amount = (total, seed, n) => (total ? Math.min(1, Math.max(0, total * 2 - chance(seed, n))) : 0);
const splash = (state, parts) => {
  const out = parts
    .flatMap(p => [
      [cat.splat.blood, cat.splat.masks[p], amount(state.blood, state.splat, p), true],
      [cat.splat.dirt, cat.splat.masks[p], amount(state.dirt, state.splat, p + 50)],
    ])
    .filter(s => s[2] > 0);
  return out.length ? out : null;
};
async function soil(x, list) {
  const mul = new Float32Array(256 * 256 * 3).fill(1),
    full = a => 1 - (1 - a / 255) ** 3;
  for (const [over, mask, level, red] of list) {
    const [o, m] = await Promise.all([alphas(over), alphas(mask)]);
    for (let i = 0, k = 0; i < o.length; i += 4, k += 3) {
      if (!m[i + 3]) continue;
      const f = Math.max(0, full(o[i + 3]) * full(m[i + 3]) - (1 - level)) / level;
      if (f) for (let j = 0; j < 3; j++) mul[k + j] *= 1 - f + f * (red && !j ? 0.5 : o[i + j] / 255);
    }
  }
  const c = canvas(256, 256),
    y = c.getContext('2d'),
    d = y.createImageData(256, 256);
  for (let i = 0, k = 0; i < d.data.length; i += 4, k += 3) {
    for (let j = 0; j < 3; j++) d.data[i + j] = mul[k + j] * 255;
    d.data[i + 3] = 255;
  }
  y.putImageData(d, 0, 0);
  const { width: w, height: h } = x.canvas,
    was = canvas(w, h);
  was.getContext('2d').drawImage(x.canvas, 0, 0);
  x.globalCompositeOperation = 'multiply';
  x.drawImage(c, 0, 0, w, h);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(was, 0, 0);
  x.globalCompositeOperation = 'source-over';
}

const underwear = memo(async sex => {
  const { skins } = cat.body[sex],
    [a, b] = await Promise.all([alphas(skins[0]), alphas(skins.at(-1))]);
  return Uint8Array.from({ length: 65536 }, (_, n) => {
    const i = n * 4;
    return Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 40;
  });
});
const light = c => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
async function dye(x, { from, to, sex, wounds }) {
  const { width: w, height: h } = x.canvas,
    d = x.getImageData(0, 0, w, h),
    p = d.data,
    keep = sex && (await underwear(sex)),
    goal = [1, 3, 5].map(k => parseInt(to.slice(k, k + 2), 16)),
    base = light(from);
  for (let i = 0, n = 0; i < p.length; i += 4, n++) {
    if (!p[i + 3] || keep?.[((((n / w) * 256) / h) | 0) * 256 + ((((n % w) * 256) / w) | 0)]) continue;
    const px = [p[i], p[i + 1], p[i + 2]],
      l = light(px) || 1;
    let f = 1;
    if (wounds) {
      const red = px[0] / l - from[0] / base;
      f = l > base * 1.7 ? 0 : 1 - Math.min(1, Math.max(0, (red - 0.07) / 0.14)) * Math.min(1, l / 30);
    }
    for (let j = 0; j < 3; j++) p[i + j] = px[j] + (Math.min(255, (l / base) * goal[j]) - px[j]) * f;
  }
  x.putImageData(d, 0, 0);
}
async function layer(file, { tint, off, folder, decal, art, on, soiled, dyed } = {}) {
  const img = file ? await loadImage(file) : blank(),
    own = hasArt(art),
    full = own && artImage(art.all?.id),
    base = full || img,
    sides = own && Object.keys(art).some(k => k !== 'all' && artImage(art[k].id));
  const up = sides ? Math.max(1, Math.round(2048 / Math.max(base.width, base.height))) : 1,
    c = canvas(base.width * up, base.height * up),
    x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.drawImage(base, 0, 0, c.width, c.height);
  if (full) {
    if (full.solid && file) {
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(img, 0, 0, c.width, c.height);
      x.globalCompositeOperation = 'source-over';
    }
  } else {
    if (decal && cat.decals[decal] && !artImage(art?.front?.id)) {
      const [f, dx, dy, w, h] = cat.decals[decal],
        s = c.width / 256;
      x.drawImage(await loadImage(f), dx * s, (256 - dy - h) * s, w * s, h * s);
    }
    if (tint) {
      x.globalCompositeOperation = 'multiply';
      x.fillStyle = tint;
      x.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(img, 0, 0, c.width, c.height);
      x.globalCompositeOperation = 'source-over';
    }
  }
  if (sides) stamp(x, art, await on());
  if (dyed) await dye(x, dyed);
  if (soiled) await soil(x, soiled);
  const m = cat.masks[folder];
  if (off?.size && m) {
    const k = canvas(c.width, c.height),
      y = k.getContext('2d');
    for (const p of cat.parts) if (!off.has(p) && m[p]) y.drawImage(await loadImage(m[p]), 0, 0, c.width, c.height);
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(k, 0, 0);
  }
  return c;
}
const alphaKind = c => {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let mid = 0,
    solid = 0,
    clear = 0;
  for (let i = 3; i < d.length; i += 16) {
    const a = d[i];
    if (a < 20) clear++;
    else if (a < 220) mid++;
    else solid++;
  }
  return mid > 0.25 * (mid + solid) ? 'blend' : clear + mid ? 'mask' : 'opaque';
};
function material(c, name) {
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = c.width <= 256 ? THREE.NearestFilter : THREE.LinearFilter;
  t.name = name;
  const k = alphaKind(c),
    m = new THREE.MeshStandardMaterial({ map: t, roughness: 1, metalness: 0, side: THREE.DoubleSide, name });
  if (k === 'mask') m.alphaTest = 0.5;
  if (k === 'blend') {
    m.transparent = true;
    m.depthWrite = false;
  }
  return m;
}
const blank = () => {
  const c = canvas(4, 4),
    x = c.getContext('2d');
  x.fillStyle = '#aaa';
  x.fillRect(0, 0, 4, 4);
  return c;
};

function attachment(a) {
  if (!a) return new THREE.Matrix4();
  const r = a.slice(3, 6).map(v => (v * Math.PI) / 180),
    X = new THREE.Matrix4(),
    t = new THREE.Matrix4();
  X.makeTranslation(a[0], a[1], a[2])
    .multiply(t.makeRotationX(r[0]))
    .multiply(t.makeRotationY(r[1]))
    .multiply(t.makeRotationZ(r[2]))
    .multiply(t.makeScale(a[6], a[6], a[6]));
  const S = new THREE.Matrix4().makeScale(1, 1, -1);
  return S.clone().multiply(X).multiply(S);
}
const itemTint = it => it.color && `rgb(${it.color.map(v => Math.round(v * 255))})`;
export const modelsOf = it => it.hand || it.world || [];

export const closedOf = it => closed(it);
const same = (a, b) => cat.models[a]?.mesh === cat.models[b]?.mesh,
  canOpen = new Map();
export const openable = it => {
  if (!it?.read || !it.hand) return false;
  if (!canOpen.has(it.id)) canOpen.set(it.id, !same(it.hand[0], closed(it)[0]));
  return canOpen.get(it.id);
};
export const isOpen = (it, sel, side) => (openable(it) ? (sel?.open ?? side !== 'right') : side !== 'right');
const carried = (it, side, sel) => (it.read ? !isOpen(it, sel, side) : it.cat === 'Skill Book' && !it.hand);

const closed = it =>
  (it.world || it.hand).map(id => {
    const m = cat.models[id];
    if (/magazineopen1\.png$/.test(m.tex) && cat.models.tvmagazineground) return 'tvmagazineground';
    return (
      (/bookopen$/.test(m.mesh) &&
        Object.keys(cat.models).find(k => /bookclosednew$/.test(cat.models[k].mesh) && cat.models[k].tex === m.tex)) ||
      id
    );
  });
const sides = {};
function carry(g, inner, bone) {
  sides[bone] ??= makeRig('Idle').bones[bone].matrixWorld.clone();
  const b = new THREE.Box3().setFromBufferAttribute(g.attributes.position).applyMatrix4(inner),
    s = b.getSize(new THREE.Vector3()).toArray(),
    [thin, wide, long] = [0, 1, 2].sort((a, c) => s[a] - s[c]);
  const to = [1, -1, 1],
    rows = [thin, wide, long].map((a, n) => {
      const v = [0, 0, 0];
      v[a] = to[n];
      return v;
    }),
    m = new THREE.Matrix4().set(...rows[0], 0, ...rows[1], 0, ...rows[2], 0, 0, 0, 0, 1);
  if (m.determinant() < 0) for (const k of [0, 4, 8]) m.elements[k] *= -1;
  const at = new THREE.Vector3().setFromMatrixPosition(sides[bone]);
  at.y -= s[wide] / 2 - 0.012;
  return sides[bone]
    .clone()
    .invert()
    .multiply(new THREE.Matrix4().makeTranslation(at))
    .multiply(m)
    .multiply(new THREE.Matrix4().makeTranslation(b.getCenter(new THREE.Vector3()).negate()));
}
function mirrorProp(g, inner, at) {
  const b = new THREE.Box3().setFromBufferAttribute(g.attributes.position).applyMatrix4(inner),
    s = b.getSize(new THREE.Vector3()).toArray(),
    c = b.getCenter(new THREE.Vector3()),
    wide = s.indexOf(Math.max(...s)),
    k = [1, 1, 1];
  k[wide] = -1;
  return FLIPZ.clone()
    .multiply(at)
    .multiply(new THREE.Matrix4().makeTranslation(c))
    .multiply(new THREE.Matrix4().makeScale(...k))
    .multiply(new THREE.Matrix4().makeTranslation(c.clone().negate()))
    .multiply(inner);
}
async function prop(it, sel, bone) {
  const side = bone && carried(it, bone === 'Bip01_Prop1' ? 'right' : 'left', sel),
    list = side || (!bone && sel.open === false && openable(it)) ? closed(it) : modelsOf(it),
    d = cat.models[list[(sel.v || 0) % list.length]];
  if (!d) return null;
  const file = d.tex || clothTex(it, sel),
    [{ g, matrix }, c] = await Promise.all([
      loadMesh(d.mesh),
      file || hasArt(sel.art)
        ? layer(file, { tint: sel.tint || itemTint(it), art: sel.art, on: () => surface(d.mesh), soiled: sel.soiled })
        : blank(),
    ]);
  const m = new THREE.Mesh(g, material(c, it.name));
  m.name = it.name;
  const twin = d.att[bone === 'Bip01_Prop1' ? 'Bip01_Prop2' : 'Bip01_Prop1'];
  const inner = matrix.clone().scale(new THREE.Vector3(d.scale, d.scale, d.scale));
  if (side) carry(g, inner, bone).multiply(inner).decompose(m.position, m.quaternion, m.scale);
  else if (it.read && bone === 'Bip01_Prop1')
    mirrorProp(g, inner, attachment(d.att.Bip01_Prop2)).decompose(m.position, m.quaternion, m.scale);
  else
    (bone ? attachment(d.att[bone] || (twin && [0, 0, 0, 0, 0, 0, twin[6]])) : new THREE.Matrix4())
      .multiply(inner)
      .decompose(m.position, m.quaternion, m.scale);
  for (const id of sel.mods || []) {
    const fit = it.mods?.[id],
      p = fit && cat.models[fit.m];
    if (!p) continue;
    const [{ g: pg, matrix: pm }, pc] = await Promise.all([loadMesh(p.mesh), p.tex ? layer(p.tex) : blank()]),
      o = new THREE.Mesh(pg, material(pc, byId(id).name));
    o.name = byId(id).name;
    attachment(fit.at)
      .multiply(attachment(fit.self))
      .multiply(pm)
      .scale(new THREE.Vector3(p.scale, p.scale, p.scale))
      .decompose(o.position, o.quaternion, o.scale);
    m.add(o);
  }
  return m;
}
const clothTex = (it, sel) => {
  const c = cat.clothing[it.cloth || it.hr || it.hl];
  return c?.tex[(sel.v || 0) % c.tex.length];
};
async function garment(rig, cid, sex, name, c) {
  const def = cat.clothing[cid],
    f = def[sex] || def.m || def.f;
  if (!f) return null;
  const { g, matrix, skinned } = await loadMesh(f),
    mat = material(c, name);
  if (skinned) {
    const m = new THREE.SkinnedMesh(g, mat);
    m.name = name;
    m.bind(rig.skeleton, new THREE.Matrix4());
    m.frustumCulled = false;
    return { mesh: m, parent: rig.root };
  }
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  matrix.decompose(m.position, m.quaternion, m.scale);
  return { mesh: m, parent: rig.bones[def.bone] || rig.bones.Bip01_Head };
}

const clothLayer = async (cid, sel, sex) => {
  const c = cat.clothing[cid];
  return c.tex.length || hasArt(sel.art)
    ? layer(c.tex[(sel.v || 0) % c.tex.length], {
        tint: sel.tint,
        decal: sel.decal,
        art: sel.art,
        on: () => surface(c[sex] || c.m || c.f, c.bone || 'Bip01_Head'),
      })
    : blank();
};

export async function textureOf(it, sel, state) {
  const c = cat.clothing[it.cloth || it.hr || it.hl],
    list = modelsOf(it),
    d = it.cloth ? null : cat.models[list[(sel.v || 0) % list.length]],
    file = d?.tex || clothTex(it, sel);
  if (!file) return null;
  const mesh = d?.mesh || c?.[state.sex] || c?.m || c?.f;
  return layer(file, {
    tint: sel.tint || (it.cloth ? undefined : itemTint(it)),
    decal: sel.decal,
    art: sel.art,
    on: () => surface(mesh || bodyOf(state).mesh, !d && mesh && (c.bone || 'Bip01_Head')),
  });
}

export const skinTexture = (it, v = 0) => {
  const c = cat.clothing[it.cloth];
  return layer(c.tex[v], { decal: c.decals?.[0], tint: c.tint ? itemTint(it) : undefined });
};

export const stubbles = () => [
  { id: 'M_Hair_Stubble', name: 'Male Stubble', kind: 'stubble', sex: 'm', tex: cat.body.m.stubble },
  { id: 'F_Hair_Stubble', name: 'Female Stubble', kind: 'stubble', sex: 'f', tex: cat.body.f.stubble },
  { id: 'M_Beard_Stubble', name: 'Beard Stubble', kind: 'beardStubble', sex: 'm', tex: cat.body.m.beard },
];

export const bodyOf = state => {
  const b = cat.body[state.sex];
  return state.body ? { ...b, hairy: null, ...b.undead[state.body - 1] } : b;
};
export async function buildCharacter(state) {
  const sex = state.sex,
    body = bodyOf(state),
    base = state.pose === 'Auto' ? autoPose(state) : state.pose,
    rig = makeRig(base, holdArms(state, base)),
    jobs = [];
  const hidden = l => state.worn.some(w => cat.hide.some(([a, b]) => a === byId(w.id).loc && b === l));
  const worn = state.worn
    .map(s => ({ s, it: byId(s.id) }))
    .filter(w => !hidden(w.it.loc))
    .sort((a, b) => order(a.it.loc) - order(b.it.loc));

  const off = new Set(),
    DEF = 'media/textures/body/masks';
  let under = DEF;
  const paint = [],
    clean = new Set(cat.splat.masks.keys());
  for (const { s, it } of [...worn].reverse()) {
    const c = cat.clothing[it.cloth],
      hasMesh = c[sex] || c.m || c.f,
      file = clothTex(it, s);
    const folder = c.mf === DEF ? under : c.mf,
      o = folder === 'none' || folder.includes('clothes/hat/masks') ? new Set() : new Set(off);
    const mine = (it.blood || []).filter(p => clean.delete(p)),
      opts = {
        soiled: splash(state, mine),
        tint: s.tint,
        off: o,
        folder,
        decal: s.decal,
        art: s.art,
        on: () => surface(hasMesh || body.mesh, hasMesh && (c.bone || 'Bip01_Head')),
      };
    if (hasMesh)
      jobs.push(
        (file || hasArt(s.art) ? layer(file, opts) : Promise.resolve(blank())).then(t => garment(rig, it.cloth, sex, it.name, t)),
      );
    else if (file) paint.unshift(layer(file, opts));
    c.off.forEach(p => off.add(p));
    if (c.uf !== DEF) under = c.uf;
  }
  const hairTint = state.hairColor,
    stub = stubbles()
      .filter(s => state[s.kind] === s.id)
      .map(s => layer(s.tex, { tint: hairTint, off, folder: under }));
  jobs.push(
    (async () => {
      const own = state.body ? state.zskinColor : state.skinColor,
        bones = state.body === 4;
      let n = state.body ? (state.zskin || 0) % body.skins.length : state.skin;
      if (own && !state.body) n = 0;
      if (own && bones && !n) n = 1;
      const dyed = own && {
        from: (state.body ? body.colors : cat.skinColors)[n],
        to: own,
        sex: !bones && sex,
        wounds: state.body && !bones,
      };
      const layers = await Promise.all([
        layer(((state.chestHair && body.hairy) || body.skins)[n], {
          dyed,
          soiled: splash(state, [...clean]),
          off,
          folder: under,
        }),
        ...stub,
        ...paint,
      ]);
      const size = Math.max(...layers.map(l => l.width)),
        c = canvas(size, size),
        x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      layers.forEach(l => x.drawImage(l, 0, 0, size, size));
      const { g } = await loadMesh(body.mesh),
        m = new THREE.SkinnedMesh(g, material(c, 'Body'));
      m.name = 'Body';
      m.bind(rig.skeleton, new THREE.Matrix4());
      m.frustumCulled = false;
      return { mesh: m, parent: rig.root };
    })(),
  );

  const hats = worn.map(w => cat.clothing[w.it.cloth].hat).filter(Boolean),
    styles = cat.hair[sex];
  let hair = styles.find(h => h.id === state.hair);
  const h = hats.find(x => x !== 'nobeard');
  if (h && hair) hair = h.startsWith('nohair') ? null : styles.find(s => s.id === hair.alt[h]) || hair;
  const beard = sex === 'm' && !hats.some(x => x.includes('nobeard')) && cat.beards.find(b => b.id === state.beard);
  for (const [st, n] of [
    [hair, 'Hair'],
    [beard, 'Beard'],
  ])
    if (st?.mesh)
      jobs.push(
        layer(st.tex, { tint: hairTint }).then(async c => {
          const { g } = await loadMesh(st.mesh),
            m = new THREE.SkinnedMesh(g, material(c, n));
          m.name = n;
          m.bind(rig.skeleton, new THREE.Matrix4());
          m.frustumCulled = false;
          return { mesh: m, parent: rig.root };
        }),
      );

  for (const [side, bone] of [
    ['right', 'Bip01_Prop1'],
    ['left', 'Bip01_Prop2'],
  ]) {
    const s = state.hands[side],
      it = s && byId(s.id);
    if (!it) continue;
    const cid = side === 'right' ? it.hr : it.hl;
    const own = m => {
      if (!m || m.mesh.isSkinnedMesh) return m;
      const g = (rig.held[side] = new THREE.Group());
      g.name = side === 'right' ? 'Right_hand_item' : 'Left_hand_item';
      g.add(m.mesh);
      return { mesh: g, parent: m.parent };
    };
    if (cid && cat.clothing[cid])
      jobs.push(
        clothLayer(cid, s, sex)
          .then(c => garment(rig, cid, sex, it.name, c))
          .then(own),
      );
    else
      jobs.push(
        prop(
          it,
          it.weapon && state.blood ? { ...s, soiled: [[cat.splat.weapon, cat.splat.weaponMask, state.blood, true]] } : s,
          bone,
        ).then(m => own(m && { mesh: m, parent: rig.bones[bone] })),
      );
  }
  const done = await Promise.allSettled(jobs),
    failed = done.filter(d => d.status === 'rejected').map(d => d.reason.message);
  for (const d of done) if (d.value) d.value.parent.add(d.value.mesh);
  const group = new THREE.Group();
  group.name = 'Zomboid_Character';
  group.add(rig.root);
  group.updateMatrixWorld(true);
  adjust(rig, state);
  return { group, rig, failed };
}
export async function buildItem(it, sel = {}, sex = 'm', worn = false) {
  const def = cat.clothing[it.cloth],
    g = new THREE.Group();
  g.name = it.name;
  const m = worn && (def?.m || def?.f) ? null : await prop(it, sel, null).catch(() => null);
  if (m) {
    g.add(m);
    return g;
  }
  const cid = it.cloth || it.hr || it.hl,
    c = cat.clothing[cid];
  if (!c || !(c.m || c.f)) return null;
  const rig = makeRig('Rest pose'),
    r = await garment(rig, cid, sex, it.name, await clothLayer(cid, sel, sex));
  r.parent.add(r.mesh);
  g.add(rig.root);
  g.updateMatrixWorld(true);
  return g;
}
export async function buildHair(st, color) {
  const rig = makeRig('Rest pose'),
    g = new THREE.Group();
  if (st.mesh) {
    const { g: geo } = await loadMesh(st.mesh),
      m = new THREE.SkinnedMesh(geo, material(await layer(st.tex, { tint: color }), 'Hair'));
    m.bind(rig.skeleton, new THREE.Matrix4());
    rig.root.add(m);
  }
  g.add(rig.root);
  g.updateMatrixWorld(true);
  return g;
}

export function trimmed(mesh) {
  const g = mesh.geometry,
    c = mesh.material.map?.image;
  if (!mesh.material.alphaTest || !c) return g;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data,
    uv = g.attributes.uv,
    ix = g.index.array,
    keep = [],
    wrap = v => v - Math.floor(v),
    N = 12;
  const seen = (u, v) =>
    d[(Math.min(c.height - 1, (wrap(v) * c.height) | 0) * c.width + Math.min(c.width - 1, (wrap(u) * c.width) | 0)) * 4 + 3] >=
    128;
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, e] = [ix[i], ix[i + 1], ix[i + 2]];
    let vis = false;
    for (let p = 0; p <= N && !vis; p++)
      for (let q = 0; q <= N - p && !vis; q++) {
        const r = (N - p - q) / N;
        vis = seen(
          uv.getX(a) * r + (uv.getX(b) * p) / N + (uv.getX(e) * q) / N,
          uv.getY(a) * r + (uv.getY(b) * p) / N + (uv.getY(e) * q) / N,
        );
      }
    if (vis) keep.push(a, b, e);
  }
  if (keep.length === ix.length) return g;
  if (!keep.length) return null;
  const map = new Map(),
    idx = keep.map(v => {
      if (!map.has(v)) map.set(v, map.size);
      return map.get(v);
    }),
    out = new THREE.BufferGeometry(),
    old = [...map.keys()];
  for (const [n, at] of Object.entries(g.attributes)) {
    const arr = new at.array.constructor(old.length * at.itemSize);
    old.forEach((v, i) => {
      for (let k = 0; k < at.itemSize; k++) arr[i * at.itemSize + k] = at.array[v * at.itemSize + k];
    });
    out.setAttribute(n, new THREE.BufferAttribute(arr, at.itemSize));
  }
  return out.setIndex(idx);
}
export function dispose(o) {
  o?.traverse(n => {
    if (n.material) {
      n.material.map?.dispose();
      n.material.dispose();
    }
  });
}
