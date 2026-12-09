import MarkdownIt from 'markdown-it';
import { blockStructureParser } from '../src/utils/markdownBlocks';

// Callers read only token.type and token.map. Skipping the inline stages must
// leave the block token stream identical to a full parse.
const full = new MarkdownIt();
const blocks = blockStructureParser();
const shape = (source: string, parser: MarkdownIt) =>
  parser.parse(source, {}).map(token => `${token.type}@${token.map ? token.map.join('-') : ''}`);

const pieces = [
  '- [ ] task #TaskCard [due:: 2026-12-04] ^tc-a1', '  - [x] sub', '    nested text', '1. ordered', '> quote', '> - [ ] in quote',
  '> [!note] callout', '```', '~~~js', '    indented code', '', '# Heading', 'Setext', '===', '---', '| a | b |', '|---|---|',
  '[ref]: https://example.com "t"', '<div>', '</div>', '%% comment %%', '<!-- c -->', '* star', '+ plus', 'text with `code` and **bold** https://x.y',
  '\t- tab list', '- [ ] a\r', '$$', 'x = 1', '***', '\\- escaped'
];
function seeded(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}

describe('blockStructureParser', () => {
  test('matches a full parse on representative notes', () => {
    const notes = [pieces.join('\n'), '- [ ] a\n\n  desc\n\n  - [ ] b\n\n- [ ] c', '```\n- [ ] not a task\n```\n- [ ] task'];
    for (const note of notes) expect(shape(note, blocks)).toEqual(shape(note, full));
  });

  test('matches a full parse on 1500 seeded random notes', () => {
    const random = seeded(1202);
    for (let n = 0; n < 1500; n++) {
      const lines: string[] = [];
      const count = Math.floor(random() * 25);
      for (let i = 0; i < count; i++) lines.push(pieces[Math.floor(random() * pieces.length)]);
      const note = lines.join('\n');
      expect(shape(note, blocks)).toEqual(shape(note, full));
    }
  });

  test('does not tokenize inline content', () => {
    const inline = blocks.parse('a *b* c', {}).find(token => token.type === 'inline') as unknown as { children: unknown[] | null };
    expect(inline.children ?? []).toEqual([]);
  });
});
