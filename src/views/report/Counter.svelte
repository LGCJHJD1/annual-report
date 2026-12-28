<script lang="ts">
  let {
    value,
    duration = 1300,
    format = (n: number) => Math.round(n).toLocaleString('zh-CN')
  }: {
    value: number
    duration?: number
    format?: (n: number) => string
  } = $props()

  let display = $state(0)

  $effect(() => {
    const target = value
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      display = target
      return
    }
    const started = performance.now()
    const total = Math.max(1, duration)
    let frame = 0
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / total)
      const eased = 1 - Math.pow(1 - progress, 3)
      display = target * eased
      if (progress < 1) frame = requestAnimationFrame(tick)
      else display = target
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })
</script>

<span>{format(display)}</span>
