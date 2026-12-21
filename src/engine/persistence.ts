// Persistência local em IndexedDB (via idb) com fallback automático para localStorage e Exportar/Importar JSON

import { openDB } from 'idb'
import type { WorldState } from '../types/simulation'
import { WORLD_SCHEMA_VERSION } from './config'

const DB_NAME = 'aldeia-viva-db'
const STORE_NAME = 'worlds'
const ACTIVE_KEY = 'current-world'
const LOCAL_STORAGE_KEY = 'aldeia-viva-state-v1'

async function getDb() {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    },
  })
}

/** Valida de forma defensiva se um objeto corresponde a um WorldState válido */
export function isValidWorldState(data: unknown): data is WorldState {
  if (!data || typeof data !== 'object') return false
  const obj = data as Partial<WorldState>
  return Boolean(
    obj.clock &&
      obj.weather &&
      Array.isArray(obj.locations) &&
      Array.isArray(obj.services) &&
      Array.isArray(obj.residents) &&
      Array.isArray(obj.diary) &&
      obj.config
  )
}

/** Guarda o estado da aldeia no IndexedDB (ou localStorage como fallback) */
export async function saveWorld(state: WorldState): Promise<void> {
  try {
    const db = await getDb()
    await db.put(STORE_NAME, state, ACTIVE_KEY)
    return
  } catch {
    // Fallback para localStorage
  }
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignorar se o armazenamento estiver cheio ou indisponível
  }
}

/** Carrega o último estado guardado da aldeia */
export async function loadWorld(): Promise<WorldState | null> {
  try {
    const db = await getDb()
    const saved = await db.get(STORE_NAME, ACTIVE_KEY)
    if (isValidWorldState(saved)) return saved
  } catch {
    // Tentar localStorage
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (isValidWorldState(parsed)) return parsed
    }
  } catch {
    return null
  }
  return null
}

/** Remove o estado guardado */
export async function clearSavedWorld(): Promise<void> {
  try {
    const db = await getDb()
    await db.delete(STORE_NAME, ACTIVE_KEY)
  } catch {
    // Ignorar
  }
  try {
    localStorage.removeItem(LOCAL_STORAGE_KEY)
  } catch {
    // Ignorar
  }
}

/** Exporta o estado completo para ficheiro JSON */
export function exportWorldJson(state: WorldState): void {
  const payload = { ...state, version: WORLD_SCHEMA_VERSION }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `aldeia-viva-valadares-${state.clock.year}-${String(state.clock.month).padStart(2, '0')}.json`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/** Importa um estado completo a partir de uma string JSON */
export function parseWorldJson(jsonText: string): WorldState {
  const parsed = JSON.parse(jsonText)
  if (!isValidWorldState(parsed)) {
    throw new Error('O ficheiro JSON não corresponde a um save válido da Aldeia Viva.')
  }
  return parsed
}
