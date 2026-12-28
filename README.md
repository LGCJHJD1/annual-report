# 年度听歌报告 · BiliMusic 插件

像网易云音乐、QQ 音乐年度报告一样，用数据回顾你在 BiliMusic 这一年的听歌足迹。

## 功能

打开方式：探索/搜索页的「年度听歌报告」入口卡片、应用内命令面板、播放器工具栏或插件工具中的「查看年度听歌报告」。

共 16 屏，按 **年度 → 月度 → 季度（四季）** 的时间尺度展开：

- **封面**
- **第一章 年度总览**：全年播放次数、总听歌时长、有听歌的天数、平均每天陪伴时长与年度听歌人格
- **第二章 年度单曲**：Top 5 排行与播放占比；封面通过宿主 `view.resolveArtwork` 显示（失败时回退渐变封面），合集视频显示章节歌名提示
- **第三章 年度歌手**：Top 5 排行与播放占比
- **第四章 最爱歌手 TOP 10**：彩色竖排卡墙，带与上一年度的排名变化标记（▲ / ▼ / NEW）
- **第五章 下载榜**：按当前设备下载库中已下载歌曲数汇总歌手排行（展示歌曲数与曲目总时长，不代表历史下载次数）
- **第六章 年度听歌日历**：全年热力图、有听歌的天数与最投入的一天
- **第七章 高光时刻**：最长连续听歌天数、最活跃月份等
- **第八章 月度最爱歌手**：12 个月时间线，展示每月时长最高的歌手与“N 个月都爱听”总结
- **第九章 月度听歌节奏**：12 个月柱状图，附最活跃月份与平均每月时长
- **第十～十三章 四季单曲**：春 / 夏 / 秋 / 冬四张场景化整屏页
- **第十四章 四季听歌占比**：按四季时长占比绘制的拼图页；每季小字根据该季听歌结构动态推导
- **第十五章 分享长图**：在页面内绘制 1080×1440 PNG，可保存到本地或复制到剪贴板

其他交互：

- 顶栏全屏按钮（标准 Fullscreen API，旧 WebView 使用 `webkit` 前缀；失败时提示使用系统全屏/横屏）
- 支持切换年份、上下滑动 / 键盘方向键翻页、恢复上次浏览位置、深色 / 浅色主题
- 无数据年份空状态提供上一页 / 下一页年份按钮

## 数据来源与口径

### 年度主报告

- 始终使用宿主同步统计，通过 `sdk.statistics.query()` 读取（`summary / day / track / artist`），需要 `statistics.read`。
- 统计按 BiliMusic 当前登录账号、账户日历 `Asia/Shanghai`、按日聚合。
- 旧统计未记录播放次数时 `plays` 为 `null`，页面会自动改用收听时长排序与展示。
- 宿主统计接口不提供歌曲流派 / 曲风字段，四季占比页的小字是依据当季歌手数、曲目数、单曲与歌手集中度动态推导的口味标签。
- 部分月份缺少逐日明细时，曲目 / 歌手排行会提示不可用，但总览与日历仍可查看。
- `artist:unknown` 表示宿主没有匹配到歌手信息；插件不会把它当作歌手参排，而会在年度歌手页单独提示其占全年时长的比例。
- 宿主歌手榜为空或大部分播放未匹配时，插件会用宿主 `track` 行的播放次数/时长 + 标题规则 + 本地识别元数据重建歌手榜。

### 本地元数据识别缓存

自建系统现在只做**标题清洗、歌手识别、封面补全、合集章节识别与元数据缓存**，不再记录播放时长或播放次数（手机后台/锁屏时插件运行时会被挂起，自建计时不可靠）。

- 数据存在插件**当前应用账号分区**（`partition: 'account'`）的 `selfstats:v1:YYYY-MM` 月度桶中，同一设备切换账号不会互串。
- 通过 `Track.source.videoId` 取得 BV 号，在用户授权 `http.request` 后调用 `api.bilibili.com` 的 `view`、`tags` 与 `player/v2` 接口，再按“标题《歌名》→ 简介歌曲行 → 标签验证”的顺序解析歌名与歌手。
- 识别不到歌手时保留为空并进入“未匹配歌手”统计，不冒充歌手；识别依赖 B 站公开接口，标题/简介/标签不规范时可能识别失败。

### 合集章节

- 播放带多章节的视频时读取 `view_points`，保存章节歌名列表；年度单曲卡显示「合集章节：…等 N 首」，排行标注「合集 N 首」。
- **只记录章节歌名，不把播放次数/时长拆给各章节**（宿主统计没有章节维度）。
- 已听过的旧视频需要重新播放一次才会缓存章节。

### 下载榜

- 需要权限 `downloads.read`。
- 后端调用 `sdk.downloads.list({status: 'completed'})` 分页读取当前下载库，过滤 `removed` / 无 track，按 `track.artist` 分组：
  - `songs` = 该歌手已下载歌曲数（排序依据）；
  - `durationMs` = 这些已下载歌曲的 `track.durationMs` 之和（曲目完整时长，不是播放时长）。
