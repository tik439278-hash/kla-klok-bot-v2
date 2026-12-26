import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, EmbedBuilder, InteractionContextType, LabelBuilder,
  MessageFlags, ModalBuilder, PermissionFlagsBits, SlashCommandBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SYMBOLS, WIN_PERCENT, rollFor } from './game.js';
import { SPIN_MS, resultImage, spinAnimation } from './images.js';
import { leaderboardImage } from './leaderboard.js';
import { parsePrefix } from './prefix.js';
import {
  BLESSED_STEAL_PERCENT, BLESS_MS, BLESS_WAIT_MS, DAILY_AMOUNT, MAX_COINS, STEAL_MINIMUM, STEAL_PERCENT,
} from './store.js';

const GIVEAWAY_MINUTES = 5;
const MAX_GIVEAWAY_MINUTES = 1440;
// Redraw with `node scripts/draw.mjs` when the commands change.
const HELP_IMAGE = fileURLToPath(new URL('../assets/help.png', import.meta.url));

export const commands = [
  ['klaklok', 'Pick a symbol and spin'],
  ['balance', 'See how many coins you have'],
  ['daily', `Claim ${DAILY_AMOUNT} free coins every 24 hours`],
  ['leaderboard', 'Richest players everywhere'],
  ['rules', 'How to play Kla Klok'],
  ['fish', 'Go fishing for coins, once a minute'],
  ['bless', 'Get a blessing: better fishing and stealing'],
].map(([name, description]) =>
  new SlashCommandBuilder().setName(name).setDescription(description)
    .setContexts(InteractionContextType.Guild).toJSON(),
);

commands.push(
  new SlashCommandBuilder().setName('addmoney').setDescription('Administrators: give coins to a player')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('player').setDescription('Who gets the coins').setRequired(true))
    .addIntegerOption((o) => o.setName('amount').setDescription('How many coins')
      .setMinValue(1).setRequired(true))
    .toJSON(),
  new SlashCommandBuilder().setName('give').setDescription('Give some of your coins to a player')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('player').setDescription('Who gets the coins').setRequired(true))
    .addIntegerOption((o) => o.setName('amount').setDescription('How many coins').setMinValue(1).setRequired(true))
    .toJSON(),
  new SlashCommandBuilder().setName('giveaway').setDescription('Give your coins to a random player who joins')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName('amount').setDescription('Prize, paid from your coins').setMinValue(1).setRequired(true))
    .addIntegerOption((o) => o.setName('minutes').setDescription(`How long people can join (default ${GIVEAWAY_MINUTES})`)
      .setMinValue(1).setMaxValue(MAX_GIVEAWAY_MINUTES))
    .toJSON(),
  new SlashCommandBuilder().setName('steal').setDescription("Try to rob a player's wallet")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('player').setDescription('Who to rob').setRequired(true))
    .toJSON(),
  ...[['deposit', 'Move coins into your bank'], ['withdraw', 'Take coins out of your bank']].map(([name, description]) =>
    new SlashCommandBuilder().setName(name).setDescription(description)
      .setContexts(InteractionContextType.Guild)
      .addIntegerOption((o) => o.setName('amount').setDescription('How many coins').setMinValue(1).setRequired(true))
      .toJSON()),
);

const button = (id, text, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(id).setLabel(text).setStyle(style);

const coins = (n) => n.toLocaleString('en-US');
const QUOTES = [
  'Every sunrise deals a fresh hand. Play it with courage.',
  'The tiger does not rush. Patience wins more than luck.',
  'A small seed grows a great gourd. Start where you are.',
  'The rooster crows again no matter how dark the night was.',
  'Even against the current, the fish keeps swimming. So can you.',
  'Fortune visits those who keep showing up.',
  'Yesterday\'s roll is gone. Today is yours.',
];
const inspire = () => QUOTES[Math.floor(Math.random() * QUOTES.length)];
// A private reply holding one classic embed.
const privateEmbed = (embed) => ({ embeds: [embed], flags: MessageFlags.Ephemeral });
const GOLD = 0xe0a526;
const GREEN = 0x3ba55d;
const RED = 0xd9443a;
const note = (description, color = GOLD) => new EmbedBuilder().setColor(color).setDescription(description);
// A refusal or hint only the player sees.
const ephemeral = (description) => privateEmbed(note(description, RED));

// A card is Discord's "container": it looks like an embed but can hold buttons and pictures.
const card = () => new ContainerBuilder().setAccentColor(0xe0a526);
const text = (content) => (t) => t.setContent(content);
const picture = (name) => (gallery) => gallery.addItems((item) => item.setURL(`attachment://${name}`));
// Mentions inside cards would ping people, so they are switched off.
const cards = (containers, files = []) => ({
  components: containers, files, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] },
});

