/** Whole-note regressions: a card edit changes what the user edited and nothing else. */
import moment from 'moment';
import 'moment/locale/ar';
import 'moment/locale/fa';
import 'moment/locale/hi';
import 'moment/locale/bn';
import { makeNoteHarness } from './__helpers__/noteHarness';

moment.locale('en'); // importing a locale also switches to it

const { openCard } = makeNoteHarness();
const note = (...lines: string[]) => lines.join('\n');
const due = { isRecurring: false, date: '2027-01-02', string: '2027-01-02' };

describe('description edits', () => {
  it('ticking one subtask leaves tab-indented neighbours byte for byte', async () => {
    const card = openCard(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '\t- [ ] one', '\t\t- deeper', '\t- [ ] two', 'after'), 0);
    await card.manager.updateObsidianTaskAttribute('description', card.task.description.replace('[ ] two', '[x] two'));
    expect(card.read()).toBe(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '\t- [ ] one', '\t\t- deeper', '\t- [x] two', 'after'));
  });
  it('keeps a six-space description at six spaces', async () => {
    const card = openCard(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '      first', '      second'), 0);
    await card.manager.updateObsidianTaskAttribute('description', 'first\nsecond changed');
    expect(card.read()).toBe(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '      first', '      second changed'));
  });
  it('does not add trailing spaces to a blank line', async () => {
    const card = openCard(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '    first', '', '    second'), 0);
    await card.manager.updateObsidianTaskAttribute('description', 'first\n\nsecond changed');
    expect(card.read()).toBe(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '    first', '', '    second changed'));
  });
  it('keeps tabs inside a code block', async () => {
    const card = openCard(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '\t```js', '\tif (a) {', '\t\tb();', '\t}', '\t```', '\tnote'), 0);
    await card.manager.updateObsidianTaskAttribute('description', card.task.description + ' more');
    expect(card.read()).toBe(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '\t```js', '\tif (a) {', '\t\tb();', '\t}', '\t```', '\tnote more'));
  });
  it('indents a new subtask like its neighbours', async () => {
    const card = openCard(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '\t- [ ] one'), 0);
    await card.manager.updateObsidianTaskAttribute('description', '- [ ] one\n    - [ ] deeper\n\t- [ ] typed with a tab\n- [ ] two');
    expect(card.read()).toBe(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '\t- [ ] one', '\t\t- [ ] deeper', '\t\t- [ ] typed with a tab', '\t- [ ] two'));
  });
  it('stays in place over several edits, with blank lines typed at the end', async () => {
    const card = openCard(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '      first', '', 'after'), 0);
    await card.manager.updateObsidianTaskAttribute('description', 'first\nsecond\n\n');
    await card.manager.updateObsidianTaskAttribute('due', due);
    await card.manager.updateObsidianTaskAttribute('description', 'first\nsecond\nthird');
    expect(card.read()).toBe(note('- [ ] Plan #TaskCard [due:: 2027-01-02] ^tc-aaaaaa', '      first', '      second', '      third', '', 'after'));
  });
  it('keeps text after a new blank line inside the task', async () => {
    const card = openCard(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '\t\tfirst', 'after'), 0);
    await card.manager.updateObsidianTaskAttribute('description', 'first\n\nsecond');
    expect(card.read()).toBe(note('- [ ] Plan #TaskCard ^tc-aaaaaa', '    first', '', '    second', 'after'));
  });
  it('keeps a code block with a blank line and indented code in the card', async () => {
    const code = ['```python', 'def f():', '', '    return 1', '', '        # deeper', '```', 'after the code'];
    const card = openCard(note('- [ ] Plan #TaskCard ^tc-aaaaaa', ...code.map(line => line && `    ${line}`), '', 'outside'), 0);
    expect(card.task.description).toBe(code.join('\n'));
    await card.manager.updateObsidianTaskAttribute('description', card.task.description.replace('return 1', 'return 2'));
    expect(card.read()).toBe(note('- [ ] Plan #TaskCard ^tc-aaaaaa',
      ...code.map(line => line && `    ${line.replace('1', '2')}`), '', 'outside'));
  });
  it('keeps the quote markers of a task in a callout', async () => {
    const card = openCard(note('> [!todo]', '> - [ ] Plan #TaskCard ^tc-aaaaaa', '> \t- [ ] one', '>', '> \t- [ ] two'), 1);
    await card.manager.updateObsidianTaskAttribute('description', card.task.description.replace('[ ] two', '[x] two'));
    expect(card.read()).toBe(note('> [!todo]', '> - [ ] Plan #TaskCard ^tc-aaaaaa', '> \t- [ ] one', '>', '> \t- [x] two'));
  });
});

