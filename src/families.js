const RULES = [
  ['Bucket', /^(Carved |Wooden |Paint )?Bucket( of .+)?$/, / ?Bucket( of)? ?/],
  ['Empty Sack', /^(Sack|(Gunny|Hide|Tarp|Burlap) Sack|(Laundry|Mail) Bag)$/, null, /^Container$/],
  ['Filled Sack', /^(Sack of .+|Animal Feed Bag|Grass Bag|Compost Bag|Fertilizer|Bag of .+ Powder)$/, /^(Sack|Bag) of | Bag$/],
  ['Lunchbag', /^(Lunchbag|Paper Bag)$/],
  ['Protective Case', /^(Small )?Protective (Military )?Case/, /Protective |Case( - )?/g],
  ['Bulky Container', /^(Bulky .+ Container|Biohazard Container)$/, /^Bulky | Container$/g],
  ['Instrument Case', /^(Flute|Violin|Trumpet|Saxophone|Guitar) Case/, / Case( -)?/],
  ['Wallet', /^(Hide )?Wallet$/],
  ['Toolbox', /^(Wooden )?Toolbox/],
  ['Basket', /^((Garden|Picnic) )?Basket$/],
  ['Key Ring', /Key Ring( -|$)/, /Key Ring( - )?/],
  ['Box of Food', /^(Box|Pack) of /, /^(Box|Pack) of (Canned )?/, /^Food$/],
  ['Box of First Aid', /^Box of /, /^Box of /, /^First Aid$/],
  ['Box of Rounds', /^Box of .+ Rounds$/, /^Box of | Rounds$/g],
  ['Carton of Rounds', /^Carton of .+ Rounds$/, /^Carton of | Rounds$/g],
  [
    'Box of Supplies',
    /^(Box|Carton) of /,
    /^(Box|Carton) of /,
    /^(Material|Electronics|Light Source|Fishing|Cooking|Container|Gardening)$/,
  ],
  ['Fishing Hook', /^((Bone|Forged) )?Fishing Hook$/, / ?Fishing Hook$/],
  ['Fishing Line', /^(Premium )?Fishing Line$/, / ?Fishing Line$/],
  ['Kettle', /^(Copper )?Kettle$/, / ?Kettle$/],
  ['Mortar and Pestle', /^(Ceramic )?Mortar and Pestle$/, / ?Mortar and Pestle$/],
  ['Paintbrush', /^(Crafted )?Paintbrush$/, / ?Paintbrush$/],
  ['Candle', /^(Lit )?Candle$/, / ?Candle$/],
  ['Smoking Pipe', /^Smoking Pipe( with Tobacco)?$/, /^Smoking Pipe( with )?/],
  ['Can Pipe', /^Can Pipe( with Tobacco)?$/, /^Can Pipe( with )?/],
  ['Sugar', /^(White|Brown) Sugar$/, / Sugar$/],
  ['Vinegar', /^(Jug of |Balsamic |Rice )?Vinegar$/, /( of)? ?Vinegar$/],
  ['Plastic Cutlery', /^Plastic (Fork|Knife|Spoon|Spork)$/, /^Plastic /],

  ['Opened Can', /^(Dented )?(Canned|Unlabeled Can|Water Ration Can).*\(Open\)$|^Can of Water$/, /^Canned | \(Open\)$/g],
  ['Canned Food', /^(Canned |(Dented )?Unlabeled Can|Water Ration Can)/, /^Canned /],
  ['Jar of Vegetables', /^Jar of /, /^Jar of /],
  ['Bowl of Food', /^Bowl (of|with) |^(Salad|Fruit Salad|FruitSaladClay)$/, /^Bowl (of|with) /, /^Food$/],
  ['Pot of Food', null, null, /cookingpot(full|_forged_food)|saucepan_(foodfluid|copper_(pasta|rice))/],
  ['Donut', /Donut$/, / ?Donut$/],
  ['Bagel', /Bagel$/, / ?Bagel$/],
  ['Cookie', /Cookie$/, / ?Cookie$/],
  ['Tray of Cookies', /^Baking Tray with .+ Cookies$/, /^Baking Tray with | Cookies$/g],
  ['Slice of Cake', /Cake Slice$/, / ?Cake Slice$/],
  ['Slice of Pie', /Pie Slice$/, / ?Pie Slice$/],
  ['Muffin', /Muffin$/, / ?Muffin$/],
  ['Frozen Food', null, /^(Bag of|Packaged) /, /frozenfoodbag/],
  ['Dried Beans', null, / \(Dried\)$/, /driedpulses_bag/],
  ['Seasoning', null, / \((Dried|Powdered)\)$/, /worlditems__(seasoning|powderedjar)/],
  ['Dried Herbs', null, / \(Dried\)$/, /driedherbs_generic/],
  ['Pet Food', null, null, /petfoodbag/],
  ['Dip', null, null, /dipjar/],
  ['Fish', null, null, /worlditems__fish_/],
  ['Hot Drink', /^(Hot Drink|HotDrink.*)$/, /^Hot ?Drink/],
  ['Liquor', null, /^Bottle of /, /whiskeybottle|bottle_generic/],
  ['Red Wine', /Red Wine$/, null, /^Food$/],
  ['Drink Can', null, null, /popcan/],
  ['Pet Food', /^Dry (Cat|Dog) Food$/],

  ['Seeds', /^.+ Seeds$/, / Seeds$/, /^Gardening$/],
  ['Garden Spray', null, / Spray$/, /gardenspray/],
  ['Animal Head', / Head$/, / Head$/, /^Animal Part$/],
  ['Animal Skull', /Skull( -.*)?$/, / Skull/, /^Animal Part$/],
  ['Droppings', /(Dung|Droppings)$/, / (Dung|Droppings)$/],
  ['Leather', /Leather( (Half|Quarter))?( \(.*\))?$/, / Leather/, /^Material$/],
  ['Hide', /Hide( \(.*\))?$/, / Hide/, /^Material$/],
  ['Medicinal Herbs', null, null, /medicinalherbsleafbundle/],
  ['Poultice', /Poultice$/, / Poultice$/],

  ['Unfired Clay', / \(Unfired\)$/, /^(Large |Small )?Clay | \(Unfired\)$/g],
  ['Blade', / Blade( Half| Shard)?( \(No Tang\))?$/, / Blade/, /^Material$/],
  ['Tool Head', / (Head|Spearhead)$/, / Head$/, /^Material$/],
  ['Metal Scrap', /^(Copper|Aluminum|Brass|Iron|Steel|Gold|Silver) (Scrap|Fragments)$/],
  ['Grain Sheaf', / Sheaf( \(Dried\))?$/, / Sheaf/],
  ['Needle', /^((Bone|Brass|Forged) )?Needle$/, / ?Needle$/],
  ['Tent', /Tent( Kit)?( \(Packed\))?$/, null, /^Camping$/],
  ['Teddy Bear', /^(Crafted .+ )?Teddy Bear$/, / ?Teddy Bear$/],
  ['Fabric Roll', /Fabric Roll$/, / Fabric Roll$/],
  ['Mold', / (Mold|Cast)$/, / Mold$/],
  ['Ingot', / Ingot( \(Pierced\))?$/, / Ingot/],
  ['Metal Block', /^(Steel|Iron) (Block|Chunk)( \(Pierced\))?$/],
  ['Metal Piece', /^(Steel|Iron) (Bar Quarter|Piece)$/],
  ['Metal Sheet', /^(Gold|Silver|Steel|Copper|Brass|Aluminum|Iron) Sheet$/, / Sheet$/],
  ['Crucible', / Crucible( with .+)?$/, / (Ceramic )?Crucible/],
  ['Ore', / Ore$/, / Ore$/],
  ['Wire Bundle', /Wire Bundle$/, / ?Wire Bundle$/],
  ['Rag Bundle', /(Rag|Strips) Bundle( \(.*\))?$/, / Bundle/],
  ['Clay Pot', /^(Glazed )?(Clay|Ceramic) (Jar|Pot)$/],

  ['Greeting Card', / Card$/, / Card$/, /^Memento$/],
  ['Picture', /^Picture of /, /^Picture of /],
  ['Map', /^Map(:|$)/, /^Map:? ?/],
  ['Document', null, null, /worlditems__paperwork/],
  ['Plush Toy', null, / The .+$/i, /worlditems__(plushie|spiffoplushie)/, /Hood Ornament/],
  ['Goblet', /Goblet$/, / ?Goblet$/],
  ['Coin', / Coin$/, / Coin$/],
  ['Pillow', /Pillow$/, / ?Pillow$/],

  ['Walkie Talkie', /Walkie Talkie$/, / Walkie Talkie$/],
  ['Ham Radio', /Ham Radio$/, / Ham Radio$/],
  ['Radio', / Radio$/, / Radio$/, /^Communications$/],
  ['Sleeping Bag', /Sleeping Bag/, / ?Sleeping Bag/],
  ['Pills', null, null, /pillbottle/],
  ['Metal Cup', /^(Metal|Copper|Gold|Silver) Cup$/, / Cup$/],
  ['Round', / Round$/, / Round$/, /^Ammo$/],
  ['Gun Magazine', / Magazine$/, / Magazine$/, /^Ammo$/],
  ['Car Window', /^(Rear )?Windshield|^(Front|Rear) Window/],
  ['Car Door', /^(Front|Rear|Double Rear) Door/],
  ['Anvil', /Anvil$/, / Anvil$/],

  ...['Aerosol Bomb', 'Fire Bomb', 'Pipe Bomb', 'Smoke Bomb'].map(n => [
    n,
    new RegExp(`^(Remote )?${n}`),
    new RegExp(`${n}( with)? ?`),
  ]),
  ['Noise Maker', /^(Remote )?Noise (Maker|Generator)/, /Noise (Maker|Generator)( with)? ?/],
  ...['Fork', 'Spoon', 'Butter Knife'].map(n => [n, new RegExp(`^(Gold |Silver |Bone |Forged )?${n}$`), new RegExp(` ?${n}$`)]),
];

