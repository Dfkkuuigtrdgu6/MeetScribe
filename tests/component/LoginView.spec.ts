import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import LoginView from '../../src/views/LoginView.vue'
import { fakeClient } from '../helpers/fakeSupabase'
import { mountWithRouter } from '../helpers/mountWithRouter'

const ok = { data: { user: { id: 'u1' } }, error: null }

async function mountLogin(initialPath = '/login') {
  const result = await mountWithRouter(LoginView, {}, initialPath)
  await flushPromises()
  return result
}

function input(wrapper: any, label: string) {
  return wrapper.find(`input[aria-label="${label}"]`)
}

describe('LoginView', () => {
  beforeEach(() => {
    fakeClient.auth.signInWithPassword.mockResolvedValue(ok)
    fakeClient.auth.signUp.mockResolvedValue(ok)
  })

  it('邮箱或密码为空时提示且不调用登录接口', async () => {
    const { wrapper } = await mountLogin()
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain('请输入邮箱和密码')
    expect(fakeClient.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('注册模式下密码少于 6 位被拦截', async () => {
    const { wrapper } = await mountLogin()
    await wrapper.findAll('button').find((b) => b.text() === '注册')!.trigger('click')

    await input(wrapper, '邮箱地址').setValue('user@example.com')
    await input(wrapper, '密码').setValue('123')
    await input(wrapper, '确认密码').setValue('123')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain('密码至少 6 位')
    expect(fakeClient.auth.signUp).not.toHaveBeenCalled()
  })

  it('两次输入的密码不一致被拦截', async () => {
    const { wrapper } = await mountLogin()
    await wrapper.findAll('button').find((b) => b.text() === '注册')!.trigger('click')

    await input(wrapper, '邮箱地址').setValue('user@example.com')
    await input(wrapper, '密码').setValue('123456')
    await input(wrapper, '确认密码').setValue('654321')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain('两次输入的密码不一致')
  })

  it('登录成功会去掉邮箱首尾空格并按 redirect 跳转', async () => {
    const { wrapper, router } = await mountLogin('/login?redirect=/tasks')

    await input(wrapper, '邮箱地址').setValue('  user@example.com  ')
    await input(wrapper, '密码').setValue('secret123')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(fakeClient.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'secret123',
    })
    expect(router.currentRoute.value.fullPath).toBe('/tasks')
  })

  it('登录失败展示接口错误信息并恢复按钮', async () => {
    fakeClient.auth.signInWithPassword.mockResolvedValue({
      data: null,
      error: { message: 'Invalid login credentials' },
    })
    const { wrapper } = await mountLogin()

    await input(wrapper, '邮箱地址').setValue('user@example.com')
    await input(wrapper, '密码').setValue('wrong')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain('Invalid login credentials')
    expect(wrapper.find('.submit-btn').attributes('disabled')).toBeUndefined()
  })

  it('注册成功会先注册再自动登录', async () => {
    const { wrapper, router } = await mountLogin()
    await wrapper.findAll('button').find((b) => b.text() === '注册')!.trigger('click')

    await input(wrapper, '邮箱地址').setValue('new@example.com')
    await input(wrapper, '密码').setValue('123456')
    await input(wrapper, '确认密码').setValue('123456')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(fakeClient.auth.signUp).toHaveBeenCalledWith({
      email: 'new@example.com',
      password: '123456',
    })
    expect(fakeClient.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'new@example.com',
      password: '123456',
    })
    expect(router.currentRoute.value.fullPath).toBe('/')
  })

  it('密码可见性按钮切换 input 类型与 aria 状态', async () => {
    const { wrapper } = await mountLogin()
    const password = input(wrapper, '密码')
    expect(password.attributes('type')).toBe('password')

    await wrapper.find('.visibility-btn').trigger('click')
    expect(input(wrapper, '密码').attributes('type')).toBe('text')
    expect(wrapper.find('.visibility-btn').attributes('aria-pressed')).toBe('true')

    await wrapper.find('.visibility-btn').trigger('click')
    expect(input(wrapper, '密码').attributes('type')).toBe('password')
  })

  it('切换登录/注册会清空确认密码与提示', async () => {
    const { wrapper } = await mountLogin()
    await wrapper.findAll('button').find((b) => b.text() === '注册')!.trigger('click')
    await input(wrapper, '确认密码').setValue('123456')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    await wrapper.findAll('button').find((b) => b.text() === '登录')!.trigger('click')
    expect(wrapper.find('input[aria-label="确认密码"]').exists()).toBe(false)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)

    await wrapper.findAll('button').find((b) => b.text() === '注册')!.trigger('click')
    expect((input(wrapper, '确认密码').element as HTMLInputElement).value).toBe('')
  })
})
