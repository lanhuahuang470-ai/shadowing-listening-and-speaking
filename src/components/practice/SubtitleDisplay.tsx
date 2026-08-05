'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Pencil, X } from 'lucide-react'
import DictionaryPopup from './DictionaryPopup'
import type { SubtitleCue } from '@/lib/types'
import { extractEnglishWord } from '@/lib/words'

interface SubtitleDisplayProps {
  subtitles: SubtitleCue[]
  currentTime: number
  onCueClick: (cue: SubtitleCue) => void
  onSubtitlesChange: (subtitles: SubtitleCue[]) => Promise<void>
}

export default function SubtitleDisplay({ subtitles, currentTime, onCueClick, onSubtitlesChange }: SubtitleDisplayProps) {
  const activeRef = useRef<HTMLDivElement>(null)
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [dictionary, setDictionary] = useState<{ word: string; x: number; y: number } | null>(null)
  const [editingCue, setEditingCue] = useState<number | null>(null)
  const [draftText, setDraftText] = useState('')
  const [draftTranslation, setDraftTranslation] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')

  const currentIndex = useMemo(
    () => subtitles.findIndex(cue => currentTime >= cue.startTime && currentTime <= cue.endTime),
    [currentTime, subtitles]
  )

  useEffect(() => {
    activeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [currentIndex])

  useEffect(() => () => {
    if (clickTimerRef.current) clearTimeout(clickTimerRef.current)
  }, [])

  const openDictionary = (word: string, event: React.MouseEvent<HTMLSpanElement>) => {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current)
      clickTimerRef.current = null
    }
    event.stopPropagation()
    setDictionary({ word, x: event.clientX, y: event.clientY })
  }

  const startEditing = (cue: SubtitleCue, event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (clickTimerRef.current) clearTimeout(clickTimerRef.current)
    setEditingCue(cue.index)
    setDraftText(cue.text)
    setDraftTranslation(cue.translation || '')
    setEditError('')
  }

  const cancelEditing = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    setEditingCue(null)
    setEditError('')
  }

  const saveEditing = async (cue: SubtitleCue, event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    const text = draftText.trim()
    if (!text) {
      setEditError('英文字幕不能为空。')
      return
    }

    setSaving(true)
    setEditError('')
    try {
      await onSubtitlesChange(subtitles.map(item => item.index === cue.index
        ? { ...item, text, translation: draftTranslation.trim() || undefined }
        : item
      ))
      setEditingCue(null)
    } catch (error) {
      setEditError(error instanceof Error ? error.message : '保存失败，请重试。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto py-2">
        {subtitles.map((cue, index) => {
          const active = index === currentIndex
          return (
            <div
              key={cue.index}
              ref={active ? activeRef : undefined}
              role="button"
              tabIndex={0}
              onClick={event => {
                if (event.detail > 1) return
                if (clickTimerRef.current) clearTimeout(clickTimerRef.current)
                clickTimerRef.current = setTimeout(() => {
                  onCueClick(cue)
                  clickTimerRef.current = null
                }, 220)
              }}
              onDoubleClick={event => {
                if (clickTimerRef.current) {
                  clearTimeout(clickTimerRef.current)
                  clickTimerRef.current = null
                }
                const word = getSelectedWord()
                if (!word) return
                setDictionary({ word, x: event.clientX, y: event.clientY })
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') onCueClick(cue)
              }}
              className={`group flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors ${
                active ? 'bg-accent-soft' : 'hover:bg-bg-card/60'
              }`}
            >
              <span className={`mt-1 shrink-0 font-mono text-[10px] ${active ? 'text-accent' : 'text-text-muted/45'}`}>
                {formatTime(cue.startTime)}
              </span>
              <div className="min-w-0 flex-1">
                {editingCue === cue.index ? (
                  <div className="space-y-2" onClick={event => event.stopPropagation()}>
                    <textarea
                      value={draftText}
                      onChange={event => setDraftText(event.target.value)}
                      aria-label="英文字幕"
                      className="min-h-16 w-full resize-y rounded-md border border-border bg-bg-inset px-2.5 py-2 text-[14px] leading-6 text-text-primary outline-none focus:border-accent"
                    />
                    <textarea
                      value={draftTranslation}
                      onChange={event => setDraftTranslation(event.target.value)}
                      aria-label="中文字幕"
                      className="min-h-14 w-full resize-y rounded-md border border-border bg-bg-inset px-2.5 py-2 text-[12px] leading-5 text-text-secondary outline-none focus:border-accent"
                    />
                    {editError && <p className="text-xs text-red">{editError}</p>}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={cancelEditing}
                        disabled={saving}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-text-muted hover:bg-bg-card"
                      >
                        <X size={13} /> 取消
                      </button>
                      <button
                        type="button"
                        onClick={event => void saveEditing(cue, event)}
                        disabled={saving}
                        className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1.5 text-xs font-medium text-bg-primary disabled:opacity-60"
                      >
                        {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} 保存
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-2">
                      <span className={`min-w-0 flex-1 text-[16px] leading-7 ${active ? 'text-text-primary' : 'text-text-secondary'}`}>
                        <SubtitleWords text={cue.text} onWordDoubleClick={openDictionary} />
                      </span>
                      <button
                        type="button"
                        onClick={event => startEditing(cue, event)}
                        className="shrink-0 rounded p-1 text-text-muted/60 transition hover:bg-bg-card hover:text-text-primary"
                        aria-label={`编辑 ${formatTime(cue.startTime)} 的字幕`}
                      >
                        <Pencil size={13} />
                      </button>
                    </div>
                    {cue.translation && (
                      <span className="mt-1 block text-[12px] leading-5 text-text-muted">
                        {cue.translation}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {dictionary && (
        <DictionaryPopup
          word={dictionary.word}
          position={{ x: dictionary.x, y: dictionary.y }}
          onClose={() => setDictionary(null)}
        />
      )}
    </>
  )
}

function SubtitleWords({
  text,
  onWordDoubleClick,
}: {
  text: string
  onWordDoubleClick: (word: string, event: React.MouseEvent<HTMLSpanElement>) => void
}) {
  return text.split(/(\s+)/).map((part, index) => {
    const word = extractEnglishWord(part)
    if (!word) return part

    return (
      <span
        key={`${part}-${index}`}
        onDoubleClick={event => onWordDoubleClick(word, event)}
        className="cursor-pointer rounded-sm hover:bg-accent-soft"
      >
        {part}
      </span>
    )
  })
}

function getSelectedWord(): string | null {
  const selected = window.getSelection()?.toString().trim() || ''
  const word = selected.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/)?.[0]
  return word || null
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = Math.floor(seconds % 60)
  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`
}
