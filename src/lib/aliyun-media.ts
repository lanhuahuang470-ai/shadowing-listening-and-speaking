import type { SubtitleCue } from './types'
import { openAsBlob } from 'node:fs'

const ASR_MODEL = 'qwen3-asr-flash-filetrans'
const TRANSLATION_MODEL = 'qwen-mt-flash'
const DEFAULT_API_BASE = 'https://dashscope.aliyuncs.com'
const POLL_INTERVAL_MS = 3000
const MAX_POLLS = 200
const SENTENCES_PER_BATCH = 10
const MIN_TRANSLATION_REQUEST_INTERVAL_MS = 8000
const MAX_RETRIES = 4
const RETRY_BASE_DELAY_MS = 10000
const MAX_FORMAT_ATTEMPTS = 2
const MAX_TEMPORARY_UPLOAD_ATTEMPTS = 3
const TEMPORARY_UPLOAD_RETRY_DELAY_MS = 5000

let nextTranslationRequestAt = 0

interface AliyunSentence {
  begin_time?: unknown
  end_time?: unknown
  text?: unknown
}

interface AliyunTranscription {
  sentences?: AliyunSentence[]
}

interface AliyunResult {
  transcripts?: AliyunTranscription[]
}

class TranslationFormatError extends Error {}

class AliyunApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(`Aliyun API error (${status}): ${message}`)
    this.status = status
  }
}

export function parseFileTranscription(result: AliyunResult): SubtitleCue[] {
  const sentences = result.transcripts?.flatMap(transcript => transcript.sentences || []) || []
  const cues = sentences.flatMap((sentence, index) => {
    const start = Number(sentence.begin_time)
    const end = Number(sentence.end_time)
    const text = String(sentence.text || '').trim()

    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !text) return []

    return [{
      index,
      startTime: start / 1000,
      endTime: end / 1000,
      text,
    }]
  })

  if (cues.length === 0) {
    throw new Error('Aliyun returned no timed English sentences.')
  }

  return cues.map((cue, index) => ({ ...cue, index }))
}

export function resolveTranscriptionUrl(task: unknown): string | null {
  if (!isRecord(task)) return null
  const output = isRecord(task.output) ? task.output : null
  const result = output && isRecord(output.result) ? output.result : null
  return result && typeof result.transcription_url === 'string'
    ? result.transcription_url
    : null
}

export function attachTranslations(cues: SubtitleCue[], translations: string[]): SubtitleCue[] {
  if (cues.length !== translations.length) {
    throw new Error('Aliyun translation count does not match subtitle count.')
  }

  return cues.map((cue, index) => ({
    ...cue,
    translation: translations[index].trim(),
  }))
}

export interface SubtitleGenerationResult {
  subtitles: SubtitleCue[]
  translationWarning?: string
}

export async function createAliyunBilingualSubtitles(filePath: string, filename: string): Promise<SubtitleGenerationResult> {
  const apiKey = requireApiKey()
  const temporaryUrl = await uploadTemporaryFile(filePath, filename, apiKey)
  const taskId = await submitTranscription(temporaryUrl, apiKey)
  const resultUrl = await waitForTranscription(taskId, apiKey)
  const result = await fetchJson(resultUrl, { cache: 'no-store' }) as AliyunResult
  const cues = parseFileTranscription(result)
  try {
    const translations = await translateEnglishSentences(cues.map(cue => cue.text), apiKey)
    return { subtitles: attachTranslations(cues, translations) }
  } catch (error) {
    if (!isRateLimitError(error) && !(error instanceof TranslationFormatError) && !isBadRequestError(error)) throw error

    console.warn('Chinese translation could not be completed. Saving timed English subtitles instead.', error)
    return {
      subtitles: cues,
      translationWarning: '英文字幕已保存。阿里云暂未返回完整的中文翻译，稍后可重新生成。',
    }
  }
}

