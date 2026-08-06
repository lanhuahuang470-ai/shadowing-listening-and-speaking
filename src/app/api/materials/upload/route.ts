import { NextRequest, NextResponse } from 'next/server'
import { mkdir } from 'fs/promises'
import { createWriteStream } from 'fs'
import { join } from 'path'
import { nanoid } from 'nanoid'
import busboy from 'busboy'
import { createAliyunBilingualSubtitles } from '@/lib/aliyun-media'

export const runtime = 'nodejs'
export const maxDuration = 600 // 10 分钟，大视频上传+转写需要时间

const DATA_DIR = join(process.cwd(), 'data', 'materials')
// 单个文件最大 1 GB
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024

interface ParsedForm {
  mediaFile: { path: string; filename: string; contentType: string } | null
  subtitleContent: string | null
}

export async function POST(request: NextRequest) {
  try {
    // 先检查 Content-Length，尽早拒绝超大请求
    const contentLength = request.headers.get('content-length')
    if (contentLength && Number(contentLength) > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: '文件太大，最大支持 1 GB' },
        { status: 413 }
      )
    }

    const contentType = request.headers.get('content-type') || ''
    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json({ error: '请求格式错误' }, { status: 400 })
    }

    await mkdir(DATA_DIR, { recursive: true })

    // 用 busboy 流式解析 multipart 表单，绕过 Next.js formData 的大小限制
    const { mediaFile, subtitleContent } = await parseFormStream(
      request,
      contentType,
      DATA_DIR
    )

    if (!mediaFile) {
      return NextResponse.json({ error: 'No media file provided' }, { status: 400 })
    }

    const mediaType = inferMediaType(mediaFile.filename, mediaFile.contentType)
    if (!mediaType) {
      return NextResponse.json({ error: 'Unsupported media type' }, { status: 400 })
    }

    const id = nanoid()
    const mediaExt = mediaFile.filename.split('.').pop() || (mediaType === 'video' ? 'mp4' : 'mp3')
    const mediaFilename = `${id}.${mediaExt}`
    const finalMediaPath = join(DATA_DIR, mediaFilename)

    // 重命名到最终文件名
    const fs = await import('fs/promises')
    await fs.rename(mediaFile.path, finalMediaPath)

    let subtitles = null
    let translationWarning: string | undefined
    if (!subtitleContent) {
      const generated = await createAliyunBilingualSubtitles(finalMediaPath, mediaFile.filename)
      subtitles = generated.subtitles
      translationWarning = generated.translationWarning
    }

    return NextResponse.json({
      audioPath: `/api/materials/serve/${mediaFilename}`,
      mediaType,
      subtitleContent,
      subtitles,
      translationWarning,
      title: mediaFile.filename.replace(/\.[^.]+$/, ''),
    })
  } catch (error) {
    console.error('Upload error:', error)
    return NextResponse.json({
      error: error instanceof Error ? error.message : 'Upload failed',
    }, { status: 500 })
  }
}

/**
 * 用 busboy 流式解析 multipart/form-data
 * 文件直接写入磁盘，不经过内存缓冲，支持大文件上传
 */
function parseFormStream(
  request: NextRequest,
  contentType: string,
  dataDir: string
): Promise<ParsedForm> {
  return new Promise((resolve, reject) => {
    const bb = busboy({
      headers: { 'content-type': contentType },
      limits: {
        fileSize: MAX_UPLOAD_BYTES,
        files: 2, // 一个视频/音频 + 一个字幕
      },
    })

    let mediaFile: ParsedForm['mediaFile'] = null
    let subtitleContent: string | null = null

    bb.on('file', (name, stream, info) => {
      const { filename, mimeType } = info

      if (name === 'media' || name === 'audio') {
        const id = nanoid()
        const ext = filename.split('.').pop() || 'tmp'
        const tmpPath = join(dataDir, `.tmp_${id}.${ext}`)
        const writeStream = createWriteStream(tmpPath)

        let totalBytes = 0
        stream.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length
          if (totalBytes > MAX_UPLOAD_BYTES) {
            writeStream.destroy()
            stream.destroy()
            reject(new Error('文件太大，最大支持 1 GB'))
          }
        })

        stream.pipe(writeStream)

        writeStream.on('finish', () => {
          mediaFile = { path: tmpPath, filename, contentType: mimeType }
        })

        writeStream.on('error', (err) => {
          reject(err)
        })
      } else if (name === 'subtitle') {
        const chunks: Buffer[] = []
        stream.on('data', (chunk: Buffer) => chunks.push(chunk))
        stream.on('end', () => {
          subtitleContent = Buffer.concat(chunks).toString('utf-8')
        })
      } else {
        // 忽略其他字段，消费掉流
        stream.resume()
      }
    })

    bb.on('finish', () => {
      resolve({ mediaFile, subtitleContent })
    })

    bb.on('error', (err) => {
      reject(err)
    })

    // 将 request body 流转给 busboy
    if (request.body) {
      const reader = request.body.getReader()
      const pump = () => {
        reader.read().then(({ done, value }) => {
          if (done) {
            bb.end()
            return
          }
          bb.write(value)
          pump()
        }).catch((err) => {
          reject(err)
        })
      }
      pump()
    } else {
      reject(new Error('No request body'))
    }
  })
}

function inferMediaType(filename: string, mimeType: string): 'audio' | 'video' | null {
  if (mimeType.startsWith('video/')) return 'video'
  if (mimeType.startsWith('audio/')) return 'audio'

  const ext = filename.split('.').pop()?.toLowerCase()
  if (!ext) return null

  if (['mp4', 'm4v', 'mov', 'webm'].includes(ext)) return 'video'
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext)) return 'audio'
  return null
}
