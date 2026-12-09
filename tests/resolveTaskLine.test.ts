import { resolveTaskLineInLines } from '../src/taskModule/resolveTaskLine';

describe('resolveTaskLineInLines (query card completion locator)', () => {
  const idless = (source: string, cachedLine: number) => ({
    cachedLine, sourceMarkdown: source, id: 'ephemeral'
  });

  it('accepts an id-less task whose whole block equals the snapshot at the cached line', () => {
    const block = '- [ ] same #TaskCard\n    desc A';
    const lines = ['# H', ...block.split('\n')];
    expect(resolveTaskLineInLines(lines, idless(block, 1))).toBe(1);
  });

  it('refuses a stale cached line landing on a same-first-line task with another description', () => {
    const mine = '- [ ] same #TaskCard\n    desc A';
    const lines = ['- [ ] same #TaskCard', '    desc B', '- [ ] same #TaskCard', '    desc A'];
    // the card was rendered from line 2 but the cached line drifted to 0
    expect(resolveTaskLineInLines(lines, idless(mine, 0))).toBeNull();
    expect(resolveTaskLineInLines(lines, idless(mine, 2))).toBe(2);
  });

  it('refuses when the description changed or the cached line is not a task', () => {
    const block = '- [ ] same #TaskCard\n    desc A';
    expect(resolveTaskLineInLines(['- [ ] same #TaskCard', '    desc changed'], idless(block, 0))).toBeNull();
    expect(resolveTaskLineInLines(['plain', 'text'], idless(block, 0))).toBeNull();
  });

  it('refuses an id-less row without a snapshot', () => {
    expect(resolveTaskLineInLines(['- [ ] a #TaskCard'], { cachedLine: 0, sourceMarkdown: undefined, id: '' })).toBeNull();
  });

  it('still resolves a registered task by identity', () => {
    const line = '- [ ] a #TaskCard ^tc-aaaaaa';
    expect(resolveTaskLineInLines(['x', line], { cachedLine: 5, sourceMarkdown: line, id: 'tc-aaaaaa' })).toBe(1);
  });
});
