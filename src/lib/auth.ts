import { cookies } from 'next/headers'
import { randomBytes, createHash, timingSafeEqual } from 'crypto'

const AUTH_COOKIE = 'shadow_auth'
// 密码通过环境变量配置，没有设置时默认禁用登录（本地开发方便）
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || ''
// Token 有效期：30 天
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000
// 服务端密钥，用于签名 token
const SERVER_SECRET = process.env.SERVER_SECRET || ''

// 启动时校验：如果设置了访问密码但没设置 SERVER_SECRET，抛出错误防止使用默认值
if (ACCESS_PASSWORD && !SERVER_SECRET) {
  throw new Error(
    'SERVER_SECRET 环境变量必须设置！请在 .env.local 中添加 SERVER_SECRET=<随机字符串>'
  )
}

export const isPasswordEnabled = () => ACCESS_PASSWORD.length > 0

/**
 * 验证密码（使用 timingSafeEqual 防止时序攻击）
 */
export function verifyPassword(password: string): boolean {
  if (!ACCESS_PASSWORD) return false
  try {
    return timingSafeEqual(
      Buffer.from(password),
      Buffer.from(ACCESS_PASSWORD)
    )
  } catch {
    // 长度不同时 timingSafeEqual 会抛错，返回 false
    return false
  }
}

export function getAuthCookieName() {
  return AUTH_COOKIE
}

export function getTokenTTLSeconds() {
  return Math.floor(TOKEN_TTL_MS / 1000)
}

/**
 * 用 SHA-256 + 盐 哈希密码
 * 格式：v2_${salt}_${hash}
 */
function hashPassword(password: string, salt?: string): string {
  if (!salt) {
    salt = randomBytes(16).toString('hex')
  }
  const hash = createHash('sha256')
    .update(salt + ':' + SERVER_SECRET + ':' + password)
    .digest('hex')
  return `v2_${salt}_${hash}`
}

/**
 * 生成认证 token
 * 格式：v2_${expiresAt}_${salt}_${signature}
 */
export function createAuthToken(password: string): string {
  const passwordHash = hashPassword(password)
  const expiresAt = Date.now() + TOKEN_TTL_MS
  const [_version, salt, pwdHash] = passwordHash.split('_')
  // 签名 = SHA256(expiresAt + salt + pwdHash + serverSecret)
  const signature = createHash('sha256')
    .update(`${expiresAt}:${salt}:${pwdHash}:${SERVER_SECRET}`)
    .digest('hex')
  return `v2_${expiresAt}_${salt}_${signature}`
}

/**
 * 验证认证 token
 */
export function verifyAuthToken(token: string | undefined): boolean {
  if (!token || !ACCESS_PASSWORD) return false

  if (!token.startsWith('v2_')) return false

  const parts = token.split('_')
  if (parts.length !== 4) return false

  const [_v, expiresAtStr, salt, signature] = parts
  const expiresAt = Number(expiresAtStr)

  // 检查过期
  if (!expiresAt || Date.now() > expiresAt) return false

  // 用密码重新计算期望签名
  const expectedPwdHash = hashPassword(ACCESS_PASSWORD, salt)
  const [, , expectedPwdHashOnly] = expectedPwdHash.split('_')

  const expectedSignature = createHash('sha256')
    .update(`${expiresAt}:${salt}:${expectedPwdHashOnly}:${SERVER_SECRET}`)
    .digest('hex')

  try {
    return timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature)
    )
  } catch {
    return false
  }
}

export async function isLoggedIn(): Promise<boolean> {
  if (!ACCESS_PASSWORD) return true
  const cookieStore = await cookies()
  const token = cookieStore.get(AUTH_COOKIE)?.value
  return verifyAuthToken(token)
}
