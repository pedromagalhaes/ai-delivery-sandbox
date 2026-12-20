<script setup lang="ts">
import { safeHref } from '@/config/links'
import { useContent } from '@/composables/useContent'

const { t } = useContent()
</script>

<template>
  <footer class="footer" data-testid="section-footer">
    <div class="container footer__inner">
      <div>
        <p class="footer__brand">Northlight Festival</p>
        <p class="footer__tagline">{{ t.footer.tagline }}</p>
      </div>
      <ul class="footer__links">
        <li v-for="link in t.footer.links" :key="link.href">
          <a :href="safeHref(link.href)">{{ link.label }}</a>
        </li>
      </ul>
      <p class="footer__copyright">{{ t.footer.copyright }}</p>
    </div>
  </footer>
</template>

<style scoped>
.footer {
  padding: var(--space-12) 0;
  border-top: 1px solid var(--color-border);
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

.footer__inner {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: var(--space-6);
}

.footer__brand {
  font: 700 var(--text-base) var(--font-display);
  color: var(--color-text);
}

.footer__links {
  display: flex;
  gap: var(--space-6);
  list-style: none;
  padding: 0;
}

.footer__links a {
  text-decoration: none;
}

.footer__links a:hover {
  color: var(--color-text);
}

.footer__copyright {
  width: 100%;
}
</style>
