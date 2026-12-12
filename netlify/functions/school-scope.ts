import { AsyncLocalStorage } from 'node:async_hooks'

export const PRIMARY_SCHOOL_ID = '00000000-0000-4000-8000-000000000001'
// hideJunior: the request may not see grades 5–7 (migration 0044). Only set for API requests of non-super administrators.
export type SchoolScope = { id: string; schema: string; globalAdmin?: boolean; globalUser?: { id: string; username: string }; hideJunior?: boolean; lockedToAssignedSchool?: boolean }
export const schoolScope = new AsyncLocalStorage<SchoolScope>()
export function currentSchool() { return schoolScope.getStore() ?? { id: PRIMARY_SCHOOL_ID, schema: 'public' } }
export function inPrimarySchool<T>(work: () => T, hideJunior = false): T { return schoolScope.run({ id: PRIMARY_SCHOOL_ID, schema: 'public', hideJunior }, work) }
