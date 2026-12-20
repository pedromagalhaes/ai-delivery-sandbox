import { computed, ref, watchEffect } from 'vue'
import { content, defaultLocale, locales, type Locale } from '@/content'

const locale = ref<Locale>(defaultLocale)

watchEffect(() => {
  if (typeof document !== 'undefined') document.documentElement.lang = locale.value
})

export function useContent() {
  const t = computed(() => content[locale.value])

  function setLocale(next: Locale) {
    locale.value = next
  }

  return { t, locale, locales, setLocale }
}
