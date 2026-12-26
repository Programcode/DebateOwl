import type { ComponentType } from 'react';
import { namedChunk } from '@/lib/lazy-chunk';
import type { ScoreRadarProps } from './ScoreRadarChart';

let scoreRadar: Promise<{ default: ComponentType<ScoreRadarProps> }> | undefined;

/**
 * The chart library is bigger than the rest of Sparring, so it loads once the page has
 * drawn. It must not wait for the scorecard: a deploy during the round would make the
 * missing file reload the page over the verdict. One attempt per page, and a chart that
 * cannot load leaves its space empty, because the scores are in the text too.
 */
export function loadScoreRadar() {
  scoreRadar ??= namedChunk(() => import('./ScoreRadarChart'), 'ScoreRadarChart').catch(() => ({ default: () => null }));
  return scoreRadar;
}
