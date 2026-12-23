import fs from 'node:fs';
import path from 'node:path';
import { parseX, animationX } from './meshes.mjs';

const TICK = 160,
  UNIT = 5000;
const GROUPS = [
  ['Zombie', /^Zombie/],
  ['Emotes', /emote/i],
  ['Sitting', /sit|sat(_|$)|chair|sofa|couch|bed(?!y)|sleep|awake/i],
  ['Vehicles', /vehicle|car|drive|driving/i],
  ['Combat', /attack|shove|stomp|aim|bite|reload|rack|load|unload|shoot|melee|pistolwhip|hitreact|grapple/i],
  ['Injury and death', /death|dead|die|hit|fall|knock|stagger|getup|smother|bandage|injur|corpse|drag/i],
  ['Fitness', /burpee|squat|pushup|situp|dumbbell|barbell|exercise|bicep/i],
  ['Climbing', /climb|vault|rope|ladder/i],
  ['Movement', /walk|run|sprint|strafe|turn|crawl|sneak|limp|jog/i],
  ['Idle', /idle/i],
];
const nice = n =>
  n
    .replace(/^(Bob|Kate)_/, '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

export function packAnimations(media, skel, decompose, flip, out) {
  const files = ['Bob', 'Kate', 'Zombie']
    .flatMap(d =>
      fs
        .readdirSync(path.join(media, 'anims_X', d), { recursive: true })
        .filter(f => /\.x$/i.test(f))
        .map(f => path.join(d, f)),
    )
    .sort((a, b) => a.localeCompare(b));
  const bones = skel.map((b, i) => i).filter(i => !skel[i].name.endsWith('Nub')),
    rest = skel.map(b => decompose(flip(b.local))),
    chunks = [],
    clips = [],
    bad = [];
  let len = 0,
    clipped = 0;
  for (const f of files) {
    const a = animationX(parseX(fs.readFileSync(path.join(media, 'anims_X', f), 'latin1')));
    const n =
      Math.round(Math.max(0, ...Object.values(a).flatMap(k => 'RST'.split('').map(c => k[c]?.at(-1)?.[0] || 0))) / TICK) + 1;
    if (!Object.keys(a).length) {
      bad.push(f);
      continue;
    }
    const vals = [],
      flags = [];
    for (const i of bones) {
      const k = a[skel[i].name] || {},
        r = rest[i];
      const track = (keys, dflt, map, rotates) => {
        if (!keys?.length) return [dflt];
        const res = [];
        let p = 0,
          prev = null;
        for (let s = 0; s < n; s++) {
          const t = s * TICK;
          while (p + 1 < keys.length && keys[p + 1][0] <= t) p++;
          const A = map(keys[p]),
            nx = keys[p + 1];
          let v = A;
          if (nx && t > keys[p][0]) {
            const u = (t - keys[p][0]) / (nx[0] - keys[p][0]),
              B = map(nx),
              sg = rotates && A.reduce((q, x, j) => q + x * B[j], 0) < 0 ? -1 : 1;
            v = A.map((x, j) => x + (B[j] * sg - x) * u);
          }
          if (rotates) {
            const l = Math.hypot(...v),
              sg = prev && v.reduce((q, x, j) => q + x * prev[j], 0) < 0 ? -1 : 1;
            v = v.map(x => (x * sg) / l);
            prev = v;
          }
          res.push(v);
        }
        return res;
      };
      const put = (keys, unit, eps) => {
        const still = keys.every(v => v.every((x, j) => Math.abs(x - keys[0][j]) < eps)),
          use = still ? [keys[0]] : keys;
        for (const v of use)
          for (const x of v) {
            const q = Math.round(x * unit);
            if (Math.abs(q) > 32767) clipped++;
            vals.push(Math.max(-32767, Math.min(32767, q)));
          }
        return still ? 0 : 1;
      };

      const R = put(
        track(k.R, r.slice(3, 7), v => [v[2], v[3], -v[4], v[1]], true),
        32767,
        1.5e-4,
      );
      const T = put(
        track(k.T, r.slice(0, 3), v => [v[1], v[2], -v[3]]),
        UNIT,
        1.5e-4,
      );
      const S = put(
        track(k.S, r.slice(7), v => v.slice(1)),
        UNIT,
        1e-3,
      );
      flags.push(R | (T << 1) | (S << 2));
    }
    const b = Buffer.from(Int16Array.from(vals).buffer),
      name = path.basename(f).replace(/\.x$/i, '');
    clips.push({
      id: name,
      name: nice(name),
      group: (GROUPS.find(g => g[1].test(name)) || ['Other actions'])[0],
      n,
      at: len / 2,
      f: flags.join(''),
    });
    chunks.push(b);
    len += b.length;
  }
  fs.writeFileSync(path.join(out, 'animations.bin'), Buffer.concat(chunks));
  fs.writeFileSync(
    path.join(out, 'animations.json'),
    JSON.stringify({ fps: 30, unit: UNIT, bones: bones.map(i => skel[i].name), clips }),
  );
  const g = {};
  clips.forEach(c => (g[c.group] = (g[c.group] || 0) + 1));
  console.log(
    `${clips.length} animations (${(len / 1e6).toFixed(1)} MB), ${files.length - clips.length} unreadable, ${clipped} out of range`,
    JSON.stringify(g),
  );
  if (bad.length) console.log('!', bad.join(' '));
}
