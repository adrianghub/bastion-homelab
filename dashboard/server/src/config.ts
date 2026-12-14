// Comma-separated list of allowed browser origins for CORS (e.g. the host you
// reach the dashboard on). With a private Tailscale setup the API and frontend
// share the same origin, so CORS is normally not needed; leave unset to fall
// back to reflecting the request origin (safe for a Bearer-token API).
function parseOrigins(raw?: string): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export const config = {
  port: parseInt(process.env.PORT ?? '3000', 10),
  authToken: process.env.DASHBOARD_AUTH_TOKEN ?? '',
  logPaths: {
    backup: process.env.BACKUP_LOG_PATH ?? '/logs/backup.log',
    autoRebuild: process.env.AUTO_REBUILD_LOG_PATH ?? '/logs/auto-rebuild.log',
  },
  nodeEnv: process.env.NODE_ENV ?? 'production',
  corsOrigins: parseOrigins(process.env.DASHBOARD_ORIGINS),
}

if (!config.authToken) {
  console.error('FATAL: DASHBOARD_AUTH_TOKEN is not set')
  process.exit(1)
}
