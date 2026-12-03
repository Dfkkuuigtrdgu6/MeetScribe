# Edge Function 接口文档

后端已完成两个 Edge Function：`transcribe`（语音转文字）和 `summarize`（生成会议纪要）。前端在 `TaskProcessView.vue` 中通过 `supabase.functions.invoke()` 调用这两个接口。

> 受 Supabase Edge Function 约 150 秒请求空闲超时限制，产品侧限制**单次音频最长 2 分钟**；录音达到 2 分钟会自动停止并提示分段录制，新建页上传超过 2 分钟的音频会被拒绝。

## 接口地址与鉴权

前端用 `supabase.functions.invoke()` 调用，SDK 会自动附带当前登录会话的 `Authorization: Bearer <access_token>`，无需手写 URL。

两个函数都启用了双重校验：

1. 平台层：`supabase/config.toml` 中 `[functions.transcribe]`、`[functions.summarize]` 设置 `verify_jwt = true`。
2. 函数内部：`_shared/auth.ts` 调 `auth.getUser(token)` 再验证一次，并用该用户 id 过滤 `tasks`。因为函数使用 service role（绕过 RLS），不能只依赖数据库策略。

**未携带或携带无效 JWT** 返回 HTTP 401；**任务不存在或不属于当前用户** 返回 HTTP 404；`transcribe` 还会校验音频对象路径必须以 `${user_id}/` 开头，否则返回 HTTP 403。

> 部署状态：仓库内是源码与迁移，是否已同步到线上项目需执行 `supabase db push` 与 `supabase functions deploy transcribe summarize` 后确认；仅提交源码不会自动更新云端函数。

## 1. transcribe（语音转文字）

**作用**：接收 task_id，从 Storage 读音频，调阿里云 Paraformer 完成识别，把结果批量写入 `transcript_segments` 表，最后把 `tasks.status` 从 `queued` 更新为 `summarizing`。

**调用**：

```javascript
const { data, error } = await supabase.functions.invoke('transcribe', {
  body: { task_id: 'xxx-xxx-xxx' }
})
```

**参数**：

| 字段 | 类型 | 说明 |
|---|---|---|
| task_id | string | tasks 表的主键 uuid，必填 |

**成功返回**：

```json
{
  "message": "transcription complete",
  "task_id": "xxx",
  "sentence_count": 15
}
```

**失败返回**：

```json
{ "error": "错误描述" }
```

同时 `tasks.status = 'failed'`，`tasks.error_message` 会写入错误原因。

如果任务不是 `queued`（已在处理、已完成或已取消），接口返回 HTTP 409，不会重复提交识别任务；任务被取消后，进度与状态更新都会停止，不会把 `cancelled` 覆盖成 `summarizing` 或 `failed`。

**耗时**：30 秒 - 约 130 秒（1 分钟音频通常 30-60 秒完成）。函数内部最多轮询 26 次、每次 5 秒，超过则返回失败并提示缩短音频。

## 2. summarize（生成会议纪要）

**作用**：读取 `transcript_segments`，拼接转录文本，调 DeepSeek 生成结构化纪要 JSON，写入 `minutes` 表，最后把 `tasks.status` 更新为 `completed`。

**前置条件**：必须在 `transcribe` 成功后（`tasks.status = 'summarizing'`）才能调用。状态不是 `summarizing` 或任务已取消时返回 HTTP 409。

**调用**：

```javascript
const { data, error } = await supabase.functions.invoke('summarize', {
  body: { task_id: 'xxx-xxx-xxx' }
})
```

**参数**：同 transcribe，只需要 `task_id`。

**成功返回**：

```json
{
  "message": "summarization complete",
  "task_id": "xxx",
  "summary_length": 130,
  "key_points_count": 5,
  "todos_count": 4,
  "decisions_count": 3
}
```

**失败返回**：同 transcribe，`tasks.status = 'failed'`；已取消的任务不会被改成 `failed`。

**耗时**：10-30 秒。

## 3. 推荐的前端调用流程

处理时间最长约 2 分钟，**不要 await 整个流程阻塞用户**。当前 `TaskProcessView.vue` 已采用"触发 + 轮询"模式：

```javascript
// 1. 仅在任务状态为 queued 时触发 transcribe，不 await（fire and forget）
if (task.status === 'queued') {
  supabase.functions.invoke('transcribe', { body: { task_id } })
    .then(({ error }) => {
      if (error) console.warn('transcribe 调用失败:', error)
    })
}

// 2. 每 2 秒轮询 tasks 表，最多 90 次（约 180 秒）
//    - queued → 触发 transcribe
//    - transcribing → 继续轮询
//    - summarizing → 触发 summarize（最多重试 2 次，间隔 5 秒）
//    - completed → 加载 segments，结束轮询
//    - failed → 展示 error_message，结束轮询
//    - cancelled → 展示"任务已取消"，结束轮询

// 3. 已处于 transcribing / summarizing 的页面刷新后只恢复进度并轮询，
//    不再重复调用 transcribe，避免同一任务被多个请求重复处理。
```

## 4. 已知限制

- **时长限制**：单次音频最长 2 分钟。录音到 2 分钟自动停止；上传超过 2 分钟的文件会被前端拒绝，并提示分段录制。
- **平台超时**：Supabase Edge Function 请求空闲超时约 150 秒，`transcribe` 内部轮询上限约 130 秒，超时后任务会写为 `failed`，由前端提示重试。
- **触发链**：`transcribe` 完成后不会自动触发 `summarize`，需要前端轮询到 `summarizing` 后主动触发。以后可改为数据库触发器自动串联。
- **鉴权**：两个函数都要求有效用户 JWT，并校验任务 `user_id` 归属；`transcribe` 额外校验音频路径前缀。历史版本关闭 JWT 的问题已修复，但需要重新部署云端函数才会生效。
- **取消**：取消是"尽力而为"。若第三方识别请求已经发出，无法撤回，但后续进度与状态写入会跳过 `cancelled` 任务，不会覆盖取消状态。

## 5. 调试

- **看日志**：Supabase 控制台 → Edge Functions → 选中函数 → Logs 标签，能看到实时输出的 `console.log`
- **看数据库**：Table Editor → tasks / transcript_segments / minutes 表可以直接看写入结果
- **重试**：在任务详情页点"重新处理"会把任务重置为 `queued` 再走完整流程；不要绕过状态机直接重复调用 `transcribe`，非 `queued` 状态会返回 409。