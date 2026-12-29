import { describe, expect, it } from 'vitest'
import { recruitingKeys } from '../../src/lib/positions'

describe('recruitingKeys', () => {
  it('uses the feminine setter for women only', () => {
    expect(recruitingKeys({ name: 'D1', league: '1L', recruiting: ['setter', 'libero'] })).toEqual(['posSetterF', 'posLibero'])
    expect(recruitingKeys({ name: 'H1', league: '1L', recruiting: ['setter'] })).toEqual(['posSetter'])
  })
  it('falls back to a plain member for an unknown position', () => {
    expect(recruitingKeys({ name: 'H1', league: '', recruiting: ['new_role'] })).toEqual(['posPlayer'])
  })
})
