import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import TaskListView from '../../src/views/TaskListView.vue'
import { installStorage, installTables } from '../helpers/fakeSupabase'
import { makeProject, makeTask } from '../helpers/fixtures'
import { readBlob } from '../helpers/blob'
import { mountWithRouter } from '../helpers/mountWithRouter'

const projects = [makeProject({ id: 'p1', name: '产品会议' }), makeProject({ id: 'p2', name: '客户访谈' })]

function buildTasks() {
  const statuses = ['completed', 'transcribing', 'failed', 'cancelled']
  return Array.from({ length: 12 }, (_, i) => {
    const status = statuses[i % statuses.length]
    return makeTask({
      id: `t${i}`,
      title: i < 3 ? `产品周会 ${i}` : `任务 ${i}`,
      status,
      progress: status === 'completed' ? 100 : 30,
      project_id: i % 2 === 0 ? 'p1' : 'p2',
      project: i % 2 === 0 ? projects[0] : projects[1],
      audio_duration: i * 60,
      created_at: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
    })
  })
}

async function mountList(tables: Record<string, any>, storageOverrides: Record<string, any> = {}) {
  const calls = installTables(tables)
  const storage = installStorage(storageOverrides)
  const { wrapper, router } = await mountWithRouter(TaskListView, {}, '/tasks')
  await flushPromises()
  return { wrapper, router, calls, storage }
}