describe('CRLF notes', () => {
  const crlf = (...lines: string[]) => lines.join('\r\n');
  it('an attribute edit keeps the line ending of the task line', async () => {
    const card = openCard(crlf('before', '', '- [ ] Plan #TaskCard ^tc-aaaaaa', '', 'after', ''), 2);
    await card.manager.updateObsidianTaskAttribute('due', due);
    expect(card.read()).toBe(crlf('before', '', '- [ ] Plan #TaskCard [due:: 2027-01-02] ^tc-aaaaaa', '', 'after', ''));
  });
  it('a description edit keeps every line ending', async () => {
    const card = openCard(crlf('- [ ] Plan #TaskCard ^tc-aaaaaa', '    first', '    second', 'after'), 0);
    await card.manager.updateObsidianTaskAttribute('description', 'first\nsecond changed');
    expect(card.read()).toBe(crlf('- [ ] Plan #TaskCard ^tc-aaaaaa', '    first', '    second changed', 'after'));
  });
  it('adding a first description keeps every line ending', async () => {
    const card = openCard(crlf('- [ ] Plan #TaskCard ^tc-aaaaaa', '', 'after'), 0);
    await card.manager.updateObsidianTaskAttribute('description', 'one\ntwo');
    expect(card.read()).toBe(crlf('- [ ] Plan #TaskCard ^tc-aaaaaa', '    one', '    two', '', 'after'));
  });
  it('the last line of a file without a final newline gains none', async () => {
    const card = openCard(crlf('before', '- [ ] Plan #TaskCard ^tc-aaaaaa'), 1);
    await card.manager.updateObsidianTaskAttribute('due', due);
    expect(card.read()).toBe(crlf('before', '- [ ] Plan #TaskCard [due:: 2027-01-02] ^tc-aaaaaa'));
  });
  it('completing a recurring task keeps every line ending', async () => {
    const card = openCard(crlf('- [ ] Plan #TaskCard [due:: 2026-12-20] [repeat:: every week] ^tc-aaaaaa', '    first', 'after'), 0);
    await card.manager.updateObsidianTaskAttribute('completed', true);
    expect(card.read().split('\n')).toHaveLength(5);
    expect(card.read().split('\n').slice(0, -1).every(line => line.endsWith('\r'))).toBe(true);
  });
  it('deleting a task keeps the line ending of the line it leaves', async () => {
    const card = openCard(crlf('before', '- [ ] Plan #TaskCard ^tc-aaaaaa', 'after'), 1);
    await card.manager.deleteTask();
    expect(card.read()).toBe(crlf('before', '', 'after'));
  });
  it('renaming a project keeps every line ending', async () => {
    const card = openCard(crlf('- [ ] Plan #TaskCard [project:: Old] ^tc-aaaaaa', '    first', 'after'), 0);
    await card.manager.updateObsidianTaskAttribute('project', { id: 'p', name: 'New' });
    expect(card.read()).toBe(crlf('- [ ] Plan #TaskCard [project:: New] ^tc-aaaaaa', '    first', 'after'));
  });
  it('a second edit finds the task again', async () => {
    const card = openCard(crlf('- [ ] Plan #TaskCard ^tc-aaaaaa', '    first', 'after'), 0);
    await card.manager.updateObsidianTaskAttribute('due', due);
    await card.manager.updateObsidianTaskAttribute('description', 'second');
    await card.manager.updateObsidianTaskAttribute('due', null);
    expect(card.read()).toBe(crlf('- [ ] Plan #TaskCard ^tc-aaaaaa', '    second', 'after'));
  });
});

