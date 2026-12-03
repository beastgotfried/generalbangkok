import { describe, expect, it } from 'vitest';
import { referenceRules } from './rules';

describe('reference rule citations', () => {
  it('cites a provision, a publication, a date and a retrieval route for every source', () => {
    expect(referenceRules.sources.length).toBeGreaterThan(0);
    for (const source of referenceRules.sources) {
      expect(source.clause, `${source.id} needs a clause`).toBeTruthy();
      expect(source.publication, `${source.id} needs a publication`).toBeTruthy();
      expect(source.publishedAt, `${source.id} needs a publication date`).toMatch(
        /^\d{4}-\d{2}-\d{2}$/,
      );
      expect(source.retrieval, `${source.id} needs a retrieval route`).toBeTruthy();
    }
  });

  /**
   * Nothing in this profile was read from a clean official text layer. The BMA
   * ordinance came from a mirror after the official URL returned 403, and the
   * 2026 amendment needed OCR. Upgrading a record to 'official-text' has to be
   * a deliberate, verified change rather than an accident.
   */
  it('does not claim an official text layer it has not read', () => {
    for (const source of referenceRules.sources) {
      expect(source.retrieval, `${source.id} retrieval route`).not.toBe('official-text');
    }
  });

  it('keeps every source id unique so a finding cannot cite ambiguously', () => {
    const ids = referenceRules.sources.map(source => source.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('records the open-space basis conflict rather than asserting a winner', () => {
    const note = referenceRules.sources.find(source => source.id === 'mr55')?.note ?? '';
    expect(note).toContain('Both instruments are in force');
    expect(referenceRules.scopeNotes.join(' ')).toContain('does not resolve which governs');
  });
});
