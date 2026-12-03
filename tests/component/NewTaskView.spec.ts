import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import NewTaskView from '../../src/views/NewTaskView.vue'
import { setPendingAudioFile, takePendingAudioFile } from '../../src/lib/pendingAudio'
import { fakeClient, findCall, installStorage, installTables } from '../helpers/fakeSupabase'
import { mountWithRouter } from '../helpers/mountWithRouter'

async function mountNew(tables: Record<string, any> = {}) {
  const calls = installTables({
    projects: tables.projects ?? { data: [], error: null },
    templates: tables.templates ?? { data: [], error: null },
    tasks: tables.tasks ?? { data: { id: 't1' }, error: null },
    tags: tables.tags ?? { data: null, error: null },
    task_tags: tables.task_tags ?? { data: null, error: null },
  })
  const { wrapper, router } = await mountWithRouter(NewTaskView, {}, '/new')
  await flushPromises()
  return { wrapper, router, calls }
}

describe('NewTaskView', () => {
  beforeEach(() => {
    takePendingAudioFile()
    installStorage()
    fakeClient.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'a@b.c' } }, error: null })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('拒绝不支持的文件格式', async () => {
    const { wrapper } = await mountNew()
    ;(wrapper.vm as any).handleFile({ name: 'notes.pdf', size: 100 })
    expect((wrapper.vm as any).fileError).toContain('不支持的格式: .pdf')
    expect((wrapper.vm as any).file).toBeNull()
  })

  it('拒绝超过 500MB 的文件', async () => {
    const { wrapper } = await mountNew()
    ;(wrapper.vm as any).handleFile({ name: 'huge.mp3', size: 501 * 1024 * 1024 })
    expect((wrapper.vm as any).fileError).toContain('文件过大')
    expect((wrapper.vm as any).fileError).toContain('最大支持 500MB')
  })

  it('合法音频会填充标题并进入待处理状态', async () => {
    const { wrapper } = await mountNew()
    const file = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' })
    ;(wrapper.vm as any).handleFile(file)
    await flushPromises()

    expect((wrapper.vm as any).hasAudio).toBe(true)
    expect((wrapper.vm as any).title).toBe('meeting')
    expect((wrapper.vm as any).fileError).toBe('')
    expect(wrapper.text()).toContain('meeting.mp3')
    expect(wrapper.find('.submit-btn').attributes('disabled')).toBeUndefined()
  })

  it('没有音频时开始处理给出提示', async () => {
    const { wrapper } = await mountNew()
    await (wrapper.vm as any).startProcessing()
    expect((wrapper.vm as any).fileError).toBe('请先导入音频文件或录制音频')
  })

  it('从工作台交接来的文件会回填标题并展示横幅', async () => {
    const file = new File(['audio'], '访谈录音.m4a', { type: 'audio/mp4' })
    setPendingAudioFile(file)
    const { wrapper } = await mountNew()

    expect((wrapper.vm as any).importedFile?.name).toBe('访谈录音.m4a')
    expect((wrapper.vm as any).title).toBe('访谈录音')
    expect(wrapper.find('.file-loaded-banner').text()).toContain('访谈录音.m4a')
  })

  it('登录失效时跳转登录页且不创建任务', async () => {
    fakeClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
    const { wrapper, router, calls } = await mountNew()
    const file = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' })
    ;(wrapper.vm as any).handleFile(file)

    await (wrapper.vm as any).startProcessing()
    await flushPromises()

    expect((wrapper.vm as any).fileError).toBe('登录状态已失效，请重新登录')
    expect(router.currentRoute.value.path).toBe('/login')
    expect(findCall(calls, 'tasks', 'insert')).toBeUndefined()
  })

  it('上传音频、写入任务并跳转处理页', async () => {
    const { wrapper, router, calls } = await mountNew()
    const file = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' })
    ;(wrapper.vm as any).handleFile(file)
    ;(wrapper.vm as any).selectedProject = 'p1'
    ;(wrapper.vm as any).language = 'zh'
    ;(wrapper.vm as any).speakerSeparation = true
    ;(wrapper.vm as any).notes = '周会记录'

    await (wrapper.vm as any).startProcessing()
    await flushPromises()

    const storage = fakeClient.storage.from.mock.results[0].value
    expect(fakeClient.storage.from).toHaveBeenCalledWith('audio')
    expect(storage.upload).toHaveBeenCalledTimes(1)
    expect(storage.upload.mock.calls[0][0]).toMatch(/^u1\//)

    const insert = findCall(calls, 'tasks', 'insert')
    expect(insert?.args[0]).toMatchObject({
      user_id: 'u1',
      project_id: 'p1',
      language: 'zh',
      speaker_separation: true,
      notes: '周会记录',
      status: 'queued',
      title: 'meeting',
    })
    expect(insert?.args[0].audio_storage_path).toMatch(/^u1\//)

    expect(router.currentRoute.value.fullPath).toBe('/tasks/t1/process')
  })

  it('创建任务失败会展示错误并恢复按钮状态', async () => {
    const { wrapper } = await mountNew({ tasks: { data: null, error: { message: 'insert failed' } } })
    const file = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' })
    ;(wrapper.vm as any).handleFile(file)

    await (wrapper.vm as any).startProcessing()
    await flushPromises()

    expect((wrapper.vm as any).fileError).toContain('insert failed')
    expect((wrapper.vm as any).creating).toBe(false)
  })

  it('标签会去重并关联到新任务', async () => {
    const { wrapper, calls } = await mountNew({ tags: { data: { id: 'tag1' }, error: null } })
    const file = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' })
    ;(wrapper.vm as any).handleFile(file)

    ;(wrapper.vm as any).tagInput = '周会'
    ;(wrapper.vm as any).addTag()
    ;(wrapper.vm as any).tagInput = '周会'
    ;(wrapper.vm as any).addTag()
    expect((wrapper.vm as any).tags).toEqual(['周会'])

    await (wrapper.vm as any).startProcessing()
    await flushPromises()

    expect(calls.filter((c) => c.table === 'tags' && c.method === 'insert')).toHaveLength(0)
    expect(findCall(calls, 'task_tags', 'insert')?.args[0]).toMatchObject({
      task_id: 't1',
      tag_id: 'tag1',
    })
  })

  it('音频时长超过 2 分钟时拒绝开始处理', async () => {
    const { wrapper } = await mountNew()
    const file = new File(['audio'], 'long.mp3', { type: 'audio/mpeg' })
    ;(wrapper.vm as any).handleFile(file)
    ;(wrapper.vm as any).fileDuration = 121

    await (wrapper.vm as any).startProcessing()

    expect((wrapper.vm as any).fileError).toContain('超过单次上限')
    expect((wrapper.vm as any).fileError).toContain('02:00')
    expect(fakeClient.storage.from).not.toHaveBeenCalled()
  })

  it('写任务失败会删除刚上传的音频，避免 Storage 孤儿', async () => {
    const { wrapper } = await mountNew({ tasks: { data: null, error: { message: 'insert failed' } } })
    const file = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' })
    ;(wrapper.vm as any).handleFile(file)

    await (wrapper.vm as any).startProcessing()
    await flushPromises()

    const storage = fakeClient.storage.from.mock.results[0].value
    const uploadedPath = storage.upload.mock.calls[0][0]
    expect(storage.remove).toHaveBeenCalledWith([uploadedPath])
    expect((wrapper.vm as any).fileError).toContain('insert failed')
    expect((wrapper.vm as any).creating).toBe(false)
  })

  it('录音达到 2 分钟会自动停止并提示分段录制', async () => {
    const stopTrack = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopTrack }],
        }),
      },
    })
    vi.stubGlobal('MediaRecorder', class {
      state = 'inactive'
      ondataavailable: ((event: any) => void) | null = null
      onstop: (() => void) | null = null
      start() { this.state = 'recording' }
      stop() { this.state = 'inactive' }
    })
    vi.stubGlobal('AudioContext', class {
      createMediaStreamSource() { return { connect: vi.fn() } }
      createAnalyser() {
        return { fftSize: 0, frequencyBinCount: 0, getByteFrequencyData: vi.fn() }
      }
      close() {}
    })
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    const { wrapper } = await mountNew()
    vi.useFakeTimers()
    await (wrapper.vm as any).startRecording()
    await vi.advanceTimersByTimeAsync(120000)

    expect((wrapper.vm as any).isRecording).toBe(false)
    expect((wrapper.vm as any).durationNotice).toContain('已达到单次录音上限')
    expect((wrapper.vm as any).durationNotice).toContain('分段录制')
    expect(stopTrack).toHaveBeenCalled()
  })

  it('录音中离开页面会停止麦克风、计时器和 AudioContext', async () => {
    vi.useFakeTimers()
    const stopTrack = vi.fn()
    const recorderStop = vi.fn()
    const closeSpy = vi.fn().mockResolvedValue(undefined)
    const cancelAnimation = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopTrack }],
        }),
      },
    })
    vi.stubGlobal('MediaRecorder', class {
      state = 'inactive'
      ondataavailable: ((event: any) => void) | null = null
      onstop: (() => void) | null = null
      start() { this.state = 'recording' }
      stop() { recorderStop(); this.state = 'inactive' }
    })
    vi.stubGlobal('AudioContext', class {
      state = 'running'
      createMediaStreamSource() { return { connect: vi.fn() } }
      createAnalyser() {
        return { fftSize: 0, frequencyBinCount: 0, getByteFrequencyData: vi.fn() }
      }
      close() { return closeSpy() }
    })
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', cancelAnimation)

    const { wrapper } = await mountNew()
    await (wrapper.vm as any).startRecording()
    expect((wrapper.vm as any).isRecording).toBe(true)
    ;(wrapper.vm as any).animationId = 1

    wrapper.unmount()

    expect(stopTrack).toHaveBeenCalled()
    expect(recorderStop).toHaveBeenCalled()
    expect(cancelAnimation).toHaveBeenCalled()
    expect(closeSpy).toHaveBeenCalled()
    expect((wrapper.vm as any).isRecording).toBe(false)
  })
})
