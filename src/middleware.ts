import { NextResponse, type NextRequest } from 'next/server'
import { verifyAuthToken, getAuthCookieName, isPasswordEnabled } from '@/lib/auth'

const LOGIN_PATH = '/login'
const LOGIN_API_PATH = '/api/auth/login'
// 这些路径即使未登录也允许访问
const PUBLIC_PATHS = [LOGIN_PATH, LOGIN_API_PATH, '/favicon.ico']

export default function middleware(request: NextRequest) {
  // 没有设置密码就放行（本地开发模式）
  if (!isPasswordEnabled()) return NextResponse.next()

  const { pathname } = request.nextUrl

  // 登录页和公开资源放行
  if (PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next()
  }

  const token = request.cookies.get(getAuthCookieName())?.value

  if (!verifyAuthToken(token)) {
    // API 请求返回 401 JSON，而不是重定向到 HTML 页面
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    // 未登录，跳转到登录页，带上原始路径以便登录后跳回
    const loginUrl = new URL(LOGIN_PATH, request.url)
    if (pathname !== '/') {
      loginUrl.searchParams.set('next', pathname)
    }
    return NextResponse.redirect(loginUrl)
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    // 匹配所有页面和 API，除了：
    // - Next.js 内部资源和静态资源
    // - 文件上传接口（大文件上传不能经过 proxy，否则 body 会被缓冲截断）
    '/((?!_next/static|_next/image|_next/data|api/materials/upload).*)',
  ],
}
