import * as THREE from 'three';
import { zipSync } from 'three/addons/libs/fflate.module.js';
import { trimmed } from './character.js';

const text = s => new TextEncoder().encode(s);
const README = `Project Zomboid character export

CREDITS
Models, textures and animations: The Indie Stone, creators of Project Zomboid
https://projectzomboid.com/

Thanks to The Indie Stone for creating Project Zomboid, which made this
possible. This is an unofficial fan production for non-commercial purposes,
made under the Indie Stone Terms:
https://projectzomboid.com/blog/support/terms-conditions/

Please keep these credits with the files when you share them.

MORE PROJECTS
https://ncbourget.github.io
`;
const POSING = `
IK FOR POSING IN BLENDER (4.0 or newer)
1. Import the character with File > Import > glTF 2.0.
2. Open the Scripting tab, click Open and pick add_ik.py.
3. Click the play button at the top of the script.
4. Go back to the Layout tab. Move the boxes for the hands and feet, and the
   stars for the elbows and knees.

Press N over the 3D view and open the Zomboid tab for the sliders. At 1 a limb
follows its handles, at 0 it plays the animation. "Match handles to pose" moves
the handles to wherever the current pose or frame has the hands and feet.
If the Zomboid tab is gone after you reopen the file, run the script again.
`;
export const zip = files => {
  const about = README + (files['add_ik.py'] ? POSING : '');
  return new Blob([zipSync({ ...files, 'README.txt': text(about.replace(/\n/g, '\r\n')) }, { level: 0 })], {
    type: 'application/zip',
  });
};
export const png = c =>
  new Promise((ok, no) =>
    c.toBlob(
      async b => (b ? ok(new Uint8Array(await b.arrayBuffer())) : no(new Error('A texture could not be saved.'))),
      'image/png',
    ),
  );

export function toGLTF(glb, name) {
  const h = new DataView(glb),
    jl = h.getUint32(12, true),
    j = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jl))),
    bin = new Uint8Array(glb, 28 + jl, h.getUint32(20 + jl, true)),
    out = {},
    taken = new Set();
  (j.images || []).forEach((im, n) => {
    const v = j.bufferViews[im.bufferView],
      file = `${name}_${n}.png`;
    out[file] = bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    taken.add(im.bufferView);
    delete im.bufferView;
    im.uri = file;
  });
  const at = new Map(),
    views = [];
  let size = 0;
  j.bufferViews.forEach((v, n) => {
    if (taken.has(n)) return;
    at.set(n, views.length);
    views.push({ ...v, from: v.byteOffset || 0, byteOffset: size });
    size = Math.ceil((size + v.byteLength) / 4) * 4;
  });
  const data = new Uint8Array(size);
  for (const v of views) {
    data.set(bin.subarray(v.from, v.from + v.byteLength), v.byteOffset);
    delete v.from;
  }
  j.bufferViews = views;
  for (const a of j.accessors) if (a.bufferView != null) a.bufferView = at.get(a.bufferView);
  j.buffers = [{ byteLength: size, uri: name + '.bin' }];
  out[name + '.bin'] = data;
  out[name + '.gltf'] = text(JSON.stringify(j));
  return out;
}

export async function toOBJ(group, name) {
  const obj = [`mtllib ${name}.mtl`],
    mtl = [],
    out = {},
    meshes = [];
  group.updateMatrixWorld(true);
  group.traverse(m => {
    if (m.isMesh) meshes.push(m);
  });
  let base = 1;
  for (const [n, m] of meshes.entries()) {
    const g = trimmed(m);
    if (!g) continue;
    const { position: P, normal: N, uv: U } = g.attributes,
      id = `${n}_${m.name.replace(/[^\w-]+/g, '_')}`,
      shape = g === m.geometry ? m : Object.assign(m.clone(), { geometry: g }),
      p = new THREE.Vector3(),
      q = new THREE.Vector3(),
      f = v => +v.toFixed(6);
    const place = (v, i) => {
      if (m.isSkinnedMesh) shape.applyBoneTransform(i, v);
      return v.applyMatrix4(m.matrixWorld);
    };
    obj.push('o ' + id);
    const vs = [],
      ts = [],
      ns = [];
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i);
      q.fromBufferAttribute(N, i).add(p);
      place(p, i);
      place(q, i).sub(p).normalize();
      vs.push(`v ${f(p.x)} ${f(p.y)} ${f(p.z)}`);
      ns.push(`vn ${f(q.x)} ${f(q.y)} ${f(q.z)}`);
      ts.push(`vt ${f(U.getX(i))} ${f(1 - U.getY(i))}`);
    }
    obj.push(...vs, ...ts, ...ns, 'usemtl ' + id);
    const c = i => {
      const k = base + g.index.getX(i);
      return `${k}/${k}/${k}`;
    };
    for (let i = 0; i < g.index.count; i += 3) obj.push(`f ${c(i)} ${c(i + 1)} ${c(i + 2)}`);
    base += P.count;
    const file = `${name}_${id}.png`;
    mtl.push(`newmtl ${id}`, 'Kd 1 1 1', 'Ks 0 0 0', 'illum 1', `map_Kd ${file}`);
    if (m.material.alphaTest || m.material.transparent) mtl.push(`map_d ${file}`);
    out[file] = await png(m.material.map.image);
  }
  out[name + '.obj'] = text(obj.join('\n') + '\n');
  out[name + '.mtl'] = text(mtl.join('\n') + '\n');
  return out;
}
