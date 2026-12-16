# Tomato Paste Factory — Platform-Independent Technical Design Document

| Item | Value |
| --- | --- |
| Document status | Baseline for production reimplementation |
| Source baseline | Single-file web prototype (`Tomato Paste Factory.html`) as currently built |
| Audience | Engineering, design, QA |
| Deployment intent | Platform-independent. The prototype's single-file web deployment is **not** normative; any stack (web, native mobile, desktop, cross-engine) may be used if it satisfies this document. |
| Version | 1.0 |

## 1. Purpose, scope, and how to use this document

### 1.1 Purpose

This document specifies the game so a tech team can implement it from scratch on any platform. It describes **what the game does, the exact rules and numbers, and the required player-visible behaviour**, without prescribing a language, framework, engine, store, or hosting model.

Sections 4–11 are normative for behaviour. Section 12–13 are normative for information and feedback, but visual style may be re-authored per platform. Section 16 defines the tests an implementation MUST pass.

### 1.2 Conventions

- **MUST / SHOULD / MAY** are used in the RFC-2119 sense.
- Time is in seconds; money is a non-negative integer number of dollars.
- `round(x)` is round-half-up. `roundTo5(x)` is `round(x/5)*5`.
- Station indices: `0 Source, 1 Processing, 2 Packaging, 3 Delivery`. Levels start at 1, waves start at 1.
- **Config** means a named tunable that MUST live in data/configuration, not hard-coded in logic, so balance can change without code changes.
- Element names such as `hud-orders-card` refer to the prototype's identifiers for traceability only; production code MUST use its own semantic names.

### 1.3 In scope (baseline behaviour)

- Title/start screen, factory wave screen, between-wave upgrade shop, leaderboard, game-over screen.
- Four-station production line with buffers, timers, deliveries, rewards.
- Overclock charges (tap station to toggle).
- Shop offers (station upgrades by rarity) and permanent extra time purchases.
- Computed wave quotas from the optimal-play demand model (Section 11) arranged so the wave reached by players is normally distributed, with a 5% offset at wave 30.
- First-run interactive tutorial overlay shown on Play.
- Local scores with fixed rival entries for comparison.
- Sound cues with mute; optional haptics.

### 1.4 Out of scope (not in the baseline — do not implement unless product decides separately)

- Eras/visual era progression, upkeep charges, station-details screen, bottom hint panel and bottom time bar (all present in earlier drafts/prototype iterations, removed from the current build).
- Station size growing with level (stations are a fixed size; see §12.3).
- Online accounts, networking, real-money payments, ads.
- Mid-run save/resume. A run exists only in memory; only finished-run scores persist.
- Random events, breakdowns, or timed order arrivals.

## 2. Configuration (normative defaults)

All values below are config. The prototype embeds them in code; production MUST externalise them.

### 2.1 Simulation and economy

| Key | Default | Meaning |
| --- | --- | --- |
| `bufferCap` | 5 | Items held in each inter-station buffer |
| `maxLevel` | 8 | Maximum station level |
| `speedFactor` | 0.78 | Cycle-time multiplier per level |
| `reward` | 6 | Dollars per delivery up to quota |
| `extraReward` | 9 | Dollars per delivery beyond quota |
| `ocMultiplier` | 2 | Speed multiplier while overclocked |
| `startMoney` | 20 | Money at run start |
| `baseCost` | 30 | Upgrade price base |
| `costGrowth` | 1.6 | Upgrade price growth per existing level |
| `timeCost` | 15 | Price of the first extra second |
| `timeStep` | 1.22 | Extra-second price growth per owned second |
| `timeMax` | 999 | Maximum purchasable bonus seconds |
| `baseWaveTime` | 20 | Wave duration before bonus seconds |
| `fixedStep` | 1/60 s | Simulation step |
| `maxFrameDelta` | 0.1 s | Largest frame delta consumed per frame |

### 2.2 Stations

| Index | Name | Base cycle (s) | Role |
| --- | --- | --- | --- |
| 0 | Source | 2.0 | Creates items from nothing |
| 1 | Processing | 2.2 | Consumes buffer 0, produces to buffer 1 |
| 2 | Packaging | 2.0 | Consumes buffer 1, produces to buffer 2 |
| 3 | Delivery | 2.4 | Consumes buffer 2, delivers orders |

Cycle time: `cycle(i, L) = base[i] * speedFactor^(L-1)` (Appendix A).

### 2.3 Shop rarities

| Rarity | Weight | Levels gained | Price multiplier |
| --- | --- | --- | --- |
| Common | 60 | 1 | 1.0 |
| Rare | 30 | 2 | 2.5 |
| Epic | 10 | 3 | 5.0 |

### 2.4 Demand model

