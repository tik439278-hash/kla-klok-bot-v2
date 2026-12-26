import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { payout, rollDice } from '../src/game.js';
import { openStore } from '../src/store.js';
import { createBot, commands } from '../src/bot.js';
import { uploadEmojis } from '../src/images.js';
import { leaderboardImage, plainName } from '../src/leaderboard.js';

test('pays 1x, 2x, 3x plus the stake', () => {
  assert.equal(payout('fish', 10, ['crab', 'crab', 'crab']), 0);
  assert.equal(payout('fish', 10, ['fish', 'crab', 'crab']), 20);
  assert.equal(payout('fish', 10, ['fish', 'fish', 'crab']), 30);
  assert.equal(payout('fish', 10, ['fish', 'fish', 'fish']), 40);
  assert.equal(rollDice().length, 3);
  assert.equal(commands.length, 10);
});

function fake(user, extra) {
  const sent = [];
  const send = async (m) => void sent.push(JSON.parse(JSON.stringify(m)));
  return {
    sent, id: 'r1', guildId: 'g', channelId: 'c', user: { id: user },
    reply: send, update: send, editReply: send, showModal: send, deferUpdate: async () => {},
    isModalSubmit: () => false,
    inGuild: () => true,
    isChatInputCommand: () => !!extra.commandName,
    isButton: () => !!extra.customId && !extra.fields,
    ...extra,
  };
}

