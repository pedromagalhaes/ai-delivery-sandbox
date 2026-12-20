export type Locale = 'en' | 'de' | 'fr'

export interface SiteContent {
  nav: {
    links: { label: string; href: string }[]
    menu: string
    close: string
    theme: { label: string; system: string; light: string; dark: string }
  }
  hero: {
    eyebrow: string
    title: string
    subtitle: string
    dates: string
    primaryCta: string
    secondaryCta: string
    countdown: { days: string; hours: string; minutes: string; seconds: string; started: string }
  }
  highlights: {
    title: string
    items: { title: string; text: string }[]
  }
  schedule: {
    title: string
    columns: { time: string; event: string; venue: string }
    days: { label: string; items: { time: string; event: string; venue: string }[] }[]
  }
  artists: {
    title: string
    items: { name: string; discipline: string; country: string }[]
  }
  testimonials: {
    title: string
    previous: string
    next: string
    items: { quote: string; author: string }[]
  }
  newsletter: {
    title: string
    text: string
    placeholder: string
    submit: string
    success: string
    invalid: string
    error: string
  }
  faq: {
    title: string
    items: { question: string; answer: string }[]
  }
  footer: {
    tagline: string
    copyright: string
    links: { label: string; href: string }[]
  }
}
