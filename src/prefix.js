// Text commands such as `kbal` and `kjak 100`. The slash commands work alongside them.
const NAMES = { bal: 'balance', jak: 'klaklok', add: 'addmoney', daily: 'daily', top: 'leaderboard', rules: 'rules', help: 'help', give: 'give', giveaway: 'giveaway', dep: 'deposit', deposit: 'deposit', with: 'withdraw', withdraw: 'withdraw', steal: 'steal', fish: 'fish', fishing: 'fish', bless: 'bless' };
const COMMAND = /^k(bal|jak|add|daily|top|rules|help|giveaway|give|deposit|dep|withdraw|with|steal|fishing|fish|bless)(?![a-z])(.*)$/is;
const AMOUNT = /^#?(\d{1,16})$/;

export const USAGE = {
  klaklok: 'Use `kjak` or `kjak 100` (your bet per tap).',
  addmoney: 'Use `kadd @player 500`.',
  give: 'Use `kgive @player 500`.',
  deposit: 'Use `kdep 500`.',
  withdraw: 'Use `kwith 500`.',
  steal: 'Use `ksteal @player`.',
  giveaway: 'Use `kgiveaway 500` or `kgiveaway 500 10` (prize, then minutes).',
};

// Returns null for ordinary chat, { name, ...args } for a command, or { usage } if the arguments are wrong.
export function parsePrefix(content) {
  const match = COMMAND.exec(content.trim());
  if (!match) return null;
  const name = NAMES[match[1].toLowerCase()];
  const args = match[2].trim().split(/\s+/).filter(Boolean);
  if (args.some((a) => AMOUNT.test(a) && !Number.isSafeInteger(Number(AMOUNT.exec(a)[1])))) return { usage: 'That number is too big.' };

  if (name === 'klaklok') {
    if (args.length === 0) return { name };
    const amount = Number(AMOUNT.exec(args[0])?.[1]);
    return args.length === 1 && amount > 0 ? { name, amount } : { usage: USAGE[name] };
  }
  if (name === 'deposit' || name === 'withdraw') {
    const amount = Number(AMOUNT.exec(args[0] ?? '')?.[1]);
    if (args.length === 1 && amount > 0) return { name, amount };
    // "kwith you later" is chat, not a command.
    return args.length > 1 ? null : { usage: USAGE[name] };
  }
  if (name === 'giveaway') {
    const amount = Number(AMOUNT.exec(args[0] ?? '')?.[1]);
    const minutes = args[1] === undefined ? undefined : Number(/^(\d{1,4})m?$/i.exec(args[1])?.[1]);
    const valid = args.length <= 2 && amount > 0 && (minutes === undefined || minutes > 0);
    return valid ? { name, amount, minutes } : { usage: USAGE[name] };
  }
  if (name === 'steal') {
    const player = /^<@!?(\d+)>$/.exec(args[0] ?? '')?.[1];
    return args.length === 1 && player ? { name, player } : { usage: USAGE[name] };
  }
  if (name === 'addmoney' || name === 'give') {
    const player = /^<@!?(\d+)>$/.exec(args[0] ?? '')?.[1];
    const amount = Number(AMOUNT.exec(args[1] ?? '')?.[1]);
    return args.length === 2 && player && amount > 0 ? { name, player, amount } : { usage: USAGE[name] };
  }
  // The others take nothing, so a longer sentence is just chat.
  return args.length ? null : { name };
}
