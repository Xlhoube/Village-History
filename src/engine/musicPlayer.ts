// Player de música da barra: só faixas em ficheiro (public/music/*.mp3,
// geradas no Stable Audio). A música generativa original foi removida a
// pedido do Silvio (2026-12-22) — sem fallback generativo: se um ficheiro
// falhar, há silêncio, nunca o motor WebAudio antigo.
//
// Modo automático (ligado por defeito): a faixa segue a altura da
// aldeia — dia, noite e festa em dia de festa/feriado — com crossfade
// entre faixas. Escolher «próxima faixa» é manual e sobrepõe-se ao
// automático até o utilizador voltar a ligar o botão do relógio.

export interface MusicTrack {
  id: string
  title: string
  /** Caminho público do MP3. */
  src: string
}

export const MUSIC_TRACKS: MusicTrack[] = [
  { id: 'dia', title: 'Aldeia de dia', src: '/music/aldeia-dia.mp3' },
  { id: 'noite', title: 'Aldeia à noite', src: '/music/aldeia-noite.mp3' },
  { id: 'festa', title: 'Festa na praça', src: '/music/aldeia-festa.mp3' },
]

export const DEFAULT_TRACK_ID = 'dia'

export function trackById(id: string | undefined | null): MusicTrack {
  return MUSIC_TRACKS.find((t) => t.id === id) ?? MUSIC_TRACKS[0]
}

/** Próxima faixa da lista, com volta ao início. */
export function nextTrackId(currentId: string | undefined | null): string {
  const idx = MUSIC_TRACKS.findIndex((t) => t.id === currentId)
  return MUSIC_TRACKS[(idx + 1) % MUSIC_TRACKS.length].id
}

// ---------------------------------------------------------------------------
// Preferências (persistidas no aparelho)
// ---------------------------------------------------------------------------

export interface MusicPrefs {
  enabled: boolean
  /** 0..1 */
  volume: number
  /** Faixa manual do player da barra. */
  trackId?: string
  /** Repetir a faixa em loop */
  loop?: boolean
  /**
   * Música automática conforme a altura da aldeia (dia/noite/festa).
   * Ligado por defeito; escolher uma faixa à mão desliga-o e a escolha
   * manual sobrepõe-se até voltar a ligar o automático no player.
   */
  auto?: boolean
}

export const MUSIC_PREFS_KEY = 'aldeia-viva-musica'
export const DEFAULT_MUSIC_PREFS: MusicPrefs = {
  enabled: true, volume: 0.55, trackId: DEFAULT_TRACK_ID, loop: true, auto: true,
}

export function parseMusicPrefs(raw: string | null | undefined): MusicPrefs {
  if (!raw) return { ...DEFAULT_MUSIC_PREFS }
  try {
    const parsed = JSON.parse(raw) as Partial<MusicPrefs>
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_MUSIC_PREFS.enabled,
      volume: typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : DEFAULT_MUSIC_PREFS.volume,
      // Preferências antigas com a faixa generativa (removida) migram
      // para o automático por hora, com «dia» como faixa manual base.
      trackId: MUSIC_TRACKS.some((t) => t.id === parsed.trackId)
        ? parsed.trackId
        : DEFAULT_MUSIC_PREFS.trackId,
      loop: typeof parsed.loop === 'boolean' ? parsed.loop : DEFAULT_MUSIC_PREFS.loop,
      auto: typeof parsed.auto === 'boolean' ? parsed.auto : DEFAULT_MUSIC_PREFS.auto,
    }
  } catch {
    return { ...DEFAULT_MUSIC_PREFS }
  }
}

export function readMusicPrefs(storage?: Pick<Storage, 'getItem'> | null): MusicPrefs {
  try {
    return parseMusicPrefs((storage ?? localStorage).getItem(MUSIC_PREFS_KEY))
  } catch {
    return { ...DEFAULT_MUSIC_PREFS }
  }
}

export function storeMusicPrefs(prefs: MusicPrefs, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    ;(storage ?? localStorage).setItem(MUSIC_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Modo privado: vale só para esta sessão.
  }
}

// ---------------------------------------------------------------------------
// Modo automático por altura da aldeia
// ---------------------------------------------------------------------------

export interface AutoMusicContext {
  /** Hora simulada da aldeia (0-23). */
  hour: number
  /** Festa/feriado a decorrer (não adiado pelo tempo). */
  festival: boolean
}

/** Duração do crossfade entre faixas (ms). */
export const MUSIC_CROSSFADE_MS = 3000

/**
 * Faixa automática para a altura atual:
 * - festa/feriado durante o dia e a noite de festa (09h-01h): festa;
 * - noite e madrugada (21h-06h): noite;
 * - resto do dia: dia.
 */
export function autoTrackIdFor(ctx: AutoMusicContext): string {
  const hour = ((Math.floor(ctx.hour) % 24) + 24) % 24
  if (ctx.festival && (hour >= 9 || hour < 1)) return 'festa'
  if (hour >= 21 || hour < 6) return 'noite'
  return 'dia'
}

/**
 * Faixa que deve soar: em modo automático manda a altura da aldeia;
 * em manual manda a escolha do utilizador (sobrepõe-se ao automático).
 */
export function effectiveTrackId(
  prefs: { trackId?: string; auto?: boolean },
  ctx: AutoMusicContext,
): string {
  if (prefs.auto !== false) return autoTrackIdFor(ctx)
  return trackById(prefs.trackId).id
}

/**
 * Volumes de crossfade de potência constante (equal-power).
 * `progress` 0..1 → [volume da faixa que sai, volume da que entra].
 */
export function crossfadeVolumes(progress: number): [number, number] {
  const p = Math.min(1, Math.max(0, progress))
  const angle = (p * Math.PI) / 2
  return [Math.cos(angle), Math.sin(angle)]
}

/** Volume do <audio> a partir da preferência 0..1 (curva suave). */
export function fileVolumeFor(prefsVolume: number): number {
  const v = Math.min(1, Math.max(0, prefsVolume))
  return Math.min(1, v * v + v * 0.4)
}
