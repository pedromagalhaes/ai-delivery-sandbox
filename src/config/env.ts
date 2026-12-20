export const eventConfig = {
  name: 'Northlight Festival',
  // Opening night, Europe/Berlin local time.
  startsAt: '2027-09-16T19:00:00',
  timeZone: 'Europe/Berlin',
  city: 'Lumenhaven',
} as const

export const integrations = {
  newsletterEndpoint: 'https://api.example.com/v1/newsletter/subscribe',
  analyticsId: 'NL-SANDBOX-0000',
} as const
