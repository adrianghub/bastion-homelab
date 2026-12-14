# Remote Access — migration off the paid domain

**Status:** in progress. The `*.bastionreda.online` domain lapsed (not renewed), which
broke the Cloudflare Tunnel hostnames, the Let's Encrypt wildcard certs, and the
dashboard's hardcoded links/CORS.

**Chosen direction:** private access only, no public exposure — via **Tailscale**
(free personal tier). No domain, no open ports, encrypted mesh VPN.

---

## Why Tailscale

- **Free** for personal use (up to 100 devices / 3 users).
- Works behind NAT/CGNAT with **no open ports** on the Pi — same posture as the
  Cloudflare Tunnel, minus the domain.
- Reach services by **MagicDNS name or Tailnet IP** instead of a public URL:
  `http://dash/` or `http://<tailnet-ip>:3000`.
- No TLS cert to manage — traffic is already encrypted inside the tailnet.

> Only your own devices (and the Pi) are on the tailnet, so you can't share links
> publicly. If you ever need public links again for free, the next-best options
> are a self-hosted tunnel like **Pangolin** on a free VPS, or a free subdomain +
> Cloudflare Tunnel.

---

## What I changed in the dashboard (this repo)

The dashboard no longer depends on the domain. Service links and CORS are now
config-driven.

- `server/src/routes/config.ts` *(new)* — `GET /api/config` returns the service
  URL map, loaded from `service-urls.config.json` (mirrors the existing
  `automation`/`incidents` config-file pattern).
- `server/src/index.ts` — CORS origin is now `config.corsOrigins` (from the
  `DASHBOARD_ORIGINS` env var) instead of the hardcoded `dash.bastionreda.online`.
- `server/src/config.ts` — added `corsOrigins` parser for `DASHBOARD_ORIGINS`.
- `service-urls.config.json` *(new)* — the "open" links on the service cards,
  keyed by container name. Empty by default (no links) until you add Tailscale
  hostnames.
- `client/src/components/ServiceCard.tsx` — dropped the hardcoded `SERVICE_URLS`
  map; now reads `serviceUrls` from a prop.
- `client/src/pages/DashboardPage.tsx` — fetches `/api/config` and passes the
  service URLs down.
- `automation.config.json` — marked the `cert-renewal` job **deprecated/paused**.
- Tests: added `server/src/__tests__/config.route.test.ts`. **45 tests pass.**

### Build/typecheck/tests
```bash
cd dashboard
npm run typecheck   # passes
npm test            # 16 client + 29 server = 45 pass
```

---

## Remaining steps on the Pi (not done from this repo)

### 1. Install Tailscale on the Pi and your devices
```bash
# On the Pi (Raspberry Pi 5, aarch64/Debian)
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up          # log in, authenticate from any device

# On your laptop/phone: install the Tailscale app and log into the same account.
# Both the Pi and your devices will appear in the admin console.
```

### 2. Publish the dashboard port on the Tailscale address (prerequisite)
The dashboard is attached to `bastion-net` with **no published ports** — port
3000 is reachable only by the reverse proxy, not through the Pi's Tailscale
address. Installing Tailscale on the host alone does **not** expose it. Add a
`ports` mapping to the `bastion-dashboard` service, bound to the Pi's Tailscale
IP:
```yaml
services:
  bastion-dashboard:
    # ...existing keys...
    ports:
      - "100.122.179.111:3000:3000"   # bind to the Pi's Tailscale IP only
```
Apply it: `docker compose up -d bastion-dashboard`.

> Get the Pi's Tailscale IP with `tailscale ip -4`. Binding to the Tailscale IP
> (instead of `0.0.0.0`) keeps the port off the rest of the LAN. Prefer not to
> publish ports? Use a tailnet-facing proxy instead, e.g. Tailscale Serve:
> `tailscale serve --bg --set-path=/ 3000`.

