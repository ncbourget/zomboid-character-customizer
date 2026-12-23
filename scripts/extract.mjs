import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import { packAnimations } from './animations.mjs';
import { makeTheme } from './theme.mjs';
import { parseX, meshesX, skeletonX, animationX, meshesFBX, meshesGLB } from './meshes.mjs';
import { I, mul, trans, scale, quat, inv, pt, dir, flip } from './math.mjs';

const MEDIA =
  process.env.PZ_MEDIA ||
  path.join(
    os.homedir(),
    'Library/Application Support/Steam/steamapps/common/ProjectZomboid/Project Zomboid.app/Contents/Java/media',
  );
const OUT = path.resolve(import.meta.dirname, '../public/data');
if (!fs.existsSync(MEDIA)) {
  console.error('Game media folder not found:', MEDIA);
  process.exit(1);
}
for (const d of ['mesh', 'tex']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
const warn = {};
const miss = (k, v) => (warn[k] ??= new Set()).add(v);
const read = p => fs.readFileSync(path.join(MEDIA, p), 'utf8').replace(/^\uFEFF/, '');
const slash = s => s.replace(/\\/g, '/').replace(/^\/+/, '').trim();

const index = (dir, re) => {
  const m = new Map();
  for (const f of fs.readdirSync(path.join(MEDIA, dir), { recursive: true }))
    if (re.test(f)) {
      const k = slash(f).toLowerCase().replace(re, '');
      if (!m.has(k) || /\.x$/i.test(f)) m.set(k, path.join(MEDIA, dir, f));
    }
  return m;
};
const meshFiles = index('models_X', /\.(x|fbx|glb)$/i),
  texFiles = index('textures', /\.png$/i);

const texUsed = new Map();
function tex(name) {
  if (!name) return null;
  let k = slash(name)
    .toLowerCase()
    .replace(/^media\/textures\//, '')
    .replace(/\.png$/, '');
  if (!texFiles.has(k) && texFiles.has(k + ' ')) k += ' ';
  if (!texFiles.has(k)) {
    miss('texture', k);
    return null;
  }
  if (!texUsed.has(k)) {
    const o = k.replace(/[^a-z0-9/_-]/g, '_').replace(/\//g, '__') + '.png';
    fs.copyFileSync(texFiles.get(k), path.join(OUT, 'tex', o));
    texUsed.set(k, o);
  }
  return texUsed.get(k);
}

const animX = f => parseX(fs.readFileSync(path.join(MEDIA, 'anims_X', f.startsWith('Zombie_') ? 'Zombie' : 'Bob', f), 'latin1'));
const idle = animX('Bob_Idle.x');
const SKEL = skeletonX(idle).filter(b => b.name.startsWith('Bip01') || b.name === 'Dummy01');
SKEL.push(...skeletonX(idle).filter(b => b.name === 'Translation_Data'));
{
  const all = skeletonX(idle);
  for (const b of SKEL) b.parent = SKEL.findIndex(x => x.name === all[b.parent]?.name);
}
const BONE = new Map(SKEL.map((b, i) => [b.name, i]));
function decompose(m) {
  const s = [0, 4, 8].map(i => Math.hypot(m[i], m[i + 1], m[i + 2])),
    r = [0, 4, 8].map((i, k) => [m[i] / s[k], m[i + 1] / s[k], m[i + 2] / s[k]]);
  const [[a, b, c], [d, e, f], [g, h, i]] = r,
    t = a + e + i;
  let q;
  if (t > 0) {
    const S = Math.sqrt(t + 1) * 2;
    q = [(f - h) / S, (g - c) / S, (b - d) / S, S / 4];
  } else if (a > e && a > i) {
    const S = Math.sqrt(1 + a - e - i) * 2;
    q = [S / 4, (b + d) / S, (g + c) / S, (f - h) / S];
  } else if (e > i) {
    const S = Math.sqrt(1 + e - a - i) * 2;
    q = [(b + d) / S, S / 4, (f + h) / S, (g - c) / S];
  } else {
    const S = Math.sqrt(1 + i - a - e) * 2;
    q = [(g + c) / S, (f + h) / S, S / 4, (b - d) / S];
  }
  return [m[12], m[13], m[14], ...q, ...s].map(v => +v.toFixed(6));
}
function pose(file, at) {
  const a = animationX(animX(file)),
    end = Math.max(...Object.values(a).map(k => k.R?.at(-1)[0] || 0));
  const key = keys => keys.reduce((p, k) => (Math.abs(k[0] - at * end) < Math.abs(p[0] - at * end) ? k : p));
  return SKEL.map(b => {
    const k = a[b.name];
    let m = b.local;
    if (k?.R) {
      const r = key(k.R),
        t = k.T ? key(k.T) : [0, m[12], m[13], m[14]],
        s = k.S ? key(k.S) : [0, 1, 1, 1];
      m = mul(mul(trans(t[1], t[2], t[3]), quat(r[1], -r[2], -r[3], -r[4])), scale(s[1], s[2], s[3]));
    }
    return decompose(flip(m));
  });
}
const POSES = [
  ['Idle', 'Bob_Idle.x', 0],
  ['Idle, one-handed', 'Bob_IdleAim1Hand.x', 0],
  ['Idle, two-handed', 'Bob_IdleAimBat.x', 0],
  ['Heavy weapon', 'Bob_IdleAim2H_Heavy.x', 0],
  ['Aim handgun', 'Bob_IdleAimHandgun.x', 0],
  ['Aim rifle', 'Bob_IdleAimRifle.x', 0],
  ['Spear', 'Bob_IdleAimSpear.x', 0],
  ['Walk', 'Bob_Walk.x', 0.25],
  ['Run', 'Bob_Run.x', 0.25],
  ['Sit on ground', 'Bob_SitGround_Idle.x', 0],
  ['Zombie idle', 'Zombie_Idle.x', 0],
  ['Zombie walk', 'Zombie_Walk.x', 0.25],
  ['Zombie sprint', 'Zombie_Sprint.x', 0.25],
  ['Zombie lunge', 'Zombie_Idle_Lunge.x', 0.5],
  ['Zombie crawl', 'Zombie_Crawl.x', 0.25],
  ['Zombie eating', 'Zombie_IdleEating_OnKnees.x', 0],
];
const poses = [];
for (const [n, f, t] of POSES) {
  if (['Bob', 'Zombie'].some(d => fs.existsSync(path.join(MEDIA, 'anims_X', d, f)))) poses.push({ name: n, nodes: pose(f, t) });
  else miss('pose', f);
}

const ARM = SKEL.map(b => {
  for (let p = b; p; p = SKEL[p.parent]) if (/_[LR]_Clavicle$/.test(p.name)) return p.name[6];
});
const hold = f => {
  const n = pose(f, 0),
    pick = (s, prop) => ({
      ...Object.fromEntries(SKEL.flatMap((b, i) => (ARM[i] === s ? [[b.name, n[i]]] : []))),
      [prop]: n[BONE.get(prop)],
      hand: (() => {
        let m,
          i = BONE.get(`Bip01_${s}_Hand`);
        for (; SKEL[i].name !== 'Bip01'; i = SKEL[i].parent) {
          const [x, y, z, qx, qy, qz, qw, ...k] = n[i],
            l = mul(mul(trans(x, y, z), quat(qw, qx, qy, qz)), scale(...k));
          m = m ? mul(l, m) : l;
        }
        return m.map(v => +v.toFixed(6));
      })(),
    });
  return { right: pick('R', 'Bip01_Prop1'), left: pick('L', 'Bip01_Prop2') };
};
const holds = Object.fromEntries(
  [
    ['bag', 'Bob_Idle_Bag'],
    ['torch', 'Bob_IdleFlashLight'],
    ['angle', 'Bob_IdleAngleTorch'],
    ['umbrella', 'Bob_IdleUmbrella'],
    ['gun-bag', 'Bob_IdleAimHgun_Bag'],
    ['gun-torch', 'Bob_IdleAimHgun_HandTorch'],
    ['gun-angle', 'Bob_IdleAimHgun_AngleTorch'],
    ['gun-umbrella', 'Bob_IdleAimHgun_Umbrella'],
    ['read-book', 'Bob_IdleReadBook'],
    ['read-newspaper', 'Bob_IdleReadNewsPaper'],
    ['read-photo', 'Bob_IdleLookAtPhoto'],
  ].map(([k, f]) => [k, hold(f + '.x')]),
);

const IBM = new Map(),
  meshCache = new Map();
const loadMesh = file =>
  /\.x$/i.test(file)
    ? meshesX(parseX(fs.readFileSync(file, 'latin1')))
    : /\.fbx$/i.test(file)
      ? meshesFBX(fs.readFileSync(file))
      : meshesGLB(fs.readFileSync(file));
for (const f of ['skinned/malebody', 'skinned/femalebody'])
  for (const b of loadMesh(meshFiles.get(f))[0].skin.bones) if (!IBM.has(b.name)) IBM.set(b.name, b.ibm);
function mesh(ref) {
  if (!ref || /^null$/i.test(ref)) return null;
  const full = slash(ref)
    .toLowerCase()
    .replace(/^x:/, '')
    .replace(/^media\/models(_x)?\//, '')
    .replace(/\.(x|fbx|glb|txt)$/, '');
  if (meshCache.has(full)) return meshCache.get(full);
  const [k, sub] = full.split('|'),
    file = meshFiles.get(k);
  let out = null;
  if (!file) miss('mesh', full);
  else
    try {
      const all = loadMesh(file),
        m = (sub && all.find(x => x.name.toLowerCase() === sub)) || all.find(x => x.skin) || all[0];
      out = full.replace(/[^a-z0-9/_-]/g, '_').replace(/\//g, '__');
      writeMesh(path.join(OUT, 'mesh', out + '.bin'), m);
    } catch (e) {
      miss('mesh error', full + ': ' + e.message);
    }
  meshCache.set(full, out);
  return out;
}
function writeMesh(file, m) {
  const nv = m.pos.length / 3,
    P = new Float32Array(m.pos),
    N = new Float32Array(m.nrm),
    J = new Uint8Array(nv * 4),
    W = new Uint8Array(nv * 4);
  if (m.skin) {
    const B = m.skin.bones.map(b => {
      if (!IBM.has(b.name)) IBM.set(b.name, b.ibm);
      return mul(inv(IBM.get(b.name)), b.ibm);
    });
    const ids = m.skin.bones.map(b => {
      if (!BONE.has(b.name)) miss('bone', b.name);
      return BONE.get(b.name) ?? 0;
    });
    for (let i = 0; i < nv; i++) {
      const inf = [...m.skin.inf[i]].sort((a, b) => b[1] - a[1]).slice(0, 4),
        tot = inf.reduce((s, x) => s + x[1], 0) || 1,
        p = [0, 0, 0],
        n = [0, 0, 0];
      let left = 255;
      if (!inf.length) inf.push([0, 1]);
      inf.forEach(([b, w], j) => {
        w /= tot;
        const a = pt(B[b], ...m.pos.slice(i * 3, i * 3 + 3)),
          c = dir(B[b], ...m.nrm.slice(i * 3, i * 3 + 3));
        for (let q = 0; q < 3; q++) {
          p[q] += w * a[q];
          n[q] += w * c[q];
        }
        J[i * 4 + j] = ids[b];
        const v = Math.min(left, Math.round(w * 255));
        W[i * 4 + j] = v;
        left -= v;
      });
      W[i * 4] += left;
      P.set(p, i * 3);
      N.set(n, i * 3);
    }
  }
  for (let i = 2; i < P.length; i += 3) {
    P[i] *= -1;
    N[i] *= -1;
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]);
    if (l > 1e-8) for (let j = 0; j < 3; j++) N[i + j] /= l;
    else N[i + 1] = 1;
  }
  const idx = new Uint32Array(m.idx);
  for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const head = new Uint32Array([0x4d5a50, nv, idx.length, m.skin ? 1 : 0]),
    M = new Float32Array(m.skin ? I() : flip(m.matrix));
  fs.writeFileSync(
    file,
    Buffer.concat([head, M, P, N, new Float32Array(m.uv), J, W, idx].map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength))),
  );
}

function scriptBlocks(src) {
  const t = src.replace(/\/\*[\s\S]*?\*\//g, ''),
    out = [];
  const stack = [{ kids: out }];
  let buf = '';
  const flush = () => {
    const s = buf.trim();
    buf = '';
    if (s) (stack.at(-1).lines ??= []).push(s);
  };
  for (const ch of t) {
    if (ch === '{') {
      const n = { head: buf.trim(), kids: [], lines: [] };
      buf = '';
      stack.at(-1).kids.push(n);
      stack.push(n);
    } else if (ch === '}') {
      flush();
      if (stack.length > 1) stack.pop();
    } else if (ch === ',') flush();
    else buf += ch;
  }
  return out;
}
const fields = n => {
  const o = {};
  for (const l of n.lines) {
    const i = l.indexOf('=');
    if (i > 0) o[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim();
  }
  return o;
};
const modelDefs = new Map(),
  itemDefs = new Map();
for (const f of fs
  .readdirSync(path.join(MEDIA, 'scripts'), { recursive: true })
  .filter(f => f.endsWith('.txt'))
  .sort())
  for (const mod of scriptBlocks(read(path.join('scripts', f)))) {
    const m = /^module\s+(\w+)/.exec(mod.head);
    if (!m) continue;
    for (const n of mod.kids) {
      const h = /^(item|model)\s+(\S+)$/.exec(n.head);
      if (!h) continue;
      if (h[1] === 'model')
        modelDefs.set(h[2].toLowerCase(), {
          name: h[2],
          ...fields(n),
          att: Object.fromEntries(n.kids.filter(k => /^attachment\s/.test(k.head)).map(k => [k.head.split(/\s+/)[1], fields(k)])),
        });
      else
        itemDefs.set(m[1] + '.' + h[2], {
          id: h[2],
          module: m[1],
          ...fields(n),
          mounts: n.lines.map(l => /^ModelWeaponPart\s*=\s*(.+)$/i.exec(l)?.[1].trim().split(/\s+/)).filter(Boolean),
        });
    }
  }
const models = {};
const attach = (d, name) => {
  const k = Object.keys(d?.att || {}).find(a => a.toLowerCase() === name.toLowerCase()),
    v = d?.att[k],
    n = s => (s || '0 0 0').split(/\s+/).map(Number);
  return v && [...n(v.offset), ...n(v.rotate), +(v.scale || 1)];
};
function model(name) {
  if (!name) return null;
  name = name.replace(/^Base\./, '');
  const k = name.toLowerCase();
  if (k in models) return models[k] && k;
  const d = modelDefs.get(k),
    ref = d?.mesh || d?.meshfile || name,
    ms = mesh(ref);
  if (!d) miss('model script', name);
  if (!ms) {
    models[k] = null;
    return null;
  }
  const att = {};
  for (const a of ['Bip01_Prop1', 'Bip01_Prop2', 'world']) {
    const v = attach(d, a);
    if (v) att[a] = v;
  }
  models[k] = { mesh: ms, tex: tex(d?.texture || ref.split('|')[0]), scale: +(d?.scale || 1), att };
  return k;
}

const xml = (s, t) =>
  [...s.matchAll(new RegExp(`<${t}>([^<]*)</${t}>`, 'g'))].map(m => m[1].trim()).filter(v => v && v !== 'null');
const clothing = {},
  clothFiles = new Map(
    fs
      .readdirSync(path.join(MEDIA, 'clothing/clothingItems'))
      .filter(f => f.endsWith('.xml'))
      .map(f => [f.slice(0, -4).toLowerCase(), f]),
  );
const decals = {},
  groups = {};
for (const f of fs.readdirSync(path.join(MEDIA, 'clothing/clothingDecals'))) {
  const s = read('clothing/clothingDecals/' + f),
    t = tex(xml(s, 'texture')[0]);
  if (t) decals[f.slice(0, -4)] = [t, ...['x', 'y', 'width', 'height'].map(k => +xml(s, k)[0])];
}
for (const g of read('clothing/clothingDecals.xml').matchAll(/<group>([\s\S]*?)<\/group>/g))
  groups[xml(g[1], 'name')[0]] = { d: xml(g[1], 'decal'), g: xml(g[1], 'group') };
const group = (n, seen = new Set()) =>
  seen.has(n) || !groups[n] ? [] : (seen.add(n), [...groups[n].d, ...groups[n].g.flatMap(x => group(x, seen))]);
const PARTS = [
  'Head',
  'LeftArm',
  'LeftHand',
  'RightArm',
  'RightHand',
  'LeftLeg',
  'LeftFoot',
  'RightLeg',
  'RightFoot',
  'Dress',
  'Chest',
  'Waist',
  'Belt',
  'Crotch',
];
const PART_ID = {
  0: ['Head'],
  1: ['Chest', 'Waist'],
  2: ['Belt', 'Crotch'],
  3: ['LeftArm'],
  4: ['LeftHand'],
  5: ['RightArm'],
  6: ['RightHand'],
  7: ['LeftLeg'],
  8: ['LeftFoot'],
  9: ['RightLeg'],
  10: ['RightFoot'],
  11: ['Dress'],
  12: ['Chest'],
  13: ['Waist'],
  14: ['Belt'],
  15: ['Crotch'],
};
const masks = {};
const maskFolder = f => {
  f = slash(f || 'media/textures/Body/Masks')
    .toLowerCase()
    .replace(/\/$/, '');
  if (f !== 'none' && !masks[f]) {
    masks[f] = {};
    for (const p of PARTS) {
      const k = f.replace('media/textures/', '') + '/' + p.toLowerCase();
      if (texFiles.has(k)) masks[f][p] = tex(k);
    }
  }
  return f;
};
maskFolder();
function cloth(id) {
  if (!id) return null;
  const k = id.toLowerCase();
  if (k in clothing) return clothing[k] && k;
  if (!clothFiles.has(k)) {
    miss('clothing xml', id);
    clothing[k] = null;
    return null;
  }
  const s = read('clothing/clothingItems/' + clothFiles.get(k)),
    g = t => xml(s, t)[0],
    b = t => g(t) === 'true',
    off = [...new Set(xml(s, 'm_Masks').flatMap(i => PART_ID[i] || []))];
  const c = {
    m: mesh(g('m_MaleModel')),
    f: mesh(g('m_FemaleModel')),
    tex: (xml(s, 'textureChoices').length ? xml(s, 'textureChoices') : xml(s, 'm_BaseTextures')).map(tex).filter(Boolean),
    bone: g('m_AttachBone'),
    tint: b('m_AllowRandomTint') || undefined,
    hue: b('m_AllowRandomHue') || undefined,
    off,
    mf: maskFolder(g('m_MasksFolder')),
    uf: maskFolder(g('m_UnderlayMasksFolder')),
    hat: g('m_HatCategory')?.toLowerCase(),
  };
  if (g('m_DecalGroup')) c.decals = group(g('m_DecalGroup')).filter(d => decals[d]);
  clothing[k] = c;
  return k;
}

const BLOOD = [
  'HandL',
  'HandR',
  'LArmL',
  'LArmR',
  'UArmL',
  'UArmR',
  'Chest',
  'Stomach',
  'Head',
  'Neck',
  'Groin',
  'ULegL',
  'ULegR',
  'LLegL',
  'LLegR',
  'FootL',
  'FootR',
  'Back',
];
const COVER = (() => {
  const vest = [6, 7, 17],
    shirt = [...vest, 4, 5],
    long = [...shirt, 2, 3],
    shorts = [10, 11, 12],
    both = (n, a) => ({ [n + '_l']: [a], [n + '_r']: [a + 1] });
  return {
    apron: [6, 7, 11, 12],
    shirtnosleeves: vest,
    jumpernosleeves: vest,
    shirt,
    shirtlongsleeves: long,
    jumper: long,
    jacket: [...long, 9],
    longjacket: [...long, 9, 10, 11, 12],
    shortsshort: shorts,
    trousers: [...shorts, 13, 14],
    shoes: [15, 16],
    fullhelmet: [8],
    bag: [17],
    hands: [0, 1],
    head: [8],
    neck: [9],
    groin: [10],
    upperbody: [6],
    lowerbody: [7],
    lowerlegs: [13, 14],
    upperlegs: [11, 12],
    lowerarms: [2, 3],
    upperarms: [4, 5],
    ...both('hand', 0),
    ...both('forearm', 2),
    ...both('upperarm', 4),
    ...both('upperleg', 11),
    ...both('lowerleg', 13),
    ...both('foot', 15),
  };
})();
const bloodParts = s => [...new Set((s || '').split(';').flatMap(n => COVER[n.trim().toLowerCase()] || []))];
const splat = {
  masks: BLOOD.map(n => tex('bloodtextures/bloodmask' + n)),
  ...Object.fromEntries(
    [
      ['blood', 'bloodoverlay'],
      ['dirt', 'grimeoverlay'],
      ['weapon', 'bloodoverlayweapon'],
      ['weaponMask', 'bloodoverlayweaponmask'],
    ].map(([k, n]) => [k, tex('bloodtextures/' + n)]),
  ),
};

const norm = s => s.replace(/^\w+:/, '').replace(/_/g, '').toLowerCase(),
  lua = read('lua/shared/NPCs/BodyLocations.lua')
    .replace(/--\[\[[\s\S]*?\]\]/g, '')
    .replace(/--.*$/gm, '');
const locations = [
  ...new Set([...lua.matchAll(/^\s*group:getOrCreateLocation\(ItemBodyLocation\.(\w+)/gm)].map(m => norm(m[1]))),
];
const pairs = fn =>
  [...lua.matchAll(new RegExp(`group:${fn}\\(\\s*ItemBodyLocation\\.(\\w+)\\s*,\\s*ItemBodyLocation\\.(\\w+)`, 'g'))].map(m => [
    norm(m[1]),
    norm(m[2]),
  ]);

const names = JSON.parse(read('lua/shared/Translate/EN/ItemName.json')),
  igui = JSON.parse(read('lua/shared/Translate/EN/IG_UI.json'));
const iconIds = new Map(),
  icon = n => {
    if (!n) return;
    const k = 'item_' + n.toLowerCase();
    if (!iconIds.has(k)) iconIds.set(k, iconIds.size);
    return iconIds.get(k);
  };
const items = [];
for (const [full, d] of itemDefs) {
  const it = {
    id: full,
    name: names[full] || names[d.id] || d.displayname || d.id.replace(/_/g, ' '),
    cat: d.displaycategory || 'Other',
  };
  it.cat = igui['IGUI_ItemCat_' + it.cat] || it.cat.replace(/([a-z])([A-Z])/g, '$1 $2');
  it.icons = (d.iconsfortexture?.split(';') || [d.icon])
    .map(s => s?.trim())
    .filter(s => s && s !== 'default')
    .map(icon);
  const sprite = d.worldobjectsprite;
  if (sprite) it.sprite = sprite.toLowerCase();
  const loc = d.bodylocation || d.canbeequipped,
    c = cloth(d.clothingitem);
  if (loc && c) {
    it.loc = norm(loc);
    it.cloth = c;
    if (!locations.includes(it.loc)) miss('location', it.loc);
  }
  const by = s =>
    s
      ?.split(';')
      .map(x => model(x.trim()))
      .filter(Boolean);
  const hand =
      by(d.weaponspritesbyindex) ||
      by(d.staticmodelsbyindex) ||
      [d.weaponsprite, d.staticmodel].map(model).filter(Boolean).slice(0, 1),
    world = by(d.worldstaticmodelsbyindex) || by(d.worldstaticmodel) || [];
  if (hand?.length) it.hand = hand;
  if (world.length) it.world = world;
  const h = s => s && cloth(s.split(/\s+/)[0]);
  if (d.replaceinprimaryhand) it.hr = h(d.replaceinprimaryhand);
  if (d.replaceinsecondhand) it.hl = h(d.replaceinsecondhand);
  if (d.colorred) it.color = [d.colorred, d.colorgreen, d.colorblue].map(v => +v / 255);
  it.two = /true/i.test(d.twohandweapon || '') || undefined;
  it.anim = (d.swinganim || (/weapon$/i.test(d.itemtype || '') ? 'Rifle' : undefined))?.toLowerCase();
  const mask = `${d.replaceinprimaryhand || ''} ${d.primaryanimmask || ''} ${d.tags || ''}`;
  it.hold = /holdingbag|maskbucket|maskbag/i.test(mask)
    ? 'bag'
    : /umbrella/i.test(mask)
      ? 'umbrella'
      : /angletorch/i.test(mask)
        ? 'angle'
        : /holdingtorch/i.test(mask) || !it.anim
          ? 'torch'
          : undefined;
  if (hand?.length && (d.readtype || /literature/i.test(`${d.itemtype} ${d.type}`)))
    it.read =
      d.readtype?.toLowerCase() ||
      (/newspaper/i.test(`${d.id} ${d.tags}`) ? 'newspaper' : /picture/i.test(d.tags || '') ? 'photo' : 'book');
  if (/^HollowBook/i.test(d.id)) it.read = 'book';
  if (/^HollowFancyBook/i.test(d.id)) {
    it.read = 'book';
    it.hand = [model('BookFancy_Hand')];
  }
  if (/container/i.test(d.itemtype || d.type || '')) it.box = true;
  if (/true/i.test(d.ranged || d.isaimedfirearm || '')) it.gun = true;
  it.both = /true/i.test(d.requiresequippedbothhands || '') || undefined;
  const splash = bloodParts(d.bloodlocation);
  if (it.cloth && splash.length) it.blood = splash;
  if (d.itemtype ? /weapon/i.test(d.itemtype) : /^weapon$/i.test(d.type || '')) it.weapon = true;
  items.push(it);
}

const usual = new Map(),
  itemOf = new Map(items.map(i => [i.id, i])),
  full = n => (n.includes('.') ? n : 'Base.' + n);
for (const d of itemDefs.values())
  for (const [p, m, self, parent] of d.mounts) usual.set(full(p), [...(usual.get(full(p)) || []), [m, self, parent]]);
for (const [id, d] of itemDefs) if (d.parttype && itemOf.has(id)) itemOf.get(id).slot = d.parttype;
for (const [id, d] of itemDefs) {
  const gun = itemOf.get(id),
    gd = modelDefs.get(gun?.hand?.[0]);
  if (!gd) continue;
  const mods = {};
  const add = (p, [m, self, parent]) => {
    const at = attach(gd, parent),
      k = at && model(m);
    if (!k || !itemOf.get(p)?.slot || mods[p]) return;
    const s = attach(modelDefs.get(k), self);
    mods[p] = { m: k, at, ...(s && { self: s }) };
  };
  for (const [p, ...r] of d.mounts) add(full(p), r);
  for (const [p, pd] of itemDefs)
    if (
      pd.parttype &&
      pd.mounton
        ?.split(';')
        .map(x => full(x.trim()))
        .includes(id)
    )
      for (const u of usual.get(p) || []) {
        add(p, u);
        if (u[2] === 'scope2') add(p, [u[0], u[1], 'scope']);
      }

  const seat = (p, axis, by) => {
    if (mods[p] && !d.mounts.some(x => full(x[0]) === p)) {
      mods[p].at = [...mods[p].at];
      mods[p].at[axis] = +(mods[p].at[axis] + by).toFixed(4);
    }
  };
  if (id === 'Base.DoubleBarrelShotgun') for (const p of ['Base.ChokeTubeFull', 'Base.ChokeTubeImproved']) seat(p, 1, -0.014);
  seat('Base.TritiumSights', 2, { 'Base.Pistol': 0.0085, 'Base.Pistol2': 0.0105, 'Base.Pistol3': 0.0125 }[id] || 0);
  if (Object.keys(mods).length) gun.mods = mods;
}
console.log(
  'Attachments:',
  items
    .filter(i => i.mods)
    .map(
      i =>
        `${i.name}: ${Object.keys(i.mods)
          .map(k => k.slice(5))
          .join(' ')}`,
    )
    .join(' | '),
);

const menu = JSON.parse(read('lua/shared/Translate/EN/ContextMenu.json')),
  up = new Map(),
  top = id => (up.has(id) ? top(up.get(id)) : id),
  link = (a, b) => {
    a = top(a);
    b = top(b);
    if (a !== b) up.set(b, a);
  };
const words = s => {
  s = s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^([LR])(?=[A-Z])/, m => (m === 'L' ? 'Left ' : 'Right '))
    .replace(/U ?Arm/, 'upper arm')
    .toLowerCase()
    .trim();
  return s[0].toUpperCase() + s.slice(1);
};
const labels = new Map(),
  titles = new Map(),
  byKey = new Map();
for (const i of items.filter(i => i.cloth)) {
  const d = itemDefs.get(i.id),
    id = d.id;
  let m, key;
  for (const x of d.clothingitemextra?.split(';') || []) if (itemOf.get(full(x.trim()))?.cloth) link(i.id, full(x.trim()));
  if (d.clothingextrasubmenu)
    labels.set(
      i.id,
      words(
        (menu['ContextMenu_' + d.clothingextrasubmenu] || d.clothingextrasubmenu).replace(/^(put |wear )?(on )?/i, ''),
      ).replace('shin', i.loc.startsWith('thigh') ? 'thigh' : 'shin'),
    );
  if ((m = /^Bandage_(\w+?)(_Blood)?$/.exec(id))) {
    key = 'bandage' + m[2];
    labels.set(i.id, words(m[1]));
    titles.set(key, m[2] ? 'Bandage - Bloody' : 'Bandage');
  } else if ((m = /^Wound_(\w+?)_(\w+)_(Male|Female)$/.exec(id))) {
    key = m[2] + m[3];
    labels.set(i.id, words(m[1]));
    titles.set(key, `Wound - ${m[2]} (${m[3]})`);
  } else if (i.loc !== 'zeddmg' && !d.clothingitemextra && (m = /_(L|R)(?=_|$)/.exec(id))) {
    key = id.replace(m[0], '');
    labels.set(i.id, m[1] === 'L' ? 'Left' : 'Right');
  }
  if (key) {
    if (byKey.has(key)) link(byKey.get(key), i.id);
    else byKey.set(key, i.id);
    i.key = key;
  }
}
const sets = {};
for (const i of items) if (i.cloth) (sets[top(i.id)] ??= []).push(i);
let folded = 0;
for (const s of Object.values(sets))
  if (s.length > 1) {
    if (s.some(i => /^(Left|Right)/.test(labels.get(i.id)))) s.sort((a, b) => labels.get(a.id).localeCompare(labels.get(b.id)));
    const [first, ...rest] = s,
      plain = s
        .map(i => i.name.replace(/( - (Left|Right|Head|Tied|Face|Back)|, Top| \([^)]*\))$/, ''))
        .sort((a, b) => a.length - b.length)[0];
    first.places = s.map(i => [i.id, labels.get(i.id) || miss('place', i.id) || i.name]);
    first.title = titles.get(first.key) || plain;
    rest.forEach(i => (i.rep = first.id));
    folded += rest.length;
  }
items.forEach(i => delete i.key);
const multi = [...lua.matchAll(/setMultiItem\(ItemBodyLocation\.(\w+)/g)].map(m => norm(m[1]));
console.log(
  `${Object.values(sets).filter(s => s.length > 1).length} items with a choice of places, ${folded} duplicate tiles folded away`,
);

const styles = (s, tag) =>
  [...s.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => {
    const n = xml(m[1], 'name')[0] || '';
    return {
      id: n,
      name: igui[(tag === 'style' ? 'IGUI_Beard_' : 'IGUI_Hair_') + n] || n || 'None',
      mesh: mesh(xml(m[1], 'model')[0]),
      tex: tex(xml(m[1], 'texture')[0]),
      hide: /<noChoose>true/i.test(m[1]) || undefined,
      alt: Object.fromEntries(
        [...m[1].matchAll(/<alternate\s+category="([^"]*)"\s+style="([^"]*)"/g)].map(a => [a[1].toLowerCase(), a[2]]),
      ),
    };
  });
const hs = read('hairStyles/hairStyles.xml').replace(/<!--[\s\S]*?-->/g, ''),
  hair = { m: styles(hs, 'male'), f: styles(hs, 'female') },
  beards = styles(read('hairStyles/beardStyles.xml').replace(/<!--[\s\S]*?-->/g, ''), 'style');
const hairColors = [
  ...read('lua/shared/NPCs/MainCreationMethods.lua').matchAll(
    /addHairColor\(ColorInfo\.new\((\d+)\/255,\s*(\d+)\/255,\s*(\d+)\/255/g,
  ),
].map(m => m.slice(1).map(Number));
const stub = n => {
  const c = clothFiles.has(n) && cloth(n);
  return c ? clothing[c].tex[0] : null;
};

const swatch = async t => {
  const { width: w } = await sharp(path.join(OUT, 'tex', t)).metadata(),
    k = w / 256,
    { data } = await sharp(path.join(OUT, 'tex', t))
      .removeAlpha()
      .extract({ left: 112 * k, top: 100 * k, width: 32 * k, height: 24 * k })
      .resize(1, 1, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });
  return [...data];
};
const undead = (s, skel) => [
  ...[1, 2, 3].map(l => ({ skins: [1, 2, 3, 4].map(i => tex(`body/${s}_zedbody0${i}_level${l}`)) })),
  { mesh: mesh(skel), skins: ['skeletonburned', 'skeleton', 'skeletonmuscle'].map(n => tex('body/' + n)) },
];
const body = {
  m: {
    mesh: mesh('skinned/malebody'),
    skins: [1, 2, 3, 4, 5].map(i => tex(`body/malebody0${i}`)),
    hairy: [1, 2, 3, 4, 5].map(i => tex(`body/malebody0${i}a`)),
    stubble: stub('m_hair_stubble'),
    beard: stub('m_beard_stubble'),
  },
  f: {
    mesh: mesh('skinned/femalebody'),
    skins: [1, 2, 3, 4, 5].map(i => tex(`body/femalebody0${i}`)),
    stubble: stub('f_hair_stubble'),
  },
};

const CELL = 48,
  found = new Map(),
  wantSprites = new Set(items.filter(i => i.sprite && !i.icons.length).map(i => i.sprite));
async function pack(file, want) {
  const fd = fs.openSync(path.join(MEDIA, 'texturepacks', file)),
    size = fs.fstatSync(fd).size,
    b = Buffer.alloc(size);
  fs.readSync(fd, b, 0, size, 0);
  fs.closeSync(fd);
  let p = 0;
  const int = () => {
      p += 4;
      return b.readInt32LE(p - 4);
    },
    str = () => {
      const l = int();
      p += l;
      return b.toString('latin1', p - l, p);
    };
  const v1 = b.toString('latin1', 0, 4) === 'PZPK';
  if (v1) {
    p = 4;
    int();
  }
  for (let n = int(); n--;) {
    str();
    const c = int();
    int();
    const hits = [];
    for (let i = 0; i < c; i++) {
      const nm = str().toLowerCase(),
        r = [int(), int(), int(), int(), int(), int(), int(), int()];
      if (want(nm) && !found.has(nm)) hits.push([nm, r]);
    }
    let png;
    if (v1) {
      const l = int();
      png = b.subarray(p, p + l);
      p += l;
    } else {
      const e = b.indexOf(Buffer.from([0xef, 0xbe, 0xad, 0xde]), p);
      png = b.subarray(p, e);
      p = e + 4;
    }
    if (!hits.length) continue;
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const [nm, [x, y, w, h]] of hits)
      if (w > 0 && h > 0) {
        const o = Buffer.alloc(w * h * 4);
        for (let r = 0; r < h; r++) data.copy(o, r * w * 4, ((y + r) * info.width + x) * 4, ((y + r) * info.width + x + w) * 4);
        found.set(nm, { data: o, w, h });
      }
  }
}

const cache = path.join(OUT, 'icons.json'),
  want = [...iconIds.keys(), ...wantSprites].sort().join(),
  cols = 64;
let order;
if (!process.argv.includes('--icons') && fs.existsSync(cache) && JSON.parse(fs.readFileSync(cache)).want === want)
  order = JSON.parse(fs.readFileSync(cache)).order;
else {
  const packs = fs.readdirSync(path.join(MEDIA, 'texturepacks')).filter(f => f.endsWith('.pack'));
  for (const f of packs.filter(f => !/tiles|trees|overlay|chunk|weather/i.test(f))) await pack(f, n => iconIds.has(n));
  for (const f of packs.filter(f => /^tiles2x/i.test(f))) await pack(f, n => wantSprites.has(n));
  for (const [k] of iconIds)
    if (!found.has(k)) {
      const t = texFiles.get(k);
      if (t) {
        const { data, info } = await sharp(t).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        found.set(k, { data, w: info.width, h: info.height });
      }
    }
  order = [...found.keys()];
  const sheet = [];
  await Promise.all(
    order.map(async (k, i) => {
      const f = found.get(k),
        s = Math.min(CELL / f.w, CELL / f.h, f.w <= 24 && f.h <= 24 ? 2 : 1.5),
        w = Math.max(1, Math.round(f.w * s)),
        h = Math.max(1, Math.round(f.h * s));
      sheet.push({
        input: await sharp(f.data, { raw: { width: f.w, height: f.h, channels: 4 } })
          .resize(w, h, { fit: 'fill', kernel: s >= 1 ? 'nearest' : 'lanczos3' })
          .png()
          .toBuffer(),
        left: (i % cols) * CELL + ((CELL - w) >> 1),
        top: Math.floor(i / cols) * CELL + ((CELL - h) >> 1),
      });
    }),
  );
  await sharp({ create: { width: cols * CELL, height: Math.ceil(order.length / cols) * CELL, channels: 4, background: '#0000' } })
    .composite(sheet)
    .webp({ lossless: true })
    .toFile(path.join(OUT, 'icons.webp'));
  fs.writeFileSync(cache, JSON.stringify({ want, order }));
}
const cell = new Map(order.map((k, i) => [k, i])),
  rev = [...iconIds.keys()];
for (const it of items) {
  it.icons = it.icons.map(i => {
    const c = cell.get(rev[i]);
    if (c === undefined) miss('icon', rev[i]);
    return c ?? -1;
  });
  if (it.sprite && !it.icons.length && cell.has(it.sprite)) it.icons = [cell.get(it.sprite)];
  delete it.sprite;
  if (!it.icons.some(i => i >= 0)) delete it.icons;
}

const strip = o => Object.fromEntries(Object.entries(o).filter(e => e[1]));
{
  const world = [];
  SKEL.forEach((b, i) => {
    const [x, y, z, qx, qy, qz, qw, ...s] = poses[0].nodes[i],
      m = mul(mul(trans(x, y, z), quat(qw, qx, qy, qz)), scale(...s));
    world[i] = b.parent < 0 ? m : mul(world[b.parent], m);
    if (!IBM.has(b.name) && !b.name.endsWith('Nub')) IBM.set(b.name, flip(inv(world[i])));
  });
}
packAnimations(MEDIA, SKEL, decompose, flip, OUT);
await makeTheme(MEDIA, OUT);
const joints = SKEL.map(b => b.name).filter(n => IBM.has(n));

const outfits = { m: {}, f: {} };
{
  const guid = new Map(
    [...clothFiles.values()].map(f => [
      xml(read('clothing/clothingItems/' + f), 'm_GUID')[0]?.toLowerCase(),
      f.slice(0, -4).toLowerCase(),
    ]),
  );
  for (const [, who, s] of read('clothing/clothing.xml').matchAll(/<m_(Male|Female)Outfits>([\s\S]*?)<\/m_\1Outfits>/g))
    outfits[who === 'Male' ? 'm' : 'f'][xml(s, 'm_Name')[0]] = {
      top: xml(s, 'm_Top')[0] !== 'false',
      pants: xml(s, 'm_Pants')[0] !== 'false',
      items: [...s.matchAll(/<m_items>([\s\S]*?)<\/m_items>/g)]
        .map(([, i]) => [+(xml(i, 'probability')[0] ?? 1), ...xml(i, 'itemGUID').map(g => guid.get(g.toLowerCase()))])
        .map(l => l.filter(v => v !== undefined))
        .filter(l => l.length > 1),
    };
}
for (const c of Object.values(clothing))
  if (c.m && c.f && c.m !== c.f) {
    const [m, f] = [c.m, c.f].map(n => path.join(OUT, 'mesh', n + '.bin')),
      a = fs.readFileSync(m),
      b = fs.readFileSync(f),
      nv = a.readUInt32LE(4),
      at = 80 + nv * 24,
      end = 80 + nv * 32;
    if (
      a.length === b.length &&
      b.readUInt32LE(4) === nv &&
      a.subarray(at, end).every(v => !v) &&
      a.subarray(-a.readUInt32LE(8) * 4).equals(b.subarray(-b.readUInt32LE(8) * 4))
    ) {
      b.copy(a, at, at, end);
      fs.writeFileSync(m, a);
      console.log('borrowed texture coordinates for', c.m);
    }
  }
for (const [b, s, k] of [
  [body.m, 'm', 'skinned/male_skeleton'],
  [body.f, 'f', 'skinned/female_skeleton'],
]) {
  b.undead = undead(s, k);
  for (const l of b.undead) l.colors = await Promise.all(l.skins.map(swatch));
}
const data = {
  skeleton: SKEL.map(b => ({ name: b.name, parent: b.parent })),
  ibm: Object.fromEntries(joints.map(n => [n, flip(IBM.get(n)).map(v => +v.toFixed(6))])),
  poses,
  holds,
  locations,
  multi,
  exclusive: pairs('setExclusive'),
  hide: pairs('setHideModel'),
  parts: PARTS,
  masks,
  clothing: strip(clothing),
  models: strip(models),
  decals,
  outfits,
  body,
  hair,
  beards,
  splat,
  hairColors,
  skinColors: [
    [255, 232, 184],
    [250, 201, 125],
    [204, 166, 115],
    [138, 97, 64],
    [92, 64, 36],
  ],
  iconSheet: { cell: CELL, cols, rows: Math.ceil(order.length / cols) },
  items,
};
fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(data));
const n3 = items.filter(i => i.cloth || i.hand || i.world || i.hr).length;
console.log(
  `${items.length} items: ${items.filter(i => i.cloth).length} wearable, ${items.filter(i => i.hand).length} held models, ${n3} with 3D, ${items.length - n3} icon only, ${items.filter(i => !i.icons).length} without icon`,
);
if (process.argv.includes('--report'))
  console.log(
    'NO ICON',
    items
      .filter(i => !i.icons)
      .map(i => i.id)
      .slice(0, 40)
      .join(' '),
    '\nNO 3D',
    items
      .filter(i => !(i.cloth || i.hand || i.world || i.hr))
      .map(i => i.id)
      .filter((_, i) => i % 8 === 0)
      .join(' '),
    '\nCLOTH no mesh/tex',
    Object.keys(clothing)
      .filter(k => clothing[k] && !clothing[k].m && !clothing[k].f && !clothing[k].tex.length)
      .join(' '),
    '\nMODEL no tex',
    Object.keys(models)
      .filter(k => models[k] && !models[k].tex)
      .join(' '),
  );
console.log(
  `${[...meshCache.values()].filter(Boolean).length} meshes, ${texUsed.size} textures, ${order.length} icons, hair ${hair.m.length}/${hair.f.length}, beards ${beards.length}, poses ${poses.length}, joints ${joints.length}`,
);
for (const [k, v] of Object.entries(warn)) console.log(`! ${k}: ${v.size}`, [...v].slice(0, 12).join(' | '));
