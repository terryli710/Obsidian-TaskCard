import { v4 as uuidv4 } from 'uuid';
import { Project } from './project';
import { TaskDisplayParams } from '../renderer/postProcessor';
import type { SyncMappings } from '../api/syncTypes';
import type { SourceLineState } from './taskLinePatch';

// Shape checks only (no calendar validation). Plain guards instead of a
// runtime-types library keep about 32 KB out of main.js.
export const DateOnly = {
  guard: (value: unknown): value is string =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
};
export const TimeOnly = {
  guard: (value: unknown): value is string =>
    typeof value === 'string' && /^\d{2}:\d{2}$/.test(value)
};

export type ScheduleDate = {
  isRecurring: boolean;
  date: string;
  time?: string | null;
  string?: string;
  timezone?: string | null;
};

export type Duration = {
  hours: number;
  minutes: number;
}

export type SectionID = string;
export type Priority = 1 | 2 | 3 | 4;
export type Order = number;

export interface TaskProperties {
  id: string;
  content: string;
  priority: Priority;
  description: string;
  order: Order | null;
  project: Project | null;
  sectionID: SectionID | null;
  labels: string[];
  completed: boolean;

  parent?: TaskProperties | ObsidianTask | null;
  children: TaskProperties[] | ObsidianTask[];

  schedule?: ScheduleDate | null;
  due?: ScheduleDate | null;
  duration?: Duration | null;
  recurrence?: string | null;
  /** YYYY-MM-DD stamp written as `[completion:: ...]` when completed via TaskCard */
  completionDate?: string | null;
  metadata?: {
    taskDisplayParams?: TaskDisplayParams | null;
    syncMappings?: SyncMappings;
    /** raw `[key:: value]` strings TaskCard doesn't understand, preserved on rewrite */
    foreignFields?: string[];
    /** Source identity/concurrency and Markdown presentation, never written as fields. */
    sourceMarkdown?: string;
    /** parsed field state of the source line, used to patch it in place */
    sourceLineState?: SourceLineState;
    /** set on the next instance of a repeating task until it is written */
    isNextInstance?: boolean;
    /** the repeat rule as written, when its normalized form reads differently */
    sourceRecurrence?: { rule: string; text: string };
    sourceTaskPrefix?: string;
    sourceBlockId?: string;
    sourceTaskStatus?: string;
    sourceTaskCompleted?: boolean;
    sourceDescription?: string;
    sourceDescriptionMarkdown?: string;
    /** the parse consumed legacy v1 notation (hidden span or `%%*`); never written */
    parsedLegacyNotation?: boolean;
    [key: string]: unknown;
  };
}

export class ObsidianTask implements TaskProperties {
  public id: string;
  public content: string;
  public priority: Priority | null;
  public description: string;
  public order: Order | null;
  public project: Project | null;
  public sectionID: SectionID | null;
  public labels: string[];
  public completed: boolean;

  public parent?: TaskProperties | ObsidianTask | null;
  public children: TaskProperties[] | ObsidianTask[];

  public schedule?: ScheduleDate | null;
  public due?: ScheduleDate | null;
  public duration?: Duration | null;
  public recurrence?: string | null;
  public completionDate?: string | null;

  public metadata?: {
    taskDisplayParams?: TaskDisplayParams | null;
    syncMappings?: SyncMappings | null;
    foreignFields?: string[];
    sourceMarkdown?: string;
    sourceLineState?: SourceLineState;
    /** set on the next instance of a repeating task until it is written */
    isNextInstance?: boolean;
    /** the repeat rule as written, when its normalized form reads differently */
    sourceRecurrence?: { rule: string; text: string };
    sourceTaskPrefix?: string;
    sourceBlockId?: string;
    sourceTaskStatus?: string;
    sourceTaskCompleted?: boolean;
    sourceDescription?: string;
    sourceDescriptionMarkdown?: string;
    /** the parse consumed legacy v1 notation (hidden span or `%%*`); never written */
    parsedLegacyNotation?: boolean;
    [key: string]: unknown;
  };

