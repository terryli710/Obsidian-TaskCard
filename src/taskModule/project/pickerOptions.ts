import { paletteColorForName } from '../../utils/colorPalette';
import { extractInlineFields, formatInlineField } from '../fieldSyntax';
import type { Project } from './index';

export interface PickerOptionsInput {
  /** the task's current project, listed first */
  current: Project | null;
  /** projects registered in settings, in settings order */
  registered: Project[];
  /** project names found on TaskCard tasks in the vault (the task index) */
  markdownNames: Iterable<unknown>;
  /** what the user has typed into the picker */
  query?: string;
}

export interface PickerOptions {
  options: Project[];
  /** a name the picker offers to create, or null when the query names an existing project */
  createName: string | null;
}

/**
 * A name the task line can hold: one line, and its project field reads back
 * as exactly this name (a few bracket/parenthesis mixes cannot be written).
 */
export function isValidProjectName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return false;
  return extractInlineFields(formatInlineField('project', trimmed)).known.project === trimmed;
}

const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/**
 * The project picker's rows: the current project first, then the registered
 * projects, then projects that exist only on Markdown tasks (an inline
 * `[project:: Friends]` nobody added in settings). A Markdown-only project
 * gets the same id-less shape and name-derived color the parser gives it, so
 * choosing it writes the same field the task would carry anyway.
 *
 * With a query, rows are filtered by a case-insensitive substring match, and
 * a typed name that matches no project (case-insensitively) is offered for
 * creation.
 */
export function buildPickerOptions({
  current,
  registered,
  markdownNames,
  query = ''
}: PickerOptionsInput): PickerOptions {
  const options: Project[] = [];
  const seen = new Set<string>();
  const add = (project: Project) => {
    if (!project?.name || seen.has(project.name)) return;
    seen.add(project.name);
    options.push(project);
  };

  if (current) add(current);
  for (const project of registered ?? []) add(project);

  const extra = new Set<string>();
  for (const value of markdownNames ?? []) {
    if (typeof value !== 'string') continue;
    const name = value.trim();
    if (name && !seen.has(name)) extra.add(name);
  }
  [...extra]
    .sort((a, b) => a.localeCompare(b))
    .forEach((name) => add({ id: '', name, color: paletteColorForName(name) }));

  const needle = query.trim();
  if (!needle) return { options, createName: null };

  const lowered = needle.toLocaleLowerCase();
  const filtered = options.filter((p) => p.name.toLocaleLowerCase().includes(lowered));
  const exists = options.some((p) => sameName(p.name, needle));
  return {
    options: filtered,
    createName: !exists && isValidProjectName(needle) ? needle : null
  };
}
