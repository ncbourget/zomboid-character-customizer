import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  loadCatalog,
  asset,
  buildCharacter,
  buildItem,
  buildHair,
  conflicts,
  byId,
  modelsOf,
  skinTexture,
  textureOf,
  trimmed,
  setPose,
  adjust,
  autoPose,
  holdArms,
  openable,
  isOpen,
  closedOf,
  bodyOf,
  stubbles,
  dispose,
} from './character.js';
import { orbit } from './orbit.js';
import { initPanels, resetPanels } from './panels.js';
import { loadArt, addArt, artImage } from './art.js';
import { loadList, loadData, seconds, applyClip, addAnimations, poseClip } from './animations.js';
import { zip, png, toGLTF, toOBJ } from './formats.js';
import ik from './ik.py?raw';
import { familyOf } from './families.js';
import { HARM, isMakeup, onBody, TABS, SECTIONS, EVERY } from './tabs.js';
import { pack, unpack } from './share.js';
import { drawPicture } from './picture.js';
import { dress, outfitNames } from './outfits.js';
import { showGuide } from './guide.js';
import { makeRigTool, tidy, tidyAll } from './rig.js';

const $ = s => document.querySelector(s),
  el = (t, p = {}, ...k) => {
    const e = Object.assign(document.createElement(t), p);
    e.append(...k);
    return e;
  };
const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
const KEY = 'pz-character',
  fresh = () => ({
    sex: 'm',
    body: 0,
    skin: 0,
    zskin: 0,
    skinColor: null,
    zskinColor: null,
    hair: 'CrewCut',
    beard: '',
    hairColor: '#583522',
    chestHair: false,
    stubble: '',
    beardStubble: '',
    blood: 0,
    dirt: 0,
    splat: 1,
    pose: 'Auto',
    rig: {},
    worn: [],
    hands: { left: null, right: null },
  });
let cat,
  state = fresh(),
  current,
  tab = 'Body',
  list = [];

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
$('#view').append(renderer.domElement);
const lights = s => {
  s.add(new THREE.HemisphereLight(0xffffff, 0x8a8a80, 2.2));
  const d = new THREE.DirectionalLight(0xffffff, 1.8);
  d.position.set(1, 2, 3);
  s.add(d);
  return s;
};
const scene = lights(new THREE.Scene()),
  camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50),
  controls = new OrbitControls(camera, renderer.domElement);
camera.position.set(0.5, 0.75, 2.5);
controls.target.set(0, 0.5, 0);
controls.minDistance = 0.3;
controls.maxDistance = 6;
controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
orbit(camera, controls, renderer.domElement);
renderer.domElement.addEventListener('mousedown', e => e.button === 1 && e.preventDefault());
const draw = () => renderer.render(scene, camera);
const turn = way => {
  camera.position
    .sub(controls.target)
    .applyAxisAngle(camera.up, (way * Math.PI) / 4)
    .add(controls.target);
  controls.update();
};
controls.addEventListener('change', draw);
new ResizeObserver(([e]) => {
  const { width: w, height: h } = e.contentRect;
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  controls.update();
  draw();
}).observe($('#view'));

let tool,
  onScreen = 0,
  run = 0,
  dry = false,
  showing;

const past = [],
  future = [];
let now = null,
  lastKind = null,
  lastAt = 0;
function record(kind) {
  const next = JSON.stringify({ state, real: settings.real, mod: settings.mod, hid: tool?.hidden || [] });
  if (next === now) return;
  if (now !== null && !(kind && kind === lastKind && performance.now() - lastAt < 600)) {
    past.push(now);
    if (past.length > 300) past.shift();
  }
  future.length = 0;
  now = next;
  lastKind = kind;
  lastAt = performance.now();
}
const seen = j => JSON.stringify({ ...JSON.parse(j), hid: 0 });
function step(from, to) {
  if (!from.length) return;
  const { sex } = state,
    was = { ...settings },
    menu = menuFor?.e === SETTINGS && menuFor.btn;
  do {
    to.push(now);
    now = from.pop();
  } while (from.length && !tool?.on && seen(now) === seen(to.at(-1)));
  const { state: s, hid, ...modes } = JSON.parse(now);
  state = s;
  if (tool) tool.hidden = hid;
  Object.assign(settings, modes);
  lastKind = null;
  closePlaces();
  const flipped = Object.keys(MODES).filter(k => settings[k] !== was[k]);
  if (flipped.length) {
    saveSettings();
    toast(flipped.map(k => `"${MODES[k]}" is ${settings[k] ? 'on' : 'off'} again.`).join(' '));
  }
  if (inBody() && state.sex !== sex) refilter();
  refresh();
  if (menu) openPlaces(SETTINGS, menu);
}
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(),
    redo = k === 'y' || e.shiftKey;
  if (!(e.ctrlKey || e.metaKey) || e.altKey || (k !== 'z' && (k !== 'y' || e.metaKey))) return;
  if (e.target.matches?.('input[type=search],input[type=text],textarea') && e.target.value) return;
  e.preventDefault();
  if (now !== null) redo ? step(future, past) : step(past, future);
});
function refresh(kind) {
  if (dry) return;
  clearTimeout(trial);
  trying = false;
  record(kind);
  localStorage.setItem(KEY, JSON.stringify(state));
  renderControls();
  if (gunFor && !held().some(h => h.id === gunFor.id)) {
    gunFor = null;
    markTabs();
    filter();
  } else paintGrid();
  return (showing = show(state));
}

const nearest = h => {
    const a = rgb(h);
    return cat.hairColors.map(hex).sort((x, y) => gap(rgb(x), a) - gap(rgb(y), a))[0];
  },
  rgb = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)),
  gap = (a, b) => a.reduce((t, v, k) => t + (v - b[k]) ** 2, 0);
const hairNow = () => (settings.real ? nearest(state.hairColor) : state.hairColor),
  plain = s => s && (({ art, rig, ...o }) => o)(s);

const skinKey = () => (state.body ? 'zskin' : 'skin'),
  skinColors = () => (state.body ? bodyOf(state).colors : cat.skinColors).map(hex),
  skinIndex = () => (state[skinKey()] || 0) % skinColors().length;
const customSkin = () => (settings.real ? null : state[skinKey() + 'Color']),
  skinNow = () => customSkin() || skinColors()[skinIndex()];

const DMG = 5,
  isDmg = w => byId(w.id).cat === 'ZedDmg',
  overDmg = l => l.filter(isDmg).slice(DMG);

const sexOf = id => {
    const m = /_(Male|Female)$/.exec(id);
    return m && byId(id)?.cat === 'Wound' ? m[1][0].toLowerCase() : null;
  },
  wrongSex = (id, sex = state.sex) => !!sexOf(id) && sexOf(id) !== sex;
const real = st => {
  if (settings.mod) return st;
  const own = {
    ...st,
    rig: {},
    base: undefined,
    worn: st.worn.map(plain),
    hands: { left: plain(st.hands.left), right: plain(st.hands.right) },
  };
  return settings.real
    ? {
        ...own,
        hairColor: nearest(st.hairColor),
        skinColor: null,
        zskinColor: null,
        ...Object.fromEntries(
          stubbles()
            .filter(s => s.sex !== st.sex && st[s.kind] === s.id)
            .map(s => [s.kind, '']),
        ),
        worn: st.worn.filter(w => !overDmg(st.worn).includes(w) && !wrongSex(w.id, st.sex)).map(plain),
      }
    : own;
};

const MODES = { real: 'In-game options only', mod: 'Mod controls' },
  saveSettings = () => localStorage.setItem('pz-settings', JSON.stringify(settings)),
  UNDO = /Mac|iP/.test(navigator.platform) ? 'Cmd+Z' : 'Ctrl+Z';
function setMode(key, on) {
  const look = JSON.stringify(real(state)),
    other = key === 'real' ? 'mod' : 'real',
    off = on && settings[other];
  settings[key] = on;
  if (off) settings[other] = false;
  saveSettings();
  const changed = JSON.stringify(real(state)) !== look,
    says = [
      off && `"${MODES[other]}" was turned off, because it can't be on together with "${MODES[key]}".`,
      changed && "Your character's look changed to match.",
      (off || changed) && `Press ${UNDO} to undo.`,
    ].filter(Boolean);
  refresh();
  if (says.length) toast(says.join(' '));
}
async function show(st) {
  st = real(st);
  const id = ++run,
    slow = setTimeout(() => {
      if (id === run) $('#status').textContent = 'Loading...';
    }, 250);
  const next = await buildCharacter(st);
  clearTimeout(slow);
  if (id !== run) return dispose(next.group);
  if (current) {
    scene.remove(current.group);
    dispose(current.group);
  }
  current = next;
  onScreen = id;
  scene.add(next.group);
  if (tool?.busy()) standIn(next.rig);
  else showFrame();
  tool?.sync();
  $('#status').textContent = '';
  draw();
  if (next.failed.length) toast(next.failed[0]);
}
let trial,
  trying = false;

let clicked = null;
const onClicked = p =>
  clicked && p.clientX >= clicked.left && p.clientX <= clicked.right && p.clientY >= clicked.top && p.clientY <= clicked.bottom;
document.addEventListener(
  'click',
  e => {
    clicked = e.target.closest?.('.skins button,.tile')?.getBoundingClientRect() || null;
  },
  true,
);
document.addEventListener(
  'pointermove',
  p => {
    if (!onClicked(p)) clicked = null;
  },
  true,
);
function preview(change) {
  clearTimeout(trial);
  if (!change && !trying) return;
  trial = setTimeout(
    () => {
      if (!change) {
        trying = false;
        showing = show(state);
        return;
      }
      const real = state,
        menu = { ...menuFor };
      state = structuredClone(state);
      dry = true;
      let next;
      try {
        change();
        next = state;
      } finally {
        state = real;
        dry = false;
        if (menuFor) Object.assign(menuFor, menu);
      }
      trying = true;
      showing = show(next);
    },
    change ? 70 : 0,
  );
}
let tt;
function toast(m) {
  if (dry) return;
  const t = $('#toast');
  t.textContent = m;
  t.hidden = false;
  clearTimeout(tt);
  tt = setTimeout(() => (t.hidden = true), 5000);
}

