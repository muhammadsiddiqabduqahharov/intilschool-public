import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/auth-context'
import { api } from '@/lib/api'
import { tr } from '../../shared/text'

export const PRIMARY_SCHOOL = '00000000-0000-4000-8000-000000000001'
/** Routes every following API request to this school. */
export function rememberSchool(id: string) {
  // i18n-data: cookie attributes are protocol values, never translated.
  document.cookie = ['intil_school=' + encodeURIComponent(id), 'Path=/', 'SameSite=Lax', 'Max-Age=31536000', location.protocol === 'https:' ? 'Secure' : ''].filter(Boolean).join('; ')
}
export function selectSchool(id: string) {
  rememberSchool(id)
  location.assign('/login')
}
/** Switches the active school for an already-signed-in global administrator. */
export function switchActiveSchool(id: string, targetPath = '/dashboard') {
  rememberSchool(id)
  location.assign(targetPath)
}
export function currentSchoolCookie() {
  return document.cookie.split('; ').find(value => value.startsWith('intil_school='))?.split('=')[1] || PRIMARY_SCHOOL
}
export function SchoolSelector() {
  const { user } = useAuth()
  const isGlobal = Boolean(user?.isGlobalAdmin)
  const query = useQuery({
    queryKey: ['school-directory'],
    queryFn: () => api<{ schools: { id: string; name: string }[] }>('/schools/available'),
    enabled: isGlobal,
  })
  const selected = currentSchoolCookie()
  const known = query.data?.schools.some(school => school.id === selected)
  if (!isGlobal || !query.data || !query.data.schools.length || (query.data.schools.length < 2 && known)) return null
  return <label className="mb-4 block space-y-2 text-sm font-medium">{tr('Maktab')}<select aria-label={tr('Maktab')} className="w-full rounded-md border bg-background p-2" value={known ? selected : ''} onChange={event => selectSchool(event.target.value)}>
    {!known && <option value="" disabled>{tr('Maktab')}</option>}
    {query.data.schools.map(school => <option key={school.id} value={school.id}>{school.name}</option>)}
  </select></label>
}
