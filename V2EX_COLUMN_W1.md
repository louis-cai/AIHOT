# V2EX 周更栏目 ·《本周出海新工具 Top 10》

固定栏目，每周一期。不是一次性发布贴。
**第 1 周已完稿，Louis 复制即可发（预计 2 分钟）。**

- 目标节点：`分享创造` → https://www.v2ex.com/new/create
- 发帖格式：Markdown
- 数据来源：本产品自己的公开 feed `https://radar.everythingisok.top/feed.xml`（2026-11-16 抓取，近 7 天 43 条新工具 / 开源项目）

---

## 一、第 1 周成稿（直接全选复制）

### 标题（二选一，默认用 A）

**A（默认，分享创造节点）**
```
我把「本周出海新工具 Top 10」做成了一个每周栏目，先说筛选标准
```

B（若你想发到「分享发现」节点）
```
本周出海新工具 Top 10（11.10-11.16）：43 条新项目里能真正落地的这 10 条
```

### 正文

```
做独立开发和出海的人，最缺的不是信息，是「筛完的信息」。

Product Hunt、HN Show HN 每天加起来新增几百条，其中一大半是套壳、互吹和软广。我这段时间一直在跑一个自己的筛子，本周从 43 条新项目里留下了 10 条，每条我都自己点开看过，能上手或能抄架构的才留。

先说筛选标准，不同意可以直接骂：
1. 能自己点开就用，或者代码能直接跑，不接受「预约 waitlist」；
2. 有明确付费或成本结构，能看出它怎么活，不接受纯情怀项目；
3. 要么解决一个具体的小痛点，要么提供了一个可复用的技术思路，两者都没有的直接删。

以下是本周的 10 条，按「你会想先点哪个」排序。

1. 果农（iOS）— 实时看 App Store 的购买、续订、退款和收入。作者自己做订阅 App 时嫌 App Store Connect 数据滞后、RevenueCat 覆盖不全，就自己写了一个：有付费实时推送、当天收入实时累加，并自动与 Apple 次日报表核对。做订阅的人应该都懂这个痛。
https://radar.everythingisok.top/items/g9n68g706i6bmqj9ezqt5gk2f

2. GSC Vault（浏览器插件）— Search Console 只保留 16 个月的数据，这个插件把数据备份到你自己的 Google Drive，还带多站点看板和批量索引状态检查，接了 MCP。做站群和 SEO 的人先存一个。
https://radar.everythingisok.top/items/duflfe6338ehkt48cd1zjqxc9

3. NoSend — 14 个 PDF 与图片工具的合集，卖点是文件全程不上传：合并、压缩、去 EXIF、HEIC 转 JPG 都在浏览器里跑。作者用 CSP 的 connect-src 只允许本站，让任何人都能在 Network 面板里验证「真的没上传」。这种「把承诺做成可验证」的做法，做工具站的人值得抄。
https://radar.everythingisok.top/items/ejsz84yifdmurw8ac6zshhwv0

4. 帽子云 — 从静态托管升级成一站式托管，网站、Web 应用、PostgreSQL、Redis 放同一个项目里，人民币计费、微信充值。截至 11 月 13 日累计部署 4800 个静态站。国内部署老要在几个平台之间搬前后端和库的，可以看看。
https://radar.everythingisok.top/items/x2ifswaindtudiavx8m23chrl

5. GifSmaller — 纯浏览器本地压缩 GIF，专门解决「GIF 太大传不上 Discord / Slack / X」，带平台预设。典型的一个人一天能做完、但确实有人天天搜的小工具。
https://radar.everythingisok.top/items/j9v5m9dbzr47b5620cw1ippkb

6. LibrioX — 本地优先的全平台电子书阅读器，书库就是你电脑上的一个文件夹，支持 EPUB / PDF / MOBI / AZW3 / FB2。高亮笔记自动生成同名的「书名.md」，选中一段能直接问 AI 或翻译，回答带原文出处。它解决的是「笔记被锁在阅读器里、进不了 Obsidian」这个真问题。
https://radar.everythingisok.top/items/k2s95pr62lr6t3v8ckocv6o8o

7. DiffCode（macOS，开源）— 4MB 的 Mac 原生 diff 查看器，不是 IDE。定位很清晰：AI Agent 写完代码之后，你只想轻量地看一遍改了什么，不想开几个 G 的 IDE。
https://radar.everythingisok.top/items/rwr998nlxleip4hl4vaa74u37

8. db-branch（开源，自托管）— 基于 ZFS 克隆，给 MySQL 和 PostgreSQL 做秒级、零拷贝的 copy-on-write 分支，随时重置或销毁。跑测试和做数据试验的人，这个思路比「导出再导入」优雅太多。
https://radar.everythingisok.top/items/n3w3kf3gzqfst7fl6olcg3zqj

9. zitie（开源，纯前端）— 双击 index.html 就能用的字帖与口算打印生成器，完全离线、不联网、不登录。汉字描红笔顺、拼音四线三格、数字描红、竖式口算、控笔练习、古诗铺格、田字格米字格都有，改参数 A4 版面即时重排。这是「纯前端 + 真实家长需求」组合的教科书样例。
https://radar.everythingisok.top/items/h8945nuo6cqh6ijrpwxzpwvkc

10. 小遇（开源，Flutter）— AI 数字人陪伴 App，iOS / Android 双端，可自定义角色形象、人设和音色，支持实时语音和数字人视频互动，通话中还能打字和使用快捷动作。想学 Flutter + 实时音视频怎么搭的，代码可以直接看。
https://radar.everythingisok.top/items/v4exagnz96zz846qt44zoqxy5

三条没进榜但值得看一眼的：turbo-browser-mcp（把 25-33 个浏览器原语压成 10 个批量工具，10 字段表单省 98.9% token）、Story Timeline（把小说设定存进 SQLite，让 AI 通过 GraphQL 读写）、agweb（专为同时跑多个 coding agent 设计、永不抢焦点的 macOS 浏览器）。

这个栏目每周一发，我在做一个叫 Indie Radar 的站，就是把这套筛子公开出来：
- 网站（每天更新，带 RSS）：https://radar.everythingisok.top
- RSS 直达：https://radar.everythingisok.top/feed.xml
- Telegram 只推高分精选：https://t.me/IndieRadarPro

全免费、无广告、无返利链接。

想请教两个问题，也欢迎直接拍砖：
1. 这 10 条里，你们觉得哪条其实不值得留？
2. 下周我应该往哪个方向多筛：面向 C 端的轻工具，还是面向开发者的基础设施？
```

