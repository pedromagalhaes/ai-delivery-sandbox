<script setup lang="ts">
import { ref } from 'vue'
import BaseButton from '@/components/BaseButton.vue'
import { isValidEmail } from '@/composables/useEmailValidation'
import { useContent } from '@/composables/useContent'
import { subscribe } from '@/services/newsletter'

const { t } = useContent()

const email = ref('')
const status = ref<'idle' | 'sending' | 'success' | 'invalid' | 'error'>('idle')

async function onSubmit() {
  if (!isValidEmail(email.value)) {
    status.value = 'invalid'
    return
  }
  status.value = 'sending'
  const result = await subscribe(email.value.trim())
  status.value = result.ok ? 'success' : 'error'
  if (result.ok) email.value = ''
}
</script>

<template>
  <section id="newsletter" class="section" data-testid="section-newsletter">
    <div class="container">
      <div class="newsletter">
        <h2 class="newsletter__title">{{ t.newsletter.title }}</h2>
        <p class="newsletter__text">{{ t.newsletter.text }}</p>

        <form class="newsletter__form" novalidate @submit.prevent="onSubmit">
          <label for="newsletter-email" class="visually-hidden">{{
            t.newsletter.placeholder
          }}</label>
          <input
            id="newsletter-email"
            v-model="email"
            type="email"
            class="newsletter__input"
            :placeholder="t.newsletter.placeholder"
            autocomplete="email"
            data-testid="newsletter-email"
          />
          <BaseButton type="submit" :disabled="status === 'sending'">{{
            t.newsletter.submit
          }}</BaseButton>
        </form>

        <p
          v-if="status === 'success' || status === 'invalid' || status === 'error'"
          class="newsletter__message"
          :class="`newsletter__message--${status}`"
          role="status"
          data-testid="newsletter-message"
        >
          {{ t.newsletter[status] }}
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.newsletter {
  max-width: 720px;
  margin: 0 auto;
  padding: var(--space-12) var(--space-8);
  text-align: center;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background:
    radial-gradient(circle at top left, var(--color-accent-wash), transparent 60%),
    var(--color-surface);
}

.newsletter__title {
  font: 700 var(--text-2xl) / 1.2 var(--font-display);
}

.newsletter__text {
  margin: var(--space-4) auto var(--space-8);
  max-width: 480px;
  color: var(--color-text-muted);
}

.newsletter__form {
  display: flex;
  gap: var(--space-3);
  max-width: 480px;
  margin: 0 auto;
}

.newsletter__input {
  flex: 1;
  min-width: 0;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  font: var(--text-base) var(--font-sans);
}

.newsletter__input:focus {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}

.newsletter__message {
  margin-top: var(--space-4);
  font-size: var(--text-sm);
}

.newsletter__message--success {
  color: var(--color-success);
}

.newsletter__message--invalid,
.newsletter__message--error {
  color: var(--color-error);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@media (max-width: 639px) {
  .newsletter__form {
    flex-direction: column;
  }
}
</style>
