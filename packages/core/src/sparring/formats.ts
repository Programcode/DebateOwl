import type { SparringFormat, SparringSide } from '../ai/schemas/sparring';
import { SPARRING_TURN_PLANS, type SparringTurnKind } from '../contract/sparring-turns';

export type { SparringTurnKind };

export interface SparringTurn {
  id: string;
  label: string;
  side: SparringSide;
  speaker: 'user' | 'ai';
  kind: SparringTurnKind;
  timeLimitSeconds: number;
}

export interface SparringFormatDefinition {
  id: SparringFormat;
  name: string;
  shortDescription: string;
  turnCount: number;
  approximateMinutes: number;
}

const FORMAT_DEFINITIONS: Record<SparringFormat, SparringFormatDefinition> = {
  standard: {
    id: 'standard',
    name: 'School 4-6-6-3',
    shortDescription: 'Your school format: Introductor, R1, R2, and Conclusor for both sides.',
    turnCount: 8,
    approximateMinutes: 38,
  },
  ld: {
    id: 'ld',
    name: 'Lincoln-Douglas',
    shortDescription: 'A focused values round with constructives and two rebuttal stages.',
    turnCount: 5,
    approximateMinutes: 26,
  },
  pf: {
    id: 'pf',
    name: 'Public Forum',
    shortDescription: 'Constructive, rebuttal, summary, and final focus for both sides.',
    turnCount: 8,
    approximateMinutes: 26,
  },
};

export const SPARRING_FORMATS = Object.values(FORMAT_DEFINITIONS);

export function getSparringFormat(format: SparringFormat): SparringFormatDefinition {
  return FORMAT_DEFINITIONS[format];
}

export function buildSparringTurns(format: SparringFormat, userSide: SparringSide): SparringTurn[] {
  return SPARRING_TURN_PLANS[format].map((turn, index) => ({
    ...turn,
    id: `${format}-${index + 1}`,
    speaker: turn.side === userSide ? 'user' : 'ai',
  }));
}

export function formatRoundTime(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  return `${minutes}:${String(safeSeconds % 60).padStart(2, '0')}`;
}