### 发完必须做的一件事

发帖后 24 小时内回一次自己的楼，补充「本周没进榜的 3 条」的一句话理由。V2EX 的互动权重高，自问自答不会掉流量，反而把评论区留在自己帖里。

---

## 二、12 周节点轮换表（防同节点刷屏判定）

节点名与 topic 数已于 2026-11-16 用 `v2ex.com/api/nodes/show.json` 实测确认存在。

| 周 | 节点 | 中文名 | 节点 topic 数 | 该周的题材侧重 |
|---|---|---|---|---|
| 1 | create | 分享创造 | 39,050 | 栏目上线，讲筛选标准 |
| 2 | share | 分享发现 | 47,760 | 纯 10 条清单，不讲话 |
| 3 | programmer | 程序员 | 74,465 | 偏开源 / 基础设施 / 开发工具 |
| 4 | ideas | 奇思妙想 | 6,653 | 讲「这些小工具背后的需求缝隙」 |
| 5 | apple | Apple | 31,460 | 只挑 iOS / macOS 生态条目 |
| 6 | share | 分享发现 | 47,760 | 月度回榜：上月最受欢迎 3 条复盘 |
| 7 | create | 分享创造 | 39,050 | 讲栏目做到第 7 周的数据（订阅、打开率） |
| 8 | programmer | 程序员 | 74,465 | 只挑开源项目 |
| 9 | ideas | 奇思妙想 | 6,653 | 讲变现模式差异（买断 / 订阅 / 限免） |
| 10 | macos | macOS | 24,151 | 只挑 Mac 原生工具 |
| 11 | share | 分享发现 | 47,760 | 纯 10 条清单 |
| 12 | create | 分享创造 | 39,050 | 12 周总复盘 + 榜单 |

同节点最短间隔 ≥3 周；相邻两周绝不使用同一节点。

## 三、V2EX 反垃圾红线（本站已踩过的教训）

1. 同一账号 24 小时内不发第二帖；栏目固定周一发，间隔天然 7 天。
2. 每周正文的工具清单必须是当周新数据 —— 和上周重复条目 ≥30% 会被判重复内容。
3. 正文里品牌出口最多 3 个链接（网站 / RSS / TG），不给单项工具挂任何返利链。
4. 标题不写「月入」「变现」「躺赚」等词；正文不承诺收益、不写收入数字承诺。
5. 已被记录在案的历史贴（不得重复发同一内容）：`t/1249717`（create）、`t/1251702`（programmer）、`t/1248035`（share）。

## 四、下周成稿的 2 分钟流程

1. 跑一条命令，把候选池刷出来（只读本产品自己的 feed，不抓别人的站）：
   ```
   python3 /home/louis/candi-tasks/indie-radar/growth_tools/v2ex_column_gen.py
   ```
   输出 15 条候选（标题 + 一句摘要 + 站内永久链接），按发布时间倒序。
2. 从 15 条里划掉 5 条，留下 10 条 —— 判断标准用上面那 3 条。
3. 复制上一期正文，替换 10 条条目，改标题里的日期区间，改节点（照第二节轮换表），发。

每周实际手工动作 = 划掉 5 条 + 改日期 = 约 2 分钟。
