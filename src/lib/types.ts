export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced'
export type MaterialSource = 'local' | 'youtube' | 'builtin' | 'text'
export type MediaType = 'audio' | 'video'

export interface SubtitleCue {
  index: number
  startTime: number
  endTime: number
  text: string
  translation?: string
}

export interface Material {
  id: string
  title: string
  difficulty: DifficultyLevel
  source: MaterialSource
  mediaType: MediaType
  audioPath: string
  duration: number
  subtitles: SubtitleCue[]
  translationWarning?: string
  createdAt: string
}

export const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5] as const