| Key | Default | Meaning |
| --- | --- | --- |
| `skillMean` | 0.80 | Mean modelled player efficiency (fraction of modelled maximum) |
| `skillSd` | 0.075 | SD of modelled player efficiency |
| `waveMean` | 20 | Target mean of the wave-reached distribution |
| `waveSd` | 5 | Target SD of the wave-reached distribution |

### 2.5 Leaderboard rivals (seed content, config)

Nova Retail ($3420, wave 9), Orbit Labs ($3110, 8), Apex FMCG ($2870, 7), Delta Chain ($2340, 7), Kappa Supply ($1980, 6), Lumen Mart ($1120, 4), Pixel Trade ($980, 3). Rival timestamps are epoch 0 (always in range).

## 3. Game overview

The player runs a four-station line. Each wave lasts `baseWaveTime + bonusTime` seconds. Stations process items automatically; finished items leave station 3 as deliveries. The player must deliver at least the wave quota before time expires.

- Deliveries pay $6 up to quota, then $9 each. The wave always runs to the timer even after quota is met.
- Tapping a station toggles a ×2 overclock consuming one of a limited number of charges (1 at waves 1–9, +1 every 10 waves, max 4). Charges reset every wave.
- After a passed wave, the shop offers up to 3 random station upgrades (by rarity) plus permanent extra seconds. The player selects purchases, confirms atomically, or skips.
- Failing a wave ends the run; the score is recorded and shown with a rank against rivals + local scores.
- Quotas come from the demand model (§11), not a fixed growth curve, so difficulty tracks what optimal play can produce and the distribution of waves reached across players is approximately normal (mean ≈ 20, SD ≈ 5), with wave 30 requiring 95% of the modelled maximum.

## 4. Architecture and platform independence

### 4.1 Layers

```
┌────────────────────────────────────────────────────────┐
│ Presentation (screens, HUD, tutorial, shop, menus)     │
├────────────────────────────────────────────────────────┤
│ Application / run logic                                │
│ (flow, shop transaction, tutorial, scores, demand)     │
├────────────────────────────────────────────────────────┤
│ Domain core (pure)                                     │
│ simulation step, cycles, slots, pricing, offers,       │
│ demand-model maths — no UI, clock, storage, or globals │
├────────────────────────────────────────────────────────┤
│ Ports (interfaces)                                     │
│ Clock · RNG · ScoreStore · AudioSink · Haptics ·       │
│ Analytics (optional) · Locale/Text                     │
└────────────────────────────────────────────────────────┘
        ▲ implemented per platform (web / native / engine)
```

### 4.2 Ports

| Port | Responsibility | Notes |
| --- | --- | --- |
| Clock | Supplies frame deltas; pause/resume on lifecycle events | Core advance must be step-driven by the caller, never by wall-clock reads inside the core |
| RNG | Seeded random source | Used **only** for shop offers in the real game; demand model is deterministic. MUST be injectable for tests/replays |
| ScoreStore | Load/save score records | Prototype uses browser local storage; production may use any local store. Must tolerate absence/corruption |
| AudioSink | Play short cues | Lazily created after first user gesture where the platform requires it; failures must be swallowed |
| Haptics | Optional tap feedback | MAY be absent |
| Text/Locale | All user-visible strings, number formatting | Strings are config/content, including the Persian subtitle lines present in the prototype |

### 4.3 Dependency rules

- The domain core MUST NOT depend on rendering, DOM/UI toolkit, wall-clock time, persistent storage, or global randomness.
- Presentation reads state and subscribes to events; it MUST NOT mutate core state except through the abstract actions in §13.
- The demand model (§11) is part of run logic but MUST be independent of the player's actual run state: it simulates a separate *modelled optimal* progression. It MUST be cacheable and deterministic for a given config.
- Any platform (single-page web app, native app, game engine scene, desktop build) MAY be used. Deployment mechanics (bundling, stores, hosting) are out of scope for this document.

## 5. Data model

### 5.1 Run state

| Field | Type | Description |
| --- | --- | --- |
| `wave` | int ≥ 1 | Current wave |
| `money` | int ≥ 0 | Current funds |
| `levels` | int[4] | Station levels, 1..maxLevel |
| `bonusTime` | int ≥ 0 | Permanently bought seconds |
| `totalOrders` | int | Cumulative deliveries this run |
| `totalEarned` | int | Cumulative earnings this run (prototype quota/shop summary uses this cumulative value — see §18) |
| `overclocks` | set of station index | Active overclocks; size ≤ slots(wave); cleared every wave |

### 5.2 Wave state