const player = { clip: null, t: 0, on: false, last: 0 };
let anims, keys;
const showFrame = () => {
  if (current && player.clip && keys) applyClip(current.rig, anims, keys, player.clip, player.t);
};
function paintPlayer() {
  const c = player.clip,
    d = c ? seconds(anims, c) : 0;
  $('#play').ariaLabel = player.on ? 'Pause' : 'Play';
  $('#play path').setAttribute('d', player.on ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M3 1.5v13l11-6.5z');
  $('#seek').max = d || 1;
  $('#seek').value = player.t;
  $('#time').textContent = `${player.t.toFixed(1)} / ${d.toFixed(1)} s`;
}
function tick(now) {
  if (!player.on) return;
  const d = seconds(anims, player.clip);
  player.t += Math.min((now - player.last) / 1000, 0.1) * $('#speed').value;
  player.last = now;
  if (player.t >= d) {
    if ($('#loop').ariaPressed === 'true' && d) player.t %= d;
    else {
      player.t = d;
      player.on = false;
    }
  }
  showFrame();
  draw();
  paintPlayer();
  if (player.on) requestAnimationFrame(tick);
}
function play(on) {
  if (on === player.on) return;
  player.on = on;
  if (on) {
    if (player.t >= seconds(anims, player.clip)) player.t = 0;
    player.last = performance.now();
    requestAnimationFrame(tick);
  }
  paintPlayer();
}
let wanted = 0,
  lastClip = null;
async function choose(c) {
  openList(false);
  const id = ++wanted;
  $('#mode').value = c ? 'anim' : 'pose';
  $('#pose').hidden = !!c;
  document.querySelectorAll('[data-anim]').forEach(e => (e.hidden = !c));
  if (!c) {
    play(false);
    Object.assign(player, { clip: null, t: 0 });
    $('#status').textContent = '';
    if (current) {
      standIn(current.rig);
      tool?.sync();
      draw();
    }
    return;
  }
  tool?.toggle(false);
  lastClip = c;
  $('#anim').textContent = c.name;
  $('#anim').ariaLabel = 'Animation: ' + c.name;
  try {
    if (!keys) {
      $('#status').textContent = 'Loading animations...';
      keys = await loadData();
      $('#status').textContent = '';
    }
  } catch (e) {
    if (id === wanted) choose(null);
    return toast(e.message);
  }
  if (id !== wanted) return;
  Object.assign(player, { clip: c, t: 0 });
  play(true);
  paintPlayer();
}
const poseName = () => (state.pose === 'Auto' ? autoPose(real(state)) : state.pose),
  posed = () => settings.mod && Object.keys(state.rig).length > 0;
const standIn = (rig, st = real(state)) => {
  setPose(rig, poseName(), holdArms(st, poseName()));
  adjust(rig, st);
};
function openList(on) {
  $('#anims').hidden = !on;
  $('#anim').ariaExpanded = String(on);
  if (on) {
    listAnims();
    $('#animSearch').focus();
    $('#animList [aria-pressed=true]')?.scrollIntoView({ block: 'center' });
  }
}
function listAnims() {
  const words = $('#animSearch').value.toLowerCase().split(/\s+/).filter(Boolean),
    g = $('#animGroup').value,
    found = anims.clips.filter(
      c => (!g || c.group === g) && words.every(w => `${c.name} ${c.id} ${c.group}`.toLowerCase().includes(w)),
    );
  const row = (c, name, note) => {
    const b = el(
      'button',
      { ariaPressed: String(player.clip === c), title: c?.id || '' },
      el('span', { textContent: name }),
      el('small', { textContent: note }),
    );
    b.onclick = () => choose(c);
    return b;
  };
  $('#animList').replaceChildren(
    ...found.map(c => row(c, c.name, `${c.group}, ${seconds(anims, c).toFixed(1)} s`)),
    ...(found.length ? [] : [el('p', { textContent: 'No animation matches that search.' })]),
  );
}
async function setupPlayer() {
  anims = await loadList();
  const n = {};
  anims.clips.forEach(c => (n[c.group] = (n[c.group] || 0) + 1));
  $('#animSearch').placeholder = `Search ${anims.clips.length.toLocaleString()} animations`;
  $('#animGroup').append(
    el('option', { value: '', textContent: 'All types' }),
    ...Object.keys(n)
      .sort()
      .map(g => el('option', { value: g, textContent: `${g} (${n[g]})` })),
  );
  $('#anim').onclick = () => openList($('#anims').hidden);
  $('#animSearch').oninput = $('#animGroup').onchange = listAnims;
  $('#anims').onkeydown = e => {
    if (e.key === 'Escape') {
      openList(false);
      $('#anim').focus();
    }
  };
  $('#play').onclick = () => play(!player.on);
  $('#seek').oninput = e => {
    play(false);
    player.t = +e.target.value;
    showFrame();
    draw();
    paintPlayer();
  };
  $('#loop').onclick = e => (e.target.ariaPressed = String(e.target.ariaPressed !== 'true'));
  $('#mode').onchange = e =>
    choose(e.target.value === 'anim' ? lastClip || anims.clips.find(c => c.id === 'Bob_Walk') || anims.clips[0] : null);
  choose(null);
}

const REST = 'Rest pose',
  safeName = n => n.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'Item',
  poseLabel = n => (n === REST ? 'T-pose' : n);
const animChoice = () => (settings.anims === 'one' && !player.clip ? 'all' : settings.anims);
async function wholeCharacter() {
  const st = real(state),
    name = 'Zomboid_Character',
    { group, rig, failed } = await buildCharacter({ ...st, pose: REST, rig: {}, base: undefined }),
    file = { ...player };
  for (const h in rig.held)
    if (!st.hands[h]?.rig) {
      const g = rig.held[h];
      g.parent.add(...g.children);
      g.removeFromParent();
    }
  if (failed.length) toast(failed[0]);
  try {
    if (settings.type === 'obj') {
      if (settings.objPose === 'shown') {
        if (file.clip && keys) applyClip(rig, anims, keys, file.clip, file.t);
        else standIn(rig, st);
      }
      return { files: await toOBJ(group, name), name };
    }
    const glb = await toGLB(group),
      which = animChoice(),
      clips = [];
    if (which !== 'none') keys ??= await loadData();
    const still = (n, arms) => {
      setPose(rig, n, arms);
      return poseClip(rig, anims, n === REST ? 'T-Pose' : 'Pose - ' + n);
    };
    clips.push(still(REST));
    if (posed() && settings.poses !== 'rest') {
      standIn(rig, st);
      clips.push(poseClip(rig, anims, 'Pose - Custom'));
    }
    if (settings.poses === 'one' && !posed() && poseName() !== REST) clips.push(still(poseName(), holdArms(st, poseName())));
    if (settings.poses === 'all') for (const p of cat.poses) clips.push(still(p.name, holdArms({ ...st, pose: p.name }, p.name)));
    if (which === 'one') clips.push(file.clip);
    if (which === 'all') clips.push(...(file.clip ? [file.clip] : []), ...anims.clips.filter(c => c !== file.clip));
    const full = addAnimations(glb, anims, keys, clips);
    const files = settings.type === 'glb' ? { [name + '.glb']: new Uint8Array(full) } : toGLTF(full, name);
    return { files: { ...files, 'add_ik.py': new TextEncoder().encode(ik) }, name };
  } finally {
    dispose(group);
  }
}
async function separatePieces() {
  const st = real(state),
    painted = w => {
      const c = cat.clothing[byId(w.id).cloth];
      return !c.m && !c.f;
    },
    files = {},
    used = {},
    missing = [];
  const free = n => {
    n = safeName(n);
    used[n] = (used[n] || 0) + 1;
    return used[n] > 1 ? `${n}_${used[n]}` : n;
  };
  const add = async (label, make) => {
    let o;
    try {
      o = await make();
      if (!o) throw 0;
      const n = free(label);
      if (settings.type === 'obj') return Object.assign(files, prefixed(n, await toOBJ(o, n)));
      const glb = await toGLB(o);
      if (settings.type === 'glb') files[n + '.glb'] = new Uint8Array(glb);
      else Object.assign(files, prefixed(n, toGLTF(glb, n)));
    } catch {
      missing.push(label);
    } finally {
      dispose(o);
    }
  };
  const prefixed = (dir, l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [`${dir}/${k}`, v])),
    label = w => {
      const i = byId(w.id),
        at = placeOf(w.id);
      return (repOf(w.id).title || i.name) + (at ? ' ' + at : '');
    };
  await add(
    'Body',
    async () =>
      (
        await buildCharacter({
          ...st,
          hair: '',
          beard: '',
          hands: { left: null, right: null },
          worn: st.worn.filter(painted),
          pose: REST,
          rig: {},
          base: undefined,
        })
      ).group,
  );
  const hair = cat.hair[st.sex].find(h => h.id === st.hair && h.mesh),
    beard = st.sex === 'm' && cat.beards.find(b => b.id === st.beard && b.mesh);
  if (hair) await add('Hair', () => buildHair(hair, st.hairColor));
  if (beard) await add('Beard', () => buildHair(beard, st.hairColor));
  for (const w of [...st.worn.filter(w => !painted(w)), st.hands.right, st.hands.left].filter(Boolean))
    await add(label(w), () =>
      buildItem(
        byId(w.id),
        openable(byId(w.id)) ? { ...w, open: isOpen(byId(w.id), w, w === st.hands.right ? 'right' : 'left') } : w,
        st.sex,
        st.worn.includes(w),
      ),
    );
  for (const w of st.worn.filter(painted)) {
    const t = await textureOf(byId(w.id), w, st).catch(() => null);
    if (t) files[`Textures/${free(label(w))}.png`] = await png(t);
  }
  if (missing.length) toast(`Left out, because it has no model: ${missing.join(', ')}.`);
  return { files, name: 'Zomboid_Character_Pieces' };
}
async function exportCharacter() {
  if (!current) return;
  closePlaces();
  preview(null);
  await new Promise(r => setTimeout(r, 30));
  await showing;
  const b = $('#export');
  b.disabled = true;
  b.textContent = 'Exporting...';
  try {
    await new Promise(r => setTimeout(r, 30));
    if (settings.pack === 'picture') {
      const shoot = f => (tool ? tool.hide(f) : f());
      const pic = drawPicture(renderer, scene, camera, shoot, settings);
      draw();
      return downloadBlob(await new Promise(r => pic.toBlob(r, 'image/png')), 'Zomboid_Character.png');
    }
    const { files, name } = await (settings.pack === 'pieces' ? separatePieces() : wholeCharacter());
    downloadZip(files, name);
  } catch (e) {
    toast('Export failed: ' + e.message);
  } finally {
    b.disabled = false;
    b.textContent = 'Export';
  }
}
function pictureRows(pick) {
  const color = el('input', { type: 'color', value: settings.backColor });
  color.onchange = () => {
    settings.backColor = color.value;
    saveSettings();
  };
  return [
    pick('back', 'Background', [
      ['none', 'Transparent'],
      ['color', 'Colour'],
    ]),
    ...(settings.back === 'color' ? [el('label', { className: 'ask' }, el('span', { textContent: 'Colour' }), color)] : []),
    pick('frame', 'Framing', [
      ['crop', 'Cropped to the character'],
      ['view', 'As shown now'],
    ]),
    pick('size', 'Longest side', [
      ['1024', '1024 px'],
      ['2048', '2048 px'],
      ['4096', '4096 px'],
    ]),
  ];
}
function paintExport() {
  const pick = (key, label, options, value = settings[key]) => {
    const s = el('select', {}, ...options.map(([v, t, off]) => el('option', { value: v, textContent: t, disabled: !!off })));
    s.value = value;
    s.dataset.key = key;
    s.onchange = () => {
      settings[key] = s.value;
      saveSettings();
      paintExport();
      $(`#places [data-key=${key}]`).focus();
    };
    return el('label', { className: 'ask' }, el('span', { textContent: label }), s);
  };
  const picture = settings.pack === 'picture',
    whole = settings.pack === 'whole',
    obj = settings.type === 'obj',
    go = el('button', { textContent: 'Export', className: 'primary' }),
    no = el('button', { textContent: 'Cancel' }),
    now = posed() ? 'your rig pose' : poseLabel(poseName());
  go.onclick = exportCharacter;
  no.onclick = () => closePlaces(true);
  const rows = [
    pick('pack', 'Export', [
      ['whole', 'Whole character'],
      ['pieces', 'Separate files'],
      ['picture', 'Picture (PNG)'],
    ]),
    ...(picture
      ? pictureRows(pick)
      : [
          pick('type', 'File type', [
            ['glb', 'GLB, best for Blender'],
            ['gltf', 'glTF with loose textures'],
            ['obj', 'OBJ'],
          ]),
        ]),
  ];
  if (whole && obj)
    rows.push(
      pick('objPose', 'Pose', [
        ['rest', 'T-pose'],
        ['shown', 'As shown now'],
      ]),
    );
  if (whole && !obj)
    rows.push(
      pick(
        'anims',
        'Animations',
        [
          ['all', `All ${anims.clips.length.toLocaleString()}`],
          ['one', player.clip ? player.clip.name : 'Current one', !player.clip],
          ['none', 'None'],
        ],
        animChoice(),
      ),
      pick('poses', 'Still poses', [
        ['rest', 'T-pose only'],
        ['one', now === 'T-pose' ? 'T-pose and the chosen pose' : `T-pose and ${now}`],
        ['all', `T-pose${posed() ? ', your rig pose' : ''} and all ${cat.poses.length}`],
      ]),
    );
  const hint = picture
    ? 'Turn the character and zoom to set the angle first.'
    : !whole
      ? "The body, hair and each item in its own file, in the game's default position. Clothes that are only painted on the skin stay on the body and come as textures too."
      : obj
        ? "The model and its textures. OBJ can't hold a skeleton or animations."
        : `Opens in the game's T-pose. Poses are saved as one-frame animations.`;
  $('#places').ariaLabel = 'Export';
  $('#places').replaceChildren(
    el('b', { textContent: 'Export' }),
    ...rows,
    el('p', { className: 'hint', textContent: hint }),
    ...(picture
      ? []
      : [
          el('p', {
            className: 'hint',
            textContent: `Downloads as a zip with a readme${whole && !obj ? ' and a script that adds IK in Blender' : ''}.`,
          }),
        ]),
    el('div', { className: 'go' }, no, go),
  );
}

const has3D = i => !!(i.cloth || i.hr || i.hl || modelsOf(i).length);
const BARE = 'Base.BareHands',
  held = () => ['right', 'left'].map(h => state.hands[h]).filter(Boolean);
const isOn = i =>
  i.parts
    ? i.parts.some(([id]) => state.worn.some(w => w.id === id))
    : i.places
      ? i.places.some(([id]) => state.worn.some(w => w.id === id))
      : i.id === BARE
        ? !held().length
        : held().some(h => h.mods?.includes(i.id)) ||
          state.worn.some(w => w.id === i.id) ||
          state.hands.right?.id === i.id ||
          state.hands.left?.id === i.id;

const sideOf = id => /^(left|right)/i.exec(placeOf(id) || '')?.[0].toLowerCase();
const clash = (a, b) => {
  const A = byId(a),
    B = byId(b),
    x = sideOf(a),
    y = sideOf(b);
  return (
    !(
      ((A.rep || a) === (B.rep || b) || (skinSet(byId(A.rep || a)) && skinSet(byId(A.rep || a)) === skinSet(byId(B.rep || b)))) &&
      x &&
      y &&
      x !== y
    ) && conflicts(A.loc, B.loc)
  );
};

function splitDamage() {
  const all = cat.items.filter(i => i.cat === 'ZedDmg' && i.cloth && !i.rep),
    texOf = i => cat.clothing[i.cloth].tex,
    single = new Map(all.filter(i => texOf(i).length === 1).map(i => [texOf(i)[0], i]));
  for (const e of all.filter(i => texOf(i).length > 1)) {
    const own = texOf(e).map((t, n) => {
      if (single.has(t)) return single.get(t);
      const id = `${e.id}#${n}`,
        name = 'ZedDmg ' + t.replace(/^.*zeddmg_|\.png$/g, '').replace(/^spine/, 'Spine ');
      cat.clothing[id] = { ...cat.clothing[e.cloth], tex: [t] };
      const i = { ...e, id, name, title: name, cloth: id, hidden: true };
      cat.items.push(i);
      return i;
    });
    own.forEach(i => (i.within = true));
    const words = own.map(i =>
        (i.title || i.name)
          .replace(/^ZedDmg /, '')
          .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
          .toLowerCase()
          .split(/\s+/)
          .map(w => w.replace(/^0+(?=\d)/, '')),
      ),
      shared = words[0].filter(w => words.every(o => o.includes(w)));
    e.parts = own.map((i, n) => {
      const l = words[n].filter(w => !shared.includes(w)),
        t = (/^\d/.test(l[0]) ? [shared.at(-1), ...l] : l).join(' ');
      return [i.id, t[0].toUpperCase() + t.slice(1)];
    });
  }
}
function wear(i) {
  if (i.parts) i = byId(i.parts[0][0]);
  if (settings.real && wrongSex(i.id)) {
    if (!dry)
      toast(
        `The game only puts that wound on ${sexOf(i.id) === 'm' ? 'male' : 'female'} characters. Pick the other one, or turn off "In-game options only" in Settings.`,
      );
    return;
  }
  if (settings.real && i.cat === 'ZedDmg' && state.worn.filter(isDmg).length >= DMG && !state.worn.some(w => w.id === i.id)) {
    if (!dry)
      toast(
        `The game puts at most ${DMG} pieces of damage on a zombie. Remove one first, or turn off "In-game options only" in Settings.`,
      );
    return;
  }
  const set = i.rep || i.id,
    twin = state.worn.find(w => (byId(w.id).rep || w.id) === set);
  state.worn = state.worn.filter(w => w.id !== i.id && !clash(w.id, i.id));
  const c = cat.clothing[i.cloth];
  state.worn.push({ v: 0, ...(c.decals?.length && { decal: c.decals[0] }), ...twin, id: i.id });
}

