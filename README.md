# 年度听歌报告 · BiliMusic 插件

像网易云音乐、QQ 音乐年度报告一样，用数据回顾你在 BiliMusic 这一年的听歌足迹。

## 功能

打开方式：探索/搜索页的「年度听歌报告」入口卡片、应用内命令面板、播放器工具栏或插件工具中的「查看年度听歌报告」。

共 16 屏，按 **年度 → 月度 → 季度（四季）** 的时间尺度展开，最后附“本机启用以来”自建统计快照：

- **第一章 年度总览**：全年播放次数、总听歌时长、有听歌的天数、平均每天陪伴时长与年度听歌人格
- **第二章 年度单曲**：Top 5 排行与播放占比；封面通过宿主 `view.resolveArtwork` 显示（失败时回退渐变封面），四季单曲封面同步支持
- **第三章 年度歌手**：Top 5 排行与播放占比
- **第四章 最爱歌手 TOP 10**：彩色竖排卡墙，带与上一年度的排名变化标记（▲ / ▼ / NEW）
- **第五章 年度听歌日历**：全年热力图、有听歌的天数与最投入的一天
- **第六章 高光时刻**：最长连续听歌天数、最活跃月份等
- **第七章 月度最爱歌手**：12 个月时间线，展示每月时长最高的歌手与“N 个月都爱听”总结
- **第八章 月度听歌节奏**：12 个月柱状图，附最活跃月份与平均每月时长
- **第九～十二章 四季单曲**：春 / 夏 / 秋 / 冬四张场景化整屏页（春季花树与蝴蝶、夏季右侧大树与草地、秋季枫树与落叶、冬季松树雪人，文字都放在左侧天空）
- **第十三章 四季听歌占比**：按四季时长占比绘制的拼图页；每季小字根据该季听歌结构动态推导（曲库广度、单曲集中度、歌手集中度）
- **附录 · 本机启用以来**：单独展示插件本机自建记录（不参与年度宿主统计，避免两套数据互相替换）
- **第十五章 分享长图**：在页面内绘制 1080×1440 PNG，可保存到本地或复制到剪贴板
- 支持切换年份、上下滑动 / 键盘方向键翻页、恢复上次浏览位置、深色 / 浅色主题

## 数据来源与口径

采用双轨统计：

- **年度主报告（所有年份）**：始终使用宿主同步的统计，通过 `sdk.statistics.query()` 读取（`summary / day / track / artist`），需要 `statistics.read`；保证全年数字连续、不因安装插件变成“启用后才开始统计”。
- **本机自建统计**：单独展示在“附录 · 本机启用以来”，数据存在插件**当前应用账号分区**（`partition: 'account'`）的 `selfstats:v1:YYYY-MM` 月度桶中，同一设备切换账号不会互串；不参与年度宿主统计。
- 当前年份的宿主曲目名/封面会尝试用自建识别结果补全：如果宿主只拿到视频标题，会用标题规则清洗出歌名。

### 自建统计采集规则

- 监听 `player.trackChanged`、`stateChanged`、`positionChanged`，只在 `playing` 状态累计真实聆听时间；暂停不计时，跨午夜按上海时区拆分。
- 有效播放门槛与宿主一致：`min(30 秒, 曲目时长 / 2)`；暂停恢复不重复计次。
- 通过 `Track.source.videoId` 取得 BV 号，在用户授权 `http.request` 后调用 `api.bilibili.com` 的 `view` 与 `tags` 接口，再按“标题《歌名》→ 简介歌曲行 → 标签验证”的顺序解析歌名与歌手，并把视频标题和 UP 主单独保存；识别失败时先用视频标题即时解析兜底。
- 封面显示使用宿主授权引用：逻辑端 `sdk.views.referenceArtwork({url})`，页面端 `view.resolveArtwork(ref)` 并在卸载时 `view.releaseArtwork(url)`；`http.request` 范围额外声明 `i0/i1/i2.hdslb.com` 的 `/bfs/` GET。
- 识别不到歌手时保存为空并进入“未匹配歌手”统计，不冒充歌手；年度歌手页会提示其占全年时长的比例。
- 需要权限：`player.read`、`views.contribute`（探索/搜索页入口卡片）、`http.request`（`api.bilibili.com` 的 view/tags，以及 `i0/i1/i2.hdslb.com/bfs/` 的封面 GET）。
- 局限：只能记录插件启用之后的播放；自建统计仅保存在本机当前账号分区，不做跨设备同步；识别依赖 B 站公开接口，标题/简介/标签不规范时可能识别失败或需要人工修正。