| Field | Type | Description |
| --- | --- | --- |
| `quota` | int | Required deliveries (from demand model) |
| `delivered` | int | Deliveries so far (may exceed quota) |
| `timeLeft`, `duration` | float | Remaining / total wave seconds |
| `buffers` | int[3] | Items waiting *after* stations 0, 1, 2 respectively (equivalently: waiting to be processed by stations 1, 2, 3) |
| `stations[i]` | {busy: bool, progress: float} | Progress is seconds of work accumulated at current rate |

### 5.3 Shop state

| Field | Type | Description |
| --- | --- | --- |
| `offers` | up to 3 | {stationIndex, rarity, levelsGained, price} |
| `selected` | set of offer indices | Current selection (no state applied until confirm) |
| `seconds` | int ≥ 0 | Extra seconds currently selected |

### 5.4 Score record

`{name, money, waves, orders, dateEpochMs, isPlayer?}`. Player records are appended on run end, capped at the most recent 50. `waves` recorded for a failed run is `wave − 1` (waves fully passed). Rival records have `date = 0`, `orders = 0`.

### 5.5 Tutorial state

`{stepIndex, active}` plus the origin screen. Tutorial is an overlay on the game screen (§12.4), not a separate screen in production terms.

### 5.6 Demand-model state (derived, not saved)

`{computedUpToWave, maxCans[], quota[], modelLevels[4], modelBonusTime, modelMoney}` — the simulated optimal progression of §11. It is rebuilt deterministically from config; it MUST NOT be persisted as player state.

## 6. Flow (screens and transitions)

Screens: **Start**, **Game** (wave + optional tutorial overlay), **Shop**, **Leaderboard**, **GameOver**.

| From | Trigger | To | Required behaviour |
| --- | --- | --- | --- |
| Start | Play | Game + Tutorial | Start a new run (wave 1), create wave, pause simulation, show tutorial overlay (§12.4). Prototype shows the tutorial on *every* Play/Play-again; see §18 decision D1 |
| Start | How to play | Game + Tutorial | Same as Play in the prototype (starts a run if not already in one) |
| Start | Leaderboard | Leaderboard | Origin = Start |
| Game | Info button | Game + Tutorial | Pause simulation, show tutorial overlay over the current wave |
| Game | Timer ends, delivered ≥ quota | Shop | Generate offers; lock shop inputs 1.5 s (anti-mistap) |
| Game | Timer ends, delivered < quota | GameOver | Record score, compute rank |
| Shop | Confirm (valid) / Skip | Game (next wave) | Apply purchases atomically if confirming; wave +1; clear overclocks; new wave state |
| GameOver / Leaderboard | Play again | Game + Tutorial | New run as above |
| GameOver | Home | Start | — |
| Leaderboard | Back | Origin screen | Prototype tracks the previous screen |
| Any | Sound button | (same) | Toggle mute; icon/label Mute ↔ Unmute |

Screen changes MUST move keyboard/screen-reader focus to the screen heading (prototype: a `tabindex="-1"` heading) and reset scroll to top.

## 7. Core simulation (normative)

Fixed step `dt = 1/60` s, driven by an accumulator from frame deltas clamped to `maxFrameDelta` (0.1 s). Simulation MUST NOT advance while the app is hidden/paused or while the tutorial overlay is open.

Per step, process stations downstream-first (`i = 3 … 0`):

```
if not busy[i]:
    hasInput = (i == 0) or buffers[i-1] > 0
    hasRoom  = (i == 3) or buffers[i] < bufferCap
    if hasInput and hasRoom:
        if i > 0: buffers[i-1] -= 1        # input consumed at start
        busy[i] = true; progress[i] = 0
if busy[i]:
    progress[i] += dt * (oc(i) ? ocMultiplier : 1)
    if progress[i] + 1e-9 >= cycle(i, levels[i]):
        busy[i] = false
        if i < 3: buffers[i] += 1
        else: deliver()
timeLeft = max(0, timeLeft - dt)
```

Rules:

- An item in progress is in no buffer. A full output buffer blocks starting; an empty input buffer starves. Both must be readable from the presentation (§12.3).
- Changing overclock applies immediately, including mid-batch.
- Overshoot beyond cycle time is discarded (prototype behaviour). Tests use the tolerances in §16.
- The wave always runs until `timeLeft = 0`; deliveries after that are impossible because stepping stops.
- Buffers, progress, and overclocks reset at every wave start. Items in flight are discarded.
- `deliver()`: `delivered++`; pay `reward` if `delivered ≤ quota` else `extraReward`; add to money and totals; emit delivery feedback; exactly once, when `delivered == quota`, emit quota-reached feedback and update the orders HUD to its met state.
- Wave passes iff `delivered ≥ quota` at expiry.

## 8. Overclock

`slots(w) = min(4, 1 + floor(w/10))` → waves 1–9: 1; 10–19: 2; 20–29: 3; 30+: 4.

