import { describe, expect, it, vi } from 'vitest'
import { isStrongPassword } from '../shared/password-policy'
import { strongPasswordSchema } from '../netlify/functions/password-schema'
import { confirmedLogout } from '../src/auth/confirmed-logout'

describe('security boundaries', () => {
  it('rejects passwords beyond bcrypt’s 72 byte limit, including UTF-8', () => {
    for (const [candidate, accepted] of [
      ['Aa1!' + 'a'.repeat(68), true],
      ['Aa1!' + 'a'.repeat(69), false],
      ['Aa1!' + '\u00e9'.repeat(34), true],
      ['Aa1!' + '\u00e9'.repeat(35), false],
    ] as [string, boolean][]) {
      // The dependency-free predicate the browser uses and the zod schema the
      // API uses must never disagree about the same password.
      expect(isStrongPassword(candidate)).toBe(accepted)
      expect(strongPasswordSchema.safeParse(candidate).success).toBe(accepted)
    }
    for (const weak of ['Sh0rt!aA', 'nouppercase1!aaa', 'NOLOWERCASE1!AAA', 'NoDigitsHere!aaa', 'NoSymbol1aaaaaaa']) {
      expect(isStrongPassword(weak)).toBe(false)
      expect(strongPasswordSchema.safeParse(weak).success).toBe(false)
    }
  })
  it('retains local session when logout cannot reach the server', async () => {
    const clear = vi.fn()
    await expect(confirmedLogout(() => Promise.reject(new Error('offline')), () => false, clear)).rejects.toThrow('tasdiqlanmadi')
    expect(clear).not.toHaveBeenCalled()
  })
  it('clears local state on confirmed logout or already-expired session', async () => {
    const clear = vi.fn()
    await confirmedLogout(() => Promise.resolve(), () => false, clear)
    await confirmedLogout(() => Promise.reject(401), (error) => error === 401, clear)
    expect(clear).toHaveBeenCalledTimes(2)
  })
})
