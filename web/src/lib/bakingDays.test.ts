import { describe, expect, it } from 'vitest';
import { bakingDaysLabel } from './bakingDays';

describe('bakingDaysLabel', () => {
  it('names the days in the locative with v/ve', () => {
    expect(bakingDaysLabel([6, 5])).toBe('Pečeme v pátek a v sobotu');
    expect(bakingDaysLabel([2, 4, 3])).toBe('Pečeme v úterý, ve středu a ve čtvrtek');
    expect(bakingDaysLabel([5])).toBe('Pečeme v pátek');
    expect(bakingDaysLabel([])).toBe('Teď nepečeme');
  });
});
