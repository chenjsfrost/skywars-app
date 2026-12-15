// All game content that isn't code: legions, weapons, upgrade costs, story.

export const MAX_LEVEL = 20;

export const LEGIONS = {
  aegis: {
    name: 'Aegis Concord',
    color: 0xe8c15a,
    css: '#e8c15a',
    rival: 'ashen',
    motto: 'One Heart, one guard.',
    creed: 'Gather every shard and rebuild the Heart, kept safe under a single guard so it can never break again.',
  },
  drift: {
    name: 'Free Drift',
    color: 0x3ad1c0,
    css: '#3ad1c0',
    rival: 'aegis',
    motto: 'Every island its own sky.',
    creed: 'Every island keeps its own shard and answers to no one. Nobody gets to hold the whole sky again.',
  },
  ashen: {
    name: 'Ashen Vow',
    color: 0xd24a3a,
    css: '#d24a3a',
    rival: 'drift',
    motto: 'What broke was a cage.',
    creed: 'The Heart was a cage and it deserved to break. Forge the shards into something new and stronger.',
  },
};

export const BLADE_COLORS = ['#4fd8ff', '#5b7cff', '#a26bff', '#ff5fd0', '#ff5a4a', '#ffa43a', '#ffe24a', '#5dff8a', '#f4f8ff'];

// available:false = shown in the armoury as "coming soon".
export const WEAPONS = [
  { id: 'arcblade', name: 'Arc Blade', kind: 'Two-handed blade', price: 0, available: true, blurb: 'Your starter. Swing to strike, hold guard to block.' },
  { id: 'pistols', name: 'Twin Sparklocks', kind: 'Dual guns', price: 600, mats: { ion: 4 }, available: true, blurb: 'Fast alternating shots at range. Cannot block.' },
  { id: 'shield', name: 'Bulwark & Edge', kind: 'One-hand blade and shield', price: 900, mats: { ion: 6, void: 1 }, available: true, blurb: 'Shorter reach, but the shield stops almost everything in front of you and you keep moving while guarding.' },
  { id: 'fangs', name: 'Paired Fangs', kind: 'Dual one-hand blades', price: 1200, mats: { ion: 4, void: 3 }, available: true, blurb: 'Two short blades, twice the tempo. Light hits, weak guard.' },
  { id: 'staff', name: 'Stormcaller Staff', kind: 'Staff (magic)', price: 2200, mats: { void: 5, core: 1 }, relic: 'heart', available: true, blurb: 'Throws storm orbs that burst and hurt everything nearby. Guard raises a ward.' },
  { id: 'bow', name: 'Galebow', kind: 'Bow and arrows', price: 1600, mats: { ion: 6, void: 3 }, relic: 'sinew', available: true, blurb: 'Hold to draw, release to loose. A full draw hits very hard and passes through enemies.' },
  { id: 'cannon', name: 'Thunderhead Cannon', kind: 'Two-handed heavy gun', price: 3000, mats: { void: 4, core: 3 }, relic: 'coil', available: true, blurb: 'Slow, heavy shells with a wide blast. Cannot block.' },
];

// Relics: one-of-a-kind parts that only strong enemies carry. The best weapons cannot be crafted without one.
export const RELICS = {
  sinew: { name: 'Gale Sinew', from: 'elite raiders', css: '#ffc94a' },
  heart: { name: 'Storm Heart', from: 'bounty targets the scout marks', css: '#ffc94a' },
  coil: { name: 'Thunder Coil', from: 'raid captains', css: '#ffc94a' },
};

export const MATS = {
  ion: { name: 'Ion Shard', plural: 'Ion Shards', css: '#7fd4ff' },
  void: { name: 'Void Crystal', plural: 'Void Crystals', css: '#b58cff' },
  core: { name: 'Star Core', plural: 'Star Cores', css: '#ffd36b' },
};