const built = (name, re = name, pre = 'Broken|Metal|Crafted|Sturdy|Antique') => {
  const x = new RegExp(`^(?:(${pre}) )?${re}(?: with (.+)| - (.+))?$`, 'i');
  return [
    name,
    x,
    t => {
      const [, a, b, c] = x.exec(t);
      return [a, b, c].filter(Boolean).join(', ');
    },
  ];
};
const ARMS = [
  ['Spear', /^(Wooden Spear|Spear with .+)$/, /^(Wooden )?Spear( with )?/],
  ...[
    'Cudgel',
    'Short Bat',
    'Tree Branch',
    'Large Handle',
    'Medium Handle',
    'Plank',
    'Baseball Bat',
    'Bone Club',
    'Field Hockey Stick',
    'Ice Hockey Stick',
    'Table Leg',
    'Chair Leg',
    'Wooden Rod',
    'Bowling Pin',
    'Firewood',
    'Stick',
    'Plunger',
    'Broom',
    'Sword',
    'Simple Sword',
    'Katana',
    'Animal Bone',
    'Iron Pipe',
  ].map(n => built(n)),
  ['Mace', /^(Long )?(Stone )?Mace$/, / ?Mace$/],
  ['Fishing Rod', /^(Makeshift )?Fishing Rod( without Line)?$/, / ?Fishing Rod ?/],
  ['Metal Bar', /^(Iron|Steel) (Bar|Rod)( Half)?$/],
];

