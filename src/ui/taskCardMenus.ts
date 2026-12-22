import type { Menu } from 'obsidian';
import type { ObsidianTask, Priority } from '../taskModule/task';

/** The priority scale as the note writes it (docs/format-spec.md), in the
 * colours of the card's checkbox. Every place that offers a priority reads it. */
export const PRIORITY_OPTIONS: ReadonlyArray<{ value: Priority; label: string; color: string }> = [
  { value: 1, label: 'Highest', color: 'var(--color-red)' },
  { value: 2, label: 'High', color: 'var(--color-yellow)' },
  { value: 3, label: 'Medium', color: 'var(--color-cyan)' },
  { value: 4, label: 'Low', color: 'var(--text-muted)' }
];

export function fillPriorityMenu(menu: Menu, current: Priority, choose: (priority: Priority) => void): void {
  for (const { value, label } of PRIORITY_OPTIONS) {
    menu.addItem((item) => item.setTitle(label).setIcon('flag').setChecked(value === current).onClick(() => choose(value)));
  }
}

export type CardAttribute =
  'description' | 'schedule' | 'due' | 'recurrence' | 'duration' | 'labels' | 'project';

const REMOVABLE: ReadonlyArray<{
  attribute: CardAttribute; title: string; icon: string; selector?: string; has: (task: ObsidianTask) => boolean;
}> = [
  { attribute: 'description', title: 'Remove description', icon: 'text', selector: '.task-card-description', has: (task) => task.hasDescription() },
  { attribute: 'schedule', title: 'Remove scheduled date', icon: 'calendar-clock', selector: '.task-card-schedule-container', has: (task) => task.hasSchedule() },
  { attribute: 'due', title: 'Remove due date', icon: 'calendar-x', selector: '.task-card-due-container', has: (task) => task.hasDue() },
  { attribute: 'recurrence', title: 'Remove repeat', icon: 'repeat', selector: '.task-card-recurrence-container', has: (task) => task.hasRecurrence() },
  { attribute: 'duration', title: 'Remove duration', icon: 'hourglass', selector: '.task-card-duration-container', has: (task) => task.hasDuration() },
  // a single label has its own menu (Labels.svelte)
  { attribute: 'labels', title: 'Remove all labels', icon: 'tag', has: (task) => task.hasAnyLabels() },
  { attribute: 'project', title: 'Remove project', icon: 'folder', selector: '.task-card-project', has: (task) => task.hasProject() }
];

/** Right-click on one part of an open card: remove that part. False when
 * `target` is no such part. */
export function fillPartMenu(
  menu: Menu, task: ObsidianTask, target: Element, remove: (attribute: CardAttribute) => void
): boolean {
  const part = REMOVABLE.find(({ selector, has }) => selector && target.closest(selector) && has(task));
  if (!part) return false;
  menu.addItem((item) => item.setTitle(part.title).setIcon('trash').onClick(() => remove(part.attribute)));
  return true;
}

/** Text fields, links and images keep the app's own menu. */
export function keepsNativeMenu(target: Element): boolean {
  return target.closest('textarea, input:not([type=checkbox]), a, img') !== null;
}

/** The menu of the card itself. Parts are removed by a right-click on the part;
 * `listParts` lists them here too, for phones, where there is no right-click. */
export function fillCardMenu(menu: Menu, task: ObsidianTask, listParts: boolean, actions: {
  collapse: (event: MouseEvent | KeyboardEvent) => void;
  remove: (attribute: CardAttribute) => void;
  deleteTask: () => void;
}): void {
  menu.addItem((item) => item.setTitle('Collapse card').setIcon('chevrons-down-up').onClick(actions.collapse));
  const present = listParts ? REMOVABLE.filter(({ has }) => has(task)) : [];
  if (present.length > 0) menu.addSeparator();
  for (const { attribute, title, icon } of present) {
    menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(() => actions.remove(attribute)));
  }
  menu.addSeparator();
  menu.addItem((item) => item.setTitle('Delete task').setIcon('trash').setWarning(true).onClick(actions.deleteTask));
}
