import type {Json, PlayerState, Sdk, Track} from '@bilimusic/plugin-sdk'
import {parseBilibiliSong} from './parse.ts'
import {
  applyPendingToBucket,
  applyRecognition,
  emptyBucket,
  initialTrackMeta,
  mergeMeta,
  monthKeyOfDay,
  SELF_STATS_PREFIX,
  shanghaiDay,
  splitByShanghaiDay,
  type MonthBucket,
  type PendingEntry,
  type TrackMeta
} from './model.ts'

const DAY_MS = 86_400_000
const MAX_EVENT_GAP_MS = 20_000
const FLUSH_INTERVAL_MS = 10_000
const STORAGE_RETRIES = 4
const STORAGE_PARTITION = 'account' as const

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

function monthOfDay(day: string): string {
  return day.slice(0, 7)
}

function trackKeyOf(track: Track): string {
  const source = track.source
  const provider = source?.provider ?? 'unknown'
  const videoId = source?.videoId ?? ''
  const part = source?.partId ?? (source?.part !== undefined ? String(source.part) : '')
  if (videoId) return `${provider}:${videoId}:${part}`
  const title = (track.title ?? '').trim()
  const artist = (track.artist ?? '').trim()
  return `${provider}:${title}:${artist}`
}

function isBilibiliBvid(videoId: string): boolean {
  return /^BV[0-9A-Za-z]+$/u.test(videoId)
}

function cloneEntry(entry: PendingEntry): PendingEntry {
  return {
    day: entry.day,
    trackKey: entry.trackKey,
    meta: {...entry.meta},
    ms: entry.ms,
    plays: entry.plays
  }
}

function parseBucket(value: unknown, month: string): MonthBucket {
  if (value && typeof value === 'object') {
    const candidate = value as Partial<MonthBucket>
    if (candidate.version === 1 && candidate.month === month && candidate.days && candidate.tracks) {
      return {
        version: 1,
        month,
        days: {...candidate.days},
        tracks: {...candidate.tracks}
      }
    }
  }
  return emptyBucket(month)
}

export type SelfStatsTracker = {
  flush: () => Promise<void>
  tick: () => Promise<void>
  stop: () => Promise<void>
}

let activeTracker: SelfStatsTracker | null = null

export async function tickActiveSelfStats(): Promise<void> {
  if (activeTracker) await activeTracker.tick()
}

