import { vi } from 'vitest'

export type FakeResult = { data?: any; error?: any }

export interface FakeCall {
  table: string
  method: string
  args: any[]
}

/**
 * 生成一个可链式调用、可直接 await 的 Supabase query builder 假对象。
 * select/insert/update/delete/eq/order 等都会返回自身，single/maybeSingle 返回 Promise。
 */
export function createBuilder(result: FakeResult, calls?: FakeCall[], table = '') {
  const record = (method: string, args: any[]) => calls?.push({ table, method, args })
  const builder: any = {}

  const chainMethods = [
    'select', 'insert', 'update', 'upsert', 'delete',
    'eq', 'neq', 'in', 'not', 'order', 'limit', 'range',
    'match', 'ilike', 'gte', 'lte', 'is',
  ]
  for (const method of chainMethods) {
    builder[method] = (...args: any[]) => {
      record(method, args)
      return builder
    }
  }

  builder.single = (...args: any[]) => {
    record('single', args)
    return Promise.resolve(result)
  }
  builder.maybeSingle = (...args: any[]) => {
    record('maybeSingle', args)
    return Promise.resolve(result)
  }
  builder.then = (onFulfilled: any, onRejected: any) =>
    Promise.resolve(result).then(onFulfilled, onRejected)
  builder.catch = (onRejected: any) => Promise.resolve(result).catch(onRejected)
  builder.finally = (fn: any) => Promise.resolve(result).finally(fn)

  return builder
}

/**
 * 被 setup.ts 通过 vi.mock('@supabase/supabase-js') 注入的客户端单例。
 * 测试里直接修改这些 vi.fn 的行为即可控制业务代码看到的数据。
 */
export const fakeClient: any = {
  auth: {
    getSession: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
  },
  from: vi.fn(),
  storage: { from: vi.fn() },
  functions: { invoke: vi.fn() },
}

/**
 * 按表配置查询结果。传入数组时按顺序消费（最后一个会重复使用），
 * 适合处理页这种需要多次轮询同一张表的场景。
 */
export function installTables(specs: Record<string, FakeResult | FakeResult[]>) {
  const calls: FakeCall[] = []
  const queues: Record<string, FakeResult[]> = {}
  for (const [table, spec] of Object.entries(specs)) {
    queues[table] = Array.isArray(spec) ? [...spec] : [spec]
  }

  fakeClient.from.mockImplementation((table: string) => {
    const queue = queues[table]
    let result: FakeResult = { data: [], error: null }
    if (queue && queue.length > 0) {
      result = queue.length > 1 ? queue.shift()! : queue[0]
    }
    return createBuilder(result, calls, table)
  })

  return calls
}

export function installStorage(overrides: Record<string, any> = {}) {
  const storageApi = {
    upload: vi.fn().mockResolvedValue({ data: { path: 'audio/mock' }, error: null }),
    createSignedUrl: vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://signed.local/audio' },
      error: null,
    }),
    remove: vi.fn().mockResolvedValue({ data: null, error: null }),
    ...overrides,
  }
  fakeClient.storage.from.mockReturnValue(storageApi)
  return storageApi
}

export function findCall(calls: FakeCall[], table: string, method: string) {
  return calls.find((call) => call.table === table && call.method === method)
}

export function findCalls(calls: FakeCall[], table: string, method: string) {
  return calls.filter((call) => call.table === table && call.method === method)
}
