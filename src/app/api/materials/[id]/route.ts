import { NextRequest, NextResponse } from 'next/server'
import { localMaterialsStore } from '@/lib/server-materials'
import type { SubtitleCue } from '@/lib/types'
import { isLoggedIn } from '@/lib/auth'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isLoggedIn())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const material = await localMaterialsStore.get((await params).id)
    if (!material) return NextResponse.json({ error: 'Material not found' }, { status: 404 })
    return NextResponse.json({ material })
  } catch (error) {
    console.error('Get material error:', error)
    return NextResponse.json({ error: 'Failed to get material' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isLoggedIn())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const body: unknown = await request.json()
    if (!isSubtitleUpdate(body)) {
      return NextResponse.json({ error: 'Invalid subtitles' }, { status: 400 })
    }

    const material = await localMaterialsStore.updateSubtitles((await params).id, body.subtitles)
    if (!material) return NextResponse.json({ error: 'Material not found' }, { status: 404 })
    return NextResponse.json({ material })
  } catch (error) {
    console.error('Update material error:', error)
    return NextResponse.json({ error: 'Failed to update material' }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isLoggedIn())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const deleted = await localMaterialsStore.delete((await params).id)
    if (!deleted) return NextResponse.json({ error: 'Material not found' }, { status: 404 })
    return NextResponse.json({ deleted: true })
  } catch (error) {
    console.error('Delete material error:', error)
    return NextResponse.json({ error: 'Failed to delete material' }, { status: 500 })
  }
}

function isSubtitleUpdate(value: unknown): value is { subtitles: SubtitleCue[] } {
  if (!value || typeof value !== 'object' || !('subtitles' in value) || !Array.isArray(value.subtitles)) return false

  return value.subtitles.every(cue =>
    cue &&
    typeof cue === 'object' &&
    typeof cue.index === 'number' &&
    typeof cue.startTime === 'number' &&
    typeof cue.endTime === 'number' &&
    typeof cue.text === 'string' &&
    (cue.translation === undefined || typeof cue.translation === 'string')
  )
}
