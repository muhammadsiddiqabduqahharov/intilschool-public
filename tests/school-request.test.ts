import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@netlify/functions'
import { schoolRequest } from '../netlify/functions/school-handlers'
import { currentSchool } from '../netlify/functions/school-scope'
import handler from '../netlify/functions/api'

const mocks = vi.hoisted(() => ({ query: vi.fn(), session: vi.fn() }))
vi.mock('../netlify/functions/server', async importOriginal => ({
  ...await importOriginal<typeof import('../netlify/functions/server')>(),
  db: () => mocks.query,
  getSession: mocks.session,
}))
const id = '11111111-1111-4111-8111-111111111111'
const schema = `school_${id.replaceAll('-', '')}`
const request = (path: string) => new Request(`http://localhost:8001/api${path}`, { headers: { cookie: `intil_school=${id}` } })
beforeEach(() => {
  mocks.query.mockReset().mockResolvedValue([{ id, schema_name: schema }])
  mocks.session.mockReset().mockResolvedValue({ user: { isSuperAdmin: true } })
})
afterEach(() => vi.restoreAllMocks())

describe('school request account authority', () => {
  it.each(['/auth/logout', '/auth/change-password', '/auth/profile', '/account/mfa', '/account/sessions', '/account/sessions/abc'])(
    'uses the primary account for a global administrator at %s', async path => {
      let observed = ''
      await schoolRequest(request(path), async () => { observed = currentSchool().schema; return new Response() })
      expect(observed).toBe('public')
      expect(mocks.query).toHaveBeenCalledTimes(1)
    },
  )
  it('keeps an ordinary school account in its own schema', async () => {
    mocks.session.mockResolvedValue(null)
    let observed = ''
    await schoolRequest(request('/auth/change-password'), async () => { observed = currentSchool().schema; return new Response() })
    expect(observed).toBe(schema)
  })
  it('does not label registry/database failures as malformed client input', async () => {
    mocks.query.mockRejectedValue(new Error('registry unavailable'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await handler(request('/auth/me'), {} as Context)
    expect(response.status).toBe(500)
    expect((await response.json()).error.code).toBe('INTERNAL_ERROR')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })
  it('still reports an unreadable body as client input failure', async () => {
    const response = await handler(new Request('http://localhost:8001/api/auth/login', {
      method: 'POST', body: new ReadableStream({ start(controller) { controller.error(new Error('broken stream')) } }), duplex: 'half',
    } as RequestInit), {} as Context)
    expect(response.status).toBe(400)
    expect((await response.json()).error.code).toBe('INVALID_BODY')
  })
})
