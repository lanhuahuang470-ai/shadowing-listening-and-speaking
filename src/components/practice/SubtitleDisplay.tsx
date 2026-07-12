'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import DictionaryPopup from './DictionaryPopup'
import type { SubtitleCue } from '@/lib/types'

interface SubtitleDisplayProps {
  subtitles: SubtitleCue[]
  currentTime: number
  onCueClick: (cue: SubtitleCue) => void
}

export default function SubtitleDisplay({ subtitles, currentTime, onCueClick }: SubtitleDisplayProps) {
  const activeRef = useRef<HTMLButtonElement>(null)
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [dictionary, setDictionary] = useState<{ word: string; x: number; y: number } | null>(null)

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

  return (
    <>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto py-2">
        {subtitles.map((cue, index) => {
          const active = index === currentIndex
          return (
            <button
              key={cue.index}
              ref={active ? activeRef : undefined}
              type="button"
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
              className={`flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors ${
                active ? 'bg-accent-soft' : 'hover:bg-bg-card/60'
              }`}
            >
              <span className={`mt-1 shrink-0 font-mono text-[10px] ${active ? 'text-accent' : 'text-text-muted/45'}`}>
                {formatTime(cue.startTime)}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-[16px] leading-7 ${active ? 'text-text-primary' : 'text-text-secondary'}`}>
                  {cue.text}
                </span>
                {cue.translation && (
                  <span className="mt-1 block text-[12px] leading-5 text-text-muted">
                    {cue.translation}
                  </span>
                )}
              </span>
            </button>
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
