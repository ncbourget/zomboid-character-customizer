import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { makeFloor } from './floor.js';
import { cat, byId, autoPose, holdArms } from './character.js';

const V = (...a) => new THREE.Vector3(...a),
  Q = () => new THREE.Quaternion(),
  $ = s => document.querySelector(s);
const PARTS = {
  Clavicle: 'shoulder',
  UpperArm: 'upper arm',
  Forearm: 'forearm',
  Hand: 'hand',
  Finger0: 'thumb',
  Finger1: 'fingers',
  Thigh: 'thigh',
  Calf: 'shin',
  Foot: 'foot',
  Toe0: 'toes',
};
export const BONES = {
  Bip01: 'Whole body',
  Bip01_Pelvis: 'Pelvis',
  Bip01_Spine: 'Hips and waist',
  Bip01_Spine1: 'Chest',
  Bip01_Neck: 'Neck',
  Bip01_Head: 'Head',
  ...Object.fromEntries(
    [
      ['L', 'Left'],
      ['R', 'Right'],
    ].flatMap(([s, side]) => Object.entries(PARTS).map(([b, n]) => [`Bip01_${s}_${b}`, `${side} ${n}`])),
  ),
  Bip01_BackPack: 'Backpack',
  Bip01_DressFront: 'Skirt front',
  Bip01_DressFront02: 'Skirt front, lower',
  Bip01_DressBack: 'Skirt back',
  Bip01_DressBack02: 'Skirt back, lower',
};
const EXTRA = /BackPack|Dress/;
const LIMBS = ['L', 'R'].flatMap(s =>
  [
    ['UpperArm', 'Forearm', 'Hand'],
    ['Thigh', 'Calf', 'Foot'],
  ].map(l => l.map(b => `Bip01_${s}_${b}`)),
);

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-5);
export function tidy(d) {
  const nums = (a, n, lo, hi) =>
      Array.isArray(a) && a.length === n && a.every(Number.isFinite)
        ? a.map(v => +Math.min(hi, Math.max(lo, v)).toFixed(6))
        : null,
    out = {},
    p = nums(d?.p, 3, -5, 5),
    s = nums(d?.s, 3, 0.01, 50);
  let q = nums(d?.q, 4, -1, 1);
  if (q) {
    const l = Math.hypot(...q);
    q = l > 0.01 ? q.map(v => (v / l) * (q[3] < 0 ? -1 : 1)) : null;
  }
  if (p && !near(p, [0, 0, 0])) out.p = p;
  if (q && !near(q, [0, 0, 0, 1])) out.q = q;
  if (s && !near(s, [1, 1, 1])) out.s = s;
  return Object.keys(out).length ? out : null;
}
export const tidyAll = r =>
  Object.fromEntries(
    Object.keys(BONES)
      .map(b => [b, Object.hasOwn(r || {}, b) && tidy(r[b])])
      .filter(([, d]) => d),
  );

