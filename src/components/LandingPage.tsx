import { useState } from 'react'
import { BookOpen, CloudRain, GitFork, Moon, Sparkles, Sun, TrainFront, Trash2, Users, Waves } from 'lucide-react'
import { DAY_PHASE_LABELS, formatDateFull, SEASON_LABELS } from '../engine/clock'
import { villageTimeLabelOf } from '../engine/generations'
import { WEATHER_LABELS } from '../engine/weather'
import type { AmbientPrefs } from '../engine/ambientSound'
import type { CloudIdentity } from '../engine/cloud'
import type { WorldState } from '../types/simulation'
import { THEME_OPTIONS, type ThemePreference } from '../theme'
import { InstallButton } from './InstallButton'
import { SetupMenu, type SetupChoices } from './SetupMenu'

interface LandingPageProps {
  world: WorldState | null
  hasSave: boolean
  /** Reinício confirmado: mostrar só a configuração/fundação. */
  restarting?: boolean
  sound: AmbientPrefs
  onSoundChange: (prefs: AmbientPrefs) => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  onEnter: () => void
  onCreateVillage: (choices: SetupChoices) => Promise<void> | void
  cloudPairingCode?: string | null
  onLinkCode?: (code: string) => Promise<string | null>
  accountEmail?: string | null
  onAccount?: (identity: CloudIdentity) => Promise<void>
  onLogout?: () => Promise<void>
  /** Apaga local + nuvem; devolve mensagem de erro ou null. */
  onDeleteVillage?: () => Promise<string | null>
  notice?: string | null
}

const FEATURES = [
  {
    icon: Users,
    title: 'Moradores com vida própria',
    text: 'Personalidades, memórias, relações, empregos, casamentos e filhos — decidem por si, todos os dias.',
  },
  {
    icon: TrainFront,
    title: 'O mundo lá fora chega',
    text: 'Comboio e barco trazem parentes, turistas, feirantes e até um circo. Alguns ficam para sempre.',
  },
  {
    icon: BookOpen,
    title: 'Crónica e jornal',
    text: 'Diário da aldeia, resumo de cada dia e jornal semanal com as notícias que importam (e as outras).',
  },
  {
    icon: GitFork,
    title: 'Genealogia viva',
    text: 'Famílias que crescem e se cruzam ao longo de anos simulados, árvore navegável incluída.',
  },
  {
    icon: CloudRain,
    title: 'Tempo real de Valadares',
    text: 'Meteorologia verdadeira de Vila Nova de Gaia, transposta para a estação em que a aldeia vive.',
  },
  {
    icon: Sparkles,
    title: 'Governo Local',
    text: 'Os habitantes pedem à Junta: uma casa, um serviço, obras. Tu deliberas com o orçamento da aldeia.',
  },
]

function HeroScene({ world }: { world: WorldState | null }) {
  const biome = world?.villageProfile?.biome ?? world?.config?.biome ?? 'costa'
  const phase = world?.clock.dayPhase ?? 'dia'
  const night = phase === 'noite' || phase === 'madrugada'
  const sunset = phase === 'por_do_sol' || phase === 'amanhecer'
  const labels: Record<string, string> = {
    costa: 'Aldeia costeira junto ao mar, com casas brancas, igreja e cais de madeira',
    montanha: 'Aldeia de montanha com casas de pedra e madeira, pastos verdes e picos nevados',
    planicie: 'Aldeia de planície rodeada de searas douradas, hortas e oliveiras',
    floresta: 'Aldeia de floresta rodeada de pinheiros altos e trilhos sombreados',
  }
  return (
    <img
      className="landing-scene"
      src={`/biomes/${biome}.jpg`}
      alt={labels[biome] ?? 'Paisagem da aldeia'}
      style={{
        width: '100%',
        aspectRatio: '16 / 9',
        objectFit: 'cover',
        borderRadius: 16,
        display: 'block',
        filter: night ? 'brightness(0.62) saturate(0.85)' : sunset ? 'saturate(1.1) contrast(1.03)' : undefined,
      }}
    />
  )
}

