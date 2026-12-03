import { beforeEach, vi } from 'vitest'
import { createBuilder, fakeClient, installStorage } from './helpers/fakeSupabase'

// 让 src/lib/supabase.ts 在测试环境也能正常 createClient（CI 中没有 .env）
vi.stubEnv('VITE_SUPABASE_URL', 'http://localhost:54321')
vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-anon-key')

// 所有业务代码共享同一个可控的 Supabase 客户端
vi.mock('@supabase/supabase-js', async () => {
  const { fakeClient } = await import('./helpers/fakeSupabase')
  return { createClient: () => fakeClient }
})

const fakeContext = {
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  scale: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
  fillText: vi.fn(),
  createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  fillStyle: '',
  strokeStyle: '',
}

Object.defineProperty(URL, 'createObjectURL', {
  configurable: true,
  writable: true,
  value: vi.fn(() => 'blob:mock-url'),
})
Object.defineProperty(URL, 'revokeObjectURL', {
  configurable: true,
  writable: true,
  value: vi.fn(),
})

HTMLCanvasElement.prototype.getContext = vi.fn(() => fakeContext) as any
HTMLElement.prototype.scrollIntoView = vi.fn()
HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
HTMLMediaElement.prototype.pause = vi.fn()
HTMLAnchorElement.prototype.click = vi.fn()

if (!window.matchMedia) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
}

beforeEach(() => {
  vi.clearAllMocks()

  // 默认：查询返回空数组、未登录、没有 Edge Function 调用
  fakeClient.from.mockReturnValue(createBuilder({ data: [], error: null }))
  installStorage()
  fakeClient.auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
  fakeClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
  fakeClient.auth.onAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  })
  fakeClient.functions.invoke.mockResolvedValue({ data: {}, error: null })
  ;(URL.createObjectURL as any).mockReturnValue('blob:mock-url')
})
