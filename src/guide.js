const STEPS = [
  [
    '#tabs',
    'Pick a tab, then click a tile to put it on. Click it again to take it off. The arrow on a tile has more options, and the star keeps it in Favourites.',
  ],
  ['#view', 'Drag to turn the character, scroll to zoom. The middle mouse button turns it too, and moves the view with Shift.'],
  ['.player', 'Pick a pose here, or switch to Animation and play any of the game animations.'],
  ['#outfits', 'Start from a ready-made outfit from the game, like a police officer or a nurse.'],
  ['#saves', 'Save your characters here, or copy a link to send one to someone.'],
  ['#export', 'Export for Blender, or save a picture.'],
  ['#settings', 'Turn on Mod controls in here to use your own textures and pose the character with a rig.'],
];
const box = document.querySelector('#guide');
let n = 0,
  target;

const button = (text, f) => {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = f;
  return b;
};
function close() {
  target?.classList.remove('pointed');
  box.hidden = true;
  localStorage.setItem('pz-guide', '1');
  removeEventListener('resize', place);
}
function place() {
  const r = target.getBoundingClientRect(),
    { offsetWidth: w, offsetHeight: h } = box,
    seen = r.width > 0;
  const y = r.bottom + h + 12 < innerHeight ? r.bottom + 12 : r.top - h - 12;
  box.style.left = (seen ? Math.max(12, Math.min(r.left, innerWidth - w - 12)) : (innerWidth - w) / 2) + 'px';
  box.style.top = (seen && y > 12 ? y : (innerHeight - h) / 2) + 'px';
}
function go(to) {
  target?.classList.remove('pointed');
  if (to === STEPS.length) return close();
  n = to;
  target = document.querySelector(STEPS[n][0]);
  target.classList.add('pointed');
  target.scrollIntoView({ block: 'nearest' });
  const text = document.createElement('p'),
    count = document.createElement('small'),
    row = document.createElement('div'),
    next = button(n === STEPS.length - 1 ? 'Done' : 'Next', () => go(n + 1));
  text.textContent = STEPS[n][1];
  count.textContent = `${n + 1} of ${STEPS.length}`;
  next.className = 'primary';
  row.append(count, n ? button('Back', () => go(n - 1)) : button('Skip', close), next);
  box.replaceChildren(text, row);
  box.hidden = false;
  place();
  next.focus();
}
export function showGuide() {
  addEventListener('resize', place);
  go(0);
}
box.onkeydown = e => e.key === 'Escape' && close();
