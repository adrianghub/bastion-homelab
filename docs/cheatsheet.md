# Homelab Cheatsheet

Everything is reached over your private Tailscale mesh (`bastion`). Start at the
**dashboard** and click a service card — each service has its own login.

## Quick start
1. Open the dashboard: **`http://bastion:3000`** (login token = `DASHBOARD_AUTH_TOKEN` in `~/docker-hub/.env`).
2. Click a service card to open it.

## Services

| Service | URL |
|---|---|
| **Dashboard** (start here) | `http://bastion:3000` |
| Vaultwarden (passwords) | `https://bastion.tail7ed027.ts.net:9444` |
| n8n (automation) | `https://bastion.tail7ed027.ts.net:9445` |
| htop-web (terminal) | `https://bastion.tail7ed027.ts.net:9447` |
| Nextcloud (files) | `https://bastion.tail7ed027.ts.net:9448` |
| FreshRSS (feeds) | `https://bastion.tail7ed027.ts.net:9449` |
| Portainer (Docker UI) | `https://bastion.tail7ed027.ts.net:9450` |

> The dashboard already knows these — click the card, don't memorise the ports.

## Credentials
- **Dashboard**: bearer token in `~/docker-hub/.env` (`DASHBOARD_AUTH_TOKEN`).
- **Vaultwarden**: its own master password — **store all other passwords here**
  (it's a self-hosted Bitwarden server; point the Bitwarden app at
  `https://bastion.tail7ed027.ts.net:9444`).
- **Nextcloud / n8n / Portainer / FreshRSS**: their own accounts — save them in
  Vaultwarden.

## Ops shortcuts (on the Pi, `~/docker-hub`)
```bash
make help                      # list available ops shortcuts
make logs-<service>            # tail a service's logs
docker compose up -d           # start/refresh services
```

## Maintenance (automatic)
- **Tailscale certs** renew on the 1st & 15th (systemd `tailscale-cert-renew.timer`).
- **Watchtower** updates images at 04:00.
- **Backups** to B2 on the 1st & 15th.

## If something's not reachable
- Confirm you're on the tailnet: open the Tailscale app (both Mac & Pi should be online).
- Check the service is up: `docker ps` on the Pi.