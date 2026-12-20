<script setup lang="ts">
import SiteNav from '@/components/SiteNav.vue'
import ArtistsSection from '@/sections/ArtistsSection.vue'
import FaqSection from '@/sections/FaqSection.vue'
import HeroSection from '@/sections/HeroSection.vue'
import HighlightsSection from '@/sections/HighlightsSection.vue'
import NewsletterSection from '@/sections/NewsletterSection.vue'
import ScheduleSection from '@/sections/ScheduleSection.vue'
import SiteFooter from '@/sections/SiteFooter.vue'
import TestimonialsSection from '@/sections/TestimonialsSection.vue'
</script>

<template>
  <SiteNav />
  <main>
    <HeroSection />
    <HighlightsSection />
    <ScheduleSection />
    <ArtistsSection />
    <TestimonialsSection />
    <NewsletterSection />
    <FaqSection />
  </main>
  <SiteFooter />
</template>
