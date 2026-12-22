// Som ambiente da aldeia — sem músicas nem ficheiros: tudo procedural
// em WebAudio, a pedido do Silvio (2026-12-22). Cenas conforme a vida
// da aldeia: dia (pássaros e brisa), noite (grilos e mocho), festa
// (multidão e palmas), casamento (sinos e vivas), circo (multidão e
// tambor) e o comboio a chegar e a partir como sons pontuais.

export type AmbientSceneId = 'dia' | 'noite' | 'festa' | 'casamento' | 'circo'

export const AMBIENT_SCENE_LABELS: Record<AmbientSceneId, string> = {
  dia: 'Aldeia de dia',
  noite: 'Aldeia à noite',
  festa: 'Festa na praça',
  casamento: 'Casamento na igreja',
  circo: 'Circo na praça',
}

export interface AmbientContext {
  hour: number
  festival: boolean
  /** Casamento celebrado hoje, ainda em horas de festa. */
  wedding: boolean
  /** Circo na praça (artista presente, fim de tarde/noite). */
  circus: boolean
}

/** Cena que deve soar: casamento > circo > festa > noite > dia. */
export function ambientSceneFor(ctx: AmbientContext): AmbientSceneId {
  const hour = ((Math.floor(ctx.hour) % 24) + 24) % 24
  if (ctx.wedding && hour >= 9 && hour < 23) return 'casamento'
  if (ctx.circus && hour >= 17 && hour < 23) return 'circo'
  if (ctx.festival && (hour >= 9 || hour < 1)) return 'festa'
  if (hour >= 21 || hour < 6) return 'noite'
  return 'dia'
}

// ---------------------------------------------------------------------------
// Preferências (persistidas no aparelho; migram das antigas da música)
// ---------------------------------------------------------------------------

export interface AmbientPrefs {
  enabled: boolean
  /** 0..1 */
  volume: number
}

export const AMBIENT_PREFS_KEY = 'aldeia-viva-som-ambiente'
export const LEGACY_MUSIC_PREFS_KEY = 'aldeia-viva-musica'
export const DEFAULT_AMBIENT_PREFS: AmbientPrefs = { enabled: true, volume: 0.55 }

export function parseAmbientPrefs(raw: string | null | undefined): AmbientPrefs {
  if (!raw) return { ...DEFAULT_AMBIENT_PREFS }
  try {
    const parsed = JSON.parse(raw) as Partial<AmbientPrefs>
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_AMBIENT_PREFS.enabled,
      volume: typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : DEFAULT_AMBIENT_PREFS.volume,
    }
  } catch {
    return { ...DEFAULT_AMBIENT_PREFS }
  }
}

export function readAmbientPrefs(storage?: Pick<Storage, 'getItem'> | null): AmbientPrefs {
  try {
    const store = storage ?? localStorage
    const current = store.getItem(AMBIENT_PREFS_KEY)
    if (current) return parseAmbientPrefs(current)
    // Migração: quem tinha a música ligada/desligada mantém a escolha.
    return parseAmbientPrefs(store.getItem(LEGACY_MUSIC_PREFS_KEY))
  } catch {
    return { ...DEFAULT_AMBIENT_PREFS }
  }
}

export function storeAmbientPrefs(prefs: AmbientPrefs, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    ;(storage ?? localStorage).setItem(AMBIENT_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Modo privado: vale só para esta sessão.
  }
}

// ---------------------------------------------------------------------------
// Motor WebAudio procedural
// ---------------------------------------------------------------------------

type LayerId = 'brisa' | 'multidao' | 'grilos'

const LAYER_GAINS: Record<AmbientSceneId, Record<LayerId, number>> = {
  dia: { brisa: 0.05, multidao: 0.012, grilos: 0 },
  noite: { brisa: 0.028, multidao: 0, grilos: 0.035 },
  festa: { brisa: 0.02, multidao: 0.11, grilos: 0 },
  casamento: { brisa: 0.025, multidao: 0.07, grilos: 0 },
  circo: { brisa: 0.015, multidao: 0.09, grilos: 0 },
}

