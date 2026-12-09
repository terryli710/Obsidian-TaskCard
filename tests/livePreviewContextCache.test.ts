import { Text } from '@codemirror/state';
import { documentContext } from '../src/editor/livePreviewConceal';
import { markdownSourceContext } from '../src/utils/markdownSourceContext';


const note = [
  '- [ ] task #TaskCard [due:: 2026-12-04] ^tc-a1',
  '```',
  '- [ ] fenced #TaskCard',
  '```',
  '> - [ ] quoted #TaskCard [priority:: high]'
];

describe('Live Preview document context cache', () => {
  test('reuses the context while the document is unchanged (cursor moves, scrolling)', () => {
    const doc = Text.of(note);
    const first = documentContext(doc, null);
    expect(documentContext(doc, first)).toBe(first);
  });

  test('recomputes for an edited document and matches a fresh build', () => {
    const doc = Text.of(note);
    const first = documentContext(doc, null);
    const edited = doc.replace(0, 0, Text.of(['- [ ] new #TaskCard', '']));
    const second = documentContext(edited, first);
    expect(second).not.toBe(first);
    expect(second.sourceLines.map(line => line.text)).toEqual(edited.toString().split('\n'));
    expect(second.sourceLines.map(line => line.from)).toEqual(
      Array.from({ length: edited.lines }, (_, index) => edited.line(index + 1).from)
    );
    expect([...second.context.taskLines]).toEqual([...markdownSourceContext(edited.toString().split('\n')).taskLines]);
    expect(second.context.maskedLines).toEqual(markdownSourceContext(edited.toString().split('\n')).maskedLines);
  });
});