async function uploadTemporaryFile(filePath: string, filename: string, apiKey: string): Promise<string> {
  const base = getApiBase()
  const policy = await fetchJson(
    `${base}/api/v1/uploads?action=getPolicy&model=${encodeURIComponent(ASR_MODEL)}`,
    { headers: authHeaders(apiKey) }
  )
  const data = readRecordField(policy, 'data')
  const uploadHost = readStringField(data, 'upload_host')
  const uploadDir = readStringField(data, 'upload_dir')
  const key = `${uploadDir}/${sanitizeFilename(filename)}`
  const form = new FormData()
  const file = await openAsBlob(filePath)

  form.append('OSSAccessKeyId', readStringField(data, 'oss_access_key_id'))
  form.append('Signature', readStringField(data, 'signature'))
  form.append('policy', readStringField(data, 'policy'))
  form.append('x-oss-object-acl', readStringField(data, 'x_oss_object_acl'))
  form.append('x-oss-forbid-overwrite', readStringField(data, 'x_oss_forbid_overwrite'))
  form.append('key', key)
  form.append('success_action_status', '200')
  form.append('file', file, filename)

  for (let attempt = 0; attempt < MAX_TEMPORARY_UPLOAD_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(uploadHost, { method: 'POST', body: form })
      if (!response.ok) throw new Error(`Aliyun temporary upload failed (${response.status}).`)
      return `oss://${key}`
    } catch (error) {
      if (!isRetryableUploadError(error) || attempt === MAX_TEMPORARY_UPLOAD_ATTEMPTS - 1) throw error

      const waitMs = TEMPORARY_UPLOAD_RETRY_DELAY_MS * (attempt + 1)
      console.warn(`Temporary media upload hit a socket buffer limit, retrying in ${waitMs}ms (attempt ${attempt + 1}/${MAX_TEMPORARY_UPLOAD_ATTEMPTS})...`)
      await delay(waitMs)
    }
  }

  throw new Error('Aliyun temporary upload failed after retries.')
}

async function submitTranscription(fileUrl: string, apiKey: string): Promise<string> {
  const response = await fetchJson(`${getApiBase()}/api/v1/services/audio/asr/transcription`, {
    method: 'POST',
    headers: {
      ...authHeaders(apiKey),
      'X-DashScope-Async': 'enable',
      'X-DashScope-OssResourceResolve': 'enable',
    },
    body: JSON.stringify({
      model: ASR_MODEL,
      input: { file_url: fileUrl },
      parameters: {
        channel_id: [0],
        language: 'en',
        enable_itn: true,
        enable_words: true,
      },
    }),
  })
  const output = readRecordField(response, 'output')
  return readStringField(output, 'task_id')
}

async function waitForTranscription(taskId: string, apiKey: string): Promise<string> {
  for (let attempt = 0; attempt < MAX_POLLS; attempt += 1) {
    const response = await fetchJson(`${getApiBase()}/api/v1/tasks/${encodeURIComponent(taskId)}`, {
      headers: authHeaders(apiKey),
      cache: 'no-store',
    })
    const output = readRecordField(response, 'output')
    const status = readStringField(output, 'task_status')

    if (status === 'SUCCEEDED') {
      const url = resolveTranscriptionUrl(response)
      if (!url) throw new Error('Aliyun transcription finished without a result URL.')
      return url
    }
    if (status === 'FAILED' || status === 'CANCELED' || status === 'UNKNOWN') {
      const message = typeof output.message === 'string' ? output.message : status
      throw new Error(`Aliyun transcription failed: ${message}`)
    }

    await delay(POLL_INTERVAL_MS)
  }

  throw new Error('Aliyun transcription timed out. Try a shorter video.')
}

async function translateEnglishSentences(sentences: string[], apiKey: string): Promise<string[]> {
  const translations: string[] = []

  for (let index = 0; index < sentences.length; index += SENTENCES_PER_BATCH) {
    const batch = sentences.slice(index, index + SENTENCES_PER_BATCH)
    console.log(`Translating batch ${Math.floor(index / SENTENCES_PER_BATCH) + 1} (${batch.length} sentences)...`)

    translations.push(...await translateBatch(batch, apiKey))
  }

  return translations
}

async function translateBatch(sentences: string[], apiKey: string): Promise<string[]> {
  try {
    return await translateBatchOnce(sentences, apiKey)
  } catch (error) {
    if (!isBadRequestError(error) || sentences.length === 1) throw error

    const middle = Math.ceil(sentences.length / 2)
    console.warn(`Aliyun rejected a ${sentences.length}-sentence translation batch. Splitting it into smaller requests.`)
    const first = await translateBatch(sentences.slice(0, middle), apiKey)
    const second = await translateBatch(sentences.slice(middle), apiKey)
    return [...first, ...second]
  }
}

