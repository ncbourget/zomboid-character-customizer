import zlib from 'node:zlib';
import { I, mul, trans, scale, rot, quat, inv } from './math.mjs';

function build(corners, tris) {
  const map = new Map(),
    pos = [],
    nrm = [],
    uv = [],
    src = [],
    idx = [];
  for (const t of tris) {
    for (const c of t) {
      const v = corners(c),
        k = v.join();
      let i = map.get(k);
      if (i === undefined) {
        i = pos.length / 3;
        map.set(k, i);
        pos.push(v[1], v[2], v[3]);
        nrm.push(v[4], v[5], v[6]);
        uv.push(v[7], v[8]);
        src.push(v[0]);
      }
      idx.push(i);
    }
  }
  return { pos, nrm, uv, idx, src };
}
function smoothNormals(P, faces) {
  const N = new Float64Array(P.length);
  for (const f of faces)
    for (let k = 1; k + 1 < f.length; k++) {
      const [a, b, c] = [f[0] * 3, f[k] * 3, f[k + 1] * 3];
      const u = [0, 1, 2].map(i => P[b + i] - P[a + i]),
        v = [0, 1, 2].map(i => P[c + i] - P[a + i]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const q of [a, b, c]) for (let i = 0; i < 3; i++) N[q + i] += n[i];
    }
  return N;
}

