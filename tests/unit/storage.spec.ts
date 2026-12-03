import { describe, expect, it, vi } from 'vitest'
import { removePrivateAudio } from '../../src/lib/supabase'
import { installStorage } from '../helpers/fakeSupabase'

describe('removePrivateAudio', () => {
  it('路径为空时不做任何删除', async () => {
    const storage = installStorage()
    await removePrivateAudio(null)
    await removePrivateAudio(undefined)
    await removePrivateAudio('')
    expect(storage.remove).not.toHaveBeenCalled()
  })

  it('删除成功时调用 Storage remove', async () => {
    const storage = installStorage()
    await removePrivateAudio('u1/meeting.mp3')
    expect(storage.remove).toHaveBeenCalledWith(['u1/meeting.mp3'])
  })

  it('Storage 返回错误时抛异常，避免静默留下孤儿文件', async () => {
    installStorage({
      remove: vi.fn().mockResolvedValue({ data: null, error: { message: 'permission denied' } }),
    })

    await expect(removePrivateAudio('u1/meeting.mp3')).rejects.toThrow('permission denied')
  })
})
