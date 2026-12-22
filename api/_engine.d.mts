// Tipos do bundle gerado api/_engine.mjs (motor puro empacotado de
// src/engine/serverSim.ts por `npm run build:engine`).
// O estado é tratado como registo opaco no servidor: a forma completa
// (WorldState) vive em src/types/simulation.ts e é validada à entrada
// por isPlausibleWorldState (api/_db.ts).
export interface ServerAdvanceResult {
  ticksRun: number
  owedBefore: number
  totalTicks: number
}

export declare const SERVER_SIM_MAX_TICKS_PER_RUN: number

export declare function owedTicks(
  state: Record<string, unknown>,
  nowMs: number,
): number

export declare function advanceVillageOnServer(
  state: Record<string, unknown>,
  nowMs: number,
  maxTicks?: number,
): ServerAdvanceResult

export declare function createInitialWorld(
  customConfig?: Record<string, unknown>,
  seed?: number,
  referenceDate?: Date,
  villageName?: string,
): Record<string, unknown>
