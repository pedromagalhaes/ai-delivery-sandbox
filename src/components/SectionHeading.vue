<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <h2 class="section-heading">{{ title }}</h2>
</template>

<style scoped>
.section-heading {
  font: 700 var(--text-2xl) / 1.2 var(--font-display);
  margin-bottom: var(--space-12);
  letter-spacing: -0.02em;
}
</style>
