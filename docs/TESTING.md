# 测试说明（TESTING）

本项目使用 **Vitest + Vue Test Utils + jsdom** 做单元与组件测试，不依赖真实 Supabase 项目、网络或浏览器，可在本地和 CI 中稳定复现。

## 快速开始

```bash
npm ci                # 安装依赖（含测试依赖）
npm run test          # 监听模式，开发时使用
npm run test:run      # 单次运行，CI 使用
npm run test:coverage # 单次运行 + 覆盖率报告（coverage/）
npm run test:report   # 单次运行 + JUnit 报告（test-results/junit.xml）
```

> 测试不读取根目录 `.env`。`tests/setup.ts` 会注入测试用的 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`，并把 `@supabase/supabase-js` 的 `createClient` 替换为可控假客户端。

## 目录结构

```
tests/
├─ setup.ts                     # jsdom 补丁、Supabase 客户端 mock、全局 beforeEach
├─ helpers/
│  ├─ fakeSupabase.ts           # 可链式 await 的查询构造器、表数据队列、Storage mock
│  ├─ mountWithRouter.ts        # 内存路由挂载组件，便于断言跳转
│  ├─ fixtures.ts               # Task / Project / Template / Segment / Minutes 工厂
│  └─ blob.ts                   # 读取导出 Blob 文本（jsdom 的 Blob 无 text()）
├─ unit/                        # 纯函数与模块状态
│  ├─ format.spec.ts
│  ├─ pendingAudio.spec.ts
│  ├─ auth.spec.ts
│  └─ storage.spec.ts
├─ component/                   # 组件 / 页面级行为
│  ├─ App.spec.ts
│  ├─ StatusBadge.spec.ts
│  ├─ LoginView.spec.ts
│  ├─ DashboardView.spec.ts
│  ├─ NewTaskView.spec.ts
│  ├─ TaskListView.spec.ts
│  ├─ TaskDetailView.spec.ts
│  ├─ TaskProcessView.spec.ts
│  └─ TodoSummary.spec.ts
└─ router/
   └─ guard.spec.ts             # 登录守卫与 redirect
