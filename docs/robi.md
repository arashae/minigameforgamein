# کارخونهٔ رُبی · Robi’s tomato paste factory

![Title screen in Persian](robi-title.jpg)

## Try the build

Run `npm ci`, `npm run build` and `npm run preview`. Append `/robi/index.html` to the preview origin. Add `#c=G0000-0CRR9` to start with a 24-can target. On a subpath deployment, keep the site's base path before `robi/index.html`.

![First shift with a queue and a hint from Robi](robi-shift.jpg)

The standalone entry uses relative asset URLs. Vite copies [the directory](../public/robi) into `dist/robi/` unchanged. It is also possible to serve only that directory from a static host. Preserve the asset paths, UTF-8 encoding and font license. Serve these stable filenames with revalidation when releasing a new version.

The existing event app stays at the root. Registration, referrals, shared scores and admin endpoints do not participate in this mini game. Share its direct URL for a pilot. Removing that URL from event materials and withdrawing the directory rolls the pilot back without a database migration.

Use a tap, the number keys 1–4 in production order, or Tab and Enter to power a machine. Press Escape to pause or resume. No sign-in is required. The first tap starts each shift.

The four original WebP illustrations were made with image generation. The [bundled fonts](../public/robi/assets/OFL.txt) are Lalezar and Vazirmatn.

## Background

Robi introduces Gamein players to an industrial engineering problem they can see and act on in seconds. A faster farm can fill a queue while the truck struggles to ship enough cans. Players choose where to move one burst of extra power, then decide how to spend the proceeds.

These notes describe the redesign of the [original HTML prototype](../public/assets/aistudio/Tomato_Paste_Factory_36938bbc.html). The [original technical design](../public/assets/aistudio/Tomato_Paste_Factory_Platform_Independent_Technical_Design_Document_5a643be6.md) gives the baseline rules, equations and acceptance cases. The changes below take precedence for Robi.

## What changes for players

| Original design | Robi |
| --- | --- |
| A five-step overlay opens on every replay (§§6, 12.4). | The first machine tap applies a boost and starts the clock. Robi gives short cues while the player acts. A replay goes straight to the factory. |
| Moving a boost always requires two taps (§8). | With one charge, tapping a different machine transfers it immediately. Tapping a powered machine releases its charge. |
| The run continues until the player misses a quota (§3). | A quick challenge lasts up to three waves. Survival keeps the original open-ended run. |
| The shop draws offers from unseeded randomness (§18, D6). | A shared seed reproduces the station choices and rarities in both quick shops. |
| English controls, Persian subtitles and a prescribed arrangement of disks (§12). | All player-facing instructions and controls are in Persian. The illustrated production line replaces the prescribed disk layout. |
| Seven preset rivals appear alongside local scores (§14). | Each mode keeps its own local results. A friend's code sets a target for a quick challenge. |

### Teach the line through play

The scene borrows its colors and lettering from vintage Iranian tomato paste labels. A miniature factory overlooks the Alborz mountains. A copper kettle and a blue pickup help players distinguish cooking from shipping at a glance. Robi, the tomato foreman in a yellow hard hat, points out opportunities as the line changes.

The factory runs from farm to cooker to canning machine to truck. Every machine needs a distinct silhouette and a visible response to a tap. Show the queue at the machine that will consume it. Five waiting items mean the upstream machine has to wait for room. An empty queue can leave the next machine idle.

The planning mock illustrates the visual direction. The important test is whether a player can see where work has piled up, tap the right machine and recognize the change in speed. Robi’s cue should leave the four machines, goal and clock visible. Keep challenge codes left to right within the Persian interface.

For example, a player who starts by boosting the farm fills the first queue after nine seconds. Moving the charge to the truck then still gives seven deliveries by 19.6 seconds. That buys the player time to notice the queue before acting. The first wave only requires five cans. The two extra deliveries earn another 18.

## Two modes and one simulation

