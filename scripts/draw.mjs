// Redraws assets/*.png. Run: node scripts/draw.mjs
import sharp from 'sharp';

const INK = '#2b1b12';
const eye = (x, y, r = 4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}" stroke="none"/>`;

const art = {
  tiger: `
    <circle cx="30" cy="34" r="15" fill="#f08a1c"/><circle cx="98" cy="34" r="15" fill="#f08a1c"/>
    <ellipse cx="64" cy="68" rx="46" ry="43" fill="#f08a1c"/>
    <ellipse cx="64" cy="87" rx="27" ry="21" fill="#fff6e6"/>
    <path d="M57 27 L64 46 L71 27 Z M20 58 L40 65 L20 72 Z M108 58 L88 65 L108 72 Z M38 33 L49 46 L45 30 Z M90 33 L79 46 L83 30 Z" fill="${INK}" stroke="none"/>
    ${eye(46, 62, 6)}${eye(82, 62, 6)}
    <path d="M56 76 H72 L64 86 Z" fill="${INK}"/>
    <path d="M64 86 V94 M64 94 Q55 102 48 94 M64 94 Q73 102 80 94" fill="none"/>`,
  gourd: `
    <path d="M64 24 Q62 10 78 8" fill="none" stroke="#6b4a22" stroke-width="7"/>
    <path d="M64 22 C45 22 42 42 49 53 C53 61 24 70 24 92 C24 112 42 120 64 120 C86 120 104 112 104 92 C104 70 75 61 79 53 C86 42 83 22 64 22 Z" fill="#8fbf2f"/>
    <path d="M68 16 Q94 8 100 32 Q76 38 68 16 Z" fill="#3f8a35"/>
    <path d="M41 84 Q38 100 50 108 M55 34 Q52 40 55 47" fill="none" stroke="#e6f5b0" stroke-width="6"/>`,
  rooster: `
    <path d="M84 68 C92 40 104 24 120 22 C112 34 116 40 122 40 C108 48 112 58 122 60 C108 66 106 78 94 86 Z" fill="#1f7a6d"/>
    <path d="M52 108 V121 H42 M70 108 V121 H80" fill="none" stroke="#e8a21a" stroke-width="6"/>
    <path d="M28 46 C28 30 56 28 56 48 C56 62 66 66 90 66 C102 84 92 110 62 110 C36 110 28 92 32 72 Z" fill="#d9542b"/>
    <path d="M30 34 C24 22 34 16 38 26 C38 10 52 10 50 26 C58 18 66 28 52 36 Z" fill="#d7262b"/>
    <path d="M30 46 L10 54 L31 60 Z" fill="#f4b825"/>
    <path d="M34 62 Q24 82 38 80 Q46 76 40 62 Z" fill="#d7262b"/>
    <path d="M56 80 Q72 70 86 82 Q74 100 56 92 Z" fill="#f4b825"/>
    ${eye(42, 45)}`,
  shrimp: `
    <path d="M34 46 C10 20 40 6 98 14 M42 42 C40 20 72 22 108 32" fill="none" stroke="#c9442a" stroke-width="3"/>
    <path d="M28 50 C40 28 88 30 102 58 C116 86 98 112 70 110 L58 122 L52 106 L40 110 L48 94 C70 96 82 84 76 74 C68 66 48 72 28 62 Z" fill="#f4795b"/>
    <path d="M58 40 Q52 54 56 67 M78 43 Q68 54 70 68 M97 54 L77 74 M107 76 L80 83 M100 99 L74 92" fill="none"/>
    <path d="M42 68 L36 86 M54 68 L52 88 M66 70 L66 86" fill="none" stroke="#c9442a" stroke-width="4"/>
    ${eye(40, 49, 5)}`,
  crab: `
    <path d="M32 80 L10 72 L6 88 M34 92 L14 94 L10 110 M42 100 L30 110 L32 122 M96 80 L118 72 L122 88 M94 92 L114 94 L118 110 M86 100 L98 110 L96 122 M36 66 L24 46 M92 66 L104 46" fill="none" stroke="#b92d22" stroke-width="8"/>
    <path d="M24 50 C2 44 6 10 30 10 L24 28 L40 18 C48 34 40 52 24 50 Z M104 50 C126 44 122 10 98 10 L104 28 L88 18 C80 34 88 52 104 50 Z" fill="#e23f2c"/>
    <path d="M52 64 V46 M76 64 V46" fill="none"/>${eye(52, 44, 7)}${eye(76, 44, 7)}
    <ellipse cx="64" cy="82" rx="38" ry="27" fill="#e23f2c"/>
    <path d="M50 90 Q64 100 78 90" fill="none"/>`,
  fish: `
    <path d="M86 66 L120 34 Q110 66 120 98 Z" fill="#1d6fb8"/>
    <path d="M38 40 Q60 10 84 40 Z M50 92 Q62 118 78 92 Z" fill="#1d6fb8"/>
    <path d="M8 66 C26 28 74 26 98 66 C74 106 26 104 8 66 Z" fill="#35a7e0"/>
    <path d="M42 40 Q56 66 42 92" fill="none"/>
    <path d="M58 52 q10 7 0 14 q10 7 0 14 M73 55 q9 6 0 12 q9 6 0 12" fill="none" stroke="#bfe8fb"/>
    <circle cx="27" cy="58" r="8" fill="#fff"/>${eye(26, 58)}
    <path d="M9 68 L22 73" fill="none"/>`,
};

