import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Resident, WorldState } from '../types/simulation'
import { useI18n } from '../i18n'

interface FamilyTreePanelProps {
  world: WorldState
  onSelectResident: (id: string) => void
}

function computeGenerations(residents: Resident[]): Map<string, number> {
  const byId = new Map(residents.map((r) => [r.id, r]))
  const memo = new Map<string, number>()

  const getGen = (id: string, stack = new Set<string>()): number => {
    if (memo.has(id)) return memo.get(id)!
    if (stack.has(id)) return 0
    stack.add(id)
    const r = byId.get(id)
    if (!r || r.parentIds.length === 0) {
      memo.set(id, 0)
      return 0
    }
    const maxParent = Math.max(...r.parentIds.map((pid) => getGen(pid, stack)))
    const gen = maxParent + 1
    memo.set(id, gen)
    return gen
  }

  for (const r of residents) getGen(r.id)
  return memo
}

export function FamilyTreePanel({ world, onSelectResident }: FamilyTreePanelProps) {
  const { t } = useI18n()
  const [familyFilter, setFamilyFilter] = useState<string>('todas')
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ active: boolean; moved: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    moved: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  })
  const canvasRef = useRef<HTMLDivElement>(null)
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<number | null>(null)

  const lastNames = useMemo(() => {
    return Array.from(new Set(world.residents.map((r) => r.lastName))).sort()
  }, [world.residents])

  const shownResidents = useMemo(() => {
    let base = world.residents
    if (familyFilter !== 'todas') {
      const seed = new Set(world.residents.filter((r) => r.lastName === familyFilter).map((r) => r.id))
      // Incluir cônjuges e pais/filhos diretos da família selecionada
      for (const r of world.residents) {
        if (seed.has(r.id)) {
          if (r.partnerId) seed.add(r.partnerId)
          r.parentIds.forEach((pid) => seed.add(pid))
          r.childIds.forEach((cid) => seed.add(cid))
        }
      }
      base = world.residents.filter((r) => seed.has(r.id))
    }
    // Bebé ainda por nascer também está na árvore: nó «bebé a caminho»
    // ligado aos pais durante a gravidez (o diário anuncia a gravidez
    // 9 meses antes do nascimento — sem isto parecia um bebé desaparecido).
    const expected: Resident[] = base
      .filter((r) => r.alive && r.pregnancy)
      .map((mother) => ({
        ...mother,
        id: `esperado_${mother.id}`,
        name: t('family.babyOnTheWay'),
        firstName: t('family.babyFirstName'),
        lastName: t('family.babyLastName'),
        age: 0,
        lifeStage: 'bebe' as const,
        profession: t('family.babyLastName'),
        pregnancy: null,
        parentIds: [mother.id, ...(mother.pregnancy!.partnerId && mother.pregnancy!.partnerId !== mother.id ? [mother.pregnancy!.partnerId] : [])],
        partnerId: null,
        isMarried: false,
        childIds: [],
        relationships: {},
      }))
    return [...base, ...expected]
  }, [world.residents, familyFilter, t])

  const expectedMonths = new Map(
    world.residents.filter((r) => r.pregnancy).map((r) => [`esperado_${r.id}`, r.pregnancy!.monthsRemaining]),
  )

  const gens = computeGenerations(shownResidents)
  const layers = new Map<number, Resident[]>()
  for (const r of shownResidents) {
    const g = gens.get(r.id) ?? 0
    if (!layers.has(g)) layers.set(g, [])
    layers.get(g)!.push(r)
  }

  const rootLayer = layers.get(0) ?? []
  const orderedRoots: Resident[] = []
  const seen = new Set<string>()
  for (const r of [...rootLayer].sort((a, b) => b.childIds.length - a.childIds.length)) {
    if (seen.has(r.id)) continue
    seen.add(r.id)
    orderedRoots.push(r)
    if (r.partnerId && !seen.has(r.partnerId)) {
      const partner = rootLayer.find((p) => p.id === r.partnerId)
      if (partner) {
        seen.add(partner.id)
        orderedRoots.push(partner)
      }
    }
  }
  layers.set(0, orderedRoots)

  const maxGen = Math.max(0, ...Array.from(layers.keys()))
  const nodeW = 140
  const nodeH = 56
  const colGap = 16
  const rowGap = 72
  const padX = 28
  const padY = 24

  const couplesAndFamilies = orderedRoots.filter((r) => r.partnerId || r.childIds.length > 0 || r.pregnancy)
  const singles = orderedRoots.filter((r) => !r.partnerId && r.childIds.length === 0 && !r.pregnancy)

  const maxChildCount = Math.max(
    couplesAndFamilies.length,
    ...Array.from(layers.entries()).filter(([g]) => g > 0).map(([, arr]) => arr.length),
    5
  )
  const topWidth = Math.max(820, maxChildCount * (nodeW + colGap) + padX * 2)
  const pos = new Map<string, { x: number; y: number }>()

  const famStartX = (topWidth - couplesAndFamilies.length * (nodeW + colGap) + colGap) / 2
  couplesAndFamilies.forEach((r, idx) => {
    pos.set(r.id, { x: famStartX + idx * (nodeW + colGap), y: padY })
  })

  for (let g = 1; g <= maxGen; g++) {
    const list = layers.get(g) ?? []
    const desired = list.map((child) => {
      const parentXs = child.parentIds
        .map((pid) => pos.get(pid))
        .filter((p): p is { x: number; y: number } => Boolean(p))
        .map((p) => p.x)
      const targetX = parentXs.length > 0 ? parentXs.reduce((a, b) => a + b, 0) / parentXs.length : padX
      return { child, targetX }
    })
    desired.sort((a, b) => a.targetX - b.targetX)
    let cursorX = padX
    for (const item of desired) {
      const x = Math.max(cursorX, Math.min(topWidth - padX - nodeW, item.targetX))
      pos.set(item.child.id, { x, y: padY + g * (nodeH + rowGap) })
      cursorX = x + nodeW + colGap
    }
  }

  const singlesStartY = padY + (maxGen + 1) * (nodeH + rowGap) + 32
  const cols = Math.max(4, Math.floor((topWidth - padX * 2) / (nodeW + colGap)))
  const singleRows = Math.ceil(singles.length / cols)
  singles.forEach((r, idx) => {
    pos.set(r.id, {
      x: padX + (idx % cols) * (nodeW + colGap),
      y: singlesStartY + Math.floor(idx / cols) * (nodeH + 14),
    })
  })
  const svgH = singles.length > 0 ? singlesStartY + singleRows * (nodeH + 14) + padY : padY + (maxGen + 1) * (nodeH + rowGap) + padY

  // Centra (e enquadra) os cartões atualmente visíveis — com filtro, centra essa família
  const centerTree = () => {
    const pts = shownResidents.map((r) => pos.get(r.id)).filter((p): p is { x: number; y: number } => Boolean(p))
    const el = canvasRef.current
    if (pts.length === 0 || !el) {
      setZoom(1)
      setPan({ x: 0, y: 0 })
      return
    }
    const minX = Math.min(...pts.map((p) => p.x))
    const maxX = Math.max(...pts.map((p) => p.x + nodeW))
    const minY = Math.min(...pts.map((p) => p.y))
    const maxY = Math.max(...pts.map((p) => p.y + nodeH))
    const cw = el.clientWidth
    const ch = el.clientHeight
    const fit = Math.max(0.2, Math.min(1.4, Math.min((cw - 24) / (maxX - minX), (ch - 24) / (maxY - minY))))
    // Wrapper com largura fixa topWidth e transform-origin '0 0':
    // ponto (x,y) do SVG aparece em pan + (x,y)*zoom. Centrar os cartões visíveis/filtrados.
    setZoom(+fit.toFixed(3))
    setPan({
      x: Math.round(cw / 2 - ((minX + maxX) / 2) * fit),
      y: Math.round(ch / 2 - ((minY + maxY) / 2) * fit),
    })
  }

  const centerRef = useRef(centerTree)
  centerRef.current = centerTree
  useEffect(() => {
    const id = requestAnimationFrame(() => centerRef.current())
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [familyFilter])

  return (
    <div>
      <div className="filter-bar" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <select aria-label={t('family.filterAria')} className="select" value={familyFilter} onChange={(e) => setFamilyFilter(e.target.value)}>
            <option value="todas">{t('family.allFamilies', { count: world.residents.length })}</option>
            {lastNames.map((ln) => (
              <option key={ln} value={ln}>
                {t('family.familyOf', { name: ln })}
              </option>
            ))}
          </select>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {t('family.hint')}
          </span>
        </div>

        <div className="zoom-controls">
          <button type="button" className="zoom-btn" onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.2).toFixed(2)))} title={t('family.zoomIn')} aria-label={t('family.zoomInAria')}>
            <ZoomIn size={15} />
          </button>
          <button type="button" className="zoom-btn" onClick={() => setZoom((z) => Math.max(0.45, +(z - 0.2).toFixed(2)))} title={t('family.zoomOut')} aria-label={t('family.zoomOutAria')}>
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            className="zoom-btn"
            onClick={centerTree}
            title={t('family.center')} aria-label={t('family.center')}
          >
            <Maximize2 size={14} />
          </button>
        </div>
      </div>

      <div
        ref={canvasRef}
        className="family-canvas"
        style={{ height: 480, overflow: 'hidden', position: 'relative', cursor: 'grab' }}
        onPointerDown={(e) => {
          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pointersRef.current.size === 2) {
            const [a, b] = [...pointersRef.current.values()]
            pinchRef.current = Math.hypot(a.x - b.x, a.y - b.y)
          }
          dragRef.current = { active: true, moved: pointersRef.current.size === 2, sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y }
        }}
        onPointerMove={(e) => {
          if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pointersRef.current.size === 2 && pinchRef.current) {
            const [a, b] = [...pointersRef.current.values()]
            const dist = Math.hypot(a.x - b.x, a.y - b.y)
            if (dist > 0) setZoom((z) => Math.max(0.45, Math.min(2.2, z * (dist / pinchRef.current!))))
            pinchRef.current = dist
            dragRef.current.moved = true
            return
          }
          if (!dragRef.current.active) return
          const dx = e.clientX - dragRef.current.sx
          const dy = e.clientY - dragRef.current.sy
          if (!dragRef.current.moved && Math.hypot(dx, dy) < 5) return
          dragRef.current.moved = true
          setPan({ x: dragRef.current.ox + dx, y: dragRef.current.oy + dy })
        }}
        onPointerUp={(e) => {
          pointersRef.current.delete(e.pointerId)
          if (pointersRef.current.size < 2) pinchRef.current = null
          dragRef.current.active = false
        }}
        onWheel={(e) => {
          e.preventDefault()
          setZoom((z) => Math.max(0.45, Math.min(2.2, z * (e.deltaY < 0 ? 1.12 : 0.89))))
        }}
      >
        <div
          style={{
            width: topWidth,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            transition: dragRef.current.active ? 'none' : 'transform 0.12s ease',
          }}
        >
          <svg width={topWidth} height={svgH} style={{ display: 'block' }} role="group" aria-label={t('family.treeAria')}>
            {shownResidents.map((r) => {
              if (!r.partnerId || r.id > r.partnerId) return null
              const pa = pos.get(r.id)
              const pb = pos.get(r.partnerId)
              if (!pa || !pb) return null
              const midX = (pa.x + pb.x + nodeW) / 2
              const midY = (pa.y + pb.y + nodeH) / 2
              return (
                <g key={`m_${r.id}_${r.partnerId}`}>
                  <line
                    x1={pa.x + nodeW / 2}
                    y1={pa.y + nodeH / 2}
                    x2={pb.x + nodeW / 2}
                    y2={pb.y + nodeH / 2}
                    stroke="#b8542f"
                    strokeWidth={2.2}
                    strokeDasharray="5 4"
                  />
                  <text x={midX} y={midY + 4} textAnchor="middle" fontSize={12} fill="#b8542f">
                    ♥
                  </text>
                </g>
              )
            })}

            {shownResidents.map((child) => {
              const pc = pos.get(child.id)
              if (!pc) return null
              return child.parentIds.map((pid) => {
                const pp = pos.get(pid)
                if (!pp) return null
                const x1 = pp.x + nodeW / 2
                const y1 = pp.y + nodeH
                const x2 = pc.x + nodeW / 2
                const y2 = pc.y
                const midY = (y1 + y2) / 2
                return (
                  <path
                    key={`p_${pid}_${child.id}`}
                    d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                    fill="none"
                    stroke="#64748b"
                    strokeWidth={1.6}
                  />
                )
              })
            })}

            {singles.length > 0 && (
              <text x={padX} y={singlesStartY - 12} fontSize={11} fontWeight={700} fill="#52606d">
                {t('family.otherResidents', { village: world.villageName.toUpperCase() })}
              </text>
            )}

            {shownResidents.map((r) => {
              const p = pos.get(r.id)
              if (!p) return null
              return (
                <g
                  key={r.id}
                  transform={`translate(${p.x}, ${p.y})`}
                  style={{ cursor: 'pointer' }}
                  tabIndex={0}
                  role="button"
                  aria-label={r.id.startsWith('esperado_') ? t('family.babyAria') : t('family.openProfileAria', { name: r.name })}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectResident(r.id.startsWith('esperado_') ? r.id.slice('esperado_'.length) : r.id) } }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (!dragRef.current.moved) onSelectResident(r.id.startsWith('esperado_') ? r.id.slice('esperado_'.length) : r.id)
                  }}
                >
                  <rect
                    width={nodeW}
                    height={nodeH}
                    rx={8}
                    fill={r.alive ? '#ffffff' : '#edeae2'}
                    stroke={r.alive ? (r.gender === 'F' ? '#b8542f' : '#1f5c99') : '#9aa5b1'}
                    strokeWidth={1.7}
                  />
                  <text x={10} y={22} fontSize={12} fontWeight={700} fill="#1f2933">
                    {r.firstName} {!r.alive ? '†' : ''}
                  </text>
                  <text x={10} y={39} fontSize={10.5} fill="#52606d">
                    {r.id.startsWith('esperado_') ? t('family.babyMonths', { months: expectedMonths.get(r.id) ?? '?' }) : `${r.lastName} · ${r.alive ? t('family.ageYears', { age: r.age }) : `${r.birthYear}–${r.deathYear}`}`}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
      </div>
    </div>
  )
}
