import { wholeDelimiterMatches } from '../src/utils/markdownSyntax';

// The scan used to try the sticky regex at every index. The candidate
// prefilter must yield exactly the same matches; this is the old algorithm.
function* reference(source: string, pattern: RegExp) {
  const anchored = new RegExp(pattern.source, pattern.flags.replace('g', 'y'));
  for (let index = 0; index < source.length;) {
    const delimiter = source[index];
    if ((delimiter === '`' || delimiter === '$') && source[index - 1] === delimiter) { index++; continue; }
    anchored.lastIndex = index;
    const match = anchored.exec(source);
    if (match) { yield match; index = anchored.lastIndex; } else { index++; }
  }
}

const protectedSyntax = /\\[\s\S]|(`+)(?!`)[\s\S]*?[^`]\1(?!`)|!?\[\[(?:\\.|[^\]])*\]\]|%%[\s\S]*?%%|<!--[\s\S]*?-->|<[^>\n]+>|https?:\/\/[^\s<>\])]+|\$\$(?!\$)(?:\\.|[^$]|\$(?!\$))*?\$\$(?!\$)|\$(?!\$)(?:\\.|[^$\n])+\$(?!\$)|==(?=\S)(?:\\.|[^\n])*?\S==/g;
const codeSyntax = /\\[\s\S]|(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g;
const cases: Array<[RegExp, RegExp]> = [
  [protectedSyntax, /[\\`![%<h$=]/],
  [codeSyntax, /[\\`]/]
];

const pieces = ['`', '``', '$', '$$', '\\', '[[', ']]', '!', '%%', '<!--', '-->', '<', '>', 'http://x.y', 'https://a', '==', '=', 'h', 'a', ' ', '\n', '[due:: 2026-01-02]', '#TaskCard', '(', ')', ']', '['];
function seeded(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}
const collect = (it: Iterable<RegExpExecArray>) => [...it].map(m => `${m.index}:${m[0]}`);

describe('wholeDelimiterMatches', () => {
  test.each(cases)('matches the exhaustive scan on fixed inputs (%s)', (pattern, start) => {
    for (const source of [
      '', 'plain text', '- [ ] a `code [x:: 1]` b [[link|alias]] %%c%% <!-- d --> <span> https://e.f $m$ $$n$$ ==hi== \\[',
      '```` unmatched ``` run `ok`', '$$$ $5 and $6 $x$', 'h http://', '==not closed', '\\'
    ]) {
      expect(collect(wholeDelimiterMatches(source, pattern, start))).toEqual(collect(reference(source, pattern)));
    }
  });

  test.each(cases)('matches the exhaustive scan on 2000 seeded random inputs (%s)', (pattern, start) => {
    const random = seeded(20261202);
    for (let n = 0; n < 2000; n++) {
      let source = '';
      const length = Math.floor(random() * 40);
      for (let i = 0; i < length; i++) source += pieces[Math.floor(random() * pieces.length)];
      expect(collect(wholeDelimiterMatches(source, pattern, start))).toEqual(collect(reference(source, pattern)));
    }
  });
});
