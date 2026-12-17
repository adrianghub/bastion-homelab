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
| n8n | `https://bastion.tail7ed027.ts.net:9445` | 5678 |
| Vaultwarden | `https://bastion.tail7ed027.ts.net:9444` | 80 |
| FreshRSS | `http://bastion:8082` | 80 |
| Portainer | `https://bastion:9443` | 9443 (self-signed) |
| htop-web | `http://bastion:7681` | 7681 |
| Dashboard | `http://bastion:3000` | 3000 |

#### HTTPS requirement for Vaultwarden (and n8n)
Plain `http://bastion:8081` is **not a browser secure context** (neither HTTPS nor
localhost). Vaultwarden's web vault uses the Web Crypto API, which only runs in a
secure context — so users can't unlock their vault over plain HTTP, and a
self-signed cert does **not** count (browsers treat it as untrusted). Vaultwarden
must be served over trusted HTTPS.

The no-cost way to get a browser-trusted cert is **Tailscale HTTPS** (it issues
real certs for your tailnet's `*.ts.net` names):
1. Enable it in the Tailscale admin console → DNS → **HTTPS certificates**.
2. On the Pi: `sudo tailscale cert bastion.tail7ed027.ts.net` → writes
   `bastion.tail7ed027.ts.net.crt/.key`.
3. Terminate TLS in the existing **nginx** proxy on dedicated tailnet ports, using
   that cert, and proxy to the backend. This is how Vaultwarden (`:9444`) and
   n8n (`:9445`) are served. Add the cert dir to the proxy's volumes and a
   `ports:` mapping bound to the Tailscale IP for each HTTPS port.

> Note: any `*.ts.net` hostname you get a cert for is published in a public
> certificate-transparency log. The cert is valid ~90 days — renew with
> `sudo tailscale cert ...` (e.g. via a cron/Timer) and reload nginx.

Per-service config required for correct URLs over the tailnet:
- **Vaultwarden**: `DOMAIN=https://bastion.tail7ed027.ts.net:9444`.
- **n8n**: `N8N_HOST=bastion.tail7ed027.ts.net`, `N8N_PROTOCOL=https`,
  `N8N_PORT=9445`, `N8N_SECURE_COOKIE=true`. (Over plain HTTP, login also
  requires `N8N_SECURE_COOKIE=false` — HTTPS makes that unnecessary.)
- **Nextcloud**: `trusted_domains` must include `bastion` / `bastion:8080`; set
  `overwritehost=bastion:8080` and `overwriteprotocol=http` (via
  `docker exec -u www-data bastion-nextcloud php occ config:system:set ...`).
  (Nextcloud can be moved to HTTPS the same way if desired.)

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
    "bastion-n8n": "https://bastion.tail7ed027.ts.net:9445",
    "bastion-vaultwarden": "https://bastion.tail7ed027.ts.net:9444",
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

### 9. Single sign-on with Authelia
All services are consolidated under one hostname — `bastion.tail7ed027.ts.net`
(the device cert is valid on any port) — and gated behind **Authelia** (SSO) in
front of the nginx proxy. Log in once at the Authelia portal and every service
is unlocked.

| Endpoint | Service |
|---|---|
| `https://bastion.tail7ed027.ts.net:9446` | **Authelia** login portal |
| `:9444` | Vaultwarden |
| `:9445` | n8n |
| `:9447` | htop-web |
| `:9448` | Nextcloud |
| `:9449` | FreshRSS |
| `:9450` | Portainer |
| `:3000` (dashboard) | Bastion dashboard |

How it works:
- **Authelia** runs as a container on the internal `bastion-net` network (no
  published port). Its config lives at `~/docker-hub/data/authelia/`
  (`configuration.yml` + `users.yml`).
- nginx exposes the Authelia portal on `:9446` and, for each protected service,
  adds an `auth_request` gate. A reusable snippet `nginx/conf.d/authelia-auth.inc`
  is `include`d in each service's vhost (it proxies to Authelia's
  `/api/authz/auth-request` and redirects unauthenticated users to the portal,
  preserving the original `:port` in the return URL).
- The **session cookie** is scoped to `bastion.tail7ed027.ts.net`, so a single
  login (optionally with 2FA) covers all ports of that hostname.
- Per-app auth still applies where apps have their own accounts (e.g. Nextcloud
  shows its own login after the Authelia gate).

Setup notes:
- Users are defined in `data/authelia/users.yml` with Argon2id password hashes
  (generate with `docker run --rm authelia/authelia authelia crypto hash
  generate argon2`). Secrets (`jwt_secret`, `session.secret`,
  `storage.encryption_key`) must match across `configuration.yml`.
- Authelia's `access_control` default policy is `deny`, with a **`two_factor`**
  rule for `bastion.tail7ed027.ts.net` — password **plus** a TOTP/WebAuthn
  second factor. The user's TOTP secret was generated with
  `docker exec bastion-authelia authelia storage user totp generate adrianzinko
  --config /config/configuration.yml`; add it to an authenticator app to get
  login codes.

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