// What a result says once it leaves the app. Each tool describes its result as
// one short list of blocks; the clipboard, PDF and Word files only draw it.
import i18n from '@/i18n';
import { readCase, sourceLine } from '@debatelab/core/ai/case-view';
import type { AttackOutput } from '@/lib/ai/schemas/attack';
import type { BrainstormOutput, Idea } from '@/lib/ai/schemas/brainstorm';
import type { FactoidsOutput } from '@/lib/ai/schemas/factoids';
import type { GenerateOutput } from '@/lib/ai/schemas/generate';
import { formatEuropeanDate } from '@/lib/date-format';
import { formatDuration } from '@/lib/free-tools/formats';
import type { SparringSession } from '@/lib/stores/sparring-store';

export type ExportTool = 'generate' | 'attack' | 'brainstorm' | 'factoids' | 'sparring';

export type ExportBlock =
  | { heading: string }
  | { subheading: string }
  | { text: string; label?: string }
  | { list: string[] };

export interface ExportDocument {
  tool: ExportTool;
  /** The motion or claim the work is about. */
  title: string;
  /** What this is: "Case · In favor · R1 · 29/12/2026". */
  subtitle: string;
  blocks: ExportBlock[];
}

const KIND = { generate: 'case', attack: 'attack', brainstorm: 'brainstorm', factoids: 'factoids', sparring: 'sparring' } as const;

type Part = ExportBlock | false | null | undefined | '';

// Results saved by older versions can miss any part, or hold something else there.
const written = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const all = <T,>(items: T[] | null | undefined): T[] => Array.isArray(items) ? items : [];

/** A labelled or plain paragraph, or nothing when there is no text. */
const text = (value: unknown, label?: string): Part => written(value) ? { text: written(value), label } : null;
const subheading = (value: unknown): Part => written(value) ? { subheading: written(value) } : null;
const list = (items: unknown[] | null | undefined): Part => {
  const lines = all(items).map(written).filter(Boolean);
  return lines.length > 0 && { list: lines };
};
/** A heading with what is under it, or nothing when that is empty. */
function section(heading: unknown, parts: Part[]): ExportBlock[] {
  const blocks = parts.filter((part): part is ExportBlock => Boolean(part));
  return blocks.length && written(heading) ? [{ heading: written(heading) }, ...blocks] : blocks;
}

function exportDocument(tool: ExportTool, title: string | undefined, about: Array<string | false | null | undefined>, blocks: ExportBlock[]): ExportDocument {
  const kind = i18n.t(`debate.kinds.${KIND[tool]}`);
  return {
    tool,
    title: written(title) || kind,
    subtitle: [written(title) && kind, ...about].filter(Boolean).join(' · '),
    blocks,
  };
}

export function caseDocument(result: GenerateOutput): ExportDocument {
  const t = i18n.t.bind(i18n);
  const view = readCase(result);
  const meta = result.metadata;
  const generatedAt = meta?.generatedAt ? new Date(meta.generatedAt) : null;
  return exportDocument('generate', meta?.motion, [
    meta?.side && t(`debate.side.${meta.side}`),
    meta?.role && meta.role !== 'general' && t(`export.role.${meta.role}`),
    generatedAt && !Number.isNaN(generatedAt.getTime()) && formatEuropeanDate(generatedAt),
  ], [
    ...section(t('export.opening'), [
      text(view.opening.hook),
      text(view.opening.definition, t('export.definition')),
      text(view.opening.roadmap),
      text(view.legacy.framework, t('export.legacyJudgeBy')),
      text(view.legacy.burdenOfProof, t('export.legacyMustShow')),
      text(view.legacy.definitions.join('; '), t('export.legacyDefinitions')),
    ]),
    ...section(t('export.arguments'), view.arguments.flatMap((argument, i): Part[] => [
      { subheading: `${i + 1}. ${argument.title ?? argument.point}` },
      argument.title && text(argument.point),
      text(argument.explanation),
      text(argument.evidence, t('export.evidence')),
      text(argument.whyItMatters, t('export.whyItMatters')),
    ])),
    ...section(t('export.reinforce'), view.reinforce.flatMap((item) => [item.argument && { subheading: item.argument }, text(item.text)])),
    ...section(t('export.whyWeWin'), view.whyWeWin.map((reason, i) => text(`${i + 1}. ${reason}`))),
    ...section(t('export.ifTheySay'), [
      ...view.ifTheySay.flatMap((answer): Part[] => [
        answer.theySay && { subheading: `“${answer.theySay}”` },
        text(answer.weAnswer),
        text(answer.inRound),
        text(answer.source, t('export.source')),
      ]),
      view.legacy.likelyArguments.length > 0 && { subheading: t('export.legacyAlsoSay') },
      list(view.legacy.likelyArguments),
    ]),
    ...section(t('export.closingLine'), [text(view.closingLine)]),
    ...section(t('export.sources'), [list(view.sources.map(sourceLine))]),
  ]);
}