const gunWith = id => held().find(h => h.mods?.includes(id)),
  guns = () => held().filter(h => byId(h.id).mods);
const partPlace = e => (gunWith(e.id) ? 'gun' : held().some(h => h.id === e.id) ? 'off' : whyNot(e, 'gun') ? 'off' : 'gun');
function dropPart(e) {
  for (const h of held()) if (h.mods) h.mods = h.mods.filter(m => m !== e.id);
  for (const h of ['left', 'right']) if (state.hands[h]?.id === e.id) state.hands[h] = null;
}
function whyNot(e, at) {
  if (at === 'off') return '';
  const l = guns();
  if (!l.length) return 'No gun in hand';
  if (l.some(h => byId(h.id).mods[e.id])) return '';
  return cat.items.some(i => i.mods?.[e.id]) ? `Doesn't fit the ${byId(l[0].id).name}` : 'The game has no model of it on a gun';
}
function putPart(e, at) {
  if (whyNot(e, at)) return;
  dropPart(e);
  if (at === 'off') {
    const gun = h => byId(state.hands[h]?.id)?.mods;
    state.hands[gun('left') && !gun('right') ? 'right' : 'left'] = { id: e.id, v: 0 };
  } else {
    const g = guns().find(h => byId(h.id).mods[e.id]);
    g.mods = [...(g.mods || []).filter(m => byId(m).slot !== e.slot), e.id];
  }
}
function paintPart(e) {
  const now = partPlace(e),
    row = (at, text) => {
      const no = whyNot(e, at),
        box = el('input', { type: 'radio', name: 'part', checked: now === at, disabled: !!no && now !== at });
      box.onclick = () => {
        if (isOn(e) && partPlace(e) === at) return;
        putPart(e, at);
        refresh();
        repaint(['input[name=part]', at === 'gun' ? 0 : 1]);
      };
      const g = at === 'gun' && !no && guns().find(h => byId(h.id).mods[e.id]);
      return el(
        'label',
        { className: box.disabled ? 'off' : '' },
        box,
        el('span', { textContent: text }),
        no || g ? el('small', { textContent: no || byId(g.id).name }) : '',
      );
    };
  $('#places').ariaLabel = `Options: ${e.name}`;
  $('#places').replaceChildren(
    el('b', { textContent: e.title || e.name }),
    row('gun', 'On active weapon'),
    row('off', 'In offhand'),
  );
}
function toggle(e) {
  if (e.kind) {
    state[e.kind] = state[e.kind] === e.st.id ? '' : e.st.id;
    return refresh();
  }
  if (e.id === BARE) {
    state.hands = { left: null, right: null };
    return refresh();
  }
  if ((e.places || e.parts) && isOn(e)) {
    state.worn = state.worn.filter(w => !(e.places || e.parts).some(([id]) => id === w.id));
    return refresh();
  }
  if (e.slot) {
    if (isOn(e)) dropPart(e);
    else putPart(e, partPlace(e));
    return refresh();
  }
  if (!has3D(e)) return toast(`${e.name} is a flat 2D sprite in the game, so there is no 3D model to use.`);
  if (isOn(e)) {
    state.worn = state.worn.filter(w => w.id !== e.id);
    for (const h of ['left', 'right']) if (state.hands[h]?.id === e.id) state.hands[h] = null;
  } else if (e.cloth) wear(e);
  else if (e.read) {
    const r = byId(state.hands.right?.id);
    if (r?.two || r?.both) state.hands.right = null;
    state.hands[state.hands.left && !state.hands.right ? 'right' : 'left'] = { id: e.id, v: 0 };
  } else if (
    state.hands.right &&
    !state.hands.left &&
    !byId(state.hands.right.id).two &&
    !byId(state.hands.right.id).both &&
    !e.two &&
    !e.both
  )
    state.hands.left = { id: e.id, v: 0 };
  else {
    state.hands.right = { id: e.id, v: 0 };
    if (e.two || e.both) state.hands.left = null;
  }
  refresh();
}

const eyewear = i => i.loc === 'eyes' && (/Prescription|Cosmetic/.exec(i.title || i.name)?.[0] || 'Regular');
const BOOK = /^(.+) (I|II|III|IV|V): /,
  isMag = i => i.read && /^Magazine(:|$)/.test(i.title || i.name);
const family = i =>
    familyOf(i, x =>
      modelsOf(x)
        .map(m => cat.models[m]?.mesh)
        .join('+'),
    ),
  loose = i => !i.cloth && !i.weapon && !i.slot;
