// Movimento do mapa: preferência própria da app, guardada no aparelho.
//
// Porque existe: no Android, «remover animações» (acessibilidade) ou a
// poupança de bateria fazem o browser anunciar
// prefers-reduced-motion: reduce — e o mapa lia isso como ordem para
// desligar TODA a vida (nuvens, ondas, árvores, colonos, veículos).
// O Silvio pediu movimento vezes sem conta e via tudo estático no
// telemóvel dele, enquanto noutro browser mexia.
//
// Por defeito o mapa mexe sempre («sempre»): é o pedido explícito do
// dono da aldeia. Quem quiser pode mudar nas Definições para seguir o
// telemóvel («sistema») ou ficar calmo («calmo»). As transições da
// interface continuam a respeitar o CSS de reduced-motion.
export type MotionPref = 'sempre' | 'sistema' | 'calmo'

export const MOTION_PREF_KEY = 'aldeia-movimento'
export const MOTION_PREF_EVENT = 'aldeia-movimento-mudou'

export function systemReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function readMotionPref(): MotionPref {
  try {
    const v = localStorage.getItem(MOTION_PREF_KEY)
    if (v === 'sempre' || v === 'sistema' || v === 'calmo') return v
  } catch { /* sem storage: defeito */ }
  return 'sempre'
}

export function writeMotionPref(pref: MotionPref): void {
  try { localStorage.setItem(MOTION_PREF_KEY, pref) } catch { /* ignora */ }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MOTION_PREF_EVENT, { detail: pref }))
  }
}

/** O mapa deve ficar calmo? Só se o utilizador o pedir na app
 *  («calmo») ou escolher seguir o telemóvel («sistema»). */
export function mapReducedMotion(): boolean {
  const pref = readMotionPref()
  if (pref === 'calmo') return true
  if (pref === 'sistema') return systemReducedMotion()
  return false
}
