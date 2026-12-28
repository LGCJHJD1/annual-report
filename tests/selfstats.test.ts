import {describe, expect, it} from 'vitest'
import {parseBilibiliSong} from '../src/selfstats/parse.ts'
import {
  applyPendingToBucket,
  applyRecognition,
  buildRawReportFromBuckets,
  buildSelfSnapshot,
  emptyBucket,
  initialTrackMeta,
  splitByShanghaiDay
} from '../src/selfstats/model.ts'

describe('self-built playback statistics', () => {
  it('parses song and artists from video title', () => {
    const parsed = parseBilibiliSong({
      title: '银河快递/门尼《抑人》——e人其实也没你想的那么开啦！',
      desc: '分什么ie，不过都是面具罢了！',
      uploader: '音乐品鉴官',
      tags: ['门尼', '银河快递', '听歌']
    })
    expect(parsed.song).toBe('抑人')
    expect(parsed.artists).toEqual(['银河快递', '门尼'])
    expect(parsed.parsedBy).toBe('title')
  })

  it('parses song and artist from description fallback', () => {
    const parsed = parseBilibiliSong({
      title: '【动态歌词排版】宝莲 | 野火杀我春在野 哪管日月不照我的天',
      desc: '歌曲：宝莲(我跨四海寻宝莲) - 刘烨溦\n软件：剪映',
      uploader: '铃宵天仙配',
      tags: ['宝莲', '刘烨溦']
    })
    expect(parsed.song).toBe('宝莲')
    expect(parsed.songAlias).toBe('我跨四海寻宝莲')
    expect(parsed.artists).toEqual(['刘烨溦'])
    expect(parsed.parsedBy).toBe('desc')
  })

  it('parses bracket artist and pipe-separated song from title without description', () => {
    const parsed = parseBilibiliSong({
      title: '【洛天依ACE】日语初原创 | 若能成为梅雨的话/雨になれるなら',
      desc: '',
      uploader: '舒三妈Susam',
      tags: ['洛天依', '洛天依ACE', '原创音乐', '舒三妈']
    })
    expect(parsed.song).toBe('若能成为梅雨的话/雨になれるなら')
    expect(parsed.artists).toEqual(['洛天依ACE'])
    expect(parsed.parsedBy).toBe('title-bracket')
  })

  it('does not treat layout/format brackets as an artist without description', () => {
    const parsed = parseBilibiliSong({
      title: '【动态歌词排版】宝莲 | 野火杀我春在野 哪管日月不照我的天 | 燃向硬核古风唢呐反抗命运适合个人向',
      desc: '',
      uploader: '铃宵天仙配',
      tags: ['动态歌词排版', '刘烨溦', '宝莲']
    })
    expect(parsed.song).toBe('宝莲')
    expect(parsed.artists).toEqual([])
    expect(parsed.parsedBy).toBe('title-bracket')
  })

  it('attributes cover songs to cover singer instead of original artist', () => {
    const titleCover = parseBilibiliSong({
      title: '《晴天》翻唱：小明',
      desc: '',
      uploader: '小明',
      tags: []
    })
    expect(titleCover.song).toBe('晴天')
    expect(titleCover.artists).toEqual(['小明'])

    const descCover = parseBilibiliSong({
      title: '【翻唱】晴天',
      desc: '《晴天》\n原唱：周杰伦\n翻唱：小明',
      uploader: '小明',
      tags: ['翻唱', '晴天']
    })
    expect(descCover.song).toBe('晴天')
    expect(descCover.artists).toEqual(['小明'])

    const labeledCover = parseBilibiliSong({
      title: '【翻唱】晴天',
      desc: '曲名：晴天\n原唱：周杰伦\n翻唱：小明',
      uploader: '小明',
      tags: ['翻唱', '晴天']
    })
    expect(labeledCover.song).toBe('晴天')
    expect(labeledCover.artists).toEqual(['小明'])

    const dashedCover = parseBilibiliSong({
      title: '【翻唱】小明 - 晴天',
      desc: '',
      uploader: '小明',
      tags: []
    })
    expect(dashedCover.song).toBe('晴天')
    expect(dashedCover.artists).toEqual(['小明'])
  })

  it('splits feat. vocalist from song title and adds to artists', () => {
    const parsed = parseBilibiliSong({
      title: '【本家投稿】東京真中 -  ブレインロット feat. 重音テト',
      desc: 'CREDITS\nMusic, Lyrics, Arrangement, MIX & Mastering Engineer: 東京真中\nVocal: 重音テトSV',
      uploader: '東京真中official',
      tags: ['VOCALOID', '術曲', 'ブレインロット', 'ボカロ', 'teto']
    })
    expect(parsed.song).toBe('ブレインロット')
    expect(parsed.artists).toEqual(['東京真中', '重音テト'])
    expect(parsed.parsedBy).toBe('title-dash')
  })

  it('strips 4K/FPS/color remaster suffix from title without description credits', () => {
    const parsed = parseBilibiliSong({
      title: '【4K120FPS】miku miku oo ee oo 但 4K 120FPS 颜色正确#39C5BB',
      desc: 'https://twitter.com/i/status/1697029186777706544\n就是，自己做的一个Extended\n然后调整颜色加超分辨率补帧\n嗯\n练手二创',
      uploader: '无穷仙人-official',
      tags: ['可爱', '初音ミク', 'Miku', '120FPS', '记录']
    })
    expect(parsed.song).toBe('miku miku oo ee oo')
  })

  it('keeps remix version in song title and credits original artist plus remixer', () => {
    const parsed = parseBilibiliSong({
      title: '【Remix】INFiNiTE ENERZY -Overdoze- (Haocore Mix)',
      desc: '曲名:INFiNiTE ENERZY -Overdoze- (Haocore Mix)\n原曲：INFiNiTE ENERZY -Overdoze-\n原曲曲师:Reku Mochizuki (@RekuMochizuki  )\nRemix:Daily天利\n完成时间：2023年3月22日',
      uploader: 'Daily天利',
      tags: ['REMIX', 'Haocore', '萌新', 'Reku Mochizuki']
    })
    expect(parsed.song).toBe('INFiNiTE ENERZY -Overdoze- (Haocore Mix)')
    expect(parsed.artists).toEqual(['Reku Mochizuki', 'Daily天利'])
    expect(parsed.parsedBy).toBe('desc-labeled')
  })

  it('parses song slash artist title without confusing album title in description', () => {
    const parsed = parseBilibiliSong({
      title: 'INFiNiTE ENERZY -Overdoze- / Reku Mochizuki',
      desc: 'from Reku Mochizuki 1st Album《Rextra》\n\nFeatured in BEAT AIMER! / Bleap / ChainBeeT',
      uploader: 'RekuMochizuki',
      tags: ['电子音乐', '音乐游戏', '电音', '音游', 'Reku Mochizuki', 'Phigros']
    })
    expect(parsed.song).toBe('INFiNiTE ENERZY -Overdoze-')
    expect(parsed.artists).toEqual(['Reku Mochizuki'])
    expect(parsed.parsedBy).toBe('title-slash')
  })

  it('excludes repeated work title and recording-studio prefix from artist extraction', () => {
    const parsed = parseBilibiliSong({
      title: '【我推的孩子｜女王蜂】百万级录音棚听《メフィスト梅菲斯特》TV动画《我推的孩子》片尾曲【Hi-Res】',
      desc: '《メフィスト梅菲斯特》TV动画《我推的孩子》片尾曲\n作词 : アヴちゃん\n作曲 : アヴちゃん\n编曲 : 女王蜂/塚田耕司',
      uploader: 'JLRS-jayfm',
      tags: ['原声', '动画', '片尾曲', '我推的孩子·', '梅菲斯特', '女王蜂']
    })
    expect(parsed.song).toBe('メフィスト梅菲斯特')
    expect(parsed.artists).toEqual(['女王蜂'])
    expect(parsed.parsedBy).toBe('title')
  })

  it('parses song - artist from description line when title is missing', () => {
    const parsed = parseBilibiliSong({
      title: '',
      desc: '[音频可视化] Aegleseeker - Silentroom/Frums [4K60帧+演出还原] 在那道辉光中，我获得了救赎\n接近一周的制作，渲染，ai高清修复重绘...只为极致的视觉享受！',
      uploader: '吾秀的丫批QAQ',
      tags: ['高音质', '音频可视化', '4k', 'Aegleseeker', 'Silentroom', 'Frums']
    })
    expect(parsed.song).toBe('Aegleseeker')
    expect(parsed.artists).toEqual(['Silentroom', 'Frums'])
    expect(parsed.parsedBy).toBe('desc-tags-dash')
  })

  it('strips multiple banner tags and uses video tags to resolve song - artist order', () => {
    const parsed = parseBilibiliSong({
      title: '[音频可视化]  [4K60帧+演出还原] 在那道辉光中，我获得了救赎 Aegleseeker - Silentroom/Frums',
      desc: '接近一周的制作，渲染，ai高清修复重绘...只为极致的视觉享受！',
      uploader: '吾秀的丫批QAQ',
      tags: ['高音质', '音频可视化', '4k', 'Aegleseeker', '拉格兰', '光', '对立', 'arcaea', 'Silentroom', 'Frums']
    })
    expect(parsed.song).toBe('Aegleseeker')
    expect(parsed.artists).toEqual(['Silentroom', 'Frums'])
    expect(parsed.parsedBy).toBe('title-tags-dash')
  })

  it('strips music credit parentheses from dash-formatted title', () => {
    const parsed = parseBilibiliSong({
      title: 'PRIME - ズットキット・プライマリ（音楽：sasakure.UK）',
      desc: 'PRIME／ズットキット・プライマリ　MV\nMusic,Lyric,Arrange : sasakure.UK\nVocal : ノクス（雨宮利助）／リオン（江花かすみ）／ろっ太（五十嵐香織）',
      uploader: 'プロダクション体育館',
      tags: ['原创歌曲', '歌曲', 'MV']
    })
    expect(parsed.song).toBe('ズットキット・プライマリ')
    expect(parsed.artists).toEqual(['PRIME'])
    expect(parsed.parsedBy).toBe('title-dash')
  })

  it('parses original song from description bracket title and 演唱 credit line', () => {
    const parsed = parseBilibiliSong({
      title: '星尘：😡😡😡🤬🤬',
      desc: '我无法逃离这个充满戾气的互联网。\n\n《皈依者狂热》\n演唱：星尘Infinity\n作词/作曲/编曲/调教/混音/母带：MaxXing',
      uploader: 'MaxXSoft',
      tags: ['星尘', '原创音乐', '皈依者狂热']
    })
    expect(parsed.song).toBe('皈依者狂热')
    expect(parsed.artists).toEqual(['星尘Infinity'])
    expect(parsed.parsedBy).toBe('desc-credits')
  })

  it('parses 使用曲子 description line with remix subtitle and middle-dot artists', () => {
    const parsed = parseBilibiliSong({
      title: '【BGA remix】【世 界 和 平】良界remix BGA | GOODWORLD (taqumi Remix)',
      desc: '使用曲子:GOODWORLD (taqumi Remix) - EBIMAYO · taqumi\n娛樂向，出問則刪',
      uploader: '87的Jackycreeper',
      tags: ['GOODWORLD', 'Remix', 'EBIMAYO']
    })
    expect(parsed.song).toBe('GOODWORLD')
    expect(parsed.songAlias).toBe('taqumi Remix')
    expect(parsed.artists).toEqual(['EBIMAYO', 'taqumi'])
    expect(parsed.parsedBy).toBe('desc')
  })

  it('parses BMS/BOF description fields and strips artist profile links', () => {
    const parsed = parseBilibiliSong({
      title: '【BOFXVII】ああああ - ∀【BGA】',
      desc: 'TEAM : Cross System\nTITLE : ∀\nGENRE : Ω\nARTIST : ああああ ( https://soundcloud.com/ricora )\nBGA : わっふゑ',
      uploader: '星亜矢芽',
      tags: ['BOF', 'BGA', 'BMS']
    })
    expect(parsed.song).toBe('∀')
    expect(parsed.artists).toEqual(['ああああ'])
    expect(parsed.parsedBy).toBe('desc-fields')
  })

  it('falls back to bracket-stripped artist - song title format', () => {
    const parsed = parseBilibiliSong({
      title: '【BOFXVII】ああああ - ∀【BGA】',
      desc: '',
      uploader: '星亜矢芽',
      tags: []
    })
    expect(parsed.song).toBe('∀')
    expect(parsed.artists).toEqual(['ああああ'])
    expect(parsed.parsedBy).toBe('title-dash')
  })

  it('splits listening intervals across Shanghai midnight', () => {
    const start = Date.UTC(2026, 2, 1, 15, 30) // 23:30 Asia/Shanghai
    const end = Date.UTC(2026, 2, 1, 16, 30)   // 00:30 next day Asia/Shanghai
    const pieces = splitByShanghaiDay(start, end)
    expect(pieces).toHaveLength(2)
    expect(pieces[0]).toEqual({day: '2026-03-01', ms: 30 * 60_000})
    expect(pieces[1]).toEqual({day: '2026-03-02', ms: 30 * 60_000})
  })

  it('aggregates buckets into report data with song, artist and unmatched share', () => {
    const march = emptyBucket('2026-03')
    const june = emptyBucket('2026-06')

    const firstMeta = applyRecognition(
      initialTrackMeta('bilibili:BV1:0', '银河快递/门尼《抑人》——', '', 221_000),
      parseBilibiliSong({
        title: '银河快递/门尼《抑人》——e人其实也没你想的那么开啦！',
        desc: '',
        uploader: '音乐品鉴官',
        tags: ['银河快递', '门尼']
      }),
      '银河快递/门尼《抑人》——e人其实也没你想的那么开啦！',
      '音乐品鉴官',
      'https://i0.hdslb.com/bfs/archive/test.jpg'
    )
    const secondMeta = applyRecognition(
      initialTrackMeta('bilibili:BV2:0', '【动态歌词排版】宝莲 | 野火杀我春在野', '', 172_000),
      parseBilibiliSong({
        title: '【动态歌词排版】宝莲 | 野火杀我春在野',
        desc: '歌曲：宝莲(我跨四海寻宝莲) - 刘烨溦',
        uploader: '铃宵天仙配',
        tags: ['宝莲', '刘烨溦']
      }),
      '【动态歌词排版】宝莲 | 野火杀我春在野',
      '铃宵天仙配'
    )
    const unknownMeta = initialTrackMeta('bilibili:BV3:0', '未匹配的视频', '', 100_000)

    applyPendingToBucket(march, [
      {day: '2026-03-01', trackKey: 'bilibili:BV1:0', meta: firstMeta, ms: 120_000, plays: 1}
    ])
    applyPendingToBucket(june, [
      {day: '2026-06-01', trackKey: 'bilibili:BV2:0', meta: secondMeta, ms: 60_000, plays: 1},
      {day: '2026-06-01', trackKey: 'bilibili:BV3:0', meta: unknownMeta, ms: 30_000, plays: 0}
    ])

    const report = buildRawReportFromBuckets(2026, [march, june], ['prev-artist'])
    expect(report).not.toBeNull()
    if (!report) return
    expect(report.days).toHaveLength(2)
    expect(report.tracks.map(row => row.label).sort()).toEqual(['未匹配的视频', '宝莲', '抑人'].sort())
    expect(report.tracks.find(row => row.label === '抑人')?.artworkUrl).toBe('https://i0.hdslb.com/bfs/archive/test.jpg')
    expect(report.artists.map(row => row.label).sort()).toEqual(['刘烨溦', '银河快递 / 门尼'].sort())
    expect(report.unmatchedArtist?.durationMs).toBe(30_000)
    expect(report.monthlyArtists?.[2]?.artist?.label).toBe('银河快递 / 门尼')
    expect(report.monthlyArtists?.[5]?.artist?.label).toBe('刘烨溦')
    const spring = report.seasonTracks?.find(item => item.season === 'spring')
    expect(spring?.track?.label).toBe('抑人')
    const summer = report.seasonTracks?.find(item => item.season === 'summer')
    expect(summer?.track?.label).toBe('宝莲')
    expect(report.previousArtistIds).toEqual(['prev-artist'])
    expect(report.warnings.join('')).toContain('自建播放统计')
    const snapshot = buildSelfSnapshot([march, june])
    expect(snapshot?.startDay).toBe('2026-03-01')
    expect(snapshot?.endDay).toBe('2026-06-01')
    expect(snapshot?.totalDurationMs).toBe(210_000)
    expect(snapshot?.totalPlays).toBe(2)
    expect(snapshot?.topArtists[0]?.label).toBe('银河快递 / 门尼')
  })
})
