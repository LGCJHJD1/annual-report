/**
 * 本地模拟宿主：不启动 BiliMusic，也能验证元数据识别缓存与宿主统计读取。
 *
 * 当前自建系统只做标题/歌手/封面/合集章节识别，不再记录播放时长或次数；
 * 年度报告始终读取宿主 statistics.query。本脚本同时验证：
 * 1. 识别结果写入账号分区月度桶；
 * 2. 只缓存元数据，不产生时长/次数；
 * 3. 合集章节能从 player/v2 缓存；
 * 4. 往年宿主统计读取正常。
 *
 * 运行：bun run mock
 */
import type {PlayerState, Sdk, Track} from '@bilimusic/plugin-sdk'
import {deriveReport} from '../src/report/derive.ts'
import {loadYearReport} from '../src/report/stats.ts'
import {buildMetaLookup, SELF_STATS_PREFIX, type MonthBucket} from '../src/selfstats/model.ts'
import {loadSelfStatsBuckets, startSelfStatsTracker} from '../src/selfstats/tracker.ts'

const realNow = Date.now
const simulatedNow = Date.UTC(2026, 11, 27, 15, 59, 40) // 2026-12-27 23:59:40 Asia/Shanghai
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
type Fixture = {
  title: string
  desc: string
  owner: {name: string}
  pic: string
  cid: number
  tags: string[]
  chapters: {from: number; to: number; content: string}[]
}

const fixtures: Record<string, Fixture> = {
  BV1j52jYhEre: {
    title: '银河快递/门尼《抑人》——e人其实也没你想的那么开啦！',
    desc: '分什么ie，不过都是面具罢了！',
    owner: {name: '音乐品鉴官'},
    pic: 'http://i0.hdslb.com/bfs/archive/test-a.jpg',
    cid: 1001,
    tags: ['音乐分享官', '听歌', '门尼', '银河快递'],
    chapters: [
      {from: 0, to: 60_000, content: 'Good Time'},
      {from: 60_000, to: 120_000, content: 'Payphone'}
    ]
  },
  BV11Z421N7qE: {
    title: '【动态歌词排版】宝莲 | 野火杀我春在野 哪管日月不照我的天',
    desc: '歌曲：宝莲(我跨四海寻宝莲) - 刘烨溦\n软件：剪映',
    owner: {name: '铃宵天仙配'},
    pic: 'http://i0.hdslb.com/bfs/archive/test-b.jpg',
    cid: 1002,
    tags: ['歌词排版', '刘烨溦', '宝莲'],
    chapters: []
  }
}

