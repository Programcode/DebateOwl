import type { TFunction } from 'i18next';
import type { BrainstormOutput, Idea } from '@/lib/ai/schemas/brainstorm';
import type { FactoidsOutput } from '@/lib/ai/schemas/factoids';
import type { GenerateOutput } from '@/lib/ai/schemas/generate';
import { readCase, sourceLine } from '@debatelab/core/ai/case-view';

// Plain-text versions of tool results for the Clipboard button, in what each result view shows.

export function caseText(result: GenerateOutput, t: TFunction): string {
  const view = readCase(result);
  const lines: string[] = [];
  const block = (title: string, body: Array<string | false | null | undefined>) => {
    const written = body.filter(Boolean);
    if (!written.length) return;
    if (lines.length) lines.push('');
    lines.push(title.toUpperCase(), ...written.map((line) => `  ${line}`));
  };
  const labelled = (key: string, value: string | null | undefined) => value && `${t(`export.${key}`)}: ${value}`;
  block(t('export.opening'), [
    view.opening.hook,
    labelled('definition', view.opening.definition),
    view.opening.roadmap,
    labelled('legacyJudgeBy', view.legacy.framework),
    labelled('legacyMustShow', view.legacy.burdenOfProof),
  ]);
  view.arguments.forEach((argument, i) => {
    block(`${t('export.argumentNumber', { number: i + 1 })}: ${argument.title ?? argument.point}`, [
      argument.title && labelled('point', argument.point),
      labelled('explanation', argument.explanation),
      labelled('evidence', argument.evidence),
      labelled('whyItMatters', argument.whyItMatters),
    ]);
  });
  block(t('export.reinforce'), view.reinforce.map((item) => (item.argument ? `${item.argument}: ${item.text}` : item.text)));
  block(t('export.whyWeWin'), view.whyWeWin.map((reason, i) => `${i + 1}. ${reason}`));
  block(t('export.ifTheySay'), view.ifTheySay.map((answer) =>
    `"${answer.theySay}" -> ${answer.weAnswer}${answer.inRound ? ` ${answer.inRound}` : ''}${answer.source ? ` (${answer.source})` : ''}`));
  block(t('export.closingLine'), [view.closingLine]);
  block(t('export.sources'), view.sources.map((source) => `- ${sourceLine(source)}`));
  return lines.join('\n');
}

function ideaLine(idea: Idea, t: TFunction): string[] {
  const lines = [`- ${idea.title || t('brainstormResults.untitled')}: ${idea.description || ''}`];
  if (idea.tradeoffs?.length) lines.push(`  ${t('brainstormResults.tradeoffs')} ${idea.tradeoffs.join(', ')}`);
  return lines;
}

export function brainstormText(result: BrainstormOutput, t: TFunction): string {
  const lines: string[] = [];
  const section = (title: string, body: string[]) => {
    if (body.length === 0) return;
    if (lines.length) lines.push('');
    lines.push(title.toUpperCase(), ...body);
  };
  if (result.needsMoreInfo && result.clarifyingQuestions?.length) {
    section(t('brainstormResults.clarification'), result.clarifyingQuestions.map((question, i) => `${i + 1}. ${question}`));
    return lines.join('\n');
  }
  section(t('brainstormResults.top5'), (result.topFive ?? []).flatMap((item) => [
    `#${item.rank} ${item.idea?.title ?? ''}: ${item.idea?.description ?? ''}`,
    ...(item.whyTop ? [`  ${item.whyTop}`] : []),
  ]));
  for (const category of result.mindmap ?? []) section(category.category, (category.items ?? []).flatMap((idea) => ideaLine(idea, t)));
  for (const bucket of result.buckets ?? []) {
    section(bucket.name, [...(bucket.keyInsight ? [bucket.keyInsight] : []), ...(bucket.ideas ?? []).flatMap((idea) => ideaLine(idea, t))]);
  }
  section(t('brainstormResults.nextSteps'), (result.nextSteps ?? []).map((step, i) => `${i + 1}. ${step}`));
  section(t('brainstormResults.warnings'), (result.warningsAndTradeoffs ?? []).map((warning) => `- ${warning}`));
  return lines.join('\n');
}

/** Only verified evidence, as the result view shows it. */
export function factoidsText(result: FactoidsOutput, t: TFunction): string {
  const factoids = (Array.isArray(result.factoids) ? result.factoids : []).filter((factoid) => factoid.citation?.verified === 'verified');
  return factoids.map((factoid, i) => {
    const citation = factoid.citation;
    const source = [citation?.title, citation?.publisher, citation?.date].filter(Boolean).join(', ');
    return [
      `${i + 1}. ${factoid.shortClaim}`,
      factoid.keyFigure && `  ${t('factoidsResults.keyFigure')} ${factoid.keyFigure}`,
      factoid.context && `  ${t('factoidsResults.context')} ${factoid.context}`,
      factoid.limitations && `  ${t('factoidsResults.limitations')} ${factoid.limitations}`,
      factoid.howToUse && `  ${t('factoidsResults.howToUse')} ${factoid.howToUse}`,
      source && `  ${source}${citation?.url ? ` ${citation.url}` : ''}`,
    ].filter(Boolean).join('\n');
  }).join('\n\n');
}
