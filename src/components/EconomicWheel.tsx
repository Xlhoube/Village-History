import { useMemo, useState } from 'react'
import { eur } from '../format'
import { getEconomicWheelSummary, sectorOfService } from '../engine/economy'
import type { EconomicSector, WorldState } from '../types/simulation'

interface SectorMeta {
  id: EconomicSector
  label: string
  icon: string
  color: string
  angleDeg: number
}

const SECTORS: SectorMeta[] = [
  { id: 'primario', label: 'Primário', icon: '🌾', color: '#3f7d3a', angleDeg: -90 },
  { id: 'transformacao', label: 'Transformação', icon: '🥖', color: '#c98a2e', angleDeg: -18 },
  { id: 'comercio', label: 'Comércio', icon: '🧺', color: '#2b6cb0', angleDeg: 54 },
  { id: 'habitantes', label: 'Habitantes', icon: '🏘️', color: '#8c5a32', angleDeg: 126 },
  { id: 'junta', label: 'Junta', icon: '🏛️', color: '#2e5e4e', angleDeg: 198 },
]

const SECTOR_MAP = new Map<EconomicSector, SectorMeta>(SECTORS.map((s) => [s.id, s]))

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }
}

export function EconomicWheel({ world }: { world: WorldState }) {
  const [selected, setSelected] = useState<EconomicSector | null>(null)
  const summary = useMemo(() => getEconomicWheelSummary(world), [world, world.clock.totalTicks])

  const cx = 160
  const cy = 148
  const radius = 98

  const edgeTotals = useMemo(() => {
    const map = new Map<string, { from: EconomicSector; to: EconomicSector; amount: number }>()
    for (const f of summary.flows) {
      const key = `${f.from}->${f.to}`
      const cur = map.get(key)
      if (cur) cur.amount += f.amount
      else map.set(key, { from: f.from, to: f.to, amount: f.amount })
    }
    return [...map.values()]
  }, [summary.flows])

  const maxEdge = edgeTotals.reduce((m, e) => Math.max(m, e.amount), 1)
  const visibleFlows = selected
    ? summary.flows.filter((f) => f.from === selected || f.to === selected)
    : summary.flows

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <span className="gov-row-meta">
          {summary.usingLastDay ? 'A mostrar o último dia completo.' : 'Fluxos registados hoje na aldeia.'}
          {selected ? ` Filtro: ${SECTOR_MAP.get(selected)?.label}.` : ' Clica num sector para filtrar.'}
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className="gov-pill info gov-num">Volume: {eur(summary.totalVolume)}</span>
          <span className="gov-pill gov-num" title="Cadeias produtivas essenciais ativas na aldeia">
            Autossuficiência: {summary.selfSufficiencyPct}% ({summary.activeChainsCount}/{summary.totalChainsCount})
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <svg
          viewBox="0 0 320 296"
          width="100%"
          style={{ maxWidth: 340, height: 'auto', overflow: 'visible' }}
          role="img"
          aria-label="Diagrama circular da roda económica da aldeia"
        >
          <defs>
            <marker id="wheel-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
            </marker>
          </defs>

          <circle cx={cx} cy={cy} r={radius} fill="none" stroke="var(--border-strong, #cbd5e1)" strokeDasharray="4 4" strokeWidth={1.5} />

          {edgeTotals.map((edge) => {
            const fromMeta = SECTOR_MAP.get(edge.from)!
            const toMeta = SECTOR_MAP.get(edge.to)!
            const a = polar(cx, cy, radius, fromMeta.angleDeg)
            const b = polar(cx, cy, radius, toMeta.angleDeg)
            const midX = (a.x + b.x) / 2
            const midY = (a.y + b.y) / 2
            const ctrlX = midX + (cx - midX) * 0.42
            const ctrlY = midY + (cy - midY) * 0.42
            const active = !selected || edge.from === selected || edge.to === selected
            const strokeW = 1.6 + (edge.amount / maxEdge) * 3.6
            return (
              <path
                key={`${edge.from}->${edge.to}`}
                d={`M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`}
                fill="none"
                stroke={fromMeta.color}
                strokeWidth={strokeW}
                strokeOpacity={active ? 0.85 : 0.16}
                markerEnd="url(#wheel-arrow)"
                style={{ color: fromMeta.color, transition: 'stroke-opacity 150ms ease' }}
              />
            )
          })}

          {SECTORS.map((s) => {
            const pos = polar(cx, cy, radius, s.angleDeg)
            const stats = summary.sectors[s.id]
            const isSelected = selected === s.id
            return (
              <g
                key={s.id}
                transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}
                onClick={() => setSelected(isSelected ? null : s.id)}
                style={{ cursor: 'pointer' }}
                role="button"
                tabIndex={0}
                aria-label={`${s.label}: entram ${eur(stats.in)}, saem ${eur(stats.out)}`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelected(isSelected ? null : s.id)
                  }
                }}
              >
                <circle
                  r={isSelected ? 30 : 27}
                  fill={isSelected ? s.color : 'var(--surface, #1e293b)'}
                  stroke={s.color}
                  strokeWidth={isSelected ? 3 : 2.2}
                />
                <text textAnchor="middle" y={-3} fontSize={15}>{s.icon}</text>
                <text
                  textAnchor="middle"
                  y={11}
                  fontSize={8.5}
                  fontWeight={700}
                  fill={isSelected ? '#ffffff' : 'var(--text-primary, #f1f5f9)'}
                >
                  {s.label}
                </text>
              </g>
            )
          })}

          <text textAnchor="middle" x={cx} y={cy - 4} fontSize={10} fill="var(--text-secondary, #94a3b8)">Total</text>
          <text textAnchor="middle" x={cx} y={cy + 12} fontSize={13} fontWeight={700} fill="var(--text-primary, #f1f5f9)">
            {eur(summary.totalVolume)}
          </text>
        </svg>
      </div>

      <div style={{ display: 'grid', gap: 4 }}>
        {SECTORS.filter((s) => !selected || s.id === selected).map((s) => {
          const names = world.services
            .filter((srv) => !srv.permanentlyClosed && sectorOfService(srv.type, srv.id) === s.id)
            .map((srv) => srv.name)
          if (s.id === 'junta' && (world.lottery?.totalTicketsSold ?? 0) > 0) names.push('Lotaria da Aldeia')
          if (names.length === 0) return null
          return (
            <div key={s.id} className="gov-row-meta" style={{ fontSize: '0.76rem' }}>
              <strong>{s.icon} {s.label}:</strong> {names.join(', ')}
            </div>
          )
        })}
      </div>

      {summary.bottlenecks.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {summary.bottlenecks.map((b, i) => (
            <div key={i} className="gov-row-meta" style={{ color: 'var(--ouro, #d97706)' }}>
              ⚠ {b}
            </div>
          ))}
        </div>
      )}

      {visibleFlows.length > 0 && (
        <div>
          {visibleFlows
            .slice()
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 10)
            .map((f, i) => (
              <div key={`${f.from}-${f.to}-${f.label}-${i}`} className="gov-ledger-row">
                <span>
                  <strong>{f.label}</strong>
                  <span className="gov-muted">
                    {' '}· {SECTOR_MAP.get(f.from)?.label} → {SECTOR_MAP.get(f.to)?.label}
                    {f.quantity ? ` (${f.quantity}${f.unit ? ` ${f.unit}` : ''})` : ''}
                  </span>
                </span>
                <strong className="gov-num gov-pos">{eur(f.amount)}</strong>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
