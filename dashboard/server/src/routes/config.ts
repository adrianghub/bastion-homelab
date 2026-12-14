import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FastifyInstance } from 'fastify'
import { authHook } from '../auth.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
// CONFIG_DIR is set in the Docker image (ENV CONFIG_DIR=/app).
// Falls back to ../../../ relative to this file for local dev and tests.
const CONFIG_DIR = process.env.CONFIG_DIR ?? join(__dirname, '../../../')

export interface ServiceUrlMap {
  [containerName: string]: string
}

export interface DashboardConfig {
  // External URLs for each service, keyed by container name. The dashboard
  // renders these as "open" links on the service cards. In a private Tailscale
  // setup this is typically a map like:
  //   { "bastion-nextcloud": "http://nextcloud/", ... }
  serviceUrls: ServiceUrlMap
}

function loadConfig(): DashboardConfig {
  const configPath = join(CONFIG_DIR, 'service-urls.config.json')
  try {
    const raw = readFileSync(configPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<DashboardConfig>
    return { serviceUrls: parsed.serviceUrls ?? {} }
  } catch {
    // Missing/unreadable config is not fatal — no external links are shown.
    return { serviceUrls: {} }
  }
}

const APP_CONFIG = loadConfig()

export async function configRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authHook)

  app.get('/api/config', async (_req, reply) => {
    return reply.send(APP_CONFIG)
  })
}