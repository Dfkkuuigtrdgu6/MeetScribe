export function makeTask(overrides: Record<string, any> = {}) {
  return {
    id: 't1',
    user_id: 'u1',
    title: '产品评审会',
    status: 'completed',
    project_id: null,
    audio_file_name: 'meeting.mp3',
    audio_file_size: 1024,
    audio_duration: 125,
    audio_url: null,
    audio_storage_path: 'u1/meeting.mp3',
    language: 'auto',
    speaker_separation: false,
    template_id: null,
    notes: null,
    summary_preview: '本次会议确认了版本发布计划。',
    progress: 100,
    current_step: null,
    error_message: null,
    created_at: '2026-12-03T01:00:00.000Z',
    updated_at: '2026-12-03T01:10:00.000Z',
    ...overrides,
  }
}

export function makeProject(overrides: Record<string, any> = {}) {
  return {
    id: 'p1',
    user_id: 'u1',
    name: '产品会议',
    color: '#3b82f6',
    created_at: '2026-11-01T00:00:00.000Z',
    ...overrides,
  }
}

export function makeTemplate(overrides: Record<string, any> = {}) {
  return {
    id: 'tpl1',
    user_id: 'u1',
    name: '会议纪要',
    prompt: '生成会议纪要',
    description: '适合正式会议',
    icon: 'file-text',
    created_at: '2026-11-01T00:00:00.000Z',
    ...overrides,
  }
}

export function makeSegments() {
  return [
    {
      id: 's1',
      task_id: 't1',
      speaker: '发言人 1',
      speaker_index: 0,
      start_time: 0,
      end_time: 10,
      text: '我们先确认预算和排期。',
      created_at: '2026-12-03T01:00:00.000Z',
    },
    {
      id: 's2',
      task_id: 't1',
      speaker: '发言人 2',
      speaker_index: 1,
      start_time: 10,
      end_time: 20,
      text: '下周完成开发，月底上线。',
      created_at: '2026-12-03T01:00:00.000Z',
    },
  ]
}

export function makeMinutes() {
  return {
    id: 'm1',
    task_id: 't1',
    summary: '会议确认预算与排期。',
    key_points: [
      { id: '1', text: '预算已确认' },
      { id: '2', text: '月底上线' },
    ],
    todos: [
      { id: '1', text: '完成开发', assignee: '张三', due_date: '2026-12-20', done: false },
      { id: '2', text: '准备发布材料', assignee: '', due_date: '', done: true },
    ],
    decisions: [{ id: '1', text: '按原计划月底上线' }],
    notes: null,
    version: 1,
    created_at: '2026-12-03T01:10:00.000Z',
  }
}