### 宿主统计口径（往年记录）

- 统计按 BiliMusic 当前登录账号、账户日历 `Asia/Shanghai`、按日聚合。
- 旧统计未记录播放次数时 `plays` 为 `null`，页面会自动改用收听时长排序与展示。
- 宿主统计接口不提供歌曲流派 / 曲风字段，四季占比页的小字不是固定的“春/夏/秋/冬”文案，也不是真实曲风分类，而是依据当季歌手数、曲目数、单曲与歌手集中度动态推导的听歌口味标签。
- 部分月份缺少逐日明细时，曲目 / 歌手排行会提示不可用，但总览与日历仍可查看。
- `artist:unknown` 表示宿主没有匹配到歌手信息（可能是元数据匹配失败，不一定真的没有歌手）。插件不会把它当作歌手参排，而会在年度歌手页单独提示其占全年时长的比例。
- 分享长图默认保存为 `BiliMusic-年度听歌报告-<年份>.png`；复制图片需要可选的 `clipboard.write` 权限，未授权时不影响其他功能。

## 平台支持

清单声明平台：`windows`、`macos`、`linux`、`ios`、`android`、`car`（车机）、`harmony`（鸿蒙）。界面使用响应式 WebView，适配竖屏手机与横屏桌面/车机；`files.write` 与 `clipboard.write` 为可选权限，在不支持的平台会自动提示改用截屏或其它可用方式，而不是报错。

## 本地预览（不需要客户端）

```sh
bun install
bun run preview
# 浏览器打开 http://127.0.0.1:5173/preview/
```

预览入口使用 `preview/` 下的独立页面和 `devPreview.ts` 模拟宿主，带完整交互与模拟数据（页面会明确标注“浏览器预览模式”）；分享长图会走浏览器下载，复制图片走浏览器剪贴板。修改 `src/views/report/` 下的代码会热更新。

> 预览使用模拟数据。要读取真实听歌统计，需要把 `.bmplugin` 安装到 BiliMusic 中运行；正式客户端只接受已签名目录/包，未签名的本地包需要通过官方开发宿主或市场上架流程验证。

## 开发与构建

```sh
bun install
bun run preview    # 浏览器本地预览
bun run mock       # 模拟宿主：跑通自建播放统计与往年宿主回退
bun run typecheck  # svelte-check + tsc
bun test           # 单元测试
bun run build      # 生成 dist/plugin/production/lgcjhjd.annual-report-0.1.1.bmplugin
```

预览相关文件：`preview/index.html`、`preview/main.ts`、`vite.preview.config.js`、`src/views/report/devPreview.ts`（仅预览入口引用，不会打进生产包）。

主要目录：

```
bmplugin.config.ts                 清单、权限、命令与市场信息
src/main.ts                        后端入口：自建统计/宿主统计分流、文件导出、剪贴板
src/selfstats/parse.ts             B 站标题/简介歌曲与歌手解析
src/selfstats/model.ts             自建统计月度桶、跨天拆分与报告聚合
src/selfstats/tracker.ts           播放监听、有效播放判定、本地存储与 B 站识别
src/commands/open-report.ts        打开报告页面的命令
src/report/stats.ts                按年读取四类统计并分页
src/report/derive.ts               纯函数：聚合、排行、连续天数、人格推导
src/views/report/App.svelte        年度报告页面（Svelte 5）
src/views/report/lib/shareCard.ts  Canvas 分享长图绘制
scripts/mock-host.ts               本地模拟宿主：播放事件/存储/B站接口/往年回退验证
tests/                             数据推导、自建统计与打包清单测试
```

## 发布前清单

1. 插件 ID 已设为 `lgcjhjd.annual-report`，仓库已指向 `https://github.com/LGCJHJD/annual-report`。
2. 市场图标已就绪；截图可继续补充到 `marketplace/screenshots/`。
3. 在真实 BiliMusic 开发宿主中验证新增权限与自建统计。
4. 推送源码、创建 `plugin-lgcjhjd.annual-report-v0.1.1` 标签与 GitHub Release 后运行发布命令投稿。

## License

[MIT](./LICENSE) © 2026 LGCJHJD
