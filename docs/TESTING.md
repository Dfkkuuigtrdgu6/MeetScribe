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
│  └─ auth.spec.ts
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

## 用例清单（13 个文件 / 88 条）

| 文件 | 数量 | 覆盖点 |
| --- | ---: | --- |
| `unit/format.spec.ts` | 8 | 时长/文件大小/日期/时间格式化边界，8 种状态字典 |
| `unit/pendingAudio.spec.ts` | 3 | 工作台→新建页的一次性文件交接 |
| `unit/auth.spec.ts` | 3 | `initAuth`、未登录、`signOut` |
| `component/App.spec.ts` | 6 | 侧边栏导航、激活态、快速录音、退出登录、折叠 |
| `component/StatusBadge.spec.ts` | 10 | 状态标签与配色（含 cancelled）、状态圆点 |
| `component/LoginView.spec.ts` | 8 | 空值/短密码/两次不一致校验、登录跳转、错误提示、注册自动登录、密码可见性、模式切换 |
| `component/DashboardView.spec.ts` | 7 | 今日/待处理/已完成统计、最近任务上限、错误态与重试、文件导入交接、模板跳转、空状态 |
| `component/NewTaskView.spec.ts` | 9 | 格式/大小校验、标题回填、空音频拦截、交接横幅、未登录、上传+建任务+跳转、创建失败、标签去重关联 |
| `component/TaskListView.spec.ts` | 10 | 总数/分页/筛选摘要、搜索与清空、状态/项目筛选、排序、全选、取消状态、删除失败与成功、错误态、Markdown 导出 |
| `component/TaskDetailView.spec.ts` | 9 | 任务信息、四页签、编辑待办保存、搜索过滤、正则元字符安全、HTML 转义、单条转写保存、Markdown 导出、重新处理 |
| `component/TaskProcessView.spec.ts` | 5 | 完成态步骤、识别中进度、失败重试、取消、轮询只触发一次 summarize 并停止 |
| `component/TodoSummary.spec.ts` | 6 | 分组统计、勾选写回、失败回滚、跳转详情、加载失败、`todos=null` 兼容 |
| `router/guard.spec.ts` | 4 | 未登录 redirect、登录页放行、已登录跳工作台、已登录访问受保护页 |

## 覆盖率（2026-12-03，`npm run test:coverage`）

| 指标 | 结果 |
| --- | ---: |
| 语句 Statements | 85.64% |
| 分支 Branches | 81.12% |
| 函数 Functions | 47.79% |
| 行 Lines | 85.64% |

说明：`Functions` 偏低主要是 Vue 模板中的内联事件处理函数未逐一触发（例如播放器倍速、音量、波形点击、录音分支）；核心业务路径与数据读写均已覆盖。`App.vue`、`StatusBadge.vue`、`pendingAudio.ts` 达到 100% 语句覆盖，`supabase.ts` 96.03%。

## 测试中发现并修复的问题

1. **转写文本 XSS**：详情页原先用 `v-html` 直接渲染语音识别文本，文本中含 `<img onerror=...>` 会被执行。现改为先 HTML 转义再高亮（`escapeHtml` + `highlightText`），并新增用例验证不会生成 `img` 元素。
2. **搜索关键字正则注入/报错**：原实现 `new RegExp(searchInTranscript)` 未转义，输入 `(`、`[` 等会让渲染抛错。现已转义正则元字符，并新增用例。

## 已记录、暂未修复的风险

1. **失败任务的步骤条不显示 failed**：`stepStatuses` 用 `statusOrder.indexOf(status)` 定位，`failed` 不在 `statusOrder` 中，索引为 `-1`，两个步骤会显示为 pending；错误原因和重试入口仍正常展示。
2. **处理页轮询没有上限**：若 Edge Function 崩溃且未回写 `failed`，前端会每 2 秒无限轮询；建议增加最大轮询次数/超时兜底。
3. **详情页待办勾选只在编辑模式可用**：非编辑态没有勾选入口，需进入编辑再保存，属于交互取舍，答辩时可能被问到。
4. **Edge Functions 未纳入自动测试**：`transcribe` / `summarize` 依赖 Deno、DashScope/DeepSeek 密钥与真实音频，当前仅通过接口契约（入参 `{ task_id }`、状态机）在组件层验证；如需完整覆盖，应另建 Deno 测试工程并使用 mock 上游。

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
