const SKIP = /test|debug|mannequin|naked|stripper|^bullet$|setup/i;
const NAMES = {
  Gas2Go: 'Gas 2 Go',
  McCoys: "McCoy's",
  Mayor_West_point: 'Mayor of West Point',
  Groucho_Tshirt: 'Groucho T-shirt',
  Hobbo: 'Hobo',
  Waiter_PileOCrepe: "Waiter Pile o' Crepe",
  Waiter_TachoDelPancho: 'Waiter Taco Del Pancho 2',
};
const label = n =>
  NAMES[n] ||
  n
    .replace(/^Costume/, 'Costume_')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/\b0(\d)/, '$1');

export const outfitNames = (cat, sex) =>
  Object.keys(cat.outfits?.[sex] || {})
    .filter(n => !SKIP.test(n))
    .map(n => [n, label(n)])
    .sort((a, b) => a[1].localeCompare(b[1], 'en', { numeric: true }));

const dice = roll => {
  let s = Math.floor(roll * 2147483646) + 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
};
const TOP =
    /^(tshirt|shirt|shortsleeveshirt|tanktop|jersey|sweater|jacket|fullsuit|fulltop|boilersuit|dress|longdress|torso1legs1)/,
  LEGS = /^(pants|shortpants|shortsshort|fullsuit|boilersuit|dress|longdress|skirt|longskirt|torso1legs1)/;

export function dress(cat, sex, name, roll) {
  const { top, pants, items } = cat.outfits[sex][name],
    next = dice(roll),
    any = l => l[Math.floor(next() * l.length)];
  const byCloth = (cat.byCloth ??= new Map(cat.items.filter(i => i.cloth && !i.parts).map(i => [i.cloth, i])));
  const put = i => {
    const c = cat.clothing[i.cloth],
      w = { id: i.id, v: Math.floor(next() * Math.max(1, c.tex.length)) };
    if (c.tint) w.tint = '#' + [0, 0, 0].map(() => Math.floor(60 + next() * 180).toString(16)).join('');
    return w;
  };
  const out = items
    .map(([chance, ...ids]) => [next() < chance, any(ids)])
    .filter(p => p[0] && byCloth.has(p[1]))
    .map(p => byCloth.get(p[1]));
  const plain = re => cat.items.find(i => i.cloth && re.test(i.id));
  if (pants && !out.some(i => LEGS.test(i.loc)))
    out.unshift(plain(/^Base\.Trousers_DefaultTEXTURE_TINT$|^Base\.Trousers$/) || []);
  if (top && !out.some(i => TOP.test(i.loc)))
    out.unshift(plain(/^Base\.Tshirt_DefaultTEXTURE_TINT$|^Base\.Tshirt_WhiteTINT$/) || []);
  return out.filter(i => i.id).map(put);
}
