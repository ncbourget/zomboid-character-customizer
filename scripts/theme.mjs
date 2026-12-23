import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { makeFont } from './typeface.mjs';

const PARTS = [
  'ArrowDown',
  'ArrowUp',
  'ArrowLeft',
  'ArrowRight',
  'tab_selected',
  'tab_unselected',
  'Panel_TitleBar',
  'Panel_VScroll_BarTop',
  'Panel_VScroll_BarMid',
  'Panel_VScroll_BarBot',
  'Panel_VScroll_ButtonUp',
  'Panel_VScroll_ButtonDown',
  'FavoriteStarChecked',
  'FavoriteStarUnchecked',
];

async function parts(file) {
  const b = fs.readFileSync(file),
    out = {};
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
    const c = int(),
      hits = [];
    int();
    for (let i = 0; i < c; i++) {
      const name = str(),
        [left, top, width, height] = [int(), int(), int(), int(), int(), int(), int(), int()];
      if (PARTS.includes(name)) hits.push([name, { left, top, width, height }]);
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
    for (const [name, r] of hits) out[name] = await sharp(png).extract(r).png().toBuffer();
  }
  return out;
}

export async function makeTheme(media, data) {
  const out = path.join(data, 'ui'),
    ui = f => path.join(media, 'ui', f);
  fs.mkdirSync(out, { recursive: true });
  const all = {};
  for (const f of ['UI.pack', 'UI2.pack']) Object.assign(all, await parts(path.join(media, 'texturepacks', f)));
  const save = (name, img) => img.png().toFile(path.join(out, name + '.png'));
  for (const n of PARTS.filter(n => !/_Bar/.test(n))) await save(n.toLowerCase(), sharp(all[n]));
  await save(
    'thumb',
    sharp({ create: { width: 9, height: 70, channels: 4, background: '#0000' } }).composite([
      { input: all.Panel_VScroll_BarTop, left: 0, top: 0 },
      { input: all.Panel_VScroll_BarMid, left: 0, top: 3 },
      { input: all.Panel_VScroll_BarBot, left: 0, top: 67 },
    ]),
  );
  const tick = await sharp(ui('inventoryPanes/Tickbox_Tick.png')).resize(32).ensureAlpha().extractChannel(3).toBuffer();
  await save('tick', sharp({ create: { width: 32, height: 32, channels: 3, background: '#0f0' } }).joinChannel(tick));
  await save('close', sharp(ui('inventoryPanes/Button_Close.png')));
  await save('avatar', sharp(ui('avatarBackgroundWhite.png')).removeAlpha().linear(0.4, 0));
  await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#000' } })
    .composite([
      { input: ui('Title.png'), left: 0, top: 0 },
      { input: ui('Title2.png'), left: 1024, top: 0 },
      { input: ui('Title3.png'), left: 0, top: 1024 },
      { input: ui('Title4.png'), left: 1024, top: 1024 },
    ])
    .webp({ quality: 82 })
    .toFile(path.join(out, 'title.webp'));
  await makeFont(path.join(media, 'fonts/EN'), path.join(out, 'zomboid.ttf'));
}

if (process.argv[1] === import.meta.filename)
  await makeTheme(
    process.env.PZ_MEDIA ||
      path.join(
        os.homedir(),
        'Library/Application Support/Steam/steamapps/common/ProjectZomboid/Project Zomboid.app/Contents/Java/media',
      ),
    path.resolve(import.meta.dirname, '../public/data'),
  );
