import { createUserClient } from './supabaseClient.ts'

export type AuthResult =
  | { userId: string; error?: never }
  | { userId?: never; error: string }

/**
 * 校验 Edge Function 调用者的 Supabase 用户 JWT。
 *
 * 前端通过 supabase.functions.invoke() 调用时，SDK 会自动附带当前会话的
 * Authorization: Bearer <access_token>。这里再做一次服务端校验，避免仅依赖
 * 平台 verify_jwt 或 service role 绕过 RLS 后出现越权。
 */
export async function authenticateRequest(req: Request): Promise<AuthResult> {
  const authHeader = req.headers.get('Authorization') ?? ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  const accessToken = match?.[1]?.trim()

  if (!accessToken) {
    return { error: 'missing authorization header' }
  }

  try {
    const userClient = createUserClient(accessToken)
    const { data, error } = await userClient.auth.getUser(accessToken)

    if (error || !data?.user) {
      return { error: error?.message || 'invalid user token' }
    }

    return { userId: data.user.id }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'auth check failed' }
  }
}
