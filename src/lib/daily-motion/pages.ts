import { BRAND, type PageHead } from '@/lib/seo/pages';
import { FORMAT_NAMES, type DailyMotion } from './schedule';

export const ARCHIVE_PATH = '/motion';
export const dailyMotionPath = (number: number) => `${ARCHIVE_PATH}/${number}`;

export const formatName = (day: DailyMotion) => FORMAT_NAMES[day.format];

/** The day's head, shared with the prerender so the HTML and the browser agree. */
export function dailyMotionHead(day: DailyMotion): PageHead {
  const short = day.wording.replace(/^Resolved: /, '').replace(/\.$/, '');
  return {
    title: `Daily Motion #${day.number}: ${short} | ${BRAND}`,
    description: `Practise ${formatName(day)} with motion #${day.number}. ${day.clash} Compare both sides and time the speeches.`,
    canonicalPath: dailyMotionPath(day.number),
  };
}
