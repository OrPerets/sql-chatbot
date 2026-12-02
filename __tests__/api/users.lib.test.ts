import { getAllUsers, createPasswordResetToken, applyPasswordResetToken, getCoinsBalance, setCoinsBalance } from '@/lib/users'

describe('Users lib', () => {
  it('exports functions', () => {
    expect(typeof getAllUsers).toBe('function')
    expect(typeof createPasswordResetToken).toBe('function')
    expect(typeof applyPasswordResetToken).toBe('function')
    expect(typeof getCoinsBalance).toBe('function')
    expect(typeof setCoinsBalance).toBe('function')
  })
})