const GEM = / with (Ruby|Diamond|Sapphire|Emerald|Amber|Amethyst)( Stone)?$/;
const bookName = i => {
  const n = i.title || i.name;
  return (BOOK.exec(n)?.[1] || n.replace(/^Set of (.*) Books$/, '$1')).replace(/(making|smithing)$/, '\u00AD$1');
};
let skinSets;
const baseName = i => {
  const f = family(i);
  if (f) return f.name;
  const n = (i.title || i.name).split(' - ')[0].replace(/ \(.*/, '');
  if (i.cat === 'Skill Book') return i.read ? bookName(i).replace('\u00AD', '') + ' Book' : 'Set of Books';
  if (isMag(i)) return 'Magazine';
  if (/finger$/.test(i.loc)) return n;
  if (!i.places && GEM.test(n)) return n.replace(GEM, '');
  if (i.loc === 'eyes') return n.replace(/(Prescription|Cosmetic) /, '');
  return i.places ? n.replace(/^(Gold|Silver|Signet|Hide|Tarp|Prescription|Cosmetic) /, '').replace(/ with \w+$/, '') : n;
};
const skinSet = i => {
  if (!skinSets) {
    skinSets = new Map();
    const sets = {},
      shape = c => {
        const d = cat.clothing[c];
        return d ? [d.m, d.f, d.bone].join() : '';
      },
      skin = c => {
        const d = cat.clothing[c];
        return d && [d.tex, d.tint, d.decals, d.off];
      };
    const place = x => x.loc + '|' + baseName(x),
      gems = new Set(cat.items.filter(x => !x.places && !/finger$/.test(x.loc) && GEM.test(x.title || x.name)).map(place));
    for (const x of cat.items)
      if (!x.rep && x.loc !== 'zeddmg' && !HARM[x.cat] && !x.slot && has3D(x))
        (sets[
          family(x)
            ? 'family|' + (x.cloth ? x.loc : '') + '|' + baseName(x)
            : loose(x)
              ? 'loose|' + baseName(x)
              : [
                  x.loc,
                  gems.has(place(x))
                    ? 'gems'
                    : x.cloth
                      ? shape(x.cloth)
                      : modelsOf(x)
                          .map(m => cat.models[m]?.mesh)
                          .join() + shape(x.hr || x.hl),
                  x.anim,
                  baseName(x),
                ].join('|')
        ] ??= []).push(x);
    for (const all of Object.values(sets))
      if (all.length > 1 || openable(all[0])) {
        const looks = new Map();
        for (const x of all) {
          const k = JSON.stringify([
            x.cloth ? skin(x.cloth) : [modelsOf(x).map(m => cat.models[m]?.tex), skin(x.hr || x.hl), x.color, x.icons],
            x.places?.length,
            eyewear(x),
            x.read ? x.id : x.title || x.name,
          ]);
          looks.has(k) ? looks.get(k).push(x) : looks.set(k, [x]);
        }
        if (looks.size < 2 && all.some(x => x.slot || x.mods)) continue;
        const g = { name: baseName(all[0]), all, looks: [...looks.values()] };
        all.forEach(x => skinSets.set(x.id, g));
        g.spots = spotsOf(g);
        const own = g.looks.map(([x]) =>
            family(x)
              ? family(x).label
              : gems.has(place(x))
                ? GEM.exec(x.title || x.name)?.[1] || 'Plain'
                : x.cat === 'Skill Book'
                  ? x.read
                    ? 'Volume ' + BOOK.exec(x.title || x.name)[2]
                    : bookName(x)
                  : isMag(x)
                    ? (x.title || x.name).replace(/^Magazine:? ?/, '')
                    : eyewear(x) ||
                      (x.title || x.name)
                        .replace(g.name, '')
                        .replace(/ {2,}/g, ' ')
                        .trim()
                        .replace(/^- /, '')
                        .replace(/^\((.*)\)$/, '$1'),
          ),
          words = g.looks.map(([x]) =>
            x.id
              .replace(/^\w+\./, '')
              .replace(/(TINT|TEXTURE|DECAL)/g, '_')
              .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
              .split(/[ _]+/)
              .filter(Boolean),
          ),
          shared = words[0].filter(w => words.every(o => o.includes(w)));
        g.labels = own
          .map((o, n) => {
            if (o && (own.indexOf(o) === own.lastIndexOf(o) || isMag(g.looks[n][0]))) return o;
            const named = g.name.toLowerCase().split(' '),
              w = words[n]
                .filter(
                  x =>
                    !shared.includes(x) &&
                    !named.some(k => k === x.toLowerCase() || k + 's' === x.toLowerCase() || k === x.toLowerCase() + 's'),
                )
                .join(' ')
                .toLowerCase();
            return w ? w[0].toUpperCase() + w.slice(1) : o || 'Plain';
          })
          .map((l, n, a) => {
            const before = a.slice(0, n).filter(o => o === l).length;
            return before ? `${l} ${before + 1}` : l;
          });
      }
  }
  return skinSets.get(i.id);
};

function spotsOf(g) {
  if (g.looks.length < 2 && !openable(g.all[0])) return null;
  const [first] = g.all,
    set = i => g.all.includes(byId(i.rep || i.id));
  if (!first.cloth)
    return g.all.some(i => i.cloth || i.two || i.both || i.slot || !has3D(i))
      ? null
      : ['right', 'left'].map(h => ({
          hand: h,
          label: h === 'right' ? 'Right hand' : 'Left hand',
          at: () => {
            const i = byId(state.hands[h]?.id);
            return i && set(i) ? state.hands[h] : null;
          },
          on: () => {
            const i = byId(state.hands[h]?.id);
            return i && set(i) ? i : null;
          },
          put: i => {
            const r = byId(state.hands.right?.id);
            if (i && h === 'left' && r && (r.two || r.both)) state.hands.right = null;
            const had = state.hands[h];
            state.hands[h] = i && (had && set(byId(had.id)) ? swapped(had, i) : { id: i.id, v: 0 });
          },
        }));
  const labels = [...new Set(g.all.flatMap(i => (i.places || []).map(p => p[1])))],
    ids = first.places?.map(p => p[0]) || [];
  if (
    labels.length < 2 ||
    labels.length > 6 ||
    g.all.some(i => i.places?.length !== labels.length) ||
    ids.every((a, x) =>
      ids.every(
        (b, y) => x === y || (conflicts(byId(a).loc, byId(b).loc) && !(sideOf(a) && sideOf(b) && sideOf(a) !== sideOf(b))),
      ),
    )
  )
    return null;
  return labels.map(label => {
    const at = () => state.worn.find(w => placeOf(w.id) === label && set(byId(w.id)));
    return {
      label,
      at,
      on: () => {
        const w = at();
        return w ? byId(byId(w.id).rep || w.id) : null;
      },
      put: i => {
        const w = at();
        if (i && w) state.worn = state.worn.map(x => (x === w ? swapped(w, i) : x));
        else if (i) wear(byId(i.places.find(p => p[1] === label)[0]));
        else state.worn = state.worn.filter(x => x !== w);
      },
    };
  });
}
const picked = new Map();
let hits = new Map();
const collapse = l => {
  if (settings.split || gunFor) return l;
  const out = [];
  hits = new Map();
  for (const i of l) {
    const g = !i.kind && skinSet(i);
    if (!g) out.push(i);
    else if (hits.has(g)) hits.get(g).push(i);
    else {
      hits.set(g, [i]);
      out.push(i);
    }
  }
  return out;
};
const alone = new Map(),
  solo = i => {
    if (!openable(i)) return null;
    if (!alone.has(i.id)) {
      const g = { name: i.title || i.name, all: [i], looks: [[i]], labels: [''] };
      g.spots = spotsOf(g);
      alone.set(i.id, g);
    }
    return alone.get(i.id);
  };
const setOf = i => (gunFor || i.kind ? null : settings.split ? solo(i) : skinSet(i));
const front = g => {
  const h = hits.get(g) || g.all,
    p = picked.get(g);
  return h.find(isOn) || (h.includes(p) && p) || h[0];
};
const repOf = id => byId(byId(id).rep || id);
function swapped(w, to) {
  const c = cat.clothing[to.cloth],
    id = to.places ? (to.places.find(p => p[1] === placeOf(w.id)) || to.places[0])[0] : to.id,
    mods = w.mods?.filter(m => to.mods?.[m]),
    v = Math.max(c?.tex.length || 0, modelsOf(to).length);
  return {
    id,
    v: v > w.v ? w.v : 0,
    ...(typeof w.open === 'boolean' && openable(to) && { open: w.open }),
    ...(c?.tint && w.tint && { tint: w.tint }),
    ...(c?.decals?.length && { decal: c.decals.includes(w.decal) ? w.decal : c.decals[0] }),
    ...(mods?.length && { mods }),
    ...(w.rig && { rig: w.rig }),
    ...(w.art && !settings.mod && { art: w.art }),
  };
}
const entryAt = row => (row === 'left' || row === 'right' ? state.hands[row] : state.worn.find(w => w.id === row));
const fitHands = to => {
  if (!(to.two || to.both)) return;
  const w = ['right', 'left'].map(h => state.hands[h]).find(w => w?.id === to.id);
  if (w) state.hands = { right: w, left: null };
};
function replaceAt(row, w) {
  if (row === 'left' || row === 'right') {
    state.hands[row] = w;
    fitHands(byId(w.id));
  } else {
    state.worn = state.worn.map(x => (x.id === row ? w : x));
    if (menuFor?.row === row) menuFor.row = w.id;
  }
}
function reskin(g, to) {
  const from = g.all.find(isOn);
  if (!dry) picked.set(g, to);
  if (from === to) return;
  if (!from) return toggle(to);
  for (const h of ['left', 'right']) if (state.hands[h]?.id === from.id) state.hands[h] = swapped(state.hands[h], to);
  fitHands(to);
  state.worn = state.worn
    .map(w => (repOf(w.id) === from ? swapped(w, to) : w))
    .filter((w, n, l) => l.findIndex(o => o.id === w.id) === n);
}
function toggleSet(g) {
  const on = g.spots.filter(s => s.on());
  if (!on.length) return toggle(front(g));
  picked.set(g, on[0].on());
  on.forEach(s => s.put(null));
  refresh();
}

const menuSet = () =>
  menuFor.row ? skinSet(repOf(menuFor.row in state.hands ? state.hands[menuFor.row].id : menuFor.row)) : setOf(menuFor.e);
const spotNow = g => (!menuFor.row && g?.spots?.[menuFor.spot]) || null;
const menuItem = g => {
  const w = menuFor.row && entryAt(menuFor.row),
    s = spotNow(g);
  return w ? repOf(w.id) : s ? s.on() || front(g) : g ? front(g) : menuFor.e;
};
function targets(g) {
  if (menuFor.row) return [entryAt(menuFor.row)].filter(Boolean);
  const s = spotNow(g);
  if (s) return [s.at()].filter(Boolean);
  const e = menuItem(g);
  return [...state.worn, ...held()].filter(w => repOf(w.id) === e);
}
function change(f) {
  const g = menuSet();
  if (!targets(g).length) {
    const s = spotNow(g);
    if (s) s.put(front(g));
    else {
      const e = menuItem(g);
      if (e.cloth) wear(e);
      else toggle(e);
    }
  }
  targets(g).forEach(f);
}
function anchor() {
  const at = [MATCH, OUTFITS, SETTINGS, HAIR, SKIN, SAVES, EXPORT].includes(menuFor.e)
    ? menuFor.btn
    : menuFor.row
      ? $(`#equipped [data-row="${menuFor.row}"]`)
      : live
          .get(
            setOf(menuFor.e)
              ? 'set' + front(setOf(menuFor.e)).id
              : (sections() && settings.sort === 'id' ? 'id' : '') + menuFor.e.id,
          )
          ?.querySelector('.more');
  if (at) {
    menuFor.btn = at;
    at.ariaExpanded = 'true';
  }
}
function repaint(focus) {
  if (!menuFor) return;
  const y = $('#places').scrollTop;
  anchor();
  paintPlaces();
  $('#places').scrollTop = y;
  const f = focus && $('#places').querySelectorAll(focus[0]);
  if (f?.length) f[Math.min(focus[1], f.length - 1)].focus({ preventScroll: true });
}
function choices(label, list) {
  const box = el('div', { className: 'skins' });
  box.role = 'group';
  box.ariaLabel = label;
  box.onpointerleave = () => preview(null);
  box.append(
    ...list.map((o, n) => {
      const b = el('button', { ariaPressed: String(!!o.on), title: o.label }, o.pic, el('span', { textContent: o.label }));
      b.onclick = () => {
        if (o.on && !o.off) return;
        (o.on ? o.off : o.pick)();
        refresh();
        repaint(['.skins button', n]);
      };
      b.onpointerenter = e => {
        if (e.pointerType === 'mouse' && !onClicked(e)) preview(o.on ? null : o.pick);
      };
      return b;
    }),
  );
  return box;
}
const bar = (label, names, on, pick, cls) => {
  const box = el('div', { className: cls });
  box.role = 'tablist';
  box.ariaLabel = label;
  box.append(
    ...names.map((n, k) => {
      const b = el('button', { ariaSelected: String(k === on) }, ...[n].flat());
      b.role = 'tab';
      b.onclick = () => {
        preview(null);
        pick(k);
        repaint([`.${cls} button`, k]);
      };
      return b;
    }),
  );
  return box;
};
function spotTabs(g) {
  menuFor.spot ??= Math.max(
    0,
    g.spots.findIndex(s => s.on()),
  );
  const box = bar(
    'Where',
    g.spots.map(s => {
      const i = s.on();
      return [...(i ? [icon(i, s.at())] : []), el('span', { textContent: s.label })];
    }),
    menuFor.spot,
    n => (menuFor.spot = n),
    'spots',
  );
  if (g.spots.length === 3) box.style.gridTemplateColumns = 'repeat(3,1fr)';
  return box;
}
function lookChoices(g) {
  const s = spotNow(g),
    cur = menuFor.row ? menuItem(g) : s ? s.on() : front(g),
    worn = targets(g).length > 0;
  return choices(
    'Texture',
    g.looks.map((all, n) => {
      const found = all.filter(i => hits.get(g)?.includes(i)),
        same = found.length ? found : all;
      return {
        label: g.labels[n],
        pic:
          g.looks.some((o, k) => k !== n && o[0].icons?.[0] === same[0].icons?.[0]) && same[0].cloth
            ? styleThumb(same[0], 0)
            : icon(same[0]),
        on: all.includes(cur) && (worn || !s),
        ...(s && { off: () => s.put(null) }),
        ...(!s && !menuFor.row && !worn && all.includes(cur) && { off: () => reskin(g, same[0]) }),
        pick: () => {
          if (menuFor.row) replaceAt(menuFor.row, swapped(entryAt(menuFor.row), same[0]));
          else if (s) {
            s.put(same[0]);
            if (!dry) picked.set(g, same[0]);
          } else reskin(g, same[0]);
        },
      };
    }),
  );
}
const styleCount = e =>
  e.cloth ? cat.clothing[e.cloth].tex.length : Math.max(modelsOf(e).length, cat.clothing[e.hr || e.hl]?.tex.length || 0);
const handNow = g => (menuFor.row in state.hands ? menuFor.row : spotNow(g)?.hand);
function openBar(g, e) {
  const w = targets(g)[0],
    h = handNow(g);
  return bar(
    'Open or closed',
    ['Open', 'Closed'],
    w ? +!isOpen(e, w, h) : -1,
    n => {
      change(w => {
        w.open = !n;
      });
      refresh();
    },
    'opens',
  );
}
const printName = d => {
  const n = d
    .replace(/^T-?Shirt_?/i, '')
    .replace(/DECAL$/, '')
    .replace(/^(Buisness|Culture|Sport)_/, '')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/_/g, ' ');
  return n[0].toUpperCase() + n.slice(1);
};
const ownTexture = w => settings.mod && artImage(w?.art?.all?.id);
let dropTo = null;
function imagePage(g) {
  const e = menuItem(g),
    first = targets(g)[0],
    own = first?.art && Object.values(first.art).some(a => artImage(a.id)),
    c = cat.clothing[e.cloth],
    sel = first || { v: 0, decal: c?.decals?.[0] },
    name = `${e.title || e.name} texture`.replace(/[^\w-]+/g, '_');
  const down = el('button', { textContent: 'Download texture' }),
    up = el('button', { textContent: 'Upload texture' }),
    file = el('input', { type: 'file', accept: 'image/*', hidden: true }),
    zone = el('div', { className: 'drop' }, down, up, file, el('p', { textContent: 'or drop an image here' }));
  down.onclick = async () => {
    try {
      const t = await textureOf(e, sel, state);
      if (!t) return toast('This item has no texture of its own in the game.');
      t.toBlob(b => downloadBlob(b, name + '.png'), 'image/png');
    } catch (x) {
      toast('Download failed: ' + x.message);
    }
  };
  up.onclick = () => file.click();
  file.onchange = () => dropTo?.(file.files[0]);
  dropTo = async f => {
    if (!f) return;
    const at = menuFor;
    try {
      const { id, saved } = await addArt(f);
      if (menuFor !== at) return;
      change(w => {
        w.art = { all: { id } };
      });
      refresh();
      repaint(['.drop button', 1]);
      if (!saved) toast('This browser would not store the image, so it will be gone after you close the page.');
    } catch (x) {
      toast(x.message);
    }
  };
  const reset = el('button', { textContent: 'Remove your texture' });
  reset.onclick = () => {
    targets(g).forEach(w => delete w.art);
    refresh();
    repaint(['.drop button', 1]);
  };
  return [
    zone,
    el('p', {
      className: 'hint',
      textContent: 'Download the texture, paint over it, then upload it back. It covers the whole item.',
    }),
    ...(own ? [el('div', { className: 'acts' }, reset)] : []),
  ];
}
const hasFile = e => [...(e.dataTransfer?.types || [])].includes('Files'),
  over = on => $('.drop')?.classList.toggle('on', on);
document.addEventListener('dragover', e => {
  if (!hasFile(e)) return;
  e.preventDefault();
  const ok = menuFor && dropTo && $('.drop');
  e.dataTransfer.dropEffect = ok || e.dataTransfer.items[0]?.type === 'application/json' ? 'copy' : 'none';
  if (ok) over(true);
});
document.addEventListener('dragleave', e => {
  if (!e.relatedTarget) over(false);
});
document.addEventListener('drop', e => {
  if (!hasFile(e)) return;
  e.preventDefault();
  over(false);
  const f = e.dataTransfer.files[0];
  if (/\.json$/i.test(f?.name)) return openFile(f);
  if (menuFor && $('.drop')) dropTo?.(e.dataTransfer.files[0]);
});
function placeList(e) {
  const ids = e.places.map(p => p[0]),
    one = oneAtATime(e);
  return e.places.map(([id, label]) => {
    const i = byId(id),
      box = el('input', { type: one ? 'radio' : 'checkbox', name: 'place', checked: state.worn.some(w => w.id === id) }),
      other = state.worn.find(w => !ids.includes(w.id) && clash(w.id, id));
    box.onchange = () => {
      if (box.checked) wear(i);
      else state.worn = state.worn.filter(w => w.id !== id);
      if (menuFor.row && box.checked) menuFor.row = id;
      refresh();
      repaint(['input[name=place]', ids.indexOf(id)]);
    };
    return el(
      'label',
      {},
      box,
      el('span', { textContent: label }),
      other ? el('small', { textContent: `replaces ${repOf(other.id).title || byId(other.id).name}` }) : '',
    );
  });
}
const oneAtATime = e => {
  const ids = e.places.map(p => p[0]);
  return ids.every((a, x) => ids.every((b, y) => x === y || clash(a, b)));
};
function paintPicker() {
  if (menuFor.e?.slot && !menuFor.row) return paintPart(menuFor.e);
  const g = menuSet(),
    tabs = !menuFor.row && g?.spots ? [spotTabs(g)] : [],
    e = menuItem(g),
    c = cat.clothing[e.cloth],
    n = styleCount(e),
    looks = g?.looks.length > 1,
    first = targets(g)[0],
    places = e.places && !tabs.length && (!menuFor.row || oneAtATime(e));
  const pages = {
      ...((looks || places) && { looks: looks ? 'Looks' : 'Where' }),
      ...(n > 1 && { styles: 'Styles' }),
      ...(c?.decals?.length > 1 && { prints: 'Prints' }),
      ...(settings.mod && { images: 'Your images' }),
    },
    keys = e.parts ? ['parts'] : Object.keys(pages);
  if (!keys.includes(menuFor.page)) menuFor.page = keys[0];
  const none = () => [
      el('p', {
        className: 'hint',
        textContent: 'The game has only one look for this item. To use your own texture, turn on "Mod controls" in Settings.',
      }),
    ],
    both = openable(e) && handNow(g),
    body =
      {
        looks: () => [...(looks ? [lookChoices(g)] : []), ...(places ? placeList(e) : [])],
        images: () => imagePage(g),
        parts: () => [
          choices(
            'Where',
            e.parts.map(([id, label]) => ({
              label,
              pic: styleThumb(byId(id), 0),
              on: state.worn.some(w => w.id === id),
              pick: () => wear(byId(id)),
              off: () => {
                state.worn = state.worn.filter(w => w.id !== id);
              },
            })),
          ),
          el('p', { className: 'hint', textContent: 'Pick as many as you like.' }),
        ],
        styles: () => [
          choices(
            'Style',
            Array.from({ length: n }, (_, v) => ({
              label: `Style ${v + 1}`,
              pic: e.icons?.length === n ? icon(e, { v }) : styleThumb(e, v),
              on: first && !ownTexture(first) && (first.v || 0) % n === v,
              pick: () =>
                change(w => {
                  w.v = v;
                  if (settings.mod) delete w.art;
                }),
            })),
          ),
        ],
        prints: () => [
          choices(
            'Print',
            c.decals.map(d => ({
              label: printName(d),
              pic: el('span', { className: 'ic pic' }, el('img', { src: asset('tex/' + cat.decals[d]?.[0]), alt: '' })),
              on: first?.decal === d && !ownTexture(first),
              pick: () =>
                change(w => {
                  w.decal = d;
                  if (settings.mod) delete w.art;
                }),
            })),
          ),
        ],
      }[menuFor.page]?.() || (both ? [] : none());
  const title = menuFor.row ? e.title || e.name : g ? g.name : e.title || e.name;
  $('#places').ariaLabel = `Options: ${title}`;
  $('#places').replaceChildren(
    el('b', { textContent: title }),
    ...tabs,
    ...(both ? [openBar(g, e)] : []),
    ...(keys.length > 1
      ? [
          bar(
            'Options',
            keys.map(k => pages[k]),
            keys.indexOf(menuFor.page),
            k => (menuFor.page = keys[k]),
            'pages',
          ),
        ]
      : []),
    ...body,
  );
}
const styleThumb = (e, v) => {
  const d = el('span', { className: 'ic' });
  d.ariaHidden = 'true';
  thumb(e, v)
    .then(c => c && d.append(copy(c)))
    .catch(() => {});
  return d;
};

