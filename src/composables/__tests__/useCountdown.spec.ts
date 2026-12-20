import { describe, expect, it } from 'vitest'
import { getTimeLeft } from '../useCountdown'

describe('getTimeLeft', () => {
  it('splits the remaining time into units', () => {
    const now = new Date('2027-06-08T10:00:00Z')
    const target = new Date('2027-06-10T13:04:05Z')
    expect(getTimeLeft(target, now)).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5 })
  })

  it('returns null once the target has passed', () => {
    const now = new Date('2027-06-10T13:00:01Z')
    const target = new Date('2027-06-10T13:00:00Z')
    expect(getTimeLeft(target, now)).toBeNull()
  })

  it('returns null at the exact target time', () => {
    const date = new Date('2027-06-10T13:00:00Z')
    expect(getTimeLeft(date, date)).toBeNull()
  })
})
