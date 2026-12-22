import { Menu } from 'obsidian';
import { fillCardMenu, fillPriorityMenu } from '../src/ui/taskCardMenus';
import { ObsidianTask } from '../src/taskModule/task';
import type { Priority } from '../src/taskModule/task';
import { priorityNumberToWord } from '../src/taskModule/fieldSyntax';

const actions = () => ({ collapse: jest.fn(), remove: jest.fn(), deleteTask: jest.fn() });
const entries = (menu: any) => menu.__items.map((item: any) => item.__title);

// The menu said "1. High" and wrote `highest`, "3. Low" and wrote `medium`.
test('the priority menu names each level as the note writes it and marks the current one', () => {
  const menu = new Menu() as any;
  const chosen: Priority[] = [];
  fillPriorityMenu(menu, 2, (priority) => chosen.push(priority));
  menu.__items.forEach((item: any) => item.__onClick());
  expect(entries(menu).slice(0, 3).map((title: string) => title.toLowerCase()))
    .toEqual(chosen.slice(0, 3).map(priorityNumberToWord));
  expect(entries(menu)[3]).toBe('Low');
  expect(menu.__items.map((item: any) => item.__checked)).toEqual([false, true, false, false]);
});

test('the card menu holds the card actions; phones also get the parts to remove', () => {
  const task = new ObsidianTask({ content: 'Plan', due: { isRecurring: false, date: '2026-12-20', string: '' }, labels: ['#a'] } as any);
  const desktop = new Menu() as any;
  fillCardMenu(desktop, task, false, actions());
  expect(entries(desktop)).toEqual(['Collapse card', 'Delete task']);
  expect(desktop.__items.map((item: any) => item.__warning)).toEqual([false, true]);

  const phone = new Menu() as any;
  const calls = actions();
  fillCardMenu(phone, task, true, calls);
  expect(entries(phone)).toEqual(['Collapse card', 'Remove due date', 'Remove all labels', 'Delete task']);
  phone.__items[1].__onClick();
  expect(calls.remove).toHaveBeenCalledWith('due');
  expect(calls.deleteTask).not.toHaveBeenCalled();
});
