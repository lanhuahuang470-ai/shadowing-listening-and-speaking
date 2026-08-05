import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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

    const corrected = await store.updateSubtitles(created.id, [{
      ...created.subtitles[0],
      text: 'Keep shadowing.',
      translation: '持续跟读。',
    }])

    assert.equal(corrected?.subtitles[0].text, 'Keep shadowing.')
    assert.equal((await store.get(created.id))?.subtitles[0].translation, '持续跟读。')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('deletes a material and its managed local media file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shadow-delete-'))
  try {
    const materialsDir = join(root, 'data', 'materials')
    const mediaPath = join(materialsDir, 'video.mp4')
    await mkdir(materialsDir, { recursive: true })
    await writeFile(mediaPath, 'video')

    const store = createLocalMaterialsStore(root)
    const created = await store.create({
      title: 'Delete me',
      difficulty: 'beginner',
      source: 'local',
      mediaType: 'video',
      audioPath: '/api/materials/serve/video.mp4',
      duration: 42,
      subtitles: [],
    })

    assert.equal(await store.delete(created.id), true)
    assert.equal(await store.get(created.id), undefined)
    await assert.rejects(access(mediaPath), { code: 'ENOENT' })
    assert.equal(await store.delete(created.id), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('refuses to delete a material whose media path escapes the managed directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shadow-delete-safe-'))
  try {
    const outsidePath = join(root, 'outside.mp4')
    await writeFile(outsidePath, 'keep')

    const store = createLocalMaterialsStore(root)
    const created = await store.create({
      title: 'Unsafe path',
      difficulty: 'beginner',
      source: 'local',
      mediaType: 'video',
      audioPath: '/api/materials/serve/../outside.mp4',
      duration: 42,
      subtitles: [],
    })

    await assert.rejects(store.delete(created.id), /managed materials directory/)
    assert.equal((await store.get(created.id))?.id, created.id)
    await access(outsidePath)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
