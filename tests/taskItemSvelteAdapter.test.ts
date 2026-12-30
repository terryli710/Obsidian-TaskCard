/** @jest-environment jsdom */
jest.mock('../src/ui/TaskItem.svelte', () => ({
  __esModule: true,
  default: class {
    card: HTMLElement;
    constructor({ target, anchor }: { target: HTMLElement; anchor: HTMLElement }) {
      this.card = document.createElement('li');
      this.card.className = 'obsidian-taskcard';
      target.insertBefore(this.card, anchor);
    }
    $destroy() { this.card.remove(); }
  }
}), { virtual: true });

import { TaskItemSvelteAdapter } from '../src/renderer/taskItemSvelteAdapter';

function adapterFor(item: HTMLElement) {
  return new TaskItemSvelteAdapter({ taskItemEl: item } as any, {} as any);
}

test('a list is marked while it holds cards', () => {
  document.body.innerHTML = '<ul><li></li><li></li></ul><ul><li></li></ul>';
  const [list, other] = document.querySelectorAll('ul');
  const [first, second] = list.querySelectorAll('li');
  const adapters = [adapterFor(first), adapterFor(second)];

  adapters.forEach(adapter => adapter.onload());
  expect(list.classList.contains('has-taskcards')).toBe(true);
  expect(other.classList.contains('has-taskcards')).toBe(false);

  adapters[0].onunload();
  expect(list.classList.contains('has-taskcards')).toBe(true);
  adapters[1].onunload();
  expect(list.classList.contains('has-taskcards')).toBe(false);
});

test('unloading after the item left its list does not throw', () => {
  document.body.innerHTML = '<ul><li></li></ul>';
  const item = document.querySelector('li')!;
  const adapter = adapterFor(item);
  adapter.onload();
  item.remove();
  expect(() => adapter.onunload()).not.toThrow();
});

// The Tasks plugin renders each task item anew and puts its copy, with all
// classes, in the item's place, often after the card is already there.
describe('beside a plugin that replaces the task items', () => {
  const replaceLikeTasks = (item: HTMLElement) => {
    const copy = document.createElement('li');
    copy.className = `${item.className} plugin-tasks-list-item`;
    item.replaceWith(copy);
    return copy;
  };
  const mounted = () => {
    document.body.innerHTML = '<ul><li></li></ul>';
    const list = document.querySelector('ul')!;
    const item = list.querySelector('li')!;
    const adapter = new TaskItemSvelteAdapter({ taskItemEl: item, taskMetadata: { sectionEl: list } } as any, {} as any);
    adapter.onload();
    return { list, adapter, copy: replaceLikeTasks(item) };
  };

  test('Obsidian still sees the card as part of the page', () => {
    const { list, adapter } = mounted();
    expect(adapter.containerEl.isConnected).toBe(true);
    expect(list.querySelectorAll('li.obsidian-taskcard')).toHaveLength(1);
  });

  test('the task is visible again once its card is gone', () => {
    const { list, adapter, copy } = mounted();
    expect(copy.classList.contains('obsidian-taskcard-source-hidden')).toBe(true);
    adapter.onunload();
    expect(list.querySelector('li.obsidian-taskcard')).toBeNull();
    expect(copy.classList.contains('obsidian-taskcard-source-hidden')).toBe(false);
    expect(list.classList.contains('has-taskcards')).toBe(false);
  });
});
