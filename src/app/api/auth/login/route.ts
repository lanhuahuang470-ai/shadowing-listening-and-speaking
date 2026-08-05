import { NextRequest, NextResponse } from 'next/server'
import { getAccessPassword, createAuthToken, getAuthCookieName, isPasswordEnabled } from '@/lib/auth'

export async function POST(request: NextRequest) {
  try {
    if (!isPasswordEnabled()) {
      return NextResponse.json({ error: 'Password auth is not enabled' }, { status: 400 })
    }

    const body = await request.json() as { password?: string }
    const password = body?.password

    if (!password || password !== getAccessPassword()) {
      return NextResponse.json({ error: '密码错误' }, { status: 401 })
    }

    const token = createAuthToken(password)
    const response = NextResponse.json({ ok: true })

    // cookie 有效期 30 天，HttpOnly 防止 JS 读取
    response.cookies.set({
      name: getAuthCookieName(),
      value: token,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    })

    return response
  } catch (error) {
    console.error('Login error:', error)
    return NextResponse.json({ error: '登录失败' }, { status: 500 })
  }
}