export const GLOW_TIERS = [
  { level: 0, name: 'Bare edge' },
  { level: 5, name: 'Soft shimmer' },
  { level: 10, name: 'Pulsing aura' },
  { level: 15, name: 'Drifting sparks' },
  { level: 20, name: 'Radiant corona' },
];

// Skybucks to go from level n-1 to level n (n = 1..20). A gentle straight line: 80 at level 1, 1,125 at level 20, about 12,000 in all.
export function upgradeCost(n) {
  return 80 + 55 * (n - 1);
}

// Ingredient needed to reach level n, or null for levels 1-5.
export function upgradeNeed(n) {
  if (n <= 5) return null;
  if (n <= 10) return { mat: 'ion', count: [1, 1, 2, 2, 3][n - 6] };
  if (n <= 15) return { mat: 'void', count: [1, 1, 2, 2, 3][n - 11] };
  return { mat: 'core', count: [1, 1, 1, 2, 2][n - 16] };
}

// Each weapon earns four things from the forge: an ability at level 5 (F, or the Skill button), a passive at 10,
// a stronger ability at 15 and a second passive at 20. cd = ability cooldown in seconds.
export const SKILLS = {
  arcblade: { cd: 8, tiers: [
    { name: 'Blade Throw', text: 'Ability. Hurl the blade: it cuts through everything in a line, then flies back to your hand.' },
    { name: 'Riposte', text: 'Passive. The parry window is half again as long, and counter-strikes hit for x3.2 instead of x2.5.' },
    { name: 'Returning Edge', text: 'Blade Throw cuts a second time on the way back and hits 40% harder.' },
    { name: 'Stormcut', text: 'Passive. Every third swing throws a wave of force that carries the cut out to range.' },
  ] },
  shield: { cd: 7, tiers: [
    { name: 'Shield Bash', text: 'Ability. Charge forward behind the shield, hurting and staggering everything you hit. Breaks a shield-bearer\'s guard.' },
    { name: 'Mirror Guard', text: 'Passive. Bolts and shots you block are thrown back at whoever fired them.' },
    { name: 'Breaker', text: 'Shield Bash reaches further, hits 50% harder and leaves enemies reeling for longer.' },
    { name: 'Bastion', text: 'Passive. Guarding stops all damage from the front, and every parry releases a shockwave.' },
  ] },
  fangs: { cd: 7, tiers: [
    { name: 'Flurry', text: 'Ability. Dash to an enemy and land five strikes in half a second. Nothing can hit you while it lasts.' },
    { name: 'Backstab', text: 'Passive. Hits from behind deal 60% more damage.' },
    { name: 'Frenzy', text: 'Flurry lands eight strikes and the last one staggers.' },
    { name: 'Bloodrush', text: 'Passive. Every kill resets your dodge and speeds up your attacks for three seconds.' },
  ] },
  pistols: { cd: 8, tiers: [
    { name: 'Fan Fire', text: 'Ability. Empty both guns: eight fast shots that find the nearest enemies in front of you on their own.' },
    { name: 'Piercing Rounds', text: 'Passive. Shots carry on through the first enemy and hit the one behind.' },
    { name: 'Deadeye', text: 'Fan Fire looses fourteen shots.' },
    { name: 'Overcharge', text: 'Passive. Every sixth shot is charged: triple damage and a small blast.' },
  ] },
  staff: { cd: 12, tiers: [
    { name: 'Tempest', text: 'Ability. Call lightning down on every enemy near you, hurting and staggering them.' },
    { name: 'Wide Orbs', text: 'Passive. Storm orbs burst 40% wider.' },
    { name: 'Second Strike', text: 'Tempest strikes twice and staggers for longer.' },
    { name: 'Forked Cast', text: 'Passive. Every cast throws two smaller orbs alongside the first.' },
  ] },
  bow: { cd: 10, tiers: [
    { name: 'Arrow Rain', text: 'Ability. Ten arrows fall on the spot you are aiming at, each with a small burst.' },
    { name: 'Quick Draw', text: 'Passive. A full draw takes a third less time.' },
    { name: 'Downpour', text: 'Arrow Rain drops eighteen arrows over a wider area.' },
    { name: 'Split Shot', text: 'Passive. A full draw looses two extra arrows in a fan.' },
  ] },
  cannon: { cd: 12, tiers: [
    { name: 'Barrage', text: 'Ability. Fire three shells in quick succession.' },
    { name: 'Wide Blast', text: 'Passive. Shells burst 35% wider.' },
    { name: 'Bombardment', text: 'Barrage fires five shells.' },
    { name: 'Concussion', text: 'Passive. Every blast staggers what it hits.' },
  ] },
};