export function startSelfStatsTracker(sdk: Sdk): SelfStatsTracker {
  let active = true
  let currentTrack: Track | null = null
  let currentKey: string | null = null
  let currentMeta: TrackMeta | null = null
  let currentVideoId: string | null = null
  let playing = false
  let lastTickAt = Date.now()
  let lastFlushAt = Date.now()
  let sessionMs = 0
  let sessionCounted = false
  let currentDurationMs: number | undefined

  let storageBlocked = false
  const pending = new Map<string, PendingEntry>()
  const metaCache = new Map<string, TrackMeta>()
  const recognition = new Map<string, 'pending' | 'done' | 'failed'>()
  const cleanups: (() => void)[] = []
  let flushChain: Promise<void> = Promise.resolve()

  function addPending(day: string, trackKey: string, meta: TrackMeta, ms: number, plays: number): void {
    const id = `${day}|${trackKey}`
    const existing = pending.get(id)
    if (existing) {
      existing.ms += ms
      existing.plays += plays
      existing.meta = mergeMeta(existing.meta, meta)
    } else {
      pending.set(id, {
        day,
        trackKey,
        meta: {...meta},
        ms,
        plays
      })
    }
  }

  function restoreEntries(entries: PendingEntry[]): void {
    for (const entry of entries) {
      const id = `${entry.day}|${entry.trackKey}`
      const existing = pending.get(id)
      if (existing) {
        existing.ms += entry.ms
        existing.plays += entry.plays
        existing.meta = mergeMeta(existing.meta, entry.meta)
      } else {
        pending.set(id, cloneEntry(entry))
      }
    }
  }

  function storageErrorCode(error: unknown): string {
    if (error && typeof error === 'object' && 'code' in error) return String((error as {code: unknown}).code)
    return ''
  }

  function isRetryableStorageError(error: unknown): boolean {
    const code = storageErrorCode(error)
    return !code || code === 'conflict' || code === 'stale_context' || code === 'busy'
  }

  async function commitMonth(monthKey: string, entries: PendingEntry[]): Promise<void> {
    const month = monthKey.slice(SELF_STATS_PREFIX.length)
    for (let attempt = 0; attempt < STORAGE_RETRIES; attempt += 1) {
      const items = await sdk.storage.get([monthKey], {partition: STORAGE_PARTITION})
      const item = items[0]
      const bucket = item ? parseBucket(item.value, month) : emptyBucket(month)
      applyPendingToBucket(bucket, entries)
      try {
        await sdk.storage.commit({
          partition: STORAGE_PARTITION,
          set: {[monthKey]: bucket as unknown as Json},
          expected: {[monthKey]: item ? item.revision : null}
        })
        return
      } catch (error) {
        if (!isRetryableStorageError(error) || attempt === STORAGE_RETRIES - 1) throw error
      }
    }
  }

  async function doFlush(): Promise<void> {
    if (storageBlocked || pending.size === 0) return
    const snapshot = [...pending.values()].map(cloneEntry)
    pending.clear()
    const groups = new Map<string, PendingEntry[]>()
    for (const entry of snapshot) {
      const monthKey = monthKeyOfDay(entry.day)
      const list = groups.get(monthKey) ?? []
      list.push(entry)
      groups.set(monthKey, list)
    }
    const pairs = [...groups.entries()]
    for (let index = 0; index < pairs.length; index += 1) {
      const [monthKey, entries] = pairs[index]
      try {
        await commitMonth(monthKey, entries)
      } catch (error) {
        for (let rest = index; rest < pairs.length; rest += 1) {
          restoreEntries(pairs[rest][1])
        }
        // 配额不足/只读/权限不足等不可恢复错误暂停重试，避免反复写满存储
        if (!isRetryableStorageError(error)) storageBlocked = true
        throw error
      }
    }
  }

  function queueFlush(): Promise<void> {
    flushChain = flushChain.then(() => doFlush()).catch(() => {})
    return flushChain
  }

  function addElapsed(atMs: number): void {
    // 仅保留元数据识别；不再记录播放时长/次数（后台播放不可靠）
    lastTickAt = Number.isFinite(atMs) ? atMs : Date.now()
  }

  async function recognize(trackKey: string, meta: TrackMeta, videoId: string): Promise<void> {
    if (recognition.get(trackKey) === 'pending' || recognition.get(trackKey) === 'done') return
    recognition.set(trackKey, 'pending')
    try {
      const requestHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36',
        'Referer': 'https://www.bilibili.com/'
      }
      const viewResponse = await sdk.http.request({
        url: `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(videoId)}`,
        method: 'GET',
        headers: requestHeaders,
        responseType: 'json'
      })
      if (viewResponse.status < 200 || viewResponse.status >= 300) throw new Error('view http error')
      const body = viewResponse.data as {
        code?: number
        data?: {
          title?: string
          desc?: string
          pic?: string
          cid?: number | string
          owner?: {name?: string}
        }
      }
      if (body?.code !== 0 || !body.data) throw new Error('view api error')
      const title = typeof body.data.title === 'string' ? body.data.title : ''
      const desc = typeof body.data.desc === 'string' ? body.data.desc : ''
      const uploader = typeof body.data.owner?.name === 'string' ? body.data.owner.name : ''
      const coverUrl = typeof body.data.pic === 'string' && body.data.pic.trim()
        ? body.data.pic.trim().replace(/^http:\/\//u, 'https://')
        : undefined

      let tags: string[] = []
      try {
        const tagResponse = await sdk.http.request({
          url: `https://api.bilibili.com/x/tag/archive/tags?bvid=${encodeURIComponent(videoId)}`,
          method: 'GET',
          headers: requestHeaders,
          responseType: 'json'
        })
        const tagBody = tagResponse.data as {code?: number; data?: {tag_name?: string}[]}
        if (tagBody?.code === 0 && Array.isArray(tagBody.data)) {
          tags = tagBody.data
            .map(item => (typeof item?.tag_name === 'string' ? item.tag_name : ''))
            .filter(Boolean)
        }
      } catch {
        // 标签只是辅助验证，失败不影响主解析
      }

      let chapters: {from: number; to: number; title: string}[] | undefined
      if (body.data.cid !== undefined && body.data.cid !== null) {
        try {
          const chapterResponse = await sdk.http.request({
            url: `https://api.bilibili.com/x/player/v2?bvid=${encodeURIComponent(videoId)}&cid=${encodeURIComponent(String(body.data.cid))}`,
            method: 'GET',
            headers: requestHeaders,
            responseType: 'json'
          })
          const chapterBody = chapterResponse.data as {
            code?: number
            data?: {view_points?: {from?: number; to?: number; content?: string}[]}
          }
          const points = chapterBody?.data?.view_points
          if (chapterBody?.code === 0 && Array.isArray(points) && points.length > 1) {
            const list = points
              .map(point => ({
                from: Number(point?.from) || 0,
                to: Number(point?.to) || 0,
                title: typeof point?.content === 'string' ? point.content.trim() : ''
              }))
              .filter(point => point.title.length > 0)
            if (list.length > 0) chapters = list
          }
        } catch {
          // 章节读取失败不影响歌曲/歌手识别
        }
      }

      const parsed = parseBilibiliSong({title, desc, uploader, tags})
      const recognized = applyRecognition(meta, parsed, title, uploader, coverUrl)
      const updated = chapters?.length ? {...recognized, chapters} : recognized
      metaCache.set(trackKey, updated)
      recognition.set(trackKey, 'done')
      if (!active) return
      if (currentKey === trackKey) currentMeta = updated
      addPending(shanghaiDay(Date.now()), trackKey, updated, 0, 0)
      void queueFlush()
    } catch {
      recognition.set(trackKey, 'failed')
    }
  }

  function ensureRecognition(trackKey: string, meta: TrackMeta, videoId: string | null): void {
    if (!videoId || !isBilibiliBvid(videoId)) return
    if (recognition.has(trackKey)) return
    void recognize(trackKey, meta, videoId)
  }

  function setTrack(track: Track | null, atMs: number): void {
    const nextKey = track ? trackKeyOf(track) : null
    if (nextKey === currentKey) {
      currentTrack = track
      if (track && currentDurationMs === undefined && typeof track.durationMs === 'number') {
        currentDurationMs = track.durationMs
        if (currentMeta) currentMeta = {...currentMeta, durationMs: track.durationMs}
      }
      return
    }
    addElapsed(atMs)
    if (currentKey) void queueFlush()
    currentTrack = track
    currentKey = nextKey
    sessionMs = 0
    sessionCounted = false
    currentDurationMs = track?.durationMs
    currentVideoId = track?.source?.provider === 'bilibili' && track.source.videoId
      ? track.source.videoId
      : null
    if (!track || !nextKey) {
      currentMeta = null
      return
    }
    const cached = metaCache.get(nextKey)
    if (cached) {
      currentMeta = currentDurationMs !== undefined ? {...cached, durationMs: currentDurationMs} : cached
    } else {
      const baseMeta = initialTrackMeta(
        nextKey,
        track.title ?? '',
        track.artist ?? '',
        currentDurationMs
      )
      // 先用视频标题做一次即时解析：即使 B 站接口失败，也不至于把营销标题当歌名
      const quickParsed = parseBilibiliSong({title: track.title ?? '', desc: '', uploader: '', tags: []})
      currentMeta = quickParsed.song || quickParsed.artists.length > 0
        ? applyRecognition(baseMeta, quickParsed, '', '')
        : baseMeta
      metaCache.set(nextKey, currentMeta)
    }
    ensureRecognition(nextKey, currentMeta, currentVideoId)
  }

  function handleState(state: PlayerState, atMs: number): void {
    const stateTrackKey = state.track ? trackKeyOf(state.track) : null
    if (stateTrackKey !== currentKey) {
      setTrack(state.track, atMs)
    } else {
      addElapsed(atMs)
    }
    if (typeof state.durationMs === 'number' && state.durationMs > 0) {
      currentDurationMs = state.durationMs
      if (currentMeta) currentMeta = {...currentMeta, durationMs: state.durationMs}
    }
    playing = state.status === 'playing'
    lastTickAt = atMs
    if (!playing) void queueFlush()
  }

  async function syncState(): Promise<void> {
    try {
      const state = await sdk.player.getState()
      if (!active) return
      handleState(state, Date.now())
    } catch {
      // 播放读取权限未授予或宿主暂不可用时，不影响报告等其它功能
    }
  }

  function register(cleanup: () => void): void {
    if (typeof cleanup === 'function') cleanups.push(cleanup)
  }

  try {
    register(sdk.player.on('trackChanged', event => {
      const at = typeof event.atMs === 'number' ? event.atMs : Date.now()
      setTrack(event.value, at)
      void syncState()
    }))
    register(sdk.player.on('stateChanged', event => {
      const at = typeof event.atMs === 'number' ? event.atMs : Date.now()
      handleState(event.value, at)
    }))
  } catch {
    // 无 player.read 权限时跳过监听
  }
  void syncState()

  const tracker: SelfStatsTracker = {
    async tick(): Promise<void> {
      await syncState()
      await queueFlush()
    },
    async flush(): Promise<void> {
      addElapsed(Date.now())
      await queueFlush()
    },
    async stop(): Promise<void> {
      if (!active) return
      addElapsed(Date.now())
      active = false
      if (activeTracker === tracker) activeTracker = null
      for (const cleanup of cleanups) {
        try {
          cleanup()
        } catch {
          // ignore
        }
      }
      cleanups.length = 0
      await queueFlush()
    }
  }
  activeTracker = tracker
  return tracker
}

