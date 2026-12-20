<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import ThemeSwitcher from '@/components/ThemeSwitcher.vue'
import { safeHref } from '@/config/links'
import { useContent } from '@/composables/useContent'

const { t, locale, locales, setLocale } = useContent()

const menuOpen = ref(false)
const scrolled = ref(false)

function onScroll() {
  scrolled.value = window.scrollY > 24
}

function toggleMenu() {
  menuOpen.value = !menuOpen.value
}

onMounted(() => {
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
})

onUnmounted(() => window.removeEventListener('scroll', onScroll))
</script>

<template>
  <header class="nav" :class="{ 'nav--scrolled': scrolled || menuOpen }">
    <div class="nav__inner container">
      <a href="#top" class="nav__brand">Northlight</a>

      <button
        class="nav__toggle"
        type="button"
        :aria-expanded="menuOpen"
        aria-controls="nav-menu"
        data-testid="nav-toggle"
        @click="toggleMenu"
      >
        {{ menuOpen ? t.nav.close : t.nav.menu }}
      </button>

      <nav id="nav-menu" class="nav__menu" :class="{ 'nav__menu--open': menuOpen }">
        <ul class="nav__links">
          <li v-for="link in t.nav.links" :key="link.href">
            <a :href="safeHref(link.href)" class="nav__link" @click="menuOpen = false">{{
              link.label
            }}</a>
          </li>
        </ul>

        <div class="nav__locales" role="group" aria-label="Language">
          <button
            v-for="item in locales"
            :key="item.code"
            type="button"
            class="nav__locale"
            :class="{ 'nav__locale--active': item.code === locale }"
            :aria-pressed="item.code === locale"
            @click="setLocale(item.code)"
          >
            {{ item.label }}
          </button>
        </div>

        <ThemeSwitcher />
      </nav>
    </div>
  </header>
</template>

<style scoped>
.nav {
  position: fixed;
  inset: 0 0 auto;
  z-index: 10;
  height: var(--nav-height);
  transition:
    background var(--transition),
    border-color var(--transition);
  border-bottom: 1px solid transparent;
}

.nav--scrolled {
  background: var(--color-nav-bg);
  backdrop-filter: blur(12px);
  border-bottom-color: var(--color-border);
}

.nav__inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 100%;
}

.nav__brand {
  font: 700 var(--text-lg) var(--font-display);
  text-decoration: none;
  letter-spacing: -0.01em;
}

.nav__toggle {
  display: none;
  background: none;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-pill);
  color: var(--color-text);
  padding: var(--space-2) var(--space-4);
  font: 600 var(--text-sm) var(--font-sans);
  cursor: pointer;
}

.nav__menu {
  display: flex;
  align-items: center;
  gap: var(--space-6);
}

.nav__links {
  display: flex;
  gap: var(--space-6);
  list-style: none;
  padding: 0;
}

.nav__link {
  text-decoration: none;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  transition: color var(--transition);
}

.nav__link:hover {
  color: var(--color-text);
}

.nav__locales {
  display: flex;
  gap: var(--space-1);
}

.nav__locale {
  background: none;
  border: none;
  color: var(--color-text-muted);
  font: 600 var(--text-xs) var(--font-sans);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.nav__locale--active {
  color: var(--color-text);
  background: var(--color-hover);
}

@media (max-width: 767px) {
  .nav__toggle {
    display: block;
  }

  .nav__menu {
    position: fixed;
    inset: var(--nav-height) 0 auto;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-6);
    padding: var(--space-8) var(--space-6);
    background: var(--color-bg);
    border-bottom: 1px solid var(--color-border);
    display: none;
  }

  .nav__menu--open {
    display: flex;
  }

  .nav__links {
    flex-direction: column;
    gap: var(--space-4);
  }

  .nav__link {
    font-size: var(--text-lg);
  }
}
</style>
