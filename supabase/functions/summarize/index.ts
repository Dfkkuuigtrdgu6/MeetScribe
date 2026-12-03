import { corsHeaders } from '../_shared/cors.ts'
import { authenticateRequest } from '../_shared/auth.ts'
import { createAdminClient } from '../_shared/supabaseClient.ts'

const SYSTEM_PROMPT = `你是一位专业的会议纪要助手。用户会给你一段音频转录文本（可能是会议、访谈、播客或任何口语内容）。请你分析内容，提炼出结构化纪要，并**严格**按照以下 JSON 格式返回，不要输出任何 JSON 以外的文字：

{
  "summary": "200 字以内的整体摘要",
  "key_points": [
    { "id": "1", "text": "要点1的具体内容" },
    { "id": "2", "text": "要点2的具体内容" }
  ],
  "todos": [
    { "id": "1", "text": "待办事项描述", "assignee": "负责人姓名或空字符串", "due_date": "截止时间或空字符串", "done": false }
  ],
  "decisions": [
    { "id": "1", "text": "明确达成的决策内容" }
  ]
}

规则：
1. 如果内容里没有明确的待办事项，todos 返回空数组 []
2. 如果内容里没有明确的决策，decisions 返回空数组 []
3. key_points 至少 3 条，最多 8 条
4. 每一项的 id 从 "1" 开始按顺序编号
5. assignee 和 due_date 如果原文没提到就填空字符串 ""，不要编造
6. done 字段永远填 false
7. 只输出 JSON，不要解释、不要 markdown 代码块、不要前后任何文字`

type UnknownRecord = Record<string, unknown>

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as UnknownRecord : {}
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeKeyPoints(value: unknown) {
  if (!Array.isArray(value)) return []
  return value
    .map((item, index) => {
      const record = typeof item === 'string' ? { text: item } : asRecord(item)
      return {
        id: asText(record.id) || String(index + 1),
        text: asText(record.text),
      }
    })
    .filter((item) => item.text.length > 0)
}

function normalizeTodos(value: unknown) {
  if (!Array.isArray(value)) return []
  return value
    .map((item, index) => {
      const record = typeof item === 'string' ? { text: item } : asRecord(item)
      return {
        id: asText(record.id) || String(index + 1),
        text: asText(record.text),
        assignee: asText(record.assignee),
        due_date: asText(record.due_date),
        done: record.done === true || record.done === 'true',
      }
    })
    .filter((item) => item.text.length > 0)
}

