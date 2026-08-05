'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Upload } from 'lucide-react'
import { getMaterial, updateMaterialSubtitles } from '@/lib/materials'
import SubtitleDisplay from './SubtitleDisplay'
import VideoPlayer, { type VideoPlayerHandle } from './VideoPlayer'
import type { Material, SubtitleCue } from '@/lib/types'

interface PracticePageProps {
  materialId: string
}

export default function PracticePage({ materialId }: PracticePageProps) {
  const [material, setMaterial] = useState<Material | null>()
  const [currentTime, setCurrentTime] = useState(0)
  const playerRef = useRef<VideoPlayerHandle>(null)

  useEffect(() => {
    let active = true
    getMaterial(materialId)
      .then(value => { if (active) setMaterial(value || null) })
      .catch(() => { if (active) setMaterial(null) })
    return () => { active = false }
  }, [materialId])

  const handleCueClick = useCallback((cue: SubtitleCue) => {
    playerRef.current?.seekTo(cue.startTime)
    setCurrentTime(cue.startTime)
  }, [])

  const handleSubtitlesChange = useCallback(async (subtitles: SubtitleCue[]) => {
    const updated = await updateMaterialSubtitles(materialId, subtitles)
    setMaterial(updated)
  }, [materialId])

  if (material === undefined) {
    return (
      <div className="flex h-screen items-center justify-center bg-bg-primary">
        <Loader2 size={20} className="animate-spin text-text-muted" />
      </div>
    )
  }

  if (!material || material.mediaType !== 'video') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-bg-primary">
        <p className="text-[14px] text-text-muted">找不到这个视频</p>
        <Link href="/" className="text-[13px] text-accent">返回首页</Link>
      </div>
    )
  }

  return (
    <main className="flex h-screen min-h-0 flex-col overflow-hidden bg-bg-primary">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-border-subtle px-5 md:px-8">
        <Link href="/" className="flex items-center gap-2 text-[13px] text-text-muted transition-colors hover:text-text-primary">
          <ArrowLeft size={16} />
          返回
        </Link>
        <p className="max-w-[50vw] truncate text-[13px] font-medium text-text-secondary">
          {material.title}
        </p>
        <Link href="/" className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-[12px] text-text-secondary transition-colors hover:border-border-active hover:text-text-primary">
          <Upload size={14} />
          新视频
        </Link>
      </header>

      {material.translationWarning && (
        <p className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-center text-xs text-amber-800">
          {material.translationWarning}
        </p>
      )}

      <div className="mx-auto grid min-h-0 w-full max-w-[1500px] flex-1 grid-cols-1 gap-5 overflow-hidden p-4 md:p-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
        <section className="flex min-h-0 items-center overflow-hidden rounded-2xl bg-black/20 p-3 md:p-5">
          <div className="w-full">
            <VideoPlayer
              ref={playerRef}
              videoUrl={material.audioPath}
              onTimeUpdate={setCurrentTime}
            />
          </div>
        </section>

        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-bg-secondary p-3 md:p-4">
          <div className="flex items-center justify-between border-b border-border-subtle px-2 pb-3">
            <div>
              <h1 className="text-[15px] font-semibold text-text-primary">字幕对照</h1>
              <p className="mt-1 text-[11px] text-text-muted">点击字幕跳转 · 双击单词查看解释</p>
            </div>
            <span className="rounded-full bg-bg-inset px-2.5 py-1 text-[10px] text-text-muted">
              {material.subtitles.length} 句
            </span>
          </div>

          <SubtitleDisplay
            subtitles={material.subtitles}
            currentTime={currentTime}
            onCueClick={handleCueClick}
            onSubtitlesChange={handleSubtitlesChange}
          />
        </section>
      </div>
    </main>
  )
}