export class AmbientSoundEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private layers = new Map<LayerId, GainNode>()
  private scheduler: number | null = null
  private scene: AmbientSceneId = 'dia'
  private volume = DEFAULT_AMBIENT_PREFS.volume
  private noiseBuffer: AudioBuffer | null = null

  get running(): boolean {
    return this.ctx !== null && this.ctx.state === 'running'
  }

  start(scene: AmbientSceneId, volume: number): void {
    this.scene = scene
    this.volume = volume
    if (!this.ctx) this.build()
    if (!this.ctx || !this.master) return
    void this.ctx.resume().catch(() => {})
    this.applyGains(1.5)
    if (this.scheduler === null) {
      this.scheduler = window.setInterval(() => this.scheduleEvents(), 600)
    }
  }

  setScene(scene: AmbientSceneId): void {
    if (scene === this.scene) return
    this.scene = scene
    if (this.ctx) this.applyGains(2.5)
  }

  setVolume(volume: number): void {
    this.volume = volume
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, 0.15)
    }
  }

  stop(): void {
    if (this.scheduler !== null) window.clearInterval(this.scheduler)
    this.scheduler = null
    if (this.ctx && this.master) {
      const ctx = this.ctx
      this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.2)
      window.setTimeout(() => { if (this.scheduler === null) void ctx.suspend().catch(() => {}) }, 700)
    }
  }

  /** Comboio a chegar: apito ao longe, estrondo, travões e portas. */
  playTrainArrival(): void {
    if (!this.ctx || !this.master) return
    const t = this.ctx.currentTime
    this.trainHorn(t, 0.05)
    this.trainHorn(t + 1.1, 0.09)
    this.rumble(t + 0.4, 6, 0.16)
    this.brakeSqueal(t + 4.6)
    this.doorChime(t + 6.4)
  }

  /** Comboio a partir: apito, arranque a acelerar e a afastar-se. */
  playTrainDeparture(): void {
    if (!this.ctx || !this.master) return
    const t = this.ctx.currentTime
    this.doorChime(t)
    this.trainHorn(t + 0.9, 0.12)
    // Batidas das juntas dos carris, cada vez mais rápidas e fracas.
    let at = t + 1.6
    let gap = 0.85
    for (let i = 0; i < 16; i++) {
      this.clack(at, 0.14 * (1 - i / 20))
      at += gap
      gap *= 0.86
    }
    this.rumble(t + 1.4, 7, 0.13, true)
  }

  // -- construção -----------------------------------------------------------

  private masterLevel(): number {
    const v = Math.min(1, Math.max(0, this.volume))
    return v * v * 0.9 + v * 0.1
  }

  private build(): void {
    try {
      const AC = window.AudioContext
        ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AC) return
      this.ctx = new AC()
    } catch {
      return
    }
    const ctx = this.ctx
    this.master = ctx.createGain()
    this.master.gain.value = 0
    const comp = ctx.createDynamicsCompressor()
    this.master.connect(comp)
    comp.connect(ctx.destination)

    const seconds = 2
    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate)
    const data = this.noiseBuffer.getChannelData(0)
    let last = 0
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1
      last = (last + 0.02 * white) / 1.02 // ruído rosa aproximado
      data[i] = last * 3.2
    }

    this.makeLayer('brisa', 'lowpass', 420, 0.06)
    this.makeLayer('multidao', 'bandpass', 620, 0.5)
    this.makeCrickets()
  }

  private makeLayer(id: LayerId, type: BiquadFilterType, freq: number, lfoDepth: number): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    src.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = freq
    const gain = ctx.createGain()
    gain.gain.value = 0
    // Respiração lenta da camada (rajadas / ondulação da multidão).
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 0.07 + Math.random() * 0.08
    const lfoGain = ctx.createGain()
    lfoGain.gain.value = lfoDepth
    lfo.connect(lfoGain)
    lfoGain.connect(filter.frequency)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.master)
    src.start()
    lfo.start()
    this.layers.set(id, gain)
  }

  private makeCrickets(): void {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const gain = ctx.createGain()
    gain.gain.value = 0
    gain.connect(this.master)
    for (const freq of [4200, 4700, 5200]) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freq
      const pulse = ctx.createGain()
      pulse.gain.value = 0
      const lfo = ctx.createOscillator()
      lfo.type = 'square'
      lfo.frequency.value = 13 + Math.random() * 7
      const lfoGain = ctx.createGain()
      lfoGain.gain.value = 0.5
      const offset = ctx.createConstantSource()
      offset.offset.value = 0.5
      lfo.connect(lfoGain)
      lfoGain.connect(pulse.gain)
      offset.connect(pulse.gain)
      const level = ctx.createGain()
      level.gain.value = 0.16
      osc.connect(pulse)
      pulse.connect(level)
      level.connect(gain)
      osc.start()
      lfo.start()
      offset.start()
    }
    this.layers.set('grilos', gain)
  }

  private applyGains(fadeSeconds: number): void {
    if (!this.ctx || !this.master) return
    const t = this.ctx.currentTime
    this.master.gain.setTargetAtTime(this.masterLevel(), t, fadeSeconds / 3)
    const gains = LAYER_GAINS[this.scene]
    for (const [id, gain] of this.layers) {
      gain.gain.setTargetAtTime(gains[id], t, fadeSeconds / 3)
    }
  }

  // -- eventos pontuais por cena ---------------------------------------------

  private scheduleEvents(): void {
    if (!this.ctx || this.ctx.state !== 'running') return
    const r = Math.random()
    switch (this.scene) {
      case 'dia':
        if (r < 0.55) this.birdChirp()
        else if (r < 0.62) this.distantBell(0.03)
        break
      case 'noite':
        if (r < 0.1) this.owl()
        else if (r < 0.16) this.dogBark()
        break
      case 'festa':
        if (r < 0.5) this.voiceBlip()
        else if (r < 0.68) this.claps()
        else if (r < 0.74) this.fireworkPop()
        break
      case 'casamento':
        if (r < 0.4) this.churchBell()
        else if (r < 0.62) this.cheer()
        else if (r < 0.8) this.voiceBlip()
        break
      case 'circo':
        if (r < 0.42) this.voiceBlip()
        else if (r < 0.58) this.crowdOoh()
        else if (r < 0.7) this.drumRoll()
        else if (r < 0.8) this.claps()
        break
    }
  }

  private tone(freqFrom: number, freqTo: number, at: number, dur: number, level: number, type: OscillatorType = 'sine'): void {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(freqFrom, at)
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqTo), at + dur)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + dur * 0.25)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    osc.connect(gain)
    gain.connect(this.master)
    osc.start(at)
    osc.stop(at + dur + 0.05)
  }

  private noiseBurst(at: number, dur: number, level: number, freq: number, type: BiquadFilterType = 'bandpass', q = 1): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    src.loop = true
    src.playbackRate.value = 0.7 + Math.random() * 0.7
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = freq
    filter.Q.value = q
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + dur * 0.3)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.master)
    src.start(at)
    src.stop(at + dur + 0.05)
  }

  private birdChirp(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime + Math.random() * 0.3
    const base = 2400 + Math.random() * 1800
    const notes = 2 + Math.floor(Math.random() * 3)
    for (let i = 0; i < notes; i++) {
      this.tone(base, base * (1.15 + Math.random() * 0.3), t + i * 0.16, 0.12, 0.035)
    }
  }

  private owl(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.tone(380, 340, t, 0.35, 0.05)
    this.tone(380, 320, t + 0.55, 0.5, 0.045)
  }

  private dogBark(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    for (let i = 0; i < 2; i++) this.noiseBurst(t + i * 0.28, 0.14, 0.05, 700, 'bandpass', 2)
  }

  private voiceBlip(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime + Math.random() * 0.4
    const base = 140 + Math.random() * 160
    this.tone(base, base * (0.9 + Math.random() * 0.35), t, 0.22, 0.028, 'triangle')
  }

  private claps(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    for (let i = 0; i < 5; i++) {
      this.noiseBurst(t + i * 0.22 + Math.random() * 0.05, 0.07, 0.07, 1800, 'highpass')
    }
  }

  private cheer(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.noiseBurst(t, 1.6, 0.1, 900, 'bandpass', 0.6)
    for (let i = 0; i < 4; i++) {
      const base = 300 + Math.random() * 250
      this.tone(base, base * 1.4, t + Math.random() * 0.5, 0.6, 0.03, 'triangle')
    }
  }

  private crowdOoh(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    for (let i = 0; i < 5; i++) {
      const base = 220 + Math.random() * 180
      this.tone(base, base * 1.25, t + Math.random() * 0.2, 0.9, 0.026, 'triangle')
    }
    this.noiseBurst(t, 1.2, 0.05, 700, 'bandpass', 0.6)
  }

  private drumRoll(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    for (let i = 0; i < 18; i++) {
      this.noiseBurst(t + i * 0.07, 0.06, 0.05 + i * 0.003, 320, 'lowpass')
    }
    this.noiseBurst(t + 1.35, 0.35, 0.12, 260, 'lowpass')
  }

  private fireworkPop(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.noiseBurst(t, 0.5, 0.09, 180, 'lowpass')
    for (let i = 0; i < 6; i++) {
      this.noiseBurst(t + 0.25 + Math.random() * 0.5, 0.08, 0.03, 2600, 'highpass')
    }
  }

  private bellStrike(at: number, level: number, base = 392): void {
    // Parciais inarmónicos de sino.
    for (const [mult, amp, dur] of [[1, 1, 2.6], [2.02, 0.55, 1.9], [2.74, 0.35, 1.3], [3.76, 0.2, 0.8], [0.5, 0.7, 3.2]] as const) {
      this.tone(base * mult, base * mult * 0.999, at, dur, level * amp)
    }
  }

  private churchBell(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.bellStrike(t, 0.11)
    this.bellStrike(t + 0.85, 0.09, 330)
  }

  private distantBell(level: number): void {
    if (!this.ctx) return
    this.bellStrike(this.ctx.currentTime, level, 440)
  }

  // -- comboio ----------------------------------------------------------------

  private trainHorn(at: number, level: number): void {
    // Apito bitonal grave.
    this.tone(311, 311, at, 0.9, level, 'triangle')
    this.tone(370, 370, at, 0.9, level * 0.85, 'triangle')
    this.tone(622, 622, at, 0.9, level * 0.25, 'sine')
  }

  private rumble(at: number, dur: number, level: number, fadeOut = false): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    src.loop = true
    src.playbackRate.value = 0.4
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 160
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, at)
    if (fadeOut) {
      gain.gain.linearRampToValueAtTime(level, at + dur * 0.25)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    } else {
      gain.gain.linearRampToValueAtTime(level, at + dur * 0.75)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    }
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.master)
    src.start(at)
    src.stop(at + dur + 0.1)
  }

  private brakeSqueal(at: number): void {
    this.tone(2400, 1900, at, 1.4, 0.018)
    this.tone(3100, 2600, at + 0.2, 1.1, 0.012)
  }

  private doorChime(at: number): void {
    this.tone(880, 880, at, 0.35, 0.05)
    this.tone(659, 659, at + 0.38, 0.5, 0.05)
  }

  private clack(at: number, level: number): void {
    this.noiseBurst(at, 0.09, level, 500, 'lowpass')
    this.noiseBurst(at + 0.07, 0.09, level * 0.8, 500, 'lowpass')
  }
}