- 只代表**当前设备当前下载库**，不是历史累计下载次数；下载库没有年份字段，不随年份切换；无歌手归入「未知歌手」。

### 封面与分享

- 声明了 `i0/i1/i2.hdslb.com/bfs/` 最小 GET 权限；
- 逻辑端 `sdk.views.referenceArtwork({url})`，页面端 `view.resolveArtwork(ref)`，卸载时 `view.releaseArtwork(url)`，失败回退渐变封面；
- 往年宿主统计本身没有封面字段，通常只剩渐变封面；
- 分享长图默认保存为 `BiliMusic-年度听歌报告-<年份>.png`；复制图片需要可选的 `clipboard.write` 权限，未授权时不影响其他功能。

## 权限

| 权限 | 用途 |
|---|---|
| `views.open` | 打开报告页面 |
| `views.contribute` | 探索/搜索页入口卡片 |
| `statistics.read` | 读取宿主年度统计 |
| `downloads.read` | 读取当前下载库生成下载榜 |
| `player.read` | 识别当前曲目元数据 |
| `files.write`（可选） | 保存分享长图 |
| `clipboard.write`（可选） | 复制分享长图 |
| `http.request` | 仅 GET：`api.bilibili.com` 的 `/x/web-interface/view`、`/x/tag/archive/tags`、`/x/player/v2`，以及 `i0/i1/i2.hdslb.com` 的 `/bfs/` |

## 平台支持

清单声明平台：`windows`、`macos`、`linux`、`ios`、`android`、`car`（车机）、`harmony`（鸿蒙）。界面使用响应式 WebView，适配竖屏手机与横屏桌面/车机；`files.write` 与 `clipboard.write` 为可选权限，在不支持的平台会自动提示改用截屏或其它可用方式，而不是报错。车机旧 WebView 已补 `Array.prototype.flatMap` polyfill。

## 本地预览（不需要客户端）

```sh
bun install
bun run preview
# 浏览器打开 http://127.0.0.1:5173/preview/
```

预览入口使用 `preview/` 下的独立页面和 `devPreview.ts` 模拟宿主，带完整交互与模拟数据（页面会明确标注“浏览器预览模式”）；分享长图会走浏览器下载，复制图片走浏览器剪贴板。修改 `src/views/report/` 下的代码会热更新。预览里下载榜是演示数据，不是真实文件扫描。

> 预览使用模拟数据。要读取真实听歌统计，需要把 `.bmplugin` 安装到 BiliMusic 中运行；正式客户端只接受已签名目录/包，未签名的本地包需要通过官方开发宿主或市场上架流程验证。

## 开发与构建

```sh
bun install
bun run preview    # 浏览器本地预览
bun run mock       # 模拟宿主：元数据识别缓存与宿主统计回退
bun run typecheck  # svelte-check + tsc
bun run test       # 单元测试（含生产打包清单校验）
bun run build      # 生成 dist/plugin/production/lgcjhjd.annual-report-0.1.2.bmplugin
```

预览相关文件：`preview/index.html`、`preview/main.ts`、`vite.preview.config.js`、`src/views/report/devPreview.ts`（仅预览入口引用，不会打进生产包）。

主要目录：

```
bmplugin.config.ts                 清单、权限、命令与市场信息
src/main.ts                        后端入口：宿主统计读取、元数据补全、下载榜、文件导出、剪贴板
src/selfstats/parse.ts             B 站标题/简介歌曲与歌手解析
src/selfstats/model.ts             元数据月度桶、旧记录规范化与报告聚合辅助
src/selfstats/tracker.ts           曲目监听、元数据识别缓存与章节读取
src/commands/open-report.ts        打开报告页面的命令
src/report/stats.ts                按年读取四类统计并分页
src/report/derive.ts               纯函数：聚合、排行、连续天数、人格推导
src/views/report/App.svelte        年度报告页面（Svelte 5，16 屏）
src/views/report/SeasonSlide.svelte 四季场景页
src/views/report/Cover.svelte      宿主封面引用解析与渐变回退
src/views/report/lib/shareCard.ts  Canvas 分享长图绘制
scripts/mock-host.ts               本地模拟宿主：元数据识别/存储/章节/往年回退验证
tests/                             数据推导、自建统计与打包清单测试
```

## 发布前清单

1. 插件 ID 为 `lgcjhjd.annual-report`，源码仓库为 `https://github.com/LGCJHJD1/annual-report`。
2. 确认 `package.json` 与 `bmplugin.config.ts` 版本为 `0.1.2`，运行 `bun run typecheck && bun run test && bun run build`。
3. 市场图标与截图位于 `marketplace/`；0.1.2 截图需包含下载榜。
4. 在 GitHub 网页手动上传 `lgcjhjd.annual-report-0.1.2.bmplugin` 到 Release，标签 `plugin-lgcjhjd.annual-report-v0.1.2`。
5. 在 GitHub 网页手动更新 `licpp/BiliMusic-Plugins` 的 `plugins/packages/lgcjhjd.annual-report/plugin.json` 并提交更新 PR。

## License

[MIT](./LICENSE) © 2026 LGCJHJD