const CAMO = [
  [
    'Woodland green',
    /camogreen|(alicepack|beltsus|schoolbag|hikingbag|hydrationbackpack|cowboy|riflecasecloth)_camo\b|(alicepack|beltsus|schoolbag|hikingbag|hydrationbackpack|cowboy|riflecasecloth)_camo\.|baseballcapcamo/,
  ],
  ['New desert', /dcu/],
  ['Desert', /camodesert|(bonniehat|alicepack)_desert/],
  ['Urban', /camourban/],
  ['Olive drab', /olivedrab/],
  ['Milius', /reddawn/],
  ['Tiger stripe', /tigerstripe/],
  ['Hunting', /camo_?tree|huntingvest_camo/],
];
const camoStyle = (i, re) => cat.clothing[i.cloth]?.tex.findIndex(t => re.test(t)) ?? -1,
  cut = c => {
    const d = cat.clothing[c];
    return [d.m, d.f, d.bone, d.m || d.f ? '' : [...d.off].sort()].join();
  };
function inCamo(w, re) {
  const i = repOf(w.id);
  if (!i.cloth) return null;
  const c = cat.clothing[i.cloth];
  if (re.test(c.tex[(w.v || 0) % c.tex.length] || '')) return w;
  const own = camoStyle(i, re);
  if (own >= 0) return { ...(settings.mod ? plain(w) : w), v: own };
  const g = skinSet(i),
    o =
      (g?.all || []).find(x => camoStyle(x, re) >= 0) ||
      cat.items.find(x => x.cloth && !x.rep && x.loc === i.loc && camoStyle(x, re) >= 0 && cut(x.cloth) === cut(i.cloth));
  return o ? { ...swapped(w, o), v: camoStyle(o, re) } : null;
}
const rolls = {};
function putOn(name) {
  const st = state,
    bare = st.worn.filter(w => onBody(byId(w.id)));
  rolls[name] ??= Math.random();
  st.worn = bare;
  for (const w of dress(cat, st.sex, name, rolls[name])) {
    wear(byId(w.id));
    const now = st.worn.find(o => o.id === w.id);
    if (now) Object.assign(now, w);
  }
}
function paintOutfits() {
  const box = $('#places'),
    find = el('input', { type: 'search', placeholder: 'Search outfits', ariaLabel: 'Search outfits', autocomplete: 'off' }),
    names = outfitNames(cat, state.sex),
    rows = el('div', { className: 'outfits' });
  rows.onpointerleave = () => preview(null);
  const fill = () => {
    const words = find.value.toLowerCase().split(/\s+/);
    const l = names.filter(([, label]) => words.every(w => label.toLowerCase().includes(w)));
    rows.replaceChildren(
      ...l.map(([name, label]) => {
        const b = el('button', { textContent: label });
        b.onpointerenter = p => p.pointerType === 'mouse' && preview(() => putOn(name));
        b.onclick = () => {
          putOn(name);
          delete rolls[name];
          refresh();
        };
        return b;
      }),
      l.length ? '' : el('p', { className: 'hint', textContent: 'No outfit matches that.' }),
    );
  };
  fill();
  find.oninput = fill;
  box.ariaLabel = 'Outfits';
  box.replaceChildren(
    el('b', { textContent: 'Outfits' }),
    find,
    rows,
    el('p', { className: 'hint', textContent: 'From the game. Click one again for another mix of the same outfit.' }),
  );
}
function paintMatch() {
  const tinted = () => state.worn.filter(w => cat.clothing[byId(w.id).cloth].tint),
    box = $('#places');
  box.ariaLabel = 'Match outfit';
  const camos = CAMO.map(([label, re]) => {
    const fit = state.worn.map(w => inCamo(w, re)),
      n = fit.filter(Boolean).length,
      sample =
        cat.items.find(i => i.loc === 'jacket' && camoStyle(i, re) >= 0) || cat.items.find(i => i.cloth && camoStyle(i, re) >= 0);
    return (
      n && {
        label: `${label} (${n})`,
        pic: icon(sample),
        on: fit.every((f, k) => !f || f === state.worn[k]),
        pick: () => {
          state.worn = state.worn.map(w => inCamo(w, re) || w);
        },
      }
    );
  }).filter(Boolean);
  const color = el('input', { type: 'color', value: tinted()[0]?.tint || '#ffffff', ariaLabel: 'Colour for the outfit' }),
    paint = () => tinted().forEach(w => (w.tint = color.value));
  color.oninput = () => preview(paint);
  color.onchange = () => {
    paint();
    refresh();
  };
  box.replaceChildren(
    el('b', { textContent: 'Match outfit' }),
    ...(camos.length ? [choices('Camo', camos)] : []),
    ...(tinted().length
      ? [
          el(
            'label',
            {},
            color,
            el('span', { textContent: 'One colour' }),
            el('small', { textContent: `${tinted().length} ${tinted().length === 1 ? 'item' : 'items'}` }),
          ),
        ]
      : []),
    el('p', {
      className: 'hint',
      textContent:
        camos.length || tinted().length
          ? 'The number is how many worn items come in it. The rest stay as they are.'
          : 'Nothing worn comes in a camo or can be coloured. Try a shirt, pants or a hat.',
    }),
  );
}

const SETTINGS = {},
  MATCH = {},
  HAIR = {},
  SKIN = {},
  SAVES = {},
  EXPORT = {},
  RIG = {},
  OUTFITS = {},
  settings = {
    feet: false,
    grip: true,
    joined: true,
    handles: true,
    floor: true,
    flat: false,
    split: false,
    real: false,
    mod: null,
    hover: true,
    hoverSet: false,
    sort: 'type',
    pack: 'whole',
    back: 'none',
    backColor: '#7a8a70',
    frame: 'crop',
    size: '2048',
    type: 'glb',
    anims: 'all',
    poses: 'one',
    objPose: 'rest',
  };
try {
  const kept = JSON.parse(localStorage.getItem('pz-settings')) || {};
  Object.assign(settings, kept);
  if (!kept.hoverSet) settings.hover = true;
  if (kept.skins === false) settings.split = true;
  delete settings.skins;
  delete settings.tryOn;
} catch {}
const usable = i => has3D(i) || i.id === BARE;
let menuFor = null;
const placeOf = id => {
  const i = byId(id);
  return byId(i.rep || id).places?.find(p => p[0] === id)?.[1];
};
function closePlaces(focus) {
  if (!menuFor) return;
  preview(null);
  $('#places').hidden = true;
  focusOn(false);
  menuFor.btn.ariaExpanded = 'false';
  if (focus) menuFor.btn.focus();
  menuFor = null;
}
function focusOn(on) {
  const b = $('#places');
  $('#shade').hidden = !on;
  $('main').inert = on;
  b.classList.toggle('modal', on);
  if (on) {
    b.setAttribute('role', 'dialog');
    b.setAttribute('aria-modal', 'true');
    b.style.left = b.style.top = '';
  } else {
    b.setAttribute('role', 'group');
    b.removeAttribute('aria-modal');
  }
}
function openPlaces(e, btn, row) {
  const again = menuFor?.btn === btn;
  closePlaces();
  if (again) return;
  menuFor = { e, btn, row };
  btn.ariaExpanded = 'true';
  paintPlaces();
  const b = $('#places'),
    r = btn.getBoundingClientRect();
  b.hidden = false;
  if (e === EXPORT) {
    focusOn(true);
    return b.querySelector('select').focus();
  }
  const w = b.offsetWidth,
    h = b.offsetHeight;
  if (e === RIG) {
    b.style.left = Math.min(r.left, innerWidth - w - 8) + 'px';
    b.style.top = Math.max(8, r.top - h - 4) + 'px';
    return b.querySelector('button:enabled,input:enabled')?.focus();
  }
  b.style.left = Math.min(Math.max($('#scroll').getBoundingClientRect().left + 8, r.right - w), innerWidth - w - 8) + 'px';
  b.style.top =
    Math.max(
      8,
      r.right < b.offsetLeft
        ? Math.min(r.top, innerHeight - Math.max(h, innerHeight * 0.6) - 8)
        : r.bottom + h + 12 > innerHeight
          ? r.top - h - 4
          : r.bottom + 4,
    ) + 'px';
  (b.querySelector('[aria-pressed=true],input:checked') || b.querySelector('button,input'))?.focus();
}
function paintColors(title, colors, on, now, pick, custom) {
  const color = el('input', { type: 'color', value: now }),
    own = settings.real
      ? el('p', { className: 'hint', textContent: `To pick a custom colour, turn off "${MODES.real}" in Settings.` })
      : el('label', { className: on < 0 ? 'custom on' : 'custom' }, color, el('span', { textContent: 'Custom colour' }));
  color.oninput = () => preview(() => custom(color.value));
  color.onchange = () => {
    custom(color.value);
    refresh();
    repaint(['.custom input', 0]);
  };
  $('#places').ariaLabel = title;
  $('#places').replaceChildren(
    el('b', { textContent: title }),
    choices(
      title,
      colors.map((h, n) => {
        const pic = el('span', { className: 'ic pic' });
        pic.style.background = h;
        return { label: `Colour ${n + 1}`, pic, on: n === on, pick: () => pick(n) };
      }),
    ),
    own,
  );
}
function paintPlaces() {
  if (menuFor.e === SETTINGS) {
    const row = (key, text, note) => {
      const box = el('input', { type: 'checkbox', checked: !!settings[key] });
      box.onchange = () => {
        const at = menuFor.btn;
        if (MODES[key]) setMode(key, box.checked);
        else {
          settings[key] = box.checked;
          if (key === 'hover') settings.hoverSet = true;
          saveSettings();
          if (key !== 'hover') filter(true);
        }
        closePlaces();
        openPlaces(SETTINGS, at);
        $(`#places [data-key=${key}]`).focus();
      };
      box.dataset.key = key;
      return el('label', {}, box, el('span', { textContent: text }), note ? el('small', { textContent: note }) : '');
    };
    $('#places').ariaLabel = 'Settings';
    return $('#places').replaceChildren(
      el('b', { textContent: 'Settings' }),
      row('real', MODES.real),
      row('mod', MODES.mod, 'own textures, rig'),
      row('hover', 'Preview items on hover'),
      row('split', 'Ungroup reskin tiles'),
      row('flat', 'Show items without a 3D model', cat.items.filter(i => !usable(i)).length.toLocaleString()),
      el(
        'div',
        { className: 'more-settings' },
        el('button', { textContent: 'Show the guide', onclick: () => (closePlaces(), showGuide()) }),
        el('button', {
          textContent: 'Reset menus',
          title: 'Open the bottom and side menus at their normal sizes',
          onclick: () => (closePlaces(true), resetPanels()),
        }),
        el('button', {
          textContent: 'Export',
          className: 'primary',
          disabled: $('#export').disabled,
          onclick: () => (closePlaces(), openPlaces(EXPORT, $('#settings'))),
        }),
      ),
    );
  }
  if (menuFor.e === RIG) {
    $('#places').ariaLabel = menuFor.btn.textContent;
    return $('#places').replaceChildren(...tool.menu(menuFor.btn.dataset.menu));
  }
  if (menuFor.e === MATCH) return paintMatch();
  if (menuFor.e === OUTFITS) return paintOutfits();
  if (menuFor.e === SAVES) return paintSaves();
  if (menuFor.e === EXPORT) return paintExport();
  if (menuFor.e === HAIR) {
    const l = cat.hairColors.map(hex);
    return paintColors(
      'Hair colour',
      l,
      l.indexOf(hairNow()),
      hairNow(),
      n => {
        state.hairColor = l[n];
      },
      c => {
        state.hairColor = c;
      },
    );
  }
  if (menuFor.e === SKIN) {
    const key = skinKey();
    return paintColors(
      'Skin colour',
      skinColors(),
      customSkin() ? -1 : skinIndex(),
      skinNow(),
      n => {
        state[key] = n;
        state[key + 'Color'] = null;
      },
      c => {
        state[key + 'Color'] = c;
      },
    );
  }
  paintPicker();
}

