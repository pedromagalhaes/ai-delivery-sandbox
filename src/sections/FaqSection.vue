<script setup lang="ts">
import SectionHeading from '@/components/SectionHeading.vue'
import { useContent } from '@/composables/useContent'

const { t } = useContent()
</script>

<template>
  <section id="faq" class="section" data-testid="section-faq">
    <div class="container faq">
      <SectionHeading :title="t.faq.title" />
      <div class="faq__list">
        <details v-for="item in t.faq.items" :key="item.question" class="faq__item">
          <summary class="faq__question">{{ item.question }}</summary>
          <p class="faq__answer">{{ item.answer }}</p>
        </details>
      </div>
    </div>
  </section>
</template>

<style scoped>
.faq {
  max-width: 800px;
}

.faq__item {
  border-bottom: 1px solid var(--color-border);
}

.faq__question {
  padding: var(--space-6) 0;
  font: 600 var(--text-lg) var(--font-display);
  cursor: pointer;
  list-style: none;
  display: flex;
  justify-content: space-between;
  gap: var(--space-4);
}

.faq__question::-webkit-details-marker {
  display: none;
}

.faq__question::after {
  content: '+';
  color: var(--color-accent-strong);
  transition: transform var(--transition);
}

.faq__item[open] .faq__question::after {
  transform: rotate(45deg);
}

.faq__answer {
  padding-bottom: var(--space-6);
  color: var(--color-text-muted);
}
</style>
