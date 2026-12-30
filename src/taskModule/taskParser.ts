import { logger } from '../utils/log';
import { findV1HiddenSpan } from './legacyNotation';
import { escapeRegExp, extractTags } from '../utils/regexUtils';
import { kebabToCamel } from '../utils/stringCaseConverter';
import { toArray, toBoolean } from '../utils/typeConversion';
import { ScheduleDate, Duration, ObsidianTask } from './task';
import { Project, ProjectModule } from './project';
import { parseRecurrenceRule } from './recurrence';
import { SettingStore } from '../settings';
import { DescriptionParser } from './description';
import { parseDurationMinutes } from '../utils/duration';
import { paletteColorForName } from '../utils/colorPalette';
import {
  KnownFieldKey,
  extractBlockId,
  extractEmojiFields,
  extractInlineFields,
  findInlineFieldSpans,
  KNOWN_FIELD_KEYS,
  isV2TaskId,
  parseIsoScheduleValue,
  priorityWordToNumber
} from './fieldSyntax';
import { parseScheduleInput } from './temporal';
import { activeSpan, captureSourceLineState, endsInTasksText } from './taskLinePatch';
import { parseTaskLine, countTaskDescriptionLines } from '../utils/taskLine';
import { protectMarkdownSyntax } from '../utils/markdownSyntax';

/** Shape of the legacy v1 hidden-span JSON metadata; every field is optional and unvalidated. */
interface LegacyTaskAttributes {
  id?: string;
  priority?: ObsidianTask['priority'];
  description?: string;
  order?: ObsidianTask['order'];
  project?: ObsidianTask['project'];
  sectionID?: ObsidianTask['sectionID'];
  labels?: string[];
  parent?: ObsidianTask['parent'];
  children?: ObsidianTask['children'];
  schedule?: ObsidianTask['schedule'];
  due?: ObsidianTask['due'];
  duration?: ObsidianTask['duration'];
  recurrence?: ObsidianTask['recurrence'];
  metadata?: ObsidianTask['metadata'];
}



export class TaskParser {
  indicatorTag: string;
  markdownStartingNotation: string;
  markdownEndingNotation: string;
  projectModule: ProjectModule;
  descriptionParser: DescriptionParser

  constructor(
    settingsStore: typeof SettingStore,
    projectModule: ProjectModule
  ) {
    // Subscribe to the settings store
    settingsStore.subscribe((settings) => {
      this.indicatorTag = settings.parsingSettings.indicatorTag;
      this.markdownStartingNotation =
        settings.parsingSettings.markdownStartingNotation;
      this.markdownEndingNotation =
        settings.parsingSettings.markdownEndingNotation;
    });
    this.projectModule = projectModule;
  }

  // New method to parse labels from task content
  parseLabelsFromContent(taskEl: Element): string[] {
    const tags = taskEl.querySelectorAll("a.tag");
    const labels: string[] = [];
    tags.forEach((tagElement) => {
      const tagContent = tagElement.textContent || "";
      if (tagContent) labels.push(tagContent);
    });
    return labels;
  }

  selectHiddenSpans(taskEl: HTMLElement): HTMLElement[] {
    // Get all span elements
    const allSpans = taskEl.querySelectorAll('span');

    // Filter those that have 'display:none' in their style attribute
    const hiddenSpans = Array.from(allSpans).filter(span => {
      const style = span.getAttribute('style');
      return style && style.replace(/\s/g, '').includes('display:none');
    });

    return hiddenSpans;
  }
  
