<script lang="ts">
  import {view} from '@bilimusic/plugin-sdk/view'

  let {
    seed = '',
    glyph = '♪',
    caption = '',
    src = '',
    artworkRef = ''
  }: {seed?: string; glyph?: string; caption?: string; src?: string; artworkRef?: string} = $props()

  let failed = $state(false)
  let resolvedSrc = $state('')

  $effect(() => {
    const ref = artworkRef
    if (!ref) {
      resolvedSrc = ''
      return
    }
    let cancelled = false
    let resolvedUrl = ''
    view.resolveArtwork(ref).then(url => {
      if (cancelled) {
        if (url) view.releaseArtwork(url).catch(() => {})
        return
      }
      if (url) {
        resolvedUrl = url
        resolvedSrc = url
      }
    }).catch(() => {})
    return () => {
      cancelled = true
      if (resolvedUrl) view.releaseArtwork(resolvedUrl).catch(() => {})
      if (resolvedSrc === resolvedUrl) resolvedSrc = ''
    }
  })

  const imageSrc = $derived(resolvedSrc || src)
  $effect(() => {
    const value = imageSrc
    if (value) failed = false
  })

  const style = $derived.by(() => {
    let hash = 2166136261
    for (let index = 0; index < seed.length; index += 1) {
      hash ^= seed.charCodeAt(index)
      hash = Math.imul(hash, 16777619)
    }
    const base = (hash >>> 0) % 360
    const second = (base + 48 + ((hash >>> 4) % 70)) % 360
    const third = (base + 178) % 360
    return `--c1: hsl(${base} 86% 64%); --c2: hsl(${second} 82% 50%); --c3: hsl(${third} 74% 38%);`
  })
  const letter = $derived((glyph || '♪').trim().slice(0, 1).toUpperCase() || '♪')
</script>

<div class="cover" {style} aria-label={caption || '封面'}>
  {#if imageSrc && !failed}
    <img class="cover-image" src={imageSrc} alt={caption || ''} loading="lazy" onerror={() => (failed = true)} />
  {/if}
  <span class="orb orb-a"></span>
  <span class="orb orb-b"></span>
  <span class="rings"></span>
  <span class="letter">{letter}</span>
</div>

<style>
  .cover {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 14%;
    overflow: hidden;
    background: linear-gradient(135deg, var(--c1), var(--c2) 55%, var(--c3));
    box-shadow:
      0 24px 60px rgba(0, 0, 0, 0.38),
      inset 0 0 0 1px rgba(255, 255, 255, 0.14);
    display: grid;
    place-items: center;
    isolation: isolate;
  }
  .cover-image {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .orb {
    position: absolute;
    border-radius: 50%;
    filter: blur(2px);
  }
  .orb-a {
    width: 62%;
    aspect-ratio: 1;
    right: -14%;
    top: -16%;
    background: rgba(255, 255, 255, 0.34);
  }
  .orb-b {
    width: 72%;
    aspect-ratio: 1;
    left: -20%;
    bottom: -24%;
    background: rgba(0, 0, 0, 0.28);
  }
  .rings {
    position: absolute;
    inset: 14%;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.28);
    box-shadow:
      0 0 0 14px rgba(255, 255, 255, 0.08),
      0 0 0 28px rgba(255, 255, 255, 0.04);
  }
  .letter {
    position: relative;
    z-index: 1;
    font-family: 'Noto Serif SC', 'Songti SC', Georgia, serif;
    font-weight: 800;
    font-size: 44%;
    color: rgba(255, 255, 255, 0.92);
    text-shadow: 0 2px 18px rgba(0, 0, 0, 0.28);
  }
</style>
