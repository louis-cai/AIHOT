# 给 Agent 的说明

这是一个行业热点网站的框架：采集信源、用模型筛选和写作、归组事件、出日报周报月报，并通过网站、RSS、公开 API、Agent Markdown 和 MCP 对外提供。默认配置是一个 AI 行业的示例站。先读 README，再按任务读 `docs/` 里对应的文档。

## 最常见的任务：改成另一个行业

按 `docs/customize.md` 的顺序做。这个站自己的东西在 `site/`：站名文案（`site.ts`）、每一步的模型（`models.ts`）、品牌与 Logo（`brand/`）、条款页（`pages/`）、发布在网站根目录的固定文件（`public/`，替换占位符后发布）、更新日志（`changelog.json`）。行业知识在 `industry/`：分类标签（`taxonomy.ts`）、主题（`topics.json`）、示范信源（`sources.json`）、提示词（`prompts/`）、门槛（`selection.ts`）。通常不需要改 `apps/` 和 `packages/`；框架里没有、只有这个站要的功能，做成模块放进 `modules/`（`docs/architecture.md` 的“模块”）。

这些事要问使用者本人，不要替他决定：站名；要盯哪些信源；什么消息重要、什么是噪声；分类怎么分；条款和隐私说明的内容（`site/pages/` 是模板，上线前需要他本人确认）。

改评分标准时保留原有结构（内容类型、五个维度加权、噪声压制、安全边界），替换的是“什么算重要”“什么算噪声”的例子。门槛要用使用者标注的样本重新校准（`docs/selection.md`），不要凭感觉改数字。

## 运行与检查

- Node.js 24 直接运行 TypeScript，后端没有构建步骤。npm workspaces：`apps/*`、`packages/*`、`industry`、`site`、`modules/*`。
- 本机运行和 Docker 见 `docs/deploy.md`。
- 改完至少跑：
  ```bash
  npm run typecheck
  DATABASE_URL=postgres://127.0.0.1:5432/<名字>_test npm test   # 名字必须以 _test 或 _ci 结尾；没有会自动建好并迁移，账号要能建库
  npm run build -w @aihot/web && node --test apps/web/tests/*.test.ts
  node scripts/smoke.ts --base http://localhost:3000             # 站点跑起来以后
  ```
- `tests/` 里部分测试用的是示例行业的分类、标签和公司，改了 `industry/taxonomy.ts` 后把这些例子换成新行业的对应项。

## 要守住的规则

- **生产发布四道闸门（Kanban Pipeline 铁律，Louis 2026-10-13 固化）**：
  严禁任何 Agent 单方面写完后端/通知代码后直接执行 `pm2 restart` 裸更生产！所有涉及数据库变更、消息推送、外部 API 的改动，必须通过 `kanban-pipeline-ops` 技能建立 3-Stage 任务链：
  1. `Stage 1: Dev & Smoke Test` (hacker) — 必须编写独立冒烟测试脚本，断言外部调用与数据库真实记账落盘，本地测试物理 exit 0；
  2. `Stage 2: Independent Review` (vps-judge / merrick) — 强制代码审查，一票否决项：严禁在单个 prepared statement 中拼多条 SQL；严禁 try-catch 静默吞异常；严禁副作用与记账非原子性；
  3. `Stage 3: Production Deploy` (hacker) — 前两阶段全绿后方可执行 `npm run build`、`pm2 restart` 与 10 秒无异常日志探针。