| Rule | Quick challenge | Survival |
| --- | --- | --- |
| Completion | Clear quotas of 5, 6 and 7 cans in order. | Continue to the next shop after every successful wave. |
| Failure | Missing any quota ends the run. | Same. |
| Ranking | Most waves cleared, then most cans shipped. | Most cash left, then most waves cleared. |
| Sharing | Send a challenge code containing the seed and score. | Local scores only. |

Only completed waves count toward the wave score. Cans shipped and cash earned in a failed wave still count. Quick challenges prioritize output so a player can spend money on improvements without losing points for the purchase. Identical scores are draws. The local list displays the older result first in a tie.

### A reproducible run

For quick seed `12`, boost the farm on the first tick of each wave and transfer to the truck after 120 ticks. Buy only the extra seconds listed here. The [engine test](../tests/robi/engine.test.cjs) exercises this sequence.

| Wave | Time available | Shipped / required | Cash before shopping | Purchase | Cash left |
| --- | ---: | ---: | ---: | --- | ---: |
| 1 | 20 s | 7 / 5 | 68 | 3 seconds for 55 | 13 |
| 2 | 23 s | 8 / 6 | 67 | 2 seconds for 60 | 7 |
| 3 | 25 s | 9 / 7 | 67 | Run complete | 67 |

The result is three waves, 24 cans and 162 earned, with 67 left from the initial 20 plus earnings after purchases. The corresponding invitation code is `G0000-0CRR9`. A friend who clears three waves with 25 cans wins the comparison. Clearing two waves with more cans still falls short.

### Timing and state

[engine.js](../public/robi/engine.js) exposes `Factory` in a browser and through CommonJS. It has no clock, rendering or storage dependencies.

1. Call `Factory.create(mode, seed)` with `quick` or `survival` and an unsigned 32-bit seed. The engine enters `playing`. The interface holds the first tick until the opening machine tap.
2. Apply `Factory.toggle(state, index)` before the next tick. The number of charges is `min(4, 1 + floor(wave / 10))`. Starting on wave 10, if every charge is occupied, a tap on an unpowered machine fails without moving any charge.
3. Advance by one fixed 1/60-second step per `Factory.tick(state)`. The interface owns pause, hidden-tab handling and the frame accumulator. Paused time must never become catch-up ticks.
4. At expiry, the engine enters `lost`, `shop` or `won`. The final tick can complete a delivery. Later ticks have no effect until a new wave starts.
5. In the shop, `Factory.purchaseCost(state, indices, seconds)` quotes the selection. `Factory.buy(state, indices, seconds)` validates it and applies the entire purchase or leaves state untouched. Use `[], 0` to skip. A successful purchase or skip clears queues, unfinished jobs and boosts for the next wave.

A replay of the same decisions needs the same mode, seed, game version, shop purchases and sequence of taps at the same tick boundaries. A seed alone reproduces the shopping opportunities in a quick challenge.

### Production and prices

The core retains §§7–11 of the original design except for the single-charge transfer and quick-shop guarantee.

- The four base cycle times are 2, 2.2, 2 and 2.4 seconds. For levels 1–8, multiply the base by `0.78^(level − 1)`. A powered machine accumulates work twice as fast, including mid-cycle.
- Each tick starts eligible jobs downstream first, then advances all active jobs. Starting a job consumes its input. Completed output becomes available on the next tick. A machine loses any fractional excess work when its job finishes.
- Each wave lasts 20 seconds plus all extra seconds bought in this run. Deliveries earn 6 through quota and 9 each afterward. Reaching quota early leaves the remaining time available to earn bonuses.
- Upgrades start at `30 × 1.6^(current level − 1)`. Common, rare and epic offers grant 1, 2 or 3 levels at price multipliers of 1, 2.5 and 5. Prorate for any levels clipped at level 8, then round to the nearest 5. The next extra second costs `round(15 × 1.22^seconds already owned)`, including seconds selected in this transaction.

### Quotas and the model

