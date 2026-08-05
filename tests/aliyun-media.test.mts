import test from 'node:test'
import assert from 'node:assert/strict'

import {
  attachTranslations,
  isRateLimitError,
  isRetryableUploadError,
  parseTaggedTranslations,
  parseFileTranscription,
  resolveTranscriptionUrl,
} from '../src/lib/aliyun-media.ts'

test('parses sentence timestamps from a Qwen file transcription result', () => {
  const cues = parseFileTranscription({
    transcripts: [{
      sentences: [
        { begin_time: 120, end_time: 1680, text: 'Good morning.' },
        { begin_time: 1800, end_time: 4020, text: 'Welcome to shadow reading.' },
      ],
    }],
  })

  assert.deepEqual(cues, [
    { index: 0, startTime: 0.12, endTime: 1.68, text: 'Good morning.' },
    { index: 1, startTime: 1.8, endTime: 4.02, text: 'Welcome to shadow reading.' },
  ])
})

test('finds the result URL in a completed Qwen async task', () => {
  assert.equal(
    resolveTranscriptionUrl({
      output: { result: { transcription_url: 'https://example.com/result.json' } },
    }),
    'https://example.com/result.json'
  )
})

test('attaches translations without changing timestamps', () => {
  const cues = parseFileTranscription({
    transcripts: [{ sentences: [{ begin_time: 0, end_time: 1000, text: 'Hello.' }] }],
  })

  assert.deepEqual(attachTranslations(cues, ['你好。']), [{
    index: 0,
    startTime: 0,
    endTime: 1,
    text: 'Hello.',
    translation: '你好。',
  }])
})

test('rejects a translation count that does not match the subtitle count', () => {
  const cues = parseFileTranscription({
    transcripts: [{ sentences: [{ begin_time: 0, end_time: 1000, text: 'Hello.' }] }],
  })

  assert.throws(() => attachTranslations(cues, []), /translation count/i)
})

test('recognizes Aliyun rate-limit failures', () => {
  assert.equal(isRateLimitError(new Error('Aliyun API error (429): Too Many Requests')), true)
  assert.equal(isRateLimitError(new Error('Aliyun API error (500): Internal Server Error')), false)
})

test('recognizes temporary socket-buffer failures as retryable uploads', () => {
  const error = new Error('fetch failed') as Error & { cause?: unknown }
  error.cause = Object.assign(new Error('write ENOBUFS'), { code: 'ENOBUFS' })

  assert.equal(isRetryableUploadError(error), true)
  assert.equal(isRetryableUploadError(new Error('Invalid upload policy')), false)
})

test('orders tagged translations by their source sentence number', () => {
  assert.deepEqual(
    parseTaggedTranslations('[2] 第二句\n[1] 第一句', 2),
    ['第一句', '第二句']
  )
  assert.throws(() => parseTaggedTranslations('[1] 只有一句', 2), /missing translation/i)
})