export function createBot(store, {
  tableMs = 60_000, spinMs = SPIN_MS + 1_000, roll = rollFor, icons = {}, isOwner = () => false,
  pick = (list) => list[randomInt(list.length)],
} = {}) {
  const rounds = new Map(); // round id -> table waiting for its player to pick
  const giveaways = new Map(); // id -> running giveaway
  // Uploaded picture if there is one, otherwise the plain emoji.
  const icon = (key) => icons[key] ?? SYMBOLS[key].emoji;

  function table(round) {
    const keys = Object.keys(SYMBOLS);
    const row = (slice) => new ActionRowBuilder().addComponents(slice.map(
      (k) => button(`kk:${round.id}:bet:${k}`, SYMBOLS[k].name, ButtonStyle.Primary).setEmoji(icon(k)),
    ));
    const container = card()
      .addTextDisplayComponents(text(
        '### Kla Klok ខ្លាឃ្លោក\n' +
        `<@${round.host}>, pick a symbol and the dice spin right away.` +
        (round.stake ? `\nYour bet: **${coins(round.stake)}**` : ''),
      ))
      .addSeparatorComponents((s) => s)
      .addActionRowComponents(row(keys.slice(0, 3)), row(keys.slice(3)));
    if (!round.stake) {
      container.addTextDisplayComponents(text('-# After you pick, type how much you want to bet.'));
    }
    return cards([container]);
  }

  // The box that pops up after tapping a symbol.
  function betForm(round, symbol, balance) {
    return new ModalBuilder()
      .setCustomId(`kk:${round.id}:bet:${symbol}`)
      .setTitle(`Bet on ${SYMBOLS[symbol].name}`)
      .addLabelComponents(
        new LabelBuilder()
          .setLabel('How much do you want to bet?')
          .setDescription(`You have ${balance} coins.`)
          .setTextInputComponent(
            new TextInputBuilder().setCustomId('amount').setStyle(TextInputStyle.Short)
              .setPlaceholder('For example 100').setMaxLength(21).setRequired(true),
          ),
      );
  }

  // Removes a table so it can only be played once.
  function close(round) {
    clearTimeout(round.timer);
    return rounds.delete(round.id);
  }

  async function expire(round) {
    if (!close(round)) return;
    await round.command.editReply(cards([card().addTextDisplayComponents(text('Table closed, no bet was placed.'))]))
      .catch(console.error);
  }

  // Takes the bet and spins at once. The table stays open if the player can't afford it.
  async function play(i, round, symbol, amount) {
    if (!store.placeBet(round.id, i.user.id, symbol, amount)) {
      return i.reply(ephemeral(`Not enough coins. You have ${coins(store.balance(i.user.id))}. Bet less or try /daily.`));
    }
    close(round); // before any await, so a second tap can't bet again
    await i.deferUpdate().catch(console.error);
    return spin(round, symbol);
  }

  async function spin(round, chosen) {
    try {
      // Settle before any network call, so a Discord error can't strand coins.
      const dice = roll(chosen);
      const [result] = store.settle(round.id, dice);
      const show = (containers, files) => round.command.editReply(cards(containers, files));
      const reels = async (draw, name) => ({ attachment: await draw(dice), name });

      // If the animation fails, the result below still goes out.
      try {
        await show(
          [card().addTextDisplayComponents(text('### Spinning…')).addMediaGalleryComponents(picture('spin.gif'))],
          [await reels(spinAnimation, 'spin.gif')],
        );
        await new Promise((r) => setTimeout(r, spinMs));
      } catch (err) {
        console.error(err);
      }

      const { user, symbol, staked, net, balance } = result;
      const outcome = net > 0 ? `You won **${coins(net)}** coins` : `You lost **${coins(-net)}** coins`;
      // The winnings sit under the roll.
      await show(
        [card()
          .addTextDisplayComponents(text(`### ${dice.map((d) => SYMBOLS[d].name).join(' · ')}`))
          .addMediaGalleryComponents(picture('dice.png'))
          .addSeparatorComponents((s) => s)
          .addTextDisplayComponents(text(
            `<@${user}> bet **${coins(staked)}** on ${icon(symbol)} ${SYMBOLS[symbol].name}\n` +
            `${outcome} (balance ${coins(balance)})`,
          ))],
        [await reels(resultImage, 'dice.png')],
      );
    } catch (err) {
      console.error('Round failed', err);
      store.refundRound(round.id);
    }
  }

  function giveawayCard(g, result) {
    const container = card().addTextDisplayComponents(text(
      `### 🎉 Giveaway: ${coins(g.prize)} coins\nFrom <@${g.host}>\n\n` +
      (result ?? `Tap **Join** to enter. The winner is drawn <t:${Math.ceil(g.endsAt / 1000)}:R>.\n` +
        `Joined: **${g.entrants.size}**`),
    ));
    if (!result) {
      container.addActionRowComponents(new ActionRowBuilder().addComponents(
        button(`kkg:${g.id}`, 'Join', ButtonStyle.Success).setEmoji('🎉'),
      ));
    }
    return cards([container]);
  }

  async function startGiveaway(i) {
    const { user, channelId } = i;
    const prize = i.options.getInteger('amount', true);
    const minutes = i.options.getInteger('minutes') ?? GIVEAWAY_MINUTES;
    if (minutes > MAX_GIVEAWAY_MINUTES) return i.reply(ephemeral(`A giveaway can last up to ${MAX_GIVEAWAY_MINUTES} minutes.`));
    if ([...giveaways.values()].some((g) => g.host === user.id && g.channelId === channelId)) {
      return i.reply(ephemeral('You already have a giveaway running here.'));
    }
    const id = `give-${i.id}`;
    // The prize is held like a bet, so a restart hands it back.
    if (!store.placeBet(id, user.id, 'giveaway', prize)) {
      return i.reply(ephemeral(`Not enough coins. You have ${coins(store.balance(user.id))}.`));
    }
    const g = { id, host: user.id, channelId, prize, endsAt: Date.now() + minutes * 60_000, entrants: new Set() };
    giveaways.set(id, g);
    try {
      await i.reply(giveawayCard(g));
      // Edit through the message itself: a slash command's own reply stops being editable after 15 minutes.
      g.message = await i.fetchReply();
    } catch (err) {
      giveaways.delete(id);
      store.refundRound(id);
      throw err;
    }
    g.timer = setTimeout(() => draw(g).catch(console.error), minutes * 60_000);
  }

  async function draw(g) {
    if (!giveaways.delete(g.id)) return;
    clearTimeout(g.timer);
    const winner = g.entrants.size ? pick([...g.entrants]) : undefined;
    // Pay before any network call.
    if (winner) store.awardPrize(g.id, winner);
    else store.refundRound(g.id);
    const result = winner
      ? `🏆 <@${winner}> won **${coins(g.prize)}** coins!\nJoined: **${g.entrants.size}**`
      : 'Nobody joined, so the coins went back to the host.';
    await g.message.edit(giveawayCard(g, result)).catch(console.error);
    if (winner) {
      await g.message.reply({
        content: `<@${winner}>`, // only plain text pings; mentions inside an embed don't
        embeds: [note(`🎉 <@${winner}>, you won **${coins(g.prize)}** coins from <@${g.host}>.`, GREEN)],
        allowedMentions: { users: [winner] },
      }).catch(console.error);
    }
  }

  async function onJoin(i) {
    const g = giveaways.get(i.customId.slice('kkg:'.length));
    if (!g) return i.reply(ephemeral('That giveaway has ended.'));
    if (g.host === i.user.id) return i.reply(ephemeral('You cannot join your own giveaway.'));
    if (g.entrants.has(i.user.id)) return i.reply(ephemeral('You are already in. Good luck.'));
    g.entrants.add(i.user.id);
    return i.update(giveawayCard(g));
  }

  async function onCommand(i) {
    const { channelId, user } = i;
    switch (i.commandName) {
      case 'klaklok': {
        if ([...rounds.values()].some((r) => r.host === user.id && r.channelId === channelId)) {
          return i.reply(ephemeral('You already have a table open here. Pick a symbol on it.'));
        }
        const round = { id: i.id, channelId, host: user.id, command: i, stake: i.stake };
        rounds.set(round.id, round);
        try {
          await i.reply(table(round));
        } catch (err) {
          rounds.delete(round.id);
          throw err;
        }
        round.timer = setTimeout(() => expire(round), tableMs);
        return;
      }
      case 'balance': {
        const { balance, won, lost } = store.totals(user.id);
        const bank = store.bank(user.id);
        const net = won - lost;
        return i.reply(privateEmbed(new EmbedBuilder()
          .setTitle('💰 Your balance')
          .setColor(net < 0 ? 0xd9443a : 0xe0a526)
          .setDescription(`<@${user.id}>, here are your coins.`)
          .addFields(
            { name: '👛 Wallet', value: coins(balance), inline: true },
            { name: '🏦 Bank', value: coins(bank), inline: true },
            { name: 'Total', value: coins(balance + bank), inline: true },
            { name: '📈 Won', value: `+${coins(won)}`, inline: true },
            { name: '📉 Lost', value: `-${coins(lost)}`, inline: true },
            { name: 'Overall', value: `${net > 0 ? '+' : ''}${coins(net)}`, inline: true },
          )));
      }
      case 'daily': {
        const r = store.daily(user.id);
        const embed = new EmbedBuilder().setColor(r.claimed ? 0x3ba55d : 0xe0a526);
        embed.setDescription(r.claimed
          ? `*“${inspire()}”*\n\n<@${user.id}>, **+${coins(DAILY_AMOUNT)}** coins are yours.\nBalance: **${coins(r.balance)}**`
          : `*“Good things come to those who wait.”*\n\nYou already claimed today. Come back <t:${Math.ceil(r.nextAt / 1000)}:R>.`);
        return i.reply(privateEmbed(embed.setTitle(r.claimed ? '🌅 A new day, a new chance' : '⏳ Your next reward is on its way')));
      }
      case 'addmoney': {
        if (!i.memberPermissions?.has(PermissionFlagsBits.Administrator) && !isOwner(user.id)) {
          return i.reply(ephemeral('Only server administrators can add coins.'));
        }
        const player = i.options.getUser('player', true);
        if (player.bot) return i.reply(ephemeral('Bots cannot hold coins.'));
        const amount = i.options.getInteger('amount', true);
        if (amount > MAX_COINS - store.balance(player.id) - store.bank(player.id)) {
          return i.reply(ephemeral(`A player can hold at most ${coins(MAX_COINS)} coins.`));
        }
        const balance = store.addCoins(player.id, amount);
        return i.reply({
          embeds: [note(`<@${user.id}> gave <@${player.id}> **${coins(amount)}** coins.\nBalance: **${coins(balance)}**`, GREEN)
            .setTitle('💵 Coins added')],
          allowedMentions: { parse: [] },
        });
      }
      case 'deposit':
      case 'withdraw': {
        const deposit = i.commandName === 'deposit';
        const amount = i.options.getInteger('amount', true);
        if (!store[i.commandName](user.id, amount)) {
          return i.reply(ephemeral(deposit
            ? `Not enough coins. Your wallet has ${coins(store.balance(user.id))}.`
            : `Not enough coins. Your bank has ${coins(store.bank(user.id))}.`));
        }
        return i.reply(privateEmbed(note(
          `<@${user.id}> ${deposit ? 'deposited' : 'withdrew'} **${coins(amount)}** coins.`, GREEN,
        ).setTitle(deposit ? '🏦 Deposited' : '👛 Withdrawn').addFields(
          { name: '👛 Wallet', value: coins(store.balance(user.id)), inline: true },
          { name: '🏦 Bank', value: coins(store.bank(user.id)), inline: true },
        )));
      }
      case 'fish': {
        const r = store.fish(user.id);
        if (!r.ok) return i.reply(ephemeral(`The fish are hiding. Cast again <t:${Math.ceil(r.nextAt / 1000)}:R>.`));
        return i.reply({
          embeds: [note(
            `<@${user.id}> caught ${r.name} worth **${coins(r.amount)}** coins.` +
            `${r.blessed ? '\n✨ Doubled by your blessing.' : ''}\nWallet: **${coins(r.balance)}**`,
            r.amount ? GREEN : GOLD,
          ).setTitle('🎣 Fishing')],
          allowedMentions: { parse: [] },
        });
      }
      case 'bless': {
        const r = store.bless(user.id);
        if (!r.ok) return i.reply(ephemeral(`You can be blessed again <t:${Math.ceil(r.nextAt / 1000)}:R>.`));
        return i.reply(privateEmbed(note(
          `For ${BLESS_MS / 60_000} minutes (until <t:${Math.ceil(r.until / 1000)}:t>) your fishing pays double ` +
          `and stealing works ${BLESSED_STEAL_PERCENT}% of the time instead of ${STEAL_PERCENT}%.`,
        ).setTitle('✨ You are blessed')));
      }
      case 'steal': {
        const player = i.options.getUser('player', true);
        if (player.bot) return i.reply(ephemeral('Bots cannot hold coins.'));
        if (player.id === user.id) return i.reply(ephemeral('You cannot steal from yourself.'));
        const r = store.steal(user.id, player.id);
        if (r.status === 'poorVictim') {
          return i.reply(ephemeral(`<@${player.id}> has less than ${STEAL_MINIMUM} coins in their wallet.`));
        }
        if (r.status === 'poorThief') {
          return i.reply(ephemeral(`You need at least ${STEAL_MINIMUM} coins in your wallet to try.`));
        }
        if (r.status === 'wait') {
          return i.reply(ephemeral(`Lie low. You can steal again <t:${Math.ceil(r.nextAt / 1000)}:R>.`));
        }
        const stole = r.status === 'stole';
        return i.reply({
          embeds: [note(
            (stole
              ? `<@${user.id}> stole **${coins(r.amount)}** coins from <@${player.id}>.`
              : `<@${user.id}> was caught and paid <@${player.id}> **${coins(r.amount)}** coins.`) +
            `\nWallet: **${coins(r.balance)}**`,
            stole ? GREEN : RED,
          ).setTitle(stole ? '🥷 Clean getaway' : '🚨 Caught')],
          allowedMentions: { parse: [] },
        });
      }
      case 'give': {
        const player = i.options.getUser('player', true);
        if (player.bot) return i.reply(ephemeral('Bots cannot hold coins.'));
        if (player.id === user.id) return i.reply(ephemeral('You cannot give coins to yourself.'));
        const amount = i.options.getInteger('amount', true);
        if (!store.transfer(user.id, player.id, amount)) {
          return i.reply(ephemeral(`Not enough coins. You have ${coins(store.balance(user.id))}.`));
        }
        return i.reply({
          embeds: [new EmbedBuilder().setTitle('🎁 Coins sent').setColor(0x3ba55d)
            .setDescription(`<@${user.id}> gave <@${player.id}> **${coins(amount)}** coins.`)],
          allowedMentions: { parse: [] },
        });
      }
      case 'giveaway':
        return startGiveaway(i);
      case 'leaderboard': {
        const top = store.leaderboard();
        if (!top.length) return i.reply({ embeds: [note('No players yet.')] });
        // Looking up names can take longer than the 3 seconds Discord allows for a first answer.
        await i.deferReply?.();
        const players = await Promise.all(top.map(async ({ user: id, balance }) => {
          const member = await i.guild?.members.fetch(id).catch(() => null);
          // Players from other servers aren't members here, so fall back to their account name.
          const account = member ? null : await i.client?.users.fetch(id).catch(() => null);
          return { name: member?.displayName ?? account?.displayName ?? 'Player', balance };
        }));
        return i.editReply(cards(
          [card().addMediaGalleryComponents(picture('top.png'))],
          [{ attachment: await leaderboardImage(players), name: 'top.png' }],
        ));
      }
      case 'help':
        return i.reply(cards(
          [card().addMediaGalleryComponents(picture('help.png'))],
          [{ attachment: HELP_IMAGE, name: 'help.png' }],
        ));
      case 'rules':
        return i.reply(privateEmbed(note(
          `**Kla Klok** uses 3 dice with six symbols: ${Object.keys(SYMBOLS).map((k) => `${icon(k)} ${SYMBOLS[k].name}`).join(', ')}.\n` +
          'Pick one symbol and the dice spin. If your symbol shows on 1, 2 or 3 dice, you get your bet back plus 1×, 2× or 3× it. ' +
          'If it does not show, you lose that bet. ' +
          `The dice are weighted: your symbol shows ${WIN_PERCENT}% of the time.\n` +
          `Earn more with fishing and stealing. Coins in your bank cannot be stolen. A blessing (every ${BLESS_WAIT_MS / 3_600_000} hour) helps both.\n` +
          'Coins are for fun only and have no money value.',
        )));
    }
  }

  // The table a button or form belongs to, or a reply saying why it can't be used.
  function useTable(i, roundId) {
    const round = rounds.get(roundId);
    if (!round) return { refusal: ephemeral('That table is closed. Type kjak or /klaklok to play.') };
    if (round.host !== i.user.id) {
      return { refusal: ephemeral(`That is <@${round.host}>'s table. Type kjak or /klaklok to open your own.`) };
    }
    return { round };
  }

  async function onBet(i) {
    const [prefix, roundId, , symbol] = i.customId.split(':');
    if (prefix !== 'kk') return;
    // The table may have closed while the player was typing.
    const { round, refusal } = useTable(i, roundId);
    if (refusal) return i.reply(refusal);
    const typed = i.fields.getTextInputValue('amount').replace(/[\s,]/g, '');
    const amount = Number(typed);
    if (!/^\d+$/.test(typed) || !Number.isSafeInteger(amount) || amount < 1) return i.reply(ephemeral('Type a whole number of coins, like 100.'));
    return play(i, round, symbol, amount);
  }

  // Makes a `k...` message look like a slash command, so both run the same code.
  function fromMessage(message, { name, player, amount, minutes }) {
    let sent;
    const reply = async ({ flags = 0, ...payload }) => {
      sent = await message.reply({
        ...payload,
        flags: flags & ~MessageFlags.Ephemeral,
        allowedMentions: { parse: [], repliedUser: false },
      });
    };
    return {
      commandName: name,
      stake: name === 'klaklok' ? amount : undefined,
      id: message.id,
      guildId: message.guildId,
      guild: message.guild,
      memberPermissions: message.member?.permissions,
      client: message.client,
      channelId: message.channelId,
      user: message.author,
      options: { getUser: () => message.mentions.users.get(player), getInteger: (option) => (option === 'minutes' ? minutes : amount) },
      // Text messages can't be private, so "only you" replies are sent as normal replies.
      reply,
      fetchReply: async () => sent,
      // There is nothing to defer for a text message: the first edit is the reply.
      editReply: (payload) => (sent ? sent.edit(payload) : reply(payload)),
    };
  }

  async function onMessage(message) {
    if (!message.inGuild() || message.author.bot || message.webhookId) return;
    const command = parsePrefix(message.content);
    if (!command) return;
    const i = fromMessage(message, command);
    if (command.usage) return i.reply(ephemeral(command.usage));
    if (command.player) {
      if (!i.options.getUser()) return i.reply(ephemeral('I could not find that player.'));
    }
    return onCommand(i);
  }

  async function onButton(i) {
    const [prefix, roundId, action, symbol] = i.customId.split(':');
    if (prefix !== 'kk' || action !== 'bet') return;
    const { round, refusal } = useTable(i, roundId);
    if (refusal) return i.reply(refusal);
    // `kjak 100` already says how much, so no pop-up.
    if (round.stake) return play(i, round, symbol, round.stake);
    return i.showModal(betForm(round, symbol, store.balance(i.user.id)));
  }

  return {
    handleMessage: onMessage,
    async handle(i) {
      if (!i.inGuild()) return;
      if (i.isChatInputCommand()) return onCommand(i);
      if (i.isButton()) return i.customId.startsWith('kkg:') ? onJoin(i) : onButton(i);
      if (i.isModalSubmit()) return onBet(i);
    },
    // Cancels open tables and giveaways, and returns the coins.
    shutdown() {
      for (const round of rounds.values()) clearTimeout(round.timer);
      rounds.clear();
      for (const g of giveaways.values()) clearTimeout(g.timer);
      giveaways.clear();
      store.refundAll();
    },
  };
}