// Shown once, the first time each kind turns up.
export const ENEMY_HINTS = {
  vault: 'Turn each mirror until the light runs from the brazier to the lens over the door. Something guards every mirror.',
  ship: 'New: a skyship waits at the south edge of the island. Follow the blue beam to begin the voyage.',
  reef: 'Lightning lands on the marked rings: step out. Bolts hurt enemies too, and a raised rod draws the storm away.',
  bulwark: 'Shield-bearer: it blocks whatever hits its shield. Get behind it, parry it, or strike just after it swings.',
  marksman: 'Marksman: the red line is its aim. Keep moving sideways, dodge the shot, and close the distance.',
  mender: 'Mender: it heals the others for as long as it lives. Kill it first.',
  burner: 'Burner: it runs at you and blows up. Dodge away when it flashes, or kill it early and the blast takes its friends.',
  elite: 'Elite raider: tougher, with a twist of its own. It always drops a Void Crystal and a trinket or a piece of gear.',
  relic: 'A relic. The forge needs it to craft one of the great weapons: look in the Armoury to see which.',
  gear: 'Armour. Each piece you wear cuts the damage you take. Manage it at the forge under Gear.',
  mod: 'Trinkets change your stats on every weapon. Walk over one to pick it up, then manage them at the forge under Trinkets.',
};

export const NPC_NAME = 'Marshal Oru Venn';

// {legion} {rival} {creed} are filled in from the player's choice.
export const INTRO = [
  'Easy, recruit. Eyes up. This is Cinder Dock, the smallest rock still flying {legion} colours.',
  'Sixty years ago the Reach was whole. A thousand islands rode the wind around the Heart, and the Heart held every one of them aloft.',
  'Then came the Sundering. The Heart broke in a single night, and islands fell through the cloud floor with everyone on them.',
  'What is left of it is shards. One shard keeps one island flying. There are more islands than shards.',
  'That sum is the whole war. Three legions, three answers. You chose ours: {creed}',
  'You carry an arc blade and nothing else. Come and find me by the forge when you are ready to earn the rest.',
];

export const QUESTS = [
  {
    title: 'First Edge',
    objective: 'Destroy training drones',
    type: 'drone',
    goal: 5,
    reward: { bucks: 150 },
    offer: [
      'The dock\'s training drones still fly the old patrol pattern. Break five of them. Show me that blade is not decoration.',
      'Hold your guard when they fire. A bolt stings a lot less through a raised blade.',
    ],
    remind: 'Five drones, recruit. They are out past the pillars.',
    done: [
      'Clean enough.',
      'Before the Sundering, drones like those guarded the Heart itself. Nobody knows why they stood down that night.',
      'Take these skybucks to the forge. Every level you pay for stays with you, whatever weapon you carry next.',
    ],
  },
  {
    title: 'Hold the Dock',
    objective: 'Defeat {rival} raiders',
    type: 'raider',
    goal: 6,
    reward: { bucks: 300, ion: 3 },
    offer: [
      '{rival} raiders are riding in on the east wind. They want our shard, the one overhead keeping your boots out of the clouds.',
      'Six of them. They telegraph every swing. Guard, then answer.',
    ],
    remind: 'Raiders are still on the dock. Finish it.',
    done: [
      'The shard is still ours. Good.',
      'When the Heart broke, the old Wardens split over the pieces. Some said gather them. Some said keep what is yours. Some said the Heart deserved to break.',
      'Friends became legions inside a single season. That was sixty years ago, and nobody has changed their mind since.',
      'Ion Shards, from their packs. The forge will ask for them once your weapon passes level five.',
    ],
  },
  {
    title: 'The Raid Captain',
    objective: 'Bring down the raid captain',
    type: 'captain',
    goal: 1,
    escort: 2,
    reward: { bucks: 500, void: 2 },
    offer: [
      'Those raiders had a captain, and the captain carries a Warden\'s log: a record written on the night of the Sundering.',
      'Bring the captain down. I want that log.',
    ],
    remind: 'The captain is still standing. So are you. Fix one of those.',
    done: [
      'Give it here... The log says the Heart did not fail. It was opened. From the inside.',
      'Somebody broke the sky on purpose, recruit. Find out who, and we can end this war instead of merely winning it.',
      'The log names a place: Stormbreak Reef, where a shard of the Heart came down in the storm. Nobody has sailed there and come back.',
      'There is an old skyship rotting at the south mooring. Get her flying, recruit. I still have orders for you here whenever you want the work.',
    ],
  },
];

