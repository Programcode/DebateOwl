import type { TFunction } from 'i18next';
import cluster from '@/config/ai-debate-cluster.json';

/**
 * The AI-debate cluster pages with their exact link anchors, from
 * src/config/ai-debate-cluster.json, which scripts/seo_cluster.py reads too.
 * A link marked `"live": false` is for a page that does not exist yet and
 * stays hidden until it is set true.
 */
export const AI_DEBATE_LINKS: readonly { path: string; anchor: string }[] = cluster.links
  .filter((link) => !('live' in link) || link.live)
  .map(({ path, anchor }) => ({ path, anchor }));

/** The /ai-debate page, once it is live. */
export const AI_DEBATE_PARTNER = AI_DEBATE_LINKS.find((link) => link.path === '/ai-debate');

/**
 * The text a link shows. English keeps the exact search phrase, which the
 * prerendered pages carry; other languages show the guide's translated name.
 * The pages themselves are in English, so mark each link with hrefLang="en".
 */
export function aiDebateLinkLabel({ path, anchor }: { path: string; anchor: string }, t: TFunction, language: string): string {
  return language === 'en' ? anchor[0].toUpperCase() + anchor.slice(1) : t(`guideHub.links.${path.slice(1)}`);
}
