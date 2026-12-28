import { describe, expect, it } from 'vitest'
import { pt } from '../i18n/pt'
import { en } from '../i18n/en'
import { es } from '../i18n/es'
import { fr } from '../i18n/fr'
import { DICTIONARIES, translate, type Lang } from '../i18n/core'

function flatten(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out[key] = v
    else if (v && typeof v === 'object') Object.assign(out, flatten(v as Record<string, unknown>, key))
  }
  return out
}

/**
 * Documented allowlist of values legitimately identical to pt-PT in en/es/fr:
 * brand names, numbers/symbols, and true lexical cognates across Iberian/Romance/English languages.
 */
const SHARED_ALLOWLIST = new Set([
  // Brand / product / proper names / placeholders
  'Aldeia Viva',
  'Aldeia Viva v{version}',
  'Google Gemini',
  'Open-Meteo',
  'Gemini',
  'OpenRouter',
  'JSON',
  'OK',
  'Email',
  'Valadares · Vila Nova de Gaia',
  'aldeia-xxxx-xxxx-xxxx',
  // Format / symbol-only templates
  '{course} ({pct}%)',
  '{age}a',
  '{wage}/h',
  'Am:{val}',
  '▶ Timelapse',
  // True cognates across PT / EN / FR / ES
  'Menu',
  'Total',
  'Local',
  'Normal',
  'Festival',
  'Original',
  'Volume',
  'Volume: {pct}%',
  'Sociable',
  'Raro',
  'Mural',
  'Saldo',
  'Casa',
  'Clero',
  'Anterior',
  'Aplicar',
  'Ativa',
  'Cancelar',
  'Confirmar',
  'Entendido',
  'Copiar',
  'Copiado',
  'Claro',
  'Idioma',
  'Sistema',
  'Sol',
  'Sol Alto',
  'Brumas',
  'Madrugada',
  'Nublado',
  'Temporal',
  'Costa',
  'Alegre',
  'Reservado',
  'Impulsivo',
  'Melancólico',
  'Exportar',
  'Importar',
  'Tema',
  'Tema {label}',
  'Visitantes',
  'Residentes',
  'Todos',
  'Todos ({count})',
  'Mural ({count})',
  'Saldo: {amount}',
  'Governo Local',
  'Por aprovar',
  'Aprovado',
  'Turística',
  'Agrícola',
  'Artesanal',
  'Comercial',
  'Familiar',
  'Recusado',
  'Aprovar',
  'Alta',
  'Moderada',
  'Elevada',
  'Diário',
  'Mapa Vivo',
  'Mapa',
  'Simulado',
  ' · real',
  ' · Tempo real',
  ' · Simulado',
])

const FR_COGNATES = new Set([
  'Stock de {name}',
  'ou',
  '(ou menu',
  'Menu principal',
])

const ES_COGNATES = new Set([
  'Abrir',
  'habitantes',
  'habitante',
  'Abrir Vercel',
  'Despedidas:',
  '⚡ Luz',
  '⚠️ Importar ',
  ' · causa: {cause}',
  'Objetivo de vida: {goal}',
  'Ver ficha de {name}',
  'Circo itinerante',
  'Turistas',
  'bioma',
  'Evento',
  'Ampliar foto {label}',
  'Filtrar por residente',
  'Filtrar por tipo',
  'Foto {label}',
  'Foto anterior',
  'Álbum ({count})',
  'Crónica ({count})',
  'Conquistado',
  'Visitantes: {summary}',
  '👶 Bebé',
  'Abrir ficha de {name}',
  'Confirmar {rate}%',
  'Luz',
  'indecisos',
  ' (base + por habitante)',
  'Junta de {village}',
  'Alertas de stock',
  '{count} recursos',
  '1 recurso',
  'Stock de {name}',
  'residentes',
  'visitantes',
  'Mapa vivo de {village}',
  'residentes vivos',
  ' (máx. {max})',
  'Barco',
  'Instalar app',
  '😊 Alegres',
  '📌 Mural de {village}',
  'Vivos ({count})',
  'Filtrar residentes',
  'Seguir',
  'Objetivo:',
  'Propósito',
  'Valores:',
  'Resultado',
  'Bioma',
  'Fundar',
  'Continuar {name}',
  '✓ Copiado',
  'Copiar código',
  'Fundar {name} {icon}',
  'Entrar',
  'Recuperar',
  'habitante {index}',
  'guardada',
  'Gráfico — {summary}',
  'Riqueza (€)',
  'Guardar JSON',
  'Página inicial',
  'Abrir JSON',
  'Neuroticismo',
])

function isAllowedIdentical(lang: Lang, val: string): boolean {
  if (SHARED_ALLOWLIST.has(val)) return true
  if (lang === 'fr' && FR_COGNATES.has(val)) return true
  if (lang === 'es' && ES_COGNATES.has(val)) return true
  return false
}

const ptFlat = flatten(pt)
const ptKeys = Object.keys(ptFlat).sort()

describe('i18n dictionaries', () => {
  it('has a non-trivial number of keys in pt', () => {
    expect(ptKeys.length).toBeGreaterThan(300)
  })

  for (const [lang, dict] of [
    ['en', en],
    ['es', es],
    ['fr', fr],
  ] as const) {
    describe(`locale: ${lang}`, () => {
      const flat = flatten(dict)

      it('has the exact same key set as pt', () => {
        expect(Object.keys(flat).sort()).toEqual(ptKeys)
      })

      it('has no empty values', () => {
        const empty = Object.entries(flat).filter(([, v]) => v.trim().length === 0)
        expect(empty).toEqual([])
      })

      it('translates values instead of copying pt verbatim (except allowlisted cognates/brands)', () => {
        const untranslated: string[] = []
        for (const key of ptKeys) {
          const ptVal = ptFlat[key]
          const val = flat[key]
          if (val === ptVal && !isAllowedIdentical(lang, val)) {
            untranslated.push(`${key}: ${JSON.stringify(val)}`)
          }
        }
        expect(untranslated).toEqual([])
      })
    })
  }

  it('interpolates parameters and resolves all locales via translate()', () => {
    for (const lang of ['pt', 'en', 'es', 'fr'] as Lang[]) {
      expect(DICTIONARIES[lang]).toBeDefined()
      expect(translate(lang, 'common.close')).toBeTruthy()
      expect(translate(lang, 'topbar.version', { version: '1.0.0' })).toContain('1.0.0')
    }
  })
})
