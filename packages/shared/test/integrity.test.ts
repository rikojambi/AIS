import { describe, expect, it } from 'vitest';
import { EXAM_INTEGRITY_RULES, integrityRuleFor } from '../src/index.js';

describe('Fase 4 — aturan integritas ujian', () => {
  it('memetakan event berisiko ke peringatan yang sesuai', () => {
    expect(integrityRuleFor('visibility_hidden')).toMatchObject({
      ruleCode: 'tab_switch',
      level: 'attention',
    });
    expect(integrityRuleFor('fullscreen_exit')).toMatchObject({
      ruleCode: 'fullscreen_exit',
      level: 'review',
    });
    expect(integrityRuleFor('paste_attempt')?.level).toBe('unusual');
  });

  it('mengabaikan event netral', () => {
    expect(integrityRuleFor('window_focus')).toBeNull();
    expect(integrityRuleFor('question:navigate')).toBeNull();
  });

  it('memastikan setiap event memiliki aturan bernama dan kode yang dikenal', () => {
    const entries = Object.entries(EXAM_INTEGRITY_RULES);
    expect(new Set(entries.map(([eventType]) => eventType)).size).toBe(entries.length);
    expect(entries.map(([, rule]) => rule.ruleCode)).toContain('tab_switch');
  });
});