test('picking a symbol spins and pays at once', async () => {
  const store = openStore(':memory:');
  const bot = createBot(store, { spinMs: 0, roll: () => ['tiger', 'tiger', 'crab'] });
  const open = fake('a', { commandName: 'klaklok' });
  await bot.handle(open);
  // One card, with the two symbol rows inside it.
  assert.equal(open.sent[0].components[0].components.filter((c) => c.type === 1).length, 2);

  const press = async (user, extra = {}) => {
    const i = fake(user, { customId: 'kk:r1:bet:tiger', ...extra });
    await bot.handle(i);
    return i.sent[0];
  };
  const submit = (amount) => press('a', { isModalSubmit: () => true, fields: { getTextInputValue: () => amount } });
  assert.match((await press('b')).embeds[0].description, /<@a>'s table/);
  assert.equal((await press('a')).custom_id, 'kk:r1:bet:tiger'); // asks for the amount
  assert.match((await submit('lots')).embeds[0].description, /whole number/);
  assert.match((await submit('-5')).embeds[0].description, /whole number/);
  assert.match((await submit('5000')).embeds[0].description, /Not enough/);
  await submit(' 100 ');

  assert.deepEqual(store.totals('a'), { balance: 1200, won: 200, lost: 0 });
  assert.equal(open.sent.at(-2).files[0].name, 'spin.gif');
  const result = JSON.stringify(open.sent.at(-1).components);
  assert.match(result, /won \*\*200\*\* coins/);
  assert.equal(open.sent.at(-1).files[0].name, 'dice.png');
  assert.match((await press('a')).embeds[0].description, /closed/);
});

test('uploads symbol pictures once and puts them on the buttons', async () => {
  const uploaded = new Map();
  const application = {
    emojis: {
      fetch: async () => uploaded,
      create: async ({ name }) => {
        const id = String(100000000000000000n + BigInt(uploaded.size));
        const emoji = { id, name, toString: () => `<:${name}:${id}>` };
        uploaded.set(id, emoji);
        return emoji;
      },
      delete: async (id) => uploaded.delete(id),
    },
  };
  uploaded.find = (fn) => [...uploaded.values()].find(fn);
  uploaded.set('1', { id: '1', name: 'kk_fish_00000000' });
  const icons = {};
  await uploadEmojis(application, icons);
  await uploadEmojis(application, icons);
  assert.equal(uploaded.size, 6); // the stale fish picture is gone, nothing uploaded twice

  const open = fake('host', { commandName: 'klaklok' });
  const bot = createBot(openStore(':memory:'), { icons });
  await bot.handle(open);
  assert.match(open.sent[0].components[0].components.find((c) => c.type === 1).components[0].emoji.name, /^kk_tiger_/);
  bot.shutdown();
});

test('administrators and the bot owner can add coins', async () => {
  const store = openStore(':memory:');
  const bot = createBot(store, { isOwner: (id) => id === 'boss' });
  const add = async (user, amount = 250, admin = false) => {
    const i = fake(user, {
      commandName: 'addmoney',
      memberPermissions: { has: () => admin },
      options: { getUser: () => ({ id: 'p' }), getInteger: () => amount },
    });
    await bot.handle(i);
    return i.sent[0].embeds[0].description;
  };
  assert.match(await add('a'), /Only server administrators/);
  assert.equal(store.balance('p'), 1000);
  assert.match(await add('boss'), /1,250/);
  assert.match(await add('mod', 5_000_000_000, true), /5,000,001,250/);
  assert.match(await add('mod', Number.MAX_SAFE_INTEGER, true), /at most/);
  assert.equal(store.balance('p'), 5_000_001_250);
});

test('k text commands', async () => {
  const store = openStore(':memory:');
  const bot = createBot(store, { spinMs: 0, roll: () => ['tiger', 'crab', 'fish'], isOwner: (id) => id === 'boss' });
  const say = async (content, { user = 'host' } = {}) => {
    const sent = [];
    await bot.handleMessage({
      content, id: 'm1', guildId: 'g', channelId: 'c', author: { id: user },
      inGuild: () => true,
      mentions: { users: new Map([['42', { id: '42' }]]) },
      reply: async (p) => {
        sent.push(JSON.stringify(p));
        return { edit: async () => {} };
      },
    });
    return sent[0];
  };
  assert.equal(await say('kbalance please'), undefined);
  assert.equal(await say('kbal is a nice word'), undefined);
  assert.match(await say('KBAL'), /1,000.*Won.*Lost/);
  assert.match(await say('kdaily'), /500\*\* coins are yours/);
  assert.match(await say('kdaily'), /Come back/);
  assert.match(await say('khelp'), /attachment:\/\/help\.png/);
  assert.match(await say('ktop'), /attachment:\/\/top\.png/);
  assert.match(await say('kadd <@42> 500'), /Only server administrators/);
  assert.match(await say('kadd <@42> 500', { user: 'boss' }), /1,500/);
  assert.match(await say('kadd 500', { user: 'boss' }), /Use `kadd/);
  assert.match(await say('kjak abc'), /Use `kjak/);

  assert.match(await say('kjak #100'), /Your bet: \*\*100\*\*/);
  const before = store.balance('host');
  await bot.handle(fake('host', { customId: 'kk:m1:bet:tiger' })); // no pop-up, spins straight away
  assert.equal(store.balance('host'), before + 100);
  bot.shutdown();
});

test('leaderboard picture draws names the fonts can show', async () => {
  assert.equal(plainName('ᵀ³ᶻᶻʸ 🪐'), 'T3zzy');
  assert.equal(plainName('សុខា'), 'សុខា');
  assert.equal(plainName('🔥🔥'), 'Player');
  const png = await leaderboardImage([{ name: '<a&b>', balance: 5 }]);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
});

test('per-server coins become one global balance', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kk-')), 'old.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE players (guild TEXT NOT NULL, user TEXT NOT NULL, balance INTEGER NOT NULL,
    last_daily INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild, user));
    CREATE TABLE bets (round TEXT, guild TEXT, user TEXT, symbol TEXT, amount INTEGER);
    INSERT INTO players (guild, user, balance) VALUES ('g1', 'u', 700), ('g2', 'u', 900), ('g1', 'v', 50);
    INSERT INTO bets VALUES ('r', 'g1', 'u', 'fish', 300);`);
  old.close();
  openStore(path).close();
  const store = openStore(path); // a second start must not convert again
  assert.deepEqual(store.totals('u'), { balance: 1000, won: 0, lost: 0 });
  assert.equal(store.balance('v'), 50);
});

function chat(bot, user) {
  const sent = [];
  const message = {
    reply: async (p) => { sent.push(JSON.stringify(p)); return message; },
    edit: async (p) => { sent.push(JSON.stringify(p)); },
  };
  const say = async (content) => {
    await bot.handleMessage({
      content, id: 'm9', guildId: 'g', channelId: 'c', author: { id: user },
      inGuild: () => true,
      mentions: { users: new Map([['42', { id: '42' }], [user, { id: user }]]) },
      reply: message.reply,
    });
  };
  return { say, sent };
}

test('players give each other coins', async () => {
  const store = openStore(':memory:');
  const a = chat(createBot(store), '7');
  await a.say('kgive <@42> 300');
  assert.equal(store.balance('7'), 700);
  assert.equal(store.balance('42'), 1300);
  await a.say('kgive <@42> 5000');
  assert.match(a.sent.at(-1), /Not enough/);
  await a.say('kgive <@7> 10');
  assert.match(a.sent.at(-1), /yourself/);
  assert.equal(store.balance('7'), 700);
});

test('giveaway: the prize is held, then paid to a joiner or returned', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = openStore(':memory:');
  const bot = createBot(store, { pick: (list) => list[0] });
  const host = chat(bot, 'host');
  const join = async (user) => {
    const i = fake(user, { customId: 'kkg:give-m9' });
    await bot.handle(i);
    return JSON.stringify(i.sent[0]);
  };
  const flush = () => new Promise((r) => setImmediate(r));

  await host.say('kgiveaway 400 2');
  assert.equal(store.balance('host'), 600);
  assert.match(await join('host'), /your own/);
  assert.match(await join('a'), /Joined: \*\*1/);
  assert.match(await join('a'), /already in/);
  t.mock.timers.tick(120_000);
  await flush();
  assert.equal(store.balance('a'), 1400);
  assert.equal(store.balance('host'), 600);
  assert.match(host.sent.at(-1), /you won \*\*400/);
  assert.match(await join('b'), /has ended/);

  await host.say('kgiveaway 100');
  t.mock.timers.tick(5 * 60_000);
  await flush();
  assert.equal(store.balance('host'), 600);

  await host.say('kgiveaway 100');
  bot.shutdown(); // a restart returns the held prize
  assert.equal(store.balance('host'), 600);
});

test('rejects overdraft, refunds on shutdown, daily once a day', async () => {
  const store = openStore(':memory:');
  assert.equal(store.placeBet('r', 'u', 'fish', 1001), false);
  assert.equal(store.placeBet('r', 'u', 'fish', 50), true);
  createBot(store).shutdown();
  assert.equal(store.balance('u'), 1000);
  const now = Date.now();
  assert.equal(store.daily('u', now).balance, 1500);
  assert.equal(store.daily('u', now + 1000).claimed, false);
});

test('bank: deposit and withdraw with k commands, counted on the leaderboard', async () => {
  const store = openStore(':memory:');
  const a = chat(createBot(store), '7');
  await a.say('kdep 600');
  assert.deepEqual([store.balance('7'), store.bank('7')], [400, 600]);
  await a.say('kdep 500');
  assert.match(a.sent.at(-1), /Not enough/);
  await a.say('kwithdraw 100');
  assert.deepEqual([store.balance('7'), store.bank('7')], [500, 500]);
  await a.say('kwith 501');
  assert.match(a.sent.at(-1), /Not enough/);
  await a.say('kbal');
  assert.match(a.sent.at(-1), /Bank.*500.*Total.*1,000/);
  assert.equal(store.leaderboard()[0].balance, 1000);
  const before = a.sent.length;
  await a.say('kwith you later');
  assert.equal(a.sent.length, before);
});
