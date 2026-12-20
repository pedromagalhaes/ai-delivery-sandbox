<script setup lang="ts">
import { useContent } from '@/composables/useContent'
import { useTheme, type ThemePreference } from '@/composables/useTheme'

const { t } = useContent()
const { preference, preferences, setTheme } = useTheme()

const icons: Record<ThemePreference, string> = {
  system: 'M4 5h16v11H4zM9 20h6M12 16v4',
  light:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  dark: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
}
</script>

<template>
  <div class="theme" role="radiogroup" :aria-label="t.nav.theme.label" data-testid="theme-switcher">
    <button
      v-for="option in preferences"
      :key="option"
      type="button"
      role="radio"
      class="theme__option"
      :class="{ 'theme__option--active': option === preference }"
      :aria-checked="option === preference"
      :aria-label="t.nav.theme[option]"
      :title="t.nav.theme[option]"
      :data-testid="`theme-${option}`"
      @click="setTheme(option)"
    >
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path :d="icons[option]" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.theme {
  display: flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-pill);
}

.theme__option {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--radius-pill);
  background: none;
  color: var(--color-text-muted);
  cursor: pointer;
  transition:
    background var(--transition),
    color var(--transition);
}

.theme__option:hover {
  color: var(--color-text);
}

.theme__option--active {
  background: var(--color-hover);
  color: var(--color-text);
}

.theme__option:focus-visible {
  outline: 2px solid var(--color-accent-strong);
  outline-offset: 2px;
}
</style>
