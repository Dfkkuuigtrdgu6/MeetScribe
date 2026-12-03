import { corsHeaders } from '../_shared/cors.ts'
import { authenticateRequest } from '../_shared/auth.ts'
import { createAdminClient } from '../_shared/supabaseClient.ts'

// 与前端 2 分钟音频上限匹配：最多轮询 26 次 × 5 秒 ≈ 130 秒，
// 必须小于 Supabase Edge Function 150 秒的请求空闲超时。
const MAX_POLL_ATTEMPTS = 26
const POLL_INTERVAL_MS = 5000

Deno.serve(async (req) => {
  // 浏览器 CORS 预检请求
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  let taskId: string | null = null
  let userId: string | null = null

  try {
    // 1. 解析前端传来的 task_id（只解析一次，catch 里直接复用）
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

    console.log(`[transcribe] 开始处理任务: ${taskId}`)

    const supabase = createAdminClient()
    const { data: task, error: taskErr } = await supabase
      .from('tasks')
      .select('audio_storage_path, language, speaker_separation, status')
      .eq('id', taskId)
      .eq('user_id', userId)
      .maybeSingle()

    if (taskErr) {
      throw new Error(`任务读取失败: ${taskErr.message}`)
    }
    if (!task) {
      return jsonResponse({ error: 'task not found' }, 404)
    }
    if (!task.audio_storage_path) {
      throw new Error('该任务未上传音频文件')
    }
    // 即使用户拥有该任务，也只能读取自己目录下的音频对象；
    // 防止通过伪造 audio_storage_path 让 service role 为他人音频生成签名 URL。
    if (!task.audio_storage_path.startsWith(`${userId}/`)) {
      return jsonResponse({ error: 'forbidden' }, 403)
    }
    if (task.status !== 'queued') {
      return jsonResponse({ error: '任务已在处理中或状态不允许重新识别', task_id: taskId }, 409)
    }

    // 原子认领：只有 queued 才能进入 transcribing，避免重复提交 ASR 任务
    const { data: claimed, error: claimErr } = await supabase
      .from('tasks')
      .update({
        status: 'transcribing',
        progress: 10,
        current_step: 'transcribing',
        updated_at: new Date().toISOString(),
      })
      .eq('id', taskId)
      .eq('user_id', userId)
      .eq('status', 'queued')
      .select('id')

    if (claimErr) throw new Error(`更新任务状态失败: ${claimErr.message}`)
    if (!claimed || claimed.length === 0) {
      return jsonResponse({ error: '任务已在处理中', task_id: taskId }, 409)
    }

    // 3. 生成音频的签名 URL（有效期 2 小时，供 Paraformer 下载）
    const { data: signed, error: signErr } = await supabase.storage
      .from('audio')
      .createSignedUrl(task.audio_storage_path, 60 * 60 * 2)

    if (signErr || !signed?.signedUrl) {
      throw new Error(`生成音频签名 URL 失败: ${signErr?.message}`)
    }
    const audioUrl = signed.signedUrl
    console.log('[transcribe] 音频签名 URL 已生成')

    // 4. 提交 Paraformer 任务
    const dashscopeKey = Deno.env.get('DASHSCOPE_API_KEY')!
    const submitRes = await fetch(
      'https://dashscope.aliyuncs.com/api/v1/services/audio/asr/transcription',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${dashscopeKey}`,
          'Content-Type': 'application/json',
          'X-DashScope-Async': 'enable',
        },
        body: JSON.stringify({
          model: 'paraformer-v2',
          input: { file_urls: [audioUrl] },
          parameters: {
            channel_id: [0],
            language_hints: [task.language === 'auto' ? 'zh' : task.language],
            diarization_enabled: task.speaker_separation === true,
            ...(task.speaker_separation ? { speaker_count: 2 } : {}),
          },
        }),
      },
    )

    const submitJson = await submitRes.json()
    if (!submitRes.ok || submitJson.output?.task_status === 'FAILED') {
      throw new Error(`Paraformer 提交失败: ${JSON.stringify(submitJson)}`)
    }

    const paraformerTaskId = submitJson.output.task_id
    console.log(`[transcribe] Paraformer 任务已提交: ${paraformerTaskId}`)

    // 5. 轮询任务状态
    let transcriptionUrl: string | null = null

    for (let attempt = 1; attempt <= MAX_POLL_ATTEMPTS; attempt++) {
      await sleep(POLL_INTERVAL_MS)

      const queryRes = await fetch(
        `https://dashscope.aliyuncs.com/api/v1/tasks/${paraformerTaskId}`,
        {
          headers: { 'Authorization': `Bearer ${dashscopeKey}` },
        },
      )
      const queryJson = await queryRes.json()
      const status = queryJson.output?.task_status

      console.log(`[transcribe] 轮询第 ${attempt} 次, 状态: ${status}`)

      // 更新进度；若任务已被取消，update 返回 0 行，立即停止
      const progress = Math.min(60, 10 + Math.floor((attempt / 20) * 50))
      const { data: progressRows } = await supabase
        .from('tasks')
        .update({ progress, updated_at: new Date().toISOString() })
        .eq('id', taskId)
        .eq('user_id', userId)
        .neq('status', 'cancelled')
        .select('id')

      if (!progressRows || progressRows.length === 0) {
        return jsonResponse({ error: '任务已取消', task_id: taskId }, 409)
      }

      if (status === 'SUCCEEDED') {
        transcriptionUrl = queryJson.output.results?.[0]?.transcription_url
        if (!transcriptionUrl) {
          throw new Error('Paraformer 返回成功但缺少 transcription_url')
        }
        break
      }

      if (status === 'FAILED') {
        const errMsg = queryJson.output?.message || 'Paraformer 处理失败'
        throw new Error(`Paraformer 失败: ${errMsg}`)
      }

      // PENDING 或 RUNNING 继续等
    }

    if (!transcriptionUrl) {
      throw new Error('Paraformer 处理超时（超过约 2 分钟未完成），请缩短音频后重试')
    }

    // 写库前再检查一次取消状态，避免取消后仍写入结果
    const { data: current } = await supabase
      .from('tasks')
      .select('status')
      .eq('id', taskId)
      .eq('user_id', userId)
      .single()
    if (current?.status === 'cancelled') {
      return jsonResponse({ error: '任务已取消', task_id: taskId }, 409)
    }

    // 6. 下载转录结果 JSON
    console.log('[transcribe] 下载转录结果 JSON')
    const transcriptRes = await fetch(transcriptionUrl)
    if (!transcriptRes.ok) {
      throw new Error(`下载转录 JSON 失败: ${transcriptRes.status}`)
    }
    const transcriptJson = await transcriptRes.json()

    // 7. 解析 sentences，转换成数据库需要的格式
    const sentences = transcriptJson.transcripts?.[0]?.sentences ?? []
    if (sentences.length === 0) {
      throw new Error('转录结果为空，未识别出任何句子')
    }

    console.log(`[transcribe] 识别到 ${sentences.length} 个句子，开始写入数据库`)

    // 先清空该任务旧的转录记录（避免重试时重复插入）
    await supabase.from('transcript_segments').delete().eq('task_id', taskId)

    const segmentsToInsert = sentences.map((s: any) => {
      const speakerIndex = typeof s.speaker_id === 'number'
        ? s.speaker_id
        : parseInt(s.speaker_id ?? '0', 10) || 0
      return {
        task_id: taskId,
        speaker: task.speaker_separation ? `发言人 ${speakerIndex + 1}` : null,
        speaker_index: speakerIndex,
        start_time: (s.begin_time ?? 0) / 1000, // 毫秒 → 秒
        end_time: (s.end_time ?? 0) / 1000,
        text: s.text ?? '',
      }
    })

    // 批量插入（分批以避免单次插入过大）
    const BATCH_SIZE = 100
    for (let i = 0; i < segmentsToInsert.length; i += BATCH_SIZE) {
      const batch = segmentsToInsert.slice(i, i + BATCH_SIZE)
      const { error: insertErr } = await supabase.from('transcript_segments').insert(batch)
      if (insertErr) {
        throw new Error(`写入转录片段失败: ${insertErr.message}`)
      }
    }

    // 8. 更新任务状态：进入下一步（提炼纪要）；已取消则不覆盖
    const { data: doneRows, error: doneErr } = await supabase
      .from('tasks')
      .update({
        status: 'summarizing',
        progress: 70,
        current_step: 'summarizing',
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

    console.log(`[transcribe] 完成，共写入 ${segmentsToInsert.length} 条记录`)

    return jsonResponse({
      message: 'transcription complete',
      task_id: taskId,
      sentence_count: segmentsToInsert.length,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[transcribe] 错误:', message)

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

// 辅助函数：统一格式的 JSON 响应
function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// 辅助函数：等待指定毫秒数
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
