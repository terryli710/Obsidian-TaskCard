/** @jest-environment jsdom */

/**
 * Covers two code-review fixes on the quick-add modal:
 *  - planBlockInsertion / appendBlock: where a quick-added task line lands
 *    (never spliced mid-line, and never inside another block).
 *  - chip removal: clicking a chip's ✕ must strip the token's source text
 *    from the input (not just the chip), collapse doubled whitespace, and
 *    re-render the highlight/chip/preview trio.
 *
 * Uses jsdom (docblock above) so the obsidian mock's DOM prototype helpers
 * (createEl/createDiv/addClass/...) are installed on real HTMLElements and
 * `.click()` dispatches a real event, matching tests/components' pattern.
 */
import { writable } from 'svelte/store';
import { App, MarkdownView, WorkspaceLeaf } from 'obsidian';
import { QuickAddTaskModal } from '../src/modal/quickAddTaskModal';
import { appendBlock, planBlockInsertion } from '../src/editor/insertion';
import { TaskFormatter } from '../src/taskModule/taskFormatter';

const TASK = '- [ ] Review PR #TaskCard';

describe('planBlockInsertion', () => {
  it('puts the task on a line of its own, whatever the cursor column', () => {
    expect(planBlockInsertion(['Hello world'], 0, TASK))
      .toEqual({ insertFrom: { line: 0, ch: 11 }, insertText: `\n${TASK}`, line: 1 });
  });

  it('fills an empty line in place, without prepending a blank line', () => {
    expect(planBlockInsertion(['a', '', 'b', ''], 3, TASK))
      .toEqual({ insertFrom: { line: 3, ch: 0 }, insertText: TASK, line: 3 });
  });

  it('keeps the subtasks of the task under the cursor', () => {
    expect(planBlockInsertion(['- [ ] a', '\t- [ ] b', '- [ ] c'], 0, TASK))
      .toEqual({ insertFrom: { line: 1, ch: 8 }, insertText: `\n${TASK}`, line: 2 });
  });
});

describe('appendBlock (a note that is not open)', () => {
  it.each([
    ['', `${TASK}\n`],
    ['text', `text\n${TASK}\n`],
    ['text\n\n\n', `text\n${TASK}\n`],
    ['hard break  \n', `hard break  \n${TASK}\n`],
    ['one\r\ntwo\r\n', `one\r\ntwo\r\n${TASK}\r\n`]
  ])('%j', (before, after) => {
    expect(appendBlock(before, TASK)).toBe(after);
  });
});

function makePluginStub() {
  const settingsStore = writable({
    parsingSettings: {
      indicatorTag: 'TaskCard',
      markdownSuffix: ' .',
      writeCompletionDate: true
    },
    displaySettings: { defaultMode: 'single-line' },
    userMetadata: { projects: [] }
  });

  return {
    settings: {
      parsingSettings: { indicatorTag: 'TaskCard' },
      userMetadata: { projects: [] }
    },
    taskFormatter: new TaskFormatter(settingsStore as any),
    quickAddLastTargetPath: null as string | null
  };
}

