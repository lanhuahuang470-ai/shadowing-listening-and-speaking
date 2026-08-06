import { NextRequest, NextResponse } from 'next/server'
import { localMaterialsStore, isValidCreateMaterialData } from '@/lib/server-materials'
import { isLoggedIn } from '@/lib/auth'

export async function GET() {
  try {
    if (!(await isLoggedIn())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const materials = await localMaterialsStore.list()
    return NextResponse.json({ materials })
  } catch (error) {
    console.error('List materials error:', error)
    return NextResponse.json({ error: 'Failed to list materials' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!(await isLoggedIn())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const body = await request.json()
    if (!isValidCreateMaterialData(body)) {
      return NextResponse.json({ error: 'Invalid material data' }, { status: 400 })
    }
    const material = await localMaterialsStore.create(body)
    return NextResponse.json({ material }, { status: 201 })
  } catch (error) {
    console.error('Create material error:', error)
    return NextResponse.json({ error: 'Failed to create material' }, { status: 500 })
  }
}
