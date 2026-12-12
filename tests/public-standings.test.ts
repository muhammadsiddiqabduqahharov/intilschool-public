import { describe, expect, it } from 'vitest'
import { publicPupilName } from '../netlify/functions/public-schedule-handlers'

describe('publicPupilName', () => {
  it('formats Uzbek full names into safe public format (Ism F.)', () => {
    expect(publicPupilName("Abduqaxorov Muhammadsidiq Elmurod o'g'li")).toBe('Muhammadsidiq A.')
    expect(publicPupilName('Yunusova Maxbubaxon')).toBe('Maxbubaxon Y.')
    expect(publicPupilName('Karimova Sabrina')).toBe('Sabrina K.')
    expect(publicPupilName('Ahmedov Akbarjon Azamjon o‘g‘li')).toBe('Akbarjon A.')
    expect(publicPupilName('Dilnoza')).toBe('Dilnoza')
    expect(publicPupilName('')).toBe('')
  })
})