// Repeatable quest once the story quests run out. n = patrols already completed.
export function patrolQuest(n) {
  const boss = n % 3 === 2;
  return {
    title: 'Dock Patrol ' + (n + 1),
    objective: 'Defeat {rival} raiders',
    type: 'raider',
    goal: 6 + Math.min(n, 4),
    boss,
    hpMul: 1 + Math.min(n, 10) * 0.1,
    reward: { bucks: 250 + 50 * Math.min(n, 15), ion: 2, void: n % 2 === 1 ? 1 : 0, core: boss ? 1 : 0 },
    offer: [
      boss
        ? 'Raiders on the wind again, and a captain with them. Clear the dock.'
        : 'Raiders on the wind again. Clear the dock.',
      'The rest of this season\'s story is still being written. Until then, this is how you earn.',
    ],
    remind: 'Raiders are still on the dock.',
    done: ['Dock is quiet. Here is your cut.'],
  };
}

export const SEASON = 'Season 1: The Sundering';

// ---------------------------------------------------------------- missions (repeatable, after the story quests)
// Every mission has three stages; the player picks a boon after the first and second.
export const MISSION_KINDS = ['purge', 'defend', 'survive', 'hunt', 'nests'];
export function missionQuest(kind, n) {
  const tier = Math.min(n, 15);
  const T = {
    purge: {
      title: 'Clear the Dock', objective: 'Break three waves of {rival} raiders',
      offer: ['{rival} raiders are landing in waves. Break all three.', 'Guard just before a blow lands and you will turn it. Hit back fast after that: an opening does not last.'],
      remind: 'Three waves. You are not done.', done: ['Dock is quiet. Here is your cut.'],
    },
    defend: {
      title: 'Hold the Anchor', objective: 'Keep the shard anchor standing',
      offer: ['They have found the shard anchor south of the dock. If it falls, the island starts to sink.', 'Their sappers will ignore you and go for the anchor. Hit one and it turns on you instead. Hold through three pushes.'],
      remind: 'The anchor, recruit. Stay near it.', done: ['Anchor is holding. So is the island. Take your pay.'],
    },
    survive: {
      title: 'Last Stand', objective: 'Stay on your feet',
      offer: ['A full raiding party is inbound and the relief skiff is late. Nobody is asking you to win. Stay standing until it arrives.', 'Keep moving. A quick sidestep gets you through a blow untouched.'],
      remind: 'Stay alive. That is the whole order.', done: ['Relief is here. You look terrible. Well done.'],
    },
    hunt: {
      title: 'Marked Target', objective: 'Cut through the escort and bring down the target',
      offer: ['{rival} has sent one of their named captains. I want that one off my island.', 'Two escort waves first, then the captain. These ones do not fight like the rest.'],
      remind: 'The target still walks. Fix that.', done: ['One name fewer on their roll. There is a bonus in this for you.'],
    },
    nests: {
      title: 'Burn the Nests', objective: 'Destroy three drone nests',
      offer: ['{rival} have seeded drone nests around the island. Each one hatches drones until it is destroyed.', 'Three nests. Ignore the drones if you must, but break the nests.'],
      remind: 'A nest is still hatching out there.', done: ['The sky is quiet again. Good work.'],
    },
  }[kind];
  return Object.assign({
    kind, mission: true, hpMul: 1 + Math.min(n, 10) * 0.1,
    reward: { bucks: 300 + 60 * tier + (kind === 'hunt' ? 150 : 0), ion: 2, void: n % 2 === 1 || kind === 'hunt' ? 1 : 0, core: n % 3 === 2 ? 1 : 0 },
  }, T);
}

