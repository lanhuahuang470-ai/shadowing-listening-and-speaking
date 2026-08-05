'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Clock3, Loader2, Play, Trash2, Upload, Video } from 'lucide-react'
import { createMaterial, deleteMaterial, getAllMaterials } from '@/lib/materials'
import type { Material } from '@/lib/types'

type UploadState = 'idle' | 'uploading' | 'processing'

export default function HomePage() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<UploadState>('idle')
  const [error, setError] = useState('')
  const [history, setHistory] = useState<Material[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState('')

  useEffect(() => {
    let active = true

    getAllMaterials()
      .then(materials => {
        if (!active) return
        setHistory(
          materials
            .filter(material => material.mediaType === 'video')
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        )
      })
      .catch(() => {
        if (active) setHistory([])
      })
      .finally(() => {
        if (active) setHistoryLoading(false)
      })

    return () => { active = false }
  }, [])

  const handleVideo = async (file: File) => {
    setError('')

    // 前端先检查大小，避免浪费上传流量
    const maxSize = 200 * 1024 * 1024
    if (file.size > maxSize) {
      setError('文件太大，最大支持 200 MB。')
      return
    }

    setState('uploading')

    try {
      const formData = new FormData()
      formData.append('media', file)

      setState('processing')
      const response = await fetch('/api/materials/upload', {
        method: 'POST',
        body: formData,
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || '视频处理失败，请重试。')

      const duration = await getVideoDuration(result.audioPath)
      const material = await createMaterial({
        title: result.title || file.name.replace(/\.[^.]+$/, ''),
        difficulty: 'beginner',
        source: 'local',
        mediaType: 'video',
        audioPath: result.audioPath,
        duration: Math.round(duration),
        subtitles: Array.isArray(result.subtitles) ? result.subtitles : [],
        translationWarning: typeof result.translationWarning === 'string' ? result.translationWarning : undefined,
      })

      router.push(`/practice/${material.id}`)
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : '视频处理失败，请重试。')
      setState('idle')
    }
  }

  const handleDelete = async (material: Material) => {
    const confirmed = window.confirm(
      `确定删除“${material.title}”吗？\n\n本地视频文件和字幕记录会一起删除，此操作无法撤销。`
    )
    if (!confirmed) return

    setHistoryError('')
    setDeletingId(material.id)
    try {
      await deleteMaterial(material.id)
      setHistory(current => current.filter(item => item.id !== material.id))
    } catch (deleteError) {
      setHistoryError(deleteError instanceof Error ? deleteError.message : '删除失败，请重试。')
    } finally {
      setDeletingId(null)
    }
  }

  const busy = state !== 'idle'

  return (
    <main className="min-h-screen bg-bg-primary px-6">
      <div className="mx-auto max-w-3xl">
        <section className="flex min-h-[66vh] flex-col items-center justify-center py-16 text-center">
          <div className="mb-7 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <Video size={25} strokeWidth={1.8} />
          </div>

          <h1 className="text-[clamp(2rem,6vw,3.5rem)] font-semibold tracking-[-0.05em] text-text-primary">
            上传视频，开始跟读
          </h1>
          <p className="mt-4 max-w-lg text-[15px] leading-7 text-text-muted">
            自动生成英文字幕、中文翻译和对应时间轴。
            <span className="block">点击任意字幕，即可回到那一句。</span>
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,.mp4,.mov,.m4v,.webm"
            className="hidden"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void handleVideo(file)
              event.target.value = ''
            }}
          />

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="mt-10 inline-flex min-w-56 items-center justify-center gap-2.5 rounded-xl bg-accent px-7 py-4 text-[15px] font-semibold text-bg-primary shadow-lg shadow-black/10 transition-transform hover:-translate-y-0.5 hover:bg-accent-hover disabled:cursor-wait disabled:opacity-70"
          >
            {busy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}
            {state === 'processing' ? '正在生成双语字幕…' : state === 'uploading' ? '正在上传…' : '上传英文视频'}
          </button>

          {busy && (
            <p className="mt-4 text-[12px] text-text-muted">
              视频越长，处理时间越久。请保持此页面开启。
            </p>
          )}

          {error && (
            <div className="mt-5 max-w-lg rounded-lg border border-red/20 bg-red/5 px-4 py-3 text-left text-[13px] leading-5 text-red">
              {error}
            </div>
          )}
        </section>

        <section className="border-t border-border-subtle pb-16 pt-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-[16px] font-semibold text-text-primary">学习记录</h2>
              <p className="mt-1 text-[12px] text-text-muted">切换到以前处理过的视频，不会重复调用字幕模型。</p>
            </div>
            {history.length > 0 && (
              <span className="text-[11px] text-text-muted">{history.length} 个视频</span>
            )}
          </div>

          {historyError && (
            <div className="mb-3 rounded-lg border border-red/20 bg-red/5 px-4 py-3 text-[13px] text-red">
              {historyError}
            </div>
          )}

          {historyLoading ? (
            <div className="flex h-24 items-center justify-center text-text-muted">
              <Loader2 size={17} className="animate-spin" />
            </div>
          ) : history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-[13px] text-text-muted">
              上传第一个视频后，它会保存在这里。
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {history.map(material => (
                <div
                  key={material.id}
                  className="group flex min-w-0 items-center rounded-xl border border-border-subtle bg-bg-secondary transition-colors hover:border-border-active hover:bg-bg-card"
                >
                  <Link
                    href={`/practice/${material.id}`}
                    className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                      <Play size={15} className="ml-0.5" />
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-[13px] font-medium text-text-primary">
                        {material.title}
                      </span>
                      <span className="mt-1 flex items-center gap-1.5 text-[11px] text-text-muted">
                        <Clock3 size={11} />
                        {formatDuration(material.duration)} · {material.subtitles.length} 句字幕
                      </span>
                    </span>
                  </Link>
                  <button
                    type="button"
                    aria-label={`删除 ${material.title}`}
                    title="删除本地视频和记录"
                    disabled={deletingId === material.id}
                    onClick={() => void handleDelete(material)}
                    className="mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-red/10 hover:text-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red/50 disabled:cursor-wait disabled:opacity-50"
                  >
                    {deletingId === material.id
                      ? <Loader2 size={15} className="animate-spin" />
                      : <Trash2 size={15} />}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = Math.floor(seconds % 60)
  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`
}

function getVideoDuration(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.src = url
    video.addEventListener('loadedmetadata', () => resolve(video.duration || 0), { once: true })
    video.addEventListener('error', () => reject(new Error('无法读取视频时长。')), { once: true })
  })
}
