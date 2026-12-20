import { describe, expect, it } from 'vitest'
import { isValidEmail } from '../useEmailValidation'

describe('isValidEmail', () => {
  it.each(['name@example.com', 'first.last@sub.example.org', '  padded@example.com  '])(
    'accepts %s',
    (value) => {
      expect(isValidEmail(value)).toBe(true)
    },
  )

  it.each(['', 'plainaddress', 'two words@example.com', '@example.com', 'name@'])(
    'rejects "%s"',
    (value) => {
      expect(isValidEmail(value)).toBe(false)
    },
  )
})
