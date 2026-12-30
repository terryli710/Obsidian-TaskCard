import { readFileSync } from 'fs';
import { join } from 'path';

// The community directory counts these in styles.css and rates the plugin by
// the total. styles.css explains how to outrank a theme without !important.
const css = readFileSync(join(__dirname, '..', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('every !important answers a known !important in Obsidian or in a theme', () => {
  const rules = css.split('}').filter(rule => rule.includes('!important'))
    .map(rule => rule.split('{')[0].trim().split('\n')[0]);
  expect(rules).toEqual([
    '.task-card-add-attribute-popover .task-card-add-attribute-row,',
    "li.obsidian-taskcard[data-task='x'] :is(.task-card-schedule-container, .task-card-due-container, .task-card-duration-container, .task-card-recurrence-container):not(.is-editing),",
    '.obsidian-taskcard-live',
    'body .is-flashing',
    "li.obsidian-taskcard input[type='checkbox'].task-list-item-checkbox,",
    '.task-card-description li'
  ]);
  expect(css.match(/!important/g)).toHaveLength(7);
});

test('no :has(), which makes the page restyle broadly on every change', () => {
  expect(css).not.toContain(':has(');
});
