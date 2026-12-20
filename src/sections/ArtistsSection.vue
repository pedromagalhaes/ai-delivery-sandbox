<script setup lang="ts">
import RevealOnScroll from '@/components/RevealOnScroll.vue'
import SectionHeading from '@/components/SectionHeading.vue'
import { useContent } from '@/composables/useContent'

const { t } = useContent()

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
}
</script>

<template>
  <section id="artists" class="section" data-testid="section-artists">
    <div class="container">
      <SectionHeading :title="t.artists.title" />
      <RevealOnScroll>
        <ul class="artists">
          <li v-for="artist in t.artists.items" :key="artist.name" class="artists__card">
            <span class="artists__avatar" aria-hidden="true">{{ initials(artist.name) }}</span>
            <div>
              <h3 class="artists__name">{{ artist.name }}</h3>
              <p class="artists__meta">{{ artist.discipline }} · {{ artist.country }}</p>
            </div>
          </li>
        </ul>
      </RevealOnScroll>
    </div>
  </section>
</template>

<style scoped>
.artists {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: var(--space-4);
  list-style: none;
  padding: 0;
}

.artists__card {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
}

.artists__avatar {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--color-glow-1), var(--color-glow-3));
  font: 700 var(--text-base) var(--font-display);
}

.artists__name {
  font: 600 var(--text-base) var(--font-display);
}

.artists__meta {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
</style>
