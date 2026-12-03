import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

const Dummy = { template: '<div />' }

export function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'dashboard', component: Dummy },
      { path: '/login', name: 'login', component: Dummy },
      { path: '/new', name: 'new-task', component: Dummy },
      { path: '/tasks', name: 'task-list', component: Dummy },
      { path: '/tasks/:id', name: 'task-detail', component: Dummy },
      { path: '/tasks/:id/process', name: 'task-process', component: Dummy },
      { path: '/:pathMatch(.*)*', name: 'not-found', component: Dummy },
    ],
  })
}

/**
 * 用内存路由挂载组件，组件里的 useRouter/useRoute 都能正常工作，
 * 断言跳转时直接检查 router.currentRoute.value 即可。
 */
export async function mountWithRouter(
  component: any,
  options: Record<string, any> = {},
  initialPath = '/',
) {
  const router = createTestRouter()
  await router.push(initialPath)
  await router.isReady()

  const wrapper = mount(component, {
    ...options,
    global: {
      ...(options.global || {}),
      plugins: [router, ...((options.global?.plugins as any[]) || [])],
    },
  })

  return { wrapper, router }
}