export function makeRigTool({
  scene,
  camera,
  controls,
  dom,
  draw,
  current,
  state,
  pose,
  keep,
  allowed,
  starting,
  settings,
  saveSettings,
  menus,
  history,
  poses,
}) {
  let on = false,
    sel = null,
    picks = new Set(),
    hover = null,
    op = null,
    modal = null,
    mode = 'rotate',
    mouse = null,
    swallow = false,
    sig = '',
    hidden = new Set(),
    lasso = null,
    snapOn = false,
    fineOn = false;
  const node = (n = sel) => {
    const r = current()?.rig;
    return !r || !n ? null : n[0] === '@' ? r.held[n.slice(1)] : r.bones[n];
  };
  const worldQ = o => o.getWorldQuaternion(Q()),
    worldP = o => o.getWorldPosition(V());

  const slot = n => (n[0] === '@' ? state().hands[n.slice(1)] : null);
  const change = n => (slot(n) ? slot(n).rig : state().rig[n]) || null;
  function put(n, d) {
    d = tidy(d);
    const s = state(),
      h = slot(n);
    if (h) {
      if (d) h.rig = d;
      else delete h.rig;
      return;
    }
    if (d && s.pose === 'Auto' && !s.base) {
      const p = autoPose(s);
      s.base = { pose: p, arms: holdArms(s, p) };
    }
    if (d) s.rig[n] = d;
    else delete s.rig[n];
    if (!Object.keys(s.rig).length) delete s.base;
  }
  function store(n) {
    const o = node(n),
      b = n[0] === '@' ? { p: V(), q: Q(), s: V(1, 1, 1) } : current().rig.base[n];
    put(n, {
      p: o.position.clone().sub(b.p).toArray(),
      q: b.q.clone().invert().multiply(o.quaternion).toArray(),
      s: o.scale.clone().divide(b.s).toArray(),
    });
  }
  const snapshot = () => {
    const s = state();
    return structuredClone({ rig: s.rig, base: s.base, left: s.hands.left?.rig, right: s.hands.right?.rig });
  };
  function restore(x) {
    const s = state(),
      c = structuredClone(x),
      set = (o, k, v) => {
        if (v) o[k] = v;
        else delete o[k];
      };
    s.rig = c.rig;
    set(s, 'base', c.base);
    for (const h of ['left', 'right']) if (s.hands[h]) set(s.hands[h], 'rig', c[h]);
  }

  const limb = n => LIMBS.find(l => l[1] === n || l[2] === n),
    ik = () => $('#ik').checked;
  function turnTo(n, q) {
    const o = node(n);
    o.quaternion.copy(worldQ(o.parent).invert().multiply(q)).normalize();
    o.updateMatrixWorld(true);
  }
  const frame = (x, n) => {
    x = x.clone().normalize();
    const z = n.clone().addScaledVector(x, -x.dot(n)).normalize();
    return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
  };
  const across = (v, dir) => v.clone().addScaledVector(dir, -v.dot(dir));
  function reach(l, target, toward, facing) {
    const [A, B, C] = l.map(n => node(n)),
      a = worldP(A),
      b = worldP(B),
      c = worldP(C),
      qa = worldQ(A),
      qb = worldQ(B),
      qc = worldQ(C),
      ab = b.clone().sub(a),
      bc = c.clone().sub(b),
      L1 = ab.length(),
      L2 = bc.length(),
      ac = c.clone().sub(a).normalize();
    let bend = across(ab, ac);
    if (bend.length() < 0.02 * (L1 + L2)) {
      const rest = Q().setFromRotationMatrix(new THREE.Matrix4().fromArray(cat.ibm.Bip01).invert());
      bend = across(V(0, 0, /Arm$/.test(l[0]) ? -1 : 1).applyQuaternion(worldQ(node('Bip01')).multiply(rest.invert())), ac);
      if (bend.length() < 0.01) bend = across(V(0, 1, 0), ac);
    }
    bend.normalize();
    const way = target.clone().sub(a);
    if (way.length() < 1e-4) way.copy(ac);
    const d = Math.min(L1 + L2 - 1e-4, Math.max(Math.abs(L1 - L2) + 1e-3, way.length()));
    way.normalize();
    let to = across(bend.clone().applyQuaternion(Q().setFromUnitVectors(ac, way)), way);
    if (toward) {
      const t = across(toward.clone().sub(a), way);
      if (t.length() > 1e-3) to = t;
    }
    to.normalize();
    const cos = Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))),
      ab2 = way
        .clone()
        .multiplyScalar(cos * L1)
        .addScaledVector(to, Math.sqrt(1 - cos * cos) * L1),
      bc2 = way.clone().multiplyScalar(d).sub(ab2),
      n = ac.clone().cross(bend),
      n2 = way.clone().cross(to);
    turnTo(l[0], frame(ab2, n2).multiply(frame(ab, n).invert()).multiply(qa));
    turnTo(l[1], frame(bc2, n2).multiply(frame(bc, n).invert()).multiply(qb));
    turnTo(l[2], facing || qc);
    l.forEach(store);
  }

  const FREE = /^@|^Bip01$|BackPack/,
    NECK = { Bip01_Head: ['Bip01_Neck', 'Bip01_Spine1'], Bip01_Neck: ['Bip01_Spine1'] },
    SHOULDERS = ['Bip01_L_Clavicle', 'Bip01_R_Clavicle'],
    HIPS = ['Bip01_Pelvis', 'Bip01_Spine'];
  const joined = n => settings.joined && !FREE.test(n) && !(ik() && limb(n)),
    aims = n => joined(n) && !HIPS.includes(n) && !(ik() && NECK[n]);
  const tip = n => node(n).localToWorld(tailOf(n).clone()),
    grabAt = (n, moving) => (moving && aims(n) ? tip(n) : worldP(node(n)));
  const swing = (n, from, to) => {
    const at = worldP(node(n)),
      a = from.clone().sub(at),
      b = to.clone().sub(at);
    if (a.length() > 1e-4 && b.length() > 1e-4)
      turnTo(
        n,
        Q()
          .setFromUnitVectors(a.normalize(), b.normalize())
          .multiply(worldQ(node(n))),
      );
  };
  function moveJoined(n, to) {
    if (HIPS.includes(n)) {
      const o = node('Bip01'),
        by = to.clone().sub(worldP(node(n)));
      o.position.copy(o.parent.worldToLocal(worldP(o).add(by)));
      return store('Bip01');
    }
    if (aims(n)) {
      swing(n, tip(n), to);
      return store(n);
    }
    const facing = worldQ(node(n)),
      sides = SHOULDERS.map(s => worldQ(node(s)));
    for (let i = 0; i < 16; i++) for (const b of NECK[n]) swing(b, worldP(node(n)), to);
    if (n === 'Bip01_Head') SHOULDERS.forEach((s, i) => turnTo(s, sides[i]));
    turnTo(n, facing);
    [...NECK[n], n, ...(n === 'Bip01_Head' ? SHOULDERS : [])].forEach(store);
  }
  const moved = n =>
    !joined(n)
      ? []
      : HIPS.includes(n)
        ? [['Bip01', 'p']]
        : aims(n)
          ? [[n, 'q']]
          : [...NECK[n], n, ...(n === 'Bip01_Head' ? SHOULDERS : [])].map(b => [b, 'q']);
  const loose = () => Object.keys(state().rig).filter(n => !FREE.test(n) && state().rig[n].p);
  function reconnect() {
    if (op) finish(false);
    for (const n of loose()) {
      const d = { ...change(n) };
      delete d.p;
      put(n, d);
    }
    pose();
    keep();
    sync();
  }

  function carriedBy(n) {
    const up = [];
    if (n[0] === '@') up.push(`Bip01_${n === '@right' ? 'R' : 'L'}_Hand`);
    for (let o = node(up[0] || n).parent; o; o = o.parent) up.push(o.name);
    return up;
  }
  const tops = () => [...picks].filter(n => node(n) && !carriedBy(n).some(u => picks.has(u)));
  const middle = (l, moving) => l.reduce((a, n) => a.add(grabAt(n, moving)), V()).divideScalar(l.length);
  const canGrip = () => {
    const h = state().hands,
      i = byId(h.right?.id);
    return !!i && (i.two || i.both) && !h.left && !!current()?.rig.held.right;
  };
  function settled(alter) {
    const free = l => !l.some(n => picks.has(n)),
      feet = settings.feet
        ? LIMBS.filter(l => /Foot/.test(l[2]) && free(l)).map(l => ({ l, at: worldP(node(l[2])), q: worldQ(node(l[2])) }))
        : [];
    const arm = LIMBS.find(l => l[2] === 'Bip01_L_Hand'),
      grip =
        settings.grip && canGrip() && free(arm) && node('@right').matrixWorld.clone().invert().multiply(node(arm[2]).matrixWorld);
    const back = ({ l, at, q }) => {
      const o = node(l[2]);
      if (worldP(o).distanceTo(at) > 1e-4 || worldQ(o).angleTo(q) > 1e-3) reach(l, at, null, q);
    };
    alter();
    pose();
    feet.forEach(back);
    if (feet.length) pose();
    if (grip) {
      const at = V(),
        q = Q();
      node('@right').matrixWorld.clone().multiply(grip).decompose(at, q, V());
      back({ l: arm, at, q });
    }
  }
  function begin(moving) {
    const l = tops(),
      lead = l.includes(sel) ? sel : l[0];
    op = {
      from: snapshot(),
      at: middle(l, moving),
      q: worldQ(node(lead)),
      parts: l.map(n => ({ n, at: grabAt(n, moving), q: worldQ(node(n)) })),
    };
  }
  function apply({ move, turn, size }) {
    restore(op.from);
    pose();
    settled(() => {
      for (const { n, at, q } of op.parts) {
        const o = node(n);
        if (!o) continue;
        if (move) {
          const l = ik() && limb(n),
            to = at.clone().add(move(q));
          if (joined(n)) moveJoined(n, to);
          else if (l) l[2] === n ? reach(l, to) : reach(l, worldP(node(l[2])), to);
          else {
            o.position.copy(o.parent.worldToLocal(to));
            store(n);
          }
        }
        if (turn) {
          turnTo(n, turn(q).multiply(q));
          store(n);
        }
        if (size) {
          o.scale.multiply(size);
          store(n);
        }
      }
    });
    pose();
    paint();
    draw();
  }
  function finish(kept) {
    if (!op) return;
    if (!kept) {
      restore(op.from);
      pose();
    }
    op = modal = null;
    showRays();
    controls.enabled = true;
    keep();
    sync();
  }
  function reset(kind) {
    if (op) finish(false);
    const s = state();
    if (!kind) {
      s.rig = {};
      delete s.base;
      for (const h of ['left', 'right']) if (s.hands[h]) delete s.hands[h].rig;
    } else
      settled(() => {
        for (const n of picks) {
          const l = kind === 'p' && ik() && limb(n),
            whole = l && l.every(m => m === n || !picks.has(m)),
            end = whole && worldQ(node(l[2]));
          if (whole) {
            for (const m of l.slice(0, 2)) {
              const d = { ...change(m) };
              delete d.q;
              put(m, d);
            }
          }
          const d = { ...change(n) };
          delete d[kind];
          put(n, d);
          if (kind === 'p')
            for (const [b, k] of moved(n)) {
              const c = { ...change(b) };
              delete c[k];
              put(b, c);
            }
          if (whole) {
            pose();
            turnTo(l[2], end);
            store(l[2]);
          }
        }
      });
    pose();
    keep();
    sync();
  }

  const other = n => n.replace(/_([LR])_/, (_, s) => (s === 'L' ? '_R_' : '_L_')),
    bind = n => new THREE.Matrix4().fromArray(cat.ibm[n]).invert(),
    across2 = n =>
      new THREE.Matrix4()
        .makeScale(-1, 1, 1)
        .multiply(bind(n))
        .invert()
        .multiply(bind(other(n)));
  function mirrorList() {
    const out = new Set();
    for (const n of picks)
      if (n[0] !== '@') {
        out.add(n);
        if (LIMBS.some(l => l.includes(n))) {
          const [, s, b] = n.split('_');
          (/Thigh|Calf|Foot/.test(b)
            ? ['Thigh', 'Calf', 'Foot', 'Toe0']
            : ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger0', 'Finger1']
          ).forEach(x => out.add(`Bip01_${s}_${x}`));
        }
      }
    return [...out];
  }
  function mirror(l) {
    if (op) finish(false);
    if (!l.length) return;
    const made = l.map(n => {
      const o = node(n);
      o.updateMatrix();
      return [other(n), across2(o.parent.name).invert().multiply(o.matrix).multiply(across2(n))];
    });
    for (const [n, m] of made) {
      const o = node(n);
      m.decompose(o.position, o.quaternion, o.scale);
      store(n);
    }
    pose();
    keep();
    sync();
  }
  const HANDS = { Open: [0, 0], Relaxed: [30, 35], Fist: [80, 105], Pointing: [75, 0] };
  const handSides = () => {
    const l = ['L', 'R'].filter(s => [...picks].some(n => n.includes(`_${s}_`) || n === (s === 'L' ? '@left' : '@right')));
    return l.length ? l : ['L', 'R'];
  };
  function shapeHand(name) {
    if (op) finish(false);
    for (const s of handSides())
      HANDS[name].forEach((deg, f) => {
        const n = `Bip01_${s}_Finger${f}`,
          q = Q().setFromRotationMatrix(bind(`Bip01_${s}_Hand`).invert().multiply(bind(n)));
        node(n).quaternion.copy(q.multiply(Q().setFromAxisAngle(V(0, 1, 0), (deg * Math.PI) / 180)));
        store(n);
      });
    pose();
    keep();
    sync();
  }

  const VIEWS = { 1: ['Front', 'Back', V(0, 0, 1)], 3: ['Side', 'Other side', V(1, 0, 0)], 7: ['Top', 'Bottom', V(0, 1, 1e-4)] };
  function look2(at, dir, far) {
    controls.target.copy(at);
    camera.position.copy(at).addScaledVector(dir.clone().normalize(), far);
    controls.update();
    draw();
  }
  const view = (k, back) =>
    look2(
      controls.target.clone(),
      VIEWS[k][2].clone().multiplyScalar(back ? -1 : 1),
      camera.position.distanceTo(controls.target),
    );
  function zoomTo(whole) {
    const dir = camera.position.clone().sub(controls.target);
    if (whole || !picks.size || picks.has('Bip01')) return look2(V(0, 0.5, 0), dir, 2.6);
    const pts = [...picks].flatMap(n => [worldP(node(n)), ...(n[0] === '@' ? [] : [node(n).localToWorld(tailOf(n).clone())])]),
      mid = pts.reduce((a, p) => a.add(p), V()).divideScalar(pts.length),
      half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect));
    look2(mid, dir, Math.min(6, Math.max(0.4, (Math.max(...pts.map(p => p.distanceTo(mid))) + 0.08) / Math.sin(half))));
  }
  function hide() {
    if (op) finish(false);
    for (const n of picks.size ? picks : shownParts) hidden.add(n);
    picks = new Set();
    sel = null;
    keep();
    sync();
  }
  function reveal() {
    if (op) finish(false);
    const l = [...hidden];
    hidden = new Set();
    picks = new Set(l);
    sel = l.at(-1) || null;
    keep();
    sync();
  }

  const ui = new THREE.Group(),
    proxy = new THREE.Object3D(),
    tc = new TransformControls(camera, dom),
    start = Q();
  ui.visible = false;
  const floor = makeFloor();
  ui.add(proxy, tc.getHelper(), floor);
  scene.add(ui);
  tc.setSize(0.75);
  tc.enabled = false;
  tc.addEventListener('change', () => {
    if (on) draw();
  });
  tc.addEventListener('dragging-changed', e => {
    controls.enabled = !e.value;
    if (e.value) {
      if (!node()) return;
      begin(mode === 'move');
      start.copy(proxy.quaternion);
    } else finish(true);
  });
  tc.addEventListener('objectChange', () => {
    if (!op) return;
    const m = tc.mode;
    apply(
      m === 'translate'
        ? { move: () => proxy.position.clone().sub(op.at) }
        : m === 'rotate'
          ? { turn: () => proxy.quaternion.clone().multiply(start.clone().invert()) }
          : { size: V().fromArray(proxy.scale.toArray().map(v => Math.max(0.01, Math.abs(v)))) },
    );
  });
  function handles() {
    tc.setTranslationSnap(snapOn ? 0.05 : null);
    tc.setRotationSnap(snapOn ? Math.PI / 36 : null);
    tc.setScaleSnap(snapOn ? 0.1 : null);
    const o = node(),
      space = $('#axes').value;
    if (!on || !o || modal || !settings.handles) {
      if (tc.object) tc.detach();
      tc.enabled = false;
      return;
    }
    if (op) return;
    const l = tops();
    o.updateWorldMatrix(true, false);
    proxy.position.copy(middle(l, mode === 'move'));
    proxy.quaternion.copy(worldQ(node(l.includes(sel) ? sel : l[0])));
    proxy.scale.set(1, 1, 1);
    proxy.updateMatrixWorld(true);
    tc.enabled = true;
    tc.setMode({ move: 'translate', rotate: 'rotate', scale: 'scale' }[mode]);
    tc.setSpace(space);
    if (tc.object !== proxy) tc.attach(proxy);
    const [r, g, b] = ['#ff4d5e', '#8bdc00', '#3d9bff'];
    if (space === 'world' && mode !== 'scale') tc.setColors(r, b, g, '#ffe27a');
    else tc.setColors(r, g, b, '#ffe27a');
  }

  const shape = new THREE.BufferGeometry();
  {
    const k = 0.16,
      c = [
        [k, 1, 0],
        [k, 0, 1],
        [k, -1, 0],
        [k, 0, -1],
      ],
      t = [];
    c.forEach((p, i) => {
      const n = c[(i + 1) % 4];
      t.push(0, 0, 0, ...n, ...p, 1, 0, 0, ...p, ...n);
    });
    shape.setAttribute('position', new THREE.Float32BufferAttribute(t, 3));
  }
  const wire = new THREE.EdgesGeometry(shape, 1),
    ring = new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 48 }, (_, i) => V(Math.cos((i / 24) * Math.PI) * 0.19, 0, Math.sin((i / 24) * Math.PI) * 0.19)),
    ),
    gem = new THREE.OctahedronGeometry(0.014),
    look = o => ({ depthTest: false, depthWrite: false, transparent: true, ...o }),
    drawn = {},
    tails = {};
  function tailOf(n) {
    if (tails[n]) return tails[n];
    const i = cat.skeleton.findIndex(b => b.name === n),
      kids = cat.skeleton
        .map((b, k) => (b.parent === i ? V().fromArray(cat.poses[0].nodes[k]) : null))
        .filter(v => v && v.x > 0.001 && v.length() > 0.002)
        .sort((a, b) => Math.abs(a.y) + Math.abs(a.z) - Math.abs(b.y) - Math.abs(b.z));
    const v = kids[0] || V(0.045, 0, 0);
    if (v.length() < 0.045) v.setLength(0.045);
    return (tails[n] = v);
  }
  const bends = new WeakMap(),
    usedBy = g => {
      if (!bends.has(g)) {
        const s = new Set(),
          J = g.attributes.skinIndex.array,
          W = g.attributes.skinWeight.array;
        for (let i = 0; i < J.length; i++) if (W[i]) s.add(J[i]);
        bends.set(g, s);
      }
      return bends.get(g);
    };
  function offered() {
    const c = current();
    if (!c) return [];
    const used = new Set();
    c.group.traverse(m => {
      if (m.isSkinnedMesh && m.name !== 'Body') usedBy(m.geometry).forEach(j => used.add(m.skeleton.bones[j].name));
    });
    return [
      ...['right', 'left'].filter(h => c.rig.held[h]).map(h => '@' + h),
      ...Object.keys(BONES).filter(b => !EXTRA.test(b) || used.has(b)),
    ];
  }
  const nameOf = n => (n[0] === '@' ? `${node(n).children[0].name}, ${n.slice(1)} hand` : BONES[n]);
  let shownParts = [];
  const picked = () => (picks.size < 2 ? nameOf(sel) : picks.size === shownParts.length ? 'everything' : `${picks.size} parts`);
  function paint() {
    for (const n in drawn) drawn[n].visible = false;
    if (!on || !current()) return;
    for (const n of shownParts) {
      const o = node(n);
      if (!o) continue;
      const item = n[0] === '@',
        body = n === 'Bip01';
      const d = (drawn[n] ??= (() => {
        const g = new THREE.Group(),
          l = body
            ? new THREE.LineLoop(ring, new THREE.LineBasicMaterial(look()))
            : new THREE.LineSegments(item ? new THREE.EdgesGeometry(gem) : wire, new THREE.LineBasicMaterial(look()));
        if (!body) {
          const f = new THREE.Mesh(item ? gem : shape, new THREE.MeshBasicMaterial(look({ opacity: 0.3 })));
          f.renderOrder = 8;
          g.add(f);
        }
        l.renderOrder = 9;
        g.add(l);
        ui.add(g);
        return g;
      })());
      const a = worldP(o),
        t = item || body ? null : o.localToWorld(tailOf(n).clone());
      d.visible = true;
      d.position.copy(a);
      d.userData.line = t ? [a, t] : [a];
      if (t) {
        const v = t.clone().sub(a),
          l = v.length(),
          w = Math.min(0.018, l * 0.2);
        d.quaternion.setFromUnitVectors(V(1, 0, 0), v.normalize());
        d.scale.set(l, w, w);
      }
      const color =
        n === sel
          ? '#ffd84d'
          : picks.has(n)
            ? '#ffeaa0'
            : n === hover
              ? '#ffffff'
              : change(n)
                ? '#ff9a4d'
                : item
                  ? '#7fe0a0'
                  : '#8fc7ff';
      d.children.forEach(m => m.material.color.set(color));
      d.children.forEach(m => {
        if (m.isMesh) m.material.opacity = picks.has(n) ? 0.6 : 0.3;
      });
    }
  }
  const box = () => dom.getBoundingClientRect(),
    toScreen = v => {
      const r = box(),
        p = v.clone().project(camera);
      return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
    };
  const gap = (p, a, b) => {
    const x = b.x - a.x,
      y = b.y - a.y,
      t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
    return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t);
  };
  function pick(p) {
    let best = null,
      least = 9;
    for (const n of shownParts) {
      const d = drawn[n];
      if (!d?.visible) continue;
      let g;
      if (n === 'Bip01') {
        const at = ring.attributes.position,
          pts = Array.from({ length: at.count }, (_, i) => toScreen(V().fromBufferAttribute(at, i).add(d.position)));
        g = 2 + Math.min(...pts.map((a, i) => gap(p, a, pts[(i + 1) % pts.length])));
      } else {
        const [a, t] = d.userData.line.map(toScreen);
        g = t ? gap(p, a, t) : Math.hypot(p.x - a.x, p.y - a.y) - 3;
      }
      if (g < least) {
        least = g;
        best = n;
      }
    }
    if (best) return best;
    const r = box(),
      ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((p.x - r.left) / r.width) * 2 - 1, 1 - ((p.y - r.top) / r.height) * 2), camera);
    return (
      shownParts
        .filter(n => n[0] === '@')
        .map(n => [n, ray.intersectObject(node(n), true)[0]?.distance])
        .filter(([, d]) => d)
        .sort((a, b) => a[1] - b[1])[0]?.[0] || null
    );
  }

  function showHandles(v) {
    settings.handles = v;
    saveSettings();
    sync();
  }

  const VERB = { g: 'Move', r: 'Rotate', s: 'Scale' },
    GLOBAL = { x: V(1, 0, 0), y: V(0, 0, -1), z: V(0, 1, 0) },
    LOCAL = { x: V(1, 0, 0), y: V(0, 1, 0), z: V(0, 0, 1) };
  function key(kind, axis = null) {
    if (!node()) return;
    if (op) finish(false);
    begin(kind === 'g');
    const c = toScreen(op.at),
      at = mouse || { x: c.x + 100, y: c.y };
    modal = {
      kind,
      c,
      from: { ...at },
      v: { ...at },
      angle: 0,
      axis,
      local: kind === 's' || (!!axis && $('#axes').value === 'local'),
      num: '',
    };
    controls.enabled = false;
    handles();
    track();
  }
  const rays = Object.fromEntries(
    Object.entries({ x: '#ff4d5e', y: '#8bdc00', z: '#3d9bff' }).map(([k, color]) => {
      const l = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([V(-20, 0, 0), V(20, 0, 0)]),
        new THREE.LineBasicMaterial(look({ color })),
      );
      l.visible = false;
      l.renderOrder = 7;
      ui.add(l);
      return [k, l];
    }),
  );
  const axisDir = (k, local) => (local ? LOCAL[k].clone().applyQuaternion(op.q) : GLOBAL[k].clone());
  function showRays() {
    for (const k in rays) {
      rays[k].visible = !!modal && (modal.choosing || modal.axis === k);
      if (!rays[k].visible) continue;
      rays[k].position.copy(op.at);
      rays[k].quaternion.setFromUnitVectors(V(1, 0, 0), axisDir(k, modal.local));
    }
  }
  function chooseAxis(m) {
    const dx = m.v.x - m.from.x,
      dy = m.v.y - m.from.y,
      l = Math.hypot(dx, dy);
    if (l < 6) return;
    const o = toScreen(op.at);
    let best = 0;
    for (const k in LOCAL) {
      const p = toScreen(axisDir(k, m.local).multiplyScalar(0.05).add(op.at)),
        x = p.x - o.x,
        y = p.y - o.y,
        fit = Math.abs(x * dx + y * dy) / (l * Math.max(1, Math.hypot(x, y)));
      if (fit > best) {
        best = fit;
        m.axis = k;
      }
    }
  }
  function track(e) {
    if (modal.choosing) chooseAxis(modal);
    showRays();
    const m = modal,
      cam = camera.matrixWorld,
      right = V().setFromMatrixColumn(cam, 0),
      up = V().setFromMatrixColumn(cam, 1),
      back = V().setFromMatrixColumn(cam, 2),
      axisOf = q => (m.local ? LOCAL[m.axis].clone().applyQuaternion(q) : GLOBAL[m.axis].clone()),
      axis = m.axis && axisOf(op.q),
      snap = (v, by) => (!!e?.ctrlKey !== snapOn ? Math.round(v / by) * by : v),
      typed = m.num !== '' && Number.isFinite(+m.num) ? +m.num : null;
    let says;
    if (m.kind === 'g') {
      const per =
          (2 * Math.tan((camera.fov * Math.PI) / 360) * op.at.clone().sub(camera.position).dot(back.clone().negate())) /
          box().height,
        dx = m.v.x - m.from.x,
        dy = m.v.y - m.from.y;
      let move;
      if (axis || typed !== null) {
        const a = axis || GLOBAL.x,
          sx = a.dot(right) / per,
          sy = -a.dot(up) / per,
          t = typed ?? snap((dx * sx + dy * sy) / Math.max(sx * sx + sy * sy, 0.02 / per / per), 0.05);
        move = q => (axis ? axisOf(q) : a.clone()).multiplyScalar(t);
        says = t.toFixed(3);
      } else {
        const by = right.multiplyScalar(snap(dx * per, 0.05)).addScaledVector(up, snap(-dy * per, 0.05));
        move = () => by.clone();
        says = by.length().toFixed(3);
      }
      apply({ move });
    } else if (m.kind === 'r') {
      const deg = typed ?? snap(((m.angle * 180) / Math.PI) * (axis && axis.dot(back) < 0 ? -1 : 1), 5);
      apply({ turn: q => Q().setFromAxisAngle(axis ? axisOf(q) : back, (deg * Math.PI) / 180) });
      says = deg.toFixed(1) + ' deg';
    } else {
      const far = p => Math.max(8, Math.hypot(p.x - m.c.x, p.y - m.c.y)),
        f = Math.max(0.01, Math.abs(typed ?? snap(far(m.v) / far(m.from), 0.1)));
      apply({ size: V(...['x', 'y', 'z'].map(k => (!m.axis || m.axis === k ? f : 1))) });
      says = f.toFixed(3);
    }
    $('#rigsay').textContent =
      `${VERB[m.kind]} ${picked()}: ${says}${m.axis ? ` along ${m.local ? 'its own' : 'global'} ${m.axis.toUpperCase()}` : ''}${m.num ? ' (typed)' : ''}. Click or Enter keeps it, right-click or Esc cancels.`;
  }
  const typing = e => e.target.closest?.('textarea,select,input:not([type=checkbox]):not([type=range]),#places');
  window.addEventListener(
    'pointermove',
    e => {
      if (lasso?.x != null) {
        e.stopImmediatePropagation();
        mouse = { x: e.clientX, y: e.clientY };
        return drawLasso();
      }
      if (modal) {
        const f = e.shiftKey !== fineOn ? 0.1 : 1,
          a = p => Math.atan2(m.c.y - p.y, p.x - m.c.x),
          m = modal,
          was = a(m.v);
        if (mouse) {
          m.v.x += (e.clientX - mouse.x) * f;
          m.v.y += (e.clientY - mouse.y) * f;
        }
        let d = a(m.v) - was;
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        m.angle += d;
        mouse = { x: e.clientX, y: e.clientY };
        e.stopImmediatePropagation();
        return track(e);
      }
      mouse = { x: e.clientX, y: e.clientY };
      if (!on || op || lasso || e.buttons) return;
      const n = e.target === dom && !tc.axis ? pick(mouse) : null;
      dom.style.cursor = n ? 'pointer' : '';
      if (n !== hover) {
        hover = n;
        paint();
        draw();
      }
    },
    true,
  );

  function drawLasso() {
    const b = $('#lasso').style,
      a = lasso,
      m = mouse;
    $('#lasso').hidden = false;
    Object.assign(b, {
      left: Math.min(a.x, m.x) + 'px',
      top: Math.min(a.y, m.y) + 'px',
      width: Math.abs(a.x - m.x) + 'px',
      height: Math.abs(a.y - m.y) + 'px',
    });
  }
  function startLasso() {
    if (op) finish(false);
    lasso = {};
    hover = null;
    dom.style.cursor = 'crosshair';
    $('#rigsay').textContent = 'Drag a box around the bones you want. Hold Shift to add to the selection. Esc cancels.';
    paint();
    draw();
  }
  function endLasso(take) {
    const a = lasso;
    lasso = null;
    $('#lasso').hidden = true;
    dom.style.cursor = '';
    if (!take) return sync();
    const m = mouse,
      inside = v => {
        const p = toScreen(v);
        return p.x >= Math.min(a.x, m.x) && p.x <= Math.max(a.x, m.x) && p.y >= Math.min(a.y, m.y) && p.y <= Math.max(a.y, m.y);
      };
    const got = shownParts.filter(n => {
      const d = drawn[n],
        [from, to] = d.userData.line;
      if (n === 'Bip01') {
        const at = ring.attributes.position;
        return Array.from({ length: at.count }, (_, i) => V().fromBufferAttribute(at, i).add(d.position)).every(inside);
      }
      return to ? Array.from({ length: 9 }, (_, i) => from.clone().lerp(to, i / 8)).some(inside) : inside(from);
    });
    picks = new Set([...(a.add ? picks : []), ...got]);
    if (!picks.has(sel)) sel = got.at(-1) || null;
    sync();
  }
  window.addEventListener(
    'pointerup',
    e => {
      if (e.button === 1 && modal?.choosing) {
        modal.choosing = false;
        e.stopImmediatePropagation();
        return track(e);
      }
      if (lasso?.x != null) {
        mouse = { x: e.clientX, y: e.clientY };
        endLasso(true);
      }
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    e => {
      swallow = false;
      mouse = { x: e.clientX, y: e.clientY };
      if (lasso) {
        if (e.button === 1) return;
        if (e.target !== dom || e.button) return endLasso(false);
        e.preventDefault();
        e.stopImmediatePropagation();
        swallow = true;
        lasso = { ...mouse, add: e.shiftKey };
        return drawLasso();
      }
      if (!modal) return;
      if (e.button === 1) {
        e.stopImmediatePropagation();
        const m = modal;
        if (m.axis) m.axis = null;
        else {
          m.choosing = true;
          m.local = m.kind === 's' || $('#axes').value === 'local';
        }
        return track(e);
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      swallow = true;
      finish(e.button === 0);
    },
    true,
  );
  for (const t of ['pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu'])
    window.addEventListener(
      t,
      e => {
        if (!swallow) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (t === 'click' || t === 'contextmenu') swallow = false;
      },
      true,
    );
  window.addEventListener('blur', () => {
    if (modal) finish(false);
    if (lasso) endLasso(false);
  });
  window.addEventListener(
    'keydown',
    e => {
      if (!on) return;
      const k = (e.altKey && /^Key[A-Z]$/.test(e.code) ? e.code[3] : e.key).toLowerCase(),
        stop = () => {
          e.preventDefault();
          e.stopImmediatePropagation();
        };
      if (modal) {
        if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
        stop();
        const m = modal;
        if (k === 'escape' || (k === 'z' && (e.ctrlKey || e.metaKey))) return finish(false);
        if (k === 'enter' || k === ' ') return finish(true);
        if (VERB[k] && !e.repeat) return key(k);
        if (/^[0-9.]$/.test(k)) m.num += k;
        else if (k === '-') m.num = m.num[0] === '-' ? m.num.slice(1) : '-' + m.num;
        else if (k === 'backspace') m.num = m.num.slice(0, -1);
        else if (LOCAL[k]) {
          if (m.axis !== k) {
            m.axis = k;
            m.local = m.kind === 's';
          } else if (!m.local) m.local = true;
          else m.axis = null;
        } else return;
        return track(e);
      }
      if (lasso && k === 'escape') {
        stop();
        return endLasso(false);
      }
      if (op) return stop();
      if ($('main').inert || typing(e) || e.repeat) return;
      const ctrl = e.ctrlKey || e.metaKey,
        tilde = e.code === 'Backquote' || e.key === '`',
        does = f => {
          stop();
          f();
        };
      if (ctrl && e.shiftKey && k === 'v') return does(() => mirror(mirrorList()));
      if (e.ctrlKey && k === 'm') return does(() => mirror(Object.keys(BONES)));
      if (tilde && !e.metaKey) return does(() => showHandles(!settings.handles));
      if (ctrl) return;
      const v = /^(?:Digit|Numpad)([137])$/.exec(e.code)?.[1];
      if (v) return does(() => view(v, e.shiftKey));
      if (k === '.') return does(() => zoomTo());
      if (k === 'home') return does(() => zoomTo(true));
      if (k === 'a') return does(() => all(!e.altKey && picks.size < shownParts.length));
      if (k === 'h') return does(e.altKey ? reveal : hide);
      if (k === 'b' && !e.altKey) return does(startLasso);
      if (VERB[k] && picks.size) does(() => (e.altKey ? reset({ g: 'p', r: 'q', s: 's' }[k]) : key(k)));
    },
    true,
  );
  let down = null;
  dom.addEventListener('pointerdown', e => {
    if (!on) return;
    document.activeElement?.blur?.();
    down = e.button === 0 && !tc.axis && !op ? { x: e.clientX, y: e.clientY } : null;
  });
  window.addEventListener('pointerup', e => {
    const d = down;
    down = null;
    if (on && d && !op && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) {
      const n = pick(d);
      if (!e.shiftKey) select(n);
      else if (n) add(n);
    }
  });

  const make = (t, p, ...k) => {
      const e = Object.assign(document.createElement(t), p);
      e.append(...k);
      return e;
    },
    ALT = /Mac|iP/.test(navigator.platform) ? 'Option+' : 'Alt+',
    CMD = /Mac|iP/.test(navigator.platform) ? 'Cmd+' : 'Ctrl+';
  const item = (label, keys, does, off) =>
    make(
      'button',
      {
        className: 'cmd',
        disabled: !!off,
        onclick: () => {
          menus.close();
          does();
        },
      },
      make('span', { textContent: label }),
      ...(keys ? [make('kbd', { textContent: keys })] : []),
    );
  const tick = (label, keys, on, set) => {
      const b = make('input', { type: 'checkbox', checked: on });
      b.onchange = () => {
        set(b.checked);
        handles();
        draw();
      };
      return make('label', {}, b, make('span', { textContent: label }), ...(keys ? [make('kbd', { textContent: keys })] : []));
    },
    line = () => make('hr', {}),
    title = t => make('b', { textContent: t });
  const none = () => !picks.size,
    MENUS = {
      select: () => [
        title('Select'),
        item('Everything', 'A', () => all()),
        item('Nothing', ALT + 'A', () => all(false), none()),
        item('Box select', 'B', startLasso),
        line(),
        item(picks.size ? 'Hide selected bones' : 'Hide all bones', 'H', hide, !shownParts.length),
        item('Show hidden bones', ALT + 'H', reveal, !hidden.size),
      ],
      transform: () => [
        title('Transform'),
        ...Object.entries(VERB).map(([k, n]) =>
          make(
            'div',
            { className: 'axes' },
            item(n, k.toUpperCase(), () => key(k), none()),
            ...['x', 'y', 'z'].map(a => {
              const b = item(a.toUpperCase(), '', () => key(k, a), none());
              b.title = `${n} along ${a.toUpperCase()}: ${k.toUpperCase()}, then ${a.toUpperCase()}`;
              b.ariaLabel = b.title;
              return b;
            }),
          ),
        ),
        make('p', {
          className: 'hint',
          textContent:
            'Then move the mouse. Hold the middle button and move along an axis to lock to it. Click keeps it, right-click cancels. You can also type an amount.',
        }),
        tick('Snap to steps', 'Ctrl', snapOn, v => {
          snapOn = v;
        }),
        tick('Fine movement for G, R and S', 'Shift', fineOn, v => {
          fineOn = v;
        }),
        line(),
        item('Reconnect stretched bones', '', reconnect, !loose().length),
        item('Reset location', ALT + 'G', () => reset('p'), !some('p')),
        item('Reset rotation', ALT + 'R', () => reset('q'), !some('q')),
        item('Reset scale', ALT + 'S', () => reset('s'), !some('s')),
      ],
      pose: () => {
        const name = make('input', { type: 'text', placeholder: 'Name this pose', maxLength: 40, ariaLabel: 'Pose name' }),
          go = make('button', { textContent: 'Save' }),
          can = poses.can(),
          check = () => {
            go.disabled = !can || !name.value.trim();
            go.textContent = poses.list().includes(name.value.trim()) ? 'Replace' : 'Save';
          };
        name.disabled = !can;
        check();
        name.oninput = check;
        name.onkeydown = e => {
          if (e.key === 'Enter' && !go.disabled) go.click();
        };
        go.onclick = () => {
          poses.save(name.value.trim());
          menus.repaint();
        };
        const sides = handSides(),
          whose = sides.length > 1 ? 'Both hands' : sides[0] === 'L' ? 'Left hand' : 'Right hand';
        return [
          title('Mirror'),
          item('Copy to the other side', CMD + 'Shift+V', () => mirror(mirrorList()), !mirrorList().length),
          item('Flip the whole pose', 'Ctrl+M', () => mirror(Object.keys(BONES))),
          line(),
          title(whose),
          make('div', { className: 'four' }, ...Object.keys(HANDS).map(h => item(h, '', () => shapeHand(h)))),
          line(),
          title('Your poses'),
          make('div', { className: 'saveas' }, name, go),
          ...(can ? [] : [make('p', { className: 'hint', textContent: 'Move a bone first, then save the pose here.' })]),
          ...poses.list().map(n => {
            const del = make('button', { textContent: 'x', title: 'Delete', ariaLabel: `Delete ${n}` });
            del.onclick = () => {
              if (confirm(`Delete the pose "${n}"? This can't be undone.`)) {
                poses.remove(n);
                menus.repaint();
              }
            };
            return make(
              'div',
              { className: 'mine' },
              item(n, '', () => poses.use(n)),
              del,
            );
          }),
        ];
      },
      view: () => [
        title('View'),
        ...Object.entries(VIEWS).flatMap(([k, [a, b]]) => [
          item(a, k, () => view(k)),
          item(b, 'Shift+' + k, () => view(k, true)),
        ]),
        line(),
        item('Zoom to selected', '.', () => zoomTo(), none()),
        item('Whole character', 'Home', () => zoomTo(true)),
        line(),
        tick('Show handles', '` key', settings.handles, showHandles),
        tick('Show floor dots', '', settings.floor, v => {
          settings.floor = v;
          saveSettings();
          sync();
        }),
      ],
    };
  const some = k =>
    [...picks].some(
      n =>
        change(n)?.[k] ||
        (k === 'p' && moved(n).some(([b, c]) => change(b)?.[c])) ||
        (k === 'p' &&
          ik() &&
          limb(n)
            ?.slice(0, 2)
            .some(m => !picks.has(m) && change(m)?.q)),
    );
  document.querySelectorAll('[data-menu]').forEach(
    b =>
      (b.onclick = () => {
        if (op) finish(false);
        if (lasso) endLasso(false);
        menus.open(b);
      }),
  );
  $('#undo').onclick = () => history.undo();
  $('#redo').onclick = () => history.redo();
  for (const k of ['feet', 'grip', 'joined'])
    $('#' + k).onchange = e => {
      settings[k] = e.target.checked;
      saveSettings();
      sync();
    };

  function select(n) {
    sel = n;
    picks = new Set(n ? [n] : []);
    sync();
  }
  function add(n) {
    if (picks.has(n) && n === sel) {
      picks.delete(n);
      sel = [...picks].at(-1) || null;
    } else {
      picks.add(n);
      sel = n;
    }
    sync();
  }
  function all(yes = true) {
    picks = new Set(yes ? shownParts : []);
    if (!picks.has(sel)) sel = yes ? 'Bip01' : null;
    sync();
  }
  function sync() {
    if (on && !allowed()) on = false;
    if (!on && op) finish(false);
    if (!on && lasso) {
      lasso = null;
      $('#lasso').hidden = true;
    }
    $('#rig').hidden = !allowed();
    $('#rig').textContent = on ? 'Turn off rig' : 'Turn on rig';
    $('#rig').ariaPressed = String(on);
    $('#rigbar').hidden = !on;
    ui.visible = on;
    floor.visible = settings.floor;
    hover = on ? hover : null;
    if (!on) dom.style.cursor = '';
    if (on && current()) {
      shownParts = offered().filter(n => !hidden.has(n));
      picks = new Set([...picks].filter(n => shownParts.includes(n)));
      if (!picks.has(sel)) sel = [...picks].at(-1) || null;
      const s = $('#bone'),
        list = JSON.stringify(shownParts.map(nameOf));
      if (list !== sig) {
        sig = list;
        const opt = n => new Option(nameOf(n), n),
          group = (label, l) => {
            const g = document.createElement('optgroup');
            g.label = label;
            g.append(...l.map(opt));
            return g;
          },
          items = shownParts.filter(n => n[0] === '@');
        s.replaceChildren(
          new Option('Pick a bone or item', ''),
          ...(items.length ? [group('Held items', items)] : []),
          group(
            'Bones',
            shownParts.filter(n => n[0] !== '@'),
          ),
        );
      }
      s.options[0].text = picks.size > 1 ? `Selected: ${picked()}` : 'Pick a bone or item';
      s.value = picks.size === 1 ? sel : '';
      document.querySelectorAll('[data-rig]').forEach(b => (b.ariaPressed = String(b.dataset.rig === mode)));
      $('#undo').disabled = !history.can('undo');
      $('#redo').disabled = !history.can('redo');
      $('#joined').checked = !!settings.joined;
      $('#feet').checked = !!settings.feet;
      $('#grip').checked = !!settings.grip;
      $('#grip').disabled = !canGrip();
      document.querySelectorAll('[data-reset]').forEach(b => {
        const k = b.dataset.reset;
        b.disabled = k ? !some(k) : !Object.keys(state().rig).length && !['left', 'right'].some(h => state().hands[h]?.rig);
      });
      if (!modal && !lasso)
        $('#rigsay').textContent = !shownParts.length
          ? 'The bones are hidden. Select > Show hidden bones brings them back.'
          : sel
            ? `Drag the handles, or press G, R or S and then X, Y or Z. ${ALT}G, R or S resets.`
            : 'Click a bone or a held item to select it. Shift+click adds more, A selects everything.';
    }
    handles();
    paint();
    draw();
  }
  function toggle(v = !on) {
    if (v === on) return;
    if (v) starting();
    on = v;
    sync();
  }
  $('#rig').onclick = () => toggle();
  $('#bone').onchange = e => {
    select(e.target.value || null);
    e.target.blur();
  };
  $('#axes').onchange = e => {
    e.target.blur();
    sync();
  };
  $('#ik').onchange = sync;
  document.querySelectorAll('[data-rig]').forEach(
    b =>
      (b.onclick = () => {
        mode = b.dataset.rig;
        sync();
      }),
  );
  document.querySelectorAll('[data-reset]').forEach(b => (b.onclick = () => reset(b.dataset.reset)));
  return {
    sync,
    toggle,
    menu: n => MENUS[n](),
    get hidden() {
      return [...hidden];
    },
    set hidden(l) {
      hidden = new Set(l);
    },
    busy: () => !!op,
    hide: f => {
      const v = ui.visible;
      ui.visible = false;
      try {
        return f();
      } finally {
        ui.visible = v;
      }
    },
    get on() {
      return on;
    },
    get sel() {
      return sel;
    },
    get picks() {
      return [...picks];
    },
    select,
    node,
    toScreen: n => toScreen(worldP(node(n))),
  };
}
