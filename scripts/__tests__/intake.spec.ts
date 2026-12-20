// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { extractImageUrls, filterComments, sniffImage, type IssueComment } from '../intake.ts'

const comment = (overrides: Partial<IssueComment>): IssueComment => ({
  id: 1,
  html_url: 'https://github.com/o/r/issues/1#issuecomment-1',
  body: 'text',
  created_at: '2027-01-01T10:00:00Z',
  updated_at: '2027-01-01T10:00:00Z',
  author_association: 'NONE',
  user: { login: 'someone', type: 'User' },
  ...overrides,
})

const options = { requester: 'req', botLogin: 'agent[bot]', cutoff: '2027-01-01T12:00:00Z' }

describe('filterComments', () => {
  it('keeps the requester, maintainers and the bot', () => {
    const result = filterComments(
      [
        comment({ user: { login: 'req', type: 'User' } }),
        comment({ user: { login: 'dev', type: 'User' }, author_association: 'COLLABORATOR' }),
        comment({ user: { login: 'agent[bot]', type: 'Bot' } }),
      ],
      options,
    )
    expect(result.map((c) => c.role)).toEqual(['requester', 'maintainer', 'bot'])
  })

  it('drops comments from anyone else', () => {
    expect(filterComments([comment({ author_association: 'CONTRIBUTOR' })], options)).toEqual([])
  })

  it('drops comments edited after the label was added', () => {
    const late = comment({
      user: { login: 'req', type: 'User' },
      updated_at: '2027-01-01T12:00:01Z',
    })
    expect(filterComments([late], options)).toEqual([])
  })

  it('drops a lookalike bot name', () => {
    const fake = comment({ user: { login: 'agent-bot', type: 'User' } })
    expect(filterComments([fake], options)).toEqual([])
  })
})

describe('extractImageUrls', () => {
  it('finds GitHub attachments and ignores other hosts', () => {
    const text = [
      '![shot](https://github.com/user-attachments/assets/1a2b-3c4d)',
      '<img src="https://private-user-images.githubusercontent.com/1/abc.png?jwt=x">',
      '![x](https://other.example/a.png)',
      '![dup](https://github.com/user-attachments/assets/1a2b-3c4d)',
    ].join('\n')
    expect(extractImageUrls(text)).toEqual([
      'https://github.com/user-attachments/assets/1a2b-3c4d',
      'https://private-user-images.githubusercontent.com/1/abc.png?jwt=x',
    ])
  })
})

describe('sniffImage', () => {
  it.each([
    [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'png'],
    [[0xff, 0xd8, 0xff, 0xe0], 'jpg'],
    [[0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'gif'],
    [[0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 'webp'],
    [[0x3c, 0x73, 0x76, 0x67], null],
  ])('detects %j as %s', (bytes, expected) => {
    expect(sniffImage(new Uint8Array(bytes))).toBe(expected)
  })
})