async function translateBatchOnce(sentences: string[], apiKey: string): Promise<string[]> {
  const tagged = sentences.map((sentence, index) => `[${index + 1}] ${sentence}`).join('\n')

  for (let attempt = 0; attempt < MAX_FORMAT_ATTEMPTS; attempt += 1) {
    const response = await fetchJsonWithRetry(`${getApiBase()}/compatible-mode/v1/chat/completions`, {
      method: 'POST',
      headers: authHeaders(apiKey),
      body: JSON.stringify({
        model: TRANSLATION_MODEL,
        messages: [{ role: 'user', content: tagged }],
        translation_options: {
          source_lang: 'English',
          target_lang: 'Chinese',
        },
      }),
    })

    const choices = isRecord(response) && Array.isArray(response.choices) ? response.choices : []
    const choice = isRecord(choices[0]) ? choices[0] : null
    const message = choice && isRecord(choice.message) ? choice.message : null
    const content = message && typeof message.content === 'string' ? message.content.trim() : ''

    try {
      return parseTaggedTranslations(content, sentences.length)
    } catch (error) {
      if (!(error instanceof TranslationFormatError) || attempt === MAX_FORMAT_ATTEMPTS - 1) throw error
      console.warn('Aliyun translation omitted a sentence, retrying the batch once.')
      await delay(MIN_TRANSLATION_REQUEST_INTERVAL_MS)
    }
  }

  throw new TranslationFormatError('Aliyun returned an incomplete batch translation.')
}

export function parseTaggedTranslations(content: string, expectedCount: number): string[] {
  if (!content) throw new TranslationFormatError('Aliyun returned an empty batch translation.')

  const translations = new Map<number, string>()
  for (const line of content.split('\n').map(value => value.trim()).filter(Boolean)) {
    const match = line.match(/^\[(\d+)\]\s*(.+)$/)
    if (!match) continue
    const index = Number(match[1])
    const translation = match[2].trim()
    if (index >= 1 && index <= expectedCount && translation) translations.set(index, translation)
  }

  const ordered = Array.from({ length: expectedCount }, (_, index) => translations.get(index + 1))
  if (ordered.some(translation => !translation)) {
    throw new TranslationFormatError(`Aliyun is missing translation lines: expected ${expectedCount}, got ${translations.size}`)
  }

  return ordered as string[]
}

async function fetchJsonWithRetry(url: string, init?: RequestInit): Promise<unknown> {
  let lastError: Error | null = null

  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    try {
      await waitForTranslationSlot()
      return await fetchJson(url, init)
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
      if (!isRateLimitError(lastError)) throw lastError
      if (attempt === MAX_RETRIES - 1) break

      const waitMs = RETRY_BASE_DELAY_MS * Math.pow(2, attempt)
      console.warn(`Translation rate-limited, retrying in ${waitMs}ms (attempt ${attempt + 1}/${MAX_RETRIES})...`)
      await delay(waitMs)
    }
  }

  throw lastError || new Error('Batch translation failed after retries.')
}

export function isRateLimitError(error: unknown): boolean {
  return error instanceof AliyunApiError ? error.status === 429 : error instanceof Error && error.message.includes('429')
}

export function isRetryableUploadError(error: unknown): boolean {
  const code = getErrorCode(error)
  return code === 'ENOBUFS' || code === 'ECONNRESET' || code === 'ETIMEDOUT'
}

function isBadRequestError(error: unknown): boolean {
  return error instanceof AliyunApiError && error.status === 400
}

async function waitForTranslationSlot(): Promise<void> {
  const waitMs = Math.max(0, nextTranslationRequestAt - Date.now())
  if (waitMs > 0) await delay(waitMs)
  nextTranslationRequestAt = Date.now() + MIN_TRANSLATION_REQUEST_INTERVAL_MS
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const message = isRecord(body) && typeof body.message === 'string'
      ? body.message
      : isRecord(body) && typeof body.code === 'string'
        ? body.code
        : response.statusText
    throw new AliyunApiError(response.status, message)
  }
  return body
}

function authHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  }
}

function requireApiKey(): string {
  const key = process.env.DASHSCOPE_API_KEY?.trim()
  if (!key) throw new Error('DASHSCOPE_API_KEY is required for automatic subtitles.')
  return key
}

function getApiBase(): string {
  return (process.env.DASHSCOPE_API_BASE_URL || DEFAULT_API_BASE).replace(/\/$/, '')
}

function sanitizeFilename(filename: string): string {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, '_')
  return `${Date.now()}-${safe || 'media.mp4'}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  if ('code' in error && typeof error.code === 'string') return error.code
  if ('cause' in error) return getErrorCode(error.cause)
  return null
}

function readRecordField(value: unknown, field: string): Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value[field])) {
    throw new Error(`Aliyun response is missing ${field}.`)
  }
  return value[field]
}

function readStringField(value: Record<string, unknown>, field: string): string {
  if (typeof value[field] !== 'string' || !value[field]) {
    throw new Error(`Aliyun response is missing ${field}.`)
  }
  return value[field]
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}