export async function loadAllSelfStatsBuckets(sdk: Sdk): Promise<MonthBucket[]> {
  const buckets: MonthBucket[] = []
  let cursor: string | undefined
  for (let pageIndex = 0; pageIndex < 40; pageIndex += 1) {
    const page = await sdk.storage.scan({
      prefix: SELF_STATS_PREFIX,
      partition: STORAGE_PARTITION,
      ...(cursor ? {cursor} : {})
    })
    for (const item of page.items) {
      const month = item.key.slice(SELF_STATS_PREFIX.length)
      if (!/^\d{4}-\d{2}$/u.test(month)) continue
      const bucket = parseBucket(item.value, month)
      if (Object.keys(bucket.days).length > 0 || Object.keys(bucket.tracks).length > 0) {
        buckets.push(bucket)
      }
    }
    if (!page.next) break
    cursor = page.next
  }
  buckets.sort((left, right) => left.month.localeCompare(right.month))
  return buckets
}

export async function loadSelfStatsBuckets(sdk: Sdk, year: number): Promise<MonthBucket[]> {
  const keys = Array.from({length: 12}, (_, index) => `${SELF_STATS_PREFIX}${year}-${pad2(index + 1)}`)
  const items = await sdk.storage.get(keys, {partition: STORAGE_PARTITION})
  const buckets: MonthBucket[] = []
  for (const item of items) {
    const month = item.key.slice(SELF_STATS_PREFIX.length)
    if (!month.startsWith(`${year}-`)) continue
    const bucket = parseBucket(item.value, month)
    if (Object.keys(bucket.days).length > 0 || Object.keys(bucket.tracks).length > 0) {
      buckets.push(bucket)
    }
  }
  buckets.sort((left, right) => left.month.localeCompare(right.month))
  return buckets
}
