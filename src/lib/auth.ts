import { cookies } from 'next/headers'

const AUTH_COOKIE = 'shadow_auth'
// 密码通过环境变量配置，没有设置时默认禁用登录（本地开发方便）
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || ''

export const isPasswordEnabled = () => ACCESS_PASSWORD.length > 0

export function getAuthCookieName() {
  return AUTH_COOKIE
}

export function getAccessPassword() {
  return ACCESS_PASSWORD
}

// 简单的哈希，避免 cookie 里存明文密码
function hashPassword(password: string): string {
  let hash = 0
  for (let i = 0; i < password.length; i++) {
    const char = password.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash |= 0
  }
  return `v1_${hash}_${password.length}`
}

export function createAuthToken(password: string): string {
  return hashPassword(password)
}

export function verifyAuthToken(token: string | undefined): boolean {
  if (!token || !ACCESS_PASSWORD) return false
  return token === hashPassword(ACCESS_PASSWORD)
}

export async function isLoggedIn(): Promise<boolean> {
  if (!ACCESS_PASSWORD) return true
  const cookieStore = await cookies()
  const token = cookieStore.get(AUTH_COOKIE)?.value
  return verifyAuthToken(token)
}
