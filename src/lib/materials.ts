import type { Material, SubtitleCue } from './types'
import type { CreateMaterialData } from './server-materials'

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error || 'Material request failed')
  }
  return response.json() as Promise<T>
}

export async function getAllMaterials(): Promise<Material[]> {
  const body = await readJson<{ materials: Material[] }>(
    await fetch('/api/materials', { cache: 'no-store' })
  )
  return body.materials
}

export async function getMaterial(id: string): Promise<Material | undefined> {
  const response = await fetch(`/api/materials/${id}`, { cache: 'no-store' })
  if (response.status === 404) return undefined
  const body = await readJson<{ material: Material }>(response)
  return body.material
}

export async function createMaterial(data: CreateMaterialData): Promise<Material> {
  const body = await readJson<{ material: Material }>(
    await fetch('/api/materials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
  )
  return body.material
}

export async function updateMaterialSubtitles(id: string, subtitles: SubtitleCue[]): Promise<Material> {
  const body = await readJson<{ material: Material }>(
    await fetch(`/api/materials/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subtitles }),
    })
  )
  return body.material
}

export async function deleteMaterial(id: string): Promise<void> {
  await readJson<{ deleted: true }>(
    await fetch(`/api/materials/${id}`, { method: 'DELETE' })
  )
}
