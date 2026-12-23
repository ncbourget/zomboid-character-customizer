const HARM = { ZedDmg: 'Zombie damage', Wound: 'Wounds', Bandage: 'Bandages' },
  isMakeup = i => /^makeup/.test(i.loc),
  PARTS = ['Hair', 'Beard', 'Makeup', ...Object.values(HARM)],
  partOf = i => (i.kind === 'hair' || i.kind === 'stubble' ? 'Hair' : i.kind ? 'Beard' : isMakeup(i) ? 'Makeup' : HARM[i.cat]);

const WEAR = Object.entries({
    Hats: 'hat fullhat',
    Masks: 'mask maskeyes maskfull',
    Tops: 'tshirt shirt shortsleeveshirt tanktop jersey sweater torsoextravest vesttexture torsoextra',
    Jackets: 'jacket jackethatbulky jacketbulky jacketsuit jackethat bathrobe',
    Pants: 'pants pantsskinny pantsextra shortpants shortsshort',
    'Dresses & skirts': 'dress longdress skirt longskirt',
    Outfits: 'fullsuit fullsuithead fulltop boilersuit torso1legs1',
    Shoes: 'shoes',
    Underwear: 'underwear underwearbottom underweartop underwearextra1 underwearextra2 legs1 socks',
    Gloves: 'hands handsleft',
    Armour:
      'sportshoulderpad sportshoulderpadontop shoulderpadleft torsoextravestbullet gorget cuirass calfleft calflefttexture forearmleft thighleft codpiece elbowleft kneeleft leftarm gaiterleft',
  }),
  ACCESSORIES = Object.entries({
    Glasses: 'eyes lefteye',
    Accessories: '',
    Jewellery: 'leftwrist leftmiddlefinger necklace necklacelong neck ears nose bellybutton',
  }),
  wearOf = new Map(
    [...WEAR, ...ACCESSORIES].flatMap(([name, locs]) =>
      locs
        .split(' ')
        .filter(Boolean)
        .map(l => [l, name]),
    ),
  );
const wearPart = i => (/\bTie\b/.test(i.title || i.name) ? 'Accessories' : wearOf.get(i.loc) || 'Accessories'),
  isAccessory = i => ACCESSORIES.some(a => a[0] === wearPart(i));

const MISC = Object.entries({
    Food: 'Food|Water',
    Kitchen: 'Cooking|Water Container',
    Household: 'Household|Appearance',
    Medical: 'First Aid',
    'Books & maps': 'Literature|Skill Book|Recipe Resource|Cartography',
    Electronics: 'Electronics|Communications|Entertainment',
    Tools: 'Tool|Security',
    'Car parts': 'Vehicle Maintenance',
    Materials: 'Material|Paint',
    Ammo: 'Ammo',
    'Camping & light': 'Camping|Fire Source|Light Source',
    Gardening: 'Gardening',
    'Animals & fishing': 'Animal Part|Corpse|Animal|Fishing|Trapping',
    Furniture: 'Furniture',
    'Toys & keepsakes':
      'Memento|Sports|Musical Instrument|Fox|Bug|Bunny|Duck|Bear|Frog|Badger|Eye|Squirrel|Beaver|Mole|Hedgehog|Dog|Raccoon|Goblin|Teddy Bear|Spider',
    'Junk & other': 'Junk',
  }),
  miscOf = new Map(MISC.flatMap(([name, cats]) => cats.split('|').map(c => [c, name])));
const miscPart = i => {
  const t = i.title || i.name;
  return /key ring|photo album/i.test(t)
    ? 'Toys & keepsakes'
    : /cookie jar/i.test(t)
      ? 'Kitchen'
      : /seed packet/i.test(t)
        ? 'Gardening'
        : miscOf.get(i.cat) || 'Junk & other';
};
const SECTIONS = {
  Body: [PARTS, partOf],
  Clothing: [WEAR.map(w => w[0]), wearPart],
  Accessories: [ACCESSORIES.map(w => w[0]), wearPart],
  Bags: [
    ['On the back', 'Satchels & belts', 'Bags & baskets', 'Cases & boxes'],
    i =>
      i.loc === 'back' || isTank(i)
        ? 'On the back'
        : i.cloth
          ? 'Satchels & belts'
          : /bag\b|sack|purse|basket|pouch|wallet/i.test(i.title || i.name)
            ? 'Bags & baskets'
            : 'Cases & boxes',
  ],
  Weapons: [
    ['Melee', 'Ranged', 'Attachments', 'Explosives'],
    i => (i.slot ? 'Attachments' : i.gun ? 'Ranged' : i.cat === 'Explosives' ? 'Explosives' : 'Melee'),
  ],
  'Misc.': [MISC.map(m => m[0]), miscPart],
};

const isTank = i => i.loc === 'scba',
  isBag = i =>
    i.cat === 'Bag' ||
    i.loc === 'back' ||
    (i.loc === 'satchel' && i.hold === 'bag') ||
    (i.box && !i.cloth && i.cat !== 'Literature' && !/key ring|photo album|cookie jar/i.test(i.title || i.name));
const isWeapon = i =>
  /weapon/i.test(i.cat) || i.cat === 'Explosives' || (i.weapon && i.cat !== 'Hidden' && !/DEV ITEM/.test(i.name));
const onBody = i => !!i.kind || (!!i.cloth && (!!HARM[i.cat] || isMakeup(i))),
  isWorn = i => i.cloth && !onBody(i) && !isBag(i);
const TABS = {
  Body: null,
  Clothing: i => isWorn(i) && !isAccessory(i),
  Accessories: i => isWorn(i) && isAccessory(i),
  Bags: i => isBag(i) || isTank(i),
  Weapons: i => isWeapon(i) && !isBag(i),
  'Misc.': i => !i.cloth && !isWeapon(i) && !isBag(i),
};

const EVERY = Object.keys(SECTIONS),
  tabOf = i => (onBody(i) ? 'Body' : EVERY.find(t => TABS[t]?.(i)));
TABS.Favourites = () => true;
TABS['All items'] = () => true;
SECTIONS['All items'] = [EVERY.flatMap(t => SECTIONS[t][0]), i => SECTIONS[tabOf(i)][1](i)];

export { HARM, isMakeup, onBody, TABS, SECTIONS, EVERY, tabOf };
