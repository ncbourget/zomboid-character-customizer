import * as THREE from 'three';

export function makeFloor() {
  const at = [],
    color = [],
    gap = 0.125,
    n = 9;
  for (let x = -n; x <= n; x++)
    for (let z = -n; z <= n; z++) {
      const far = Math.hypot(x, z) / n;
      if (far > 1) continue;
      at.push(x * gap, 0, z * gap);
      color.push(0.75, 0.8, 0.72, (1 - far) ** 0.8 * (x && z ? 0.6 : 1));
    }
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const d = c.getContext('2d');
  d.fillStyle = '#fff';
  d.arc(16, 16, 14, 0, 7);
  d.fill();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  return new THREE.Points(
    g,
    new THREE.PointsMaterial({
      size: 0.02,
      map: new THREE.CanvasTexture(c),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    }),
  );
}
