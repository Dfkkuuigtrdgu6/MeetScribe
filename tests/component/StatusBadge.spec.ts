import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import StatusBadge from '../../src/components/StatusBadge.vue'

function mountBadge(status: any) {
  return mount(StatusBadge, { props: { status } })
}

describe('StatusBadge', () => {
  it.each([
    ['queued', '待处理'],
    ['transcribing', '识别中'],
    ['summarizing', '提炼中'],
    ['completed', '已完成'],
    ['failed', '失败'],
    ['cancelled', '已取消'],
  ])('%s 渲染中文标签 %s', (status, label) => {
    const wrapper = mountBadge(status)
    expect(wrapper.text()).toContain(label)
  })

  it('已完成为绿色、失败为红色', () => {
    expect((mountBadge('completed').vm as any).getColor().bg).toBe('#dcfce7')
    expect((mountBadge('failed').vm as any).getColor().bg).toBe('#fee2e2')
  })

  it('待处理与已取消使用中性灰', () => {
    expect((mountBadge('queued').vm as any).getColor().bg).toBe('#f3f4f6')
    expect((mountBadge('cancelled').vm as any).getColor().bg).toBe('#f3f4f6')
  })

  it('处理中状态使用蓝色', () => {
    for (const status of ['uploading', 'transcribing', 'segmenting', 'summarizing']) {
      expect((mountBadge(status).vm as any).getColor().bg).toBe('#dbeafe')
    }
  })

  it('带状态圆点', () => {
    expect(mountBadge('completed').find('.dot').exists()).toBe(true)
  })
})