export function attackDocument(result: AttackOutput, motion?: string): ExportDocument {
  const t = i18n.t.bind(i18n);
  const weighing = result.weighingAnalysis;
  // A critique saved by an older version may have no overall part; the page shows it without one too.
  const overall = result.overallAssessment as AttackOutput['overallAssessment'] | undefined;
  return exportDocument('attack', motion, [overall?.score !== undefined && `${overall.score}/100`, formatEuropeanDate(new Date())], [
    ...section(t('attackResults.overall'), [text(overall?.summary)]),
    ...section(t('attackResults.strengths'), [list(overall?.strengthAreas)]),
    ...section(t('attackResults.weaknesses'), all(result.weaknesses).flatMap((weakness, i) => [
      { subheading: `${i + 1}. ${weakness.description} (${t(`attackResults.${weakness.severity}`)})` },
      text(weakness.whyWeak),
      text(weakness.howOpponentAttacks, t('export.howOpponentAttacks')),
      text(weakness.improvedVersion, t('attackResults.improvedVersion')),
    ])),
    ...section(t('attackResults.fallacies'), all(result.fallaciesDetected).flatMap((fallacy) => [
      subheading(fallacy.name),
      text(fallacy.location && `“${fallacy.location}”`),
      text(fallacy.explanation),
    ])),
    ...section(t('attackResults.crossEx'), all(result.crossExQuestions).flatMap((item, i) => [
      { subheading: `${i + 1}. ${item.question}` },
      text(item.purpose, t('export.purpose')),
      text(item.expectedTrap, t('export.expectedTrap')),
    ])),
    ...section(t('attackResults.weighing'), [
      text(weighing?.currentWeighing),
      Boolean(weighing?.missingComparisons?.length) && { subheading: t('attackResults.missingComparisons') },
      list(weighing?.missingComparisons),
      Boolean(weighing?.improvementSuggestions?.length) && { subheading: t('attackResults.improvements') },
      list(weighing?.improvementSuggestions),
    ]),
  ]);
}

export function brainstormDocument(result: BrainstormOutput, motion?: string): ExportDocument {
  const t = i18n.t.bind(i18n);
  const idea = (item: Idea | undefined): string => item ? [item.title, item.description].filter(Boolean).join(': ') : '';
  if (result.needsMoreInfo && result.clarifyingQuestions?.length) {
    return exportDocument('brainstorm', motion, [], section(t('brainstormResults.clarification'), [list(result.clarifyingQuestions)]));
  }
  return exportDocument('brainstorm', motion, [formatEuropeanDate(new Date())], [
    ...section(t('brainstormResults.top5'), all(result.topFive).flatMap((item) => [
      { subheading: `${item.rank}. ${item.idea?.title ?? ''}` },
      text(item.idea?.description),
      text(item.whyTop, t('export.whyTop')),
    ])),
    ...all(result.mindmap).flatMap((category) => section(category.category, [list(all(category.items).map(idea))])),
    ...all(result.buckets).flatMap((bucket) => section(bucket.name, [text(bucket.keyInsight), list(all(bucket.ideas).map(idea))])),
    ...section(t('brainstormResults.nextSteps'), [list(result.nextSteps)]),
    ...section(t('brainstormResults.warnings'), [list(result.warningsAndTradeoffs)]),
  ]);
}

/** Only verified evidence, as the result view shows it. */
export function factoidsDocument(result: FactoidsOutput, motion?: string): ExportDocument {
  const t = i18n.t.bind(i18n);
  const verified = all(result.factoids).filter((factoid) => factoid.citation?.verified === 'verified');
  return exportDocument('factoids', motion, [formatEuropeanDate(new Date())], [
    ...verified.flatMap((factoid) => section(factoid.shortClaim, [
      text(factoid.keyFigure, t('export.keyFigure')),
      text(factoid.context, t('export.context')),
      text(factoid.limitations, t('export.limitations')),
      text(factoid.howToUse, t('export.howToUse')),
      text([factoid.citation.title, factoid.citation.publisher, factoid.citation.date, factoid.citation.url].filter(Boolean).join(', '), t('export.source')),
    ])),
    ...section(t('export.warnings'), [list(result.warnings)]),
  ]);
}

export function sparringDocument(session: SparringSession): ExportDocument {
  const t = i18n.t.bind(i18n);
  const { scorecard } = session;
  const winner = scorecard && (scorecard.winner === 'user' ? t('export.sparringUser') : scorecard.winner === 'ai' ? t('export.sparringOpponent') : t('export.sparringTie'));
  return exportDocument('sparring', session.motion, [
    t(`debate.side.${session.userSide}`),
    t(`sparring.format.${session.format}`),
    t(`sparring.difficulty.${session.difficulty}`),
    formatEuropeanDate(session.updatedAt),
  ], [
    ...section(t('export.sparringTotals'), scorecard ? [
      text(`${scorecard.userScore}/100`, t('export.sparringUser')),
      text(`${scorecard.aiScore}/100`, t('export.sparringOpponent')),
      text(winner, t('export.sparringWinner')),
      text(scorecard.verdict),
      text(scorecard.overallFeedback),
    ] : [text(t('export.sparringScorecardUnavailable'))]),
    ...section(t('export.sparringCategories'), all(scorecard?.categories).flatMap((category) => [
      { subheading: `${t(`sparring.category.${category.name}`, category.name)}: ${t('export.sparringUser')} ${category.userScore}/25, ${t('export.sparringOpponent')} ${category.aiScore}/25` },
      text(category.feedback),
    ])),
    ...section(t('export.sparringKeyMoments'), [list(scorecard?.keyMoments)]),
    ...section(t('export.sparringImprovementAreas'), [list(scorecard?.improvementAreas)]),
    ...session.speeches.flatMap((speech, i) => section(
      `${i + 1}. ${t(`sparring.turns.${speech.turnId}`, speech.role)} (${formatDuration(speech.timeUsedSeconds)} / ${formatDuration(speech.timeLimitSeconds)})`,
      speech.content.split(/\n+/).map((paragraph) => text(paragraph)),
    )),
  ]);
}

/** The same document as plain text, for the clipboard. */
export function documentText({ title, subtitle, blocks }: ExportDocument): string {
  const lines = [title, subtitle];
  for (const block of blocks) {
    if ('heading' in block) lines.push('', block.heading, '');
    else if ('subheading' in block) lines.push(block.subheading);
    else if ('list' in block) lines.push(...block.list.map((item) => `- ${item}`));
    else lines.push(block.label ? `${block.label}: ${block.text}` : block.text);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