function cleanPose(raw) {
  const out = { rig: tidyAll(raw.rig) },
    holds = a => Object.hasOwn(cat.holds, String(a).replace(/^mirror-/, '')),
    b = raw.base;
  if (b?.pose === 'Rest pose' || cat.poses.some(p => p.name === b?.pose))
    out.base = {
      pose: b.pose,
      arms: Object.fromEntries(Object.entries(b.arms || {}).filter(([k, v]) => ['left', 'right'].includes(k) && holds(v))),
    };
  return out;
}
function cleaned(raw) {
  const s = fresh(),
    num = (v, max, d) => (Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : d),
    int = (v, max, d) => Math.floor(num(v, max, d)),
    color = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  s.sex = raw.sex === 'f' ? 'f' : 'm';
  s.body = int(raw.body, 4, 0);
  s.skin = int(raw.skin, cat.skinColors.length - 1, 0);
  s.zskin = int(raw.zskin, 3, 0);
  s.blood = num(raw.blood, 1, 0);
  s.dirt = num(raw.dirt, 1, 0);
  s.splat = int(raw.splat, 1e9, 1);
  if (raw.hair === '' || cat.hair[s.sex].some(h => h.id === raw.hair)) s.hair = raw.hair;
  if (cat.beards.some(b => b.id === raw.beard)) s.beard = raw.beard;
  if (color(raw.hairColor) && raw.hairColor !== '#58351f') s.hairColor = raw.hairColor;
  for (const k of ['skinColor', 'zskinColor']) if (color(raw[k])) s[k] = raw[k];
  s.chestHair = raw.chestHair === true;
  for (const t of stubbles())
    if (
      raw[t.kind] === t.id ||
      (raw[t.kind] === true && t.sex === s.sex) ||
      (Array.isArray(raw.worn) && raw.worn.some(w => w?.id === 'Base.' + t.id))
    )
      s[t.kind] = t.id;
  if (raw.pose === 'Rest pose' || cat.poses.some(p => p.name === raw.pose)) s.pose = raw.pose;
  Object.assign(s, cleanPose(raw));
  if (s.pose !== 'Auto' || !Object.keys(s.rig).length) delete s.base;
  const one = w => {
    let i = byId(w?.id);
    if (!i) return null;
    let v = int(w.v, 999, 0);
    if (i.parts) {
      i = byId(i.parts[v % i.parts.length][0]);
      v = 0;
    }
    const out = { v, id: i.id },
      c = cat.clothing[i.cloth];
    if (typeof w.open === 'boolean' && openable(i)) out.open = w.open;
    const moved = tidy(w.rig);
    if (moved && !i.cloth) out.rig = moved;
    if (color(w.tint)) out.tint = w.tint;
    if (c?.decals?.length) out.decal = c.decals.includes(w.decal) ? w.decal : c.decals[0];
    if (i.mods && Array.isArray(w.mods)) {
      const mods = [...new Set(w.mods)].filter(m => Object.hasOwn(i.mods, m));
      if (mods.length) out.mods = mods;
    }
    const art = {};
    for (const k of ['front', 'back', 'left', 'right', 'top', 'all']) {
      const a = w.art?.[k];
      if (typeof a?.id === 'string' && a.id.length < 80)
        art[k] = { id: a.id, ...Object.fromEntries(['x', 'y', 's', 'r'].filter(n => Number.isFinite(a[n])).map(n => [n, a[n]])) };
    }
    if (Object.keys(art).length) out.art = art;
    return out;
  };
  s.worn = (Array.isArray(raw.worn) ? raw.worn : [])
    .map(one)
    .filter((w, n, l) => w && byId(w.id).cloth && !isStubble(byId(w.id)) && l.findIndex(o => o?.id === w.id) === n);
  for (const h of ['left', 'right']) {
    const w = one(raw.hands?.[h]);
    if (w && has3D(byId(w.id)) && !byId(w.id).cloth) s.hands[h] = w;
  }
  return s;
}
const SLOTS = 'pz-saves',
  slots = () => {
    try {
      const l = JSON.parse(localStorage.getItem(SLOTS));
      return Array.isArray(l) ? l : [];
    } catch {
      return [];
    }
  };