  constructor(props?: Partial<ObsidianTask>) {
    this.id = props?.id || uuidv4();
    this.content = props?.content || '';
    this.priority = props?.priority || 4;
    this.description = props?.description || '';
    this.order = props?.order || 0;
    this.project = props?.project || { id: '', name: '' };
    this.sectionID = props?.sectionID || '';
    this.labels = props?.labels || [];
    this.completed = props?.completed || false;
    this.parent = props?.parent || null;
    this.children = props?.children || [];
    this.schedule = props?.schedule || null;
    this.due = props?.due || null;
    this.duration = props?.duration || null;
    this.recurrence = props?.recurrence || null;
    this.completionDate = props?.completionDate || null;
    this.metadata = props?.metadata || {};
  }

  getCopy(): ObsidianTask {
    return new ObsidianTask({
      id: this.id,
      content: this.content,
      priority: this.priority,
      description: this.description,
      order: this.order,
      project: this.project,
      sectionID: this.sectionID,
      labels: this.labels,
      completed: this.completed,
      parent: this.parent,
      children: this.children,
      schedule: this.schedule,
      due: this.due,
      duration: this.duration,
      recurrence: this.recurrence,
      completionDate: this.completionDate,
      metadata: { ...this.metadata },
    });
  }

  hasDescription() {
    return this.description.length > 0;
  }

  hasProject() {
    return this.project !== null && this.project.name.length > 0;
  }

  hasAnyLabels() {
    return this.labels.length > 0;
  }

  isCompleted() {
    return this.completed;
  }

  hasParent(): boolean {
    return this.parent !== null;
  }

  hasChildren(): boolean {
    return this.children.length > 0;
  }

  hasSchedule(): boolean {
    if (!this.schedule) return false;
    // string is optional; fall back to the date when it's absent
    return !!(this.schedule.string?.trim() || this.schedule.date);
  }

  hasDue(): boolean {
    if (!this.due) return false;
    // string is optional; fall back to the date when it's absent
    return !!(this.due.string?.trim() || this.due.date);
  }

  hasDuration(): boolean {
    if (!this.duration) return false;
    // return if the duration string is not empty = hours and minutes all zero
    return this.duration.hours > 0 || this.duration.minutes > 0;
  }

  hasRecurrence(): boolean {
    return !!(this.recurrence && this.recurrence.trim());
  }

  setTaskDisplayParams(key: string, value: unknown): void {
    this.metadata.taskDisplayParams = {
      ...this.metadata.taskDisplayParams,
      [key]: value
    };
  }

  clearTaskDisplayParams(): void {
    this.metadata.taskDisplayParams = null;
  }

  toTaskProps(): TaskProperties {
    return this;
  }

}


export interface TextPosition {
  line: number;
  col: number;
}

export interface DocPosition {
  filePath: string,
  start: TextPosition,
  end: TextPosition,
}

/** Query index key: one entry per task line, so duplicate block ids coexist. */
export function taskIndexKey(task: { docPosition: DocPosition }): string {
  return `${task.docPosition.filePath}\u0000${task.docPosition.start.line}`;
}


export interface PositionedTaskProperties extends TaskProperties {
  docPosition: DocPosition;
}


export class PositionedObsidianTask extends ObsidianTask implements PositionedTaskProperties {
  public docPosition: DocPosition;

  constructor(props?: Partial<PositionedObsidianTask>) {
    super(props);
    this.docPosition = props?.docPosition || { filePath: '', start: { line: 0, col: 0 }, end: { line: 0, col: 0 } };
  }

  toPositionedTaskProps(): PositionedTaskProperties {
    return {
      ...this.toTaskProps(),
      docPosition: this.docPosition
    };
  }

  static fromObsidianTaskAndDocPosition(task: ObsidianTask, position: DocPosition): PositionedTaskProperties {
    return new PositionedObsidianTask({
      ...(task.toTaskProps() as Partial<PositionedObsidianTask>),
      docPosition: position
    });
  }

  toObsidianTask(): ObsidianTask {
    const { docPosition, ...taskProps } = this.toPositionedTaskProps();
    return new ObsidianTask(taskProps);
  }

  toDocPosition(): DocPosition {
    return this.docPosition;
  }
}
