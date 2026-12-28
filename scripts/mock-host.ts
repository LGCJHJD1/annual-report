/**
 * 本地模拟宿主：不启动 BiliMusic，也能跑通插件的自建统计链路。
 * 模拟玩家事件、播放状态、时间推进、B 站 view/tags 接口与 SDK 本地存储，
 * 最后分别输出「今年自建统计」与「往年宿主同步统计」的报告摘要。
 *
 * 运行：bun run mock
 */
import type {PlayerState, Sdk, Track} from '@bilimusic/plugin-sdk'
import {deriveReport} from '../src/report/derive.ts'
import {loadYearReport} from '../src/report/stats.ts'
import {buildRawReportFromBuckets, SELF_STATS_PREFIX, type MonthBucket} from '../src/selfstats/model.ts'
import {loadSelfStatsBuckets, startSelfStatsTracker} from '../src/selfstats/tracker.ts'

const realNow = Date.now
let simulatedNow = Date.UTC(2026, 11, 27, 15, 59, 40) // 2026-12-27 23:59:40 Asia/Shanghai
Date.now = () => simulatedNow

const checks: {name: string; pass: boolean; detail?: string}[] = []
function check(name: string, condition: boolean, detail = ''): void {
  checks.push({name, pass: condition, detail})
  console.log(`${condition ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
}

function track(id: string, title: string, artist: string, videoId: string | undefined, durationMs: number): Track {
  return {
    ref: `ref:${id}`,
    title,
    artist,
    durationMs,
    source: videoId
      ? {provider: 'bilibili', videoId, partId: '0'}
      : {provider: 'local'}
  } as Track
}

const trackA = track('A', '银河快递/门尼《抑人》——', '', 'BV1j52jYhEre', 221_000)
const trackB = track('B', '【动态歌词排版】宝莲 | 野火杀我春在野', '', 'BV11Z421N7qE', 172_000)

// ---------------- 内存版 SDK 存储 ----------------
const store = new Map<string, {value: unknown; revision: string}>()
const observedPartitions = new Set<string>()
let revisionSeq = 0
const storage = {
  async get(keys: string[], options?: {partition?: string}) {
    observedPartitions.add(options?.partition ?? 'device')
    return keys
      .filter(key => store.has(key))
      .map(key => {
        const item = store.get(key)!
        return {key, value: JSON.parse(JSON.stringify(item.value)), revision: item.revision}
      })
  },
  async commit(input: {partition?: string; set?: Record<string, unknown>; delete?: string[]; expected?: Record<string, string | null>}) {
    observedPartitions.add(input.partition ?? 'device')
    for (const [key, expected] of Object.entries(input.expected ?? {})) {
      const current = store.get(key)?.revision ?? null
      if (current !== expected) throw new Error(`revision conflict on ${key}`)
    }
    for (const [key, value] of Object.entries(input.set ?? {})) {
      revisionSeq += 1
      store.set(key, {value: JSON.parse(JSON.stringify(value)), revision: `r${revisionSeq}`})
    }
    for (const key of input.delete ?? []) store.delete(key)
    return `r${revisionSeq}`
  },
  async scan() {
    return {items: [...store.entries()].map(([key, item]) => ({key, value: item.value, revision: item.revision}))}
  }
}

// ---------------- 模拟 B 站接口 ----------------
const fixtures: Record<string, {title: string; desc: string; owner: {name: string}; pic: string; tags: string[]}> = {
  BV1j52jYhEre: {
    title: '银河快递/门尼《抑人》——e人其实也没你想的那么开啦！',
    desc: '分什么ie，不过都是面具罢了！',
    owner: {name: '音乐品鉴官'},
    pic: 'http://i0.hdslb.com/bfs/archive/test-a.jpg',
    tags: ['音乐分享官', '听歌', '门尼', '银河快递']
  },
  BV11Z421N7qE: {
    title: '【动态歌词排版】宝莲 | 野火杀我春在野 哪管日月不照我的天',
    desc: '歌曲：宝莲(我跨四海寻宝莲) - 刘烨溦\n软件：剪映',
    owner: {name: '铃宵天仙配'},
    pic: 'http://i0.hdslb.com/bfs/archive/test-b.jpg',
    tags: ['歌词排版', '刘烨溦', '宝莲']
  }
}

const http = {
  async request(request: {url: string}) {
    const url = new URL(request.url)
    const bvid = url.searchParams.get('bvid') ?? ''
    const fixture = fixtures[bvid]
    if (!fixture) return {status: 404, headers: {}, data: {code: -404, message: 'not found'}}
    if (url.pathname.startsWith('/x/web-interface/view')) {
      return {status: 200, headers: {}, data: {code: 0, data: fixture}}
    }
    if (url.pathname.startsWith('/x/tag/archive/tags')) {
      return {
        status: 200,
        headers: {},
        data: {code: 0, data: fixture.tags.map(tag_name => ({tag_name}))}
      }
    }
    return {status: 404, headers: {}, data: {code: -404}}
  }
}

// ---------------- 模拟播放器事件 ----------------
type Listener = (event: {sequence: number; atMs: number; value: unknown}) => void
const listeners = new Map<string, Set<Listener>>()
let eventSeq = 0
let stateTrack: Track | null = trackA
let stateStatus: PlayerState['status'] = 'playing'

function emit(event: string, value: unknown, atMs: number): void {
  for (const listener of listeners.get(event) ?? []) {
    listener({sequence: ++eventSeq, atMs, value})
  }
}

const player = {
  on(event: string, handler: Listener) {
    const set = listeners.get(event) ?? new Set<Listener>()
    set.add(handler)
    listeners.set(event, set)
    return () => set.delete(handler)
  },
  async getState(): Promise<PlayerState> {
    return {
      track: stateTrack,
      status: stateStatus,
      positionMs: 0,
      durationMs: stateTrack?.durationMs,
      speed: 1,
      volume: 1,
      queueRevision: 'q1',
      mode: 'order'
    } as PlayerState
  }
}

// ---------------- 模拟往年宿主统计接口 ----------------
const coverage = {
  timezone: 'Asia/Shanghai' as const,
  precision: 'day' as const,
  startMs: Date.UTC(2025, 0, 1) - 8 * 3600_000,
  endMs: Date.UTC(2026, 0, 1) - 8 * 3600_000
}
const statistics = {
  async query(input: {startMs: number; endMs: number; dimension: string}) {
    switch (input.dimension) {
      case 'summary':
        return {
          items: [{id: 'summary', plays: 60, durationMs: 3_600_000}],
          coverage
        }
      case 'day':
        return {
          items: [
            {id: '2025-05-01', plays: 25, durationMs: 1_500_000},
            {id: '2025-05-02', plays: 35, durationMs: 2_100_000}
          ],
          coverage
        }
      case 'track':
        return {
          items: [
            {id: 'host:track:1', label: '晴天', plays: 40, durationMs: 2_400_000},
            {id: 'host:track:2', label: '小星星', plays: 20, durationMs: 1_200_000}
          ],
          coverage
        }
      case 'artist':
        return {
          items: [
            {id: 'host:artist:1', label: '周杰伦', plays: 40, durationMs: 2_400_000},
            {id: 'host:artist:2', label: '童声合唱团', plays: 20, durationMs: 1_200_000}
          ],
          coverage
        }
      default:
        return {items: [], coverage}
    }
  }
}

const fakeSdk = {storage, http, player, statistics} as unknown as Sdk

function advance(ms: number): void {
  simulatedNow += ms
}

function emitPosition(ms: number): void {
  advance(ms)
  emit('positionChanged', {positionMs: 0, durationMs: stateTrack?.durationMs}, simulatedNow)
}

const pause = (): void => {
  stateStatus = 'paused'
  emit('stateChanged', {track: stateTrack, status: 'paused', durationMs: stateTrack?.durationMs}, simulatedNow)
}

async function main(): Promise<void> {
  console.log('模拟宿主启动：2026-12-27 23:59:40（Asia/Shanghai），开始播放《抑人》')
  const tracker = startSelfStatsTracker(fakeSdk)
  // 等初始 getState 与第一次识别完成
  await new Promise(resolve => setTimeout(resolve, 10))

  // 播放 40 秒，刚好跨过午夜；有效播放门槛为 min(30s, 221s/2)=30s
  for (let index = 0; index < 8; index += 1) emitPosition(5000)
  pause()
  await new Promise(resolve => setTimeout(resolve, 0))

  // 暂停 10 秒不计时，然后切到《宝莲》播放 35 秒
  advance(10_000)
  stateTrack = trackB
  stateStatus = 'playing'
  emit('trackChanged', trackB, simulatedNow)
  await new Promise(resolve => setTimeout(resolve, 10))
  for (let index = 0; index < 7; index += 1) emitPosition(5000)
  pause()
  await tracker.stop()
  await new Promise(resolve => setTimeout(resolve, 0))

  const storedKeys = [...store.keys()]
  console.log(`\n存储键：${storedKeys.join(', ')}`)
  const bucket = store.get(`${SELF_STATS_PREFIX}2026-12`)?.value as MonthBucket

  check('自建统计存储使用账号分区', observedPartitions.size === 1 && observedPartitions.has('account'), [...observedPartitions].join(','))
  check('跨午夜拆成 2026-12-27 与 2026-12-28 两天', Boolean(bucket.days['2026-12-27']) && Boolean(bucket.days['2026-12-28']))
  check('12-27 累计 20 秒', Math.abs((bucket.days['2026-12-27']?.seconds ?? 0) - 20) < 0.01, `${bucket.days['2026-12-27']?.seconds}s`)
  check('12-28 累计 55 秒（20s + 35s）', Math.abs((bucket.days['2026-12-28']?.seconds ?? 0) - 55) < 0.01, `${bucket.days['2026-12-28']?.seconds}s`)

  const buckets = await loadSelfStatsBuckets(fakeSdk, 2026)
  const raw = buildRawReportFromBuckets(2026, buckets, ['self:artist:周杰伦'])
  if (!raw) throw new Error('自建年报聚合失败')
  const report = deriveReport(raw)
  const trackLabels = report.topTracks.map(item => `${item.label}(${item.plays}次/${Math.round(item.durationMs / 1000)}s)`)

  console.log('\n【今年 · 自建统计】')
  console.log(`总时长：${Math.round(report.totalDurationMs / 1000)} 秒，有效播放：${report.totalPlays} 次`)
  console.log(`歌曲：${trackLabels.join('、')}`)
  console.log(`歌手：${report.topArtists.map(item => `${item.label}(${item.plays}次)`).join('、')}`)
  console.log(`封面：${report.topTracks.map(item => `${item.label}=${item.artworkUrl}`).join(' | ')}`)
  console.log(`月度歌手（12 月）：${report.monthlyArtists[11]?.artist?.label}`)
  console.log(`四季单曲（冬）：${report.seasonTracks.winter?.label}`)

  check('总时长 75 秒', Math.abs(report.totalDurationMs - 75_000) < 100, `${report.totalDurationMs}ms`)
  check('总有效播放 2 次（各 1 次，不是每秒都算）', report.totalPlays === 2, String(report.totalPlays))
  check('年度歌曲带封面且 http 已转 https', report.topTracks.every(item => Boolean(item.artworkUrl?.startsWith('https://'))))
  check('歌手由标题/简介识别为 银河快递 / 门尼 与 刘烨溦', report.topArtists.some(item => item.label === '银河快递 / 门尼') && report.topArtists.some(item => item.label === '刘烨溦'))
  check('月度歌手按当月时长取第一', report.monthlyArtists[11]?.artist?.label === '银河快递 / 门尼')

  console.log('\n【往年 · 宿主同步统计】')
  const hostRaw = await loadYearReport(fakeSdk, 2025)
  const hostReport = deriveReport(hostRaw)
  console.log(`年份：${hostReport.year}，歌曲第一名：${hostReport.topTracks[0]?.label}，歌手第一名：${hostReport.topArtists[0]?.label}`)
  check('往年使用宿主 statistics.query 数据', hostReport.year === 2025 && hostReport.topTracks[0]?.label === '晴天')
  check('往年宿主数据没有封面时不会报错', hostReport.topTracks[0]?.artworkUrl === undefined)

  const failed = checks.filter(item => !item.pass)
  console.log(`\n结果：${checks.length - failed.length}/${checks.length} 项通过`)
  if (failed.length > 0) process.exitCode = 1
}

try {
  await main()
} finally {
  Date.now = realNow
}
