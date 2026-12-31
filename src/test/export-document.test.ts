import { describe, expect, it } from 'vitest';
import { attackDocument, brainstormDocument, documentText, factoidsDocument } from '@/lib/export/document';

describe('exporting results saved by older versions', () => {
  it('leaves out parts that are missing or hold something else', () => {
    const attack = documentText(attackDocument({
      weaknesses: 'none',
      fallaciesDetected: [{ explanation: 'One city is not every city.' }],
      crossExQuestions: null,
    } as unknown as Parameters<typeof attackDocument>[0]));
    expect(attack).toContain('One city is not every city.');
    expect(attack).not.toContain('undefined');

    const brainstorm = documentText(brainstormDocument({
      topFive: {},
      buckets: [{ ideas: [{ title: 'Sleep', description: 'Pupils rest more.' }] }],
    } as unknown as Parameters<typeof brainstormDocument>[0]));
    expect(brainstorm).toContain('Sleep: Pupils rest more.');
    expect(brainstorm).not.toContain('undefined');

    expect(documentText(factoidsDocument({ factoids: 'none' } as unknown as Parameters<typeof factoidsDocument>[0]))).not.toBe('');
  });
});
