<script setup lang="ts">
import BaseButton from '@/components/BaseButton.vue'
import CountdownTimer from '@/components/CountdownTimer.vue'
import { eventConfig } from '@/config/env'
import { useContent } from '@/composables/useContent'

const { t } = useContent()
</script>

<template>
  <section id="top" class="hero" data-testid="section-hero">
    <div class="hero__glow" aria-hidden="true">
      <span class="hero__orb hero__orb--1" />
      <span class="hero__orb hero__orb--2" />
      <span class="hero__orb hero__orb--3" />
    </div>

    <div class="hero__content container">
      <p class="hero__eyebrow">{{ t.hero.eyebrow }}</p>
      <h1 class="hero__title">{{ t.hero.title }}</h1>
      <p class="hero__subtitle">{{ t.hero.subtitle }}</p>

      <CountdownTimer :starts-at="eventConfig.startsAt" class="hero__countdown" />

      <div class="hero__actions">
        <BaseButton href="#newsletter">{{ t.hero.primaryCta }}</BaseButton>
        <BaseButton href="#schedule" variant="ghost">{{ t.hero.secondaryCta }}</BaseButton>
      </div>
    </div>

    <a href="#highlights" class="hero__scroll" aria-label="Scroll down">
      <span />
    </a>
  </section>
</template>

<style scoped>
.hero {
  position: relative;
  min-height: 100vh;
  min-height: 100svh;
  display: flex;
  align-items: center;
  overflow: hidden;
  isolation: isolate;
}

.hero__glow {
  position: absolute;
  inset: 0;
  z-index: -1;
  filter: blur(80px);
  opacity: var(--glow-opacity);
}

.hero__orb {
  position: absolute;
  border-radius: 50%;
  animation: drift 18s ease-in-out infinite alternate;
}

.hero__orb--1 {
  width: 520px;
  height: 520px;
  background: var(--color-glow-1);
  top: -10%;
  left: -5%;
}

.hero__orb--2 {
  width: 420px;
  height: 420px;
  background: var(--color-glow-2);
  bottom: -15%;
  right: 5%;
  animation-delay: -6s;
}

.hero__orb--3 {
  width: 320px;
  height: 320px;
  background: var(--color-glow-3);
  top: 30%;
  right: 35%;
  animation-delay: -12s;
}

@keyframes drift {
  to {
    transform: translate(60px, -40px) scale(1.1);
  }
}

.hero__content {
  padding-top: var(--nav-height);
}

.hero__eyebrow {
  font-size: var(--text-sm);
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.hero__title {
  margin: var(--space-4) 0;
  font: 700 var(--text-hero) / 0.95 var(--font-display);
  letter-spacing: -0.04em;
}

.hero__subtitle {
  max-width: 560px;
  font-size: var(--text-lg);
  color: var(--color-text-muted);
}

.hero__countdown {
  margin: var(--space-8) 0;
}

.hero__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
}

.hero__scroll {
  position: absolute;
  bottom: var(--space-8);
  left: 50%;
  translate: -50% 0;
  width: 26px;
  height: 42px;
  border: 2px solid var(--color-border);
  border-radius: var(--radius-pill);
}

.hero__scroll span {
  position: absolute;
  top: 8px;
  left: 50%;
  width: 4px;
  height: 8px;
  translate: -50% 0;
  border-radius: 2px;
  background: var(--color-text);
  animation: scroll-hint 1.8s ease-in-out infinite;
}

@keyframes scroll-hint {
  50% {
    transform: translateY(10px);
    opacity: 0.3;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero__orb,
  .hero__scroll span {
    animation: none;
  }
}
</style>