describe('TaskListView', () => {
  beforeEach(() => {
    window.confirm = vi.fn(() => true)
    window.alert = vi.fn()
  })

  it('展示总数、分页与筛选摘要', async () => {
    const { wrapper } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    expect(wrapper.find('.filter-summary').text()).toContain('显示 12 / 12 个任务')
    expect(wrapper.findAll('.data-table tbody tr')).toHaveLength(10)
    expect(wrapper.find('.page-info').text()).toBe('1 / 2')
    expect((wrapper.vm as any).totalPages).toBe(2)
  })

  it('搜索标题/摘要并重置页码，清空筛选可恢复', async () => {
    const { wrapper } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    await wrapper.find('input[type="search"]').setValue('周会')
    expect((wrapper.vm as any).filteredTasks).toHaveLength(3)
    expect(wrapper.find('.filter-summary').text()).toContain('显示 3 / 12 个任务')

    await wrapper.find('.clear-filters').trigger('click')
    expect((wrapper.vm as any).filteredTasks).toHaveLength(12)
    expect((wrapper.vm as any).searchQuery).toBe('')
  })

  it('按状态与项目筛选', async () => {
    const { wrapper } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    await wrapper.findAll('select')[0].setValue('cancelled')
    expect((wrapper.vm as any).filteredTasks).toHaveLength(3)
    expect((wrapper.vm as any).filteredTasks.every((t: any) => t.status === 'cancelled')).toBe(true)

    await wrapper.findAll('select')[0].setValue('')
    await wrapper.findAll('select')[1].setValue('p1')
    expect((wrapper.vm as any).filteredTasks).toHaveLength(6)
  })

  it('支持按录音时长倒序与页码切换', async () => {
    const { wrapper } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    await wrapper.findAll('select')[2].setValue('duration_desc')
    expect((wrapper.vm as any).filteredTasks[0].audio_duration).toBe(11 * 60)

    await wrapper.find('button[aria-label="下一页"]').trigger('click')
    expect((wrapper.vm as any).currentPage).toBe(2)
    expect(wrapper.findAll('.data-table tbody tr')).toHaveLength(2)
    expect(wrapper.find('.page-info').text()).toBe('2 / 2')
  })

  it('本页全选与取消全选', async () => {
    const { wrapper } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    await wrapper.find('thead .check-btn').trigger('click')
    expect((wrapper.vm as any).selectedIds.size).toBe(10)
    expect(wrapper.find('.selected-count').text()).toContain('已选 10 项')

    await wrapper.find('thead .check-btn').trigger('click')
    expect((wrapper.vm as any).selectedIds.size).toBe(0)
  })

  it('跨页选择后可以一键清空，并为图标操作提供任务名称', async () => {
    const { wrapper } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    await wrapper.find('thead .check-btn').trigger('click')
    await wrapper.find('button[aria-label="下一页"]').trigger('click')
    await wrapper.find('thead .check-btn').trigger('click')
    expect((wrapper.vm as any).selectedIds.size).toBe(12)
    expect(wrapper.find('.selected-count').text()).toContain('12')
    const rowTitle = wrapper.find('.data-table tbody tr .task-title-cell').text()
    expect(wrapper.find('.data-table tbody tr .action-btn').attributes('aria-label')).toBe(`查看${rowTitle}`)

    await wrapper.findAll('.batch-btn').find(b => b.text() === '取消选择')!.trigger('click')
    expect((wrapper.vm as any).selectedIds.size).toBe(0)
    expect(wrapper.find('.batch-actions').exists()).toBe(false)
  })

  it('取消处理会把状态写为 cancelled 而不是 completed', async () => {
    const tasks = buildTasks()
    const { wrapper, calls } = await mountList({
      tasks: { data: tasks, error: null },
      projects: { data: projects, error: null },
    })

    await (wrapper.vm as any).cancelTask('t1')
    const update = calls.find((c) => c.table === 'tasks' && c.method === 'update')
    expect(update?.args[0]).toMatchObject({ status: 'cancelled' })
    expect(tasks.find((t) => t.id === 't1')!.status).toBe('cancelled')
  })

  it('删除失败提示错误且不移除任务', async () => {
    const { wrapper } = await mountList({
      tasks: [{ data: buildTasks(), error: null }, { data: null, error: { message: 'permission denied' } }],
      projects: { data: projects, error: null },
    })

    await (wrapper.vm as any).deleteTask('t0')
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('permission denied'))
    expect((wrapper.vm as any).tasks).toHaveLength(12)
  })

  it('删除成功后本地移除任务并清理私有音频', async () => {
    const { wrapper, storage } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    await (wrapper.vm as any).deleteTask('t0')
    expect((wrapper.vm as any).tasks).toHaveLength(11)
    expect(storage.remove).toHaveBeenCalledWith(['u1/meeting.mp3'])
    expect(window.alert).not.toHaveBeenCalled()
  })

  it('音频清理失败时仍删除任务记录并提示用户', async () => {
    const { wrapper } = await mountList(
      {
        tasks: { data: buildTasks(), error: null },
        projects: { data: projects, error: null },
      },
      { remove: vi.fn().mockResolvedValue({ data: null, error: { message: 'storage denied' } }) },
    )

    await (wrapper.vm as any).deleteTask('t0')
    expect((wrapper.vm as any).tasks).toHaveLength(11)
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('音频文件清理失败'))
  })

  it('批量删除按每个任务清理音频并汇总失败项', async () => {
    const { wrapper, storage } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    await wrapper.find('thead .check-btn').trigger('click')
    await (wrapper.vm as any).batchDelete()
    expect((wrapper.vm as any).tasks).toHaveLength(2)
    expect(storage.remove).toHaveBeenCalledTimes(10)
    expect(window.alert).not.toHaveBeenCalled()
  })

  it('加载失败展示可重试的错误态', async () => {
    const { wrapper } = await mountList({
      tasks: { data: null, error: { message: 'network down' } },
      projects: { data: [], error: null },
    })

    expect(wrapper.find('[role="alert"].empty-state').text()).toContain('任务暂时无法加载')
    expect(wrapper.find('[role="alert"] button').text()).toContain('重新加载')
    expect(wrapper.find('.data-table').exists()).toBe(false)
  })

  it('导出任务生成包含标题、摘要与状态的 Markdown', async () => {
    const { wrapper } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    let captured: Blob | null = null
    ;(URL.createObjectURL as any).mockImplementation((blob: Blob) => {
      captured = blob
      return 'blob:export'
    })

    ;(wrapper.vm as any).exportTask((wrapper.vm as any).tasks[0])
    const text = await readBlob(captured as unknown as Blob)

    expect(text).toContain('# 产品周会 0')
    expect(text).toContain('## 摘要')
    expect(text).toContain('状态: 已完成')
  })

  it('导出 Markdown 时会清洗 Windows 文件名非法字符', async () => {
    const { wrapper } = await mountList({
      tasks: { data: buildTasks(), error: null },
      projects: { data: projects, error: null },
    })

    let downloadName = ''
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadName = this.download
    })

    ;(wrapper.vm as any).exportTask({
      ...(wrapper.vm as any).tasks[0],
      title: '周会: Q3/Q4?* <终版>',
    })

    expect(downloadName).toBe('周会_ Q3_Q4__ _终版_.md')
    clickSpy.mockRestore()
  })
})
