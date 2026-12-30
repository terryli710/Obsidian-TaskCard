/** A tick keeps a line of the Tasks plugin in the Tasks plugin's emoji format, byte for byte. */
import { makeNoteHarness } from './__helpers__/noteHarness';
import { completeRecurringTaskInFile } from '../src/taskModule/recurrence';

const TODAY = '2026-12-30';
beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(new Date(2026, 11, 30, 10, 0)); });
afterEach(() => { jest.useRealTimers(); });

const { openCard } = makeNoteHarness();
const ID = / \^tc-[a-z0-9]{6}/g;
/** `line` as one task of a note, ticked (and unticked); minted ids are left out of the result. */
async function tick(line: string, times = 1, card = openCard(`Text 📅 2027-01-01\n\n${line}\n\n- [ ] Next ⏫ #TaskCard\n`, 2)) {
  for (let count = 0; count < times; count++) {
    await card.manager.updateObsidianTaskAttribute('completed', !card.manager.obsidianTask.completed);
  }
  const note = card.read();
  expect(note.startsWith('Text 📅 2027-01-01\n\n')).toBe(true);
  expect(note.endsWith('\n\n- [ ] Next ⏫ #TaskCard\n')).toBe(true);
  return note.slice('Text 📅 2027-01-01\n\n'.length, -'\n\n- [ ] Next ⏫ #TaskCard\n'.length).replace(ID, '');
}

// every signifier of the Tasks documentation, with the spellings Tasks also reads
const FIELDS = [
  '📅 2027-01-09', '📆 2027-01-09', '🗓 2027-01-09', '🗓\uFE0F 2027-01-09', '📅\uFE0F 2027-01-09', '📅2027-01-09',
  '⏳ 2027-01-08', '⌛ 2027-01-08', '🛫 2027-01-07', '➕ 2026-12-01', '❌ 2026-12-11',
  '🔺', '⏫', '🔼', '🔽', '⏬', '⏬\uFE0F', '🆔 abc123', '⛔ abc123', '⛔ abc123,def456', '🏁 delete', '🏁 keep',
  '🆔 abc123 📅 2027-01-09', '⛔ abc123,def456 📅 2027-01-09',
  '🏁 delete 📅 2027-01-09', '🏁 keep 📅 2027-01-09',
  '🆔 abc123 ⛔ def456 🔺 🏁 keep ➕ 2026-12-01 🛫 2027-01-02 ⏳ 2027-01-04 📅 2027-01-06'
];
const TITLES = ['Pay the rent', 'Miete überweisen', '交房租'];

describe.each(TITLES)('ticking an emoji task: %s', (title) => {
  it.each(FIELDS)('%s', async (fields) => {
    const line = `- [ ] ${title} #TaskCard ${fields}`;
    expect(await tick(line)).toBe(`- [x] ${title} #TaskCard ${fields} ✅ ${TODAY}`);
    expect(await tick(line, 2)).toBe(line);
    expect(await tick(line, 3)).toBe(`- [x] ${title} #TaskCard ${fields} ✅ ${TODAY}`);
  });

  it.each([
    ['🔁 every week 📅 2027-01-09', '🔁 every week 📅 2027-01-16'],
    ['🔁\uFE0F every week 🛫 2027-01-07 📅 2027-01-09', '🔁\uFE0F every week 🛫 2027-01-07 📅 2027-01-16'],
    ['🔁 every day when done 📅 2026-12-30', '🔁 every day when done 📅 2026-12-31'],
    ['🔁 every month on the 1st ⏫ 📅 2027-01-01', '🔁 every month on the 1st ⏫ 📅 2027-02-01'],
    ['📅 2027-01-06 🔁 every 2 weeks on Monday ⏳ 2027-01-04', '📅 2027-01-20 🔁 every 2 weeks on Monday ⏳ 2027-01-18'],
    ['🔽 🔁 every week', '🔽 🔁 every week ⏳ 2027-01-06']
  ])('repeating: %s', async (fields, next) => {
    expect(await tick(`- [ ] ${title} #TaskCard ${fields}`))
      .toBe(`- [x] ${title} #TaskCard ${fields} ✅ ${TODAY}\n- [ ] ${title} #TaskCard ${next}`);
  });
});

