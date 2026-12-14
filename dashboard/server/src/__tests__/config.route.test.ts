import { describe, it, expect } from 'vitest'
import Fastify from 'fastify'

const AUTH = { Authorization: 'Bearer test-token' }

async function buildApp() {
  const app = Fastify({ logger: false })
  const { configRoutes } = await import('../routes/config.js')
  await app.register(configRoutes)
  return app
}

describe('GET /api/config', () => {
  it('returns 401 without auth', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/config' })
    expect(res.statusCode).toBe(401)
  })

  it('returns a serviceUrls map keyed by container name', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/config', headers: AUTH })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { serviceUrls: Record<string, string> }
    expect(typeof body).toBe('object')
    expect(body.serviceUrls).toBeTypeOf('object')
    for (const [name, url] of Object.entries(body.serviceUrls)) {
      expect(typeof name).toBe('string')
      expect(typeof url).toBe('string')
    }
  })
})