// Boons last for one mission and stack.
export const BOONS = [
  { id: 'chain', name: 'Chain Spark', text: 'Your hits arc to another nearby enemy for 40% damage.' },
  { id: 'leech', name: 'Leech Edge', text: 'Every kill heals you for 8.' },
  { id: 'vigor', name: 'Second Wind', text: 'Heal fully and gain 30 maximum health.' },
  { id: 'tail', name: 'Tailwind', text: 'Move 20% faster and dodge twice as often.' },
  { id: 'thunder', name: 'Thunder Parry', text: 'A perfect parry releases a shockwave that hurts and staggers everything close.' },
  { id: 'heavy', name: 'Heavy Hand', text: 'Deal 25% more damage.' },
  { id: 'bounty', name: 'Bounty', text: 'Kills pay 50% more skybucks.' },
  { id: 'volatile', name: 'Volatile Kills', text: 'Enemies burst when they die, hurting others nearby.' },
  { id: 'quick', name: 'Quick Hands', text: 'Attack 15% faster.' },
  { id: 'iron', name: 'Iron Skin', text: 'Take 20% less damage.' },
  { id: 'keeper', name: 'Combo Keeper', text: 'Your combo lasts twice as long and its damage bonus is doubled.' },
];

// ---------------------------------------------------------------- side characters
export const NPC_INFO = {
  qm: { name: 'Brask Hollin', role: 'Quartermaster' },
  scout: { name: 'Ilsa Renn', role: 'Scout' },
  trader: { name: 'Pell Varrow', role: 'Wind-trader' },
  deserter: { name: 'Kael Orrin', role: 'Deserter' },
};
// Quartermaster's wagers. All but 'camps' are judged on the next mission you finish.
export const CONTRACTS = [
  { id: 'clean', name: 'Clean Hands', text: 'Finish a mission taking less than 40 damage in total.', reward: { void: 2 } },
  { id: 'special', name: 'Specialist', text: 'Finish a mission using only the {weapon}. No swapping.', reward: { bucks: 250, ion: 3 } },
  { id: 'show', name: 'Showman', text: 'Reach a x15 combo during a mission, and finish it.', reward: { core: 1 } },
  { id: 'parry', name: 'Turn the Blade', text: 'Land 4 parries in one mission.', reward: { void: 2 } },
  { id: 'counter', name: 'Answer in Kind', text: 'Land 6 counter-strikes in one mission.', reward: { bucks: 200, void: 1 } },
  { id: 'camps', name: 'Camp Breaker', text: 'Clear 2 enemy camps anywhere on the island.', reward: { bucks: 300, ion: 2 } },
];
export const SCOUT_RUMOURS = [
  'Pell Varrow, the wind-trader, parks a cart north-east of the dock while the sun is up. Good prices, and charms you can carry into a mission.',
  'There is a campfire out past the boulders on the south-west rim that only burns after dusk. One man. He wears {rival} colours and he does not look like he wants a fight.',
  '{rival} camps keep appearing on the grass. Break one and another turns up somewhere else by the next watch. Our people hold the forward post to the west; they would not say no to help.',
];
// The deserter's three errands, each paid in a piece of what really happened.
export const DESERTER = [
  {
    task: 'give',
    ask: [
      'Easy. I am not here to fight. I wore {rival} colours for eleven years and I am done with them.',
      'They cut me for leaving. Bring me two Ion Shards to burn the wound shut, and I will tell you what my officers never tell recruits.',
    ],
    remind: 'Two Ion Shards. Raiders carry them. I will wait; I am not going far like this.',
    done: [
      'That will hold. Sit.',
      'Every legion teaches that the others broke the Heart. I taught it myself. It is the first lesson, and it is a lie in all three tongues.',
      'Wardens from all three creeds stood the Heart-watch on the night of the Sundering. Same wall, same fire. None of them raised a hand against the others until after.',
    ],
    reward: { bucks: 200 },
  },
  {
    task: 'camp',
    ask: [
      'My old squad camps on this island. They carry the watch-roll from that night in a sealed case; I have seen it.',
      'Break one of their camps and bring me what survives the fire.',
    ],
    remind: 'A {rival} camp. Tents, a fire, their banner. Break one.',
    done: [
      'You found the case. Good. Read the roll with me.',
      'Nine Wardens on the Heart-watch. Nine names. Now count the entry marks beside them. Ten went in.',
      'Somebody walked into the Heart chamber that night who was on no legion\'s roll.',
    ],
    reward: { bucks: 200, void: 1 },
  },
  {
    task: 'bounty',
    ask: [
      'There is a last page, and a named captain carries it: who signed the tenth one through the door.',
      'The scout at your dock can find captains like that. Bring one down and come back.',
    ],
    remind: 'A named captain. Ask your scout to mark one.',
    done: [
      'Give it here... It is signed by all three creeds. All three.',
      'They opened the door together, for the tenth. They were not enemies that night, recruit.',
      'Whatever they let in is what broke the sky. Sixty years of war have kept anyone from asking what became of it.',
      'Tell your Marshal. Or do not. I would like to know which of us is braver.',
    ],
    reward: { bucks: 500, core: 1 },
  },
];
export const DESERTER_AFTER = ['I have told you everything I carried. The rest of it is still out there, above the clouds.'];

