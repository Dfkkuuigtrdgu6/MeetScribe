import { describe, expect, it } from 'vitest'
import { initAuth, useAuth } from '../../src/lib/auth'
import { fakeClient } from '../helpers/fakeSupabase'

describe('auth 状态管理', () => {
  it('initAuth 拉取当前用户并结束 loading', async () => {
    fakeClient.auth.getUser.mockResolvedValue({
      data: { user: { id: 'u1', email: 'user@example.com' } },
      error: null,
    })
    const { user, loading } = useAuth()

    await initAuth()

    expect(user.value?.email).toBe('user@example.com')
    expect(loading.value).toBe(false)
  })

  it('未登录时 user 为 null', async () => {
    fakeClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
    const { user, initAuth: init } = useAuth()

    await init()

    expect(user.value).toBeNull()
  })

  it('signOut 透传到 Supabase', async () => {
    fakeClient.auth.signOut.mockResolvedValue({ error: null })
    const { signOut } = useAuth()

    await signOut()

    expect(fakeClient.auth.signOut).toHaveBeenCalledTimes(1)
  })
})
