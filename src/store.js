import { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';
import { payout } from './game.js';

export const START_BALANCE = 1000;
export const DAILY_AMOUNT = 500;
// There is no limit on adding coins short of the largest whole number JavaScript counts exactly.
export const MAX_COINS = Number.MAX_SAFE_INTEGER;
const DAY_MS = 24 * 60 * 60 * 1000;

export const FISH_WAIT_MS = 60_000;
export const STEAL_WAIT_MS = 10 * 60_000;
export const BLESS_WAIT_MS = 60 * 60_000;
export const BLESS_MS = 10 * 60_000; // how long a blessing lasts
export const STEAL_PERCENT = 40;
export const BLESSED_STEAL_PERCENT = 60;
export const STEAL_MINIMUM = 100; // both sides need this much in their wallet
// Out of 100 casts. Coins are drawn between min and max.
const CATCHES = [
  { chance: 15, name: '🥾 an old boot', min: 0, max: 0 },
  { chance: 50, name: '🐟 a small fish', min: 20, max: 60 },
  { chance: 25, name: '🐠 a big fish', min: 80, max: 150 },
  { chance: 9, name: '🐡 a rare fish', min: 200, max: 400 },
  { chance: 1, name: '💎 a sunken treasure', min: 2000, max: 2000 },
];

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  const createTables = () => db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      user TEXT PRIMARY KEY,
      balance INTEGER NOT NULL CHECK (balance >= 0),
      last_daily INTEGER NOT NULL DEFAULT 0,
      won INTEGER NOT NULL DEFAULT 0,
      lost INTEGER NOT NULL DEFAULT 0,
      bank INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS bets (
      round TEXT NOT NULL, user TEXT NOT NULL,
      symbol TEXT NOT NULL, amount INTEGER NOT NULL,
      PRIMARY KEY (round, user, symbol)
    );
    CREATE TABLE IF NOT EXISTS cooldowns (
      user TEXT NOT NULL, action TEXT NOT NULL, at INTEGER NOT NULL,
      PRIMARY KEY (user, action)
    );
  `);

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };

  // Coins used to be kept per server. Each player keeps the biggest balance they had (adding them up
  // would count the free starting coins once per server). The old rows stay in players_by_server.
  if (columns('players').includes('guild')) {
    tx(() => {
      for (const column of ['won', 'lost']) {
        if (!columns('players').includes(column)) db.exec(`ALTER TABLE players ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`);
      }
      // Hand back bets that were still on a table.
      for (const b of db.prepare('SELECT * FROM bets').all()) {
        db.prepare('UPDATE players SET balance = balance + ? WHERE guild = ? AND user = ?').run(b.amount, b.guild, b.user);
      }
      db.exec('DROP TABLE bets; ALTER TABLE players RENAME TO players_by_server');
      createTables();
      db.exec(`
        INSERT INTO players (user, balance, last_daily, won, lost)
        SELECT user, MAX(balance), MAX(last_daily), SUM(won), SUM(lost) FROM players_by_server GROUP BY user
      `);
    });
  }
  createTables();
  if (!columns('players').includes('bank')) db.exec('ALTER TABLE players ADD COLUMN bank INTEGER NOT NULL DEFAULT 0');

  const player = (user) => {
    db.prepare('INSERT OR IGNORE INTO players (user, balance) VALUES (?, ?)').run(user, START_BALANCE);
    return db.prepare('SELECT balance, bank, last_daily, won, lost FROM players WHERE user = ?').get(user);
  };
  const credit = (user, amount) =>
    db.prepare(`UPDATE players SET balance = MIN(balance + ?, ${MAX_COINS} - bank) WHERE user = ?`).run(amount, user);
  // Moves coins from one of the player's two pockets to the other.
  const move = (user, from, to, amount) =>
    tx(() => {
      if (player(user)[from] < amount) return false;
      db.prepare(`UPDATE players SET ${from} = ${from} - ?, ${to} = ${to} + ? WHERE user = ?`).run(amount, amount, user);
      return true;
    });

  const lastUsed = (user, action) =>
    db.prepare('SELECT at FROM cooldowns WHERE user = ? AND action = ?').get(user, action)?.at ?? 0;
  const used = (user, action, now) =>
    db.prepare('INSERT OR REPLACE INTO cooldowns (user, action, at) VALUES (?, ?, ?)').run(user, action, now);
  const blessed = (user, now) => now - lastUsed(user, 'bless') < BLESS_MS;

  const refund = (where, ...args) =>
    tx(() => {
      const rows = db.prepare(`DELETE FROM bets ${where} RETURNING *`).all(...args);
      for (const b of rows) credit(b.user, b.amount);
      return rows.reduce((sum, b) => sum + b.amount, 0);
    });

  return {
    balance: (user) => player(user).balance,
    bank: (user) => player(user).bank,
    deposit: (user, amount) => move(user, 'balance', 'bank', amount),
    withdraw: (user, amount) => move(user, 'bank', 'balance', amount),

    addCoins: (user, amount) =>
      tx(() => {
        player(user);
        credit(user, amount);
        return player(user).balance;
      }),

    // Moves coins between players. Returns false if the sender can't afford it.
    transfer: (from, to, amount) =>
      tx(() => {
        if (player(from).balance < amount) return false;
        player(to);
        credit(from, -amount);
        credit(to, amount);
        return true;
      }),

    // Hands a giveaway's held coins to the winner, once.
    awardPrize: (round, winner) =>
      tx(() => {
        const rows = db.prepare('DELETE FROM bets WHERE round = ? RETURNING *').all(round);
        player(winner);
        for (const row of rows) credit(winner, row.amount);
        return rows.length > 0;
      }),

    totals: (user) => {
      const { balance, won, lost } = player(user);
      return { balance, won, lost };
    },

    // Takes the coins immediately. Returns false if the player can't afford it.
    placeBet: (round, user, symbol, amount) =>
      tx(() => {
        if (player(user).balance < amount) return false;
        credit(user, -amount);
        db.prepare('INSERT INTO bets (round, user, symbol, amount) VALUES (?, ?, ?, ?)').run(round, user, symbol, amount);
        return true;
      }),

    // Pays out a round once. Returns each player's stake, winnings and new balance.
    settle: (round, dice) =>
      tx(() => {
        const rows = db.prepare('DELETE FROM bets WHERE round = ? RETURNING *').all(round);
        return rows.map((b) => {
          const returned = payout(b.symbol, b.amount, dice);
          const net = returned - b.amount;
          credit(b.user, returned);
          db.prepare(`UPDATE players SET won = MIN(won + ?, ${MAX_COINS}), lost = MIN(lost + ?, ${MAX_COINS}) WHERE user = ?`)
            .run(Math.max(net, 0), Math.max(-net, 0), b.user);
          return { user: b.user, symbol: b.symbol, staked: b.amount, returned, net, balance: player(b.user).balance };
        });
      }),

    refundRound: (round) => refund('WHERE round = ?', round),
    refundAll: () => refund(''),

    daily: (user, now = Date.now()) =>
      tx(() => {
        const { last_daily: last } = player(user);
        if (now - last < DAY_MS) return { claimed: false, nextAt: last + DAY_MS };
        credit(user, DAILY_AMOUNT);
        db.prepare('UPDATE players SET last_daily = ? WHERE user = ?').run(now, user);
        return { claimed: true, balance: player(user).balance };
      }),

    blessed: (user, now = Date.now()) => blessed(user, now),

    bless: (user, now = Date.now()) =>
      tx(() => {
        const nextAt = lastUsed(user, 'bless') + BLESS_WAIT_MS;
        if (now < nextAt) return { ok: false, nextAt };
        used(user, 'bless', now);
        return { ok: true, until: now + BLESS_MS };
      }),

    fish: (user, now = Date.now(), random = randomInt) =>
      tx(() => {
        const nextAt = lastUsed(user, 'fish') + FISH_WAIT_MS;
        if (now < nextAt) return { ok: false, nextAt };
        player(user);
        used(user, 'fish', now);
        let roll = random(100);
        const found = CATCHES.find((c) => (roll -= c.chance) < 0);
        const double = blessed(user, now);
        const amount = (found.min + random(found.max - found.min + 1)) * (double ? 2 : 1);
        credit(user, amount);
        return { ok: true, name: found.name, amount, blessed: double, balance: player(user).balance };
      }),

    // Only wallets can be robbed. A thief who is caught pays the victim what they tried to take.
    steal: (thief, victim, now = Date.now(), random = randomInt) =>
      tx(() => {
        // Looking someone up must not create them, or robbing strangers would make new coins.
        const target = db.prepare('SELECT balance FROM players WHERE user = ?').get(victim);
        if (!target || target.balance < STEAL_MINIMUM) return { status: 'poorVictim' };
        const { balance } = player(thief);
        if (balance < STEAL_MINIMUM) return { status: 'poorThief' };
        const nextAt = lastUsed(thief, 'steal') + STEAL_WAIT_MS;
        if (now < nextAt) return { status: 'wait', nextAt };
        used(thief, 'steal', now);
        // Between 10% and 30% of the victim's wallet.
        const loot = Math.floor(target.balance / 100 * (10 + random(21)));
        const caught = random(100) >= (blessed(thief, now) ? BLESSED_STEAL_PERCENT : STEAL_PERCENT);
        const amount = caught ? Math.min(loot, balance) : loot;
        const [from, to] = caught ? [thief, victim] : [victim, thief];
        credit(from, -amount);
        credit(to, amount);
        return { status: caught ? 'caught' : 'stole', amount, balance: player(thief).balance };
      }),

    leaderboard: () => db.prepare('SELECT user, balance + bank AS balance FROM players ORDER BY balance + bank DESC LIMIT 10').all(),

    close: () => db.close(),
  };
}
