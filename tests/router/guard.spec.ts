import { beforeEach, describe, expect, it } from 'vitest'
import router from '../../src/router'
import { fakeClient } from '../helpers/fakeSupabase'

function mockSession(loggedIn: boolean) {
  fakeClient.auth.getSession.mockResolvedValue({
    data: { session: loggedIn ? { access_token: 'token', user: { id: 'u1' } } : null },
    error: null,
  })
}

describe('路由守卫', () => {
  beforeEach(() => {
    mockSession(false)
  })

  it('未登录访问受保护页面会跳转登录并带上 redirect', async () => {
    mockSession(false)
    await router.push('/tasks')
    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/tasks')
  })

  it('未登录访问登录页保持原页面', async () => {
    mockSession(false)
    await router.push('/login')
    expect(router.currentRoute.value.name).toBe('login')
  })

  it('已登录访问登录页会跳到工作台', async () => {
    mockSession(true)
    await router.push('/tasks')
    await router.push('/login')
    expect(router.currentRoute.value.name).toBe('dashboard')
  })

  it('已登录可以访问受保护页面', async () => {
    mockSession(true)
    await router.push('/new')
    expect(router.currentRoute.value.name).toBe('new-task')

    await router.push('/tasks')
    expect(router.currentRoute.value.name).toBe('task-list')
  })
})
