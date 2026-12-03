import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import App from '../../src/App.vue'
import { useAuth } from '../../src/lib/auth'
import { fakeClient } from '../helpers/fakeSupabase'
import { mountWithRouter } from '../helpers/mountWithRouter'

async function mountApp(path = '/tasks') {
  const { wrapper, router } = await mountWithRouter(App, {}, path)
  await flushPromises()
  return { wrapper, router }
}

describe('App 布局', () => {
  beforeEach(() => {
    const { user, loading } = useAuth()
    user.value = { id: 'u1', email: 'user@example.com' } as any
    loading.value = false
    fakeClient.auth.signOut.mockResolvedValue({ error: null })
  })

  it('渲染品牌、三个导航与用户信息', async () => {
    const { wrapper } = await mountApp('/tasks')

    expect(wrapper.find('.logo-text').text()).toBe('语音纪要')
    expect(wrapper.findAll('.nav-item')).toHaveLength(3)
    expect(wrapper.text()).toContain('工作台')
    expect(wrapper.text()).toContain('新建任务')
    expect(wrapper.text()).toContain('任务列表')
    expect(wrapper.find('.user-email').text()).toBe('user@example.com')
    expect(wrapper.find('.user-avatar').text()).toBe('U')
  })

  it('在任务列表/详情页高亮任务列表导航', async () => {
    const { wrapper } = await mountApp('/tasks')
    const active = wrapper.findAll('.nav-item').filter((n) => n.classes().includes('active'))
    expect(active).toHaveLength(1)
    expect(active[0].text()).toContain('任务列表')
  })

  it('点击导航跳转对应路由', async () => {
    const { wrapper, router } = await mountApp('/tasks')

    await wrapper.findAll('.nav-item')[1].trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/new')

    await wrapper.findAll('.nav-item')[0].trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('快速录音带上 mode=record 参数', async () => {
    const { wrapper, router } = await mountApp('/tasks')

    await wrapper.find('.quick-record').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/new')
    expect(router.currentRoute.value.query).toMatchObject({ mode: 'record' })
  })

  it('退出登录会调用 signOut 并返回登录页', async () => {
    const { wrapper, router } = await mountApp('/tasks')

    await wrapper.find('.logout-btn').trigger('click')
    await flushPromises()

    expect(fakeClient.auth.signOut).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/login')
  })

  it('折叠侧边栏切换 collapsed 状态', async () => {
    const { wrapper } = await mountApp('/tasks')
    expect(wrapper.find('.app-shell').classes()).not.toContain('collapsed')

    await wrapper.find('.collapse-btn').trigger('click')
    expect(wrapper.find('.app-shell').classes()).toContain('collapsed')
  })
})
