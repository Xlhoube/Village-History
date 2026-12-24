// Cemitério da aldeia: onde se consultam os mortos e a sua história.
import type { Resident, WorldState } from '../types/simulation'

/** Falecidos sepultados, do mais recente para o mais antigo. */
export function deceasedResidents(world: WorldState): Resident[] {
  return world.residents
    .filter((r) => !r.alive)
    .sort((a, b) => (b.deathYear ?? 0) - (a.deathYear ?? 0) || b.age - a.age || a.name.localeCompare(b.name))
}

export function graveLabel(r: Resident): string {
  const years = r.deathYear ? `${r.birthYear}–${r.deathYear}` : `${r.birthYear}–†`
  return `${years} · ${r.age} anos`
}

/** Família conhecida do falecido, para a lápide/ficha resumida. */
export function familyNames(world: WorldState, r: Resident): string[] {
  const name = (id: string | null | undefined) => world.residents.find((x) => x.id === id)?.name
  const out: string[] = []
  const partner = name(r.partnerId)
  if (partner) out.push(`cônjuge de ${partner}`)
  const parents = r.parentIds.map(name).filter(Boolean) as string[]
  if (parents.length) out.push(`filho/a de ${parents.join(' e ')}`)
  const children = r.childIds.map(name).filter(Boolean) as string[]
  if (children.length) out.push(`pai/mãe de ${children.join(', ')}`)
  return out
}