export function parseX(text) {
  text = text
    .replace(/template\s+\w+\s*\{[^}]*\}/g, ' ')
    .replace(/^xof.*$/m, ' ')
    .replace(/(\/\/|#).*$/gm, ' ');
  const tok = text.match(/"[^"]*"|[{}]|[^\s{};,"]+/g) || [];
  let i = 0;
  const node = type => {
    const n = { type, name: '', data: [], kids: [] };
    if (tok[i] !== '{') n.name = tok[i++];
    i++;
    while (i < tok.length && tok[i] !== '}') {
      if (tok[i] === '{') {
        n.ref = tok[i + 1];
        i += 3;
      } else if (/^[A-Za-z_]/.test(tok[i]) && (tok[i + 1] === '{' || tok[i + 2] === '{') && !/^(nan|inf)/i.test(tok[i]))
        n.kids.push(node(tok[i++]));
      else n.data.push(tok[i++]);
    }
    i++;
    return n;
  };
  const root = { type: 'root', kids: [], data: [] };
  while (i < tok.length) {
    if (tok[i + 1] === '{' || tok[i + 2] === '{') root.kids.push(node(tok[i++]));
    else i++;
  }
  return root;
}
const kid = (n, t) => n.kids.find(k => k.type === t);
export function meshesX(root) {
  const out = [];
  const walk = (n, m) => {
    const fm = kid(n, 'FrameTransformMatrix');
    if (n.type === 'Frame' && fm) m = mul(m, fm.data.map(Number));
    for (const k of n.kids)
      if (k.type === 'Mesh') out.push(one(k, n.name || k.name, m));
      else if (k.type === 'Frame') walk(k, m);
  };
  const one = (n, name, matrix) => {
    const d = n.data.map(Number);
    let p = 0;
    const nv = d[p++],
      P = d.slice(p, p + nv * 3);
    p += nv * 3;
    const faces = [];
    for (let nf = d[p++]; nf--;) {
      const c = d[p++];
      faces.push(d.slice(p, p + c));
      p += c;
    }
    let N,
      nfaces = faces;
    const mn = kid(n, 'MeshNormals');
    if (mn) {
      const e = mn.data.map(Number);
      let q = 0;
      const c = e[q++];
      N = e.slice(q, q + c * 3);
      q += c * 3;
      nfaces = [];
      for (let nf = e[q++]; nf--;) {
        const k = e[q++];
        nfaces.push(e.slice(q, q + k));
        q += k;
      }
    } else N = smoothNormals(P, faces);
    const T = kid(n, 'MeshTextureCoords')?.data.map(Number).slice(1);
    const corners = [],
      tris = [];
    faces.forEach((f, fi) => {
      const b = corners.length;
      f.forEach((v, k) => {
        const g = (nfaces[fi]?.[k] ?? v) * 3;
        corners.push([
          v,
          P[v * 3],
          P[v * 3 + 1],
          P[v * 3 + 2],
          N[g] || 0,
          N[g + 1] || 0,
          N[g + 2] || 0,
          T ? T[v * 2] : 0,
          T ? T[v * 2 + 1] : 0,
        ]);
      });
      for (let k = 1; k + 1 < f.length; k++) tris.push([b, b + k, b + k + 1]);
    });
    const mesh = build(c => corners[c], tris);
    const sw = n.kids.filter(k => k.type === 'SkinWeights');
    if (sw.length) {
      const inf = Array.from({ length: nv }, () => []),
        bones = [];
      sw.forEach((s, bi) => {
        const bn = s.data[0].replace(/"/g, ''),
          e = s.data.slice(1).map(Number),
          c = e[0];
        bones.push({ name: bn, ibm: e.slice(1 + 2 * c, 17 + 2 * c) });
        for (let k = 0; k < c; k++) if (e[1 + c + k] > 0) inf[e[1 + k]].push([bi, e[1 + c + k]]);
      });
      mesh.skin = { bones, inf: mesh.src.map(v => inf[v]) };
    }
    return { name, matrix, ...mesh };
  };
  walk(root, I());
  return out;
}
export function skeletonX(root) {
  const out = [];
  const walk = (n, parent) => {
    for (const k of n.kids)
      if (k.type === 'Frame') {
        const fm = kid(k, 'FrameTransformMatrix');
        out.push({ name: k.name, parent, local: fm ? fm.data.map(Number) : I() });
        walk(k, out.length - 1);
      }
  };
  walk(root, -1);
  return out;
}
export function animationX(root) {
  const set = root.kids.find(k => k.type === 'AnimationSet'),
    o = {};
  for (const a of set?.kids || []) {
    const r = (o[a.ref] = {});
    for (const k of a.kids)
      if (k.type === 'AnimationKey') {
        const d = k.data.map(Number);
        let p = 2;
        const keys = [];
        for (let c = d[1]; c--;) {
          const t = d[p++],
            n = d[p++];
          keys.push([t, ...d.slice(p, p + n)]);
          p += n;
        }
        r['RST'[d[0]]] = keys;
      }
  }
  return o;
}

function fbxBinary(b) {
  const ver = b.readUInt32LE(23),
    big = ver >= 7500;
  let p = 27;
  const rd = () => {
    const end = big ? Number(b.readBigUInt64LE(p)) : b.readUInt32LE(p),
      np = big ? Number(b.readBigUInt64LE(p + 8)) : b.readUInt32LE(p + 4);
    p += big ? 24 : 12;
    const nl = b[p++],
      name = b.toString('latin1', p, p + nl);
    p += nl;
    if (!end) return null;
    const n = { name, props: [], kids: [] };
    for (let i = 0; i < np; i++) {
      const t = String.fromCharCode(b[p++]);
      if (t === 'Y') {
        n.props.push(b.readInt16LE(p));
        p += 2;
      } else if (t === 'C' || t === 'B') n.props.push(b[p++]);
      else if (t === 'I') {
        n.props.push(b.readInt32LE(p));
        p += 4;
      } else if (t === 'F') {
        n.props.push(b.readFloatLE(p));
        p += 4;
      } else if (t === 'D') {
        n.props.push(b.readDoubleLE(p));
        p += 8;
      } else if (t === 'L') {
        n.props.push(b.readBigInt64LE(p).toString());
        p += 8;
      } else if (t === 'S' || t === 'R') {
        const l = b.readUInt32LE(p);
        n.props.push(t === 'S' ? b.toString('utf8', p + 4, p + 4 + l) : null);
        p += 4 + l;
      } else {
        const len = b.readUInt32LE(p),
          enc = b.readUInt32LE(p + 4),
          cl = b.readUInt32LE(p + 8);
        p += 12;
        let r = b.subarray(p, p + cl);
        p += cl;
        if (enc) r = zlib.inflateSync(r);
        const ab = r.buffer.slice(r.byteOffset, r.byteOffset + r.length);
        n.props.push(
          t === 'd'
            ? new Float64Array(ab, 0, len)
            : t === 'f'
              ? new Float32Array(ab, 0, len)
              : t === 'i'
                ? new Int32Array(ab, 0, len)
                : t === 'l'
                  ? new BigInt64Array(ab, 0, len)
                  : new Uint8Array(ab, 0, len),
        );
      }
    }
    while (p < end) {
      const k = rd();
      if (!k) break;
      n.kids.push(k);
    }
    p = end;
    return n;
  };
  const root = { name: '', props: [], kids: [] };
  while (p < b.length - 160) {
    const n = rd();
    if (!n) break;
    root.kids.push(n);
  }
  return root;
}
function fbxAscii(s) {
  const tok = s.replace(/^\s*;.*$/gm, '').match(/"[^"]*"|[{},]|[^\s{},"]+/g);
  let i = 0;
  const val = t => (t[0] === '"' ? t.slice(1, -1) : /^[-+\d.]/.test(t) ? (/^-?\d{10,}$/.test(t) ? t : Number(t)) : t);
  const list = () => {
    const out = [];
    while (i < tok.length && tok[i] !== '}') {
      const k = tok[i];
      if (!k.endsWith(':')) {
        i++;
        continue;
      }
      i++;
      const n = { name: k.slice(0, -1), props: [], kids: [] };
      while (i < tok.length && tok[i] !== '{' && tok[i] !== '}' && !(/^[A-Za-z_]\w*:$/.test(tok[i]) && tok[i - 1] !== ',')) {
        if (tok[i] !== ',') n.props.push(val(tok[i]));
        i++;
      }
      if (tok[i] === '{') {
        i++;
        if (String(n.props[0])[0] === '*') {
          i++;
          const a = [];
          while (tok[i] !== '}') {
            if (tok[i] !== ',') a.push(Number(tok[i]));
            i++;
          }
          n.props = [a];
        } else n.kids = list();
        i++;
      }
      out.push(n);
    }
    return out;
  };
  return { name: '', props: [], kids: list() };
}
const get = (n, ...path) => path.reduce((c, k) => c?.kids.find(x => x.name === k), n);
export function meshesFBX(buf) {
  const root = buf.toString('latin1', 0, 18) === 'Kaydara FBX Binary' ? fbxBinary(buf) : fbxAscii(buf.toString('utf8'));
  const objs = get(root, 'Objects'),
    conns = get(root, 'Connections')?.kids || [];
  const clean = s =>
    String(s ?? '')
      .split('\0')[0]
      .replace(/^\w+::/, '');
  const models = new Map(),
    geos = [],
    par = new Map();
  for (const o of objs?.kids || []) {
    if (o.name === 'Model') models.set(String(o.props[0]), o);
    if (o.name === 'Geometry' && get(o, 'Vertices')) geos.push(o);
  }
  for (const c of conns)
    if (c.props[0] === 'OO') {
      const k = String(c.props[1]);
      if (!par.has(k)) par.set(k, []);
      par.get(k).push(String(c.props[2]));
    }
  const props = m => {
    const o = {};
    for (const p of get(m, 'Properties70')?.kids || []) o[p.props[0]] = p.props.slice(4).map(Number);
    return o;
  };
  const E = (r, ord = 0) => {
    if (!r) return I();
    const [x, y, z] = [rot('x', r[0]), rot('y', r[1]), rot('z', r[2])];
    const q = [
      [z, y, x],
      [y, z, x],
      [x, z, y],
      [z, x, y],
      [y, x, z],
      [x, y, z],
    ][ord] || [z, y, x];
    return mul(mul(q[0], q[1]), q[2]);
  };
  const T = (v, s = 1) => (v ? trans(v[0] * s, v[1] * s, v[2] * s) : I());
  const local = m => {
    const p = props(m);
    return [
      T(p['Lcl Translation']),
      T(p.RotationOffset),
      T(p.RotationPivot),
      E(p.PreRotation),
      E(p['Lcl Rotation'], p.RotationOrder?.[0]),
      inv(E(p.PostRotation)),
      T(p.RotationPivot, -1),
      T(p.ScalingOffset),
      T(p.ScalingPivot),
      p['Lcl Scaling'] ? scale(...p['Lcl Scaling']) : I(),
      T(p.ScalingPivot, -1),
    ].reduce(mul);
  };
  const out = [];
  for (const g of geos) {
    const mid = (par.get(String(g.props[0])) || []).find(x => models.has(x)),
      m = models.get(mid);
    let M = I();
    if (m) {
      const p = props(m);
      M = mul(mul(T(p.GeometricTranslation), E(p.GeometricRotation)), p.GeometricScaling ? scale(...p.GeometricScaling) : I());
      for (let c = mid, guard = 0; c && models.has(c) && guard++ < 50; c = (par.get(c) || []).find(x => models.has(x)))
        M = mul(local(models.get(c)), M);
    }
    const P = get(g, 'Vertices').props[0],
      PI = get(g, 'PolygonVertexIndex').props[0],
      faces = [],
      pvs = [];
    let f = [],
      pv = [];
    PI.forEach((v, i) => {
      f.push(v < 0 ? ~v : v);
      pv.push(i);
      if (v < 0) {
        faces.push(f);
        pvs.push(pv);
        f = [];
        pv = [];
      }
    });
    const layer = (ln, dn, ix, size) => {
      const L = get(g, ln);
      if (!L) return null;
      const D = get(L, dn)?.props[0];
      if (!D) return null;
      const map = String(get(L, 'MappingInformationType')?.props[0]),
        X = get(L, 'ReferenceInformationType')?.props[0] !== 'Direct' ? get(L, ix)?.props[0] : null;
      return (pvi, v, fi) => {
        let k = map === 'ByPolygonVertex' ? pvi : map.startsWith('ByVert') ? v : map === 'ByPolygon' ? fi : 0;
        if (X) k = X[k];
        return Array.from({ length: size }, (_, j) => D[k * size + j] ?? 0);
      };
    };
    const nl = layer('LayerElementNormal', 'Normals', 'NormalsIndex', 3),
      ul = layer('LayerElementUV', 'UV', 'UVIndex', 2),
      sm = nl ? null : smoothNormals(P, faces);
    const corners = [],
      tris = [];
    faces.forEach((fc, fi) => {
      const b = corners.length;
      fc.forEach((v, k) => {
        const n = nl ? nl(pvs[fi][k], v, fi) : [sm[v * 3], sm[v * 3 + 1], sm[v * 3 + 2]],
          u = ul ? ul(pvs[fi][k], v, fi) : [0, 0];
        corners.push([v, P[v * 3], P[v * 3 + 1], -P[v * 3 + 2], n[0], n[1], -n[2], u[0], 1 - u[1]]);
      });
      for (let k = 1; k + 1 < fc.length; k++) tris.push([b, b + k + 1, b + k]);
    });
    out.push({
      name: clean(m?.props[1] ?? g.props[1]),
      matrix: M.map((v, i) => ((i % 4 === 2) !== (i >> 2 === 2) ? -v : v)),
      ...build(c => corners[c], tris),
    });
  }
  return out;
}

