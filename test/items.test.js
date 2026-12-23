import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TABS, SECTIONS, EVERY, tabOf } from '../src/tabs.js';
import { dress, outfitNames } from '../src/outfits.js';

const file = new URL('../public/data/catalog.json', import.meta.url);
const skip = !fs.existsSync(file) && 'run npm run extract first';
const cat = skip ? null : JSON.parse(fs.readFileSync(file));
const has = f => fs.existsSync(new URL('../public/data/' + f, import.meta.url));

test('nothing went missing from the game', { skip }, () => {
  assert.ok(cat.items.length > 5000, `only ${cat.items.length} items`);
  assert.equal(new Set(cat.items.map(i => i.id)).size, cat.items.length);
  assert.ok(cat.items.filter(i => i.cloth).length > 1400);
  assert.ok(cat.poses.length > 10);
});

test('clothes and models have their files', { skip }, () => {
  const lost = [];
  for (const [k, c] of Object.entries(cat.clothing)) {
    for (const m of [c?.m, c?.f]) if (m && !has(`mesh/${m}.bin`)) lost.push(`${k} mesh ${m}`);
    for (const t of c?.tex || []) if (!has('tex/' + t)) lost.push(`${k} texture ${t}`);
  }
  for (const [k, m] of Object.entries(cat.models)) if (m?.tex && !has('tex/' + m.tex)) lost.push(`${k} texture ${m.tex}`);
  assert.deepEqual(lost, []);
});

test('every item has a tab and a section', { skip }, () => {
  for (const i of cat.items.filter(i => !i.rep)) {
    const t = tabOf(i);
    assert.ok(t, i.id + ' has no tab');
    assert.ok(SECTIONS[t][0].includes(SECTIONS[t][1](i)), i.id + ' has no section');
  }
  const all = EVERY.flatMap(t => SECTIONS[t][0]);
  assert.equal(new Set(all).size, all.length);
  assert.ok(TABS.Bags(cat.items.find(i => i.loc === 'scba')));
});

test('outfits only use clothes that exist', { skip }, () => {
  const ids = new Set(cat.items.map(i => i.id));
  for (const sex of ['m', 'f']) {
    const l = outfitNames(cat, sex);
    assert.ok(l.length > 100);
    assert.equal(new Set(l.map(n => n[1])).size, l.length);
    for (const [name] of l)
      for (const roll of [0, 0.3, 0.7, 0.99])
        for (const w of dress(cat, sex, name, roll)) {
          assert.ok(ids.has(w.id), `${name}: ${w.id}`);
          if (w.tint) assert.match(w.tint, /^#[0-9a-f]{6}$/);
        }
    const police = dress(cat, sex, 'Police', 0.5);
    assert.ok(police.some(w => /Trousers_Police/.test(w.id)));
    assert.deepEqual(police, dress(cat, sex, 'Police', 0.5));
  }
});
