import { describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { Packer } from 'docx'
import JSZip from 'jszip'
import TaskDetailView from '../../src/views/TaskDetailView.vue'
import { findCall, installStorage, installTables } from '../helpers/fakeSupabase'
import { makeMinutes, makeSegments, makeTask } from '../helpers/fixtures'
import { readBlob } from '../helpers/blob'
import { mountWithRouter } from '../helpers/mountWithRouter'

async function mountDetail(
  segmentsData: any[] = makeSegments(),
  minutesQueue?: any,
  segmentsQueue?: any,
  tasksQueue?: any,
) {
  const calls = installTables({
    tasks: tasksQueue ?? { data: makeTask(), error: null },
    transcript_segments: segmentsQueue ?? { data: segmentsData, error: null },
    minutes: minutesQueue ?? { data: makeMinutes(), error: null },
  })
  installStorage()
  const { wrapper, router } = await mountWithRouter(
    TaskDetailView,
    { props: { id: 't1' } },
    '/tasks/t1',
  )
  await flushPromises()
  return { wrapper, router, calls }
}

describe('TaskDetailView', () => {
  it('加载任务信息、状态、摘要与转写片段', async () => {
    const { wrapper } = await mountDetail()

    expect(wrapper.find('.toolbar-title h1').text()).toBe('产品评审会')
    expect(wrapper.find('.status-badge').text()).toContain('已完成')
    expect(wrapper.find('.summary-text').text()).toBe('会议确认预算与排期。')
    expect(wrapper.findAll('.segment')).toHaveLength(2)
  })

  it('任务加载失败时展示可重试错误态，不渲染空三栏', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { wrapper } = await mountDetail(makeSegments(), undefined, undefined, {
      data: null,
      error: { message: 'permission denied' },
    })

    expect(wrapper.find('.load-error').text()).toContain('任务加载失败')
    expect(wrapper.find('.retry-btn').text()).toContain('重新加载')
    expect(wrapper.find('.three-column').exists()).toBe(false)
    expect((wrapper.vm as any).loading).toBe(false)
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('四个纪要页签切换展示要点/待办/决议', async () => {
    const { wrapper } = await mountDetail()

    await wrapper.findAll('.tab-btn').find((b) => b.text() === '要点')!.trigger('click')
    expect(wrapper.findAll('.point-item')).toHaveLength(2)

    await wrapper.findAll('.tab-btn').find((b) => b.text() === '待办')!.trigger('click')
    expect(wrapper.findAll('.todo-item')).toHaveLength(2)
    expect(wrapper.findAll('.todo-item')[1].classes()).toContain('done')

    await wrapper.findAll('.tab-btn').find((b) => b.text() === '决议')!.trigger('click')
    expect(wrapper.findAll('.decision-item')).toHaveLength(1)
  })

  it('编辑模式可修改待办并保存到 minutes', async () => {
    const { wrapper, calls } = await mountDetail()
    await wrapper.findAll('.tab-btn').find((b) => b.text() === '待办')!.trigger('click')
    await wrapper.findAll('button').find((b) => b.text().includes('编辑'))!.trigger('click')

    expect(wrapper.findAll('.todo-check')).toHaveLength(2)
    await wrapper.findAll('.todo-check')[0].trigger('click')
    expect((wrapper.vm as any).minutes.todos[0].done).toBe(true)

    await wrapper.findAll('button').find((b) => b.text().includes('保存'))!.trigger('click')
    await flushPromises()

    const update = findCall(calls, 'minutes', 'update')
    expect(update?.args[0].todos[0].done).toBe(true)
  })

  it('播放和待办按钮提供名称，待办状态随点击更新', async () => {
    const { wrapper } = await mountDetail()
    expect(wrapper.find('.ctrl-btn.play').attributes('aria-label')).toBe('播放音频')
    expect(wrapper.find('input.volume-slider').attributes('aria-label')).toBe('音量')

    await wrapper.findAll('.tab-btn').find(b => b.text() === '待办')!.trigger('click')
    await wrapper.findAll('button').find(b => b.text().includes('编辑'))!.trigger('click')
    const button = wrapper.find('.todo-check')
    expect(button.attributes('aria-label')).toContain('完成开发')
    expect(button.attributes('aria-pressed')).toBe('false')
    await button.trigger('click')
    expect(button.attributes('aria-pressed')).toBe('true')
  })

  it('转写搜索按关键字过滤', async () => {
    const { wrapper } = await mountDetail()
    ;(wrapper.vm as any).searchInTranscript = '预算'
    await flushPromises()

    expect((wrapper.vm as any).filteredSegments).toHaveLength(1)
    expect(wrapper.findAll('.segment')).toHaveLength(1)
  })

  it('搜索关键字含正则元字符时不会导致渲染报错', async () => {
    const { wrapper } = await mountDetail()
    ;(wrapper.vm as any).searchInTranscript = '('
    await flushPromises()

    expect(wrapper.findAll('.segment')).toHaveLength(0)
    expect(wrapper.findAll('.segment').length).toBe((wrapper.vm as any).filteredSegments.length)
  })

  it('转写文本中的 HTML 会被转义，不会执行注入标签', async () => {
    const { wrapper } = await mountDetail([
      {
        id: 'x1',
        task_id: 't1',
        speaker: '发言人 1',
        speaker_index: 0,
        start_time: 0,
        end_time: 5,
        text: '<img src=x onerror="window.__xss=1">危险内容',
        created_at: '2026-12-03T00:00:00.000Z',
      },
    ])
    ;(wrapper.vm as any).searchInTranscript = '危险'
    await flushPromises()

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('mark').text()).toBe('危险')
    expect(wrapper.text()).toContain('<img src=x')
  })

  it('编辑单条转写并保存', async () => {
    const { wrapper, calls } = await mountDetail()
    ;(wrapper.vm as any).editingSegmentId = 's1'
    ;(wrapper.vm as any).editingText = '修改后的文本'
    await (wrapper.vm as any).saveSegment()
    await flushPromises()

    expect(findCall(calls, 'transcript_segments', 'update')?.args[0]).toEqual({
      text: '修改后的文本',
    })
    expect((wrapper.vm as any).segments[0].text).toBe('修改后的文本')
  })

  it('导出 Markdown 包含摘要、待办勾选状态与转写全文', async () => {
    const { wrapper } = await mountDetail()
    let captured: Blob | null = null
    ;(URL.createObjectURL as any).mockImplementation((blob: Blob) => {
      captured = blob
      return 'blob:export'
    })

    ;(wrapper.vm as any).exportContent('markdown')
    const text = await readBlob(captured as unknown as Blob)

    expect(text).toContain('# 产品评审会')
    expect(text).toContain('## 会议摘要')
    expect(text).toContain('- [ ] 完成开发 (张三, 2026-12-20)')
    expect(text).toContain('- [x] 准备发布材料\n')
    expect(text).not.toContain('准备发布材料 ()')
    expect(text).toContain('## 转写全文')
    expect(text).toContain('[发言人 1] 我们先确认预算和排期。')
  })

  it('导出 Word 生成可解析的 .docx，包含摘要、待办表格与转写全文', async () => {
    const { wrapper } = await mountDetail()
    let captured: Blob | null = null
    let downloadName = ''
    ;(URL.createObjectURL as any).mockImplementation((blob: Blob) => {
      captured = blob
      return 'blob:word'
    })
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadName = this.download
    })

    await wrapper.find('.export-wrapper > button').trigger('click')
    expect(wrapper.findAll('.export-menu button').map(button => button.text())).toContain('Word (.docx)')

    await (wrapper.vm as any).exportWord()
    await flushPromises()

    expect(downloadName).toBe('产品评审会.docx')
    expect(captured).not.toBeNull()
    const zip = await JSZip.loadAsync(captured as Blob)
    const xml = await zip.file('word/document.xml')?.async('string')
    expect(xml).toContain('产品评审会')
    expect(xml).toContain('会议摘要')
    expect(xml).toContain('预算已确认')
    expect(xml).toContain('完成开发')
    expect(xml).toContain('张三')
    expect(xml).toContain('按原计划月底上线')
    expect(xml).toContain('转写全文')
    expect(xml).toContain('我们先确认预算和排期。')
    clickSpy.mockRestore()
  })

  it('Word 生成失败时展示错误并复位导出状态', async () => {
    const { wrapper } = await mountDetail()
    const packerSpy = vi.spyOn(Packer, 'toBlob').mockRejectedValueOnce(new Error('docx failed'))

    await (wrapper.vm as any).exportWord()
    await flushPromises()

    expect((wrapper.vm as any).exportingWord).toBe(false)
    expect((wrapper.vm as any).saveError).toContain('Word 导出失败')
    expect(wrapper.find('.save-error').text()).toContain('docx failed')
    packerSpy.mockRestore()
  })

  it('重新处理会重置状态并跳转处理页', async () => {
    const { wrapper, router, calls } = await mountDetail()
    await (wrapper.vm as any).reprocess()
    await flushPromises()

    expect(findCall(calls, 'tasks', 'update')?.args[0]).toMatchObject({
      status: 'queued',
      progress: 0,
      error_message: null,
    })
    expect(router.currentRoute.value.fullPath).toBe('/tasks/t1/process')
  })

  it('保存纪要失败时保留编辑态并展示错误', async () => {
    const { wrapper } = await mountDetail(makeSegments(), [
      { data: makeMinutes(), error: null },
      { data: null, error: { message: 'minutes write failed' } },
    ])
    await wrapper.findAll('button').find((b) => b.text().includes('编辑'))!.trigger('click')
    ;(wrapper.vm as any).editSummary = '新的摘要'
    await wrapper.findAll('button').find((b) => b.text().includes('保存'))!.trigger('click')
    await flushPromises()

    expect((wrapper.vm as any).editMode).toBe(true)
    expect((wrapper.vm as any).saveError).toContain('minutes write failed')
    expect(wrapper.find('.save-error').text()).toContain('minutes write failed')
    expect((wrapper.vm as any).minutes.summary).toBe('会议确认预算与排期。')
  })

  it('单条转写保存失败时保留编辑态，不修改本地文本', async () => {
    const { wrapper } = await mountDetail(makeSegments(), undefined, [
      { data: makeSegments(), error: null },
      { data: null, error: { message: 'segment write failed' } },
    ])
    ;(wrapper.vm as any).editingSegmentId = 's1'
    ;(wrapper.vm as any).editingText = '不应落盘的文本'
    await (wrapper.vm as any).saveSegment()
    await flushPromises()

    expect((wrapper.vm as any).editingSegmentId).toBe('s1')
    expect((wrapper.vm as any).saveError).toContain('segment write failed')
    expect((wrapper.vm as any).segments[0].text).toBe('我们先确认预算和排期。')
  })

  it('重新处理失败时提示错误且不跳转', async () => {
    const { wrapper, router } = await mountDetail(makeSegments(), undefined, undefined, [
      { data: makeTask(), error: null },
      { data: null, error: { message: 'reprocess failed' } },
    ])

    await (wrapper.vm as any).reprocess()
    await flushPromises()

    expect((wrapper.vm as any).saveError).toContain('reprocess failed')
    expect(router.currentRoute.value.fullPath).toBe('/tasks/t1')
  })
})