The engine computes a reference maximum `M(w)` for each wave. A simulated factory assigns its charges to the busiest machines by remaining work on every tick. Its shop chooses the best projected gain in cans per unit of cash using expected upgrade prices. The model keeps its own money, levels and time. Player choices never change the quota.

```text
fraction(w) = 0.80 + 0.075 × (w − 20) / 5
quota(w)    = clamp(round(fraction(w) × M(w)), 1, M(w))
```

Wave 30 requires 195 of 205 modeled cans. By wave 34 the quota reaches the modeled maximum. The model is a benchmark built from a specific boost strategy and simplified shop. Its synthetic skill distribution cannot predict how real students will perform.

One reference value in §16.1 differs from the prototype. With four level-8 machines and four charges, the slowest machine limits continuous throughput to `2 / (2.4 × 0.78^7)`, about 4.74413 cans per second. The engine uses the formula and prototype behavior in place of the table’s 4.7549.

## Challenge codes and local storage

A separate Mulberry32 stream for each shop starts from `(seed ^ Math.imul(wave, 0x9e3779b9)) >>> 0`. The engine shuffles eligible stations and takes up to three. It draws rarities at 60%, 30% and 10%. In a quick shop with no common roll, one randomly selected offer becomes common. Prices reflect the player's own levels, so a common offer can still exceed the available cash.

[social.js](../public/robi/social.js) encodes a quick result as nine base-32 symbols plus a check character, grouped five and five. The payload holds a version marker, 32 seed bits, two bits for waves cleared and eight bits for cans shipped. The parser accepts a code, a link or an invitation message, including Persian and Arabic-Indic digits. It rejects conflicting valid codes in one message.

- From a local file or localhost, the invitation contains a copyable code. The recipient needs their own copy of the game. Eligible HTTP or HTTPS locations also supply a link with a `#c=` fragment.
- The code carries a self-reported target. Its checksum catches typing errors. Anyone can construct a target, and there is no server to verify the score, synchronize results or notify the sender. Use this for friendly play only.
- Each mode stores its newest 50 completed runs under `robi-scores-v1-quick` or `robi-scores-v1-survival`. Records include mode, seed, cleared waves, shipped cans, remaining money and timestamp. The weekly filter starts Monday at local midnight. If storage is blocked, results stay in memory until the page closes or reloads. An unfinished run has no saved checkpoint.

## Verification

From the repository root, run both [engine](../tests/robi/engine.test.cjs) and [social](../tests/robi/social.test.cjs) suites with Node.js.

```sh
node --test tests/robi/engine.test.cjs tests/robi/social.test.cjs
```

The implementation check passed 14 engine and 10 social tests. Coverage includes the quota vectors, the synthetic 200,000-player model, last-tick deliveries, queue limits, purchase validation, 256 challenge seeds, code parsing, rankings and storage failures. A separate comparison against the supplied HTML matched the first 100 quota and maximum pairs and 279,420 simulation steps over 150 varied waves with the same boost allocations.

### Browser checks before release

With Playwright (including its clock API) and Chrome available, run `node tests/robi/play.mjs` from the project root. Set `ROBI_PAGE=../../dist/robi/index.html` to exercise the production build instead of the public source. The test uses fresh offline contexts. It covers a keyboard and pointer challenge win, matching invitations, a touch survival loss, pauses, upgrades, results and replay. Playwright is only needed for this optional test.

- Let the opening prompt sit for a few seconds. The first tap should grant a boost with the full 20 seconds available. Repeat after a loss and confirm play starts without a tour.
- Use a narrow phone viewport and a desktop keyboard. Check that every machine is reachable, progress is legible while boosted, and the charge state remains clear with sound off and reduced motion enabled.
- Hide the tab during play. Return and check that the time and production line have stayed in sync. Check that a last-second station tap cannot buy a shop item by accident.
- Repeat the sample challenge in a second browser. Compare the target, both shops and the final score. Check that an invitation alone never adds another person to local scores.