### 3. Verify the dashboard is reachable over the tailnet
The dashboard serves both the UI and `/api/*` on port 3000. Once the port is
published (step 2), from any device on the tailnet:
```
http://<tailnet-hostname>:3000     # e.g. http://dash/ if you name the Pi "dash"
```
No nginx vhost or TLS needed for private access.

### 4. Expose the other services on the tailnet (port-per-service)
MagicDNS resolves `bastion` but **not** subdomains like `cloud.bastion`, so
per-service hostnames need a paid domain. Instead, publish each service's port
on the Pi's Tailscale IP and reach it at `http://bastion:<port>`:

| Service | URL | Container port |
|---|---|---|
| Nextcloud | `http://bastion:8080` | 80 |
| n8n | `http://bastion:5678` | 5678 |
| Vaultwarden | `http://bastion:8081` | 80 |
| FreshRSS | `http://bastion:8082` | 80 |
| Portainer | `https://bastion:9443` | 9443 (self-signed) |
| htop-web | `http://bastion:7681` | 7681 |
| Dashboard | `http://bastion:3000` | 3000 |

Each needs a `ports:` mapping bound to the Tailscale IP, e.g.:
```yaml
  nextcloud:
    ports:
      - "100.122.179.111:8080:80"
```
Per-service config required for correct URLs over the tailnet:
- **Nextcloud**: `trusted_domains` must include `bastion` / `bastion:8080`; set
  `overwritehost=bastion:8080` and `overwriteprotocol=http` (via
  `docker exec -u www-data bastion-nextcloud php occ config:system:set ...`).
- **Vaultwarden**: `DOMAIN=http://bastion:8081`.
- **n8n**: `N8N_HOST=0.0.0.0` (already set).

### 5. Fill in `service-urls.config.json` on the Pi
The dashboard's service-card links come from `service-urls.config.json`. In
production it is baked into the image at `CONFIG_DIR=/app`, but on the Pi it is
also **mounted** as a volume so edits take effect without a rebuild:
```
~/docker-hub/data/dashboard/service-urls.config.json
```
Point each service at its tailnet URL (keyed by container name), e.g.:
```json
{
  "serviceUrls": {
    "bastion-nextcloud": "http://bastion:8080",
    "bastion-n8n": "http://bastion:5678",
    "bastion-vaultwarden": "http://bastion:8081",
    "bastion-freshrss": "http://bastion:8082",
    "bastion-portainer": "https://bastion:9443",
    "bastion-htop-web": "http://bastion:7681"
  }
}
```
Leave entries out to hide a card's link.

### 6. Optional: tighten CORS
Set `DASHBOARD_ORIGINS` in `~/docker-hub/.env` to explicitly allow the origin(s)
you use (the UI and API share port 3000, so this is usually unnecessary):
```
DASHBOARD_ORIGINS=http://dash/
```

### 7. Deploy
```bash
docker compose up -d --build bastion-dashboard
```

### 8. Clean up the now-unneeded pieces (only after the tailnet works)
- Remove the **Cloudflare Tunnel** `bastion-tunnel` service from docker-compose.
- Remove/disable the **certbot** renewal cron and the `cert-renewal` automation job.
- Remove the dead `*.bastionreda.online` nginx vhosts (or keep them behind the
  tailnet; they won't resolve publicly anyway).

---

## Rollback / keep public access (alternative)

If you decide you do want public URLs again for free, the dashboard changes in
this repo are forward-compatible — they just read whatever URLs you put in
`service-urls.config.json` and allowlist in `DASHBOARD_ORIGINS`:
- **Pangolin** on a free VPS (Oracle Cloud free ARM tier) — self-hosted tunnel +
  reverse proxy with a web UI.
- **Free subdomain + Cloudflare Tunnel** — keep the current architecture but
  point a free subdomain (DuckDNS, FreeDNS/afraid, etc.) at the tunnel; renew
  certs against that DNS.