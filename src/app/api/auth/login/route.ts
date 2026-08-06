import { NextRequest, NextResponse } from 'next/server'
import { verifyPassword, createAuthToken, getAuthCookieName, isPasswordEnabled, getTokenTTLSeconds } from '@/lib/auth'

// 速率限制：每个 IP 每分钟最多 10 次登录尝试
const RATE_LIMIT_MAX = 10
const RATE_LIMIT_WINDOW_MS = 60 * 1000

// 内存计数器（单实例部署够用）
interface RateEntry {
  count: number
  resetAt: number
}
const rateStore = new Map<string, RateEntry>()

function getClientIP(request: NextRequest): string {
  // 优先取真实 IP 头，再取 socket 地址
  const xff = request.headers.get('x-forwarded-for')
  if (xff) {
    return xff.split(',')[0].trim()
  }
  const xri = request.headers.get('x-real-ip')
  if (xri) return xri
  return 'unknown'
}

function checkRateLimit(ip: string): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now()
  let entry = rateStore.get(ip)

  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS }
    rateStore.set(ip, entry)
  }

  entry.count++

  if (entry.count > RATE_LIMIT_MAX) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt }
  }

  return {
    allowed: true,
    remaining: RATE_LIMIT_MAX - entry.count,
    resetAt: entry.resetAt,
  }
}

// 定时清理过期条目，防止内存泄漏
setInterval(() => {
  const now = Date.now()
  for (const [ip, entry] of rateStore) {
    if (now > entry.resetAt) {
      rateStore.delete(ip)
    }
  }
}, 5 * 60 * 1000).unref?.()

export async function POST(request: NextRequest) {
  try {
    // 速率限制检查
    const ip = getClientIP(request)
    const rate = checkRateLimit(ip)

    const rateHeaders = {
      'X-RateLimit-Limit': String(RATE_LIMIT_MAX),
      'X-RateLimit-Remaining': String(Math.max(0, rate.remaining)),
      'X-RateLimit-Reset': String(Math.ceil(rate.resetAt / 1000)),
    }

    if (!rate.allowed) {
      return NextResponse.json(
        { error: '尝试次数过多，请稍后再试' },
        { status: 429, headers: rateHeaders }
      )
    }

    if (!isPasswordEnabled()) {
      return NextResponse.json({ error: 'Password auth is not enabled' }, { status: 400 })
    }

    const body = await request.json() as { password?: string }
    const password = body?.password

    if (!password || !verifyPassword(password)) {
      return NextResponse.json(
        { error: '密码错误' },
        { status: 401, headers: rateHeaders }
      )
    }

    const token = createAuthToken(password)
    const response = NextResponse.json({ ok: true }, { headers: rateHeaders })

    // 判断是否是 HTTPS 请求（通过 x-forwarded-proto 头或直接协议）
    const isHttps =
      request.headers.get('x-forwarded-proto') === 'https' ||
      request.nextUrl.protocol === 'https:'

    // cookie 有效期与 token 一致，HttpOnly 防止 JS 读取
    response.cookies.set({
      name: getAuthCookieName(),
      value: token,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: getTokenTTLSeconds(),
      secure: isHttps,
    })

    return response
  } catch (error) {
    console.error('Login error:', error)
    return NextResponse.json({ error: '登录失败' }, { status: 500 })
  }
}
