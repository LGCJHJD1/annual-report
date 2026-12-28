<script lang="ts">
  import {onMount, tick} from 'svelte'
  import {view} from '@bilimusic/plugin-sdk/view'
  import Counter from './Counter.svelte'
  import Cover from './Cover.svelte'
  import SeasonSlide from './SeasonSlide.svelte'
  import {
    deriveReport,
    formatDuration,
    formatDurationShort,
    formatPlays,
    type DayPoint,
    type RankItem,
    type Report,
    type SeasonKey,
    type SeasonShare
  } from '../../report/derive.ts'
  import type {RawReport} from '../../report/types.ts'
  import {renderShareCard} from './lib/shareCard.ts'

  const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
  const maxYear = new Date(Date.now() + SHANGHAI_OFFSET_MS).getUTCFullYear()
  const minYear = 2000
  const SLIDE = {
    cover: 0,
    overview: 1,
    tracks: 2,
    artists: 3,
    artistWall: 4,
    downloadChart: 5,
    calendar: 6,
    highlights: 7,
    monthly: 8,
    monthlyRhythm: 9,
    spring: 10,
    summer: 11,
    autumn: 12,
    winter: 13,
    seasons: 14,
    finale: 15
  } as const
  const slides = [
    '封面',
    '年度总览',
    '年度单曲',
    '年度歌手',
    '最爱歌手 TOP 10',
    '下载榜',
    '年度听歌日历',
    '高光时刻',
    '月度最爱歌手',
    '月度听歌节奏',
    '春',
    '夏',
    '秋',
    '冬',
    '四季占比',
    '分享'
  ]
  const totalSlides = slides.length
  const WALL_PALETTE: [string, string][] = [
    ['#d9f99d', '#6ee7b7'],
    ['#fef08a', '#facc15'],
    ['#fbcfe8', '#f9a8d4'],
    ['#bae6fd', '#60a5fa'],
    ['#fed7aa', '#fca5a5'],
    ['#a5f3fc', '#38bdf8'],
    ['#fde68a', '#fdba74'],
    ['#ffedd5', '#fb923c'],
    ['#ddd6fe', '#a78bfa'],
    ['#e0f2fe', '#7dd3fc']
  ]

  let loading = $state(true)
  let error = $state('')
  let warning = $state('')
  let raw = $state<RawReport | null>(null)
  let year = $state(maxYear)
  let active = $state(0)
  let mode = $state<'dark' | 'light'>('dark')
  let isFullscreen = $state(false)
  let exporting = $state(false)
  let copying = $state(false)
  let toast = $state('')
  let scroller: HTMLElement | undefined = $state()
  let savedIndex = 0
  let toastTimer = 0
  let scrollFrame = 0

  const report: Report | null = $derived(raw ? deriveReport(raw) : null)
  const topTrack: RankItem | undefined = $derived(report?.topTracks[0])
  const topArtist: RankItem | undefined = $derived(report?.topArtists[0])

  const heroDuration = $derived.by(() => {
    if (!report) return {value: 0, unit: '分钟', decimals: 0}
    if (report.totalDurationMs >= 3_600_000) {
      const hours = report.totalDurationMs / 3_600_000
      return {
        value: hours >= 100 ? Math.round(hours) : Math.round(hours * 10) / 10,
        unit: '小时',
        decimals: hours >= 100 ? 0 : 1
      }
    }
    return {value: Math.max(0, Math.round(report.totalDurationMs / 60_000)), unit: '分钟', decimals: 0}
  })

  const equivalentDays = $derived.by(() => {
    if (!report || report.totalDurationMs <= 0) return 0
    const days = report.totalDurationMs / 86_400_000
    return days >= 1 ? Math.round(days * 10) / 10 : 0
  })

  const monthMax = $derived.by(() => {
    if (!report) return 1
    return Math.max(
      1,
      ...report.months.map(month => (report.playsKnown ? month.plays : month.durationMs))
    )
  })

  const artistWall = $derived.by(() => {
    if (!report) return []
    const previous = report.previousArtistIds
    return report.topArtists.slice(0, 10).map((item, index) => {
      const rank = index + 1
      let mark: {kind: string; text: string} | null = null
      if (previous.length > 0) {
        const previousIndex = previous.indexOf(item.id)
        if (previousIndex === -1) {
          mark = {kind: 'new', text: 'NEW'}
        } else {
          const delta = previousIndex + 1 - rank
          if (delta >= 2) mark = {kind: 'up', text: `▲${delta}`}
          else if (delta <= -2) mark = {kind: 'down', text: `▼${Math.abs(delta)}`}
        }
      }
      return {
        item,
        rank,
        colors: WALL_PALETTE[index % WALL_PALETTE.length],
        mark
      }
    })
  })

  const seasonShow = $derived.by(() => {
    const empty = {durationMs: 0, percent: 0, artistCount: 0, trackCount: 0, topTrackShare: 0, topArtistShare: 0}
    const map: Record<SeasonKey, SeasonShare> = {
      spring: {season: 'spring', title: '春', mood: '随性漫游', ...empty},
      summer: {season: 'summer', title: '夏', mood: '随性漫游', ...empty},
      autumn: {season: 'autumn', title: '秋', mood: '随性漫游', ...empty},
      winter: {season: 'winter', title: '冬', mood: '随性漫游', ...empty}
    }
    if (report) {
      for (const item of report.seasonShares) map[item.season] = item
    }
    return map
  })

  type HeatCell = {key: string; iso: string | null; level: number; title: string}
  const heatmap = $derived.by(() => {
    const cells: HeatCell[] = []
    if (!report) return {cells, max: 1}
    const byIso = new Map<string, DayPoint>()
    for (const day of report.days) {
      if (day.iso) byIso.set(day.iso, day)
    }
    const jan1 = new Date(Date.UTC(report.year, 0, 1))
    const offset = (jan1.getUTCDay() + 6) % 7
    for (let index = 0; index < offset; index += 1) {
      cells.push({key: `blank-${index}`, iso: null, level: 0, title: ''})
    }
    const metricOf = (point: DayPoint | undefined): number => {
      if (!point) return 0
      return report.playsKnown ? point.plays : Math.round(point.durationMs / 60_000)
    }
    const entries: {iso: string; metric: number}[] = []
    let max = 1
    for (let dayIndex = 0; dayIndex < report.totalDays; dayIndex += 1) {
      const date = new Date(Date.UTC(report.year, 0, 1 + dayIndex))
      const iso = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
      const metric = metricOf(byIso.get(iso))
      if (metric > max) max = metric
      entries.push({iso, metric})
    }
    for (const entry of entries) {
      const level = entry.metric <= 0 ? 0 : Math.max(1, Math.ceil((entry.metric / max) * 4))
      const title = entry.metric > 0
        ? `${entry.iso} · ${report.playsKnown ? `${entry.metric} 次播放` : `${entry.metric} 分钟`}`
        : `${entry.iso} · 没有记录`
      cells.push({key: entry.iso, iso: entry.iso, level, title})
    }
    return {cells, max}
  })

  function messageOf(err: unknown): string {
    if (err && typeof err === 'object') {
      const code = 'code' in err ? String((err as {code: unknown}).code) : ''
      const message = 'message' in err ? String((err as {message: unknown}).message) : ''
      if (code === 'permission_denied') return '插件缺少所需权限，请在应用「设置 → 插件」中授权后重试。'
      if (code === 'unsupported') return '当前账号或版本暂不支持听歌统计查询。'
      if (code === 'auth_required' || code === 'session_required') return '请先登录 B 站账号，再查看年度听歌报告。'
      if (code === 'rate_limited') return '查询太频繁了，请稍后再试。'
      if (message) return message
    }
    return err instanceof Error ? err.message : '读取年度报告失败'
  }

  function showToast(message: string): void {
    toast = message
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => {
      toast = ''
    }, 3200)
  }

  async function load(target: number, allowFallback: boolean): Promise<void> {
    loading = true
    error = ''
    warning = ''
    raw = null
    try {
      let yearToUse = Math.max(minYear, Math.min(maxYear, Math.round(target)))
      let data = (await view.request('load', {year: yearToUse})) as unknown as RawReport
      let derived = deriveReport(data)
      if (allowFallback && !derived.hasData && yearToUse === maxYear && yearToUse > minYear) {
        const previous = yearToUse - 1
        const previousData = (await view.request('load', {year: previous})) as unknown as RawReport
        const previousDerived = deriveReport(previousData)
        if (previousDerived.hasData) {
          yearToUse = previous
          data = previousData
          derived = previousDerived
          showToast(`${maxYear} 年还没有听歌记录，已为你翻到 ${yearToUse} 年`)
        }
      }
      year = yearToUse
      raw = data
      warning = (data.warnings ?? []).join('；')
      active = 0
      if (scroller) scroller.scrollTop = 0
    } catch (err) {
      error = messageOf(err)
    } finally {
      loading = false
    }
  }

  async function switchYear(delta: number): Promise<void> {
    if (loading) return
    const next = year + delta
    if (next < minYear || next > maxYear) return
    await load(next, false)
  }

  function slideSections(): HTMLElement[] {
    if (!scroller) return []
    return Array.from(scroller.querySelectorAll<HTMLElement>('.slide'))
  }

  function sectionTop(section: HTMLElement): number {
    if (!scroller) return 0
    return section.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
  }

  function goTo(index: number, smooth = true): void {
    if (!scroller) return
    const clamped = Math.max(0, Math.min(totalSlides - 1, index))
    const section = slideSections()[clamped]
    const top = section ? sectionTop(section) : clamped * scroller.clientHeight
    if (smooth) {
      scroller.scrollTo({top, behavior: 'smooth'})
    } else {
      // 恢复位置时必须瞬时定位，避免 CSS scroll-behavior:smooth 导致截图/首屏停在半路
      const previous = scroller.style.scrollBehavior
      scroller.style.scrollBehavior = 'auto'
      scroller.scrollTop = top
      scroller.style.scrollBehavior = previous
    }
    active = clamped
  }

  function handleScroll(): void {
    if (scrollFrame) return
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0
      if (!scroller) return
      const sections = slideSections()
      if (sections.length === 0) return
      let nearest = 0
      let best = Number.POSITIVE_INFINITY
      sections.forEach((section, index) => {
        const distance = Math.abs(sectionTop(section) - scroller!.scrollTop)
        if (distance < best) {
          best = distance
          nearest = index
        }
      })
      if (nearest !== active) {
        active = nearest
        view.savePosition({index: nearest}).catch(() => {})
      }
    })
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (loading || !report?.hasData) return
    const target = event.target as HTMLElement | null
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
    if (['ArrowDown', 'ArrowRight', 'PageDown', ' '].includes(event.key)) {
      event.preventDefault()
      goTo(active + 1)
    } else if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(event.key)) {
      event.preventDefault()
      goTo(active - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      goTo(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      goTo(totalSlides - 1)
    }
  }

  function trackPercent(item: RankItem): number {
    if (!report || report.topTracks.length === 0) return 0
    const top = report.topTracks[0]
    if (report.playsKnown && top.plays > 0) {
      return Math.max(5, Math.round((item.plays / top.plays) * 100))
    }
    return Math.max(5, Math.round((item.durationMs / Math.max(1, top.durationMs)) * 100))
  }

  function downloadPercent(item: {songs: number}): number {
    const top = report?.downloadArtists?.[0]?.songs ?? 1
    return Math.max(5, Math.round((item.songs / Math.max(1, top)) * 100))
  }

  function artistPercent(item: RankItem): number {
    if (!report || report.topArtists.length === 0) return 0
    const top = report.topArtists[0]
    if (report.playsKnown && top.plays > 0) {
      return Math.max(5, Math.round((item.plays / top.plays) * 100))
    }
    return Math.max(5, Math.round((item.durationMs / Math.max(1, top.durationMs)) * 100))
  }

  function monthPercent(month: {plays: number; durationMs: number}): number {
    if (!report) return 0
    const metric = report.playsKnown ? month.plays : month.durationMs
    return Math.max(metric > 0 ? 4 : 0, Math.round((metric / monthMax) * 100))
  }

  function monthValueText(month: {plays: number; durationMs: number}): string {
    if (!report) return ''
    if (report.playsKnown && month.plays > 0) return `${formatPlays(month.plays)} 次播放 · ${formatDurationShort(month.durationMs)}`
    return formatDuration(month.durationMs)
  }

  function wallNameClass(label: string): string {
    const length = Array.from(label).length
    return length > 7 || /[/／]/u.test(label) ? 'aw-name compact' : 'aw-name'
  }

  function rankMeta(item: RankItem): string {
    if (!report) return ''
    const parts: string[] = []
    if (item.compilation && item.compilation.length > 1) parts.push(`合集 ${item.compilation.length} 首`)
    if (report.playsKnown && item.plays > 0) parts.push(`${formatPlays(item.plays)} 次播放`)
    parts.push(formatDurationShort(item.durationMs))
    return parts.join(' · ')
  }

  function dayLabel(day: DayPoint): string {
    if (day.iso) {
      const [, month, date] = day.iso.split('-')
      return `${Number(month)} 月 ${Number(date)} 日`
    }
    return day.id
  }

  function dayValue(day: DayPoint): string {
    if (!report) return ''
    if (report.playsKnown && day.plays > 0) return `${formatPlays(day.plays)} 次播放`
    return formatDuration(day.durationMs)
  }

  async function handleExport(): Promise<void> {
    if (!report || exporting) return
    exporting = true
    try {
      const bytes = await renderShareCard(report)
      const result = (await view.request('exportImage', {
        bytes,
        year: report.year,
        filename: `BiliMusic-年度听歌报告-${report.year}.png`
      })) as unknown as {saved?: boolean; cancelled?: boolean; unsupported?: boolean; name?: string}
      if (result?.unsupported) showToast('当前平台不支持保存文件，请使用“复制图片”或截屏保存')
      else if (result?.cancelled) showToast('已取消保存')
      else if (result?.saved) showToast(`已保存：${result.name ?? '分享长图'}`)
      else showToast('分享长图已生成')
    } catch (err) {
      showToast(`导出失败：${messageOf(err)}`)
    } finally {
      exporting = false
    }
  }

  async function handleCopy(): Promise<void> {
    if (!report || copying) return
    copying = true
    try {
      const bytes = await renderShareCard(report)
      const result = (await view.request('copyImage', {bytes})) as unknown as {copied?: boolean; unsupported?: boolean}
      if (result?.unsupported) showToast('当前平台或版本不支持复制图片，请使用“保存分享长图”或截屏')
      else showToast('分享长图已复制到剪贴板')
    } catch (err) {
      showToast(`复制失败：${messageOf(err)}`)
    } finally {
      copying = false
    }
  }

  function currentFullscreenElement(): Element | null {
    return document.fullscreenElement ?? (document as Document & {webkitFullscreenElement?: Element | null}).webkitFullscreenElement ?? null
  }

  function syncFullscreen(): void {
    isFullscreen = Boolean(currentFullscreenElement())
  }

  async function toggleFullscreen(): Promise<void> {
    try {
      if (currentFullscreenElement()) {
        const doc = document as Document & {webkitExitFullscreen?: () => Promise<void> | void}
        if (document.exitFullscreen) await document.exitFullscreen()
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen()
        syncFullscreen()
        return
      }
      const root = document.documentElement as HTMLElement & {webkitRequestFullscreen?: () => Promise<void> | void}
      if (root.requestFullscreen) await root.requestFullscreen()
      else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen()
      else {
        showToast('当前设备不支持页面全屏，可使用系统全屏/横屏')
        return
      }
      syncFullscreen()
    } catch {
      showToast('当前设备不支持页面全屏，可使用系统全屏/横屏')
    }
  }

  onMount(() => {
    let disposed = false
    const init = async () => {
      try {
        const context = (await view.getContext()) as unknown as {
          initialState?: {year?: number}
          appearance?: {mode?: string}
          position?: {index?: number}
        }
        if (disposed) return
        mode = context.appearance?.mode === 'light' ? 'light' : 'dark'
        savedIndex = Math.max(0, Math.min(totalSlides - 1, Math.round(context.position?.index ?? 0)))
        const requested = typeof context.initialState?.year === 'number'
          ? Math.round(context.initialState.year)
          : maxYear
        await load(requested, true)
        await tick()
        if (!disposed && savedIndex > 0 && report?.hasData) {
          requestAnimationFrame(() => goTo(savedIndex, false))
        }
      } catch (err) {
        if (!disposed) {
          loading = false
          error = messageOf(err)
        }
      }
    }
    void init()
    window.addEventListener('keydown', handleKeydown)
    document.addEventListener('fullscreenchange', syncFullscreen)
    document.addEventListener('webkitfullscreenchange', syncFullscreen)
    syncFullscreen()
    return () => {
      disposed = true
      window.removeEventListener('keydown', handleKeydown)
      document.removeEventListener('fullscreenchange', syncFullscreen)
      document.removeEventListener('webkitfullscreenchange', syncFullscreen)
      clearTimeout(toastTimer)
      if (scrollFrame) cancelAnimationFrame(scrollFrame)
    }
  })
</script>

<svelte:head>
  <title>年度听歌报告</title>
</svelte:head>

<div class={`app ${active >= SLIDE.spring && active <= SLIDE.seasons ? 'pastel' : ''}`} data-mode={mode}>
  <div class="aurora aurora-a" aria-hidden="true"></div>
  <div class="aurora aurora-b" aria-hidden="true"></div>
  <div class="aurora aurora-c" aria-hidden="true"></div>

  {#if loading}
    <div class="state-screen">
      <div class="eq" aria-hidden="true">
        <span></span><span></span><span></span><span></span><span></span>
      </div>
      <p class="state-title">正在整理你的 {year} 年</p>
      <p class="state-sub">翻阅这一年的每一次播放…</p>
    </div>
  {:else if error}
    <div class="state-screen">
      <p class="state-kicker">出了点小状况</p>
      <p class="state-title">年度报告没能加载出来</p>
      <p class="state-sub">{error}</p>
      <div class="state-actions">
        <button class="btn primary" onclick={() => load(year, false)}>重试</button>
        <button class="btn ghost" onclick={() => switchYear(-1)} disabled={year <= minYear}>‹ {year - 1} 年</button>
        <button class="btn ghost" onclick={() => switchYear(1)} disabled={year >= maxYear}>{year + 1} 年 ›</button>
      </div>
    </div>
  {:else if report && !report.hasData}
    <div class="state-screen">
      <p class="state-kicker">{year}</p>
      <p class="state-title">这一年还没有留下听歌记录</p>
      <p class="state-sub">去听几首歌吧，或者换一年看看。统计按 BiliMusic 当前登录账号的记录计算。</p>
      <div class="state-actions">
        <button class="btn ghost" onclick={() => switchYear(-1)} disabled={year <= minYear}>‹ {year - 1} 年</button>
        <span class="state-year">{year}</span>
        <button class="btn ghost" onclick={() => switchYear(1)} disabled={year >= maxYear}>{year + 1} 年 ›</button>
      </div>
      <div class="state-actions">
        <button class="btn ghost" onclick={() => load(year, false)}>刷新</button>
      </div>
    </div>
  {:else if report}
    <header class="topbar">
      <div class="brand">
        <span class="brand-dot"></span>
        <span>BILIMUSIC · 年度报告</span>
      </div>
      <div class="topbar-actions">
        <button
          class="fullscreen-btn"
          onclick={toggleFullscreen}
          title={isFullscreen ? '退出全屏' : '全屏显示'}
          aria-label={isFullscreen ? '退出全屏' : '全屏显示'}
        >
          {#if isFullscreen}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" />
            </svg>
          {:else}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6" />
            </svg>
          {/if}
        </button>
        <div class="year-switch" aria-label="切换年份">
          <button onclick={() => switchYear(-1)} disabled={loading || year <= minYear} aria-label="上一年">‹</button>
          <span class="year-value">{year}</span>
          <button onclick={() => switchYear(1)} disabled={loading || year >= maxYear} aria-label="下一年">›</button>
        </div>
      </div>
    </header>

    <main class="scroller" bind:this={scroller} onscroll={handleScroll}>
      <!-- 0 封面 -->
      <section class={`slide slide-cover ${active === SLIDE.cover ? 'active' : ''}`}>
        <div class="slide-inner cover-inner">
          <p class="eyebrow reveal">BILIMUSIC · {report.year} 年度听歌报告</p>
          <h1 class="year-giant reveal d1">{report.year}</h1>
          <h2 class="cover-title reveal d2">这一年，<br />耳机里住着谁？</h2>
          <p class="cover-sub reveal d3">
            {#if report.playsKnown}共 {formatPlays(report.totalPlays)} 次播放{:else}默默记录了每一段旋律{/if}
            · {formatDuration(report.totalDurationMs)}
          </p>
          <div class="reveal d4">
            <button class="btn primary big" onclick={() => goTo(SLIDE.overview)}>开始回顾 <span aria-hidden="true">↓</span></button>
          </div>
          {#if warning}<p class="warning-line reveal d4">⚠️ {warning}</p>{/if}
        </div>
        <div class="cover-disc" aria-hidden="true">
          <div class="disc-ring"></div>
          <div class="disc-label"></div>
        </div>
      </section>





      <!-- 1 年度总览 -->
      <section class={`slide ${active === SLIDE.overview ? 'active' : ''}`}>
        <div class="slide-inner">
          <p class="eyebrow reveal">CHAPTER 01 · 年度总览</p>
          <p class="lead reveal d1">这一年，你一共听了</p>
          <div class="hero-metric reveal d2">
            {#if active === SLIDE.overview}
              <Counter
                value={heroDuration.value}
                format={(n) => n.toFixed(heroDuration.decimals)}
              />
            {:else}
              <span>{heroDuration.value.toFixed(heroDuration.decimals)}</span>
            {/if}
            <span class="hero-unit">{heroDuration.unit}</span>
          </div>
          <p class="hero-caption reveal d2">
            全年累计 {formatDuration(report.totalDurationMs)}{#if equivalentDays >= 1} · 相当于 {equivalentDays} 天的音乐陪伴{/if}
          </p>

          <div class="stat-grid">
            <div class="glass stat-card reveal d3">
              <span class="stat-label">总播放次数</span>
              <strong class="stat-value">
                {#if active === SLIDE.overview && report.playsKnown}
                  <Counter value={report.totalPlays} />
                {:else if report.playsKnown}
                  {formatPlays(report.totalPlays)}
                {:else}
                  —
                {/if}
              </strong>
              <span class="stat-hint">{report.playsKnown ? '次' : '旧记录未统计次数'}</span>
            </div>
            <div class="glass stat-card reveal d3">
              <span class="stat-label">有听歌的日子</span>
              <strong class="stat-value">
                {#if active === SLIDE.overview}<Counter value={report.activeDays} duration={1100} />{:else}{report.activeDays}{/if}
              </strong>
              <span class="stat-hint">/ {report.totalDays} 天</span>
            </div>
            <div class="glass stat-card reveal d3">
              <span class="stat-label">平均每天</span>
              <strong class="stat-value small">{formatDuration(report.averageDailyMs)}</strong>
              <span class="stat-hint">按全年天数计算</span>
            </div>
          </div>

          <div class="glass persona-card reveal d4">
            <div>
              <span class="persona-kicker">你的年度听歌人格</span>
              <h3>{report.persona.title}</h3>
              <p>{report.persona.subtitle}</p>
            </div>
            <div class="chips">
              {#each report.persona.tags as tag}
                <span class="chip">{tag}</span>
              {/each}
            </div>
          </div>
        </div>
      </section>





      <!-- 2 年度单曲 -->
      <section class={`slide ${active === SLIDE.tracks ? 'active' : ''}`}>
        <div class="slide-inner">
          <p class="eyebrow reveal">CHAPTER 02 · 年度单曲</p>
          {#if topTrack}
            <h2 class="section-title reveal d1">被你按下播放键最多的歌</h2>
            <div class="top-hero reveal d2">
              <div class="hero-cover"><Cover seed={topTrack.id + topTrack.label} glyph={topTrack.label} caption={topTrack.label} src={topTrack.artworkUrl} artworkRef={topTrack.artworkRef} /></div>
              <div class="hero-info">
                <span class="rank-badge">#1</span>
                <h3>{topTrack.label}</h3>
                <p>{rankMeta(topTrack)}</p>
                {#if report.playsKnown && topTrack.plays > 0}
                  <p class="hero-note">占全年播放的 {Math.round(topTrack.share * 100)}%</p>
                {/if}
                {#if topTrack.compilation && topTrack.compilation.length > 1}
                  <p class="hero-note" title={topTrack.compilation.join(' / ')}>合集章节：{topTrack.compilation.slice(0, 4).join(' / ')}{#if topTrack.compilation.length > 4} 等 {topTrack.compilation.length} 首{/if}</p>
                {/if}
              </div>
            </div>
            {#if report.topTracks.length > 1}
              <div class="rank-list">
                {#each report.topTracks.slice(1, 5) as item, index}
                  <div class="rank-row reveal" style={`animation-delay:${0.12 * (index + 1)}s`}>
                    <span class="rank-no">{index + 2}</span>
                    <div class="rank-thumb"><Cover seed={item.id + item.label} glyph={item.label} caption={item.label} src={item.artworkUrl} artworkRef={item.artworkRef} /></div>
                    <div class="rank-main">
                      <div class="rank-head">
                        <span class="rank-title">{item.label}</span>
                        <span class="rank-meta">{rankMeta(item)}</span>
                      </div>
                      <div class="bar-track"><div class="bar-fill" style={`width:${trackPercent(item)}%`}></div></div>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
          {:else}
            <div class="glass empty-card reveal d1">
              <h3>曲目排行暂不可用</h3>
              <p>可能因为部分月份缺少逐日明细，无法按曲目拆分。年度总览与听歌日历仍可查看。</p>
            </div>
          {/if}
        </div>
      </section>





      <!-- 3 年度歌手 -->
      <section class={`slide ${active === SLIDE.artists ? 'active' : ''}`}>
        <div class="slide-inner">
          <p class="eyebrow reveal">CHAPTER 03 · 年度歌手</p>
          {#if topArtist}
            <h2 class="section-title reveal d1">这一年，你把最多时间给了谁</h2>
            <div class="top-hero artist-hero reveal d2">
              <div class="hero-cover round"><Cover seed={topArtist.id + topArtist.label} glyph={topArtist.label} caption={topArtist.label} /></div>
              <div class="hero-info">
                <span class="rank-badge">#1</span>
                <h3>{topArtist.label}</h3>
                <p>{rankMeta(topArtist)}</p>
                <p class="hero-note">占全年播放的 {Math.round(topArtist.share * 100)}%</p>
              </div>
            </div>
            {#if report.topArtists.length > 1}
              <div class="rank-list">
                {#each report.topArtists.slice(1, 5) as item, index}
                  <div class="rank-row reveal" style={`animation-delay:${0.12 * (index + 1)}s`}>
                    <span class="rank-no">{index + 2}</span>
                    <div class="rank-main">
                      <div class="rank-head">
                        <span class="rank-title">{item.label}</span>
                        <span class="rank-meta">{rankMeta(item)}</span>
                      </div>
                      <div class="bar-track"><div class="bar-fill violet" style={`width:${artistPercent(item)}%`}></div></div>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
          {:else}
            <div class="glass empty-card reveal d1">
              <h3>歌手排行暂不可用</h3>
              <p>可能因为部分月份缺少逐日明细，无法按歌手拆分。年度总览与听歌日历仍可查看。</p>
            </div>
          {/if}
          {#if report.unmatchedArtistShare >= 0.005}
            <p class="unmatched-note reveal d4">⚠️ 另有约 {Math.round(report.unmatchedArtistShare * 100)}% 的播放未能匹配到歌手，未计入排行；这可能是曲目匹配失败，并不代表这些歌没有歌手。</p>
          {/if}
        </div>
      </section>





      <!-- 4 最爱歌手 TOP 10 -->
      <section class={`slide ${active === SLIDE.artistWall ? 'active' : ''}`}>
        <div class="slide-inner">
          <p class="eyebrow reveal">CHAPTER 04 · 最爱歌手 TOP 10</p>
          <div class="wall-head reveal d1">
            <h2 class="section-title">你的 {report.year} 最爱歌手</h2>
            <span class="chart-note">{report.playsKnown ? '按播放次数排序 · 播放天数多的排在前面' : '按收听时长排序'}</span>
          </div>
          {#if artistWall.length > 0}
            <div class="artist-wall reveal d2">
              {#each artistWall as entry (entry.item.id)}
                <article
                  class="aw-card"
                  style={`--g1:${entry.colors[0]}; --g2:${entry.colors[1]}`}
                >
                  <div class="aw-top">
                    <span class="aw-rank">#{entry.rank}</span>
                    {#if entry.mark}
                      <span class={`aw-mark aw-${entry.mark.kind}`}>{entry.mark.text}</span>
                    {/if}
                  </div>
                  <div class="aw-cover">
                    <Cover seed={entry.item.id + entry.item.label} glyph={entry.item.label} caption={entry.item.label} />
                  </div>
                  <h3 class={wallNameClass(entry.item.label)}>{entry.item.label}</h3>
                  <div class="aw-plays">
                    <strong>{report.playsKnown && entry.item.plays > 0 ? formatPlays(entry.item.plays) : formatDurationShort(entry.item.durationMs)}</strong>
                    {#if report.playsKnown && entry.item.plays > 0}<span>次</span>{/if}
                  </div>
                </article>
              {/each}
            </div>
          {:else}
            <div class="glass empty-card reveal d1">
              <h3>歌手排行暂不可用</h3>
              <p>部分月份缺少逐日明细时无法按歌手拆分，年度总览与听歌日历仍可查看。</p>
            </div>
          {/if}
        </div>
      </section>





      <!-- 5 下载榜 -->
      <section class={`slide ${active === SLIDE.downloadChart ? 'active' : ''}`}>
        <div class="slide-inner">
          <p class="eyebrow reveal">CHAPTER 05 · 下载榜</p>
          <h2 class="section-title reveal d1">下载歌曲最多的歌手</h2>
          <p class="self-range reveal d1">按当前下载库中已完成的歌曲数排序，仅统计本机下载记录</p>
          {#if report.downloadArtists.length > 0}
            <div class="download-list reveal d2">
              {#each report.downloadArtists.slice(0, 5) as item, index (item.label)}
                <div class="download-row">
                  <span class="rank-no">{index + 1}</span>
                  <div class="dl-avatar">
                    <Cover seed={item.label} glyph={item.label} caption={item.label} />
                  </div>
                  <div class="rank-main">
                    <div class="rank-head">
                      <span class="rank-title">{item.label}</span>
                      <span class="rank-meta">{item.songs} 首 · {formatDurationShort(item.durationMs)}</span>
                    </div>
                    <div class="bar-track">
                      <div class="bar-fill dl-fill" style={`width:${downloadPercent(item)}%`}></div>
                    </div>
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <div class="glass empty-card reveal d1">
              <h3>暂无下载歌曲</h3>
              <p>在 BiliMusic 下载完成的歌曲会出现在这里，并按歌手汇总已下载歌曲数。</p>
            </div>
          {/if}
        </div>
      </section>

      <!-- 6 年度听歌日历 -->
      <section class={`slide ${active === SLIDE.calendar ? 'active' : ''}`}>
        <div class="slide-inner">
          <p class="eyebrow reveal">CHAPTER 06 · 年度听歌日历</p>
          <h2 class="section-title reveal d1">{report.year} 年的每一天</h2>

          <div class="glass calendar-card calendar-big reveal d2">
            <div class="chart-head">
              <span>听歌日历</span>
              <span class="chart-note">{report.activeDays} 天有记录</span>
            </div>
            <div class="heatmap-scroll">
              <div class="heatmap" role="img" aria-label="全年听歌日历热力图">
                {#each heatmap.cells as cell (cell.key)}
                  <span class="cell" data-level={cell.level} title={cell.title}></span>
                {/each}
              </div>
            </div>
            <div class="heat-legend">
              <span>少</span>
              <span class="cell" data-level="0"></span>
              <span class="cell" data-level="1"></span>
              <span class="cell" data-level="2"></span>
              <span class="cell" data-level="3"></span>
              <span class="cell" data-level="4"></span>
              <span>多</span>
            </div>
          </div>

          <div class="calendar-facts reveal d3">
            <div class="glass fact-card">
              <span class="fact-label">有听歌的日子</span>
              <strong class="fact-value">{report.activeDays} <small>/ {report.totalDays} 天</small></strong>
              <span class="fact-hint">按每日统计累计</span>
            </div>
            <div class="glass fact-card">
              <span class="fact-label">最投入的一天</span>
              <strong class="fact-value small">{report.topDay ? dayLabel(report.topDay) : '—'}</strong>
              <span class="fact-hint">{report.topDay ? dayValue(report.topDay) : '暂无逐日数据'}</span>
            </div>
          </div>
        </div>
      </section>





      <!-- 7 高光时刻 -->
      <section class={`slide ${active === SLIDE.highlights ? 'active' : ''}`}>
        <div class="slide-inner">
          <p class="eyebrow reveal">CHAPTER 07 · 高光时刻</p>
          <h2 class="section-title reveal d1">那些值得记住的瞬间</h2>
          <div class="highlight-grid">
            <div class="glass highlight-card reveal d2">
              <span class="hl-kicker">最投入的一天</span>
              {#if report.topDay}
                <strong class="hl-value">{dayLabel(report.topDay)}</strong>
                <span class="hl-sub">{dayValue(report.topDay)}</span>
              {:else}
                <strong class="hl-value">—</strong>
                <span class="hl-sub">暂无逐日数据</span>
              {/if}
            </div>
            <div class="glass highlight-card reveal d2">
              <span class="hl-kicker">最长连续听歌</span>
              <strong class="hl-value">
                {#if active === SLIDE.highlights}<Counter value={report.longestStreak} duration={1000} />{:else}{report.longestStreak}{/if} 天
              </strong>
              <span class="hl-sub">
                {report.longestStreakStart ? `从 ${report.longestStreakStart} 开始` : '连续每天都有播放'}
              </span>
            </div>
            <div class="glass highlight-card reveal d3">
              <span class="hl-kicker">最活跃的月份</span>
              {#if report.topMonth}
                <strong class="hl-value">{report.topMonth.month} 月</strong>
                <span class="hl-sub">{monthValueText(report.topMonth)}</span>
              {:else}
                <strong class="hl-value">—</strong>
                <span class="hl-sub">暂无月度数据</span>
              {/if}
            </div>
            <div class="glass highlight-card reveal d3">
              <span class="hl-kicker">每日平均陪伴</span>
              <strong class="hl-value">{formatDuration(report.averageDailyMs)}</strong>
              <span class="hl-sub">累计 {formatDuration(report.totalDurationMs)}</span>
            </div>
          </div>
          {#if topTrack}
            <div class="glass note-card reveal d4">
              <span class="hl-kicker">年度单曲循环</span>
              <p>
                <strong>{topTrack.label}</strong>
                {#if report.playsKnown && topTrack.plays > 0}
                  一共被你播放了 {formatPlays(topTrack.plays)} 次。
                {:else}
                  陪伴了你 {formatDuration(topTrack.durationMs)}。
                {/if}
              </p>
            </div>
          {/if}
        </div>
      </section>





      <!-- 8 月度最爱歌手 -->
      <section class={`slide ${active === SLIDE.monthly ? 'active' : ''}`}>
        <div class="slide-inner monthly-inner">
          <p class="eyebrow reveal">CHAPTER 08 · 月度最爱歌手</p>
          <div class="monthly-head reveal d1">
            <h2 class="section-title">{report.year} 月度听歌</h2>
            <span class="chart-note">根据每个月的听歌时长</span>
          </div>
          {#if report.monthlyArtists.some(point => point.artist)}
            <div class="monthly-list reveal d2">
              {#each report.monthlyArtists as point, index (point.month)}
                <div class="monthly-row" style={`--i:${index}`}>
                  <span class="month-tag">{point.month} 月</span>
                  <div class="month-content">
                    {#if point.artist}
                      <div class="month-artist">
                        <span class="month-name">{point.artist.label}</span>
                        <span class="month-avatar">
                          <Cover seed={point.artist.id + point.artist.label} glyph={point.artist.label} caption={point.artist.label} />
                        </span>
                      </div>
                    {:else}
                      <span class="month-empty">暂无记录</span>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
            <div class="monthly-summary reveal d3">
              {#if report.favoriteArtist}
                <p class="ms-main">
                  <strong>{report.favoriteArtist.artist.label}</strong> 是你 <em>{report.favoriteArtist.months}</em> 个月都爱听的歌手
                </p>
                <p class="ms-sub">
                  {report.favoriteArtist.months >= 2 ? '四季流转，TA 是你独一份的喜欢' : '每个月的耳朵，都有新的发现'}
                </p>
              {:else}
                <p class="ms-main">每个月的耳朵，都有新的发现</p>
                <p class="ms-sub">月度听歌记录将在下一个月继续累积</p>
              {/if}
            </div>
          {:else}
            <div class="glass empty-card reveal d1">
              <h3>月度歌手暂不可用</h3>
              <p>当前账号的统计中没有可用的月度歌手明细。</p>
            </div>
          {/if}
        </div>
      </section>





      <!-- 9 月度听歌节奏 -->
      <section class={`slide ${active === SLIDE.monthlyRhythm ? 'active' : ''}`}>
        <div class="slide-inner">
          <p class="eyebrow reveal">CHAPTER 09 · 月度听歌节奏</p>
          <h2 class="section-title reveal d1">十二个月的旋律起伏</h2>

          <div class="glass chart-card month-chart-card reveal d2">
            <div class="chart-head">
              <span>月度播放</span>
              <span class="chart-note">{report.playsKnown ? '按播放次数统计' : '按收听时长统计'}</span>
            </div>
            <div class="month-chart" role="img" aria-label="月度听歌分布">
              {#each report.months as month}
                <div class="month-col" title={`${month.month} 月 · ${monthValueText(month)}`}>
                  <div class="month-bar-wrap">
                    <div
                      class={`month-bar ${report.topMonth?.month === month.month ? 'peak' : ''}`}
                      style={`height:${monthPercent(month)}%`}
                    ></div>
                  </div>
                  <span class="month-label">{month.month}</span>
                </div>
              {/each}
            </div>
          </div>

          <div class="rhythm-facts reveal d3">
            <div class="glass fact-card">
              <span class="fact-label">最活跃的月份</span>
              <strong class="fact-value">{report.topMonth ? `${report.topMonth.month} 月` : '—'}</strong>
              <span class="fact-hint">{report.topMonth ? monthValueText(report.topMonth) : '暂无月度数据'}</span>
            </div>
            <div class="glass fact-card">
              <span class="fact-label">平均每月</span>
              <strong class="fact-value">{formatDuration(report.totalDurationMs / 12)}</strong>
              <span class="fact-hint">按 12 个月平摊</span>
            </div>
          </div>
        </div>
      </section>





      <!-- 10-13 四季单曲 -->
      <SeasonSlide season="spring" active={active === SLIDE.spring} year={report.year} track={report.seasonTracks.spring} playsKnown={report.playsKnown} />
      <SeasonSlide season="summer" active={active === SLIDE.summer} year={report.year} track={report.seasonTracks.summer} playsKnown={report.playsKnown} />
      <SeasonSlide season="autumn" active={active === SLIDE.autumn} year={report.year} track={report.seasonTracks.autumn} playsKnown={report.playsKnown} />
      <SeasonSlide season="winter" active={active === SLIDE.winter} year={report.year} track={report.seasonTracks.winter} playsKnown={report.playsKnown} />





      <!-- 14 四季听歌占比 -->
      <section class={`slide share-seasons-slide ${active === SLIDE.seasons ? 'active' : ''}`}>
        <div class="ss-root">
          <div class="ss-block ss-winter" style={`flex:${Math.max(seasonShow.winter.percent, 1)} 1 0%`}>
            <div class="ss-head">
              <p class="ss-eyebrow">CHAPTER 14 · 你的 {report.year}</p>
              <h2 class="ss-title">四季听歌占比</h2>
            </div>
            <div class="ss-body" title={`${seasonShow.winter.artistCount} 位歌手 · ${seasonShow.winter.trackCount} 首歌 · 最爱歌手占比 ${Math.round(seasonShow.winter.topArtistShare * 100)}%`}>
              <span class="ss-season">{seasonShow.winter.title}</span>
              <strong class="ss-percent">{seasonShow.winter.percent}%</strong>
              <span class="ss-mood">{seasonShow.winter.mood}</span>
            </div>
          </div>
          <div class="ss-bottom" style={`flex:${Math.max(seasonShow.autumn.percent + seasonShow.summer.percent + seasonShow.spring.percent, 1)} 1 0%`}>
            <div class="ss-block ss-autumn" style={`flex:${Math.max(seasonShow.autumn.percent, 1)} 1 0%`}>
              <div class="ss-body" title={`${seasonShow.autumn.artistCount} 位歌手 · ${seasonShow.autumn.trackCount} 首歌 · 单曲集中度 ${Math.round(seasonShow.autumn.topTrackShare * 100)}%`}>
                <span class="ss-season">{seasonShow.autumn.title}</span>
                <strong class="ss-percent">{seasonShow.autumn.percent}%</strong>
                <span class="ss-mood">{seasonShow.autumn.mood}</span>
              </div>
            </div>
            <div class="ss-right" style={`flex:${Math.max(seasonShow.summer.percent + seasonShow.spring.percent, 1)} 1 0%`}>
              <div class="ss-block ss-summer" style={`flex:${Math.max(seasonShow.summer.percent, 1)} 1 0%`}>
                <div class="ss-body" title={`${seasonShow.summer.artistCount} 位歌手 · ${seasonShow.summer.trackCount} 首歌 · 单曲集中度 ${Math.round(seasonShow.summer.topTrackShare * 100)}%`}>
                  <span class="ss-season">{seasonShow.summer.title}</span>
                  <strong class="ss-percent">{seasonShow.summer.percent}%</strong>
                  <span class="ss-mood">{seasonShow.summer.mood}</span>
                </div>
              </div>
              <div class="ss-block ss-spring" style={`flex:${Math.max(seasonShow.spring.percent, 1)} 1 0%`}>
                <div class="ss-body" title={`${seasonShow.spring.artistCount} 位歌手 · ${seasonShow.spring.trackCount} 首歌 · 最爱歌手占比 ${Math.round(seasonShow.spring.topArtistShare * 100)}%`}>
                  <span class="ss-season">{seasonShow.spring.title}</span>
                  <strong class="ss-percent">{seasonShow.spring.percent}%</strong>
                  <span class="ss-mood">{seasonShow.spring.mood}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>





      <!-- 15 分享 -->
      <section class={`slide ${active === SLIDE.finale ? 'active' : ''}`}>
        <div class="slide-inner finale-inner">
          <p class="eyebrow reveal">CHAPTER 15 · 分享你的这一年</p>
          <h2 class="section-title reveal d1">{report.year}，谢谢这些歌。</h2>
          <div class="finale-grid">
            <div class="share-preview reveal d2" aria-label="分享长图预览">
              <div class="sp-deco" aria-hidden="true">
                <span class="sp-glow"></span>
                <span class="sp-year">{report.year}</span>
                <span class="sp-ring r1"></span>
                <span class="sp-ring r2"></span>
                <span class="sp-disc"></span>
                <span class="sp-wave"></span>
                <span class="sp-spark p1"></span>
                <span class="sp-spark p2"></span>
                <span class="sp-spark p3"></span>
                <span class="sp-spark p4"></span>
                <span class="sp-spark p5"></span>
                <span class="sp-spark p6"></span>
                <span class="sp-eq"><i></i><i></i><i></i><i></i><i></i></span>
              </div>
              <p class="sp-brand">BILIMUSIC · {report.year} 年度听歌报告</p>
              <p class="sp-small">这一年，你一共听了</p>
              <p class="sp-big">
                {heroDuration.value.toFixed(heroDuration.decimals)}<span>{heroDuration.unit}</span>
              </p>
              <div class="sp-stats">
                <div><strong>{report.playsKnown ? formatPlays(report.totalPlays) : '—'}</strong><span>次播放</span></div>
                <div><strong>{report.activeDays}</strong><span>天有听歌</span></div>
                <div><strong>{report.longestStreak}</strong><span>天最长连续</span></div>
              </div>
              <div class="sp-rows">
                {#if topTrack}
                  <div class="sp-row">
                    <span class="sp-tag">年度单曲</span>
                    <strong>{topTrack.label}</strong>
                  </div>
                {/if}
                {#if topArtist}
                  <div class="sp-row">
                    <span class="sp-tag">年度歌手</span>
                    <strong>{topArtist.label}</strong>
                  </div>
                {/if}
              </div>
              <div class="sp-persona">
                <span>年度关键词</span>
                <strong>{report.persona.title}</strong>
              </div>
              <p class="sp-foot">数据来自 BiliMusic 本账号听歌统计</p>
            </div>

            <div class="finale-actions reveal d3">
              <h3>把这一年带走</h3>
              <p>生成为 1080×1440 的分享长图，可以保存到本地或直接复制图片。</p>
              <div class="action-stack">
                <button class="btn primary" onclick={handleExport} disabled={exporting}>
                  {exporting ? '正在生成…' : '保存分享长图'}
                </button>
                <button class="btn ghost" onclick={handleCopy} disabled={copying}>
                  {copying ? '正在处理…' : '复制图片'}
                </button>
                <button class="btn text" onclick={() => goTo(SLIDE.cover)}>再看一遍</button>
              </div>
              {#if warning}<p class="warning-line">⚠️ {warning}</p>{/if}
              <p class="finale-note">统计口径：BiliMusic 当前登录账号 · 账户日历 Asia/Shanghai · 按日聚合</p>
            </div>
          </div>
        </div>
      </section>
    </main>

    <nav class="dots" aria-label="章节导航">
      {#each slides as label, index}
        <button
          class={`dot ${active === index ? 'on' : ''}`}
          onclick={() => goTo(index)}
          aria-label={label}
          title={label}
        ></button>
      {/each}
    </nav>

    <div class="pager">
      <button onclick={() => goTo(active - 1)} disabled={active === 0} aria-label="上一页">↑</button>
      <span class="pager-count">{String(active + 1).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')}</span>
      <button onclick={() => goTo(active + 1)} disabled={active === totalSlides - 1} aria-label="下一页">↓</button>
    </div>

    {#if toast}
      <div class="toast" role="status">{toast}</div>
    {/if}
  {/if}
</div>

<style>
  :global(html),
  :global(body) {
    margin: 0;
    padding: 0;
    background: #07050e;
    overscroll-behavior: none;
  }
  :global(*) {
    box-sizing: border-box;
  }
  :global(button) {
    font: inherit;
  }

  .app {
    --bg: #07050e;
    --text: #f8f5ff;
    --muted: rgba(248, 245, 255, 0.62);
    --faint: rgba(248, 245, 255, 0.38);
    --card: rgba(255, 255, 255, 0.07);
    --card-strong: rgba(255, 255, 255, 0.11);
    --border: rgba(255, 255, 255, 0.13);
    --accent: #ff7aa2;
    --accent-2: #8f7dff;
    --gold: #ffb454;
    --track: rgba(255, 255, 255, 0.14);
    position: relative;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
    background: var(--bg);
    color: var(--text);
    font-family: 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', system-ui, -apple-system, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .app[data-mode='light'] {
    --bg: #fff8f2;
    --text: #1a1226;
    --muted: rgba(26, 18, 38, 0.64);
    --faint: rgba(26, 18, 38, 0.42);
    --card: rgba(255, 255, 255, 0.72);
    --card-strong: rgba(255, 255, 255, 0.9);
    --border: rgba(26, 18, 38, 0.1);
    --accent: #e6437a;
    --accent-2: #6c5ce7;
    --gold: #d9822b;
    --track: rgba(26, 18, 38, 0.12);
  }

  .aurora {
    position: absolute;
    border-radius: 50%;
    filter: blur(110px);
    opacity: 0.55;
    pointer-events: none;
    z-index: 0;
  }
  .aurora-a {
    width: 58vmax;
    height: 58vmax;
    right: -22vmax;
    top: -20vmax;
    background: radial-gradient(circle, rgba(255, 92, 138, 0.62), transparent 68%);
    animation: drift 18s ease-in-out infinite alternate;
  }
  .aurora-b {
    width: 52vmax;
    height: 52vmax;
    left: -24vmax;
    top: 28%;
    background: radial-gradient(circle, rgba(120, 92, 255, 0.5), transparent 68%);
    animation: drift 22s ease-in-out infinite alternate-reverse;
  }
  .aurora-c {
    width: 44vmax;
    height: 44vmax;
    right: 8%;
    bottom: -22vmax;
    background: radial-gradient(circle, rgba(255, 176, 84, 0.34), transparent 68%);
    animation: drift 20s ease-in-out infinite alternate;
  }
  .app[data-mode='light'] .aurora {
    opacity: 0.32;
  }

  @keyframes drift {
    from {
      transform: translate3d(0, 0, 0) scale(1);
    }
    to {
      transform: translate3d(-4vmax, 4vmax, 0) scale(1.12);
    }
  }

  .state-screen {
    position: relative;
    z-index: 1;
    height: 100vh;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 32px;
    text-align: center;
  }
  .state-kicker {
    margin: 0;
    font-size: 44px;
    font-weight: 800;
    letter-spacing: -0.03em;
    background: linear-gradient(135deg, var(--text), var(--accent), var(--accent-2));
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .state-title {
    margin: 0;
    font-size: clamp(24px, 4vw, 34px);
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .state-sub {
    margin: 0;
    max-width: 460px;
    color: var(--muted);
    font-size: 15px;
    line-height: 1.7;
  }
  .state-actions {
    display: flex;
    gap: 12px;
    margin-top: 12px;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
  }
  .state-year {
    min-width: 64px;
    text-align: center;
    font-size: 18px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .eq {
    display: flex;
    align-items: flex-end;
    gap: 5px;
    height: 34px;
    margin-bottom: 8px;
  }
  .eq span {
    width: 5px;
    border-radius: 99px;
    background: linear-gradient(180deg, var(--accent), var(--accent-2));
    animation: equalize 1s ease-in-out infinite;
  }
  .eq span:nth-child(1) { height: 40%; animation-delay: -0.2s; }
  .eq span:nth-child(2) { height: 85%; animation-delay: -0.5s; }
  .eq span:nth-child(3) { height: 55%; animation-delay: -0.1s; }
  .eq span:nth-child(4) { height: 95%; animation-delay: -0.7s; }
  .eq span:nth-child(5) { height: 60%; animation-delay: -0.35s; }
  @keyframes equalize {
    0%, 100% { transform: scaleY(0.45); }
    50% { transform: scaleY(1); }
  }

  .topbar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 18px 28px;
    pointer-events: none;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.18em;
    color: var(--muted);
    pointer-events: auto;
  }
  .brand-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 12px var(--accent);
  }
  .topbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    pointer-events: auto;
  }
  .fullscreen-btn {
    width: 40px;
    height: 40px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--text);
    backdrop-filter: blur(18px);
    cursor: pointer;
    transition: background 0.2s, transform 0.16s;
    padding: 0;
  }
  .fullscreen-btn:hover {
    background: var(--card-strong);
    transform: translateY(-1px);
  }
  .fullscreen-btn svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .app.pastel .fullscreen-btn {
    background: rgba(255, 255, 255, 0.55);
    border-color: rgba(20, 16, 32, 0.12);
    color: #1a1226;
  }
  .year-switch {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px;
    border-radius: 999px;
    background: var(--card);
    border: 1px solid var(--border);
    backdrop-filter: blur(18px);
    pointer-events: auto;
  }
  .year-switch button {
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--text);
    font-size: 19px;
    line-height: 1;
    cursor: pointer;
    transition: background 0.2s;
  }
  .year-switch button:hover:not(:disabled) {
    background: var(--card-strong);
  }
  .year-switch button:disabled {
    opacity: 0.28;
    cursor: default;
  }
  .year-value {
    min-width: 46px;
    text-align: center;
    font-weight: 800;
    font-size: 15px;
    font-variant-numeric: tabular-nums;
  }

  .scroller {
    position: relative;
    z-index: 1;
    height: 100vh;
    height: 100dvh;
    overflow-y: auto;
    scroll-snap-type: y mandatory;
    scroll-behavior: smooth;
    scrollbar-width: none;
  }
  .scroller::-webkit-scrollbar {
    display: none;
  }
  .slide {
    position: relative;
    min-height: 100vh;
    min-height: 100dvh;
    scroll-snap-align: start;
    scroll-snap-stop: always;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 92px 28px 88px;
    overflow: hidden;
  }
  .slide-inner {
    width: min(960px, 100%);
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .reveal {
    opacity: 0;
  }
  .slide.active .reveal {
    animation: rise 0.72s cubic-bezier(0.2, 0.72, 0.24, 1) both;
  }
  .slide.active .d1 { animation-delay: 0.08s; }
  .slide.active .d2 { animation-delay: 0.16s; }
  .slide.active .d3 { animation-delay: 0.24s; }
  .slide.active .d4 { animation-delay: 0.32s; }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(22px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .eyebrow {
    margin: 0;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.2em;
    color: var(--muted);
  }
  .lead {
    margin: 6px 0 0;
    font-size: clamp(18px, 3vw, 24px);
    color: var(--muted);
  }
  .section-title {
    margin: 0 0 6px;
    font-size: clamp(26px, 5vw, 46px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.15;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 13px 26px;
    border-radius: 999px;
    border: 1px solid transparent;
    font-weight: 700;
    font-size: 15px;
    cursor: pointer;
    transition: transform 0.18s, opacity 0.18s, background 0.18s;
  }
  .btn:hover:not(:disabled) {
    transform: translateY(-1px);
  }
  .btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .btn.primary {
    background: linear-gradient(135deg, var(--accent), var(--accent-2));
    color: #fff;
    box-shadow: 0 12px 34px -12px var(--accent);
  }
  .btn.ghost {
    background: var(--card);
    border-color: var(--border);
    color: var(--text);
    backdrop-filter: blur(12px);
  }
  .btn.text {
    background: transparent;
    color: var(--muted);
    padding: 10px 16px;
  }
  .btn.text:hover {
    color: var(--text);
  }
  .btn.big {
    padding: 16px 34px;
    font-size: 16px;
  }

  /* 封面 */
  .slide-cover {
    position: relative;
  }
  .cover-inner {
    position: relative;
    z-index: 2;
    align-items: flex-start;
    gap: 14px;
  }
  .year-giant {
    margin: 0;
    font-size: clamp(110px, 25vw, 260px);
    font-weight: 800;
    line-height: 0.82;
    letter-spacing: -0.05em;
    font-variant-numeric: tabular-nums;
    background: linear-gradient(135deg, var(--text) 12%, var(--accent) 56%, var(--accent-2));
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .cover-title {
    margin: 10px 0 0;
    font-size: clamp(24px, 4.6vw, 44px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.25;
  }
  .cover-sub {
    margin: 2px 0 18px;
    color: var(--muted);
    font-size: 15px;
    line-height: 1.6;
  }
  .cover-disc {
    position: absolute;
    right: -8vmin;
    bottom: -10vmin;
    width: min(46vmin, 420px);
    aspect-ratio: 1;
    border-radius: 50%;
    background:
      repeating-radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.07) 0 2px, transparent 2px 7px),
      conic-gradient(from 20deg, #2a1740, #150a24, #3a1952, #170b28, #2a1740);
    box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5), inset 0 0 0 1px rgba(255, 255, 255, 0.1);
    opacity: 0.9;
    animation: spin 26s linear infinite;
    z-index: 1;
  }
  .disc-ring {
    position: absolute;
    inset: 14%;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.14);
  }
  .disc-label {
    position: absolute;
    inset: 32%;
    border-radius: 50%;
    background: linear-gradient(135deg, var(--accent), var(--accent-2));
    box-shadow: inset 0 0 0 8px rgba(0, 0, 0, 0.25);
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
  .warning-line {
    margin: 0;
    color: var(--gold);
    font-size: 12px;
    line-height: 1.6;
  }

  /* 总览 */
  .hero-metric {
    display: flex;
    align-items: baseline;
    gap: 14px;
    font-size: clamp(72px, 14vw, 156px);
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: -0.05em;
    font-variant-numeric: tabular-nums;
    background: linear-gradient(135deg, var(--text) 20%, var(--accent) 78%, var(--gold));
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .hero-unit {
    font-size: clamp(20px, 3vw, 30px);
    font-weight: 700;
    letter-spacing: 0;
    color: var(--accent);
    -webkit-text-fill-color: var(--accent);
  }
  .hero-caption {
    margin: -6px 0 12px;
    color: var(--text);
    opacity: 0.72;
    font-size: 14px;
    letter-spacing: 0.01em;
  }
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
  .glass {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 22px;
    backdrop-filter: blur(20px);
  }
  .stat-card {
    padding: 20px 22px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 132px;
    justify-content: space-between;
  }
  .stat-label {
    font-size: 12px;
    color: var(--muted);
    letter-spacing: 0.04em;
  }
  .stat-value {
    font-size: clamp(30px, 5vw, 46px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
  }
  .stat-value.small {
    font-size: clamp(18px, 2.6vw, 24px);
    font-weight: 700;
    line-height: 1.3;
  }
  .stat-hint {
    font-size: 12px;
    color: var(--faint);
  }
  .persona-card {
    margin-top: 10px;
    padding: 24px 26px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    flex-wrap: wrap;
    background: linear-gradient(135deg, var(--card-strong), var(--card));
  }
  .persona-kicker {
    font-size: 11px;
    letter-spacing: 0.16em;
    color: var(--accent);
    font-weight: 700;
  }
  .persona-card h3 {
    margin: 6px 0 4px;
    font-size: clamp(26px, 4vw, 38px);
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .persona-card p {
    margin: 0;
    color: var(--muted);
    font-size: 14px;
  }
  .chips {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .chip {
    padding: 7px 14px;
    border-radius: 999px;
    background: var(--card-strong);
    border: 1px solid var(--border);
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
  }

  /* 排行 */
  .top-hero {
    display: grid;
    grid-template-columns: 180px 1fr;
    gap: 28px;
    align-items: center;
    padding: 26px;
    border-radius: 28px;
    background: linear-gradient(135deg, var(--card-strong), var(--card));
    border: 1px solid var(--border);
    backdrop-filter: blur(20px);
  }
  .hero-cover {
    aspect-ratio: 1;
    width: 100%;
  }
  .hero-cover.round :global(.cover) {
    border-radius: 50%;
  }
  .hero-info h3 {
    margin: 8px 0 8px;
    font-size: clamp(26px, 4.6vw, 44px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.15;
    word-break: break-word;
  }
  .hero-info p {
    margin: 0;
    color: var(--muted);
    font-size: 14px;
  }
  .hero-info .hero-note {
    margin-top: 8px;
    color: var(--accent);
    font-weight: 600;
    font-size: 13px;
  }
  .rank-badge {
    display: inline-block;
    padding: 4px 12px;
    border-radius: 999px;
    background: linear-gradient(135deg, var(--accent), var(--accent-2));
    color: #fff;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.04em;
  }
  .rank-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-top: 6px;
  }
  .rank-row {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px 18px;
    border-radius: 18px;
    background: var(--card);
    border: 1px solid var(--border);
  }
  .rank-no {
    width: 28px;
    text-align: center;
    font-size: 20px;
    font-weight: 800;
    color: var(--faint);
    font-variant-numeric: tabular-nums;
  }
  .rank-thumb {
    width: 38px;
    height: 38px;
    flex-shrink: 0;
    border-radius: 8px;
    overflow: hidden;
  }
  .rank-thumb :global(.cover) {
    border-radius: 8px;
    box-shadow: none;
  }
  .rank-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .rank-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .rank-title {
    font-weight: 700;
    font-size: 15px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rank-meta {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .bar-track {
    height: 6px;
    border-radius: 99px;
    background: var(--track);
    overflow: hidden;
  }
  .bar-fill {
    height: 100%;
    border-radius: 99px;
    background: linear-gradient(90deg, var(--accent), var(--accent-2));
    transition: width 0.6s ease;
  }
  .bar-fill.violet {
    background: linear-gradient(90deg, var(--accent-2), var(--accent));
  }
  .unmatched-note {
    margin: 0;
    padding: 10px 14px;
    border-radius: 12px;
    background: rgba(255, 180, 84, 0.09);
    border: 1px solid rgba(255, 180, 84, 0.22);
    color: var(--gold);
    font-size: 11.5px;
    line-height: 1.6;
  }
  .empty-card {
    padding: 32px;
    text-align: center;
  }
  .empty-card h3 {
    margin: 0 0 8px;
    font-size: 22px;
  }
  .empty-card p {
    margin: 0;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.7;
  }

  /* 节奏 */
  .chart-card,
  .calendar-card {
    padding: 22px 24px;
  }
  .chart-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 16px;
    font-size: 14px;
    font-weight: 700;
  }
  .chart-note {
    font-size: 12px;
    font-weight: 400;
    color: var(--muted);
  }
  .month-chart {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 8px;
    height: 170px;
    align-items: end;
  }
  .month-col {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    justify-content: flex-end;
  }
  .month-bar-wrap {
    width: 100%;
    flex: 1;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }
  .month-bar {
    width: min(22px, 80%);
    min-height: 3px;
    border-radius: 6px 6px 3px 3px;
    background: linear-gradient(180deg, var(--accent-2), var(--accent));
    opacity: 0.82;
    transition: height 0.6s ease;
  }
  .month-bar.peak {
    background: linear-gradient(180deg, var(--gold), var(--accent));
    opacity: 1;
    box-shadow: 0 0 18px -4px var(--gold);
  }
  .month-label {
    font-size: 11px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .month-chart-card {
    padding: 26px 28px;
  }
  .month-chart-card .month-chart {
    height: clamp(200px, 36vh, 320px);
    gap: 10px;
  }
  .month-chart-card .month-bar {
    width: min(26px, 82%);
  }
  .rhythm-facts,
  .calendar-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }
  .fact-card {
    padding: 18px 22px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .fact-label {
    font-size: 12px;
    letter-spacing: 0.04em;
    color: var(--muted);
  }
  .fact-value {
    font-size: clamp(24px, 3.6vw, 34px);
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .fact-value.small {
    font-size: clamp(20px, 2.8vw, 26px);
  }
  .fact-value small {
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
  }
  .fact-hint {
    font-size: 12px;
    color: var(--faint);
  }
  .calendar-big {
    padding: 26px 28px;
  }
  .calendar-big .heatmap {
    grid-template-rows: repeat(7, 12px);
    grid-auto-columns: 12px;
    gap: 5px;
  }
  .calendar-big .cell {
    width: 12px;
    height: 12px;
    border-radius: 4px;
  }
  .heatmap-scroll {
    overflow-x: auto;
    padding-bottom: 6px;
    scrollbar-width: thin;
  }
  .heatmap {
    display: grid;
    grid-template-rows: repeat(7, 10px);
    grid-auto-flow: column;
    grid-auto-columns: 10px;
    gap: 4px;
    width: max-content;
  }
  .cell {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 3px;
    background: var(--track);
  }
  .cell[data-level='1'] { background: var(--accent-2); opacity: 0.3; }
  .cell[data-level='2'] { background: var(--accent-2); opacity: 0.55; }
  .cell[data-level='3'] { background: var(--accent); opacity: 0.78; }
  .cell[data-level='4'] { background: var(--accent); opacity: 1; }
  .heat-legend {
    display: flex;
    align-items: center;
    gap: 5px;
    justify-content: flex-end;
    margin-top: 10px;
    font-size: 11px;
    color: var(--muted);
  }
  .heat-legend .cell {
    width: 10px;
    height: 10px;
    border-radius: 3px;
  }
  .heat-legend .cell[data-level='0'] {
    background: var(--track);
    opacity: 1;
  }

  /* 高光 */
  .highlight-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
    margin-top: 8px;
  }
  .highlight-card {
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 140px;
    justify-content: space-between;
  }
  .hl-kicker {
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--muted);
    font-weight: 600;
  }
  .hl-value {
    font-size: clamp(26px, 4.4vw, 42px);
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .hl-sub {
    font-size: 13px;
    color: var(--muted);
  }
  .note-card {
    margin-top: 4px;
    padding: 20px 24px;
  }
  .note-card p {
    margin: 8px 0 0;
    font-size: 15px;
    line-height: 1.6;
    color: var(--muted);
  }
  .note-card p strong {
    color: var(--text);
    font-size: 17px;
  }

  /* 最爱歌手 TOP 10 */
  .wall-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
  }
  .wall-head .section-title {
    margin: 0;
  }
  .artist-wall {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    grid-template-rows: repeat(2, minmax(0, 1fr));
    gap: 10px;
    height: min(58vh, 540px);
  }
  .aw-card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    min-height: 0;
    padding: 14px 8px 12px;
    border-radius: 18px;
    background: linear-gradient(180deg, var(--g1), var(--g2));
    color: #1b1526;
    overflow: hidden;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35), 0 12px 30px -16px rgba(0, 0, 0, 0.55);
  }
  .aw-top {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    font-weight: 800;
    font-size: 13px;
  }
  .aw-rank {
    letter-spacing: -0.02em;
  }
  .aw-mark {
    padding: 2px 6px;
    border-radius: 99px;
    background: rgba(255, 255, 255, 0.58);
    font-size: 10px;
    font-weight: 800;
    white-space: nowrap;
  }
  .aw-up { color: #b91c1c; }
  .aw-down { color: #1d4ed8; }
  .aw-new { color: #7c3aed; }
  .aw-cover {
    width: 56%;
    max-width: 74px;
    aspect-ratio: 1;
    flex-shrink: 0;
    border-radius: 10px;
    overflow: hidden;
    box-shadow: 0 6px 16px -8px rgba(0, 0, 0, 0.4);
  }
  .aw-cover :global(.cover) {
    border-radius: 10px;
  }
  .aw-name {
    margin: 0;
    writing-mode: vertical-rl;
    text-orientation: mixed;
    font-size: clamp(12px, 1.9vw, 17px);
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1.05;
    max-height: 92px;
    overflow: hidden;
    white-space: nowrap;
  }
  .aw-name.compact {
    font-size: clamp(9px, 1.5vw, 14px);
    letter-spacing: 0;
    max-height: 104px;
  }
  .aw-plays {
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: 3px;
  }
  .aw-plays strong {
    font-size: clamp(15px, 2.8vw, 22px);
    font-weight: 800;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
  }
  .aw-plays span {
    font-size: 10px;
    font-weight: 600;
    opacity: 0.7;
  }

  .download-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .download-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    border-radius: 18px;
    background: var(--card);
    border: 1px solid var(--border);
  }
  .dl-avatar {
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    border-radius: 50%;
    overflow: hidden;
  }
  .dl-avatar :global(.cover) {
    border-radius: 50%;
    box-shadow: none;
  }
  .dl-fill {
    background: linear-gradient(90deg, var(--gold), var(--accent));
  }

  /* 月度最爱歌手 */
  .monthly-inner {
    gap: 8px;
  }
  .monthly-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
  }
  .monthly-head .section-title {
    margin: 0;
  }
  .monthly-list {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--border);
  }
  .monthly-row {
    display: flex;
    align-items: center;
    height: 30px;
    border-bottom: 1px solid var(--border);
  }
  .month-tag {
    width: 36px;
    flex-shrink: 0;
    font-size: 11px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .month-content {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    border-left: 1px solid var(--border);
    padding-left: 8px;
  }
  .month-artist {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    margin-left: calc(var(--i) * 3.4%);
    max-width: calc(100% - 36px);
  }
  .month-name {
    font-size: 13px;
    font-weight: 700;
    color: #8fb4ff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .app[data-mode='light'] .month-name {
    color: #4f46e5;
  }
  .month-avatar {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
    border-radius: 50%;
    overflow: hidden;
    box-shadow: 0 3px 8px rgba(0, 0, 0, 0.3);
  }
  .month-avatar :global(.cover) {
    border-radius: 50%;
  }
  .month-empty {
    font-size: 11px;
    color: var(--faint);
  }
  .monthly-summary {
    margin-top: 2px;
    text-align: right;
  }
  .ms-main {
    margin: 0;
    font-size: clamp(15px, 2.8vw, 20px);
    font-weight: 700;
    line-height: 1.5;
  }
  .ms-main strong {
    color: #8fb4ff;
    font-weight: 800;
  }
  .app[data-mode='light'] .ms-main strong {
    color: #4f46e5;
  }
  .ms-main em {
    font-style: normal;
    font-size: 1.35em;
    color: var(--accent);
    font-weight: 800;
    padding: 0 2px;
  }
  .ms-sub {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--muted);
  }

  /* 四季听歌占比 */
  .share-seasons-slide {
    padding: 0;
    overflow: hidden;
    align-items: stretch;
  }
  .ss-root {
    position: relative;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    opacity: 0;
  }
  .share-seasons-slide.active .ss-root {
    animation: rise 0.72s cubic-bezier(0.2, 0.72, 0.24, 1) both;
  }
  .ss-block {
    position: relative;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    padding: 16px 22px;
    display: flex;
    flex-direction: column;
    color: #14101c;
  }
  .ss-winter {
    padding: 84px 26px 20px;
    background: linear-gradient(135deg, #a9d4ff 0%, #8aa8ff 52%, #b7a6ff 100%);
  }
  .ss-winter .ss-head {
    margin-bottom: auto;
  }
  .ss-eyebrow {
    margin: 0;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.16em;
    color: rgba(20, 35, 80, 0.6);
  }
  .ss-title {
    margin: 4px 0 0;
    font-size: clamp(22px, 4vw, 34px);
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.15;
    color: #14101c;
  }
  .ss-body {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }
  .ss-season {
    font-family: 'Noto Serif SC', 'Songti SC', Georgia, serif;
    font-size: clamp(34px, 7vw, 68px);
    font-weight: 800;
    line-height: 1;
  }
  .ss-percent {
    font-size: clamp(30px, 6.4vw, 58px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
    color: #14101c;
  }
  .ss-mood {
    font-size: clamp(12px, 2vw, 15px);
    font-weight: 600;
    color: rgba(20, 16, 28, 0.72);
  }
  .ss-bottom {
    display: flex;
    min-height: 0;
    flex: 1 1 0%;
  }
  .ss-autumn {
    display: flex;
    align-items: flex-end;
    padding: 16px 22px 74px;
    background: linear-gradient(160deg, #efd8b4 0%, #ffb347 55%, #ff8a2a 100%);
  }
  .ss-autumn .ss-season { color: #b45309; }
  .ss-right {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1 1 0%;
  }
  .ss-right .ss-block {
    align-items: flex-end;
    text-align: right;
    justify-content: center;
  }
  .ss-right .ss-body {
    align-items: flex-end;
  }
  .ss-summer {
    background: linear-gradient(160deg, #ffc6dd 0%, #ff9fc2 55%, #ff7aa2 100%);
  }
  .ss-summer .ss-season { color: #be123c; }
  .ss-spring {
    padding-bottom: 70px;
    background: linear-gradient(160deg, #9fe6ff 0%, #86e0b5 60%, #b9f27c 100%);
  }
  .ss-spring .ss-season { color: #0f766e; }

  /* 浅色页面上的深色顶栏与翻页按钮 */
  .app.pastel .brand {
    color: rgba(20, 16, 32, 0.72);
  }
  .app.pastel .brand-dot {
    background: #e6437a;
    box-shadow: 0 0 10px rgba(230, 67, 122, 0.6);
  }
  .app.pastel .year-switch {
    background: rgba(255, 255, 255, 0.55);
    border-color: rgba(20, 16, 32, 0.12);
    color: #1a1226;
  }
  .app.pastel .year-switch button {
    color: #1a1226;
  }
  .app.pastel .year-switch button:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.7);
  }
  .app.pastel .pager button {
    background: rgba(255, 255, 255, 0.55);
    border-color: rgba(20, 16, 32, 0.12);
    color: #1a1226;
  }
  .app.pastel .pager-count {
    color: rgba(20, 16, 32, 0.68);
  }
  .app.pastel .dot {
    background: rgba(20, 16, 32, 0.35);
  }
  .app.pastel .dot.on {
    background: #e6437a;
  }

  /* 本机启用以来 */
  .self-range {
    margin: -8px 0 2px;
    font-size: 12px;
    color: var(--muted);
  }
  .self-columns {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }
  .self-panel {
    padding: 16px 18px;
    min-width: 0;
  }
  .self-panel .chart-head {
    margin-bottom: 10px;
  }
  .self-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .self-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .self-row .rank-no {
    width: 20px;
    flex-shrink: 0;
    font-size: 16px;
  }
  .self-row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .self-row-main .rank-title {
    font-size: 13.5px;
  }
  .self-row-main .rank-meta {
    font-size: 10.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .self-empty {
    margin: 6px 0 0;
    font-size: 12px;
    color: var(--muted);
  }

  /* 分享 */
  .finale-grid {
    display: grid;
    grid-template-columns: minmax(0, 340px) minmax(0, 1fr);
    gap: 36px;
    align-items: center;
    margin-top: 8px;
  }
  .share-preview {
    position: relative;
    width: 100%;
    aspect-ratio: 3 / 4;
    border-radius: 22px;
    padding: 22px;
    overflow: hidden;
    background: linear-gradient(155deg, #08050f 0%, #1a0a32 52%, #3a1050 100%);
    color: #fff;
    box-shadow: 0 28px 70px -20px rgba(0, 0, 0, 0.7), inset 0 0 0 1px rgba(255, 255, 255, 0.12);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .sp-deco {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
  }
  .sp-deco > * {
    position: absolute;
  }
  .sp-glow {
    width: 70%;
    aspect-ratio: 1;
    right: -20%;
    top: -18%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255, 92, 138, 0.55), transparent 68%);
    filter: blur(18px);
  }
  .sp-year {
    right: 10px;
    top: 26px;
    font-size: 86px;
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.06em;
    color: rgba(255, 255, 255, 0.055);
  }
  .sp-ring {
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.12);
  }
  .sp-ring.r1 {
    width: 150px;
    aspect-ratio: 1;
    right: -38px;
    top: 12px;
  }
  .sp-ring.r2 {
    width: 196px;
    aspect-ratio: 1;
    right: -62px;
    top: -10px;
    border-color: rgba(255, 255, 255, 0.07);
  }
  .sp-disc {
    width: 112px;
    aspect-ratio: 1;
    right: -18px;
    top: 36px;
    border-radius: 50%;
    background:
      repeating-radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.08) 0 1.5px, transparent 1.5px 6px),
      conic-gradient(from 20deg, #2a1740, #150a24, #3a1952, #170b28, #2a1740);
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  .sp-disc::after {
    content: '';
    position: absolute;
    inset: 30%;
    border-radius: 50%;
    background: linear-gradient(135deg, #ff7aa2, #8f7dff);
    box-shadow: inset 0 0 0 4px rgba(0, 0, 0, 0.25);
  }
  .sp-wave {
    width: 70%;
    height: 42%;
    left: -26%;
    bottom: -22%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(143, 125, 255, 0.42), transparent 70%);
    filter: blur(16px);
  }
  .sp-spark {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 0 8px rgba(255, 255, 255, 0.9);
    opacity: 0.55;
  }
  .sp-spark.p1 { left: 16%; top: 18%; }
  .sp-spark.p2 { left: 48%; top: 10%; width: 3px; height: 3px; opacity: 0.4; }
  .sp-spark.p3 { left: 76%; top: 24%; width: 3px; height: 3px; }
  .sp-spark.p4 { left: 22%; top: 44%; width: 2px; height: 2px; opacity: 0.35; }
  .sp-spark.p5 { left: 68%; top: 48%; width: 2px; height: 2px; opacity: 0.45; }
  .sp-spark.p6 { left: 88%; top: 62%; width: 3px; height: 3px; opacity: 0.3; }
  .sp-eq {
    right: 18px;
    bottom: 30px;
    display: flex;
    align-items: flex-end;
    gap: 3px;
    height: 24px;
    opacity: 0.72;
  }
  .sp-eq i {
    display: block;
    width: 4px;
    border-radius: 99px;
    background: linear-gradient(180deg, #ff7aa2, #8f7dff);
    animation: sp-eq 1.3s ease-in-out infinite alternate;
  }
  .sp-eq i:nth-child(1) { height: 38%; animation-delay: -0.2s; }
  .sp-eq i:nth-child(2) { height: 82%; animation-delay: -0.7s; }
  .sp-eq i:nth-child(3) { height: 54%; animation-delay: -0.4s; }
  .sp-eq i:nth-child(4) { height: 100%; animation-delay: -0.9s; }
  .sp-eq i:nth-child(5) { height: 62%; animation-delay: -0.1s; }
  @keyframes sp-eq {
    from { transform: scaleY(0.55); }
    to { transform: scaleY(1); }
  }
  .share-preview > :not(.sp-deco) {
    position: relative;
    z-index: 1;
  }
  .sp-brand {
    margin: 0;
    font-size: 8.5px;
    letter-spacing: 0.14em;
    color: rgba(255, 255, 255, 0.62);
    font-weight: 600;
  }
  .sp-small {
    margin: 30px 0 0;
    font-size: 11px;
    color: rgba(255, 255, 255, 0.76);
  }
  .sp-big {
    margin: 0;
    font-size: clamp(40px, 5vw, 54px);
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.04em;
    font-variant-numeric: tabular-nums;
  }
  .sp-big span {
    font-size: 14px;
    margin-left: 5px;
    color: var(--gold);
    font-weight: 700;
  }
  .sp-stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-top: 10px;
  }
  .sp-stats div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .sp-stats strong {
    font-size: 17px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .sp-stats span {
    font-size: 8.5px;
    color: rgba(255, 255, 255, 0.56);
  }
  .sp-rows {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid rgba(255, 255, 255, 0.14);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .sp-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .sp-tag {
    font-size: 8.5px;
    color: rgba(255, 255, 255, 0.52);
  }
  .sp-row strong {
    font-size: 15px;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sp-persona {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .sp-persona span {
    font-size: 8.5px;
    color: rgba(255, 255, 255, 0.52);
  }
  .sp-persona strong {
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .sp-foot {
    margin: 10px 0 0;
    font-size: 7.5px;
    color: rgba(255, 255, 255, 0.4);
    text-align: right;
  }
  .finale-actions h3 {
    margin: 0 0 8px;
    font-size: clamp(22px, 3vw, 30px);
    font-weight: 800;
  }
  .finale-actions p {
    margin: 0;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.65;
  }
  .action-stack {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 20px 0 14px;
    align-items: flex-start;
  }
  .action-stack .btn {
    min-width: 180px;
  }
  .finale-note {
    margin-top: 14px !important;
    font-size: 11px !important;
    color: var(--faint) !important;
  }

  /* 导航 */
  .dots {
    position: absolute;
    right: 22px;
    top: 50%;
    transform: translateY(-50%);
    z-index: 20;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .dot {
    width: 7px;
    height: 7px;
    padding: 0;
    border: none;
    border-radius: 99px;
    background: var(--faint);
    opacity: 0.5;
    cursor: pointer;
    transition: height 0.25s, opacity 0.25s, background 0.25s;
  }
  .dot:hover {
    opacity: 0.9;
  }
  .dot.on {
    height: 24px;
    background: var(--accent);
    opacity: 1;
  }
  .pager {
    position: absolute;
    right: 24px;
    bottom: 20px;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pager button {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--text);
    cursor: pointer;
    backdrop-filter: blur(14px);
    transition: transform 0.16s, opacity 0.16s;
  }
  .pager button:hover:not(:disabled) {
    transform: translateY(-1px);
  }
  .pager button:disabled {
    opacity: 0.28;
    cursor: default;
  }
  .pager-count {
    font-size: 11px;
    letter-spacing: 0.08em;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    min-width: 54px;
    text-align: center;
  }
  .toast {
    position: absolute;
    left: 50%;
    bottom: 26px;
    transform: translateX(-50%);
    z-index: 40;
    padding: 11px 20px;
    border-radius: 999px;
    background: rgba(20, 14, 32, 0.88);
    color: #fff;
    border: 1px solid rgba(255, 255, 255, 0.16);
    backdrop-filter: blur(16px);
    font-size: 13px;
    box-shadow: 0 16px 40px -12px rgba(0, 0, 0, 0.5);
    max-width: calc(100vw - 40px);
    text-align: center;
  }

  @media (max-width: 720px) {
    .topbar {
      padding: 12px 16px;
    }
    .brand {
      font-size: 9px;
      letter-spacing: 0.12em;
    }
    .slide {
      padding: 70px 16px 72px;
    }
    .section-title {
      font-size: 24px;
      margin-bottom: 2px;
    }
    .stat-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .stat-card {
      min-height: 92px;
      padding: 12px 12px;
      gap: 3px;
    }
    .stat-label {
      font-size: 10px;
      letter-spacing: 0;
    }
    .stat-value {
      font-size: 24px;
    }
    .stat-value.small {
      font-size: 12px;
      line-height: 1.25;
    }
    .stat-hint {
      font-size: 10px;
    }
    .persona-card {
      margin-top: 4px;
      padding: 16px 18px;
      gap: 12px;
    }
    .persona-card h3 {
      font-size: 24px;
    }
    .persona-card p {
      font-size: 12px;
    }
    .chip {
      padding: 5px 10px;
      font-size: 11px;
    }
    .lead {
      margin-top: 0;
    }
    .hero-caption {
      margin: -2px 0 4px;
      font-size: 13px;
      opacity: 0.78;
      line-height: 1.5;
    }
    .slide-inner {
      gap: 12px;
    }
    .wall-head .section-title,
    .monthly-head .section-title {
      font-size: 22px;
    }
    .download-row {
      padding: 10px 12px;
      gap: 8px;
    }
    .downlload-row .rank-meta,
    .download-row .rank-meta {
      display: inline;
      font-size: 10px;
    }
    .dl-avatar {
      width: 32px;
      height: 32px;
    }
    .self-range {
      font-size: 10px;
      margin: -4px 0 0;
      line-height: 1.5;
    }
    .self-columns {
      gap: 8px;
    }
    .self-panel {
      padding: 12px 10px;
    }
    .self-panel .chart-head {
      font-size: 12px;
      margin-bottom: 8px;
    }
    .self-list {
      gap: 6px;
    }
    .self-row {
      gap: 5px;
    }
    .self-row .rank-no {
      width: 14px;
      font-size: 13px;
    }
    .self-row .rank-thumb {
      width: 26px;
      height: 26px;
    }
    .self-row-main .rank-title {
      font-size: 11.5px;
    }
    .self-row-main .rank-meta {
      font-size: 9px;
    }
    .artist-wall {
      height: 392px;
      gap: 6px;
    }
    .aw-card {
      padding: 7px 4px;
      border-radius: 12px;
      gap: 3px;
    }
    .aw-top {
      font-size: 10px;
    }
    .aw-mark {
      padding: 1px 4px;
      font-size: 8px;
    }
    .aw-cover {
      width: 66%;
      max-width: 48px;
      border-radius: 8px;
    }
    .aw-name {
      font-size: 12px;
      letter-spacing: 0;
      max-height: 76px;
    }
    .aw-name.compact {
      font-size: 10px;
      max-height: 84px;
    }
    .aw-plays strong {
      font-size: 14px;
    }
    .aw-plays span {
      font-size: 8px;
    }
    .monthly-inner {
      gap: 5px;
    }
    .monthly-row {
      height: 27px;
    }
    .month-tag {
      width: 30px;
      font-size: 10px;
    }
    .month-content {
      padding-left: 6px;
    }
    .month-artist {
      margin-left: calc(var(--i) * 2.8%);
      gap: 5px;
    }
    .month-name {
      font-size: 12px;
    }
    .month-avatar {
      width: 20px;
      height: 20px;
    }
    .monthly-summary {
      margin-top: 0;
    }
    .ms-main {
      font-size: 14px;
    }
    .ms-sub {
      margin-top: 2px;
      font-size: 11px;
    }
    .share-seasons-slide {
      padding: 0;
    }
    .ss-block {
      padding: 12px 16px;
    }
    .ss-block.ss-winter {
      padding: 62px 18px 10px;
    }
    .ss-winter .ss-eyebrow {
      font-size: 10px;
    }
    .ss-winter .ss-title {
      font-size: 21px;
      margin-top: 2px;
    }
    .ss-winter .ss-season {
      font-size: 34px;
    }
    .ss-winter .ss-percent {
      font-size: 32px;
    }
    .ss-winter .ss-mood {
      font-size: 11px;
    }
    .ss-title {
      font-size: 22px;
    }
    .ss-season {
      font-size: 38px;
    }
    .ss-percent {
      font-size: 34px;
    }
    .ss-mood {
      font-size: 12px;
    }
    .ss-autumn {
      padding: 12px 16px 68px;
    }
    .ss-spring {
      padding-bottom: 66px;
    }
    .month-chart-card,
    .calendar-big {
      padding: 16px 14px;
    }
    .month-chart-card .month-chart {
      height: 168px;
      gap: 5px;
    }
    .rhythm-facts,
    .calendar-facts {
      gap: 8px;
    }
    .fact-card {
      padding: 12px 14px;
      gap: 3px;
    }
    .fact-label,
    .fact-hint {
      font-size: 10px;
    }
    .fact-value {
      font-size: 20px;
    }
    .fact-value.small {
      font-size: 15px;
    }
    .calendar-big .heatmap {
      grid-template-rows: repeat(7, 9px);
      grid-auto-columns: 9px;
      gap: 4px;
    }
    .calendar-big .cell {
      width: 9px;
      height: 9px;
    }
    .hero-metric {
      font-size: clamp(64px, 20vw, 110px);
    }
    .top-hero {
      grid-template-columns: 92px 1fr;
      gap: 14px;
      padding: 14px;
      border-radius: 22px;
    }
    .hero-info h3 {
      font-size: 22px;
      margin: 6px 0 4px;
    }
    .hero-info p {
      font-size: 12px;
    }
    .rank-list {
      gap: 8px;
    }
    .rank-row {
      padding: 10px 12px;
      gap: 8px;
    }
    .rank-no {
      width: 20px;
      font-size: 17px;
    }
    .rank-thumb {
      width: 30px;
      height: 30px;
      border-radius: 7px;
    }
    .rank-title {
      font-size: 14px;
    }
    .rank-meta {
      display: none;
    }
    .chart-card,
    .calendar-card {
      padding: 14px 16px;
    }
    .month-chart {
      height: 108px;
    }
    .highlight-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .highlight-card {
      padding: 12px 14px;
      min-height: 94px;
      gap: 4px;
      border-radius: 16px;
    }
    .hl-kicker {
      font-size: 10px;
      letter-spacing: 0.06em;
    }
    .hl-value {
      font-size: 22px;
    }
    .hl-sub {
      font-size: 10px;
      line-height: 1.4;
    }
    .note-card {
      padding: 12px 14px;
      border-radius: 16px;
    }
    .note-card p {
      margin-top: 4px;
      font-size: 12px;
      line-height: 1.5;
    }
    .note-card p strong {
      font-size: 14px;
    }
    .finale-grid {
      grid-template-columns: 172px minmax(0, 1fr);
      gap: 16px;
      align-items: center;
    }
    .share-preview {
      max-width: none;
      margin: 0;
      padding: 14px;
      gap: 4px;
      border-radius: 16px;
      aspect-ratio: auto;
      min-height: 240px;
    }
    .sp-year {
      right: 6px;
      top: 18px;
      font-size: 48px;
    }
    .sp-disc {
      width: 62px;
      right: -8px;
      top: 30px;
    }
    .sp-ring.r1 {
      width: 84px;
      right: -16px;
      top: 18px;
    }
    .sp-ring.r2 {
      width: 108px;
      right: -26px;
      top: 8px;
    }
    .sp-eq {
      right: 10px;
      bottom: 12px;
      height: 18px;
      gap: 2px;
    }
    .sp-eq i {
      width: 3px;
    }
    .sp-persona {
      margin-top: 8px;
    }
    .sp-foot {
      display: none;
    }
    .sp-brand {
      font-size: 6.5px;
      letter-spacing: 0.08em;
    }
    .sp-small {
      margin-top: 10px;
      font-size: 8px;
    }
    .sp-big {
      font-size: 30px;
    }
    .sp-big span {
      font-size: 10px;
      margin-left: 3px;
    }
    .sp-stats {
      gap: 4px;
      margin-top: 6px;
    }
    .sp-stats strong {
      font-size: 13px;
    }
    .sp-stats span {
      font-size: 6.5px;
    }
    .sp-rows {
      margin-top: 8px;
      padding-top: 7px;
      gap: 5px;
    }
    .sp-tag {
      font-size: 6.5px;
    }
    .sp-row strong {
      font-size: 11px;
    }
    .sp-persona span {
      font-size: 6.5px;
    }
    .sp-persona strong {
      font-size: 15px;
    }
    .sp-foot {
      font-size: 6px;
      margin-top: 6px;
    }
    .finale-actions {
      text-align: left;
    }
    .finale-actions h3 {
      font-size: 19px;
      margin-bottom: 4px;
    }
    .finale-actions p {
      font-size: 11px;
      line-height: 1.5;
    }
    .action-stack {
      align-items: stretch;
      gap: 7px;
      margin: 12px 0 8px;
    }
    .action-stack .btn {
      width: 100%;
      min-width: 0;
      padding: 10px 12px;
      font-size: 13px;
    }
    .finale-note {
      display: none;
    }
    .dots {
      right: 8px;
      gap: 7px;
    }
    .pager {
      right: 12px;
      bottom: 12px;
      gap: 6px;
    }
    .pager button {
      width: 34px;
      height: 34px;
    }
    .month-chart {
      height: 130px;
      gap: 4px;
    }
    .month-label {
      font-size: 9px;
    }
    .cover-disc {
      opacity: 0.55;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .aurora,
    .cover-disc,
    .eq span {
      animation: none;
    }
    .scroller {
      scroll-behavior: auto;
    }
    .reveal,
    .slide.active .reveal {
      animation: none !important;
      opacity: 1 !important;
      transform: none !important;
    }
  }
</style>
