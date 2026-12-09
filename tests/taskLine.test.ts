import { countTaskDescriptionLines, parseTaskLine } from '../src/utils/taskLine';

test.each(['- [ ] ', '* [-] ', '+ [X] ', '1. [/] ', '12) [?] ', '> - [ ] ', '> > 2. [x] ', '  > + [ ] ', '\t- [ ] '])('reads the exact native prefix %s', prefix => {
  const line = `${prefix}Review #TaskCard`;
  const parsed = parseTaskLine(line)!;
  expect(parsed.prefix).toBe(prefix);
  expect(parsed.body).toBe('Review #TaskCard');
  expect(line[parsed.statusOffset]).toBe(parsed.status);
  expect(line.slice(parsed.bodyOffset)).toBe(parsed.body);
});

test.each(['- plain text', '[ ] not a list', '- [] empty', '- [ab] multi', '1. no checkbox'])('rejects non-task %s', line => {
  expect(parseTaskLine(line)).toBeNull();
});

describe('countTaskDescriptionLines blank-line rule', () => {
  const repro = [
    '- [ ] Loose parent #TaskCard ^tc-tmloo1',
    '    - [ ] Loose child one',
    '',
    '    - [ ] Loose child two'
  ];

  test('keeps a blank line between subtasks (issue #6)', () => {
    expect(countTaskDescriptionLines(repro)).toBe(3);
  });

  test('keeps multiple blank lines between subtasks', () => {
    expect(countTaskDescriptionLines(['- [ ] T', '    - [ ] a', '', '  ', '', '    - [ ] b'])).toBe(5);
  });

  test('keeps blank lines before a nested sub-subtask', () => {
    expect(countTaskDescriptionLines(['- [ ] T', '    - [ ] a', '', '        - [ ] deep'])).toBe(3);
  });

  test('does not count trailing blank lines before a sibling', () => {
    expect(countTaskDescriptionLines(['- [ ] T', '    - [ ] a', '', '', '- [ ] sibling'])).toBe(1);
  });

  test('does not count trailing blank lines at end of file', () => {
    expect(countTaskDescriptionLines(['- [ ] T', '    - [ ] a', '', ''])).toBe(1);
    expect(countTaskDescriptionLines(['- [ ] T', '', ''])).toBe(0);
  });

  test('does not count a blank line before an unindented paragraph', () => {
    expect(countTaskDescriptionLines(['- [ ] T', '    - [ ] a', '', 'paragraph'])).toBe(1);
  });

  test('counts indented continuation lines', () => {
    expect(countTaskDescriptionLines([
      '- [ ] Test the liuyao AI model #TaskCard [project:: Liuyao] [scheduled:: 2026-11-17]',
      '      [noted:: 2026-08-20] [lane:: batch] [id:: fu-ly006] [check:: 2026-11-16]'
    ])).toBe(1);
  });

  test('handles blank lines inside a blockquote', () => {
    expect(countTaskDescriptionLines(['> - [ ] T #TaskCard', '>     - [ ] a', '>', '>     - [ ] b'])).toBe(3);
    expect(countTaskDescriptionLines(['> - [ ] T #TaskCard', '>     - [ ] a', '>', '> next paragraph'])).toBe(1);
    expect(countTaskDescriptionLines(['> - [ ] T #TaskCard', '>', '> next paragraph'])).toBe(0);
  });

  test('does not bridge blanks into indented code', () => {
    expect(countTaskDescriptionLines(['- [ ] T #TaskCard', '', '      - [x] sample'])).toBe(0);
    expect(countTaskDescriptionLines(['- [ ] T #TaskCard', '    - [ ] a', '', '          code'])).toBe(1);
  });

  test('bridges blanks to a paragraph continuation of a child item', () => {
    expect(countTaskDescriptionLines(['- [ ] T #TaskCard', '    - [ ] a', '', '        more about a'])).toBe(3);
  });
});
