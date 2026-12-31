import { describe, expect, it } from 'vitest'
import { allowedEmails, isAllowedOwner, signedInDirectly } from '../../netlify/lib/owner-session.mjs'

const token = (provider, email = 'owner@example.com') => ({ email, firebase: { sign_in_provider: provider } })
const owners = allowedEmails(' Owner@example.com, ')

describe('owner session', () => {
  it('accepts a password sign-in from an allowed email only', () => {
    expect(isAllowedOwner(token('password'), owners)).toBe(true)
    expect(isAllowedOwner(token('password', 'stranger@example.com'), owners)).toBe(false)
    expect(isAllowedOwner(token('password', undefined), new Set())).toBe(false)
  })

  it('refuses the custom tokens every visitor used to get, even for the owner', () => {
    expect(isAllowedOwner(token('custom'), owners)).toBe(false)
    expect(signedInDirectly(token('custom'))).toBe(false)
    expect(signedInDirectly({})).toBe(false)
  })
})
