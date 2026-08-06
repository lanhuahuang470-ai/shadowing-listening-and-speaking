import { NextRequest, NextResponse } from 'next/server'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { isLoggedIn } from '@/lib/auth'

const DATA_DIR = join(process.cwd(), 'data', 'materials')
// 允许的文件扩展名白名单
const ALLOWED_EXTENSIONS = ['mp3', 'wav', 'ogg', 'webm', 'm4a', 'mp4', 'm4v', 'mov', 'aac', 'flac']

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    // 鉴权检查
    if (!(await isLoggedIn())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { filename } = await params

    // 文件名白名单校验：只允许 nanoid 风格 + 合法扩展名，防止路径遍历
    const ext = filename.split('.').pop()?.toLowerCase() || ''
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return NextResponse.json({ error: 'Invalid file type' }, { status: 400 })
    }
    // 文件名只能包含字母、数字、下划线、短横线和一个点（扩展名分隔）
    if (!/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(filename)) {
      return NextResponse.json({ error: 'Invalid filename' }, { status: 400 })
    }

    const rootDir = resolve(DATA_DIR)
    const filePath = resolve(rootDir, filename)

    // 双重防护：路径遍历检查
    if (filePath !== rootDir && !filePath.startsWith(`${rootDir}${sep}`)) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 })
    }

    const fileStat = await stat(filePath)
    const range = request.headers.get('range')
    const mimeTypes: Record<string, string> = {
      // 白名单中的扩展名都必须有对应 MIME 类型，否则浏览器无法正确播放
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      ogg: 'audio/ogg',
      webm: 'video/webm',
      m4a: 'audio/mp4',
      mp4: 'video/mp4',
      m4v: 'video/mp4',
      mov: 'video/quicktime',
      aac: 'audio/aac',
      flac: 'audio/flac',
    }
    const contentType = mimeTypes[ext] || 'application/octet-stream'

    if (range) {
      const byteRange = parseByteRange(range, fileStat.size)
      if (!byteRange) {
        return new NextResponse(null, {
          status: 416,
          headers: {
            'Content-Range': `bytes */${fileStat.size}`,
            'Accept-Ranges': 'bytes',
          },
        })
      }

      const { start, end } = byteRange
      const stream = createResponseStream(filePath, { start, end })

      return new NextResponse(stream, {
        status: 206,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${fileStat.size}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, max-age=31536000, immutable',
        },
      })
    }

    const stream = createResponseStream(filePath)

    return new NextResponse(stream, {
      headers: {
        'Content-Type': contentType,
        'Content-Length': fileStat.size.toString(),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    })
  } catch {
    return NextResponse.json({ error: 'File not found' }, { status: 404 })
  }
}

function createResponseStream(filePath: string, options?: { start: number; end: number }): ReadableStream<Uint8Array> {
  const fileStream = createReadStream(filePath, options)
  let cancelled = false

  return new ReadableStream({
    start(controller) {
      fileStream.on('data', chunk => {
        if (cancelled) return
        try {
          controller.enqueue(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk)
        } catch {
          cancelled = true
          fileStream.destroy()
        }
      })
      fileStream.on('end', () => {
        if (cancelled) return
        try {
          controller.close()
        } catch {
          cancelled = true
        }
      })
      fileStream.on('error', error => {
        if (cancelled) return
        try {
          controller.error(error)
        } catch {
          cancelled = true
        }
      })
    },
    cancel() {
      cancelled = true
      fileStream.destroy()
    },
  })
}

function parseByteRange(rangeHeader: string, size: number): { start: number; end: number } | null {
  const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/)
  if (!match) return null

  const [, rawStart, rawEnd] = match
  if (!rawStart && !rawEnd) return null

  if (!rawStart) {
    const suffixLength = Number(rawEnd)
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null
    const start = Math.max(0, size - suffixLength)
    return { start, end: size - 1 }
  }

  const start = Number(rawStart)
  const end = rawEnd ? Number(rawEnd) : size - 1

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start ||
    start >= size
  ) {
    return null
  }

  return {
    start,
    end: Math.min(end, size - 1),
  }
}
