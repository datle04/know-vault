import { describe, it, expect } from 'vitest';
import { evaluateAnswerV1 } from './evaluate-answer.v1.js';

describe('evaluateAnswerV1.parseResponse', () => {
  it('parses a clean JSON response', () => {
    const r = evaluateAnswerV1.parseResponse(
      '{"quality":4,"correct":true,"feedback":"Good"}',
    );
    expect(r).toEqual({ quality: 4, correct: true, feedback: 'Good' });
  });

  it('strips markdown code fences', () => {
    const r = evaluateAnswerV1.parseResponse(
      '```json\n{"quality":5,"correct":true,"feedback":"x"}\n```',
    );
    expect(r.quality).toBe(5);
  });

  it('clamps quality above 5', () => {
    const r = evaluateAnswerV1.parseResponse(
      '{"quality":9,"correct":true,"feedback":"x"}',
    );
    expect(r.quality).toBe(5);
  });

  it('clamps quality below 0', () => {
    const r = evaluateAnswerV1.parseResponse(
      '{"quality":-3,"correct":false,"feedback":"x"}',
    );
    expect(r.quality).toBe(0);
  });

  it('rounds a fractional quality', () => {
    const r = evaluateAnswerV1.parseResponse(
      '{"quality":3.7,"correct":true,"feedback":"x"}',
    );
    expect(r.quality).toBe(4);
  });

  it('derives correct from quality when the field is missing', () => {
    const r = evaluateAnswerV1.parseResponse('{"quality":2,"feedback":"x"}');
    expect(r.correct).toBe(false);
  });

  it('throws on a non-numeric quality', () => {
    expect(() =>
      evaluateAnswerV1.parseResponse('{"quality":"abc","feedback":"x"}'),
    ).toThrow();
  });
});