// ---------------------------------------------------------------- loot: mods
// Enemies sometimes drop a mod. You wear up to four (one slot per five forge levels) and they work with every weapon.
export const RARITY = [
  { name: 'Common', css: '#cfd8e6', color: 0xcfd8e6, mul: 1, scrap: { bucks: 60, ion: 1 }, adj: ['Worn', 'Plain', 'Salvaged', 'Dockside'] },
  { name: 'Rare', css: '#6db8ff', color: 0x4fa8ff, mul: 1.7, scrap: { bucks: 200, ion: 2, void: 1 }, adj: ['Tempered', 'Warden\'s', 'Stormforged', 'Tuned'] },
  { name: 'Legendary', css: '#ffc94a', color: 0xffc94a, mul: 2.5, scrap: { bucks: 600, void: 2, core: 1 }, adj: [] },
];
// min..max is the common roll; rarer mods multiply it. flat = a plain number rather than a percentage.
export const MOD_STATS = {
  dmg: { label: 'damage', noun: 'Edge Coil', min: 0.04, max: 0.07 },
  haste: { label: 'attack speed', noun: 'Quickening Coil', min: 0.03, max: 0.05 },
  hp: { label: 'maximum health', noun: 'Heartplate', min: 8, max: 14, flat: true },
  speed: { label: 'move speed', noun: 'Windstep Fin', min: 0.03, max: 0.05 },
  pay: { label: 'skybucks from kills', noun: 'Gilded Lens', min: 0.08, max: 0.14 },
  skill: { label: 'faster ability cooldown', noun: 'Focus Prism', min: 0.05, max: 0.08 },
  crit: { label: 'chance to hit for double', noun: 'Keen Lens', min: 0.03, max: 0.05 },
};
// Gear: one piece per body slot. Every piece gives armour; rare and legendary pieces add the slot's own stat (a key of MOD_STATS).
export const GEAR_SLOTS = {
  head: { name: 'Head', nouns: ['Helm', 'Visor', 'Hood'], armour: 6, stat: 'crit' },
  shoulders: { name: 'Shoulders', nouns: ['Pauldrons', 'Mantle', 'Spaulders'], armour: 5, stat: 'dmg' },
  body: { name: 'Body', nouns: ['Cuirass', 'Hauberk', 'Coat'], armour: 10, stat: 'hp' },
  arms: { name: 'Arms', nouns: ['Vambraces', 'Gauntlets', 'Bracers'], armour: 4, stat: 'haste' },
  legs: { name: 'Legs', nouns: ['Greaves', 'Tassets', 'Legguards'], armour: 7, stat: 'skill' },
  feet: { name: 'Feet', nouns: ['Boots', 'Sabatons', 'Treads'], armour: 4, stat: 'speed' },
};
export const GEAR_LEGEND = ['Wardenforged', 'Skybreaker', 'Sundering', 'Shardbound'];
// What the forge asks to craft a piece of gear, by rarity (common, rare, legendary). Its stats are rolled when it is made.
export const GEAR_RECIPES = [
  { price: 150, mats: { ion: 2 } },
  { price: 500, mats: { ion: 4, void: 2 } },
  { price: 1500, mats: { void: 4, core: 2 } },
];
// Companions: one can be out at a time. dmg scales with forge level like your own blows. side/back: where it waits beside you.
export const COMPANIONS = {
  hound: { name: 'Skyhound', kind: 'Hunter', text: 'Runs down the nearest enemy and bites.', price: 800, mats: { ion: 6, void: 2 }, dmg: 16, cd: 0.8, range: 1.7, speed: 7.5, leash: 16, side: 1.4, back: 1.0,
    skills: [{ lv: 5, name: 'Pounce', text: 'Leaps onto a distant enemy; that bite hits twice as hard.' }, { lv: 10, name: 'Savage', text: 'Every third bite deals triple damage.' }, { lv: 15, name: 'Howl', text: 'Every 20 seconds, blasts and staggers enemies around it.' }] },
  wisp: { name: 'Stormwisp', kind: 'Caster', text: 'Floats at your shoulder and strikes enemies from afar.', price: 1200, mats: { void: 4, core: 1 }, dmg: 11, cd: 1.0, range: 13, speed: 6, leash: 18, side: 0.9, back: 0.3, ranged: true, hover: 1.55,
    skills: [{ lv: 5, name: 'Chain', text: 'Each bolt jumps to a second enemy for 60%.' }, { lv: 10, name: 'Overcharge', text: 'Every fourth bolt deals 2.5 times the damage.' }, { lv: 15, name: 'Tempest', text: 'Every 18 seconds, strikes every enemy in reach.' }] },
  moss: { name: 'Mossback', kind: 'Mender', text: 'Slowly mends your wounds while it is out, and rams what comes close.', price: 1000, mats: { ion: 4, void: 3 }, dmg: 9, cd: 1.6, range: 1.9, speed: 4.2, leash: 12, side: -1.5, back: 1.6, heal: 2.5,
    skills: [{ lv: 5, name: 'Quake', text: 'Its ram hits and staggers everything nearby.' }, { lv: 10, name: 'Bark', text: 'You take 10% less damage while it is out.' }, { lv: 15, name: 'Bloom', text: 'Below 35% health, restores 30% at once (45 s).' }] },
};
export const ARMOUR_K = 120; // damage taken is multiplied by K / (K + armour)
// A legendary mod also carries one blessing permanently. Keys are blessing ids from BOONS.
export const MOD_POWERS = {
  chain: { name: 'Stormheart' },
  leech: { name: 'Leechstone' },
  volatile: { name: 'Emberseed' },
  thunder: { name: 'Thunder Sigil' },
  keeper: { name: 'Keeper\'s Knot' },
  tail: { name: 'Tailwind Feather' },
};
