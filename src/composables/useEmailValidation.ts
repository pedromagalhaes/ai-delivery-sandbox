const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim())
}
