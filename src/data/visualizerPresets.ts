/*
 * The visualizer's hand-picked presets from butterchurn-presets (the base and
 * Extra packs), screened for blank frames, strobing and frame cost.
 *
 * `key` is the preset's exact name in the pack, so don't tidy it. The order
 * mixes moods so "next" always changes the look. `thumb` is the cell in
 * assets/preset-thumbs.jpg, so entries can be reordered or removed freely.
 */

export const MOODS = ['Cosmic', 'Liquid', 'Neon', 'Symmetry', 'Tunnels', 'Landscapes'] as const;
export type Mood = (typeof MOODS)[number];

export interface PresetInfo {
  key: string;
  title: string;
  author: string;
  mood: Mood;
  thumb: number;
}

/** Layout of the thumbnail sheet. */
export const THUMB_COLS = 6;
export const THUMB_ROWS = 9;

export const PRESETS: PresetInfo[] = [
  { thumb: 0, title: 'Orbital Poles', author: 'Yin', mood: 'Cosmic', key: 'yin - 250 - Artificial poles of the continuum_Phat′s_Orbit_mix' },
  { thumb: 1, title: 'Cauldron', author: 'Geiss', mood: 'Liquid', key: 'Geiss - Cauldron - painterly 2 (saturation remix)' },
  { thumb: 2, title: 'Neon Graffiti', author: 'Flexi & Fishbrain', mood: 'Neon', key: 'flexi + fishbrain - neon mindblob grafitti' },
  { thumb: 3, title: 'Passage', author: 'Cope', mood: 'Symmetry', key: 'Cope - Passage (mandala mix)' },
  { thumb: 4, title: 'Swing Out', author: 'Flexi', mood: 'Tunnels', key: 'flexi - swing out on the spiral' },
  { thumb: 5, title: 'Extreme Heat', author: 'Martin', mood: 'Landscapes', key: 'martin - extreme heat' },
  { thumb: 6, title: 'Red Nebula', author: 'Rovastar, Loadus & Geiss', mood: 'Cosmic', key: 'Rovastar + Loadus + Geiss - Tone-mapped FractalDrop 7c' },
  { thumb: 7, title: 'Liquid Gold', author: 'Martin', mood: 'Liquid', key: 'Martin - liquid arrows' },
  { thumb: 8, title: 'Light Ribbons', author: 'Royal', mood: 'Neon', key: '$$$ Royal - Mashup (197)' },
  { thumb: 9, title: 'Jellyfish Mandala', author: 'Flexi', mood: 'Symmetry', key: 'flexi - jelly fish mandala' },
  { thumb: 10, title: 'Wormhole Pillars', author: 'Unchained & Rovastar', mood: 'Tunnels', key: 'Unchained & Rovastar - Wormhole Pillars (Hall of Shadows mix)' },
  { thumb: 11, title: 'Ember Hall', author: 'Martin', mood: 'Landscapes', key: 'martin - The Bridge of Khazad-Dum' },
  { thumb: 12, title: 'Mirage Sea', author: 'Martin', mood: 'Cosmic', key: 'martin [shadow harlequins shape code] - fata morgana' },
  { thumb: 13, title: 'Ink Current', author: 'Flexi & Geiss', mood: 'Liquid', key: 'Flexi + Geiss - Tokamak mindblob 2.0' },
  { thumb: 14, title: 'Glass Burst', author: 'Flexi, Stahlregen & Geiss', mood: 'Neon', key: 'flexi, stahlregen, geiss + tobias wolfboi - space gelatine burst - mash0000 - chromatidal pool mirror blasphemy' },
  { thumb: 15, title: 'Laser Dome', author: 'Martin & Cope', mood: 'Symmetry', key: 'martin - cope - laser dome' },
  { thumb: 16, title: 'Hurricane', author: 'Rovastar & Geiss', mood: 'Tunnels', key: '_Rovastar + Geiss - Hurricane Nightmare (Posterize Mix)' },
  { thumb: 17, title: 'Steel Spring', author: 'Martin', mood: 'Landscapes', key: 'martin - resonant twister - steel spring' },
  { thumb: 18, title: 'Deep Groove', author: 'Martin', mood: 'Cosmic', key: 'martin - another kind of groove' },
  { thumb: 19, title: 'Silk Plume', author: 'Aderrasi & Geiss', mood: 'Liquid', key: 'Aderrasi + Geiss - Airhandler (Kali Mix) - Canvas Mix' },
  { thumb: 20, title: 'Jelly Parade', author: 'Flexi & Stahlregen', mood: 'Neon', key: 'Flexi + stahlregen - jelly showoff parade' },
  { thumb: 21, title: 'Angel Wings', author: 'Shifter', mood: 'Symmetry', key: 'shifter - feathers (angel wings)_phat_remix relief 2' },
  { thumb: 22, title: 'Escape the Worm', author: 'Shifter', mood: 'Tunnels', key: 'shifter - escape the worm - Eo.S. + Phat - Before_It_Eats_Your_Brain_Mix_v2' },
  { thumb: 23, title: 'Ghost City', author: 'Martin', mood: 'Landscapes', key: 'martin - ghost city' },
  { thumb: 24, title: 'Cube Trace', author: 'Eo.S. & Phat', mood: 'Cosmic', key: 'Eo.S. + Phat - cubetrace - v2' },
  { thumb: 25, title: 'Molten Glass', author: 'Flexi', mood: 'Liquid', key: 'Flexi - mindblob mix' },
  { thumb: 26, title: 'Machine Code', author: 'Stahlregen, Boz & friends', mood: 'Neon', key: 'Stahlregen & Boz + Eo.S + Geiss + Phat + Rovastar + Zylot - Machine Code [Jelly]' },
  { thumb: 27, title: 'Mandala Chasers', author: 'Phat, Fishbrain & Eo.S.', mood: 'Symmetry', key: 'Phat+fiShbRaiN+Eo.S_Mandala_Chasers_remix' },
  { thumb: 28, title: 'Piercing', author: 'Flexi', mood: 'Tunnels', key: 'Flexi - piercing' },
  { thumb: 29, title: 'Castle in the Air', author: 'Martin', mood: 'Landscapes', key: 'martin - castle in the air' },
  { thumb: 30, title: 'Fractal Drop', author: 'Rovastar, Loadus & Geiss', mood: 'Cosmic', key: 'Rovastar + Loadus + Geiss - FractalDrop (Triple Mix)' },
  { thumb: 31, title: 'Wet Paint', author: 'Geiss', mood: 'Liquid', key: 'Geiss - Cauldron - painterly (saturation remix)' },
  { thumb: 32, title: 'Glass Corridor', author: 'Martin', mood: 'Neon', key: 'martin - glass corridor' },
  { thumb: 33, title: 'Astral Projection', author: 'Flexi & Martin', mood: 'Symmetry', key: 'Flexi + Martin - astral projection' },
  { thumb: 34, title: 'Spiral Infusion', author: 'Flexi', mood: 'Tunnels', key: 'flexi - infused with the spiral (jelly 4.x cn)' },
  { thumb: 35, title: 'Electric Reef', author: 'Martin, Fishbrain & Flexi', mood: 'Landscapes', key: 'martin, fishbrain + flexi - mandelbox explorer v1 Eo.S. optimize [bipolar witchcraft mix]' },
  { thumb: 36, title: 'Star Ornament', author: 'Zylot', mood: 'Cosmic', key: 'Zylot - Star Ornament' },
  { thumb: 37, title: 'Varnish', author: 'Cope, Martin & Flexi', mood: 'Liquid', key: 'cope, martin + flexi - the slickery of alternative varnish' },
  { thumb: 38, title: 'Acid Etching', author: 'Flexi', mood: 'Neon', key: 'Flexi - smashing fractals [acid etching mix]' },
  { thumb: 39, title: 'Area 51', author: 'Flexi', mood: 'Symmetry', key: 'Flexi - area 51' },
  { thumb: 40, title: 'Slate Bloom', author: 'Flexi', mood: 'Tunnels', key: 'flexi - mom, why the sky looks different today' },
  { thumb: 41, title: 'The Pond', author: 'Martin', mood: 'Landscapes', key: 'martin - Flexis swarm in Martins pond [not yet a boid implementation] ' },
  { thumb: 42, title: 'Solar Poles', author: 'Yin', mood: 'Cosmic', key: 'yin - 253 - Artificial poles of the continuum (remix #3)' },
  { thumb: 43, title: 'Smoke Signal', author: 'Aderrasi & Geiss', mood: 'Liquid', key: 'Aderrasi + Geiss - Airhandler (Kali Mix) - Painterly Tendrils Colorfast' },
  { thumb: 44, title: 'Afterglow', author: 'Royal', mood: 'Neon', key: '$$$ Royal - Mashup (177)' },
  { thumb: 45, title: 'Far Away', author: 'Rce-ordinary & Flexi', mood: 'Symmetry', key: 'rce-ordinary + flexi - far away distance (custom beat detection + bipolar colour ghost mix)' },
  { thumb: 46, title: 'Million Miles', author: 'Rovastar', mood: 'Tunnels', key: 'Rovastar - A Million Miles From Earth (Wormhole Mix)' },
  { thumb: 47, title: 'Crystal Growth', author: 'Flexi & Amandio C', mood: 'Landscapes', key: 'flexi + amandio c - organic' },
  { thumb: 48, title: 'Blue Filament', author: 'Rovastar', mood: 'Cosmic', key: 'Rovastar - Trippy Sperm (Jelly)' },
  { thumb: 49, title: 'Petri Garden', author: 'Flexi & Amandio C', mood: 'Liquid', key: 'flexi + amandio c - organic [random mashup]' },
  { thumb: 50, title: 'Live Wire', author: 'Martin, Flexi & Fishbrain', mood: 'Neon', key: 'martin, flexi, fishbrain + sto - enterstate [random mashup]' },
  { thumb: 51, title: 'Moebius', author: 'Rovastar & Flexi', mood: 'Symmetry', key: 'Rovastar + Flexi - Hurricane Nightmare (Moebius Mix)' },
  { thumb: 52, title: 'Dark Tides', author: 'Shifter', mood: 'Tunnels', key: 'shifter - dark tides bdrv mix 2' },
  { thumb: 53, title: 'Forest Core', author: 'Unchained', mood: 'Landscapes', key: 'Unchained - Unified Drag 2' },
];
