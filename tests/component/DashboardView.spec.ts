import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import DashboardView from '../../src/views/DashboardView.vue'
import { takePendingAudioFile } from '../../src/lib/pendingAudio'
import { fakeClient, createBuilder, installTables, installStorage } from '../helpers/fakeSupabase'
import { makeProject, makeTask, makeTemplate } from '../helpers/fixtures'
import { mountWithRouter } from '../helpers/mountWithRouter'

async function mountDashboard(tables: Record<string, any>) {
  const calls = installTables(tables)
  const { wrapper, router } = await mountWithRouter(
    DashboardView,
    { global: { stubs: { TodoSummary: true } } },
    '/',
  )
  await flushPromises()
  return { wrapper, router, calls }
}

describe('DashboardView', () => {
  beforeEach(() => {
    takePendingAudioFile()
    installStorage()
  })

  it('统计今日/待处理/已完成并展示最近任务', async () => {
    const now = new Date().toISOString()
    const tasks = [
      makeTask({ id: 't1', title: '今天完成', status: 'completed', created_at: now }),
      makeTask({ id: 't2', title: '今天处理中', status: 'transcribing', created_at: now, progress: 30 }),
      makeTask({ id: 't3', title: '旧失败任务', status: 'failed', created_at: '2020-01-01T00:00:00.000Z' }),
    ]
    const { wrapper } = await mountDashboard({
      tasks: { data: tasks, error: null },
      templates: { data: [makeTemplate()], error: null },
      projects: { data: [makeProject()], error: null },
    })

    expect((wrapper.vm as any).todayCount).toBe(2)
    expect((wrapper.vm as any).pendingCount).toBe(1)
    expect((wrapper.vm as any).completedCount).toBe(1)
    expect(wrapper.findAll('.stat-value').map((n) => n.text())).toEqual(['2', '1', '1'])
    expect(wrapper.findAll('.task-card')).toHaveLength(3)
  })

  it('最近任务最多展示 4 条', async () => {
    const tasks = Array.from({ length: 6 }, (_, i) =>
      makeTask({ id: `t${i}`, title: `任务 ${i}`, created_at: `2026-12-0${i + 1}T00:00:00.000Z` }),
    )
    const { wrapper } = await mountDashboard({
      tasks: { data: tasks, error: null },
      templates: { data: [], error: null },
      projects: { data: [], error: null },
    })

    expect((wrapper.vm as any).recentTasks).toHaveLength(4)
    expect(wrapper.findAll('.task-card')).toHaveLength(4)
  })

  it('加载失败展示错误提示与重试按钮，统计显示占位', async () => {
    const { wrapper } = await mountDashboard({
      tasks: { data: null, error: { message: 'network down' } },
      templates: { data: [], error: null },
      projects: { data: [], error: null },
    })

    expect(wrapper.find('.load-error').text()).toContain('数据暂时无法加载')
    expect(wrapper.findAll('.stat-value').map((n) => n.text())).toEqual(['—', '—', '—'])
    expect(wrapper.find('.load-error button').text()).toContain('重新加载')
  })

  it('重试成功后恢复数据与统计', async () => {
    let tasksResult: any = { data: null, error: { message: 'boom' } }
    fakeClient.from.mockImplementation((table: string) => {
      if (table === 'tasks') return createBuilder(tasksResult)
      return createBuilder({ data: [], error: null })
    })

    const { wrapper } = await mountWithRouter(
      DashboardView,
      { global: { stubs: { TodoSummary: true } } },
      '/',
    )
    await flushPromises()
    expect(wrapper.find('.load-error').exists()).toBe(true)

    tasksResult = { data: [makeTask({ created_at: new Date().toISOString() })], error: null }
    await wrapper.find('.load-error button').trigger('click')
    await flushPromises()

    expect(wrapper.find('.load-error').exists()).toBe(false)
    expect(wrapper.findAll('.stat-value')[0].text()).toBe('1')
  })

  it('从工作台导入文件会交给新建页并跳转', async () => {
    const { wrapper, router } = await mountDashboard({
      tasks: { data: [], error: null },
      templates: { data: [], error: null },
      projects: { data: [], error: null },
    })

    const file = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' })
    const fileInput = wrapper.find('input[type="file"]')
    Object.defineProperty(fileInput.element, 'files', { value: [file], configurable: true })
    await fileInput.trigger('change')
    await flushPromises()

    expect(takePendingAudioFile()?.name).toBe('meeting.mp3')
    expect(router.currentRoute.value.path).toBe('/new')
  })

  it('点击快捷模板带上模板参数跳转新建页', async () => {
    const template = makeTemplate({ id: 'tpl1', name: '复盘总结' })
    const { wrapper, router } = await mountDashboard({
      tasks: { data: [], error: null },
      templates: { data: [template], error: null },
      projects: { data: [], error: null },
    })

    await wrapper.find('.template-card').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/new')
    expect(router.currentRoute.value.query).toMatchObject({ template: 'tpl1', tpl_name: '复盘总结' })
  })

  it('展示与实际服务一致的 ASR/LLM 模型名称', async () => {
    const { wrapper } = await mountDashboard({
      tasks: { data: [], error: null },
      templates: { data: [], error: null },
      projects: { data: [], error: null },
    })

    expect(wrapper.find('.model-status').text()).toContain('Paraformer-v2')
    expect(wrapper.find('.model-status').text()).toContain('DeepSeek')
    expect(wrapper.find('.model-status').text()).not.toContain('SenseVoiceSmall')
    expect(wrapper.find('.model-status').text()).not.toContain('Qwen3-8B')
  })

  it('无任务时展示空状态', async () => {
    const { wrapper } = await mountDashboard({
      tasks: { data: [], error: null },
      templates: { data: [], error: null },
      projects: { data: [], error: null },
    })

    expect(wrapper.find('.empty-state').text()).toContain('还没有任务')
  })
})
