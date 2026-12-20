import { onMounted, onUnmounted, ref, type Ref } from 'vue'

export function useScrollReveal(target: Ref<HTMLElement | null>) {
  const visible = ref(false)
  let observer: IntersectionObserver | undefined

  onMounted(() => {
    if (!target.value || typeof IntersectionObserver === 'undefined') {
      visible.value = true
      return
    }
    observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          visible.value = true
          observer?.disconnect()
        }
      },
      { threshold: 0.15 },
    )
    observer.observe(target.value)
  })

  onUnmounted(() => observer?.disconnect())

  return { visible }
}