describe('emoji tasks, first card edit', () => {
  it.each(['📅', '📆', '🗓', '🗓\uFE0F'])('reads %s as the due date, as Tasks does', (sign) => {
    const { task } = openCard(`- [ ] Pay rent #TaskCard 🔁 every week ${sign} 2027-01-09`, 0);
    expect([task.content, task.due?.date, task.recurrence]).toEqual(['Pay rent', '2027-01-09', 'every week']);
  });
  const edited = async (line: string, key = 'duration', value: unknown = { hours: 0, minutes: 45 }) => {
    const card = openCard(line, 0);
    await card.manager.updateObsidianTaskAttribute(key, value);
    return card.read();
  };
  it('keeps low priority', async () => {
    expect(await edited('- [ ] Plan #TaskCard 🔽 📅 2026-12-20 ^tc-aaaaaa')).toContain('[priority:: low]');
  });
  it('keeps lowest priority', async () => {
    expect(await edited('- [ ] Plan #TaskCard ⏬ ^tc-aaaaaa')).toContain('[priority:: lowest]');
  });
  it('keeps "when done"', async () => {
    expect(await edited('- [ ] Plan #TaskCard 🔁 every day when done ^tc-aaaaaa')).toContain('every day when done');
  });
  it('keeps text after the repeat rule', async () => {
    expect(await edited('- [ ] Plan #TaskCard 🔁 every week Call Mei ^tc-aaaaaa')).toContain('Call Mei');
  });
  it('keeps a tag after the repeat rule', async () => {
    expect(await edited('- [ ] Plan #TaskCard 🔁 every week #home ^tc-aaaaaa')).toContain('#home');
  });
  it('keeps a second date of the same kind', async () => {
    expect(await edited('- [ ] Plan #TaskCard 📅 2026-12-20 📅 2026-12-21 ^tc-aaaaaa')).toContain('2026-12-21');
  });
  it('keeps an emoji date beside a field of the same kind', async () => {
    expect(await edited('- [ ] Plan #TaskCard [due:: 2026-12-20] 📅 2026-12-21 ^tc-aaaaaa')).toContain('2026-12-21');
  });
  it('keeps the completion date with completion dates off', async () => {
    const off = makeNoteHarness({ writeCompletionDate: false });
    const card = off.openCard('- [x] Plan #TaskCard ✅ 2026-12-02 ^tc-aaaaaa', 0);
    await card.manager.updateObsidianTaskAttribute('duration', { hours: 0, minutes: 45 });
    expect(card.read()).toContain('2026-12-02');
  });
  it('keeps a completion date on an open task', async () => {
    expect(await edited('- [ ] Plan #TaskCard ✅ 2026-12-02 ^tc-aaaaaa')).toContain('2026-12-02');
  });
  it('reads an emoji date beside an empty field', async () => {
    expect(await edited('- [ ] Plan #TaskCard [due::] 📅 2026-12-21 ^tc-aaaaaa')).toContain('[due:: 2026-12-21]');
  });
  it('still writes the plain case as fields only', async () => {
    expect(await edited('- [ ] Plan #TaskCard 🔺 🔁 every week on Monday 📅 2026-12-21 ^tc-aaaaaa')).toBe(
      '- [ ] Plan #TaskCard [priority:: highest] [due:: 2026-12-21] [duration:: 45m] [repeat:: every week on Monday] ^tc-aaaaaa');
  });
  it('a priority set on the card replaces a low one', async () => {
    const line = await edited('- [ ] Plan #TaskCard 🔽 ^tc-aaaaaa', 'priority', 2);
    expect(line).toBe('- [ ] Plan #TaskCard [priority:: high] ^tc-aaaaaa');
  });
  it('a repeat rule set on the card replaces "when done"', async () => {
    const line = await edited('- [ ] Plan #TaskCard 🔁 every day when done ^tc-aaaaaa', 'recurrence', 'every month');
    expect(line).toBe('- [ ] Plan #TaskCard [repeat:: every month] ^tc-aaaaaa');
  });
});

describe('deleting a task inside a quote or callout', () => {
  it('keeps the callout in one piece', async () => {
    const card = openCard(note('> [!todo] Callout', '> - [ ] Plan #TaskCard ^tc-aaaaaa', '>     - [ ] sub', '> more text', 'after'), 1);
    await card.manager.deleteTask();
    expect(card.read()).toBe(note('> [!todo] Callout', '>', '> more text', 'after'));
  });
  it('keeps both marks of a quote in a quote', async () => {
    const card = openCard(note('> [!note]', '> > - [ ] Plan #TaskCard ^tc-aaaaaa', '> > more'), 1);
    await card.manager.deleteTask();
    expect(card.read()).toBe(note('> [!note]', '> >', '> > more'));
  });
});

describe.each(['ar', 'fa', 'hi', 'bn'])('Obsidian in a language with its own digits (%s)', (language) => {
  beforeEach(() => { moment.locale(language); });
  afterEach(() => { moment.locale('en'); });
  it('ticking a task writes a date other plugins can read', async () => {
    const card = openCard('- [ ] Plan #TaskCard ^tc-aaaaaa', 0);
    await card.manager.updateObsidianTaskAttribute('completed', true);
    expect(card.read()).toMatch(/^- \[x\] Plan #TaskCard \[completion:: \d{4}-\d{2}-\d{2}\] \^tc-aaaaaa$/);
  });
  it('the next task of a repeating one gets readable dates', async () => {
    const card = openCard('- [ ] Plan #TaskCard [due:: 2027-01-04] [scheduled:: 2027-01-02] [repeat:: every week] ^tc-aaaaaa', 0);
    await card.manager.updateObsidianTaskAttribute('completed', true);
    expect(card.read().split('\n')[1]).toMatch(/\[due:: 2027-01-11\] \[scheduled:: 2027-01-09\]/);
  });
});
