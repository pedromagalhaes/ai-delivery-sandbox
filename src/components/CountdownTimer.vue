<script setup lang="ts">
import { computed } from 'vue'
import { useCountdown } from '@/composables/useCountdown'
import { useContent } from '@/composables/useContent'

const props = defineProps<{ startsAt: string }>()

const { t } = useContent()
const { timeLeft } = useCountdown(props.startsAt)

const units = computed(() => {
  const labels = t.value.hero.countdown
  const left = timeLeft.value
  if (!left) return []
  return [
    { key: 'days', value: left.days, label: labels.days },
    { key: 'hours', value: left.hours, label: labels.hours },
    { key: 'minutes', value: left.minutes, label: labels.minutes },
    { key: 'seconds', value: left.seconds, label: labels.seconds },
  ]
})
</script>

<template>
  <div class="countdown" data-testid="countdown">
    <template v-if="units.length">
      <div v-for="unit in units" :key="unit.key" class="countdown__unit">
        <span class="countdown__value">{{ String(unit.value).padStart(2, '0') }}</span>
        <span class="countdown__label">{{ unit.label }}</span>
      </div>
    </template>
    <p v-else class="countdown__started">{{ t.hero.countdown.started }}</p>
  </div>
</template>

<style scoped>
.countdown {
  display: flex;
  gap: var(--space-4);
}

.countdown__unit {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 72px;
  padding: var(--space-3) var(--space-2);
  background: var(--color-glass);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  backdrop-filter: blur(8px);
}

.countdown__value {
  font: 700 var(--text-xl) / 1 var(--font-display);
  font-variant-numeric: tabular-nums;
}

.countdown__label {
  margin-top: var(--space-1);
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.countdown__started {
  font: 600 var(--text-lg) var(--font-display);
}

@media (max-width: 639px) {
  .countdown {
    gap: var(--space-2);
  }

  .countdown__unit {
    min-width: 60px;
  }
}
</style>