const http = {
  async request(request: {url: string}) {
    const url = new URL(request.url)
    const bvid = url.searchParams.get('bvid') ?? ''
    const fixture = fixtures[bvid]
    if (!fixture) return {status: 404, headers: {}, data: {code: -404, message: 'not found'}}
    if (url.pathname.startsWith('/x/web-interface/view')) {
      return {
        status: 200,
        headers: {},
        data: {
          code: 0,
          data: {
            title: fixture.title,
            desc: fixture.desc,
            owner: fixture.owner,
            pic: fixture.pic,
            cid: fixture.cid
          }
        }
      }
    }
    if (url.pathname.startsWith('/x/tag/archive/tags')) {
      return {
        status: 200,
        headers: {},
        data: {code: 0, data: fixture.tags.map(tag_name => ({tag_name}))}
      }
    }
    if (url.pathname.startsWith('/x/player/v2')) {
      return {
        status: 200,
        headers: {},
        data: {code: 0, data: {view_points: fixture.chapters}}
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

// ---------------- 模拟宿主统计接口 ----------------
const coverage = {
  timezone: 'Asia/Shanghai' as const,
  precision: 'day' as const,
  startMs: Date.UTC(2025, 0, 1) - 8 * 3600_000,
  endMs: Date.UTC(2026, 0, 1) - 8 * 3600_000
}
const statistics = {
  async query(input: {startMs: number; endMs: number; dimension: string}) {
    const in2025 = input.startMs >= coverage.startMs && input.endMs <= coverage.endMs
    const dayItems = in2025
      ? [
          {id: '2025-05-01', plays: 25, durationMs: 1_500_000},
          {id: '2025-05-02', plays: 35, durationMs: 2_100_000}
        ]
      : []
    const trackItems = in2025
      ? [
          {id: 'host:track:1', label: '晴天', plays: 40, durationMs: 2_400_000},
          {id: 'host:track:2', label: '小星星', plays: 20, durationMs: 1_200_000}
        ]
      : []
    const artistItems = in2025
      ? [
          {id: 'host:artist:1', label: '周杰伦', plays: 40, durationMs: 2_400_000},
          {id: 'host:artist:2', label: '童声合唱团', plays: 20, durationMs: 1_200_000}
        ]
      : []
    switch (input.dimension) {
      case 'summary':
        return {items: in2025 ? [{id: 'summary', plays: 60, durationMs: 3_600_000}] : [], coverage}
      case 'day':
        return {items: dayItems, coverage}
      case 'track':
        return {items: trackItems, coverage}
      case 'artist':
        return {items: artistItems, coverage}
      default:
        return {items: [], coverage}
    }
  }
}

const fakeSdk = {storage, http, player, statistics} as unknown as Sdk

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function main(): Promise<void> {
  console.log('模拟宿主启动：元数据识别缓存链路（不记录播放时长/次数）')
  const tracker = startSelfStatsTracker(fakeSdk)
  await wait(30)

  // 切到第二首，等待识别完成
  stateTrack = trackB
  stateStatus = 'playing'
  emit('trackChanged', trackB, simulatedNow)
  await wait(30)

  await tracker.stop()
  await wait(0)

  const storedKeys = [...store.keys()]
  console.log(`\n存储键：${storedKeys.join(', ')}`)
  const bucket = store.get(`${SELF_STATS_PREFIX}2026-12`)?.value as MonthBucket | undefined
  if (!bucket) throw new Error('未生成 2026-12 月度元数据桶')

  check('自建统计存储使用账号分区', observedPartitions.size === 1 && observedPartitions.has('account'), [...observedPartitions].join(','))
  check('元数据桶包含两首已识别曲目', Object.keys(bucket.tracks).length === 2, Object.keys(bucket.tracks).join(', '))
  check('不再记录播放天数/秒数', Object.keys(bucket.days).length === 0 && Object.values(bucket.tracks).every(item => item.seconds === 0 && item.plays === 0))

  const metaA = Object.values(bucket.tracks).find(item => item.videoTitle?.includes('抑人'))
  const metaB = Object.values(bucket.tracks).find(item => item.videoTitle?.includes('宝莲'))
  check('《抑人》歌名解析正确', metaA?.song === '抑人', String(metaA?.song))
  check('《抑人》歌手解析正确', metaA?.artist === '银河快递 / 门尼', String(metaA?.artist))
  check('《抑人》封面 http 转 https', Boolean(metaA?.coverUrl?.startsWith('https://')), String(metaA?.coverUrl))
  check('《抑人》缓存合集章节', metaA?.chapters?.length === 2, String(metaA?.chapters?.length))
  check('《宝莲》歌名解析正确', metaB?.song === '宝莲', String(metaB?.song))
  check('《宝莲》歌手解析正确', metaB?.artist === '刘烨溦', String(metaB?.artist))
  check('曲目时长仍保留', metaA?.durationMs === 221_000 && metaB?.durationMs === 172_000)

  const buckets = await loadSelfStatsBuckets(fakeSdk, 2026)
  const lookup = buildMetaLookup(buckets)
  check('宿主曲目可通过元数据 lookup 清洗', lookup.get('抑人')?.artist === '银河快递 / 门尼')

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
