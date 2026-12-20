<script setup lang="ts">
import { computed, ref } from 'vue'
import SectionHeading from '@/components/SectionHeading.vue'
import { useContent } from '@/composables/useContent'

const { t } = useContent()
const index = ref(0)

const items = computed(() => t.value.testimonials.items)
const current = computed(() => items.value[index.value])

function next() {
  index.value = (index.value + 1) % items.value.length
}

function previous() {
  index.value = (index.value - 1 + items.value.length) % items.value.length
}
</script>

<template>
  <section id="testimonials" class="section" data-testid="section-testimonials">
    <div class="container testimonials">
      <SectionHeading :title="t.testimonials.title" />

      <figure class="testimonials__card" data-testid="testimonial">
        <blockquote class="testimonials__quote">{{ current?.quote }}</blockquote>
        <figcaption class="testimonials__author">{{ current?.author }}</figcaption>
      </figure>

      <div class="testimonials__controls">
        <button
          type="button"
          class="testimonials__btn"
          data-testid="testimonial-prev"
          @click="previous"
        >
          {{ t.testimonials.previous }}
        </button>
        <span class="testimonials__count">{{ index + 1 }} / {{ items.length }}</span>
        <button
          type="button"
          class="testimonials__btn"
          data-testid="testimonial-next"
          @click="next"
        >
          {{ t.testimonials.next }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.testimonials {
  text-align: center;
}

.testimonials__card {
  max-width: 720px;
  min-height: 180px;
  margin: 0 auto;
}

.testimonials__quote {
  font: 500 var(--text-xl) / 1.4 var(--font-display);
  letter-spacing: -0.01em;
}

.testimonials__quote::before {
  content: '“';
}

.testimonials__quote::after {
  content: '”';
}

.testimonials__author {
  margin-top: var(--space-4);
  color: var(--color-text-muted);
}

.testimonials__controls {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-6);
  margin-top: var(--space-8);
}

.testimonials__btn {
  background: none;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-pill);
  color: var(--color-text);
  padding: var(--space-2) var(--space-4);
  font: 600 var(--text-sm) var(--font-sans);
  cursor: pointer;
}

.testimonials__count {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}
</style>