let title = '';
const keep = l => {
  try {
    localStorage.setItem(SLOTS, JSON.stringify(l));
    return true;
  } catch {
    toast('This browser has no room left for another character. Delete one, or save it to a file.');
    return false;
  }
};
const artIds = s => [
  ...new Set([...s.worn, s.hands.left, s.hands.right].flatMap(w => Object.values(w?.art || {}).map(a => a.id))),
];
function portrait() {
  const { width: w, height: h } = renderer.domElement,
    cam = new THREE.PerspectiveCamera(30, w / h, 0.01, 50),
    c = el('canvas', { width: 88, height: 88 }),
    k = Math.min(w, h);
  cam.position.set(0.35, 0.65, 2.3);
  cam.lookAt(0, 0.5, 0);
  if (w < h) {
    cam.fov = (2 * Math.atan((Math.tan(Math.PI / 12) * h) / w) * 180) / Math.PI;
    cam.updateProjectionMatrix();
  }
  const snap = () => renderer.render(scene, cam);
  tool ? tool.hide(snap) : snap();
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(renderer.domElement, (w - k) / 2, (h - k) / 2, k, k, 0, 0, 88, 88);
  draw();
  return c.toDataURL('image/webp', 0.8);
}
function wearCharacter(s, name) {
  const { sex } = state;
  state = s;
  title = name;
  closePlaces();
  if (inBody() && s.sex !== sex) refilter();
  refresh();
  toast(
    `Opened "${name}". Press ${UNDO} to go back.${!settings.mod && (artIds(s).length || Object.keys(s.rig).length || [s.hands.left, s.hands.right].some(w => w?.rig)) ? ` It has its own textures or rig pose: turn on "${MODES.mod}" in Settings to see them.` : ''}`,
  );
}
async function copyLink(name) {
  const st = real(state),
    link = location.href.split('#')[0] + '#c=' + (await pack({ name, state: st }));
  const left = artIds(st).length ? ' Your own images are not in it: save to a file to send those.' : '';
  try {
    await navigator.clipboard.writeText(link);
    toast('Link copied.' + left);
  } catch {
    prompt('Copy this link:', link);
  }
}
async function openLink() {
  const code = /^#c=(.+)/.exec(location.hash)?.[1];
  if (!code) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const d = await unpack(code),
      s = cleaned(d.state);
    for (const w of [...s.worn, s.hands.left, s.hands.right])
      if (w?.art && artIds({ worn: [w], hands: {} }).some(id => !artImage(id))) delete w.art;
    if (Object.keys(s.rig).length || [s.hands.left, s.hands.right].some(w => w?.rig)) {
      settings.mod = true;
      settings.real = false;
      saveSettings();
    }
    wearCharacter(s, String(d.name || 'Shared character').slice(0, 40));
  } catch {
    toast('That link is broken or incomplete.');
  }
}
async function saveSlot(name) {
  preview(null);
  await new Promise(r => setTimeout(r, 5));
  await showing;
  const l = slots(),
    n = l.findIndex(x => x.name === name),
    entry = { name, state, pic: portrait() };
  if (n < 0) l.unshift(entry);
  else l[n] = entry;
  if (!keep(l)) return;
  title = name;
  toast(n < 0 ? `Saved "${name}".` : `Replaced "${name}".`);
  if (menuFor?.e === SAVES) paintSaves();
}
function saveFile(name) {
  const images = artIds(state)
    .filter(artImage)
    .map(id => ({ id, data: artImage(id).toDataURL('image/png') }));
  downloadBlob(
    new Blob([JSON.stringify({ type: 'zomboid-character', version: 1, name, state, images })], { type: 'application/json' }),
    (name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Character') + '.json',
  );
}
async function openFile(f) {
  if (!f) return;
  try {
    let d = null;
    if (f.size < 1e8)
      try {
        d = JSON.parse(await f.text());
      } catch {}
    if (d?.type !== 'zomboid-character' || !d.state || typeof d.state !== 'object')
      throw new Error("That file isn't a character saved from this page.");
    const s = cleaned(d.state),
      used = artIds(s);
    let lost = false;
    for (const i of Array.isArray(d.images) ? d.images : [])
      if (used.includes(i?.id) && !artImage(i.id) && /^data:image\/png;base64,/.test(i.data))
        try {
          const { saved } = await addArt(await (await fetch(i.data)).blob(), i.id);
          lost ||= !saved;
        } catch {
          lost = true;
        }
    wearCharacter(s, String(d.name || 'Character').slice(0, 40));
    if (lost) toast('The character is open, but this browser could not keep all of its textures.');
  } catch (e) {
    toast(e.message);
  }
}
function paintSaves() {
  const box = $('#places'),
    l = slots(),
    name = el('input', {
      type: 'text',
      value: title,
      placeholder: 'Name this character',
      ariaLabel: 'Character name',
      maxLength: 40,
      autocomplete: 'off',
    }),
    go = el('button', { textContent: 'Save' }),
    file = el('input', { type: 'file', accept: '.json,application/json', hidden: true }),
    link = el('button', { textContent: 'Copy link' }),
    out = el('button', { textContent: 'Save to a file' }),
    open = el('button', { textContent: 'Open a file' });
  const check = () => {
    go.disabled = !name.value.trim();
    go.textContent = l.some(x => x.name === name.value.trim()) ? 'Replace' : 'Save';
  };
  check();
  name.oninput = check;
  name.onkeydown = e => {
    if (e.key === 'Enter' && !go.disabled) go.click();
  };
  go.onclick = () => saveSlot(name.value.trim());
  out.onclick = () => saveFile(name.value.trim() || 'Character');
  link.onclick = () => copyLink(name.value.trim() || 'Character');
  open.onclick = () => file.click();
  file.onchange = () => openFile(file.files[0]);
  const rows = l.map(x => {
    const pic = el('img', { alt: '' });
    if (/^data:image\//.test(x.pic)) pic.src = x.pic;
    const use = el('button', { title: `Open ${x.name}` }, pic, el('span', { textContent: x.name })),
      del = el('button', { textContent: 'x', title: 'Delete', ariaLabel: `Delete: ${x.name}` });
    use.onclick = () => wearCharacter(cleaned(x.state), x.name);
    del.onclick = () => {
      if (confirm(`Delete "${x.name}"? This can't be undone.`) && keep(slots().filter(o => o.name !== x.name))) {
        paintSaves();
        $('#places input')?.focus();
      }
    };
    return el('div', { className: 'saved' }, use, del);
  });
  box.ariaLabel = 'Characters';
  box.replaceChildren(
    el('b', { textContent: 'Characters' }),
    el('div', { className: 'saveas' }, name, go),
    ...rows,
    el('div', { className: 'acts' }, link, out, open, file),
    el('p', {
      className: 'hint',
      textContent: 'Saved characters stay in this browser. Save one to a file to back it up or move it to another computer.',
    }),
  );
}

function icon(e, sel) {
  const d = el('span', { className: 'ic' }),
    n = e.icons?.[(sel?.v || 0) % e.icons.length] ?? e.icons?.[0];
  d.ariaHidden = 'true';
  if (n >= 0) {
    const { cell, cols, rows } = cat.iconSheet;
    d.style.cssText = `background-image:url(${asset('icons.webp')});background-size:${cols * cell}px ${rows * cell}px;background-position:-${(n % cols) * cell}px -${Math.floor(n / cols) * cell}px`;
    if (e.color && !e.cloth) {
      const { backgroundImage: i, backgroundSize: z, backgroundPosition: p } = d.style;
      Object.assign(d.style, {
        backgroundColor: `rgb(${e.color.map(v => Math.round(v * 255))})`,
        backgroundBlendMode: 'multiply',
        maskImage: i,
        maskSize: z,
        maskPosition: p,
      });
    }
  } else
    thumb(e)
      .then(c => c && d.append(c.cloneNode ? copy(c) : c))
      .catch(() => {});
  return d;
}
const copy = c => {
  const n = el('canvas', { width: c.width, height: c.height });
  n.getContext('2d').drawImage(c, 0, 0);
  return n;
};
const thumbs = new Map();
let tr,
  chain = Promise.resolve();
function thumb(e, v = 0) {
  const k = v ? e.id + '#' + v : e.kind ? e.kind + state.sex + e.st.id + hairNow() : e.id;
  if (!thumbs.has(k)) thumbs.set(k, (chain = chain.catch(() => {}).then(() => makeThumb(e, v))));
  return thumbs.get(k);
}
async function makeThumb(e, v) {
  let o = null;
  if (e.st?.sex)
    o = (
      await buildCharacter({ ...fresh(), sex: e.st.sex, hair: '', hairColor: hairNow(), pose: 'Rest pose', [e.kind]: e.st.id })
    ).group;
  else if (e.kind) o = e.st.mesh && (await buildHair(e.st, hairNow()));
  else {
    const c = cat.clothing[e.cloth];
    if (c && !c.m && !c.f && c.tex[v]) return crop(await skinTexture(e, v));
    o = await buildItem(e, { v });
  }
  if (!o) return null;
  tr ??= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  tr.setSize(96, 96, false);
  const s = lights(new THREE.Scene());
  s.add(o);
  const b = new THREE.Box3().setFromObject(o, true);
  if (e.st?.sex) b.set(new THREE.Vector3(-0.06, b.max.y - 0.15, -0.06), new THREE.Vector3(0.06, b.max.y, 0.06));
  const r = b.getSize(new THREE.Vector3()).length() / 2,
    c = b.getCenter(new THREE.Vector3()),
    cam = new THREE.PerspectiveCamera(30, 1, 0.001, 100);
  cam.position.copy(c).add(new THREE.Vector3(0.5, 0.3, 1).normalize().multiplyScalar(r * 3.4));
  cam.lookAt(c);
  tr.render(s, cam);
  const out = copy(tr.domElement);
  dispose(o);
  return out;
}
function crop(img) {
  const k = img.width / 256,
    chest = img.getContext('2d').getImageData(128 * k, 112 * k, 1, 1).data[3] > 30;
  if (chest) {
    const o = el('canvas', { width: 96 * k, height: 96 * k });
    o.getContext('2d').drawImage(img, -80 * k, -72 * k);
    return o;
  }
  const c = el('canvas', { width: img.width, height: img.height }),
    x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let a = 1e9,
    b = 1e9,
    p = -1,
    q = -1;
  for (let i = 3, n = 0; i < d.length; i += 4, n++)
    if (d[i] > 30) {
      const u = n % c.width,
        v = (n / c.width) | 0;
      a = Math.min(a, u);
      p = Math.max(p, u);
      b = Math.min(b, v);
      q = Math.max(q, v);
    }
  if (p < 0) return null;
  const o = el('canvas', { width: p - a + 1, height: q - b + 1 });
  o.getContext('2d').drawImage(c, -a, -b);
  return o;
}

const sections = () => (gunFor ? null : SECTIONS[tab]);
let gunFor = null;
const inBody = () => !gunFor && (tab === 'Body' || tab === 'All items'),
  noBeard = () => state.sex !== 'm',
  barred = e =>
    e.kind === 'beard' ? noBeard() : settings.real && (e.st ? !!e.st.sex && e.st.sex !== state.sex : wrongSex(e.id)),
  isStubble = i => /^Base\.[FM]_(Hair|Beard)_Stubble$/.test(i.id);
function markTabs() {
  [...$('#tabs').children].forEach(b => (b.ariaPressed = String(!gunFor && b.textContent === tab)));
  $('#bodyMenu').hidden = !inBody();
  const s = sections(),
    box = $('#parts');
  $('#jump').hidden = !s;
  if (!s || box.dataset.for === tab) return;
  box.dataset.for = tab;
  const mark = p => {
    const b = el('button', { textContent: p });
    b.dataset.part = p;
    b.onclick = () =>
      $('#scroll').scrollTo({
        top: groups.find(g => g.name === p).y,
        behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth',
      });
    return b;
  };
  const every = tab === 'All items';
  box.classList.toggle('every', every);
  box.replaceChildren(
    ...(every
      ? EVERY.map(t => {
          const d = el('div', { ariaLabel: t }, el('b', { textContent: t }), ...SECTIONS[t][0].map(mark));
          d.role = 'group';
          return d;
        })
      : s[0].map(mark)),
  );
}
const FAV = 'pz-favorites',
  RECENT = 'pz-recent',
  readList = k => {
    try {
      const l = JSON.parse(localStorage.getItem(k));
      return Array.isArray(l) ? l.filter(x => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };
let favs = readList(FAV),
  recent = readList(RECENT);
const keyOf = i => (i.kind ? i.kind + ':' + i.st.id : (setOf(i)?.all[0] || i).id),
  isFav = i => favs.includes(keyOf(i));
SECTIONS.Favourites = [['Favourites', 'Recently used'], i => (isFav(i) ? 'Favourites' : 'Recently used')];
function star(i) {
  const k = keyOf(i);
  favs = isFav(i) ? favs.filter(x => x !== k) : [k, ...favs];
  localStorage.setItem(FAV, JSON.stringify(favs));
  tab === 'Favourites' && !gunFor ? refilter() : paintGrid();
}
function used(i) {
  if (dry) return;
  const k = keyOf(i);
  recent = [k, ...recent.filter(x => x !== k)].slice(0, 40);
  localStorage.setItem(RECENT, JSON.stringify(recent));
}
function source(all) {
  if (gunFor) return cat.items.filter(i => gunFor.mods[i.id]);
  if (tab === 'Favourites') {
    const at = new Map([...favs, ...recent].map((k, n) => [k, n])),
      spot = new Map(everything(all).map(i => [i, at.get(keyOf(i))]));
    return [...spot.keys()].filter(i => spot.get(i) >= 0).sort((a, b) => spot.get(a) - spot.get(b));
  }
  return everything(all);
}
function everything(all) {
  const loose = i => !i.rep && !i.hidden && !(!settings.split && i.within);
  if (tab !== 'Favourites' ? inBody() : true) {
    const stub = k =>
      stubbles()
        .filter(s => s.kind === k)
        .map(st => ({ kind: k, st, name: st.name }));
    const body = [
      ...cat.hair[state.sex]
        .filter(s => s.mesh || s.id === 'Bald')
        .flatMap(st => [{ kind: 'hair', st, name: st.name }, ...(st.id === 'Bald' ? stub('stubble') : [])]),
      ...stub('beardStubble'),
      ...cat.beards.map(st => ({ kind: 'beard', st, name: st.name })),
      ...cat.items.filter(i => onBody(i) && loose(i)),
    ];
    return tab === 'Body'
      ? body
      : [...body, ...cat.items.filter(i => !onBody(i) && loose(i) && (all || settings.flat || usable(i)))];
  }
  return cat.items.filter(i => loose(i) && TABS[tab](i) && (all || settings.flat || usable(i)));
}
const text = i =>
  (i.text ??= [
    i.title || i.name,
    i.id,
    i.cat,
    /^scba/.test(i.loc) ? 'scuba' : '',
    ...(i.places || i.parts || []).flatMap(([id, l]) => [byId(id).name, id, l]),
  ]
    .join(' ')
    .toLowerCase());
const bySection = ([names, of]) => {
  const m = new Map(names.map(name => [name, { name, items: [] }]));
  for (const i of list) m.get(of(i)).items.push(i);
  return [...m.values()].filter(g => g.items.length);
};
function filter(keepCat) {
  closePlaces();
  const src = source(),
    sel = $('#category'),
    count = {};
  src.forEach(i => i.cat && (count[i.cat] = (count[i.cat] || 0) + 1));
  if (!keepCat) {
    sel.replaceChildren(
      el('option', { value: '', textContent: 'All categories' }),
      ...Object.keys(count)
        .sort()
        .map(c => el('option', { value: c, textContent: `${c} (${count[c]})` })),
    );
    sel.hidden = !!sections() || Object.keys(count).length < 2;
  }
  const words = $('#search').value.toLowerCase().split(/\s+/).filter(Boolean),
    c = sel.value;
  const has = i => w =>
    i.cat === 'Skill Book' && /^(i{1,3}|iv|v)$/.test(w)
      ? BOOK.exec(i.title || i.name)?.[2].toLowerCase() === w
      : text(i).includes(w);
  list = src.filter(i => (!c || i.cat === c) && words.every(has(i)));
  const total = collapse(src).length;
  list = collapse(list);
  const parts = sections(),
    sort = parts ? settings.sort : '';
  if (sort === 'name' || sort === 'id') {
    const key = sort === 'id' ? idOf : nameOf;
    list = list
      .map(i => [key(i), i])
      .sort((a, b) => order.compare(a[0], b[0]))
      .map(p => p[1]);
  }
  groups = sort === 'type' ? bySection(parts) : [{ items: list }];
  const some = new Set(parts && src.map(parts[1]));
  document.querySelectorAll('[data-part]').forEach(b => {
    b.hidden = !some.has(b.dataset.part);
    b.disabled = sort !== 'type' || !groups.some(g => g.name === b.dataset.part);
  });
  $('#scroll').scrollTop = 0;
  $('#empty').hidden = !!list.length;
  if (tab === 'Favourites' && !src.length && !gunFor)
    $('#empty').textContent = 'Nothing here yet. Click the star on a tile to keep it here. Items you use show up too.';
  else
    $('#empty').textContent =
      `Nothing matches "${$('#search').value}".${!list.length && source(true).some(i => (!c || i.cat === c) && words.every(has(i))) ? ' There are matches without a 3D model: turn them on in Settings.' : ''}`;
  $('#search').placeholder =
    `Search ${total.toLocaleString()} ${gunFor ? `attachments for ${gunFor.name}` : { Body: 'body options', Clothing: 'clothes', Accessories: 'accessories', Bags: 'bags', Weapons: 'weapons' }[tab] || 'items'}`;
  paintGrid();
}
function refilter() {
  const s = $('#scroll'),
    y = s.scrollTop;
  filter(true);
  s.scrollTop = y;
  paintGrid();
}
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }),
  shown = i => {
    const set = setOf(i);
    return set ? { set, e: front(set), name: set.name } : { e: i, name: i.title || i.name };
  };
const nameOf = i => shown(i).name,
  idOf = i => {
    const { e } = shown(i);
    return e.kind ? e.st.id : e.id.replace(/^Base\./, '');
  };
const W = 98,
  H = 110,
  HEAD = 44,
  live = new Map();
let groups = [];
function paintGrid() {
  const s = $('#scroll'),
    g = $('#grid'),
    cols = Math.max(1, Math.floor((s.clientWidth - 24 + 6) / W)),
    from = s.scrollTop - 2 * H,
    to = s.scrollTop + s.clientHeight + 2 * H,
    seen = new Set(),
    byIdNow = !!sections() && settings.sort === 'id';
  let y = 0;
  for (const group of groups) {
    group.y = y;
    if (group.name) {
      const k = 'head' + group.name,
        note =
          group.name === 'Beard' && noBeard()
            ? settings.real
              ? 'Male characters only'
              : 'Female characters can only have the stubble'
            : '';
      seen.add(k);
      let h = live.get(k);
      if (!h) {
        h = el('h2', { className: 'head' });
        live.set(k, h);
        g.append(h);
      }
      h.replaceChildren(group.name, el('small', { textContent: note }));
      h.style.transform = `translateY(${y}px)`;
      y += HEAD;
    }
    const first = y + 10,
      end = Math.ceil(group.items.length / cols);
    y = first + end * H + 10;
    for (
      let i = Math.max(0, Math.floor((from - first) / H)) * cols;
      i < Math.min(group.items.length, Math.max(0, Math.ceil((to - first) / H)) * cols);
      i++
    ) {
      const { set, e, name: title } = shown(group.items[i]),
        name = byIdNow ? idOf(group.items[i]) : title,
        k = (byIdNow ? 'id' : '') + (e.kind ? e.kind + state.sex + e.st.id + hairNow() : (set ? 'set' : '') + e.id);
      seen.add(k);
      let t = live.get(k);
      if (!t) {
        t = el(
          'button',
          {
            className: 'tile' + (!e.kind && !has3D(e) && e.id !== BARE ? ' flat' : ''),
            title: title + (e.cat ? ` (${e.cat})` : ''),
          },
          icon(e),
          el('span', { className: 't', textContent: name }),
        );
        const one = group.items[i],
          fav = el('button', { className: 'star' });
        t.onclick = () => {
          if (t.ariaPressed !== 'true') used(one);
          set?.spots ? toggleSet(set) : toggle(e);
        };
        fav.onclick = () => star(one);
        const tile = t;
        t = el('div', { className: 'cell' }, tile, fav);
        const act = tile.onclick;
        t.onpointerenter = p => {
          if (settings.hover && p.pointerType === 'mouse' && !onClicked(p))
            preview(tile.disabled || tile.ariaPressed === 'true' || (!e.kind && !usable(e)) ? null : act);
        };
        if (
          e.slot ||
          e.places ||
          set?.looks.length > 1 ||
          set?.spots ||
          (!e.kind && (styleCount(e) > 1 || cat.clothing[e.cloth]?.decals))
        ) {
          const m = el('button', {
            className: 'more',
            title: e.slot
              ? 'Choose where to put it'
              : (e.places || e.parts) && !set
                ? 'Choose where to wear it'
                : 'Choose a texture',
            ariaLabel: `Options for ${name}`,
            ariaExpanded: 'false',
          });
          m.onclick = () => openPlaces(e, m);
          t.append(m);
        }
        live.set(k, t);
      }
      t.style.transform = `translate(${(i % cols) * W}px,${Math.floor(i / cols) * H + first}px)`;
      const off = barred(e),
        liked = isFav(group.items[i]);
      t.children[1].ariaPressed = String(liked);
      t.children[1].title = liked ? 'Remove from favourites' : 'Add to favourites';
      t.children[1].ariaLabel = `Favourite: ${name}`;
      t.firstChild.disabled = off;
      t.firstChild.ariaPressed = String(e.kind ? !off && state[e.kind] === e.st.id : isOn(e));
      if (t.parentNode !== g) g.append(t);
    }
  }
  g.style.height = y + 'px';
  for (const [k, t] of live)
    if (!seen.has(k)) {
      t.remove();
      live.delete(k);
    }
}

const POSES = 'pz-poses',
  myPoses = () => {
    try {
      const l = JSON.parse(localStorage.getItem(POSES));
      return Array.isArray(l)
        ? l.map(p => ({ name: String(p?.name || '').slice(0, 40), ...cleanPose(p) })).filter(p => p.name && p.base)
        : [];
    } catch {
      return [];
    }
  };
const keepPoses = l => {
  try {
    localStorage.setItem(POSES, JSON.stringify(l));
    return true;
  } catch {
    toast('This browser has no room left for another pose.');
    return false;
  }
};
const under = () => {
    const n = poseName();
    return { pose: n, arms: holdArms(real(state), n) };
  },
  same = p => JSON.stringify(tidyAll(p.rig)) === JSON.stringify(tidyAll(state.rig)) && p.base.pose === poseName();
function savePose(name) {
  const l = myPoses(),
    n = l.findIndex(p => p.name === name),
    p = structuredClone({ name, rig: state.rig, base: under() });
  if (n < 0) l.push(p);
  else l[n] = p;
  if (keepPoses(l)) toast(`Saved "${name}". It is in the pose menu too.`);
  paintPoses();
}
function usePose(name) {
  const p = myPoses().find(p => p.name === name),
    had = posed() && !myPoses().some(same);
  if (!p) return;
  Object.assign(state, { pose: 'Auto', base: p.base, rig: p.rig });
  refresh();
  if (had) toast(`"${name}" replaced your rig changes. Press ${UNDO} to bring them back.`);
}
function paintPoses() {
  const s = $('#pose'),
    l = settings.mod ? myPoses() : [],
    mine = posed(),
    on = mine && l.find(same);
  s.querySelectorAll('[data-own]').forEach(e => e.remove());
  if (mine && !on) s.prepend(Object.assign(el('option', { value: 'custom', textContent: 'Your rig pose, not saved' })));
  if (s.options[0].value === 'custom') s.options[0].dataset.own = '';
  if (l.length) {
    const g = el(
      'optgroup',
      { label: 'Your poses' },
      ...l.map(p => el('option', { value: 'own:' + p.name, textContent: p.name })),
    );
    g.dataset.own = '';
    s.append(g);
  }
  s.value = on ? 'own:' + on.name : mine ? 'custom' : state.pose;
}
function renderControls() {
  tool?.sync();
  document.querySelectorAll('[data-sex]').forEach(b => (b.ariaPressed = String(b.dataset.sex === state.sex)));
  document.querySelectorAll('[data-male]').forEach(b => {
    const off = state.sex !== 'm' || (state.body > 0 && 'living' in b.dataset);
    b.classList.toggle('off', off);
    b.firstElementChild.disabled = off;
  });
  markTabs();
  $('#body').value = state.body;
  $('#blood').value = state.blood;
  $('#dirt').value = state.dirt;
  $('#splat').disabled = !state.blood && !state.dirt;
  $('#skincolor').firstChild.style.background = skinNow();
  $('#haircolor').firstChild.style.background = hairNow();
  paintPoses();
  $('#chestHair').checked = state.chestHair;
  const rows = [...['right', 'left'].filter(h => state.hands[h]).map(h => [state.hands[h], h]), ...state.worn.map(w => [w])];
  const extra = settings.real ? overDmg(state.worn) : [];
  $('#equipped').replaceChildren(
    ...rows.flatMap(([s, hand]) => {
      const i = byId(s.id),
        c = cat.clothing[i.cloth],
        key = hand || i.id,
        li = el(
          'li',
          {},
          Object.assign(
            el(
              'button',
              {
                className: 'edit',
                title: 'Change its look',
                ariaExpanded: String(menuFor?.row === key),
                onclick: e => openPlaces(repOf(i.id), e.currentTarget, key),
              },
              icon(i, s),
              el(
                'span',
                { className: 'n' },
                byId(i.rep || i.id).title || i.name,
                hand
                  ? el('small', { textContent: ` ${hand} hand` })
                  : placeOf(i.id)
                    ? el('small', { textContent: ' ' + placeOf(i.id).toLowerCase() })
                    : '',
                extra.includes(s)
                  ? el('small', { textContent: ' not shown, over the limit' })
                  : settings.real && wrongSex(s.id)
                    ? el('small', { textContent: ` not shown, ${sexOf(s.id) === 'm' ? 'male' : 'female'} only` })
                    : '',
              ),
            ),
          ),
        ),
        btn = (t, l, f) => {
          const b = el('button', { textContent: t, title: l, ariaLabel: `${l}: ${i.name}` });
          b.onclick = f;
          li.append(b);
        };
      li.firstChild.dataset.row = key;
      if (!has3D(i)) li.firstChild.disabled = true;
      if (!hand && c.tint && !ownTexture(s)) {
        const p = el('input', { type: 'color', value: s.tint || '#ffffff', ariaLabel: `Colour: ${i.name}` });
        p.onchange = () => {
          s.tint = p.value;
          refresh();
        };
        li.append(p);
      }
      if (hand && i.mods)
        btn('Attachments', 'Show attachments that fit', () => {
          gunFor = i;
          markTabs();
          $('#search').value = '';
          filter();
          $('.browse').scrollIntoView({ block: 'nearest' });
        });
      if (hand)
        btn('Swap', 'Move to other hand', () => {
          const move = (w, from) => (w && openable(byId(w.id)) ? { ...w, open: isOpen(byId(w.id), w, from) } : w);
          state.hands = { left: move(state.hands.right, 'right'), right: move(state.hands.left, 'left') };
          refresh();
        });
      if (modelsOf(i).length || (c && (c.m || c.f)))
        btn('GLB', 'Export only this item', async () =>
          save(
            await buildItem(
              i,
              { ...(settings.mod ? s : plain(s)), ...(hand && openable(i) && { open: isOpen(i, s, hand) }) },
              state.sex,
              state.worn.includes(s),
            ),
            i.name,
          ),
        );
      btn('x', 'Remove', () => {
        if (hand) state.hands[hand] = null;
        else state.worn = state.worn.filter(w => w !== s);
        refresh();
      });
      return [
        li,
        ...(s.mods || []).map(m => {
          const p = byId(m),
            r = el('li', { className: 'part' }, icon(p), el('span', { className: 'n', textContent: p.name })),
            b = el('button', { textContent: 'x', title: 'Remove', ariaLabel: `Remove: ${p.name}` });
          b.onclick = () => {
            s.mods = s.mods.filter(x => x !== m);
            refresh();
          };
          r.append(b);
          return r;
        }),
      ];
    }),
  );
  $('#equipped').hidden = !rows.length;
  $('#clear').disabled = $('#match').disabled = !rows.length;
}
async function toGLB(o) {
  const undo = [];
  o.traverse(m => {
    if (m.isMesh) {
      const g = m.geometry,
        t = trimmed(m);
      undo.push(() => {
        m.geometry = g;
        m.visible = true;
      });
      if (t) m.geometry = t;
      else m.visible = false;
    }
  });
  try {
    return await new GLTFExporter()
      .register(w => ({
        afterParse() {
          w.json.skins?.forEach(k => delete k.skeleton);
        },
      }))
      .parseAsync(o, { binary: true, onlyVisible: true, trs: true });
  } finally {
    undo.forEach(f => f());
  }
}
async function save(o, name) {
  try {
    name = safeName(name);
    downloadZip({ [name + '.glb']: new Uint8Array(await toGLB(o)) }, name);
  } catch (e) {
    toast('Export failed: ' + e.message);
  }
}
function downloadBlob(b, name) {
  const url = URL.createObjectURL(b);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const downloadZip = (files, name) => downloadBlob(zip(files), name + '.zip');
const pick = a => a[(Math.random() * a.length) | 0];
function randomise() {
  const s = {
    ...fresh(),
    body: state.body,
    zskin: (Math.random() * 4) | 0,
    sex: pick(['m', 'f']),
    skin: (Math.random() * 5) | 0,
    hairColor: hex(pick(cat.hairColors)),
    pose: state.pose,
    rig: state.rig,
    ...(state.base && { base: state.base }),
  };
  state = s;
  s.hair = pick(cat.hair[s.sex].filter(h => h.mesh && !h.hide)).id;
  if (s.sex === 'm' && Math.random() < 0.4) s.beard = pick(cat.beards.filter(b => b.mesh)).id;
  const at = (l, p) => {
    if (Math.random() < p) {
      const o = cat.items.filter(i => i.cloth && l.includes(i.loc));
      if (o.length) {
        wear(pick(o));
        const w = s.worn.at(-1),
          c = cat.clothing[byId(w.id).cloth];
        w.v = (Math.random() * c.tex.length) | 0;
        if (c.tint) w.tint = hex([0, 0, 0].map(() => (60 + Math.random() * 180) | 0));
      }
    }
  };
  at(['socks'], 1);
  at(['shoes'], 1);
  at(['pants', 'shortpants'], 1);
  at(['tshirt', 'shirt', 'tanktop'], 1);
  at(['jacket', 'sweater', 'torsoextravest'], 0.5);
  at(['hat'], 0.5);
  at(['back'], 0.5);
  at(['eyes'], 0.25);
  at(['hands'], 0.25);
  if (s.body) {
    s.blood = Math.random() * 0.8;
    s.dirt = Math.random() * 0.8;
    s.splat = (Math.random() * 1e6) | 0;
  }
  if (s.body && s.body < 4)
    for (let n = 0; n < 5; n++)
      if (Math.random() < 0.2) {
        const d = pick(cat.items.filter(i => i.cat === 'ZedDmg' && !i.hidden));
        wear(d.parts ? byId(pick(d.parts)[0]) : d);
      }
  if (Math.random() < (s.body ? 0 : 0.7))
    s.hands.right = { id: pick(cat.items.filter(i => /weapon/i.test(i.cat) && i.hand && !i.slot)).id, v: 0 };
  if (inBody()) refilter();
  refresh();
}

try {
  cat = await loadCatalog();
  splitDamage();
  cat.items.filter(isMakeup).forEach(i => {
    const n = i.name
      .replace(/^MakeUp /, '')
      .replace('EyesShadow', 'EyeShadow')
      .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
      .toLowerCase();
    i.title = n[0].toUpperCase() + n.slice(1);
  });
  cat.items.filter(isStubble).forEach(i => (i.hidden = true));
  try {
    state = cleaned(JSON.parse(localStorage.getItem(KEY)) || {});
  } catch {}
  settings.mod ??= !settings.real && [...state.worn, ...held()].some(w => w.art);
  if (settings.real) settings.mod = false;
  let soil;
  for (const k of ['blood', 'dirt'])
    $('#' + k).oninput = e => {
      state[k] = +e.target.value;
      clearTimeout(soil);
      soil = setTimeout(() => refresh(k), 40);
    };
  $('#splat').onclick = () => {
    state.splat = (Math.random() * 1e6) | 0;
    refresh();
  };
  initPanels();
  $('#body').onchange = e => {
    state.body = +e.target.value;
    refresh();
  };
  $('#pose').append(...['Auto', 'Rest pose', ...cat.poses.map(p => p.name)].map(p => el('option', { textContent: p, value: p })));
  const openTab = t => {
    tab = t;
    gunFor = null;
    markTabs();
    $('#search').value = '';
    filter();
  };
  $('#sort').value = settings.sort;
  $('#sort').onchange = e => {
    settings.sort = e.target.value;
    saveSettings();
    filter(true);
  };
  $('#tabs').append(
    ...Object.keys(TABS).map(t => {
      const b = el('button', { textContent: t, ariaPressed: String(t === tab) });
      b.onclick = () => {
        openTab(t);
      };
      return b;
    }),
  );
  $('#turnLeft').onclick = () => turn(1);
  $('#turnRight').onclick = () => turn(-1);
  $('#settings').onclick = () => openPlaces(SETTINGS, $('#settings'));
  document.querySelectorAll('[data-sex]').forEach(
    b =>
      (b.onclick = () => {
        const own = x => stubbles().find(s => s.kind === 'stubble' && s.sex === x).id,
          was = own(state.sex);
        state.sex = b.dataset.sex;
        if (state.stubble === was) state.stubble = own(state.sex);
        state.worn.forEach(w => {
          if (sexOf(w.id) && wrongSex(w.id)) w.id = w.id.replace(/_(Male|Female)$/, state.sex === 'm' ? '_Male' : '_Female');
        });
        state.worn = state.worn.filter((w, n, l) => l.findIndex(o => o.id === w.id) === n);
        if (!cat.hair[state.sex].some(h => h.id === state.hair)) state.hair = cat.hair[state.sex].find(h => h.mesh).id;
        if (inBody()) refilter();
        refresh();
      }),
  );
  $('#skincolor').onclick = () => openPlaces(SKIN, $('#skincolor'));
  $('#haircolor').onclick = () => openPlaces(HAIR, $('#haircolor'));
  $('#pose').onchange = e => {
    const to = e.target.value;
    if (to === 'custom') return;
    if (to.startsWith('own:')) return usePose(to.slice(4));
    const had = posed() && !myPoses().some(same);
    state.pose = to;
    state.rig = {};
    delete state.base;
    refresh();
    if (had) toast(`The new pose replaced your rig changes. Press ${UNDO} to bring them back.`);
  };
  $('#chestHair').onchange = e => {
    state.chestHair = e.target.checked;
    refresh();
  };
  $('#search').oninput = () => filter(true);
  $('#category').onchange = () => filter(true);
  $('#scroll').onscroll = () => {
    clicked = null;
    closePlaces();
    paintGrid();
  };
  document.addEventListener('pointerdown', e => {
    if (menuFor && !e.target.closest('#places') && !menuFor.btn.contains(e.target)) closePlaces();
  });
  $('#places').onclick = e => {
    if (e.target === $('#places').firstElementChild && e.target.tagName === 'B' && e.offsetX < 22) closePlaces(true);
  };
  $('#places').onkeydown = e => {
    if (e.key === 'Escape') closePlaces(true);
  };
  $('#grid').onpointerleave = () => {
    if (settings.hover) preview(null);
  };
  new ResizeObserver(paintGrid).observe($('#scroll'));
  $('#clear').onclick = () => {
    state.worn = [];
    state.hands = { left: null, right: null };
    refresh();
  };
  $('#random').onclick = randomise;
  $('#export').onclick = () => openPlaces(EXPORT, $('#export'));
  $('#outfits').onclick = () => openPlaces(OUTFITS, $('#outfits'));
  $('#match').onclick = () => openPlaces(MATCH, $('#match'));
  $('#saves').onclick = () => openPlaces(SAVES, $('#saves'));
  tool = makeRigTool({
    scene,
    camera,
    controls,
    dom: renderer.domElement,
    draw,
    current: () => current,
    state: () => state,
    pose: () => standIn(current.rig),
    allowed: () => settings.mod,
    starting: () => {
      if (player.clip) choose(null);
    },
    settings,
    saveSettings,
    menus: { open: b => openPlaces(RIG, b), close: () => closePlaces(), repaint: () => paintPlaces() },
    history: {
      undo: () => step(past, future),
      redo: () => step(future, past),
      can: k => (k === 'undo' ? past : future).length > 0,
    },
    poses: {
      can: posed,
      list: () => myPoses().map(p => p.name),
      save: savePose,
      use: usePose,
      remove: n => {
        keepPoses(myPoses().filter(p => p.name !== n));
        paintPoses();
      },
    },
    keep: () => {
      record();
      paintPoses();
      localStorage.setItem(KEY, JSON.stringify(state));
      if (trying || onScreen !== run) {
        clearTimeout(trial);
        trying = false;
        showing = show(state);
      }
    },
  });
  await loadArt().catch(() => {});
  await setupPlayer();
  filter();
  await refresh();
  await openLink();
  addEventListener('hashchange', openLink);
  if (!localStorage.getItem('pz-guide')) showGuide();
  if (import.meta.env.DEV)
    window.__pz = {
      get tool() {
        return tool;
      },
      settings,
      skinSet,
      openable,
      isOpen,
      closedOf,
      player,
      exportCharacter,
      cat,
      get state() {
        return state;
      },
      set state(s) {
        state = s;
      },
      refresh,
      addArt,
      toGLB,
      buildItem,
      buildCharacter,
      get current() {
        return current;
      },
      scene,
      camera,
      controls,
      draw,
      fresh,
    };
} catch (e) {
  $('#status').textContent = e.message;
}
