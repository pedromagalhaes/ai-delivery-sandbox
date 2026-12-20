import { computed, onMounted, onUnmounted, ref } from 'vue'

export interface TimeLeft {
  days: number
  hours: number
  minutes: number
  seconds: number
}

export function getTimeLeft(target: Date, now: Date): TimeLeft | null {
  const diff = target.getTime() - now.getTime()
  if (diff <= 0) return null
  const totalSeconds = Math.floor(diff / 1000)
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  }
}

export function useCountdown(startsAt: string) {
  const target = new Date(startsAt)
  const now = ref(new Date())
  let timer: ReturnType<typeof setInterval> | undefined

  onMounted(() => {
    timer = setInterval(() => {
      now.value = new Date()
    }, 1000)
  })

  onUnmounted(() => clearInterval(timer))

  const timeLeft = computed(() => getTimeLeft(target, now.value))

  return { timeLeft }
}
