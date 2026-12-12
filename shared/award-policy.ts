/** Legacy shorthand is ambiguous: ask for a concrete activity or use Certificates. */
export function shorthandSubject(title: string): string | null {
  const value = title.trim().toLowerCase().replace(/[‘’`']/g, '').replace(/\s+/g, ' ')
  if (/^(bio|biologiya)(\s+[abc]\+?)?$/.test(value)) return 'biologiya'
  if (/^(matem|matematika)(\s+[abc]\+?)?$/.test(value)) return 'matematika'
  if (/^(ona tili|ona til|ona)(\s+[abc]\+?)?$/.test(value)) return 'ona tili'
  if (/^(kimyo|fizika|tarix|geografiya)(\s+[abc]\+?)?$/.test(value)) return value.split(' ')[0]
  return null
}

export const MANUAL_REWARD_KINDS = ['PROJECT', 'SERVICE', 'COMPETITION', 'OTHER'] as const
export function awardIdentity(value: string) { return value.trim().toLowerCase().replace(/\s+/g, ' ') }
