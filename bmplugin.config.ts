import {defineBmpluginConfig} from '@bilimusic/vite-bmplugin/config'

export default defineBmpluginConfig({
  manifest: {
    id: 'lgcjhjd.annual-report',
    minAppVersion: '0.6.0',
    platforms: ['windows', 'macos', 'linux', 'ios', 'android', 'car', 'harmony'],
    permissions: [
      'views.open',
      'views.contribute',
      'statistics.read',
      'player.read',
      {name: 'files.write', required: false},
      {name: 'clipboard.write', required: false},
      {
        name: 'http.request',
        scope: {
          allow: [
            {methods: ['GET'], origin: 'https://api.bilibili.com', pathPrefix: '/x/web-interface/view'},
            {methods: ['GET'], origin: 'https://api.bilibili.com', pathPrefix: '/x/tag/archive/tags'},
            {methods: ['GET'], origin: 'https://i0.hdslb.com', pathPrefix: '/bfs/'},
            {methods: ['GET'], origin: 'https://i1.hdslb.com', pathPrefix: '/bfs/'},
            {methods: ['GET'], origin: 'https://i2.hdslb.com', pathPrefix: '/bfs/'}
          ]
        }
      }
    ],
    contributes: {
      commands: [
        {
          id: 'open-report',
          title: '查看年度听歌报告',
          description: '回顾这一年的听歌足迹',
          placements: ['commandPalette', 'player.toolbar', 'plugin.tools']
        }
      ],
      slots: [
        {
          id: 'annual-report-entry',
          placement: 'explore.cards',
          template: 'card',
          title: '年度听歌报告',
          command: 'open-report'
        }
      ]
    }
  },
  marketplace: {
    name: '年度听歌报告',
    description: '像网易云、QQ 音乐年度报告一样，用数据回顾你这一年在 BiliMusic 的听歌足迹：年度歌单、最爱歌手、听歌日历、高光时刻，还能生成分享长图。',
    category: 'tool',
    keywords: ['年度报告', '听歌统计', '年度总结', '分享']
  },
  publish: {
    registryRepo: 'licpp/BiliMusic-Plugins',
    releaseRepo: 'LGCJHJD/annual-report',
    changelog: [
      '年度主报告统一使用宿主统计，保证全年数字连续；本机自建统计独立展示在附录“本机启用以来”。',
      '封面改用宿主 referenceArtwork/resolveArtwork 授权引用并声明最小图片域名范围，修复客户端不显示封面问题。',
      '用视频标题规则清洗宿主未匹配的曲目名，识别失败时即时从标题兜底解析。',
      '关闭 Vite modulepreload polyfill 减少扫描误报；为车机旧 WebView 补齐 flatMap；存储配额不足时停止重试。',
      '在探索/搜索页新增「年度听歌报告」入口卡片，并补充插件工具入口。'
    ]
  }
})
