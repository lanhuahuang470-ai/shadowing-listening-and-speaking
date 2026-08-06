import { NextResponse } from 'next/server'
import { getAuthCookieName, isLoggedIn } from '@/lib/auth'

export async function POST() {
  // 即使未登录也允许调用登出（无害操作），但保持一致性
  const loggedIn = await isLoggedIn().catch(() => false)
  const response = NextResponse.json({ ok: true, loggedIn })
  response.cookies.delete(getAuthCookieName())
  return response
}
