import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack } from '../src/share.js';
import { zip } from '../src/formats.js';

test('a link brings back the same character', async () => {
  const d = {
    name: 'Zo\u00eb & co',
    state: {
      sex: 'f',
      pose: 'Walk',
      worn: [{ id: 'Base.Tshirt_WhiteTINT', v: 2, tint: '#aa3344' }],
      rig: { Bip01: { p: [0, -0.2, 0] } },
    },
  };
  const s = await pack(d);
  assert.match(s, /^[\w-]+$/);
  assert.deepEqual(await unpack(s), d);
});

test('bad links are refused', async () => {
  const good = await pack({ state: {} });
  for (const s of ['x', 'abcd', good.slice(0, -4), 'a'.repeat(40000), await pack({ name: 'no state' }), await pack(null)])
    await assert.rejects(unpack(s));
});

test('zips have the files and a readme', async () => {
  const z = zip({ 'a.glb': new Uint8Array([1, 2, 3]) });
  const text = Buffer.from(z instanceof Blob ? await z.arrayBuffer() : z).toString('latin1');
  assert.match(text, /a\.glb/);
  assert.match(text, /README\.txt/);
  assert.match(text, /Indie Stone/);
});
