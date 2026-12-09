import { describe, expect, it } from 'vitest';
import { axisTop } from '../src/components/app/progress-chart.tsx';

describe('progress chart axis', () => {
  it('ends on a clean value with two to four equal steps', () => {
    expect(axisTop(0)).toEqual({ top: 4, step: 2 });
    expect(axisTop(3)).toEqual({ top: 4, step: 2 });
    expect(axisTop(5)).toEqual({ top: 6, step: 2 });
    expect(axisTop(37)).toEqual({ top: 40, step: 10 });
    expect(axisTop(50)).toEqual({ top: 50, step: 25 });
    expect(axisTop(460)).toEqual({ top: 500, step: 250 });
    for (let max = 1; max <= 2000; max += 7) {
      const { top, step } = axisTop(max);
      expect(top).toBeGreaterThanOrEqual(max);
      expect(Number.isInteger(step)).toBe(true);
      expect(top / step).toBeGreaterThanOrEqual(2);
      expect(top / step).toBeLessThanOrEqual(4);
    }
  });
});
