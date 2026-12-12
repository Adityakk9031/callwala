import { describe, expect, it } from 'vitest';
import { scoreName, soundKey, transliterate, variantsOf } from './names';

describe('transliterate', () => {
  it('transliterates Devanagari names to Latin', () => {
    expect(transliterate('मम्मी')).toBe('mammee');
    expect(transliterate('सुनील')).toBe('suneel');
    expect(transliterate('पापा')).toBe('paapaa');
  });

  it('leaves Latin text as-is', () => {
    expect(transliterate('Mummy')).toBe('Mummy');
    expect(transliterate('Sunil')).toBe('Sunil');
  });
});

describe('soundKey', () => {
  it('maps Devanagari and Latin spellings of the same name to the same key', () => {
    expect(soundKey('मम्मी')).toBe(soundKey('Mummy'));
    expect(soundKey('सुनील')).toBe(soundKey('Sunil'));
  });

  it('normalizes common spelling variants', () => {
    expect(soundKey('Suneel')).toBe(soundKey('Sunil'));
    expect(soundKey('Mammi')).toBe(soundKey('Mummy'));
    expect(soundKey('Vikas')).toBe(soundKey('Vikash'));
  });

  it('strips punctuation and extra spacing', () => {
    expect(soundKey('  Maa ❤️ ')).toBe(soundKey('Maa'));
  });
});

describe('variantsOf', () => {
  it('expands family words to their usual saved names', () => {
    const variants = variantsOf(['मम्मी']);
    expect(variants).toContain(soundKey('Mummy'));
    expect(variants).toContain(soundKey('Mom'));
    expect(variants).toContain(soundKey('Maa'));
  });

  it('expands Latin family words to Devanagari/other forms', () => {
    const variants = variantsOf(['papa']);
    expect(variants).toContain(soundKey('Dad'));
    expect(variants).toContain(soundKey('पापा'));
  });

  it('keeps a plain name as a variant', () => {
    const variants = variantsOf(['Rahul']);
    expect(variants).toContain(soundKey('Rahul'));
  });
});

describe('scoreName', () => {
  it('matches a Devanagari spoken name to a Latin saved contact', () => {
    const variants = variantsOf(['मम्मी']);
    expect(scoreName('Mummy', variants)).toBe(1);
    expect(scoreName('Mom', variants)).toBe(1);
    expect(scoreName('Maa', variants)).toBe(1);
  });

  it('matches spelling variants of the same name', () => {
    const variants = variantsOf(['सुनील']);
    expect(scoreName('Sunil Sharma', variants)).toBeGreaterThanOrEqual(0.86);
    expect(scoreName('Suneel', variants)).toBe(1);
  });

  it('matches a Latin spoken family word to a Devanagari saved contact', () => {
    const variants = variantsOf(['papa']);
    expect(scoreName('पापा', variants)).toBe(1);
  });

  it('does not match an unrelated name', () => {
    const variants = variantsOf(['मम्मी']);
    expect(scoreName('Ramesh', variants)).toBeLessThan(0.6);
    expect(scoreName('Office', variants)).toBeLessThan(0.6);
  });

  it('returns 0 for an empty contact name', () => {
    const variants = variantsOf(['Mummy']);
    expect(scoreName('', variants)).toBe(0);
  });
});
