import * as THREE from 'three';

export function drawPicture(renderer, scene, camera, shoot, { back, backColor, frame, size }) {
  const old = renderer.getSize(new THREE.Vector2()),
    ratio = renderer.getPixelRatio(),
    cam = camera.clone(),
    max = Math.min(+size, renderer.capabilities.maxTextureSize);
  const c = document.createElement('canvas'),
    x = c.getContext('2d', { willReadFrequently: true });
  const take = (w, h) => {
    renderer.setSize(w, h, false);
    shoot(() => renderer.render(scene, cam));
    c.width = w;
    c.height = h;
    x.drawImage(renderer.domElement, 0, 0);
  };
  const fit = (w, h) => [w, h].map(v => Math.max(1, Math.round((v * max) / Math.max(w, h))));
  renderer.setPixelRatio(1);
  try {
    if (frame === 'crop') {
      const w = Math.round(old.x),
        h = Math.round(old.y);
      take(w, h);
      const d = x.getImageData(0, 0, w, h).data;
      let l = w,
        t = h,
        r = -1,
        b = -1;
      for (let i = 3, n = 0; i < d.length; i += 4, n++)
        if (d[i] > 8) {
          l = Math.min(l, n % w);
          r = Math.max(r, n % w);
          t = Math.min(t, Math.floor(n / w));
          b = Math.floor(n / w);
        }
      if (r < 0) throw new Error('the character is out of view');
      const pad = Math.ceil(Math.max(r - l, b - t) * 0.04) + 1;
      cam.setViewOffset(w, h, l - pad, t - pad, r - l + 1 + pad * 2, b - t + 1 + pad * 2);
      take(...fit(r - l + 1 + pad * 2, b - t + 1 + pad * 2));
    } else take(...fit(old.x, old.y));
  } finally {
    renderer.setPixelRatio(ratio);
    renderer.setSize(old.x, old.y);
  }
  if (back === 'color') {
    x.globalCompositeOperation = 'destination-over';
    x.fillStyle = backColor;
    x.fillRect(0, 0, c.width, c.height);
  }
  return c;
}