  parseTaskEl(taskEl: HTMLElement): ObsidianTask {
    const parseAttributes = (): LegacyTaskAttributes | null => {
      try {
        const hiddenSpans = this.selectHiddenSpans(taskEl);
        if (hiddenSpans.length === 0) { return null; }
        const spanElement = hiddenSpans[0];
        if (spanElement) {
          return JSON.parse(spanElement.textContent || '{}') as LegacyTaskAttributes;
        }
        return null;
      } catch (e) {
        console.warn(`Failed to parse attributes: ${String(e)}`);
        return null;
      }
    };

    // logger.debug(`Parsing task element: ${taskEl.outerHTML}`);
  
    const task = new ObsidianTask();
    const attributes = parseAttributes();
    if (attributes === null) { return task; }

    task.id = attributes.id || '';
    task.priority = attributes.priority || 4;
    task.description = (attributes.description || '') + (DescriptionParser.parseDescriptionFromTaskEl(taskEl) || '');
    task.order = attributes.order || 0;
    task.project = attributes.project || null;
    task.sectionID = attributes.sectionID || '';
    task.labels = attributes.labels || [];
    task.parent = attributes.parent || null;
    task.children = attributes.children || [];
    task.schedule = attributes.schedule || null;
    task.due = attributes.due || null;
    task.duration = attributes.duration || null;
    task.recurrence = attributes.recurrence || null;
    task.metadata = attributes.metadata || {};
  
    // Get labels from content
    let labelsFromContent = this.parseLabelsFromContent(taskEl);
    
    // Conditional label setting
    if (attributes.labels && attributes.labels.length > 0) {
      task.labels = [...task.labels, ...labelsFromContent];
    } else {
      task.labels = labelsFromContent;
    }

    // Remove duplicate labels and remove indicator tag from labels
    task.labels = Array.from(new Set(task.labels)).filter(
      (label) => label !== `#${this.indicatorTag}`
    );
  
    // Make sure each label starts with exactly one "#"
    task.labels = task.labels.map((label) => {
      // Remove all leading '#' characters
      const cleanedLabel = label.replace(/^#+/, '');
      // Add a single '#' at the beginning
      return '#' + cleanedLabel;
    });
  
    // Isolate the task content excluding tags
    // Get reference to the input checkbox element
    const checkboxElement = taskEl.querySelector('input.task-list-item-checkbox');
  
    if (checkboxElement) {
      let currentNode: Node | null = checkboxElement;
      let content = '';
  
      // Traverse through next siblings to accumulate text content
      while ((currentNode = currentNode.nextSibling) !== null) {
        if (currentNode.nodeType === 3) { // Node.TEXT_NODE
          content += currentNode.textContent?.trim() + ' ';
        }
        if (currentNode.nodeType === 1 && (currentNode as Element).tagName === 'A') { // Node.ELEMENT_NODE
          break;
        }
      }
  
      task.content = content.trim();
    }
  
    // querySelector types this as Element; the generic keeps `.checked`
    // reachable without an assertion the linter then reads as redundant.
    const checkbox = taskEl.querySelector<HTMLInputElement>(
      '.task-list-item-checkbox'
    );
    task.completed = checkbox?.checked || false;
  
    return task;
  }

  parseTaskMarkdown(taskMarkdown: string, noticeFunc: (msg: string) => void = null): ObsidianTask {
    const task: ObsidianTask = new ObsidianTask();
    const sourceMarkdown = taskMarkdown;
    const sourcePrefix = parseTaskLine(taskMarkdown);
    if (sourcePrefix) {
      task.metadata.sourceTaskPrefix = sourcePrefix.prefix;
      task.metadata.sourceTaskStatus = sourcePrefix.status;
      task.metadata.sourceTaskCompleted = /^[xX]$/.test(sourcePrefix.status);
    }
    task.metadata.sourceMarkdown = sourceMarkdown;
    const errors: string[] = [];
  
    const tryParseAttribute = <T>(
      attributeName: string,
      parseFunc: (val: string) => T | null,
      value: string,
      type: string
    ): T | null => {
      try {
        let parsedValue: unknown = parseFunc(value);
        if (parsedValue === null) {
          throw new Error(`Failed to parse ${attributeName}: ${value}`);
        }

        // Type specific parsing if needed
        switch (type) {
          case 'array':
            parsedValue = toArray(parsedValue as string);
            break;
          case 'boolean':
            parsedValue = toBoolean(parsedValue as string);
            break;
          case 'string':
            break;
          case 'other':
            break;
          default:
            parsedValue = JSON.parse(parsedValue as string);
            break;
        }
        return parsedValue as T | null;
      } catch (e) {
        errors.push(`${attributeName} attribute error: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }
    };

    // Utility function to convert leading tabs in a line to spaces
    const convertLeadingTabsToSpaces = (line: string): string => {
        let result = "";
        let index = 0;
    
        while (index < line.length) {
            if (line[index] === '\t') {
                result += "    "; // Replace tab with 4 spaces
            } else if (line[index] === ' ') {
                result += line[index];
            } else {
                // Once we encounter a non-space, non-tab character, break
                break;
            }
            index++;
        }
        
        // Append the remainder of the line
        result += line.slice(index);
        return result;
    };

    // Utility function to check if all lines start with a space
    const allLinesStartWithSpace = (lines: string[]): boolean => {
      // blank separator lines carry no indentation and must not stop the dedent
      return lines.some(line => line.trim()) && lines.every(line => !line.trim() || line.startsWith(" "));
    };

    // Utility function to remove the leading space from all lines
    const removeLeadingSpace = (lines: string[]): string[] => {
      return lines.map(line => line.startsWith(" ") ? line.slice(1) : line);
    };

    if (taskMarkdown.includes('\n')) {
      // process multi-line task - has description
      let lines = taskMarkdown.split('\n');
      let descLines = lines.slice(1).map(line => line.replace(/\r$/, ''));
      const quotePrefix = sourcePrefix?.prefix.match(/^[ \t]*(?:>[ \t]*)+/)?.[0];
      if (quotePrefix) {
        const quoteDepth = (quotePrefix.match(/>/g) ?? []).length;
        descLines = descLines.map(line => line.replace(new RegExp(`^[ \\t]*(?:>[ \\t]?){${quoteDepth}}`), ''));
      }
      // Convert tabs to spaces
      descLines = descLines.map(convertLeadingTabsToSpaces);

      // Iteratively remove indentation
      while (allLinesStartWithSpace(descLines)) {
        descLines = removeLeadingSpace(descLines);
      }
      // logger.debug(`Multi-line task: ${descLines.join('\n')}`);
      task.description = descLines.join('\n');
      task.metadata.sourceDescription = task.description;
      task.metadata.sourceDescriptionMarkdown = lines.slice(1).join('\n');
      taskMarkdown = lines[0]; // The first line
    }

    // v2 identity: a trailing block id is the task's durable id
    const { id: blockId, rest: lineWithoutId } = extractBlockId(taskMarkdown);
    if (blockId) {
      task.id = blockId;
      if (!isV2TaskId(blockId)) task.metadata.sourceBlockId = blockId;
    }
    taskMarkdown = lineWithoutId;

    // v2 attributes: Dataview inline fields ([key:: value] / (key:: value)),
    // with unknown keys preserved verbatim for round-tripping
    const fieldSourceLine = taskMarkdown;
    const inlineFields = extractInlineFields(taskMarkdown);
    taskMarkdown = inlineFields.rest;

    // Tasks-plugin emoji dialect (📅 ⏳ 🔁 🔺 …); explicit fields win over it.
    // 🔁 only consumes its trailing text when that text is a valid rule.
    const emojiFields = extractEmojiFields(
      taskMarkdown,
      parseRecurrenceRule,
      new Set(KNOWN_FIELD_KEYS.filter((key) => inlineFields.known[key]?.trim()))
    );
    taskMarkdown = emojiFields.rest;

    const foreignFields = [...inlineFields.foreign, ...emojiFields.foreign];
    if (foreignFields.length > 0) {
      task.metadata.foreignFields = foreignFields;
    }

    // Splitting the content and the attributes
    const attributeRegexText = `${escapeRegExp(this.markdownStartingNotation)}(.*?)${escapeRegExp(this.markdownEndingNotation)}`;
    const attributesPattern = new RegExp(attributeRegexText, 'g');
    const protectedSource = protectMarkdownSyntax(taskMarkdown, {
      legacyNotation: { start: this.markdownStartingNotation, end: this.markdownEndingNotation }
    });
    const matches = [...protectedSource.text.matchAll(attributesPattern)]
      .map(match => [protectedSource.restore(match[0]), protectedSource.restore(match[1])]);
    const withoutAttributes = protectedSource.restore(protectedSource.text.replace(attributesPattern, ' '));
    const contentWithLabels = (parseTaskLine(withoutAttributes)?.body ?? withoutAttributes).trim();
    task.completed = sourcePrefix ? /^[xX]$/.test(sourcePrefix.status) : false;

    // Extracting labels from the content line
    const [contentLabels, remainingContent] = extractTags(contentWithLabels);
    task.content = remainingContent;
    task.labels = contentLabels.filter((label) => label.toLowerCase() !== `#${this.indicatorTag}`.toLowerCase());

    if (emojiFields.priority !== null) {
      task.priority = emojiFields.priority;
    }

    // Parsing attributes
    let parsedAttributeNames: string[] = [];

    for (const match of matches) {
      const attributeString = match[1];
      const attributeName = kebabToCamel(
        attributeString.substring(0, attributeString.indexOf(':')).trim()
      );
      
      // Check if this attribute has already been parsed
      if (parsedAttributeNames.includes(attributeName)) {
        logger.warn(`Duplicate attribute ignored: ${attributeName}`);
        continue;
      }

      const attributeValue = attributeString
        .substring(attributeString.indexOf(':') + 1)
        .trim();

      // Explicitly assert the type of the key
      const taskKey = attributeName as keyof ObsidianTask;

      if (!(taskKey in task)) {
        logger.warn(`Unknown attribute: ${attributeName}`);
        continue;
      }

      switch (attributeName) {
        case 'schedule':
          task.schedule = tryParseAttribute('schedule', (val) => this.parseSchedule(val, true), attributeValue, 'other');
          break;
        case 'due':
          task.due = tryParseAttribute('due', (val) => this.parseSchedule(val, true), attributeValue, 'other');
          break;
        case 'duration':
          task.duration = tryParseAttribute('duration', (val) => this.parseDuration(val), attributeValue, 'other');
          break;
        case 'recurrence':
          task.recurrence = tryParseAttribute('recurrence', (val) => this.parseRecurrence(val), attributeValue, 'string');
          break;
        case 'project':
          task.project = tryParseAttribute('project', (val) => this.parseProject(val), attributeValue, 'string');
          break;
        case 'metadata':
          task.metadata = tryParseAttribute('metadata', (val) => JSON.parse(val) as ObsidianTask['metadata'], attributeValue, 'other');
          break;
        default: {
          const taskKey = attributeName as keyof ObsidianTask;
          if (taskKey in task) {
            const type = typeof task[taskKey];
            (task as unknown as Record<string, unknown>)[taskKey] = tryParseAttribute<string>(attributeName, (val) => val, attributeValue, type);
            if (task[taskKey] !== null) {
              parsedAttributeNames.push(taskKey);
            }
          }
          break;
        }
      }
    }

    // Set after the loop: a legacy `metadata` attribute replaces task.metadata.
    if (matches.length > 0 && task.metadata) task.metadata.parsedLegacyNotation = true;

    // Emoji-derived values first, canonical fields last so they win
    this.applyKnownFields(task, emojiFields.known, errors);
    const unusableKeys = new Set<KnownFieldKey>();
    this.applyKnownFields(task, inlineFields.known, errors, unusableKeys);

    // A field-style line is later patched in place, an emoji line only when it
    // is ticked; legacy lines keep the canonical writer until their first edit.
    const emojiFree =
      Object.keys(emojiFields.known).length === 0 &&
      emojiFields.priority === null &&
      emojiFields.foreign.length === 0;
    if (matches.length === 0) {
      task.metadata.sourceLineState = captureSourceLineState(task);
      if (!emojiFree) task.metadata.sourceLineState.emoji = 'values';
      else if (endsInTasksText(sourceMarkdown.split('\n', 1)[0])) task.metadata.sourceLineState.emoji = 'text';
    }
    if ((matches.length > 0 || !emojiFree) && unusableKeys.size > 0) {
      // The canonical writer cannot represent an empty or unparseable known
      // field, so carry it as a verbatim foreign field instead of dropping it.
      const spans = findInlineFieldSpans(fieldSourceLine);
      const keptKnown = new Set(
        KNOWN_FIELD_KEYS.filter((key) => unusableKeys.has(key)).map((key) => activeSpan(spans, key))
      );
      const emojiForeign = emojiFields.foreign;
      task.metadata.foreignFields = [
        ...spans
          .filter((span) => (span.canonicalKey === null) || keptKnown.has(span))
          .map((span) => span.raw),
        ...emojiForeign
      ];
    }

    if (noticeFunc && errors.length > 0) {
      for (const error of errors) {
        noticeFunc(error);
      }
    }

    return task;
  }

  /** Apply canonical `key → raw value` pairs (from inline fields or emoji). */
  private applyKnownFields(
    task: ObsidianTask,
    known: Partial<Record<KnownFieldKey, string>>,
    errors: string[],
    unusable?: Set<KnownFieldKey>
  ): void {
    const applyOrReport = <V>(
      key: string,
      rawValue: string,
      value: V | null | undefined,
      assign: (v: V) => void
    ) => {
      if (value === null || value === undefined) {
        unusable?.add(key as KnownFieldKey);
        errors.push(`${key} attribute error: failed to parse "${rawValue}"`);
      } else {
        assign(value);
      }
    };

    for (const [key, rawValue] of Object.entries(known)) {
      // an empty value means "absent", not an error
      if (rawValue === undefined) continue;
      if (rawValue.trim() === '') {
        unusable?.add(key as KnownFieldKey);
        continue;
      }
      switch (key as KnownFieldKey) {
        case 'priority':
          applyOrReport(key, rawValue, priorityWordToNumber(rawValue), (v) => (task.priority = v));
          break;
        case 'due':
          applyOrReport(
            key,
            rawValue,
            parseIsoScheduleValue(rawValue) ?? this.parseSchedule(rawValue, true),
            (v) => (task.due = v)
          );
          break;
        case 'scheduled':
          applyOrReport(
            key,
            rawValue,
            parseIsoScheduleValue(rawValue) ?? this.parseSchedule(rawValue, true),
            (v) => (task.schedule = v)
          );
          break;
        case 'duration':
          applyOrReport(key, rawValue, this.parseDuration(rawValue), (v) => (task.duration = v));
          break;
        case 'repeat':
          applyOrReport(key, rawValue, this.parseRecurrence(rawValue), (v) => {
            task.recurrence = v;
            if (v !== rawValue.trim()) task.metadata.sourceRecurrence = { rule: v, text: rawValue.trim() };
          });
          break;
        case 'project':
          // Unknown names are preserved (id-less) so the field survives a
          // rewrite, with a name-derived color so the card's dot still shows
          task.project =
            this.parseProject(rawValue) ??
            { id: '', name: rawValue, color: paletteColorForName(rawValue) };
          break;
        case 'completion':
          if (/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
            task.completionDate = rawValue;
          } else {
            unusable?.add('completion');
          }
          break;
      }
    }
  }

  /**
   * Parse a task in any dialect TaskCard reads: v2 fields / Tasks emoji /
   * legacy `%%*` notation (all handled by parseTaskMarkdown), or the legacy
   * v1 hidden-span format.
   */
  parseAnyTaskMarkdown(
    taskMarkdown: string,
    noticeFunc: (msg: string) => void = null
  ): ObsidianTask {
    const firstLine = taskMarkdown.split('\n', 1)[0];
    if (findV1HiddenSpan(firstLine)) {
      return this.parseFormattedTaskMarkdown(taskMarkdown);
    }
    return this.parseTaskMarkdown(taskMarkdown, noticeFunc);
  }

  parseAnyTaskFromFileLines(lines: string[]): ObsidianTask {
    const descriptionLineNumber = this.determineDescriptionLineNumber(lines);
    const taskMarkdown = lines.slice(0, descriptionLineNumber + 1).join('\n');
    return this.parseAnyTaskMarkdown(taskMarkdown);
  }

  parseFormattedTaskMarkdown(taskMarkdown: string): ObsidianTask {
    const task: ObsidianTask = new ObsidianTask();
    const sourceMarkdown = taskMarkdown;
    const sourcePrefix = parseTaskLine(taskMarkdown);

    // Utility function to convert leading tabs in a line to spaces
    const convertLeadingTabsToSpaces = (line: string): string => {
      let result = "";
      let index = 0;
  
      while (index < line.length) {
          if (line[index] === '\t') {
              result += "    "; // Replace tab with 4 spaces
          } else if (line[index] === ' ') {
              result += line[index];
          } else {
              // Once we encounter a non-space, non-tab character, break
              break;
          }
          index++;
      }
      
      // Append the remainder of the line
      result += line.slice(index);
      return result;
    };

    // Utility function to check if all lines start with a space
    const allLinesStartWithSpace = (lines: string[]): boolean => {
      // blank separator lines carry no indentation and must not stop the dedent
      return lines.some(line => line.trim()) && lines.every(line => !line.trim() || line.startsWith(" "));
    };

    // Utility function to remove the leading space from all lines
    const removeLeadingSpace = (lines: string[]): string[] => {
      return lines.map(line => line.startsWith(" ") ? line.slice(1) : line);
    };

    if (taskMarkdown.includes('\n')) {
      // process multi-line task - has description
      let lines = taskMarkdown.split('\n');
      let descLines = lines.slice(1).map(line => line.replace(/\r$/, ''));
      // Convert tabs to spaces
      descLines = descLines.map(convertLeadingTabsToSpaces);

      // Iteratively remove indentation
      while (allLinesStartWithSpace(descLines)) {
        descLines = removeLeadingSpace(descLines);
      }
      // logger.debug(`Multi-line task: ${descLines.join('\n')}`);
      task.description = descLines.join('\n');
      taskMarkdown = lines[0]; // The first line
    }
    
    // Global regex to capture task part, content, labels, and metadata
    const regex = /(.+?)\s*<span(?: class="[^"]+")? style="display:none">({.+})<\/span>/;
    const match = (sourcePrefix?.body ?? taskMarkdown).match(regex);
    
    if (!match || !match[1] || !match[2]) {
      logger.warn(`Failed to parse task: ${taskMarkdown}`);
      return task;
    }
  
    // Extracting completion status
    task.completed = sourcePrefix ? /^[xX]$/.test(sourcePrefix.status) : false;
  
    // Extracting content
    task.content = match[1].trim();

    const contentWithLabels = match[1].trim();
  
    // Extracting labels from the content line
    const [contentLabels, remainingContent] = extractTags(contentWithLabels);
    task.content = remainingContent;
    task.labels = contentLabels.filter((label) => label.toLowerCase() !== `#${this.indicatorTag}`.toLowerCase());
  
    // Helper function to parse JSON attributes
    function parseJSONAttribute<T>(attributeValue: T | undefined, attributeName: string, fallbackValue: T | null): T | null {
      try {
        return attributeValue !== undefined ? attributeValue : fallbackValue;
      } catch (e) {
        logger.warn(`Failed to parse ${attributeName} attribute: ${e instanceof Error ? e.message : String(e)}`);
        return fallbackValue;
      }
    }
  
    // Extracting and parsing the JSON attributes
    const metadata = JSON.parse(match[2]) as LegacyTaskAttributes | null;
    if (!metadata) {
      logger.warn(`Failed to parse metadata: ${match[3]}`);
      return task;
    }

    // For string attributes
    task.id = parseJSONAttribute(metadata['id'], 'id', '');
    task.description += parseJSONAttribute(metadata['description'], 'description', '').replace(/\\n/g, '\n');
    task.sectionID = parseJSONAttribute(metadata['sectionID'], 'sectionID', '');

    // For attributes that require JSON parsing
    task.priority = parseJSONAttribute(metadata['priority'], 'priority', 4);
    task.order = parseJSONAttribute(metadata['order'], 'order', 0);
    task.project = parseJSONAttribute(metadata['project'], 'project', null);
    task.schedule = parseJSONAttribute(metadata['schedule'], 'schedule', null);
    task.due = parseJSONAttribute(metadata['due'], 'due', null);
    task.duration = parseJSONAttribute(metadata['duration'], 'duration', null);
    task.recurrence = parseJSONAttribute(metadata['recurrence'], 'recurrence', null);
    task.metadata = parseJSONAttribute(metadata['metadata'], 'metadata', {});
    task.metadata.sourceMarkdown = sourceMarkdown;
    task.metadata.parsedLegacyNotation = true;
    if (sourcePrefix) {
      task.metadata.sourceTaskPrefix = sourcePrefix.prefix;
      task.metadata.sourceTaskStatus = sourcePrefix.status;
      task.metadata.sourceTaskCompleted = /^[xX]$/.test(sourcePrefix.status);
    }

    // Optional attributes
    task.parent = parseJSONAttribute(metadata['parent'], 'parent', null); // Or a default parent
    task.children = parseJSONAttribute(metadata['children'], 'children', []); // Assuming children are in JSON array format
    
    return task;
  }

  parseFormattedTaskFromFileLines(lines: string[]): ObsidianTask {
    const descriptionLineNumber = this.determineDescriptionLineNumber(lines);
    const taskMarkdown = lines.slice(0, descriptionLineNumber + 1).join('\n');
    return this.parseFormattedTaskMarkdown(taskMarkdown);
  }

  /**
   * Determine the number of lines of the description of a task within a document.
   * 
   * @param {string[]} lines - An array of strings, each representing a line in the document.
   * @returns {number} - The number of lines of the description of the task. Returns 0 if the line is not a task or has no description.
   * 
   * The function follows this logic:
   * 1. Check if the first line is a task. A task starts with "<space>*- [<any one char>] ...".
   * 2. If it's not a task, return 0.
   * 3. If it is a task, find its indentation level.
   * 4. Iterate through the following lines to find the description.
   * 5. A line is considered a description if:
   *    a. It is not purely space or an empty line.
   *    b. It is not a task that has the same or less indentation than the original task line.
   * 6. The function stops iterating when it encounters a line that is not a description and returns the number of lines iterated.
   */
  determineDescriptionLineNumber(lines: string[]): number {
    return countTaskDescriptionLines(lines);
  }


  /** `stored`: the text comes from a note, not from someone typing it now. */
  parseSchedule(scheduleString: string, stored = false): ScheduleDate | null {
    return parseScheduleInput(scheduleString, stored);
  }

  parseDuration(durationString: string): Duration | null {
    const durationInMinutes = parseDurationMinutes(durationString);
    if (durationInMinutes === null) return null;
    // Convert the difference to hours and minutes
    const hours = Math.floor(durationInMinutes / 60);
    const minutes = durationInMinutes % 60;

    return {
      hours: hours,
      minutes: minutes
    };
  }
  

  parseRecurrence(recurrenceString: string): string | null {
    return parseRecurrenceRule(recurrenceString);
  }

  parseProject(projectString: string): Project | null {
    const project = this.projectModule.getProjectByName(projectString);
    if (!project) {
      return null;
    }
    return project;
  }
}
