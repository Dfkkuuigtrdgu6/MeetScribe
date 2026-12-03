import { describe, expect, it } from 'vitest'
import { setPendingAudioFile, takePendingAudioFile } from '../../src/lib/pendingAudio'

describe('pendingAudio 一次性交接', () => {
  it('取出后返回同一个 File 对象', () => {
    const file = new File(['audio'], 'meeting.mp3', { type: 'audio/mpeg' })
    setPendingAudioFile(file)
    expect(takePendingAudioFile()).toBe(file)
  })

  it('只能取出一次，第二次为空', () => {
    const file = new File(['audio'], 'a.wav', { type: 'audio/wav' })
    setPendingAudioFile(file)
    expect(takePendingAudioFile()?.name).toBe('a.wav')
    expect(takePendingAudioFile()).toBeNull()
  })

  it('未设置时直接取出返回 null', () => {
    expect(takePendingAudioFile()).toBeNull()
  })
})
