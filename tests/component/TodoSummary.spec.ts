import { describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import TodoSummary from '../../src/components/TodoSummary.vue'
import { findCall, installTables } from '../helpers/fakeSupabase'
import { mountWithRouter } from '../helpers/mountWithRouter'

const todos = [
  { id: '1', text: '完成开发', assignee: '张三', due_date: '2026-12-20', done: false },
  { id: '2', text: '准备发布材料', assignee: '', due_date: '', done: true },
]

function minutesRows() {
  return [{ id: 'm1', task_id: 't1', todos }]
}

async function mountSummary(overrides: Record<string, any> = {}) {
  const calls = installTables({
    minutes: overrides.minutes ?? [
      { data: minutesRows(), error: null },
      { data: { id: 'm1', todos }, error: null },
      { data: null, error: null },
    ],
    tasks: overrides.tasks ?? { data: [{ id: 't1', title: '产品周会' }], error: null },
  })
  const { wrapper, router } = await mountWithRouter(TodoSummary, {}, '/')
  await flushPromises()
  return { wrapper, router, calls }
}

describe('TodoSummary', () => {
  it('按未完成/已完成分组并展示来源任务', async () => {
    const { wrapper } = await mountSummary()

    expect(wrapper.find('.badge').text()).toContain('1 项待办')
    expect(wrapper.findAll('.todo-summary-item:not(.done)')).toHaveLength(1)
    expect(wrapper.text()).toContain('完成开发')
    expect(wrapper.text()).toContain('产品周会')
    expect(wrapper.text()).toContain('已完成 (1)')
  })

  it('点击圆点切换完成状态并写回 minutes.todos', async () => {
    const { wrapper, calls } = await mountSummary()
    const first = wrapper.find('.todo-status')
    await first.trigger('click')
    await flushPromises()

    expect((wrapper.vm as any).todos[0].done).toBe(true)
    const update = findCall(calls, 'minutes', 'update')
    expect(update?.args[0].todos[0].done).toBe(true)
  })

  it('更新失败时回滚本地状态', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { wrapper } = await mountSummary({
      minutes: [
        { data: minutesRows(), error: null },
        { data: { id: 'm1', todos }, error: null },
        { data: null, error: { message: 'denied' } },
      ],
    })

    await wrapper.find('.todo-status').trigger('click')
    await flushPromises()

    expect((wrapper.vm as any).todos[0].done).toBe(false)
    expect(consoleError).toHaveBeenCalled()
  })

  it('点击待办跳转到对应任务详情', async () => {
    const { wrapper, router } = await mountSummary()
    await wrapper.find('.todo-text').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe('/tasks/t1')
  })

  it('加载失败时展示可重试错误态，而不是误报全部完成', async () => {
    const { wrapper } = await mountSummary({
      minutes: { data: null, error: { message: 'boom' } },
      tasks: { data: [], error: null },
    })

    expect(wrapper.find('[role="alert"]').text()).toContain('待办加载失败')
    expect(wrapper.text()).not.toContain('所有任务都已完成')
    expect(wrapper.find('.retry-btn').text()).toContain('重新加载')
    expect((wrapper.vm as any).loading).toBe(false)
  })

  it('历史字符串待办切换时转换为对象，不会破坏数据', async () => {
    const legacyRows = [{ id: 'm1', task_id: 't1', todos: ['写周报', '整理会议记录'] }]
    const { wrapper, calls } = await mountSummary({
      minutes: [
        { data: legacyRows, error: null },
        { data: { id: 'm1', todos: ['写周报', '整理会议记录'] }, error: null },
        { data: null, error: null },
      ],
    })

    expect(wrapper.text()).toContain('写周报')
    await wrapper.find('.todo-status').trigger('click')
    await flushPromises()

    const update = findCall(calls, 'minutes', 'update')
    expect(update?.args[0].todos[0]).toMatchObject({ text: '写周报', done: true })
    expect(update?.args[0].todos[1]).toMatchObject({ text: '整理会议记录', done: false })
  })

  it('兼容 todos 为 null 的历史数据', async () => {
    const { wrapper } = await mountSummary({
      minutes: [{ data: [{ id: 'm1', task_id: 't1', todos: null }], error: null }],
    })

    expect((wrapper.vm as any).todos).toEqual([])
    expect(wrapper.text()).toContain('所有任务都已完成')
  })
})