- 前端（`apps/web`）只通过 HTTP 读 `apps/api`，数据库、模型调用和密钥只在后端。
- 所有公开出口都从 `packages/backend/src/publication/` 这一个读取层读，新增公开出口也一样。
- 读者打开页面不触发模型调用；模型只在 worker 的任务里调用。
- 付费请求都经过回执（`providers/receipts.ts`）和预算熔断，不要绕开。
- 安全阀只有设成 `true` 才打开。开发时保持关闭：`COLLECT_ENABLED`、`MODEL_CALLS_ENABLED`、`FEISHU_*_ENABLED`、`INDEXNOW_SUBMIT_ENABLED`。测试里推送一直关着，采集和模型调用只连本地假服务，不访问任何外部服务。
- 信源默认只展示摘要和原文链接（`site_fulltext` 关）；只有来源明确允许时才打开全文。
- 公开内容匿名，管理员和访客看到的一样；后台只允许管理员。
- 停用或替换一个功能、机制时，同一个改动删掉它的代码、测试、文档和存下的状态（库表与列、定时任务、settings、环境变量和 `.env.example` 里的项）；会删掉使用者已有数据的，在 `docs/deploy.md` 的更新说明里写明。加锁、重试、兼容旧格式、开关和兜底，先要有证据：真实部署里发生过，或平台的语义决定它会发生。
- 数据库迁移放在 `database/migrations/`（只属于某个模块的表放在它的 `migrations/`），按完整文件名排序执行和记账；编号相同的不同文件分别执行，新增迁移使用新的文件名，已经发布的迁移不改。从 `0055` 起，每个文件只放一条允许在线执行的语句，PR 会检查；索引使用 `CONCURRENTLY IF NOT EXISTS`，大批数据回填不放进发布迁移。约束验证和破坏性变更先按 [迁移约定](docs/architecture.md#数据库迁移) 设计，不能修改历史文件或关闭检查绕过。
- 不要提交 `.env`、密钥和 `.data/`。
- 不要使用 AIHOT 的名字和 Logo。

## 写代码

匹配周围代码的写法、命名和注释密度。选能清楚解决问题的简单方案，只定义正在使用的抽象。验证改动涉及的重要行为，不为简单的样式改动写测试。

## 给本仓库提 PR

要把改动提回 `KKKKhazix/AIHOT` 时，先读 `CONTRIBUTING.md`。下面是评审里最常被退回或返工的情况：

- **只收对所有站都成立的改进。** 新开关、新的配置入口和新功能再小也算产品行为，先开 Issue 讲清场景：每个开关所有站都要长期维护，没讨论就提交的这类 PR 大多没有收。你们站自己的规定、数字和例子留在自己的 `industry/`、`site/`，不写进共享的提示词模板、注释和测试。
- **先找现有的。** 加函数、插口或配置前先搜一遍，常见能力多半已有一份：模块发自己的文件用 `apps/api/src/routes/static.ts` 的 `sendFile`，接中转站填 `LLM_BASE_URL`。再写一份，两处迟早不一致。
- **测试只证明你想到的情况。** 动了采集、日期、正文清洗、精选或归组的，拿一批公开的真实订阅和网页跑改动前后，在 PR 里写有多少条结果变了、变的是否都对。中文网页的时间常不带时区，按信源时区读（默认 `+08:00`），上面的 “CST” 一般指北京时间；测试结果不能取决于运行机器的时区。
- **改全。** 新的环境变量写进 `.env.example`，新的站点配置写进 `site/`；改了配置字段的意思，示例配置跟着改，让已部署的站升级后行为不变（比如改成只给声明了 `vision` 的模型附图，本来就能看图的预设要补上声明）；改一个读者看到的名字或入口，出现它的地方一起改。新增或更改导航配置时，分别核对默认配置与非默认配置的电脑侧栏、手机底栏、返回和“我的”入口，入口变少时的标签布局也要在浏览器里看；默认值不变只能证明原行为，不能证明配置可用。
---

## 交付门禁：不可辩驳物理证据规范 (Irrefutable Proof Contract)

### 1. 绝对无效证据清单（What is NOT Evidence — 出现即判打回）
以下表现形式一律视为无效交付，审判员（VPS-Judge）一票否决并打回重做：
- **自述型文字承诺**：Agent 在报告中宣称“已修复”、“测试全部通过”、“逻辑已连通”，但未附带物理命令执行日志与 Exit Code 0。
- **硬编码橡皮图章（Rubber-Stamp / Fake Degradation）**：为迎合测试或流程，在业务代码中硬编码无条件返回 `True`、固定高分、或伪造判定原因（如 `return {"vacuum": True, "weakness": 8}`）。
- **静默吞异常（Silent Swallowing）**：使用无日志的裸 `except: return []` 或 `pass` 掩盖真实调用失败。
- **虚构连通性（Dead Wiring）**：在文档或提交信息中声称已接入管线，但对应函数在生产调用链中无真实调用入口（Dead Code）。
- **架空测试（Mocks Overkill）**：单元测试把待测核心逻辑全部 Mock，只验证了 Mock 自身，未执行任何底层真实边界校验。

### 2. 不可辩驳物理证据标准（What IS Evidence — 准出唯一凭证）
所有代码交付必须在看板任务与 Git Commit 附带以下可独立复现的物理证据：
- **离线自动化测试回执**：提供完整的执行命令、耗时、测试用例总数及退出码（例如：`pytest tests/ -v` 输出 `54 passed in 1.2s, exit code: 0`）。
- **架构红线静态校验**：针对架构硬约束，必须提供无结果匹配的扫描证据（例如：`grep -rn "8081" radar/` 返回为空的终端输出）。
- **端到端流程验证（E2E）**：
  - 前端/交互流程：必须提供本地 Playwright 自动化测试通过日志及关键断言截图。
  - 后端数据管线：必须提供带真实参数回放的 CLI 命令及落盘数据校验日志。
- **高爆炸半径重构前后对比**：涉及性能优化或数据结构调整，必须附带量化对比数据（如执行耗时、内存占用峰值、API 费用消耗对比）。
