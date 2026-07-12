import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalMaterialsStore } from '../src/lib/server-materials.ts'

test('persists and retrieves processed video history', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shadow-history-'))
  try {
    const store = createLocalMaterialsStore(root)
    const created = await store.create({
      title: 'Practice video',
      difficulty: 'beginner',
      source: 'local',
      mediaType: 'video',
      audioPath: '/api/materials/serve/video.mp4',
      duration: 42,
      subtitles: [{
        index: 0,
        startTime: 0,
        endTime: 3,
        text: 'Keep practicing.',
        translation: '继续练习。',
      }],
    })

    assert.equal((await store.get(created.id))?.title, 'Practice video')
    assert.deepEqual((await store.list()).map(material => material.id), [created.id])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
