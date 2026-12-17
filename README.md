# Tomato Paste Factory (Gamein 8 · 2027)

## Robi · Persian mini game

Open [the game](public/robi/index.html) in a browser from a local checkout, or serve
`/robi/index.html` from the Vite build. Use the full filename, since the Express server
can fall back to the existing app for directory URLs. The root game keeps its own
registration, scoring and referrals. Robi uses local scores and shareable challenge codes.

See [Robi's rules, release checks and sample challenge](docs/robi.md).

## Existing event game

Production-ready React + TypeScript + Vite implementation of the **Tomato Paste Factory** technical design specification with bilingual English/Persian (RTL-safe) support, pre-game player registration (Name + Phone Number), and a lightweight shared leaderboard backend with automatic `localStorage` fallback.

## Architecture

- `src/config/gameConfig.ts` — Externalized simulation, economy, rarity, station, rival, and demand-model constants.
- `src/core/` — Pure deterministic domain layer (`simulation.ts`, `economy.ts`, `demandModel.ts`, `types.ts`) with zero DOM, clock, or global RNG dependencies.
- `src/ports/` — Platform adapters (`clock.ts`, `rng.ts`, `scoreStore.ts`, `audio.ts`, `haptics.ts`, `locale.ts`).
- `src/ui/` — Presentation layer (`StartScreen`, `GameScreen` with true equal-chord circular arc & O(stations) dirty-checked 60fps updates, `TutorialOverlay`, `ShopScreen`, `LeaderboardScreen`, `GameOverScreen`).
- `server.ts` — Ultra-lightweight Express backend (< 30 MB RAM) exposing `GET /api/health`, `GET /api/leaderboard`, `POST /api/scores`, and `PATCH /api/scores/:id`, persisting capped top/recent scores atomically to `data/scores.json`.
- `src/core/__tests__/tdd.test.ts` — Automated unit, scenario (S1–S6), property, leaderboard/validation, and Appendix B demand-model regression suite.

## Scripts

```bash
npm install
npm run dev     # Run Express + Vite dev server on port 3000
npm run test    # Run TDD §16 formula, scenario, property, leaderboard & Appendix B tests
npm run lint    # TypeScript strict check (tsc --noEmit)
npm run build   # Build static production bundle into dist/
npm run start   # Run production Node server serving dist/ + /api/* on port 3000
```

## Deploying on Ubuntu (2 GB RAM, 50–60 Concurrent Users)

The simulation, demand model, and audio synthesizer run entirely client-side, while `server.ts` handles only lightweight JSON score requests in memory with atomic disk flushes (`data/scores.json`). Combined Nginx + Node memory footprint stays **under ~60 MB RAM** for 50–60+ concurrent players.

### Option A: Shared Leaderboard (Nginx + Node 22 `systemd` service — Recommended)

1. Build the production bundle in `/var/www/tomato-paste-factory`:
   ```bash
   sudo mkdir -p /var/www/tomato-paste-factory
   # Copy repo files into /var/www/tomato-paste-factory, then:
   cd /var/www/tomato-paste-factory
   npm ci
   npm run build
   ```
2. Create a `systemd` service `/etc/systemd/system/tomato-paste-factory.service` (Node 22+ runs `server.ts` natively):
   ```ini
   [Unit]
   Description=Tomato Paste Factory Leaderboard Server
   After=network.target

   [Service]
   Type=simple
   User=www-data
   WorkingDirectory=/var/www/tomato-paste-factory
   Environment=NODE_ENV=production
   Environment=PORT=3000
   ExecStart=/usr/bin/node /var/www/tomato-paste-factory/server.ts
   Restart=on-failure
   RestartSec=3
   MemoryMax=128M

   [Install]
   WantedBy=multi-user.target
   ```
   Ensure `www-data` owns the writable `data/` folder:
   ```bash
   sudo mkdir -p /var/www/tomato-paste-factory/data
   sudo chown -R www-data:www-data /var/www/tomato-paste-factory/data
   sudo systemctl daemon-reload
   sudo systemctl enable --now tomato-paste-factory
   ```
3. Install Nginx and apply the included `nginx.conf` (serves `dist/` directly and proxies `/api/` to `127.0.0.1:3000`):
   ```bash
   sudo apt update && sudo apt install -y nginx
   sudo cp nginx.conf /etc/nginx/sites-available/tomato-paste-factory
   sudo ln -sf /etc/nginx/sites-available/tomato-paste-factory /etc/nginx/sites-enabled/tomato-paste-factory
   sudo rm -f /etc/nginx/sites-enabled/default
   sudo nginx -t && sudo systemctl reload nginx
   ```
4. Recommended `/etc/nginx/nginx.conf` settings for 2 GB RAM:
   - `worker_processes auto;`
   - `worker_connections 512;`
   - `sendfile on; tcp_nopush on; keepalive_timeout 30;`
5. Optional HTTPS via Let's Encrypt:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d your-domain.example
   ```

### Option B: Static-Only Fallback (Zero Backend)

If you serve only `dist/` via Nginx without starting `server.ts`, the frontend automatically detects `/api/*` unavailability (1.5s timeout) and falls back cleanly to per-device `localStorage` leaderboard persistence.