export function LandingPage({ world, hasSave, restarting = false, sound, onSoundChange, theme, onThemeChange, onEnter, onCreateVillage, cloudPairingCode, onLinkCode, accountEmail, onAccount, onLogout, onDeleteVillage, notice }: LandingPageProps) {
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTyped, setDeleteTyped] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteNameOk = Boolean(world) &&
    deleteTyped.trim().toLowerCase() === world!.villageName.trim().toLowerCase()
  const confirmDelete = async () => {
    if (!onDeleteVillage || !deleteNameOk || deleteBusy) return
    setDeleteBusy(true); setDeleteError(null)
    const error = await onDeleteVillage()
    setDeleteBusy(false)
    if (error) setDeleteError(error)
    else { setDeleteOpen(false); setDeleteTyped('') }
  }
  const population = world ? world.residents.filter((r) => r.alive && !r.emigrated).length : 0
  const lastEntry = world?.diary[0]
  const headline = world?.newspapers[0]?.leadHeadline

  return (
    <div className="landing">
      <a className="skip-link" href="#landing-entrar">Saltar para entrar na aldeia</a>
      <header className="landing-top">
        <span className="landing-brand"><Waves size={17} aria-hidden="true" /> Aldeia Viva</span>
        <div className="theme-bar" role="group" aria-label="Tema da página">
          {THEME_OPTIONS.map((opt) => (
            <button key={opt.value} type="button"
              className={`theme-btn ${theme === opt.value ? 'active' : ''}`}
              aria-pressed={theme === opt.value}
              onClick={() => onThemeChange(opt.value)}>
              {opt.label}
            </button>
          ))}
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-text">
            <p className="landing-eyebrow">Valadares · Vila Nova de Gaia</p>
            <h1 id="landing-title" className="landing-title">{restarting ? 'Fundar uma nova aldeia' : (world?.villageName ?? 'Valadares')}</h1>
            <p className="landing-lede">
              Uma aldeia costeira que vive sozinha: <strong>1 hora real = 1 dia na aldeia</strong>,
              mesmo com a página fechada. Tu observas, segues quem quiseres — e, muito de vez em
              quando, deliberas na Junta os pedidos dos habitantes.
            </p>

            {world && hasSave && !restarting ? (
              <div className="landing-status" role="status">
                <div className="landing-status-row">
                  <span>🌱 {villageTimeLabelOf(world)} · {String(world.clock.hour).padStart(2, '0')}:00</span>
                  <span>{formatDateFull(world.clock)}</span>
                  <span>{SEASON_LABELS[world.clock.season]} · {DAY_PHASE_LABELS[world.clock.dayPhase]}</span>
                </div>
                <div className="landing-status-row">
                  <span><strong>{population}</strong> residentes</span>
                  <span><strong>{world.visitors?.length ?? 0}</strong> visitantes</span>
                  <span>{WEATHER_LABELS[world.weather.condition]} · {Math.round(world.weather.temperature)}°C</span>
                </div>
                {headline ? (
                  <p className="landing-headline">🗞️ {headline}</p>
                ) : lastEntry ? (
                  <p className="landing-headline">Último acontecimento: {lastEntry.title}</p>
                ) : null}
              </div>
            ) : (
              <p className="landing-status landing-status-new" role="status">
                Uma nova aldeia está pronta a nascer, com os primeiros moradores a acordar junto ao mar.
              </p>
            )}

            <div className="landing-actions">
              <SetupMenu
                hasSave={hasSave && !restarting}
                initialOpen={restarting}
                currentVillageName={restarting ? undefined : world?.villageName}
                sound={sound}
                onSoundChange={onSoundChange}
                theme={theme}
                onThemeChange={onThemeChange}
                onContinue={onEnter}
                onCreate={onCreateVillage}
                cloudPairingCode={cloudPairingCode}
                onLinkCode={onLinkCode}
                accountEmail={accountEmail}
                onAccount={onAccount}
                onLogout={onLogout}
                currentVillageId={world?.villageProfile?.id}
              >
              {notice && <p className="landing-status" role="status">{notice}</p>}
              {world && hasSave && !restarting && onDeleteVillage && (
                <div className="delete-village">
                  {!deleteOpen ? (
                    <button type="button" className="btn danger"
                      onClick={() => { setDeleteOpen(true); setDeleteError(null) }}>
                      <Trash2 size={14} aria-hidden="true" /> Apagar aldeia
                    </button>
                  ) : (
                    <div className="delete-village-confirm" role="alertdialog"
                      aria-label={`Apagar a aldeia ${world.villageName}`}>
                      <p>
                        Apagar <strong>«{world.villageName}»</strong> para sempre,
                        neste aparelho e na nuvem da tua conta? Não há volta atrás.
                        Exporta um backup antes, se quiseres guardar a crónica.
                      </p>
                      <label>
                        Escreve o nome da aldeia para confirmar:
                        <input className="input" value={deleteTyped} autoComplete="off"
                          placeholder={world.villageName}
                          onChange={(e) => setDeleteTyped(e.target.value)} />
                      </label>
                      {deleteError && <p role="alert">{deleteError}</p>}
                      <div className="delete-village-actions">
                        <button type="button" className="btn" disabled={deleteBusy}
                          onClick={() => { setDeleteOpen(false); setDeleteTyped(''); setDeleteError(null) }}>
                          Cancelar
                        </button>
                        <button type="button" className="btn danger"
                          disabled={!deleteNameOk || deleteBusy}
                          onClick={() => { void confirmDelete() }}>
                          {deleteBusy ? 'A apagar…' : 'Apagar para sempre'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <InstallButton />
              <p className="landing-sound-note">
                {sound.enabled
                  ? 'Som ambiente da aldeia — pássaros, grilos, festa, sinos e o comboio, conforme a vida da aldeia.'
                  : 'Podes ligá-lo aqui ou nas Definições, quando quiseres.'}
              </p>
              </SetupMenu>
            </div>
          </div>
          <HeroScene world={restarting ? null : world} />
        </section>

        <section className="landing-features" aria-label="O que acontece na aldeia">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <article key={title} className="landing-feature">
              <span className="landing-feature-icon" aria-hidden="true"><Icon size={18} /></span>
              <h2>{title}</h2>
              <p>{text}</p>
            </article>
          ))}
        </section>

        <footer className="landing-footer">
          <span>{world?.clock.dayPhase === 'noite' || world?.clock.dayPhase === 'madrugada'
            ? <><Moon size={14} aria-hidden="true" /> Agora é noite na aldeia — quase toda a gente dorme.</>
            : <><Sun size={14} aria-hidden="true" /> A aldeia está acordada e a mexer.</>}</span>
          <span>Grátis, sem contas. A aldeia guarda-se neste aparelho e, com a nuvem ligada, segue-te para outros aparelhos.</span>
        </footer>
      </main>
    </div>
  )
}