function normalizeDecisions(value: unknown) {
  if (!Array.isArray(value)) return []
  return value
    .map((item, index) => {
      const record = typeof item === 'string' ? { text: item } : asRecord(item)
      return {
        id: asText(record.id) || String(index + 1),
        text: asText(record.text),
      }
    })
    .filter((item) => item.text.length > 0)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  let taskId: string | null = null
  let userId: string | null = null

  try {
    // 请求体只解析一次，catch 里直接复用 taskId
    const body = await req.json()
    taskId = body?.task_id ?? null
    if (!taskId) {
      return jsonResponse({ error: 'task_id is required' }, 400)
    }

    // 先校验调用者身份；service role 会绕过 RLS，必须显式做归属校验
    const auth = await authenticateRequest(req)
    if ('error' in auth) {
      return jsonResponse({ error: 'unauthorized' }, 401)
    }
    userId = auth.userId

    console.log(`[summarize] 开始处理任务: ${taskId}`)
    const supabase = createAdminClient()

    // 1. 校验任务状态，防止重复生成或对已取消任务继续写库
    const { data: task, error: taskErr } = await supabase
      .from('tasks')
      .select('status, template_id')
      .eq('id', taskId)
      .eq('user_id', userId)
      .maybeSingle()

    if (taskErr) {
      throw new Error(`任务读取失败: ${taskErr.message}`)
    }
    if (!task) {
      return jsonResponse({ error: 'task not found' }, 404)
    }
    if (task.status === 'cancelled') {
      return jsonResponse({ error: '任务已取消', task_id: taskId }, 409)
    }
    if (task.status !== 'summarizing') {
      return jsonResponse({ error: '任务状态不允许生成纪要', task_id: taskId }, 409)
    }

    // 读取用户选择的模板，作为额外要求拼到系统提示词中；模板缺失时回退默认提示词
    let systemPrompt = SYSTEM_PROMPT
    if (task.template_id) {
      const { data: template, error: templateErr } = await supabase
        .from('templates')
        .select('prompt')
        .eq('id', task.template_id)
        .maybeSingle()
      if (templateErr) {
        console.warn(`[summarize] 模板读取失败，使用默认提示词: ${templateErr.message}`)
      } else if (typeof template?.prompt === 'string' && template.prompt.trim()) {
        systemPrompt = `${SYSTEM_PROMPT}\n\n用户选择的会议模板要求：\n${template.prompt.trim()}`
      }
    }

    // 2. 读取该任务的所有转录片段
    const { data: segments, error: segErr } = await supabase
      .from('transcript_segments')
      .select('text, speaker')
      .eq('task_id', taskId)
      .order('start_time', { ascending: true })

    if (segErr) {
      throw new Error(`读取转录片段失败: ${segErr.message}`)
    }
    if (!segments || segments.length === 0) {
      throw new Error('该任务没有转录内容，请先完成转录')
    }

    // 3. 拼接完整转录文本
    const fullText = segments
      .map((s) => (s.speaker ? `${s.speaker}: ${s.text}` : s.text))
      .join('\n')
    console.log(`[summarize] 转录文本长度: ${fullText.length} 字`)

    // 4. 更新进度；若任务已取消则停止
    const { data: progressRows } = await supabase
      .from('tasks')
      .update({ progress: 80, current_step: 'summarizing', updated_at: new Date().toISOString() })
      .eq('id', taskId)
      .eq('user_id', userId)
      .neq('status', 'cancelled')
      .select('id')

    if (!progressRows || progressRows.length === 0) {
      return jsonResponse({ error: '任务已取消', task_id: taskId }, 409)
    }

    // 5. 调 DeepSeek 提炼纪要
    const deepseekKey = Deno.env.get('DEEPSEEK_API_KEY')!
    const chatRes = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${deepseekKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        response_format: { type: 'json_object' },
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `请为以下转录文本生成会议纪要：\n\n${fullText}` },
        ],
      }),
    })

    if (!chatRes.ok) {
      const errText = await chatRes.text()
      throw new Error(`DeepSeek 请求失败: ${chatRes.status} ${errText}`)
    }

    const chatJson = await chatRes.json()
    const content = chatJson.choices?.[0]?.message?.content
    if (!content) {
      throw new Error('DeepSeek 返回内容为空')
    }
    console.log(`[summarize] DeepSeek 返回，tokens: ${chatJson.usage?.total_tokens}`)

    // 6. 解析 DeepSeek 返回的 JSON 字符串
    let minutesData: any
    try {
      minutesData = JSON.parse(content)
    } catch (_) {
      throw new Error(`DeepSeek 返回的 JSON 无法解析: ${content.slice(0, 200)}`)
    }

    // 统一字段类型，逐项归一化，避免模型返回字符串/空项时前端渲染报错
    const summaryText = typeof minutesData.summary === 'string' ? minutesData.summary.trim() : ''
    const keyPoints = normalizeKeyPoints(minutesData.key_points)
    const todos = normalizeTodos(minutesData.todos)
    const decisions = normalizeDecisions(minutesData.decisions)

    // 7. 写库前再检查一次取消状态
    const { data: current } = await supabase
      .from('tasks')
      .select('status')
      .eq('id', taskId)
      .eq('user_id', userId)
      .single()
    if (current?.status === 'cancelled') {
      return jsonResponse({ error: '任务已取消', task_id: taskId }, 409)
    }

    // 8. 以 task_id 为唯一键幂等写入（迁移中已加唯一索引），避免并发产生重复纪要
    const { error: upsertErr } = await supabase.from('minutes').upsert({
      task_id: taskId,
      summary: summaryText,
      key_points: keyPoints,
      todos,
      decisions,
    }, { onConflict: 'task_id' })
    if (upsertErr) {
      throw new Error(`写入纪要失败: ${upsertErr.message}`)
    }

    // 9. 更新 tasks 表：任务完成；已取消则回滚为未完成状态，不覆盖 cancelled
    const summaryPreview = summaryText.slice(0, 100) + (summaryText.length > 100 ? '...' : '')
    const { data: doneRows, error: doneErr } = await supabase
      .from('tasks')
      .update({
        status: 'completed',
        progress: 100,
        current_step: null,
        summary_preview: summaryPreview,
        updated_at: new Date().toISOString(),
      })
      .eq('id', taskId)
      .eq('user_id', userId)
      .neq('status', 'cancelled')
      .select('id')

    if (doneErr) throw new Error(`更新任务状态失败: ${doneErr.message}`)
    if (!doneRows || doneRows.length === 0) {
      return jsonResponse({ error: '任务已取消', task_id: taskId }, 409)
    }

    console.log('[summarize] 完成')

    return jsonResponse({
      message: 'summarization complete',
      task_id: taskId,
      summary_length: summaryText.length,
      key_points_count: keyPoints.length,
      todos_count: todos.length,
      decisions_count: decisions.length,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[summarize] 错误:', message)

    // 出错时把任务状态标记为 failed；任务已取消则不改
    if (taskId && userId) {
      try {
        const supabase = createAdminClient()
        await supabase
          .from('tasks')
          .update({
            status: 'failed',
            error_message: message || 'Unknown error',
            updated_at: new Date().toISOString(),
          })
          .eq('id', taskId)
          .eq('user_id', userId)
          .neq('status', 'cancelled')
      } catch (_) {
        // 忽略清理时的错误
      }
    }

    return jsonResponse({ error: message || 'Unknown error' }, 500)
  }
})

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
