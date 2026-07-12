import type { SubtitleCue } from './types'

const ASR_MODEL = 'qwen3-asr-flash-filetrans'
const TRANSLATION_MODEL = 'qwen-mt-flash'
const DEFAULT_API_BASE = 'https://dashscope.aliyuncs.com'
const POLL_INTERVAL_MS = 3000
const MAX_POLLS = 200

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

export async function createAliyunBilingualSubtitles(file: File): Promise<SubtitleCue[]> {
  const apiKey = requireApiKey()
  const temporaryUrl = await uploadTemporaryFile(file, apiKey)
  const taskId = await submitTranscription(temporaryUrl, apiKey)
  const resultUrl = await waitForTranscription(taskId, apiKey)
  const result = await fetchJson(resultUrl, { cache: 'no-store' }) as AliyunResult
  const cues = parseFileTranscription(result)
  const translations = await translateEnglishSentences(cues.map(cue => cue.text), apiKey)
  return attachTranslations(cues, translations)
}

async function uploadTemporaryFile(file: File, apiKey: string): Promise<string> {
  const base = getApiBase()
  const policy = await fetchJson(
    `${base}/api/v1/uploads?action=getPolicy&model=${encodeURIComponent(ASR_MODEL)}`,
    { headers: authHeaders(apiKey) }
  )
  const data = readRecordField(policy, 'data')
  const uploadHost = readStringField(data, 'upload_host')
  const uploadDir = readStringField(data, 'upload_dir')
  const key = `${uploadDir}/${sanitizeFilename(file.name)}`
  const form = new FormData()

  form.append('OSSAccessKeyId', readStringField(data, 'oss_access_key_id'))
  form.append('Signature', readStringField(data, 'signature'))
  form.append('policy', readStringField(data, 'policy'))
  form.append('x-oss-object-acl', readStringField(data, 'x_oss_object_acl'))
  form.append('x-oss-forbid-overwrite', readStringField(data, 'x_oss_forbid_overwrite'))
  form.append('key', key)
  form.append('success_action_status', '200')
  form.append('file', file, file.name)

  const response = await fetch(uploadHost, { method: 'POST', body: form })
  if (!response.ok) throw new Error(`Aliyun temporary upload failed (${response.status}).`)

  return `oss://${key}`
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

  for (let index = 0; index < sentences.length; index += 4) {
    const batch = sentences.slice(index, index + 4)
    const values = await Promise.all(batch.map(sentence => translateSentence(sentence, apiKey)))
    translations.push(...values)
  }

  return translations
}

async function translateSentence(sentence: string, apiKey: string): Promise<string> {
  const response = await fetchJson(`${getApiBase()}/compatible-mode/v1/chat/completions`, {
    method: 'POST',
    headers: authHeaders(apiKey),
    body: JSON.stringify({
      model: TRANSLATION_MODEL,
      messages: [{ role: 'user', content: sentence }],
      translation_options: {
        source_lang: 'English',
        target_lang: 'Chinese',
      },
    }),
  })
  const choices = isRecord(response) && Array.isArray(response.choices) ? response.choices : []
  const choice = isRecord(choices[0]) ? choices[0] : null
  const message = choice && isRecord(choice.message) ? choice.message : null
  const translation = message && typeof message.content === 'string' ? message.content.trim() : ''
  if (!translation) throw new Error('Aliyun returned an empty translation.')
  return translation
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const message = isRecord(body) && typeof body.message === 'string' ? body.message : response.statusText
    throw new Error(`Aliyun API error (${response.status}): ${message}`)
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
