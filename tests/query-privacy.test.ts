import { expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { clearProtectedQueries } from '../src/auth/query-privacy'

it('clears all account and admin data without interrupting anonymous guest queries', () => {
  const client = new QueryClient()
  const publicKeys = [['public-site'], ['public-news', 'article-id']]
  const privateKeys = [['me'], ['users'], ['public-site-admin'], ['public-teacher-admin', 'teacher-id'], ['unknown-future-private-query']]
  for (const key of [...publicKeys, ...privateKeys]) client.setQueryData(key, { loaded: true })
  clearProtectedQueries(client)
  for (const key of publicKeys) expect(client.getQueryData(key)).toEqual({ loaded: true })
  for (const key of privateKeys) expect(client.getQueryData(key)).toBeUndefined()
  client.clear()
})