```

## 测试替身策略

| 依赖 | 替身方式 | 说明 |
| --- | --- | --- |
| Supabase JS | `vi.mock('@supabase/supabase-js')` 返回 `fakeClient` 单例 | 所有查询走 `createBuilder()`，可 `await`、可链式调用 |
| 数据表 | `installTables({ tasks: ..., minutes: [...] })` | 传数组时按调用顺序消费，适配处理页轮询 |
| Storage | `installStorage()` | 上传/签名 URL/删除均有默认成功值 |
| 路由 | `mountWithRouter()` | 内存 history + 占位路由，`useRouter/useRoute` 为真实实现 |
| 画布/音频/下载 | `tests/setup.ts` 全局 stub | jsdom 不支持的能力统一替换，避免噪声 |

每个用例开始前，`tests/setup.ts` 会重置调用记录并恢复默认返回值（空表、未登录、Edge Function 返回成功）。

## 用例清单（14 个文件 / 113 条）

| 文件 | 数量 | 覆盖点 |
| --- | ---: | --- |
| `unit/format.spec.ts` | 8 | 时长/文件大小/日期/时间格式化边界，8 种状态字典 |
| `unit/pendingAudio.spec.ts` | 3 | 工作台→新建页的一次性文件交接 |
| `unit/auth.spec.ts` | 3 | `initAuth`、未登录、`signOut` |
| `unit/storage.spec.ts` | 3 | 空路径跳过、删除成功、Storage 返回错误时抛异常 |
| `component/App.spec.ts` | 6 | 侧边栏导航、激活态、快速录音、退出登录、折叠 |
| `component/StatusBadge.spec.ts` | 10 | 状态标签与配色（含 cancelled）、状态圆点 |
| `component/LoginView.spec.ts` | 8 | 空值/短密码/两次不一致校验、登录跳转、错误提示、注册自动登录、密码可见性、模式切换 |
| `component/DashboardView.spec.ts` | 8 | 今日/待处理/已完成统计、最近任务上限、错误态与重试、文件导入交接、模板跳转、空状态、模型名称一致性 |
| `component/NewTaskView.spec.ts` | 13 | 格式/大小校验、标题回填、空音频拦截、交接横幅、未登录、上传+建任务+跳转、创建失败、标签去重关联、超过 2 分钟拒绝、上传孤儿清理、录音到 2 分钟自动停止、录音中卸载释放麦克风/计时器/AudioContext |
| `component/TaskListView.spec.ts` | 13 | 总数/分页/筛选摘要、搜索与清空、状态/项目筛选、排序、全选、取消状态、删除失败、删除成功并清理音频、音频清理失败提示、批量删除清理、错误态、Markdown 导出、Markdown 文件名清洗 |
| `component/TaskDetailView.spec.ts` | 15 | 任务信息、四页签、编辑待办保存、搜索过滤、正则元字符安全、HTML 转义、单条转写保存、Markdown 导出、Word 导出结构与失败处理、重新处理、纪要保存失败、转写保存失败、重新处理失败、加载失败错误态 |
| `component/TaskProcessView.spec.ts` | 12 | 完成态步骤、识别中进度、失败重试、取消、轮询只触发一次 summarize 并停止、刷新不重复触发 transcribe、失败步骤条、取消态、轮询超时、取消失败、重试失败、uploading/segmenting 状态恢复 |
| `component/TodoSummary.spec.ts` | 7 | 分组统计、勾选写回、失败回滚、跳转详情、加载失败可重试、`todos=null` 兼容、历史字符串待办转换 |
| `router/guard.spec.ts` | 4 | 未登录 redirect、登录页放行、已登录跳工作台、已登录访问受保护页 |

## 覆盖率（2026-12-03，`npm run test:coverage`）

| 指标 | 结果 |
| --- | ---: |
| 语句 Statements | 87.68% |
| 分支 Branches | 79.10% |
| 函数 Functions | 51.97% |
| 行 Lines | 87.68% |

说明：`Functions` 偏低主要是 Vue 模板中的内联事件处理函数未逐一触发（例如播放器倍速、音量、波形点击、录音分支）；核心业务路径与数据读写均已覆盖。`App.vue`、`StatusBadge.vue`、`pendingAudio.ts` 达到 100% 语句覆盖，`supabase.ts` 达到 100% 语句/行覆盖。

## 测试中发现并修复的问题

1. **转写文本 XSS**：详情页原先用 `v-html` 直接渲染语音识别文本，文本中含 `<img onerror=...>` 会被执行。现改为先 HTML 转义再高亮（`escapeHtml` + `highlightText`），并新增用例验证不会生成 `img` 元素。
2. **搜索关键字正则注入/报错**：原实现 `new RegExp(searchInTranscript)` 未转义，输入 `(`、`[` 等会让渲染抛错。现已转义正则元字符，并新增用例。

## 本轮第一批修复（2026-12-03）

1. **处理页刷新重复触发**：`TaskProcessView.vue` 只在 `queued` 时触发 `transcribe`；`transcribing` / `summarizing` 刷新后只恢复进度并轮询。
2. **取消竞态**：Edge Functions 的进度、`summarizing`、`completed`、`failed` 更新都带 `neq('status', 'cancelled')`，取消状态不会被覆盖；`transcribe` 用 `queued -> transcribing` 原子认领，重复请求返回 409。
3. **失败兜底**：`transcribe` / `summarize` 的 `task_id` 在 try 外层保存，catch 不再二次读取已消费的请求体；平台超时或异常会尽量写 `failed`。
4. **上传孤儿与标签失败**：任务写库失败时删除刚上传的音频；标签查询/插入/关联改为 best-effort，不阻断任务创建。
5. **详情页假保存**：`saveAll()` / `saveSegment()` 检查 `error`，失败保留编辑态并展示错误；重新处理失败也不跳转。
6. **长录音平台超时**：单次音频限制 2 分钟；录音到 120 秒自动停止并提示分段录制；上传超过 2 分钟的音频直接拒绝；`transcribe` 轮询上限约 130 秒。
7. **失败步骤条与轮询上限**：失败任务用 `current_step`/进度判断失败发生在第一步还是第二步；前端轮询最多 90 次（约 180 秒），网络错误最多 5 次。

## 新增功能：Word 纪要导出（2026-12-03）

1. **入口**：`TaskDetailView.vue` 的导出菜单新增 `Word (.docx)`，与 Markdown、纯文本并列。
2. **文档结构**：标题、创建时间、会议时长、会议摘要、关键要点、待办表格（事项/负责人/截止日期/状态）、决议结论、转写全文。
3. **真实格式**：用 `docx` 库的 `Packer.toBlob()` 生成 OOXML 文档，不是把文本改扩展名；Office/WPS 可直接打开。
4. **按需加载**：`docx` 通过动态 `import()` 加载，只有点击 Word 导出时才下载生成代码；详情页主逻辑包约 23.63 kB，避免所有详情页访问者都加载整套 Word 库。
5. **错误处理**：生成失败写入统一错误横幅，导出状态复位，不会留下“正在生成”的假状态。
6. **文件名校验**：标题中的 `\ / : * ? " < > |` 会替换为 `_`，避免 Windows 保存失败。
7. **测试**：新增 2 条用例，分别用 JSZip 解析生成的 `.docx` 校验正文结构，以及模拟 `Packer.toBlob` 失败校验错误提示；测试总数 100 → 102。

## 第二批 P0 安全与数据修复（2026-12-03）

1. **Edge Functions 鉴权**：新增 `_shared/auth.ts`，`transcribe` / `summarize` 先校验用户 JWT；任务查询、认领、进度、完成、失败回写都带 `user_id` 过滤；任务不属于当前用户返回 404。`config.toml` 为两个函数开启 `verify_jwt`。
2. **音频路径越权**：`transcribe` 校验 `audio_storage_path` 必须以 `${user_id}/` 开头，避免伪造路径为他人音频生成签名 URL，返回 403。
3. **删除任务清理音频**：`removePrivateAudio` 不再吞掉 Storage 错误；任务列表单删/批量删在删除数据库行后删除音频对象，失败时保留删除结果并给出可见提示。
4. **纪要幂等**：新增迁移给 `minutes.task_id` 建唯一索引并清理历史重复；`summarize` 从“先删后插”改为 `upsert(onConflict: 'task_id')`，并发重试不会再产生两行纪要。
5. **测试**：新增 Storage 单元测试 3 条、任务列表音频清理/失败提示/批量清理 3 条；测试总数 102 → 107，14 个文件全部通过。`esbuild` 对 4 个 Edge Function 源码做语法解析通过。

## 第三批 P1 前端健壮性（2026-12-03）

1. **详情页加载失败**：`TaskDetailView` 的 `loadData()` 检查 `tasks/transcript_segments/minutes` 的 `error`，失败时展示可重试错误态，不再进入空白三栏；纪要数组字段增加 `?? []` 兜底。
2. **待办汇总错误态**：`TodoSummary` 加载失败不再误报“所有任务都已完成”，展示错误与重新加载；查询补上 `minutes.id`，修复 `_minutesId` 为 `undefined` 的问题。
3. **历史字符串待办**：`TodoSummary` 先把字符串待办归一化为对象再写回，避免 `{ ...item }` 把字符串拆成字符对象；按数组下标精确定位被勾选项。
4. **录音资源释放**：`NewTaskView` 增加 `onUnmounted` 清理，离开页面时停止 `MediaStream` 轨道、录音计时器、动画帧并关闭 `AudioContext`，录音启动异常也会释放已获取的麦克风。
5. **历史处理中状态**：`TaskProcessView` 的 `statusOrder` 纳入 `uploading/segmenting`，刷新进入这些状态会恢复轮询与进度；处理中状态文案真正渲染到页面。
6. **模型标签与导出文件名**：首页 ASR/LLM 标签改为 `Paraformer-v2` / `DeepSeek`；任务列表 Markdown 导出清洗 Windows 非法文件名字符。
7. **纪要生成模板与归一化**：`summarize` 读取 `tasks.template_id` 对应模板提示词并拼接到系统提示词；`key_points/todos/decisions` 逐项归一化，过滤空项并修正 `done` 类型。
8. **测试**：新增 6 条用例（Dashboard 1、NewTask 1、TaskList 1、TaskDetail 1、TaskProcess 1、TodoSummary 1，另有 1 条替换原错误态用例），测试总数 107 → 113；14 个文件全部通过，生产构建通过，4 个 Edge Function 源码经 `esbuild` 语法检查通过。

## 已记录、暂未修复的风险

1. **详情页待办勾选只在编辑模式可用**：非编辑态没有勾选入口，需进入编辑再保存，属于交互取舍，答辩时可能被问到。
2. **Edge Functions 未纳入自动测试**：`transcribe` / `summarize` 依赖 Deno、DashScope/DeepSeek 密钥与真实音频，当前仅通过接口契约（入参 `{ task_id }`、状态机）在组件层验证；如需完整覆盖，应另建 Deno 测试工程并使用 mock 上游。
3. **线上部署状态**：源码已加 JWT/归属校验与 `minutes` 唯一迁移，但本机没有 Supabase CLI 凭据，尚未执行 `supabase db push` 与 `supabase functions deploy`；部署前线上仍可能是旧函数。

## CI

`.github/workflows/build.yml` 在 `pull_request` 和 `push main` 时执行：

```yaml
- run: npm ci
- run: npm run test:run
- run: npm run build
```

测试全部通过才会进入构建，构建通过才会合入/推送成功。

## 维护约定

- 新增页面/交互时，优先补组件测试；纯逻辑抽到 `src/lib` 后补单元测试。
- 断言用户可见行为（文本、跳转、状态、持久化调用），避免断言具体 CSS 类名以外的实现细节。
- Supabase 调用统一通过 `fakeClient` 断言入参，不引入真实网络请求。
- 时间相关逻辑避免依赖真实当前时间；需要固定时间时使用 `vi.setSystemTime`（当前用例未强依赖）。