Player action **toggle station i** (only via tapping the station itself — the charge tokens are display-only, never tap targets):

- If `i` is overclocked: remove it; its charge becomes free.
- Else if `|overclocks| < slots(wave)`: add it; the station's disk turns yellow with a bolt badge (§12.3).
- Else: reject with a "No free charge" message and negative feedback; no state change.

Charges reset every wave. HUD shows `Overclock · free/total` with one token per slot (filled = free, empty/dashed = in use).

## 9. Economy and shop

### 9.1 Offer generation (RNG; injectable in production)

```
eligible = stations with level < maxLevel, shuffled uniformly
for each of first 3 eligible:
    rarity = weighted roll (Common 60 / Rare 30 / Epic 10), independent per offer
    gained = min(rarity.levels, maxLevel − level)
    price  = roundTo5(baseCost · costGrowth^(level−1) · rarity.priceMultiplier · gained / rarity.levels)
```

Shop opens with all buttons disabled for **1.5 s** (anti-mistap) with an "unlock in a moment" note; selections are impossible during the lock.

### 9.2 Extra seconds

Price of the next second given `bonusTime + k` already owned/selected: `round(timeCost · timeStep^(bonusTime+k))`. Max additional selection limited by `timeMax` total bonus and affordability. The control shows `+Ns (total +Ts)` and the next-second price.

### 9.3 Selection and confirmation

- Tapping an offer toggles it: deselect always allowed; select allowed only if `price ≤ money − currentTotal`. Unaffordable unselected offers are disabled.
- `total = Σ selected prices + Σ time prices`. Confirm is enabled only when `total > 0` and `total ≤ money`; its label shows `Buy for $total`.
- Confirm is atomic: subtract total, add gained levels (capped), add seconds to `bonusTime`, `wave++`, start next wave. Skip applies nothing, `wave++`, start next wave.
- Shop MUST show: current money, money left after current selection, each offer's station/rarity/level-from→to/cycle-from→to/price/Selected marker, next-wave preview (quota, duration incl. selected seconds, extra-order pay), Confirm and Skip.

## 10. (Reserved)

## 11. Demand model — maximum cans and quotas

Quotas MUST NOT be a fixed growth curve. They are derived every build from the modelled maximum production (§11.1–11.3) and the normal-distribution requirement (§11.4). The model is deterministic given config and independent of the player's actual run state.

### 11.1 Continuous optimal throughput

For cycle times `c[i]` and `k = slots(w)`, sustain throughput `λ` requires station `i` overclocked for a fraction `x[i] ≥ λ·c[i] − 1` (clamped ≥ 0), with `Σx[i] ≤ k` and `λ ≤ ocMultiplier / max(c)`. The maximum feasible `λ*(levels, w)` is found by bisection on `λ` (budget is monotone), 48 iterations is ample. Continuous cans ≈ `λ* · (baseWaveTime + bonus)`.

### 11.2 Discrete maximum per wave

`simulateModelWave(levels, bonus, w)` runs the §7 simulation at fixed step with this overclock policy: each tick, the `k` busy stations with the **most remaining work** (`cycle − progress`) are overclocked. Returns integer deliveries. This is the modelled maximum attainable production for that state; it accounts for pipeline fill/drain, which the continuous bound ignores.

### 11.3 Modelled optimal progression

State `(modelLevels, modelBonus, modelMoney)` starts at levels 1, bonus 0, `startMoney`. For each wave `w = 1, 2, …`:

1. `pmax[w] = simulateModelWave(...)`; `quota[w] = demandFor(w, pmax[w])` (§11.4).
2. Income at modelled-max production: `reward·min(pmax,quota) + extraReward·max(0, pmax−quota)`.
3. Modelled shop for wave `w+1`: repeatedly buy the affordable option with the best marginal continuous cans-per-dollar for the next wave, where
   - a level costs the rarity-weighted **expected price** `roundTo5(Σ rarity.weight/100 · baseCost · costGrowth^(L−1) · mult/levels)`, at most **3 level purchases per shop** (mirrors the real shop's 3 offers), and
   - a second costs the exact price `round(timeCost · timeStep^bonus)`.
4. Extend lazily and cache: computing `quota(w)` simulates all waves up to `w` once. In play this is one wave simulation per shop preview — negligible cost. MUST be recomputed if config changes.

### 11.4 Normal-distribution demand

Player skill `θ` (achieved fraction of modelled maximum) is modelled as Normal(`skillMean=0.80`, `skillSd=0.075`). A player passes wave `w` iff `θ ≥ f(w)`. Setting

```
f(w) = min(1, skillMean + skillSd · (w − waveMean) / waveSd),  waveMean=20, waveSd=5
quota(w) = clamp(round(f(w) · pmax[w]), 1, pmax[w])
```

makes the reached wave `R` (where `f(R) ≈ θ`) approximately **Normal(20, 5)**. Consequences:

- Wave 30 sits 2 SD above the mean: `f(30) = 0.80 + 0.075·2 = 0.95` — a **5% offset** from the modelled maximum.
- The required fraction keeps rising linearly after wave 30 (96.5%, 98%, …) until 100%, so the distribution tail ends near wave 33–34 instead of accumulating at a cap.
- Reference values (default config; Appendix B): w1 5/9, w10 27/42, w20 109/136, w30 195/205, w33 213/214 (quota/max).

### 11.5 Validation and limits

- Population check (default config): 200,000 simulated players with truncated-normal skill against the computed quotas give wave-reached **mean 19.5, SD 4.9, skew −0.09**; pass rates ≈ wave 10: 98%, wave 20: 49%, wave 30: 1.8%.
- Assumptions/limits (accept, do not "fix" silently): skill is a constant fraction per player; modelled shop uses expected prices and a greedy policy; discrete-max policy may slightly understate the true optimum, which only adds slack. Re-run §16.4 whenever config changes.

## 12. Presentation requirements

Look-and-feel may be re-authored, but this information, layout relationships, and feedback MUST be present. Reference viewport for geometry tokens: 430×900 logical px; production layouts SHOULD scale from these tokens proportionally and remain usable at 320px width.

### 12.1 Screens

- **Start:** brand, title "Tomato Paste Factory", tagline, secondary-language subtitle, actions: Play, Leaderboard, How to play.
- **Game:** header (brand, sound, leaderboard, tutorial buttons), HUD, factory board, charge hub, screen-reader status line. **No bottom hint panel and no bottom time-progress bar** (removed from the baseline); time is the red HUD time metric.
- **Shop:** as §9.3, on the dark/wine theme.
- **Leaderboard:** period filter (All time / This week (Mon–today) / Today), podium for ranks 1–3, rows for ranks 4–8, plus the player's best score appended if it ranks below 8th; note that rivals are comparison entries and player scores are stored on-device (production online boards are out of scope).
- **GameOver:** final score (money), waves passed, total orders, rank; Play again / Leaderboard / Home.

### 12.2 HUD (game screen)

Four metrics: Wave, Money, Orders (`delivered/quota`; label switches to "Goal met" **and the card background turns green — `--green #4CAF50`** — the moment quota is reached), Time (whole seconds remaining, ceil; red emphasis). Numbers use tabular figures; money is locale-formatted.

### 12.3 Factory board

- Board height 300 (reference px). A decorative ribbon arc behind the stations, centred on the station-centre arc.
- **Station centres** (reference): left 14% / 37% / 63% / 86%, centre-Y 166 / 117 / 117 / 166 px. Adjacent centre distances MUST be equal (chord ≈ 104 reference px): place centres on a common circular arc at equal angular spacing; do not mix %-only horizontal with fixed-px vertical in a way that breaks equality at other widths — parameterise by arc radius/angles and scale.
- **Station disk:** fixed diameter 80 reference px for every station regardless of level (level is shown by caption rate and shop, not size). Circular disk in the station colour with its machine glyph (icon ≈ 55% of disk).
- **Progress ring:** a ring around the disk (4px band) showing current batch progress as a conic sweep (red fill on faint track). It MUST remain visible when overclocked — never paint over it. Overclock indication is instead: disk background turns yellow (`#FFD75E`) **plus** a bolt badge at the disk's top-right.
- **Caption:** station name and current seconds-per-unit (`cycle / (overclocked ? 2 : 1)`, 1 decimal).
- **Buffers:** a row of `bufferCap` dots (10px, 2px border, 4px gap) drawn **on the next station** — the row above Processing shows `buffers[0]` (items waiting to be processed by Processing), above Packaging `buffers[1]`, above Delivery `buffers[2]`; no row above Source. Filled dots = buffered count (prototype fills from the right). This semantics MUST be preserved so the display reads "not yet processed by this station".
- **Flow arrows:** small chevrons at adjacent-centre midpoints, rotated along the chord.
- **Working animation:** only while busy; each station animates its own part driven by batch phase (tomato pulse, stirrer sway, press stroke, truck roll/wheel spin — prototype formulas in §16 notes). Overclocked stations animate at their faster effective rate via the same phase. Reduced-motion settings MUST disable these.
- **Floating feedback:** `+$pay` rises from Delivery on each delivery; rejection messages (e.g. "No free charge") appear at the station.
- **Charge hub:** dashed circle below the board with one token per slot (bolt = free, empty dashed = in use) and label `Overclock · free/total`. Display only.

### 12.4 Tutorial overlay (interactive)

Shown on Play (new run) and from the How-to-play/info buttons. Behaviour:

- Darken the whole screen; pause the simulation clock (wave state frozen, no deliveries/time loss).
- Highlight one target element at a time with a bright (boost-yellow) rounded outline offset +6px around its on-screen rect; if the target has no layout box, hide the outline but still advance text.
- Tip card anchored at the **bottom** of the screen (safe-area aware) with step counter, text, and one button (`Next`, last step `Start Playing`).
- Recompute the highlight on resize while open. End: fade out, hide, resume the clock.
- Block all game input except the tutorial button while open.

Steps (target → text, verbatim baseline):

| # | Target | Text |
| --- | --- | --- |
| 1 | Orders HUD card | "This is your orders goal. Deliver this many cans before time runs out." |
| 2 | Factory board | "Stations process cans in a line: Source → Process → Package → Deliver." |
| 3 | First buffer dot row (above Processing) | "The dots between stations are buffers. They hold up to 5 items, so a fast station can keep working while a slower one catches up." |
| 4 | Source station | "Tap a station to double its speed and use one overclock charge ⚡." |
| 5 | Source station | "Tap the same station again to remove the overclock and free its charge." |

Note the teaching point of steps 4–5: the **station** is the tap target for both applying and removing overclock; charges are only a counter.

### 12.5 Accessibility, motion, localisation

- Focus moves to each screen's heading on show; stations expose pressed state; shop cards expose pressed state; a visually-hidden live region announces overclock/quota status changes.
- No information by colour alone (orders label text changes; overclock has a badge icon; buffers use filled/empty dots).
- `prefers-reduced-motion` (or platform equivalent) MUST disable decorative animation/transition.
- All strings externalised (incl. the prototype's Persian subtitles); layout must survive 40% longer strings; numbers/currency formatted per locale; text contrast ≥ 4.5:1 for body text.

## 13. Input, audio, and feedback

Actions act on **press**, not release. Platform gestures (double-tap zoom, text selection, context menu) MUST be disabled on the play surface.

| Action | Valid in | Effect |
| --- | --- | --- |
| Play | Start / Leaderboard / GameOver | New run + tutorial (§6) |
| ToggleOverclock(i) | Game (no tutorial) | §8 |
| TutorialNext | Tutorial open | Advance/end tutorial |
| SelectOffer(n) / deselect | Shop (after 1.5 s lock) | §9.3 |
| Seconds −/+ | Shop | Adjust selected seconds within affordability/max |
| Confirm / Skip | Shop | §9.3 |
| Period filter | Leaderboard | Re-render board |
| Back / Home | Leaderboard / GameOver | §6 |
| ToggleMute | Any | Mute/unmute; label/icon swap |

Audio cues (procedural tones in the prototype; production may use samples with the same semantics): delivery = two-note chime (660→880 Hz); overclock placed = short square blip (510 Hz) + optional 12 ms haptic; removed = lower blip (390 Hz); rejected = low tone (180 Hz); quota met / wave passed = ascending fanfare; run failed = descending tones; shop opened = single high tone (980 Hz). Audio MUST be mutable from a control reachable in the game header, start only after a user gesture where required, and never crash the game if unavailable.

## 14. Persistence and scores

- On run end only: append player score `{money, wavesPassed, totalOrders, date}`, keep newest 50, save via ScoreStore. Load defensively (drop malformed records). Prototype key: `tomato-paste-factory-scores-v1` (production MUST version its own key).
- Ranking: money desc, then waves desc, then date asc. Rivals (config, §2.5) are merged for display; player flag distinguishes own rows; final rank = position in merged ranking.
- Settings persistence (mute, reduced motion) is OPTIONAL but SHOULD not be lost between runs if the platform expects it. The prototype does not persist mute.
- If an online leaderboard is ever added, the server SHOULD re-simulate the run from seed + recorded decisions (RNG is injectable precisely to allow this) rather than trusting client money.

## 15. Lifecycle and non-functional requirements

| Area | Requirement |
| --- | --- |
| Timestep | Fixed 1/60 simulation step with accumulator; frame deltas clamped (0.1 s); results frame-rate independent within test tolerances |
| Pause | No simulation advance while hidden/backgrounded or tutorial open; resume cleanly |
| Performance | 60 fps target on a 2020 mid-range phone; draw calls per frame should be O(stations) with cached references (prototype rewrites DOM each frame — production SHOULD dirty-check) |
| Demand model cost | Incremental: one wave simulation per newly revealed wave; MUST NOT block input |
| Touch targets | ≥ 44×44 logical px for all interactive elements (stations are 80px disks) |
| Orientation | Portrait-first baseline (prototype is a portrait phone layout, max-width 430). Landscape MUST remain playable via scaling/scroll, not required to be redesigned |
| Footprint/load | Prototype is a single file with inline SVG art (icons: brand mark, bolt, sound/mute, trophy, back, next, plus, minus, info; four machine glyphs). Production asset budget is a platform decision |
| Safety | Money never negative; buffers within `[0, cap]`; overclocks never exceed slots — all asserted in tests |

## 16. Test specification

### 16.1 Formula vectors (default config)

| Function | Cases | Expected |
| --- | --- | --- |
| `cycle` | Source L1/L3, Processing L5, Delivery L8 | 2.0, 1.2168, 0.8143, 0.4216 (±0.0005) |
| `slots` | w 1, 9, 10, 19, 20, 29, 30 | 1, 1, 2, 2, 3, 3, 4 |
| Offer price | Common L1–L4; Rare L1; Epic L1; Rare L7 clamped +1 | 30, 50, 75, 125; 75; 150; 630 |
| Time price | cumulative seconds 1,2,3,5 from 0; next with 2 owned | 15, 33, 55, 115; 22 |
| `modelRate` | all L1, w1; all L8, w30 | 0.5814; 4.7549 (±0.001) |
| `simulateModelWave` | all L1, bonus 0, w1 | 9 |
| `demandFor` fraction | w1, w20, w30, w33, w40 | 0.515, 0.80, 0.95, 0.995, 1.0 |

Full cycle table: Appendix A.

### 16.2 Simulation scenarios (counts exact, times ±0.2 s)

- **S1 Baseline:** all L1, no overclock, 20 s → exactly 5 deliveries at ≈ 8.6, 11.0, 13.4, 15.8, 18.2 s (first = sum of cycles; then Delivery-bound every 2.4 s). Wave 1 quota is 5: passes with zero margin.
- **S2 Overclock Delivery from t=0:** exactly 6 deliveries at ≈ 7.4, 9.6, …, 18.4 s (Processing 2.2 s becomes bottleneck).
- **S3 Blocking:** Delivery L1, others L8 → after ≈10 s all buffers = 5, stations 0–2 blocked/starved pattern stable, deliveries every 2.4 s.
- **S4 Wave end:** a job finishing after `timeLeft=0` is never counted; in-flight items vanish next wave.
- **S5 Economy:** pass wave 1 with exactly 5 deliveries → money 20 + 30 = 50. Seven deliveries vs quota 5 → 5·6 + 2·9 = 48 earned.
- **S6 Atomic shop:** selection $30 + 1 s ($15) with $44 is impossible; with $45 confirm leaves $0 and applies both.

### 16.3 Property tests

Random configs/decisions: item conservation; `0 ≤ buffers[i] ≤ cap`; `|overclocks| ≤ slots(w)`; money ≥ 0; monotonic `delivered`; same seed + decisions ⇒ identical run; `1 ≤ quota(w) ≤ maxCans(w)` for all tested w; quotas non-decreasing in w for default config.

### 16.4 Demand-model regression

- Recompute Appendix B from config and compare quotas/maxima exactly.
- Population simulation (§11.5 parameters): assert wave-reached mean 20 ± 1, SD 5 ± 0.7.
- Actual-shop Monte Carlo (seeded RNG, greedy bot, instant-switching policy): report pass rate by wave; use for tuning only — do not hard-fail CI on bot percentiles.

### 16.5 Acceptance (selected)

- Play from Start → tutorial step 1 highlights Orders, simulation paused; Next ×4 → step 5 highlights Source; Start Playing resumes the same wave with time intact.
- Tap station with a free charge → disk turns yellow, badge appears, progress ring still sweeps, charge token empties, status announces speed doubled. Tap again → reverts, charge freed.
- Fill all charges, tap another station → "No free charge" feedback, no state change, charges (hub) are not tappable targets.
- Reach quota → Orders card turns green and label reads "Goal met"; deliveries continue at $9.
- Shop opens locked 1.5 s; unaffordable offers disabled; remaining-money readout tracks selection; Skip advances wave with money unchanged and overclocks cleared next wave.
- Background the app mid-wave → simulation frozen on return.
- Reduced motion on → station part animations and overlay transition are off/faded.

## 17. Implementation plan (suggested order)

1. **Config + core library** (`cycle`, `slots`, pricing, offers, simulation) with §16.1–16.3 tests headless.
2. **Demand model** (§11) with Appendix B regression vectors and population check.
3. **Run flow + shop** transactions, tutorial overlay logic (pause/highlight/advance) with placeholder art.
4. **Presentation** HUD/factory/shop/leaderboard/game-over per §12; layout tokens from the reference geometry; equal-arc station placement.
5. **Platform adapter**: clock/lifecycle, storage, audio, haptics/text; input mapping §13.
6. **Polish**: machine glyph animation, floating feedback, themes/colours (prototype palette in §12 tokens: wine `#72001D`, red `#C50032`, boost yellow `#FFD75E`, met-green `#4CAF50`), localisation, accessibility pass.
7. **Balance pass**: re-run §16.4; only then tune config values (they are data).

## 18. Prototype quirks and open decisions (read before copying behaviour)

The following are observable prototype behaviours that production SHOULD reconsider rather than copy blindly. Nothing here overrides §§7–11.

- **D1 Tutorial frequency:** prototype shows the overlay on every Play/Play-again, and "How to play" from Start also starts a new run. Decide: first-run only + replay from the info button (recommended), or keep always-show.
- **D2 Shop "Earned" summary** shows cumulative run earnings, not the just-finished wave's. Decide intended label/value.
- **D3 Terminal quotas:** from wave 34 the quota equals the modelled maximum (100%); effectively no one passes. Confirm this intended end-of-distribution wall vs. holding 95%.
- **D4 Dead code in prototype:** an unused station-details renderer and unused hint/timebar CSS exist. Baseline excludes both (§1.4).
- **D5 Fake rivals** are hard-coded comparison entries; decide whether production keeps seeded rivals, goes local-only, or online (§14).
- **D6 Unseeded RNG** (`Math.random`) in prototype shop offers; production MUST use the injectable RNG port (§4.2) for tests/replays.
- **D7 Layout hybrid:** prototype mixes %-horizontal and px-vertical station placement; equal arc spacing is exact only near the 430px reference width. Production SHOULD implement true arc parameterisation (§12.3).
- **D8 No mid-run persistence**, mute not persisted, scores capped at 50 — confirm product expectations.

## Appendix A: Cycle times by level (seconds)

| Level | Mult. | Source | Processing | Packaging | Delivery |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.0000 | 2.000 | 2.200 | 2.000 | 2.400 |
| 2 | 0.7800 | 1.560 | 1.716 | 1.560 | 1.872 |
| 3 | 0.6084 | 1.217 | 1.338 | 1.217 | 1.460 |
| 4 | 0.4746 | 0.949 | 1.044 | 0.949 | 1.139 |
| 5 | 0.3702 | 0.740 | 0.814 | 0.740 | 0.888 |
| 6 | 0.2887 | 0.577 | 0.635 | 0.577 | 0.693 |
| 7 | 0.2252 | 0.450 | 0.495 | 0.450 | 0.540 |
| 8 | 0.1757 | 0.351 | 0.386 | 0.351 | 0.421 |

## Appendix B: Modelled maximum and quota (default config, selected waves)

| Wave | maxCans | Quota | Offset |
| --- | --- | --- | --- |
| 1 | 9 | 5 | 44.4% |
| 5 | 18 | 10 | 44.4% |
| 10 | 42 | 27 | 35.7% |
| 15 | 75 | 54 | 28.0% |
| 20 | 136 | 109 | 19.9% |
| 25 | 173 | 151 | 12.7% |
| 30 | 205 | 195 | 4.9% (≈5%) |
| 31 | 209 | 202 | 3.3% |
| 32 | 209 | 205 | 1.9% |
| 33 | 214 | 213 | 0.5% |
| 40 | 223 | 223 | 0% |

## Appendix C: Art and icon inventory (prototype baseline)

- UI icons (24×24 stroke style): brand mark, bolt, sound, mute, trophy, back chevron, next chevron, plus, minus, info.
- Machine glyphs (40×40 viewBox, animated parts while busy): Source tomato (pulse), Processing mixer/pot with stirrer (sway), Packaging press + can (stroke), Delivery truck with wheels (roll/spin). Phase formulas: tomato scale `0.7 + 0.3·phase`; stirrer rotate `28°·sin(4π·phase)`; press `translateY(5px·sin(π·phase))`; truck `translateX(3px·sin(π·phase))`; wheels `rotate(1turn·phase)`, where `phase = progress/cycle ∈ [0,1]`.
- Station colours: Source rose `#A66275`, Processing wine `#72001D`, Packaging ink `#292929`, Delivery berry `#872E47`; overclock disk `#FFD75E`.

## Glossary

- **Wave** — one timed production run. **Quota** — deliveries required to pass it.
- **Buffer i** — items produced by station i, waiting for station i+1; displayed on station i+1.
- **Charge** — one overclock slot for the current wave.
- **Modelled maximum (`maxCans`)** — deliveries from §11.2 simulation under the modelled optimal progression; not the player's own state.
- **Skill θ** — modelled fraction of `maxCans` a player achieves (§11.4).