export function meshesGLB(b) {
  const jl = b.readUInt32LE(12),
    j = JSON.parse(b.toString('utf8', 20, 20 + jl)),
    bin = b.subarray(28 + jl),
    out = [];
  const acc = i => {
    const a = j.accessors[i],
      v = j.bufferViews[a.bufferView],
      n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type],
      sz = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType],
      st = v.byteStride || n * sz,
      o = (v.byteOffset || 0) + (a.byteOffset || 0),
      r = [];
    for (let k = 0; k < a.count; k++)
      for (let c = 0; c < n; c++) {
        const q = o + k * st + c * sz;
        r.push(
          sz === 1
            ? bin[q]
            : sz === 2
              ? bin.readUInt16LE(q)
              : a.componentType === 5126
                ? bin.readFloatLE(q)
                : bin.readUInt32LE(q),
        );
      }
    return r;
  };
  const walk = (ni, m) => {
    const n = j.nodes[ni];
    const l =
      n.matrix ||
      mul(
        mul(
          trans(...(n.translation || [0, 0, 0])),
          quat(...(n.rotation ? [n.rotation[3], ...n.rotation.slice(0, 3)] : [1, 0, 0, 0])),
        ),
        scale(...(n.scale || [1, 1, 1])),
      );
    m = mul(m, l);
    if (n.mesh !== undefined)
      for (const pr of j.meshes[n.mesh].primitives) {
        const P = acc(pr.attributes.POSITION),
          idx = pr.indices !== undefined ? acc(pr.indices) : P.map((_, i) => i).slice(0, P.length / 3),
          N = pr.attributes.NORMAL !== undefined ? acc(pr.attributes.NORMAL) : P.map(() => 0),
          U = pr.attributes.TEXCOORD_0 !== undefined ? acc(pr.attributes.TEXCOORD_0) : new Array((P.length / 3) * 2).fill(0);
        for (let i = 2; i < P.length; i += 3) {
          P[i] *= -1;
          N[i] *= -1;
        }
        for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
        out.push({
          name: n.name || '',
          matrix: m.map((v, i) => ((i % 4 === 2) !== (i >> 2 === 2) ? -v : v)),
          pos: P,
          nrm: N,
          uv: U,
          idx,
          src: [],
        });
      }
    for (const c of n.children || []) walk(c, m);
  };
  for (const n of j.scenes[j.scene || 0].nodes) walk(n, I());
  return out;
}