describe('QuickAddTaskModal', () => {
  beforeAll(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-09T10:00:00'));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  it('removing a chip strips the token text from the input, collapses whitespace, and re-parses the preview', () => {
    const app = new App();
    const plugin = makePluginStub();
    const modal = new QuickAddTaskModal(app as any, plugin as any) as any;
    modal.open();

    modal.inputEl.value = 'Review PR tomorrow 3pm #code';
    modal.inputEl.dispatchEvent(new Event('input'));
    expect(modal.input).toBe('Review PR tomorrow 3pm #code');

    const chips: HTMLElement[] = Array.from(modal.chipsEl.children);
    const dueChip = chips.find((chip) => chip.classList.contains('taskcard-quick-add-token-due'));
    expect(dueChip).toBeDefined();
    const removeButton = dueChip!.querySelector(
      '.taskcard-quick-add-chip-remove'
    ) as HTMLElement;
    expect(removeButton).not.toBeNull();

    removeButton.click();

    // Token text removed, not just the chip; doubled whitespace collapsed.
    expect(modal.input).toBe('Review PR #code');
    expect(modal.inputEl.value).toBe('Review PR #code');

    // Re-parsed: the due chip is gone and the preview line reflects the new input.
    const remainingChips: HTMLElement[] = Array.from(modal.chipsEl.children);
    expect(
      remainingChips.some((chip) => chip.classList.contains('taskcard-quick-add-token-due'))
    ).toBe(false);
    expect(modal.previewEl.textContent).toBe('- [ ] Review PR #code #TaskCard');
  });

  it('preview line omits the block id (id is minted on submit, not on preview)', () => {
    const app = new App();
    const plugin = makePluginStub();
    const modal = new QuickAddTaskModal(app as any, plugin as any) as any;
    modal.open();

    modal.inputEl.value = 'Review PR #code';
    modal.inputEl.dispatchEvent(new Event('input'));

    expect(modal.previewEl.textContent).toBe('- [ ] Review PR #code #TaskCard');
    expect(modal.previewEl.textContent).not.toMatch(/\^tc-/);
  });

  it('inserting into an active editor with a mid-line cursor lands the task on its own new line', async () => {
    const app = new App();
    const plugin = makePluginStub();
    const target = (app.vault as any).__setFile('note.md', 'Hello world');

    const editorLines = ['Hello world'];
    const fakeEditor = {
      getCursor: jest.fn(() => ({ line: 0, ch: 5 })),
      getValue: () => editorLines.join('\n'),
      replaceRange: jest.fn((text: string, from: { line: number; ch: number }) => {
        const existing = editorLines[from.line] ?? '';
        const before = existing.slice(0, from.ch);
        const after = existing.slice(from.ch);
        const inserted = (before + text + after).split('\n');
        editorLines.splice(from.line, 1, ...inserted);
      }),
      setCursor: jest.fn()
    };

    const leaf: any = new (WorkspaceLeaf as any)();
    const view: any = new (MarkdownView as any)();
    view.file = target;
    view.editor = fakeEditor;
    view.getMode = () => 'source';
    leaf.view = view;
    (app.workspace as any).activeLeaf = leaf;
    (app.workspace as any).getActiveFile = () => target;

    const modal = new QuickAddTaskModal(app as any, plugin as any) as any;
    modal.open();
    modal.inputEl.value = 'Review PR #code';
    modal.inputEl.dispatchEvent(new Event('input'));

    await modal.submit();

    // The original sentence must survive untouched, on its own line, with
    // the task appended as a new line rather than spliced mid-sentence.
    expect(editorLines).toHaveLength(2);
    expect(editorLines[0]).toBe('Hello world');
    expect(editorLines[1]).toMatch(/^- \[ \] Review PR #code #TaskCard \^tc-[a-z0-9]{6}$/);
    expect(fakeEditor.setCursor).toHaveBeenCalledWith({ line: 1, ch: editorLines[1].length });
  });

  it('appends to the current note in Reading view without editing its stale hidden buffer', async () => {
    const app = new App();
    const plugin = makePluginStub();
    const currentSource = '# Current note\n\nSaved card edits.\n';
    const target = (app.vault as any).__setFile('note.md', currentSource);
    let hiddenBuffer = 'Outdated note before the card edits';
    const view: any = new (MarkdownView as any)();
    view.file = target;
    view.getMode = () => 'preview';
    view.editor = {
      getCursor: () => ({ line: 0, ch: 0 }),
      getLine: () => hiddenBuffer,
      replaceRange: (text: string) => { hiddenBuffer += text; },
      setCursor: () => {}
    };
    const leaf: any = new (WorkspaceLeaf as any)();
    leaf.view = view;
    (app.workspace as any).activeLeaf = leaf;
    (app.workspace as any).getActiveFile = () => target;
    const modal = new QuickAddTaskModal(app as any, plugin as any) as any;
    modal.open();
    modal.inputEl.value = 'Added from preview #code';
    modal.inputEl.dispatchEvent(new Event('input'));
    await modal.submit();
    expect((app.vault as any).__getContent('note.md')).toMatch(
      /^# Current note\n\nSaved card edits\.\n- \[ \] Added from preview #code #TaskCard \^tc-[a-z0-9]{6}\n$/
    );
    expect(hiddenBuffer).toBe('Outdated note before the card edits');
  });
});
