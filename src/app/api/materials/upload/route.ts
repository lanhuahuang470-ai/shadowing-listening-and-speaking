import { NextRequest, NextResponse } from 'next/server'
import { mkdir, unlink, rename } from 'fs/promises'
import { createWriteStream } from 'fs'
import { join } from 'path'
import type { Readable } from 'stream'
import { nanoid } from 'nanoid'
import busboy from 'busboy'
import { createAliyunBilingualSubtitles } from '@/lib/aliyun-media'
import { isLoggedIn } from '@/lib/auth'

export const runtime = 'nodejs'
export const maxDuration = 600 // 10 分钟，大视频上传+转写需要时间

const DATA_DIR = join(process.cwd(), 'data', 'materials')
// 单个文件最大 1 GB
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024
// 允许的文件扩展名白名单（与 serve 路由保持一致）
const ALLOWED_EXTENSIONS = ['mp3', 'wav', 'ogg', 'webm', 'm4a', 'mp4', 'm4v', 'mov', 'aac', 'flac']

// busboy file 事件回调的 info 参数类型
interface FileInfo {
  filename: string
  mimeType: string
  encoding: string
}

interface ParsedForm {
  mediaFile: { path: string; filename: string; contentType: string } | null
  subtitleContent: string | null
  tmpFiles: string[]
}

export async function POST(request: NextRequest) {
  let tmpFiles: string[] = []

  try {
    // 鉴权检查
    if (!(await isLoggedIn())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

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
    const { mediaFile, subtitleContent, tmpFiles: createdTmp } = await parseFormStream(
      request,
      contentType,
      DATA_DIR
    )
    tmpFiles = createdTmp

    if (!mediaFile) {
      await cleanupTmpFiles(tmpFiles)
      return NextResponse.json({ error: 'No media file provided' }, { status: 400 })
    }

    const mediaType = inferMediaType(mediaFile.filename, mediaFile.contentType)
    if (!mediaType) {
      await cleanupTmpFiles(tmpFiles)
      return NextResponse.json({ error: 'Unsupported media type' }, { status: 400 })
    }

    // 扩展名白名单校验，防止危险文件被存储
    const mediaExt = mediaFile.filename.split('.').pop()?.toLowerCase() || ''
    if (!ALLOWED_EXTENSIONS.includes(mediaExt)) {
      await cleanupTmpFiles(tmpFiles)
      return NextResponse.json({ error: '不支持的文件格式' }, { status: 400 })
    }

    const id = nanoid()
    const mediaFilename = `${id}.${mediaExt}`
    const finalMediaPath = join(DATA_DIR, mediaFilename)

    // 重命名到最终文件名
    await rename(mediaFile.path, finalMediaPath)
    // 重命名成功后从临时文件列表移除
    tmpFiles = tmpFiles.filter(f => f !== mediaFile.path)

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
    // 清理临时文件
    if (tmpFiles.length > 0) {
      cleanupTmpFiles(tmpFiles).catch(console.error)
    }
    // 不直接返回原始错误信息，防止泄漏服务器内部结构
    const message = error instanceof Error ? error.message : 'Upload failed'
    const safeMessage = message.includes('文件太大') ? message : '上传失败，请重试'
    return NextResponse.json(
      { error: safeMessage },
      { status: message.includes('文件太大') ? 413 : 500 }
    )
  }
}

async function cleanupTmpFiles(paths: string[]) {
  await Promise.all(
    paths.map(p => unlink(p).catch(() => { /* 忽略删除失败 */ }))
  )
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
    const tmpFiles: string[] = []
    // 跟踪所有文件写入操作，确保 busboy finish 时文件已写入磁盘
    const writePromises: Promise<void>[] = []

    bb.on('file', (name: string, stream: Readable, info: FileInfo) => {
      const { filename, mimeType } = info

      if (name === 'media' || name === 'audio') {
        const id = nanoid()
        const ext = filename.split('.').pop() || 'tmp'
        const tmpPath = join(dataDir, `.tmp_${id}.${ext}`)
        tmpFiles.push(tmpPath)
        const writeStream = createWriteStream(tmpPath)

        let totalBytes = 0
        let rejected = false
        stream.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length
          if (totalBytes > MAX_UPLOAD_BYTES && !rejected) {
            rejected = true
            writeStream.destroy()
            stream.destroy()
            reject(new Error('文件太大，最大支持 1 GB'))
          }
        })

        stream.pipe(writeStream)

        // 用 Promise 跟踪文件写入完成
        writePromises.push(new Promise<void>((resolveWrite, rejectWrite) => {
          writeStream.on('finish', () => {
            if (!rejected) {
              mediaFile = { path: tmpPath, filename, contentType: mimeType }
            }
            resolveWrite()
          })
          writeStream.on('error', (err: NodeJS.ErrnoException) => {
            if (!rejected) reject(err)
            rejectWrite(err)
          })
        }))
      } else if (name === 'subtitle') {
        const chunks: Buffer[] = []
        stream.on('data', (chunk: Buffer) => chunks.push(chunk))
        stream.on('end', () => {
          subtitleContent = Buffer.concat(chunks).toString('utf-8')
        })
      } else {
        // 未知字段的文件，直接终止，防止资源消耗攻击
        stream.destroy()
        bb.destroy()
        reject(new Error('Invalid form field'))
      }
    })

    bb.on('finish', () => {
      // 等所有文件写入磁盘完成后再 resolve
      Promise.all(writePromises)
        .then(() => resolve({ mediaFile, subtitleContent, tmpFiles }))
        .catch((err: Error) => reject(err))
    })

    bb.on('error', (err: Error) => {
      reject(err)
    })

    // 将 request body 流转给 busboy
    if (request.body) {
      const reader = request.body.getReader()
      let rejected = false
      const pump = () => {
        reader.read().then(({ done, value }: { done: boolean; value: Uint8Array | undefined }) => {
          if (rejected) return
          if (done) {
            bb.end()
            return
          }
          // 背压处理：写入过快时暂停读取，等 busboy 缓冲区排空再继续
          const canContinue = bb.write(value)
          if (canContinue) {
            pump()
          } else {
            bb.once('drain', pump)
          }
        }).catch((err: Error) => {
          if (!rejected) {
            rejected = true
            reject(err)
          }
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
