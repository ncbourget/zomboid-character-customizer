import * as THREE from 'three';

export function orbit(camera, controls, dom) {
  const s = new THREE.Spherical(),
    step = v => (Math.round(v / (Math.PI / 4)) * Math.PI) / 4;
  let last = null;
  dom.addEventListener(
    'pointerdown',
    e => {
      if (e.button !== 1 || e.shiftKey || e.ctrlKey || e.metaKey || !controls.enabled) return;
      e.stopImmediatePropagation();
      s.setFromVector3(camera.position.clone().sub(controls.target));
      last = { x: e.clientX, y: e.clientY };
    },
    true,
  );
  window.addEventListener('pointermove', e => {
    if (!last) return;
    if (!(e.buttons & 4)) return (last = null);
    const k = (2 * Math.PI) / dom.clientHeight;
    s.theta -= (e.clientX - last.x) * k;
    s.phi = Math.min(Math.PI, Math.max(0, s.phi - (e.clientY - last.y) * k));
    last = { x: e.clientX, y: e.clientY };
    const t = e.altKey ? new THREE.Spherical(s.radius, step(s.phi), step(s.theta)) : s.clone();
    t.phi = Math.min(Math.PI - 1e-4, Math.max(1e-4, t.phi));
    camera.position.setFromSpherical(t).add(controls.target);
    controls.update();
  });
  window.addEventListener('pointerup', e => {
    if (e.button === 1) last = null;
  });
}
