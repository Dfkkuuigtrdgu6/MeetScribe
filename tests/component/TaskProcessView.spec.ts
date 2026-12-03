import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import TaskProcessView from '../../src/views/TaskProcessView.vue'
import { fakeClient, findCall, installTables } from '../helpers/fakeSupabase'
import { makeTask } from '../helpers/fixtures'
import { mountWithRouter } from '../helpers/mountWithRouter'

async function mountProcess(taskOverrides: Record<string, any> = {}, tables: Record<string, any> = {}) {
  const calls = installTables({
    tasks: tables.tasks ?? { data: makeTask(taskOverrides), error: null },
    transcript_segments: tables.segments ?? { data: [], error: null },
  })
  const { wrapper, router } = await mountWithRouter(
    TaskProcessView,
    { props: { id: 't1' } },
    '/tasks/t1/process',
  )
  await flushPromises()
  return { wrapper, router, calls }
}

describe('TaskProcessView', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('已完成任务两个步骤都显示已完成', async () => {
    const { wrapper } = await mountProcess({ status: 'completed', progress: 100 })
    expect(wrapper.findAll('.step-item.done')).toHaveLength(2)
    expect(wrapper.text()).toContain('已完成')
    expect(wrapper.find('.completed-section').exists()).toBe(true)
  })

  it('识别中时第一步为 active 且展示进度', async () => {
    const { wrapper } = await mountProcess({ status: 'completed' })
    ;(wrapper.vm as any).task.status = 'transcribing'
    ;(wrapper.vm as any).task.progress = 30
    await nextTick()

    const active = wrapper.find('.step-item.active')
    expect(active.exists()).toBe(true)
    expect(active.text()).toContain('30%')
    expect((wrapper.vm as any).stepStatuses[1].state).toBe('pending')
  })

  it('失败任务展示错误原因与重试入口，重试会重置为 queued', async () => {
    const { wrapper, calls } = await mountProcess({ status: 'failed', error_message: 'Paraformer 超时' })
    expect(wrapper.find('.error-section').text()).toContain('Paraformer 超时')
    expect(wrapper.find('.retry-btn').exists()).toBe(true)

    await (wrapper.vm as any).retryTask()
    await flushPromises()

    expect(findCall(calls, 'tasks', 'update')?.args[0]).toMatchObject({ status: 'queued' })
    expect(fakeClient.functions.invoke).toHaveBeenCalledWith('transcribe', { body: { task_id: 't1' } })
  })

  it('取消处理写入 cancelled 并跳转详情页', async () => {
    const { wrapper, router, calls } = await mountProcess({ status: 'completed' })
    await (wrapper.vm as any).cancelTask()
    await flushPromises()

    expect(findCall(calls, 'tasks', 'update')?.args[0]).toMatchObject({ status: 'cancelled' })
    expect(router.currentRoute.value.fullPath).toBe('/tasks/t1')
  })

  it('轮询到 summarizing 只触发一次 summarize，完成后停止', async () => {
    vi.useFakeTimers()
    const task = makeTask({ status: 'queued', progress: 0 })
    const { wrapper } = await mountProcess({}, {
      tasks: [
        { data: task, error: null },
        { data: { status: 'summarizing', progress: 70, error_message: null }, error: null },
        { data: { status: 'summarizing', progress: 70, error_message: null }, error: null },
        { data: { status: 'completed', progress: 100, error_message: null }, error: null },
      ],
    })

    await flushPromises()
    expect(fakeClient.functions.invoke).toHaveBeenCalledWith('transcribe', { body: { task_id: 't1' } })
    expect(fakeClient.functions.invoke).toHaveBeenCalledWith('summarize', { body: { task_id: 't1' } })
    expect(fakeClient.functions.invoke).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(2000)
    await flushPromises()
    expect(fakeClient.functions.invoke).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(2000)
    await flushPromises()
    expect((wrapper.vm as any).task.status).toBe('completed')
    expect(wrapper.find('.completed-section').exists()).toBe(true)
  })
})
