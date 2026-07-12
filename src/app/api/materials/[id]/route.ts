import { NextRequest, NextResponse } from 'next/server'
import { localMaterialsStore } from '@/lib/server-materials'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const material = await localMaterialsStore.get((await params).id)
    if (!material) return NextResponse.json({ error: 'Material not found' }, { status: 404 })
    return NextResponse.json({ material })
  } catch (error) {
    console.error('Get material error:', error)
    return NextResponse.json({ error: 'Failed to get material' }, { status: 500 })
  }
}
