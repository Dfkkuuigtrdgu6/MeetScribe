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

  it('刷新进入 transcribing 只恢复轮询，不重复触发 transcribe', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountProcess({ status: 'transcribing', progress: 30 })

    expect(fakeClient.functions.invoke).not.toHaveBeenCalled()
    expect((wrapper.vm as any).task.status).toBe('transcribing')
    expect(wrapper.find('.step-item.active').text()).toContain('30%')
  })

  it('历史 uploading/segmenting 任务进入页面后会恢复轮询与进度', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountProcess({ status: 'segmenting', progress: 50 })

    expect(fakeClient.functions.invoke).not.toHaveBeenCalled()
    expect((wrapper.vm as any).task.status).toBe('segmenting')
    expect((wrapper.vm as any).isProcessing).toBe(true)
    expect(wrapper.text()).toContain('正在整理转写分段')
    expect(wrapper.find('.step-item.active').text()).toContain('50%')

    await vi.advanceTimersByTimeAsync(2000)
    await flushPromises()
    expect(fakeClient.functions.invoke).not.toHaveBeenCalled()
  })

  it('失败发生在第二步时，第一步已完成、第二步标红', async () => {
    const { wrapper } = await mountProcess({
      status: 'failed',
      current_step: 'summarizing',
      progress: 75,
      error_message: 'DeepSeek 超时',
    })

    expect(wrapper.findAll('.step-item.done')).toHaveLength(1)
    expect(wrapper.findAll('.step-item.failed')).toHaveLength(1)
    expect(wrapper.findAll('.step-item.failed')[0].text()).toContain('失败')
  })

  it('已取消任务展示取消说明与重新处理入口', async () => {
    const { wrapper } = await mountProcess({ status: 'cancelled' })

    expect(wrapper.find('.cancelled-section').exists()).toBe(true)
    expect(wrapper.find('.cancelled-section').text()).toContain('任务已取消')
    expect(wrapper.find('.cancelled-section .retry-btn').text()).toContain('重新处理')
  })

  it('轮询超过 90 次会停止并提示处理超时', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountProcess({ status: 'transcribing', progress: 30 })

    for (let i = 0; i < 90; i++) {
      await vi.advanceTimersByTimeAsync(2000)
      await flushPromises()
    }
    await nextTick()

    expect(wrapper.text()).toContain('处理超时')
    expect(wrapper.find('.error-section').exists()).toBe(true)
  })

  it('取消失败时保留页面并提示错误', async () => {
    const { wrapper, router } = await mountProcess({}, {
      tasks: [
        { data: makeTask({ status: 'completed' }), error: null },
        { data: null, error: { message: 'cancel failed' } },
      ],
    })

    await (wrapper.vm as any).cancelTask()
    await flushPromises()

    expect((wrapper.vm as any).errorMessage).toContain('取消失败')
    expect((wrapper.vm as any).isError).toBe(true)
    expect(router.currentRoute.value.fullPath).toBe('/tasks/t1/process')
  })

  it('重试写库失败时提示错误且不触发 transcribe', async () => {
    const { wrapper } = await mountProcess({}, {
      tasks: [
        { data: makeTask({ status: 'failed', error_message: '原始错误' }), error: null },
        { data: null, error: { message: 'retry failed' } },
      ],
    })

    await (wrapper.vm as any).retryTask()
    await flushPromises()

    expect((wrapper.vm as any).errorMessage).toContain('重试失败')
    expect(fakeClient.functions.invoke).not.toHaveBeenCalled()
  })
})
