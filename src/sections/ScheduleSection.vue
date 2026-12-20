<script setup lang="ts">
import { computed, ref } from 'vue'
import SectionHeading from '@/components/SectionHeading.vue'
import { useContent } from '@/composables/useContent'

const { t } = useContent()
const activeDay = ref(0)

const day = computed(() => t.value.schedule.days[activeDay.value] ?? t.value.schedule.days[0])
</script>

<template>
  <section id="schedule" class="section schedule" data-testid="section-schedule">
    <div class="container">
      <SectionHeading :title="t.schedule.title" />

      <div class="schedule__tabs" role="tablist">
        <button
          v-for="(item, index) in t.schedule.days"
          :key="item.label"
          type="button"
          role="tab"
          class="schedule__tab"
          :class="{ 'schedule__tab--active': index === activeDay }"
          :aria-selected="index === activeDay"
          @click="activeDay = index"
        >
          {{ item.label }}
        </button>
      </div>

      <table v-if="day" class="schedule__table">
        <thead>
          <tr>
            <th>{{ t.schedule.columns.time }}</th>
            <th>{{ t.schedule.columns.event }}</th>
            <th>{{ t.schedule.columns.venue }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in day.items" :key="row.time + row.event">
            <td class="schedule__time">{{ row.time }}</td>
            <td>{{ row.event }}</td>
            <td class="schedule__venue">{{ row.venue }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.schedule {
  background: linear-gradient(180deg, transparent, var(--color-surface) 30%, transparent);
}

.schedule__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-8);
}

.schedule__tab {
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-border);
  background: none;
  color: var(--color-text-muted);
  font: 600 var(--text-sm) var(--font-sans);
  cursor: pointer;
}

.schedule__tab--active {
  background: var(--color-accent);
  border-color: var(--color-accent);
  color: var(--color-on-accent);
}

.schedule__table {
  width: 100%;
  min-width: 820px;
  border-collapse: collapse;
}

.schedule__table th,
.schedule__table td {
  text-align: left;
  padding: var(--space-4);
  border-bottom: 1px solid var(--color-border);
}

.schedule__table th {
  font-size: var(--text-xs);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--color-text-muted);
}

.schedule__time {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  white-space: nowrap;
}

.schedule__venue {
  color: var(--color-text-muted);
}
</style>
