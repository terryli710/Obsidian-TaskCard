/** @jest-environment jsdom */
/** Commands that write into the note under the cursor must not change what the lines around it belong to. */
jest.mock('../src/renderer/index', () => ({ TaskCardRenderManager: class {}, StaticTaskListRenderManager: class {} }));
jest.mock('../src/renderer/StaticTaskListRenderer', () => ({}));
import { App } from 'obsidian';
import TaskCardPlugin from '../src/index';
import { DefaultSettings, SettingStore } from '../src/settings';
import { fakeEditor } from './__helpers__/fakeEditor';

const note = (...lines: string[]) => lines.join('\n');

function run(command: string, content: string, line: number, ch?: number) {
  SettingStore.set(JSON.parse(JSON.stringify(DefaultSettings)));
  const plugin = new TaskCardPlugin(new App() as any, {} as any) as any;
  plugin.registerCommands();
  const editor = fakeEditor(content, { line, ch: ch ?? content.split('\n')[line].length });
  plugin.__commands.find((entry: any) => entry.id === command).editorCallback(editor);
  return { text: editor.getValue(), cursor: editor.getCursor(), focused: editor.focused() };
}

describe('Add task in a new line', () => {
  it('goes after the subtasks of the task under the cursor', () => {
    const { text, cursor } = run('add-task', note('- [ ] Parent', '    - [ ] child', '- [ ] Next'), 0);
    expect(text).toBe(note('- [ ] Parent', '    - [ ] child', '- [ ]  #TaskCard', '- [ ] Next'));
    expect(cursor).toEqual({ line: 2, ch: 6 });
  });
  it('does not cut a sentence in two', () => {
    expect(run('add-task', 'Hello world', 0, 5).text).toBe(note('Hello world', '- [ ]  #TaskCard'));
  });
  it('does not land inside a code block', () => {
    expect(run('add-task', note('```js', 'const a = 1;', 'const b = 2;', '```', '', 'after'), 1).text)
      .toBe(note('```js', 'const a = 1;', 'const b = 2;', '```', '- [ ]  #TaskCard', '', 'after'));
  });
  it('does not split a table', () => {
    expect(run('add-task', note('| a | b |', '| - | - |', '| 1 | 2 |', '| 3 | 4 |', '', 'after'), 2).text)
      .toBe(note('| a | b |', '| - | - |', '| 1 | 2 |', '| 3 | 4 |', '- [ ]  #TaskCard', '', 'after'));
  });
  it('takes the keyboard out of a table cell, so the next words go into the new task', () => {
    const { cursor, focused } = run('add-task', note('| a | b |', '| - | - |', '| 1 | 2 |', '', 'after'), 2);
    expect(cursor).toEqual({ line: 3, ch: 6 });
    expect(focused).toBe('note');
  });
  it('does not land inside the properties', () => {
    expect(run('add-task', note('---', 'tags: a', 'done: no', '---', '', 'text'), 1).text)
      .toBe(note('---', 'tags: a', 'done: no', '---', '- [ ]  #TaskCard', '', 'text'));
  });
});

describe('planned place of a new task', () => {
  const at = (content: string, line: number) => run('add-task', content, line).text;
  it('fills an empty line', () => {
    expect(at(note('# Title', '', 'text'), 1)).toBe(note('# Title', '- [ ]  #TaskCard', '', 'text'));
    expect(at(note('- [ ] a', ''), 1)).toBe(note('- [ ] a', '- [ ]  #TaskCard'));
  });
  it('keeps the paragraph below out of the new task', () => {
    expect(at(note('# Title', 'text'), 0)).toBe(note('# Title', '- [ ]  #TaskCard', '', 'text'));
  });
  it('does not adopt indented text further down', () => {
    expect(at(note('text', '', '    const a = 1;', '', 'after'), 0))
      .toBe(note('text', '', '    const a = 1;', '- [ ]  #TaskCard', '', 'after'));
  });
  it('goes after a callout, and after the whole task when the cursor is on a subtask', () => {
    expect(at(note('> [!note]', '> one', '> two', '', 'after'), 1)).toBe(note('> [!note]', '> one', '> two', '- [ ]  #TaskCard', '', 'after'));
    expect(at(note('- [ ] a', '\t- [ ] b', '\t- [ ] c', '- [ ] d'), 1)).toBe(note('- [ ] a', '\t- [ ] b', '\t- [ ] c', '- [ ]  #TaskCard', '- [ ] d'));
  });
  it('ends an HTML block first', () => {
    const { text, cursor } = run('add-task', note('<div>', 'x', '</div>', '', 'after'), 1);
    expect(text).toBe(note('<div>', 'x', '</div>', '', '- [ ]  #TaskCard', '', 'after'));
    expect(cursor).toEqual({ line: 4, ch: 6 });
  });
});

describe('Add query', () => {
  it('goes after the subtasks of the task under the cursor', () => {
    expect(run('add-query', note('- [ ] Parent', '    - [ ] child', '', 'after'), 0).text)
      .toBe(note('- [ ] Parent', '    - [ ] child', '```taskcard', '```', '', 'after'));
  });
  it('does not cut a sentence in two', () => {
    expect(run('add-query', 'Hello world', 0, 5).text).toBe(note('Hello world', '```taskcard', '```'));
  });
});

describe('Append indicator tag', () => {
  it('writes the tag before a block id, which only works at the end of the line', () => {
    expect(run('append-indicator-tag', '- [ ] Call Mei ^abc123', 0).text).toBe('- [ ] Call Mei #TaskCard ^abc123');
  });
  it('does not add a second tag', () => {
    expect(run('append-indicator-tag', '- [ ] Call Mei #TaskCard', 0).text).toBe('- [ ] Call Mei #TaskCard');
  });
  it('appends to a plain line', () => {
    expect(run('append-indicator-tag', '- [ ] Call Mei', 0).text).toBe('- [ ] Call Mei #TaskCard');
  });
  it('does not take a tag in code for the real one', () => {
    expect(run('append-indicator-tag', '- [ ] Explain `#TaskCard`', 0).text).toBe('- [ ] Explain `#TaskCard` #TaskCard');
  });
});

describe('Add indicator tags to selected tasks', () => {
  it('tags each task once, before its block id, and leaves subtasks alone', () => {
    const { text } = run('add-indicator-tag', note('- [ ] one ^abc123', '    - [ ] sub', '- [ ] two #TaskCard', '- [ ] three'), 0);
    expect(text).toBe(note('- [ ] one #TaskCard ^abc123', '    - [ ] sub', '- [ ] two #TaskCard', '- [ ] three #TaskCard'));
  });
});
