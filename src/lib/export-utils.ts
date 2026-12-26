import i18n from '@/i18n';
import type { GenerateOutput } from './ai/schemas/generate';
import { readCase, sourceLine } from '@debatelab/core/ai/case-view';
import type { AttackOutput } from './ai/schemas/attack';
import type { BrainstormOutput } from './ai/schemas/brainstorm';
import type { FactoidsOutput } from './ai/schemas/factoids';
import type { SparringSession } from './stores/sparring-store';
import { formatEuropeanDate, formatEuropeanDateTime } from './date-format';
import { captureProductEvent } from '@/lib/observability';
import { formatDuration } from '@/lib/free-tools/formats';
import {
  getSparringCategoryLabel,
  getSparringFormatLabel,
  getSparringSideLabel,
  getSparringTurnLabel,
  getSparringWinnerLabel,
} from './export-sparring-labels';

/** What every case export needs; the older sections are optional. */
function hasCaseData(result: GenerateOutput | undefined): result is GenerateOutput {
  return Boolean(result?.metadata && result.caseStructure && Array.isArray(result.contentions) && Array.isArray(result.counters));
}

/** Triggers a browser download from a Blob. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function exportCaseToDocx(result: GenerateOutput): Promise<boolean> {
  try {
    if (!hasCaseData(result)) {
      throw new Error('Missing required case data for export.');
    }

    // Dynamically import heavy libraries only when needed
    const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = await import('docx');

    const view = readCase(result);
    const roadmap = view.opening.roadmap || i18n.t('export.untitledCase');
    const motion = (result.metadata as Record<string, unknown>)?.motion as string | undefined;
    const caseTitle = motion || roadmap.split('.')[0] || roadmap;
    const sideLabel = result.metadata.side === 'pro'
      ? i18n.t('export.proposition')
      : result.metadata.side === 'con'
        ? i18n.t('export.opposition')
        : i18n.t('export.unknown');
    const formatLabel = result.metadata.format?.toUpperCase() || i18n.t('export.unknown');
    const generatedAtDate = result.metadata.generatedAt ? new Date(result.metadata.generatedAt) : null;
    const generatedAtText = generatedAtDate && !Number.isNaN(generatedAtDate.getTime())
      ? formatEuropeanDate(generatedAtDate)
      : i18n.t('export.unknown');

    const heading = (text: string, before = 0) =>
      new Paragraph({ text: text.toUpperCase(), heading: HeadingLevel.HEADING_2, ...(before ? { spacing: { before } } : {}) });
    const labelled = (label: string, text: string, after = 100, bold = false) => new Paragraph({
      children: [new TextRun({ text: `${label}: `, ...(bold ? { bold: true } : { italics: true }) }), new TextRun(text)],
      spacing: { after },
    });
    const bullets = (items: string[]) => items.map((item) => new Paragraph({ text: '• ' + item, spacing: { after: 100 } }));
    const legacyBlock = (label: string, text: string | undefined) => text ? [labelled(label, text, 200, true)] : [];

    const openingSection = [
      ...(view.opening.hook ? [new Paragraph({ children: [new TextRun({ text: view.opening.hook, italics: true })], spacing: { after: 200 } })] : []),
      ...(view.opening.definition ? [labelled(i18n.t('export.definition'), view.opening.definition, 200, true)] : []),
      ...(view.opening.roadmap ? [new Paragraph({ text: view.opening.roadmap, spacing: { after: 200 } })] : []),
      ...legacyBlock(i18n.t('export.legacyJudgeBy'), view.legacy.framework),
      ...legacyBlock(i18n.t('export.legacyMustShow'), view.legacy.burdenOfProof),
      ...(view.legacy.definitions.length ? [labelled(i18n.t('export.legacyDefinitions'), view.legacy.definitions.join('; '), 200, true)] : []),
    ];

    const argumentsSection = view.arguments.flatMap((argument, i) => [
      new Paragraph({
        children: [new TextRun({ text: `${i18n.t('export.argumentNumber', { number: i + 1 })}: ${argument.title ?? argument.point}`, bold: true, size: 28 })],
        spacing: { before: 200, after: 100 },
      }),
      ...(argument.title && argument.point ? [labelled(i18n.t('export.point'), argument.point)] : []),
      ...(argument.explanation ? [labelled(i18n.t('export.explanation'), argument.explanation)] : []),
      ...(argument.evidence ? [labelled(i18n.t('export.evidence'), argument.evidence)] : []),
      ...(argument.whyItMatters ? [labelled(i18n.t('export.whyItMatters'), argument.whyItMatters, 300)] : []),
    ]);

    // R2: each earlier argument it backs up, then the spoken paragraph.
    const reinforceSection = view.reinforce.flatMap((item) => [
      ...(item.argument ? [new Paragraph({ children: [new TextRun({ text: item.argument, bold: true })], spacing: { before: 200, after: 100 } })] : []),
      new Paragraph({ text: item.text, spacing: { after: 200 } }),
    ]);

    const answersSection = view.ifTheySay.flatMap((answer) => [
      new Paragraph({
        children: [new TextRun({ text: `${i18n.t('export.theySay')}: `, bold: true }), new TextRun(answer.theySay)],
      }),
      labelled(i18n.t('export.weAnswer'), answer.weAnswer, answer.inRound || answer.source ? 100 : 200),
      ...(answer.inRound ? [labelled(i18n.t('export.legacySayItLike'), answer.inRound, answer.source ? 100 : 200)] : []),
      ...(answer.source ? [labelled(i18n.t('export.source'), answer.source, 200)] : []),
    ]);

    const doc = new Document({
      sections: [
        {
          properties: {},
          children: [
            // Title
            new Paragraph({
              text: i18n.t('export.debateCase') + ": " + caseTitle,
              heading: HeadingLevel.HEADING_1,
              alignment: AlignmentType.CENTER,
              spacing: { after: 400 },
            }),

            // Metadata
            new Paragraph({
              children: [
                new TextRun({ text: `${i18n.t('export.side')}: `, bold: true }),
                new TextRun(sideLabel),
                new TextRun({ text: ` | ${i18n.t('export.sparringFormat')}: `, bold: true }),
                new TextRun(formatLabel),
                new TextRun({ text: ` | ${i18n.t('export.date')}: `, bold: true }),
                new TextRun(generatedAtText),
              ],
              spacing: { after: 400 },
            }),

            ...(openingSection.length ? [heading(i18n.t('export.opening')), ...openingSection] : []),
            ...(argumentsSection.length ? [heading(i18n.t('export.arguments'), 200), ...argumentsSection] : []),
            ...(reinforceSection.length ? [heading(i18n.t('export.reinforce'), 200), ...reinforceSection] : []),
            ...(view.whyWeWin.length ? [heading(i18n.t('export.whyWeWin'), 200), ...bullets(view.whyWeWin)] : []),
            ...(answersSection.length || view.legacy.likelyArguments.length ? [
              heading(i18n.t('export.ifTheySay'), 400),
              ...answersSection,
              ...(view.legacy.likelyArguments.length ? [new Paragraph({ children: [new TextRun({ text: i18n.t('export.legacyAlsoSay'), bold: true })], spacing: { before: 200, after: 100 } }), ...bullets(view.legacy.likelyArguments)] : []),
            ] : []),
            ...(view.closingLine ? [heading(i18n.t('export.closingLine'), 400), new Paragraph({ children: [new TextRun({ text: view.closingLine, bold: true })], spacing: { after: 200 } })] : []),
            ...(view.sources.length ? [heading(i18n.t('export.sources'), 400), ...bullets(view.sources.map(sourceLine))] : []),
          ],
        },
      ],
    });

    const blob = await Packer.toBlob(doc);
    const fileSuffix = result.metadata.side || 'case';
    saveBlob(blob, `DebateCase_${fileSuffix}.docx`);
    captureProductEvent('content_exported', { format: 'docx', tool: 'generate' });
    return true;
  } catch (error) {
    console.error('Failed to export case to DOCX:', error);
    return false;
  }
}

// ============================================================
// ATTACK DOCX EXPORT
// ============================================================
export async function exportAttackToDocx(result: AttackOutput): Promise<boolean> {
  try {
    if (!result?.overallAssessment || !Array.isArray(result.weaknesses)) {
      throw new Error('Missing required attack data for export.');
    }

    const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = await import('docx');

    const weaknesses = result.weaknesses || [];
    const weaknessesSection = weaknesses.length > 0
      ? weaknesses.flatMap((w, i) => [
        new Paragraph({
          children: [new TextRun({ text: `${i + 1}. [${i18n.t(`attackResults.${w.severity}`).toUpperCase()}] ${w.description}`, bold: true })],
          spacing: { before: 200, after: 100 },
        }),
        new Paragraph({
          children: [new TextRun({ text: `${i18n.t('export.whyWeak')}: `, italics: true }), new TextRun(w.whyWeak || '')],
          spacing: { after: 100 },
        }),
        new Paragraph({
          children: [new TextRun({ text: `${i18n.t('export.howOpponentAttacks')}: `, italics: true }), new TextRun(w.howOpponentAttacks || '')],
          spacing: { after: 100 },
        }),
        new Paragraph({
          children: [new TextRun({ text: `${i18n.t('export.improvedVersion')}: `, italics: true }), new TextRun(w.improvedVersion || '')],
          spacing: { after: 200 },
        }),
      ])
      : [new Paragraph({ text: i18n.t('export.noWeaknesses'), spacing: { after: 200 } })];

    const fallacies = result.fallaciesDetected || [];
    const fallaciesSection = fallacies.length > 0
      ? fallacies.flatMap(f => [
        new Paragraph({
          children: [new TextRun({ text: f.name, bold: true })],
          spacing: { before: 100, after: 50 },
        }),
        new Paragraph({ text: `${i18n.t('export.location')}: ${f.location}`, spacing: { after: 50 } }),
        new Paragraph({ text: f.explanation, spacing: { after: 150 } }),
      ])
      : [new Paragraph({ text: i18n.t('export.noFallacies'), spacing: { after: 200 } })];

    const crossEx = result.crossExQuestions || [];
    const crossExSection = crossEx.length > 0
      ? crossEx.flatMap((q, i) => [
        new Paragraph({
          children: [new TextRun({ text: `${i + 1}. ${q.question}`, bold: true })],
          spacing: { before: 100, after: 50 },
        }),
        new Paragraph({ text: `${i18n.t('export.purpose')}: ${q.purpose}`, spacing: { after: 50 } }),
        new Paragraph({ text: `${i18n.t('export.expectedTrap')}: ${q.expectedTrap}`, spacing: { after: 150 } }),
      ])
      : [new Paragraph({ text: i18n.t('export.noCrossEx'), spacing: { after: 200 } })];

    const doc = new Document({
      sections: [{
        properties: {},
        children: [
          new Paragraph({
            text: i18n.t('export.caseAttack'),
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.CENTER,
            spacing: { after: 400 },
          }),
          new Paragraph({
            children: [
              new TextRun({ text: `${i18n.t('export.overallScore')}: `, bold: true }),
              new TextRun(`${result.overallAssessment.score}/100`),
            ],
            spacing: { after: 200 },
          }),
          new Paragraph({ text: result.overallAssessment.summary, spacing: { after: 400 } }),

          new Paragraph({ text: i18n.t('export.weaknesses').toUpperCase(), heading: HeadingLevel.HEADING_2 }),
          ...weaknessesSection,

          new Paragraph({ text: i18n.t('export.fallacies').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 400 } }),
          ...fallaciesSection,

          new Paragraph({ text: i18n.t('export.crossExQuestions').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 400 } }),
          ...crossExSection,
        ],
      }],
    });

    const blob = await Packer.toBlob(doc);
    saveBlob(blob, `AttackAnalysis_${new Date().toISOString().split('T')[0]}.docx`);
    captureProductEvent('content_exported', { format: 'docx', tool: 'attack' });
    return true;
  } catch (error) {
    console.error('Failed to export attack to DOCX:', error);
    return false;
  }
}

// ============================================================
// BRAINSTORM DOCX EXPORT
// ============================================================
export async function exportBrainstormToDocx(result: BrainstormOutput): Promise<boolean> {
  try {
    const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = await import('docx');

    const children: InstanceType<typeof Paragraph>[] = [
      new Paragraph({
        text: i18n.t('export.brainstormResults'),
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        spacing: { after: 400 },
      }),
    ];

    // Top Five
    const topFive = result.topFive || [];
    if (topFive.length > 0) {
      children.push(new Paragraph({ text: i18n.t('export.topArgumentAngles').toUpperCase(), heading: HeadingLevel.HEADING_2 }));
      topFive.forEach(item => {
        children.push(new Paragraph({
          children: [new TextRun({ text: `#${item.rank}: ${item.idea?.title || i18n.t('brainstormResults.untitled')}`, bold: true })],
          spacing: { before: 150, after: 50 },
        }));
        children.push(new Paragraph({ text: item.idea?.description || '', spacing: { after: 50 } }));
        children.push(new Paragraph({
          children: [new TextRun({ text: `${i18n.t('export.whyTop')}: `, italics: true }), new TextRun(item.whyTop || '')],
          spacing: { after: 150 },
        }));
      });
    }

    // Mind Map
    const mindmap = result.mindmap || [];
    if (mindmap.length > 0) {
      children.push(new Paragraph({ text: i18n.t('export.argumentCategories').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 400 } }));
      mindmap.forEach(category => {
        children.push(new Paragraph({
          children: [new TextRun({ text: category.category, bold: true })],
          spacing: { before: 200, after: 100 },
        }));
        category.items?.forEach(idea => {
          children.push(new Paragraph({
            text: `• ${idea.title}: ${idea.description}`,
            spacing: { after: 75 },
          }));
        });
      });
    }

    // Buckets
    const buckets = result.buckets || [];
    if (buckets.length > 0) {
      children.push(new Paragraph({ text: i18n.t('export.strategicBuckets').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 400 } }));
      buckets.forEach(bucket => {
        children.push(new Paragraph({
          children: [new TextRun({ text: bucket.name, bold: true })],
          spacing: { before: 200, after: 50 },
        }));
        children.push(new Paragraph({ text: bucket.keyInsight || '', spacing: { after: 100 } }));
        bucket.ideas?.forEach(idea => {
          children.push(new Paragraph({ text: `• ${idea.title}`, spacing: { after: 50 } }));
        });
      });
    }

    // Next Steps
    const nextSteps = result.nextSteps || [];
    if (nextSteps.length > 0) {
      children.push(new Paragraph({ text: i18n.t('export.recommendedNextSteps').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 400 } }));
      nextSteps.forEach((step, i) => {
        children.push(new Paragraph({ text: `${i + 1}. ${step}`, spacing: { after: 75 } }));
      });
    }

    const doc = new Document({ sections: [{ properties: {}, children }] });
    const blob = await Packer.toBlob(doc);
    saveBlob(blob, `Brainstorm_${new Date().toISOString().split('T')[0]}.docx`);
    captureProductEvent('content_exported', { format: 'docx', tool: 'brainstorm' });
    return true;
  } catch (error) {
    console.error('Failed to export brainstorm to DOCX:', error);
    return false;
  }
}

// ============================================================
// FACTOIDS DOCX EXPORT
// ============================================================
export async function exportFactoidsToDocx(result: FactoidsOutput): Promise<boolean> {
  try {
    if (!Array.isArray(result.factoids)) {
      throw new Error('Missing required factoids data for export.');
    }

    const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = await import('docx');

    const factoids = result.factoids || [];
    const factoidsSection = factoids.length > 0
      ? factoids.flatMap((f, i) => [
        new Paragraph({
          children: [new TextRun({ text: `${i + 1}. ${f.shortClaim}`, bold: true })],
          spacing: { before: 200, after: 100 },
        }),
        new Paragraph({
          children: [new TextRun({ text: `${i18n.t('export.keyFigure')}: `, italics: true }), new TextRun(f.keyFigure || '')],
          spacing: { after: 50 },
        }),
        new Paragraph({
          children: [new TextRun({ text: `${i18n.t('export.context')}: `, italics: true }), new TextRun(f.context || '')],
          spacing: { after: 50 },
        }),
        new Paragraph({
          children: [new TextRun({ text: `${i18n.t('export.howToUse')}: `, italics: true }), new TextRun(f.howToUse || '')],
          spacing: { after: 50 },
        }),
        new Paragraph({
          children: [
            new TextRun({ text: `${i18n.t('export.source')}: `, italics: true }),
            new TextRun(`${f.citation?.title || i18n.t('export.unknown')} - ${f.citation?.publisher || i18n.t('export.unknown')}`),
          ],
          spacing: { after: 200 },
        }),
      ])
      : [new Paragraph({ text: i18n.t('export.noFactoids'), spacing: { after: 200 } })];

    const warnings = result.warnings || [];
    const warningsSection = warnings.length > 0
      ? warnings.map(w => new Paragraph({ text: `⚠ ${w}`, spacing: { after: 75 } }))
      : [];

    const doc = new Document({
      sections: [{
        properties: {},
        children: [
          new Paragraph({
            text: i18n.t('export.researchFactoids'),
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.CENTER,
            spacing: { after: 400 },
          }),
          new Paragraph({ text: i18n.t('export.keyFactsAndEvidence').toUpperCase(), heading: HeadingLevel.HEADING_2 }),
          ...factoidsSection,
          ...(warningsSection.length > 0 ? [
            new Paragraph({ text: i18n.t('export.warnings').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 400 } }),
            ...warningsSection,
          ] : []),
        ],
      }],
    });

    const blob = await Packer.toBlob(doc);
    saveBlob(blob, `Factoids_${new Date().toISOString().split('T')[0]}.docx`);
    captureProductEvent('content_exported', { format: 'docx', tool: 'factoids' });
    return true;
  } catch (error) {
    console.error('Failed to export factoids to DOCX:', error);
    return false;
  }
}

// ============================================================
// GOOGLE DOCS EXPORTS
// ============================================================

export interface GoogleDocsExportResult {
  success: boolean;
  documentUrl?: string;
  error?: string;
  requiresReauth?: boolean;
}

const GOOGLE_DOCS_EXPORT_TIMEOUT_MS = 30_000;
const GOOGLE_DOCS_EXPORT_TIMEOUT_MESSAGE = 'Google Docs export timed out. Please try again.';

async function callGoogleDocsEdgeFunction(
  mode: 'generate' | 'attack' | 'brainstorm' | 'factoids',
  data: GenerateOutput | AttackOutput | BrainstormOutput | FactoidsOutput
): Promise<GoogleDocsExportResult> {
  try {
    const { supabase, SUPABASE_URL } = await import('@/lib/supabase/client');
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();

    if (sessionError || !session) {
      return { success: false, error: 'Not authenticated. Please sign in.', requiresReauth: true };
    }

    // Supabase only provides provider_token immediately after OAuth. The fallback
    // is scoped to this browser session so access tokens do not survive restarts.
    let providerToken = session.provider_token;
    const tokenSource = providerToken ? 'session' : 'sessionStorage';
    if (!providerToken) {
      providerToken = sessionStorage.getItem('google_provider_token');
    }

    console.debug('[GDocs Export] Token source:', tokenSource, 'Token present:', Boolean(providerToken));

    if (!providerToken) {
      return {
        success: false,
        error: 'Google Drive access not granted. Please sign out and sign back in.',
        requiresReauth: true,
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GOOGLE_DOCS_EXPORT_TIMEOUT_MS);
    let response: Response;
    let respData: Record<string, unknown>;
    try {
      response = await fetch(`${SUPABASE_URL}/functions/v1/export-gdoc`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          mode,
          data,
          accessToken: providerToken,
        }),
        signal: controller.signal,
      });
      respData = await response.json().catch(() => ({}));
      if (controller.signal.aborted) {
        return { success: false, error: GOOGLE_DOCS_EXPORT_TIMEOUT_MESSAGE };
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return { success: false, error: GOOGLE_DOCS_EXPORT_TIMEOUT_MESSAGE };
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      console.error('[GDocs Export] Error response:', response.status, respData);
      if (
        respData.code === 'AUTH_EXPIRED' ||
        respData.code === 'REFRESH_FAILED' ||
        respData.code === 'DRIVE_SCOPE_REQUIRED' ||
        response.status === 401 ||
        response.status === 403
      ) {
        return { success: false, error: typeof respData.error === 'string' ? respData.error : 'Authorization expired.', requiresReauth: true };
      }
      return { success: false, error: typeof respData.error === 'string' ? respData.error : 'Failed to export to Google Docs' };
    }

    if (typeof respData.newAccessToken === 'string') {
      sessionStorage.setItem('google_provider_token', respData.newAccessToken);
    }

    captureProductEvent('content_exported', { format: 'google_docs', tool: mode });
    return { success: true, documentUrl: typeof respData.documentUrl === 'string' ? respData.documentUrl : undefined };
  } catch (error) {
    console.error('Failed to export to Google Docs:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
}

export async function exportCaseToGoogleDocs(result: GenerateOutput): Promise<GoogleDocsExportResult> {
  if (!hasCaseData(result)) {
    return { success: false, error: 'Missing required case data for export.' };
  }
  return callGoogleDocsEdgeFunction('generate', result);
}

export async function exportAttackToGoogleDocs(result: AttackOutput): Promise<GoogleDocsExportResult> {
  if (!result?.overallAssessment || !Array.isArray(result.weaknesses)) {
    return { success: false, error: 'Missing required attack data for export.' };
  }
  return callGoogleDocsEdgeFunction('attack', result);
}

export async function exportBrainstormToGoogleDocs(result: BrainstormOutput): Promise<GoogleDocsExportResult> {
  return callGoogleDocsEdgeFunction('brainstorm', result);
}

export async function exportFactoidsToGoogleDocs(result: FactoidsOutput): Promise<GoogleDocsExportResult> {
  if (!Array.isArray(result?.factoids)) {
    return { success: false, error: 'Missing required factoids data for export.' };
  }
  return callGoogleDocsEdgeFunction('factoids', result);
}

// ============================================================
// SPARRING TRANSCRIPT DOCX EXPORT
// ============================================================
export async function exportSparringToDocx(session: SparringSession): Promise<boolean> {
  try {
    const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = await import('docx');
    const totalTimeUsedSeconds = session.speeches.reduce((total, speech) => total + speech.timeUsedSeconds, 0);
    const totalTimeLimitSeconds = session.speeches.reduce((total, speech) => total + speech.timeLimitSeconds, 0);
    const scorecard = session.scorecard;
    const metadata = [
      [i18n.t('export.motion'), session.motion],
      [i18n.t('export.sparringFormat'), getSparringFormatLabel(session.format)],
      [i18n.t('export.side'), getSparringSideLabel(session.userSide)],
      [i18n.t('export.sparringDifficulty'), i18n.t(`sparring.difficulty.${session.difficulty}`, session.difficulty)],
      [i18n.t('export.sparringCompleted'), formatEuropeanDateTime(session.updatedAt)],
      [i18n.t('export.sparringTimeUsed'), `${formatDuration(totalTimeUsedSeconds)} / ${formatDuration(totalTimeLimitSeconds)}`],
    ].map(([label, value]) => new Paragraph({
      children: [new TextRun({ text: `${label}: `, bold: true }), new TextRun(value)],
      spacing: { after: 100 },
    }));

    const scorecardContent = scorecard
      ? [
        new Paragraph({ text: i18n.t('export.sparringTotals').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 300, after: 150 } }),
        new Paragraph({
          children: [
            new TextRun({ text: `${i18n.t('export.sparringUser')}: `, bold: true }),
            new TextRun(`${scorecard.userScore}/100`),
            new TextRun({ text: `   ${i18n.t('export.sparringOpponent')}: `, bold: true }),
            new TextRun(`${scorecard.aiScore}/100`),
          ],
          spacing: { after: 100 },
        }),
        new Paragraph({
          children: [new TextRun({ text: `${i18n.t('export.sparringWinner')}: `, bold: true }), new TextRun(getSparringWinnerLabel(session))],
          spacing: { after: 200 },
        }),
        new Paragraph({ text: i18n.t('export.sparringCategories').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 150 } }),
        ...scorecard.categories.flatMap((category) => [
          new Paragraph({
            children: [new TextRun({ text: `${getSparringCategoryLabel(category.name)}: `, bold: true }), new TextRun(`${category.userScore}/25 ${i18n.t('export.sparringUser').toLowerCase()} | ${category.aiScore}/25 ${i18n.t('export.sparringOpponent').toLowerCase()}`)],
            spacing: { after: 75 },
          }),
          new Paragraph({ text: category.feedback, spacing: { after: 150 } }),
        ]),
        new Paragraph({ text: i18n.t('export.sparringFeedback').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 150 } }),
        new Paragraph({ text: scorecard.verdict, spacing: { after: 100 } }),
        new Paragraph({ text: scorecard.overallFeedback, spacing: { after: 150 } }),
        ...(scorecard.keyMoments.length > 0
          ? [
            new Paragraph({ text: i18n.t('export.sparringKeyMoments'), heading: HeadingLevel.HEADING_2, spacing: { before: 150, after: 75 } }),
            ...scorecard.keyMoments.map((moment) => new Paragraph({ text: `• ${moment}`, spacing: { after: 75 } })),
          ]
          : []),
        ...(scorecard.improvementAreas.length > 0
          ? [
            new Paragraph({ text: i18n.t('export.sparringImprovementAreas'), heading: HeadingLevel.HEADING_2, spacing: { before: 150, after: 75 } }),
            ...scorecard.improvementAreas.map((area) => new Paragraph({ text: `• ${area}`, spacing: { after: 75 } })),
          ]
          : []),
      ]
      : [
        new Paragraph({ text: i18n.t('export.sparringScorecardUnavailable'), spacing: { before: 300, after: 150 } }),
      ];

    const transcriptContent = session.speeches.length > 0
      ? session.speeches.flatMap((speech, index) => [
        new Paragraph({
          children: [new TextRun({ text: `${index + 1}. ${getSparringTurnLabel(speech)}`, bold: true })],
          spacing: { before: 200, after: 75 },
        }),
        new Paragraph({
          children: [
            new TextRun({ text: `${i18n.t('export.side')}: `, bold: true }),
            new TextRun(getSparringSideLabel(speech.side)),
            new TextRun({ text: `   ${i18n.t('export.sparringTimeUsed')}: `, bold: true }),
            new TextRun(`${formatDuration(speech.timeUsedSeconds)} / ${formatDuration(speech.timeLimitSeconds)}`),
          ],
          spacing: { after: 75 },
        }),
        new Paragraph({ text: speech.content, spacing: { after: 150 } }),
      ])
      : [new Paragraph({ text: i18n.t('export.sparringNoTranscript'), spacing: { after: 150 } })];

    const doc = new Document({
      sections: [{
        properties: {},
        children: [
          new Paragraph({
            text: i18n.t('export.sparringTranscript'),
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.CENTER,
            spacing: { after: 250 },
          }),
          ...metadata,
          ...scorecardContent,
          new Paragraph({ text: i18n.t('export.sparringTranscript').toUpperCase(), heading: HeadingLevel.HEADING_2, spacing: { before: 300, after: 150 } }),
          ...transcriptContent,
        ],
      }],
    });

    const blob = await Packer.toBlob(doc);
    saveBlob(blob, `SparringTranscript_${new Date(session.updatedAt).toISOString().slice(0, 10)}.docx`);
    captureProductEvent('content_exported', { format: 'docx', tool: 'sparring' });
    return true;
  } catch (error) {
    console.error('Failed to export sparring transcript to DOCX:', error);
    return false;
  }
}
