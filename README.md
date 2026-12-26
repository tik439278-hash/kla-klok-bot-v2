# Kla Klok Discord bot

The Cambodian three-dice game, played with free coins.

Commands: `/klaklok` (pick a symbol and the dice spin), `/balance`, `/daily`, `/leaderboard`, `/rules`, `/give` (send your coins to a player), `/giveaway` (a random joiner wins a prize from your coins), `/deposit`, `/withdraw` (your bank), `/fish`, `/steal`, `/bless`, and `/addmoney` (server administrators and the bot owner). Coins are the same in every server.

Text commands: `kjak` (or `kjak 100` to bet 100 on your pick), `kbal`, `kgive @player 500`, `kgiveaway 500 10` (prize, minutes), `kadd @player 500` (administrators), `kdep 500`, `kwith 500`, `kfish`, `ksteal @player`, `kbless`, `kdaily`, `ktop`, `krules`, `khelp` (a picture of all commands).
They need **Message Content Intent** switched on under **Bot** in the Discord Developer Portal.

## Setup
1. Create an application at https://discord.com/developers/applications, open **Bot**, and copy the token.
2. Set `DISCORD_TOKEN` (`BOT_TOKEN` also works).
3. `npm start`, then open the invite link printed in the log.

Your symbol shows 45% of the time (`WIN_PERCENT` in `src/game.js`).

Data is SQLite in `./data`, or on the Railway volume if one is attached. Run one instance only.

`npm test` runs the tests.