const STUFF =
    '(?:Crafted |Improvised )?(?:Burlap|Cotton|Cloth|Sheet|Denim|Rag|Tarp|Garbage Bag|Deer Hide|Fawn Hide|Deerhide|Cowhide|Calfhide|Sheepskin|Hide|Leather Strip|Leather|Twine|Bone|Wood|Wooden|Tire|Magazine|Scrap Metal|Metal|Copper|Gold|Silver|Bronze|Ice Hockey)',
  of = (name, thing = name, extra = '') => [
    name,
    new RegExp(`^(?:${STUFF} ${thing}${extra && '|' + extra})$`),
    new RegExp(` ?${thing.replace('(?: - .+)?', '')}(?: - )?|^Crafted `, 'g'),
  ];
const WEAR = [
  ...['Headsack', 'Headwrap', 'Handwraps', 'Footwraps', 'Bandeau', 'Neck Guard', 'Sling Bag'].map(n => of(n)),
  of('Apron', 'Apron', 'Apron(?: - .+)?'),
  of('Holster', 'Holster', 'Duct Tape Holster|Holster(?: - .+)?'),
  of('Fanny Pack', 'Fanny Pack', 'Fanny Pack'),
  of('Chest Rig', 'Chest Rig', 'Chest Rig'),
  of('Small Backpack', 'Backpack', 'Small (?:Leather |Tarp )?Backpack(?: - .+)?'),
  of('Crafted Tank Top', 'Tank Top'),
  of('Hide Coat', 'Coat(?: - .+)?'),
  of('Crafted Mask', 'Mask'),
  of('Crafted Hat', 'Hat'),
  of('Crafted Satchel', 'Satchel(?: - .+)?'),
  of('Sports Medal'),
  of('Nose Ring'),
  of('Nose Stud'),
  ['Hide Jacket', /^(Hide|Cowhide|Calfhide|Deerhide|Sheepskin) Jacket( - .+)?$/, / Jacket( -)?/],
  ['Crafted Pants', /^(Crafted .+|Sheepskin) Pants$/, /^Crafted | Pants$/g],
  ['Crafted Shirt', /^Crafted .+ Shirt( - .+)?$/, /^Crafted | Shirt( -)?/g],
  ...['Knee-length Dress', 'Long Dress', 'Knee-length Skirt', 'Long Skirt', 'Long Johns', 'Long Johns Bottoms'].map(n => [
    `Crafted ${n}`,
    new RegExp(`^Crafted (Burlap|Cotton|Denim) ${n}( - .+)?$|^Crafted ${n.replace(/ (\w+)$/, ' Denim $1')}( - .+)?$`),
    new RegExp(`^Crafted |${n.split(' ').join('|')}|(?<= ) ?- `, 'g'),
  ]),
  ...['Shoulder', 'Shin', 'Forearm', 'Thigh', 'Body'].map(n => [
    `${n} Armor`,
    new RegExp(`^(?!Bulletproof).+ ${n} Armor$`),
    new RegExp(` ${n} Armor$`),
  ]),
  ['Football Jersey', /Football Jersey$/, / Football Jersey$/],
  ['Ice Hockey Jersey', /Ice Hockey Jersey$/, / ?Ice Hockey Jersey$/],
  ['Animal Necklace', /^(Long )?(Teeth|Tusks?|(Small )?Animal Skulls?) Necklace$/, / Necklace$/],
  ['Duffel Bag', /Duffel Bag( - .+)?$/, / ?Duffel Bag( - )?/],
  ['Framepack', /Framepack( - .+)?$/, / ?Framepack( - )?/],
  ['Jumpsuit', /^Jumpsuit/, /^Jumpsuit( - )?/],
];
const memo = new Map();
export function familyOf(i, meshes) {
  if (
    i.slot ||
    (i.read && !/paperwork/.test(meshes(i))) ||
    i.cat === 'Skill Book' ||
    (i.cloth && /ZedDmg|Wound|Bandage/i.test(i.cat))
  )
    return null;
  if (memo.has(i.id)) return memo.get(i.id);
  const t = i.title || i.name,
    m = meshes(i),
    rule = (i.cloth ? WEAR : i.weapon ? [...ARMS, ...RULES] : RULES).find(
      ([, re, , only, not]) => (!re || re.test(t)) && (!only || only.test(i.cat) || only.test(m)) && !not?.test(t),
    );
  let out = null;
  if (rule) {
    let l = (typeof rule[2] === 'function' ? rule[2](t) : rule[2] ? t.replace(rule[2], x => (/^ .* $/.test(x) ? ' ' : '')) : t)
      .replace(/ {2,}/g, ' ')
      .replace(/^ ?- /, '')
      .trim()
      .replace(/^\((.*)\)$/, '$1')
      .replace('FruitSaladClay', 'Fruit Salad');
    out = { name: rule[0], label: l ? l[0].toUpperCase() + l.slice(1) : 'Plain' };
  }
  memo.set(i.id, out);
  return out;
}