describe('the rest of the line stays as written', () => {
  it.each([
    ['- [ ] #TaskCard 📅 2027-01-09 ⏫ tag first', `- [x] #TaskCard 📅 2027-01-09 ⏫ tag first ✅ ${TODAY}`],
    ['* [ ] Two  spaces 🥛 #home  ⏫  📅 2027-01-09 #TaskCard', `* [x] Two  spaces 🥛 #home  ⏫  📅 2027-01-09 #TaskCard ✅ ${TODAY}`],
    ['> - [ ] Quote #TaskCard 📅 2027-01-09', `> - [x] Quote #TaskCard 📅 2027-01-09 ✅ ${TODAY}`],
    ['- [ ] Own id #TaskCard 📅 2027-01-09 ^own1', `- [x] Own id #TaskCard 📅 2027-01-09 ✅ ${TODAY} ^own1`],
    ['- [/] Half #TaskCard 🔼', `- [x] Half #TaskCard 🔼 ✅ ${TODAY}`],
    ['- [ ] In code `✅ 2027-01-01` #TaskCard 📅 2027-01-09', `- [x] In code \`✅ 2027-01-01\` #TaskCard 📅 2027-01-09 ✅ ${TODAY}`],
    ['- [ ] Done before #TaskCard ✅ 2026-12-21 📅 2027-01-09', `- [x] Done before #TaskCard ✅ ${TODAY} 📅 2027-01-09`],
    ['- [ ] Twice #TaskCard 📅 2027-01-09 📅 2027-02-09', `- [x] Twice #TaskCard 📅 2027-01-09 📅 2027-02-09 ✅ ${TODAY}`],
    // two formats on one line: the completion date follows the one at the end
    ['- [ ] Mixed #TaskCard [project:: Home] ⏫ 📅 2027-01-09', `- [x] Mixed #TaskCard [project:: Home] ⏫ 📅 2027-01-09 ✅ ${TODAY}`],
    ['- [ ] Mixed #TaskCard ⏫ [due:: 2027-01-09]', `- [x] Mixed #TaskCard ⏫ [due:: 2027-01-09] [completion:: ${TODAY}]`],
    ['- [ ] Mixed #TaskCard 🔁 every week [due:: 2027-01-09]',
      `- [x] Mixed #TaskCard 🔁 every week [due:: 2027-01-09] [completion:: ${TODAY}]\n- [ ] Mixed #TaskCard 🔁 every week [due:: 2027-01-16]`]
  ])('%s', async (line, ticked) => {
    expect(await tick(line)).toBe(ticked);
  });

  it('an emoji that is only decoration does not make it a Tasks line', async () => {
    expect(await tick('- [ ] ⛔ Stop smoking #TaskCard')).toBe(`- [x] ⛔ Stop smoking #TaskCard [completion:: ${TODAY}]`);
    expect(await tick('- [ ] Buy the 🔁 emoji stickers #TaskCard')).toBe(`- [x] Buy the 🔁 emoji stickers #TaskCard [completion:: ${TODAY}]`);
  });

  it('unticking takes out the completion date and nothing else', async () => {
    expect(await tick('- [x] Done #TaskCard ⏫ ✅ 2026-12-21 📅 2026-12-20')).toBe('- [ ] Done #TaskCard ⏫ 📅 2026-12-20');
  });

  it('a done repeating task keeps its rule and can be opened again', async () => {
    expect(await tick('- [ ] Rent #TaskCard 🔁 every week 📅 2027-01-09', 2))
      .toBe('- [ ] Rent #TaskCard 🔁 every week 📅 2027-01-09\n- [ ] Rent #TaskCard 🔁 every week 📅 2027-01-16');
  });

  it('a tick in a task list writes the next one in the same format', async () => {
    const card = openCard('- [ ] Rent #TaskCard 🔁 every week 📅 2027-01-09\n    - [x] one', 0);
    await completeRecurringTaskInFile((card.manager as any).plugin, card.task, 'Note.md', 0);
    expect(card.read().replace(ID, '')).toBe(
      '- [x] Rent #TaskCard 🔁 every week 📅 2027-01-09\n    - [x] one\n- [ ] Rent #TaskCard 🔁 every week 📅 2027-01-16\n    - [ ] one');
  });

  it('keeps Windows line endings', async () => {
    const card = openCard('- [ ] Rent #TaskCard 📅 2027-01-09\r\n    - [ ] one\r\nafter\r\n', 0);
    await card.manager.updateObsidianTaskAttribute('completed', true);
    expect(card.read().replace(ID, '')).toBe(`- [x] Rent #TaskCard 📅 2027-01-09 ✅ ${TODAY}\r\n    - [ ] one\r\nafter\r\n`);
  });

  it('ticking a subtask leaves the task line in its format', async () => {
    const card = openCard('- [ ] Rent #TaskCard ⏫ 📅 2027-01-09\n    - [ ] one\n    - [ ] two\nafter', 0);
    await card.manager.updateObsidianTaskAttribute('description', card.task.description.replace('[ ] two', '[x] two'));
    expect(card.read().replace(ID, '')).toBe('- [ ] Rent #TaskCard ⏫ 📅 2027-01-09\n    - [ ] one\n    - [x] two\nafter');
  });

  it('writes no completion date when the setting is off', async () => {
    const off = makeNoteHarness({ writeCompletionDate: false });
    const card = off.openCard('- [ ] Rent #TaskCard 📅 2027-01-09', 0);
    await card.manager.updateObsidianTaskAttribute('completed', true);
    expect(card.read().replace(ID, '')).toBe('- [x] Rent #TaskCard 📅 2027-01-09');
  });

  it('any other edit still writes fields', async () => {
    const card = openCard('- [ ] Rent #TaskCard ⏫ 📅 2027-01-09', 0);
    await card.manager.updateObsidianTaskAttribute('completed', true);
    await card.manager.updateObsidianTaskAttribute('priority', 1);
    expect(card.read().replace(ID, '')).toBe(`- [x] Rent #TaskCard [priority:: highest] [due:: 2027-01-09] [completion:: ${TODAY}]`);
  });
});
