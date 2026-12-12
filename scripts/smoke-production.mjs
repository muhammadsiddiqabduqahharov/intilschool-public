// Run against `npm run test:preview` only: all accounts/data are synthetic.
import assert from 'node:assert/strict'
const origin = 'http://127.0.0.1:8017'
let checks = 0
async function expectStatus(path, status, options) {
  const response = await fetch(origin + path, options)
  assert.equal(response.status, status, `${path}: expected ${status}, got ${response.status}`)
  checks++
  return response
}
const health = await expectStatus('/healthz', 200)
assert.equal(await health.text(), 'ok')
const home = await expectStatus('/dashboard', 200)
assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/)
assert.equal(home.headers.get('cache-control'), 'no-cache')
await expectStatus('/not-an-asset.js', 404)
await expectStatus('/api/auth/me', 401)
await expectStatus('/dashboard', 405, { method: 'POST' })
for (const [username, role] of [['admin','ADMIN'],['audit.staff','STAFF'],['audit.teacher','TEACHER'],['audit.student','STUDENT']]) {
  const login = await expectStatus('/api/auth/login', 200, { method: 'POST', headers: { origin, 'content-type':'application/json', 'x-forwarded-proto':'https' }, body: JSON.stringify({ username, password:'Qa!Audit2026V' }) })
  const cookieHeader = login.headers.get('set-cookie')
  assert.ok(cookieHeader.startsWith('intilschool_session='), 'Untrusted proxy headers must not force an HTTPS-only cookie')
  const cookie = cookieHeader.split(';')[0]
  const headers = { cookie, origin }
  const me = await (await expectStatus('/api/auth/me', 200, { headers })).json()
  assert.equal(me.user.role, role)
  for (const path of ['/dashboard','/references','/league','/operations/day','/news','/timetable','/club-schedule','/podcasts','/team','/account/sessions']) await expectStatus('/api'+path, 200, { headers })
  for (const path of ['/admin/overview','/backups']) await expectStatus('/api'+path, role==='ADMIN'?200:403, { headers })
  await expectStatus('/api/auth/logout', 200, { method:'POST', headers: { ...headers, 'x-csrf-token':me.csrfToken } })
  await expectStatus('/api/auth/me', 401, { headers })
}
console.log(`Production HTTP smoke: ${checks} checks passed (4 roles, sessions, role boundaries, headers, routing).`)
