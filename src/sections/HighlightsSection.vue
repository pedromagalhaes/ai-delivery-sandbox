<script setup lang="ts">
import RevealOnScroll from '@/components/RevealOnScroll.vue'
import SectionHeading from '@/components/SectionHeading.vue'
import { useContent } from '@/composables/useContent'

const { t } = useContent()
</script>

<template>
  <section id="highlights" class="section" data-testid="section-highlights">
    <div class="container">
      <SectionHeading :title="t.highlights.title" />
      <RevealOnScroll>
        <ul class="highlights">
          <li v-for="item in t.highlights.items" :key="item.title" class="highlights__card">
            <h3 class="highlights__title">{{ item.title }}</h3>
            <p class="highlights__text">{{ item.text }}</p>
          </li>
        </ul>
      </RevealOnScroll>
    </div>
  </section>
</template>

<style scoped>
.highlights {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--space-6);
  list-style: none;
  padding: 0;
}

.highlights__card {
  padding: var(--space-8) var(--space-6);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.highlights__title {
  font: 600 var(--text-lg) var(--font-display);
  margin-bottom: var(--space-2);
}

.highlights__text {
  color: var(--color-text-muted);
}
</style>
