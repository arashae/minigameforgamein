# کارخونهٔ رُبی · Gamein 8

![Robi on the start screen](robi-title.jpg)

## Play from the root

Run `npm ci`, then `npm run dev` and open the local address printed in the terminal. The Express server handles the same event routes as before. The package has no new runtime dependencies or database migrations. The old `/robi/index.html` preview redirects to the app root and keeps invitation codes.

For a local preview without the event server, run `npm run build` and `npm run preview`. Shared scores will be unavailable. The leaderboard labels the device-only fallback. For a deployment under a prefix, set `VITE_BASE_PATH` at build time and forward the prefixed API paths to the existing Express routes.

![Robi showing when to speed up the truck](robi-shift.jpg)

## The first order

Choose **چالش سریع**. The clock waits for the first tap each round. Tap the tomatoes and wait for five to pile up in front of the kettle. About nine seconds in, Robi suggests moving power to the truck. A well-timed switch ships seven cans against an order of five. Each of the first five earns six coins. Both extra cans earn nine coins apiece.

Tap the powered machine again to return it to normal speed. Number keys 1–4 also work in production order. Escape pauses the game or closes the current dialog. Switching tabs pauses an active round. Players returning for another run skip the introductory hints.

## Two ways to play

Both modes call the existing [simulation](../src/core/simulation.ts), [demand model](../src/core/demandModel.ts) and [economy](../src/core/economy.ts). They use the event's four stations, fixed time step, inventory limits, rewards, prices and shop lock.

- **چالش سریع** ends on the first missed order or after three successful rounds. Friends compare rounds cleared, then cans shipped. Equal results tie. The device keeps the latest 50 quick results. If storage is blocked, results last for the current session. Quick games create no ranked run and submit no score.
- **بقا** keeps the event registration, optional university and major, referral links, score calculation, input checks and leaderboard. Play continues until an order is missed. The results screen supports profile corrections. The trophy on the home screen opens quick records and a button for the survival leaderboard.

The two forms of invitation are independent. A survival referral uses the existing `?ref=` flow. A quick challenge carries a seed, rounds cleared and cans shipped in the URL fragment or a copyable code. The checksum catches typing mistakes. Friend results are self-reported. Quick draws use a fresh seeded random stream per round and guarantee one common upgrade. Prices still depend on the player's own machine levels.

## Reproduce a quick win

Append `#c=G0000-0CRR9` to the app root or paste `G0000-0CRR9` into **کد چالش دارم**. Accept the challenge. For each round, speed up the tomatoes, then switch to the truck after two seconds. Buy only the extra time below. The [regression test](../tests/robi/quick.test.ts) exercises this run with seed 12.

| Round | Seconds | Shipped / required | Coins before shop | Buy | Coins left |
| --- | ---: | ---: | ---: | --- | ---: |
| ۱ | 20 | 7 / 5 | 68 | 3 seconds | 13 |
| ۲ | 23 | 8 / 6 | 67 | 2 seconds | 7 |
| ۳ | 25 | 9 / 7 | 67 | — | 67 |

## Review checks

Run `npm run lint`, `npm test`, then `npm run build`. With Chrome and Playwright available, run `node tests/robi/play.mjs`. It serves the built files on loopback and intercepts API calls with synthetic data. It checks phone and desktop controls, Persian input, sharing, pause, replay, purchases, survival registration, the score payload and leaderboard filters.

Before enabling event traffic, try a real survival run on staging with test data. Confirm the server accepts it, profile edits work, the referral is applied once and the leaderboard refreshes on another device. Verify the event's data handling and retention settings before collecting registrations.

The four original WebP illustrations were generated for this game. [Lalezar and Vazirmatn](../public/robi/assets/OFL.txt) are served locally. Keep the license with the fonts.