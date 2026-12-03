import { describe, expect, it } from 'vitest'
import {
  formatDate,
  formatDateTime,
  formatDuration,
  formatFileSize,
  formatTime,
  STATUS_COLORS,
  STATUS_LABELS,
} from '../../src/lib/supabase'

describe('formatDuration', () => {
  it('空值、0 与负数统一返回 00:00', () => {
    expect(formatDuration(0)).toBe('00:00')
    expect(formatDuration(-5)).toBe('00:00')
    expect(formatDuration(NaN)).toBe('00:00')
  })

  it('一分钟以内与整分钟', () => {
    expect(formatDuration(1)).toBe('00:01')
    expect(formatDuration(59)).toBe('00:59')
    expect(formatDuration(60)).toBe('01:00')
    expect(formatDuration(125)).toBe('02:05')
  })

  it('超过一小时带小时位', () => {
    expect(formatDuration(3600)).toBe('01:00:00')
    expect(formatDuration(3661)).toBe('01:01:01')
    expect(formatDuration(7384)).toBe('02:03:04')
  })
})

describe('formatFileSize', () => {
  it('覆盖 0 / B / KB / MB / GB 边界', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(1023)).toBe('1023 B')
    expect(formatFileSize(1024)).toBe('1.0 KB')
    expect(formatFileSize(1536)).toBe('1.5 KB')
    expect(formatFileSize(1024 * 1024)).toBe('1.0 MB')
    expect(formatFileSize(500 * 1024 * 1024)).toBe('500.0 MB')
    expect(formatFileSize(1024 * 1024 * 1024)).toBe('1.0 GB')
  })
})

describe('formatDate / formatDateTime / formatTime', () => {
  it('按月日与补零的月-日 时:分格式化', () => {
    const iso = new Date(2026, 11, 3, 9, 5).toISOString()
    expect(formatDate(iso)).toBe('12月3日')
    expect(formatDateTime(iso)).toBe('12-03 09:05')
  })

  it('凌晨时间正确补零', () => {
    const iso = new Date(2026, 0, 1, 0, 0).toISOString()
    expect(formatDateTime(iso)).toBe('01-01 00:00')
  })

  it('formatTime 与 formatDuration 的秒级格式一致', () => {
    expect(formatTime(0)).toBe('00:00')
    expect(formatTime(90)).toBe('01:30')
    expect(formatTime(3600)).toBe('01:00:00')
  })
})

describe('状态字典', () => {
  it('8 种状态都有中文标签与颜色', () => {
    const statuses = [
      'queued', 'uploading', 'transcribing', 'segmenting',
      'summarizing', 'completed', 'failed', 'cancelled',
    ] as const

    for (const status of statuses) {
      expect(STATUS_LABELS[status]).toBeTruthy()
      expect(STATUS_COLORS[status]).toBeTruthy()
    }
    expect(STATUS_LABELS.cancelled).toBe('已取消')
    expect(STATUS_COLORS.cancelled).toBe('gray')
    expect(STATUS_LABELS.completed).toBe('已完成')
    expect(STATUS_COLORS.failed).toBe('red')
  })
})
