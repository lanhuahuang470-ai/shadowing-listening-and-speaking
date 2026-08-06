import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { nanoid } from 'nanoid'
import type { DifficultyLevel, Material, MaterialSource, MediaType, SubtitleCue } from './types'

export interface CreateMaterialData {
  title: string
  difficulty: DifficultyLevel
  source: MaterialSource
  mediaType: MediaType
  audioPath: string
  duration: number
  subtitles: SubtitleCue[]
  translationWarning?: string
}

const VALID_DIFFICULTIES: DifficultyLevel[] = ['beginner', 'intermediate', 'advanced']
const VALID_SOURCES: MaterialSource[] = ['local', 'youtube', 'builtin', 'text']
const VALID_MEDIA_TYPES: MediaType[] = ['audio', 'video']
const MAX_TITLE_LENGTH = 200
const MAX_SUBTITLES = 5000

export function isValidCreateMaterialData(value: unknown): value is CreateMaterialData {
  if (!value || typeof value !== 'object') return false

  const v = value as Record<string, unknown>

  // 必需字段检查
  if (typeof v.title !== 'string' || !v.title.trim() || v.title.length > MAX_TITLE_LENGTH) return false
  if (typeof v.difficulty !== 'string' || !VALID_DIFFICULTIES.includes(v.difficulty as DifficultyLevel)) return false
  if (typeof v.source !== 'string' || !VALID_SOURCES.includes(v.source as MaterialSource)) return false
  if (typeof v.mediaType !== 'string' || !VALID_MEDIA_TYPES.includes(v.mediaType as MediaType)) return false
  if (typeof v.audioPath !== 'string' || !v.audioPath.startsWith('/api/materials/serve/')) return false
  if (typeof v.duration !== 'number' || !Number.isFinite(v.duration) || v.duration < 0) return false
  if (!Array.isArray(v.subtitles) || v.subtitles.length > MAX_SUBTITLES) return false

  // 翻译警告可选，但如果有必须是字符串
  if (v.translationWarning !== undefined && typeof v.translationWarning !== 'string') return false

  // 验证每个字幕条目
  return v.subtitles.every((cue: unknown) => isValidSubtitleCue(cue))
}

function isValidSubtitleCue(value: unknown): value is SubtitleCue {
  if (!value || typeof value !== 'object') return false

  const cue = value as Record<string, unknown>

  if (typeof cue.index !== 'number' || !Number.isInteger(cue.index) || cue.index < 0) return false
  if (typeof cue.startTime !== 'number' || !Number.isFinite(cue.startTime) || cue.startTime < 0) return false
  if (typeof cue.endTime !== 'number' || !Number.isFinite(cue.endTime) || cue.endTime <= cue.startTime) return false
  if (typeof cue.text !== 'string') return false
  if (cue.translation !== undefined && typeof cue.translation !== 'string') return false

  return true
}

interface MaterialIndex {
  version: 1
  materials: Material[]
}

const INDEX_FILENAME = 'index.json'

export function createLocalMaterialsStore(rootDir = process.cwd()) {
  const materialsDir = join(rootDir, 'data', 'materials')
  const indexPath = join(materialsDir, INDEX_FILENAME)

  async function readIndex(): Promise<MaterialIndex> {
    try {
      const parsed = JSON.parse(await readFile(indexPath, 'utf-8')) as Partial<MaterialIndex>
      return { version: 1, materials: Array.isArray(parsed.materials) ? parsed.materials : [] }
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return { version: 1, materials: [] }
      }
      throw error
    }
  }

  async function writeIndex(index: MaterialIndex): Promise<void> {
    await mkdir(materialsDir, { recursive: true })
    const temporaryPath = join(materialsDir, `${INDEX_FILENAME}.${nanoid()}.tmp`)
    await writeFile(temporaryPath, `${JSON.stringify(index, null, 2)}\n`)
    await rename(temporaryPath, indexPath)
  }

  return {
    async list(): Promise<Material[]> {
      const index = await readIndex()
      return [...index.materials].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },

    async get(id: string): Promise<Material | undefined> {
      const index = await readIndex()
      return index.materials.find(material => material.id === id)
    },

    async create(data: CreateMaterialData): Promise<Material> {
      const index = await readIndex()
      const material: Material = {
        id: nanoid(),
        title: data.title.trim(),
        difficulty: data.difficulty,
        source: data.source,
        mediaType: data.mediaType,
        audioPath: data.audioPath,
        duration: Math.max(0, data.duration),
        subtitles: data.subtitles,
        translationWarning: data.translationWarning,
        createdAt: new Date().toISOString(),
      }
      await writeIndex({ version: 1, materials: [material, ...index.materials] })
      return material
    },

    async updateSubtitles(id: string, subtitles: SubtitleCue[]): Promise<Material | undefined> {
      const index = await readIndex()
      const materialIndex = index.materials.findIndex(material => material.id === id)
      if (materialIndex === -1) return undefined

      const material = { ...index.materials[materialIndex], subtitles }
      const materials = [...index.materials]
      materials[materialIndex] = material
      await writeIndex({ version: 1, materials })
      return material
    },

    async delete(id: string): Promise<boolean> {
      const index = await readIndex()
      const materialIndex = index.materials.findIndex(material => material.id === id)
      if (materialIndex === -1) return false

      const mediaPath = getManagedMediaPath(index.materials[materialIndex].audioPath, materialsDir)
      const stagedMediaPath = `${mediaPath}.${nanoid()}.delete`
      let mediaWasStaged = false

      try {
        await rename(mediaPath, stagedMediaPath)
        mediaWasStaged = true
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
      }

      try {
        await writeIndex({
          version: 1,
          materials: index.materials.filter(material => material.id !== id),
        })
      } catch (error) {
        if (mediaWasStaged) await rename(stagedMediaPath, mediaPath)
        throw error
      }

      if (mediaWasStaged) await unlink(stagedMediaPath)
      return true
    },
  }
}

function getManagedMediaPath(audioPath: string, materialsDir: string): string {
  const prefix = '/api/materials/serve/'
  if (!audioPath.startsWith(prefix)) {
    throw new Error('Media path is outside the managed materials directory')
  }

  const encodedFilename = audioPath.slice(prefix.length).split(/[?#]/, 1)[0]
  const filename = decodeURIComponent(encodedFilename)
  const mediaPath = join(materialsDir, filename)
  const relativePath = relative(materialsDir, mediaPath)

  if (!filename || relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    throw new Error('Media path is outside the managed materials directory')
  }

  return mediaPath
}

export const localMaterialsStore = createLocalMaterialsStore()