for (const [name, shapes] of Object.entries(art)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 144 144">
    <rect x="3" y="3" width="138" height="138" rx="24" fill="#fdf0cf" stroke="#b8791b" stroke-width="5"/>
    <g transform="translate(8 8)" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">${shapes}</g>
  </svg>`;
  await sharp(Buffer.from(svg)).png({ palette: true }).toFile(`assets/${name}.png`);
}

// The picture `khelp` sends: the six symbols and every command.
const HELP = [
  ['kjak  or  kjak 100', '/klaklok', 'Pick a symbol and spin (100 = your bet)'],
  ['kbal', '/balance', 'See your coins'],
  ['kgive @player 500', '/give', 'Give your coins to a player'],
  ['kgiveaway 500 10', '/giveaway', 'Prize from your coins, drawn in 10 minutes'],
  ['kdaily', '/daily', 'Claim 500 free coins every 24 hours'],
  ['ktop', '/leaderboard', 'Richest players everywhere'],
  ['krules', '/rules', 'How to play'],
  ['kadd @player 500', '/addmoney', 'Give coins (administrators)'],
  ['kdep 500', '/deposit', 'Move coins into your bank'],
  ['kwith 500', '/withdraw', 'Take coins out of your bank'],
  ['ksteal @player', '/steal', "Try to rob a player's wallet"],
  ['kfish', '/fish', 'Fish for coins, once a minute'],
  ['kbless', '/bless', 'Better fishing and stealing for 10 minutes'],
];
const rows = HELP.map(([text, slash, what], n) => {
  const y = 250 + n * 92;
  return `<rect x="24" y="${y}" width="752" height="80" rx="14" fill="#fdf0cf"/>
    <text x="46" y="${y + 34}" font-size="28" font-weight="bold" fill="${INK}">${text}</text>
    <text x="754" y="${y + 34}" font-size="24" text-anchor="end" fill="#8a5a10">${slash}</text>
    <text x="46" y="${y + 65}" font-size="22" fill="${INK}">${what}</text>`;
}).join('');
const help = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1464" font-family="DejaVu Sans, sans-serif">
  <rect width="800" height="1464" rx="24" fill="#2b1b12"/>
  <text x="400" y="66" font-size="40" font-weight="bold" text-anchor="middle" fill="#e0a526">Kla Klok commands</text>
  ${rows}
</svg>`;
const symbols = await Promise.all(Object.keys(art).map(async (name, n) => ({
  input: await sharp(`assets/${name}.png`).resize(112, 112).toBuffer(), left: 34 + n * 124, top: 108,
})));
await sharp(Buffer.from(help)).composite(symbols).png({ palette: true }).toFile('assets/help.png');
