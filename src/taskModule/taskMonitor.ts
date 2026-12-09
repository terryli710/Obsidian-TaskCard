import { App, MarkdownView, TFile, Vault } from 'obsidian';
import TaskCardPlugin from '..';
import { Notice } from 'obsidian';
import { logger } from '../utils/log';
import { indicatorTagPattern, isTagStart } from '../utils/regexUtils';
import { protectMarkdownSyntax } from '../utils/markdownSyntax';
import { markdownSourceContext } from '../utils/markdownSourceContext';
import { countTaskDescriptionLines } from '../utils/taskLine';
import { Project } from './project';
import { SettingStore } from '../settings';
import { ObsidianTask } from './task';
import { UnsafeTaskLineEdit } from './taskLinePatch';
import type { SyncMappings } from '../api/syncTypes';


interface TaskDetail {
  taskMarkdown: string;
  startLine: number;
  endLine: number;
}

export class TaskMonitor {
  plugin: TaskCardPlugin;
  app: App;

  defaultProject: Project;

  constructor(plugin: TaskCardPlugin, app: App, settingsStore: typeof SettingStore) {
    this.plugin = plugin;
    this.app = app;

    settingsStore.subscribe((settings) => {
      this.defaultProject = settings.userMetadata.defaultProject;
    })
  }

  // HANDLERS

  /** Shown in reading view: only legacy v1 lines are converted; nothing else is written. */
  layoutChangeHandler() {
    const file = this.app.workspace.getActiveFile();
    if (!file) return;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return;
    const mode = view.getMode();
    if (mode !== 'preview') return;
    window.setTimeout(() => {
      this.monitorFileToFormatTasks(file).catch((err) =>
        logger.error(`Failed to format tasks in ${file.path}: ${err}`)
      );
    }, 2);
  }

  // MONITORS
  // These two rewrite every markdown file in the vault. The per-file calls are
  // awaited rather than fired off together: unawaited, a large vault issues
  // thousands of concurrent reads/modifies and any failure becomes an
  // unhandled rejection. Sequential is slower but bounded and reportable.
  async monitorVaultToChangeIndicatorTags(vault: Vault, newIndicatorTag: string, oldIndicatorTag: string) {
    // iterate over all markdown files in the vault
    for (const file of vault.getMarkdownFiles()) {
      await this.changeIndicatorTagsForFile(file, newIndicatorTag, oldIndicatorTag);
    }
  }

  async monitorVaultToChangeProjects(vault: Vault, newProject: Project, oldProject: Project) {
    // iterate over all markdown files in the vault
    for (const file of vault.getMarkdownFiles()) {
      await this.changeProjectForFile(file, newProject, oldProject);
    }
  }

  /**
   * Reading-view pass (docs/format-spec.md): converts legacy v1 notations
   * (`%%*` / hidden span) to the visible field format, moving their sync
   * mappings to the plugin data store under the new block id. This is the only
   * thing it does: opening or reading a note never writes just because a
   * TaskCard line lacks an id. Id-less v2 lines, plain `- [ ] text #TaskCard`
   * lines and Tasks-emoji lines are left byte-identical; an id is minted on
   * the first real write (card edit, quick add, recurrence, calendar pull).
   * Only the task line itself is rewritten - description lines stay exactly
   * where they are.
   */
  async monitorFileToFormatTasks(file: TFile) {
    const lines = await this.getLinesFromFile(file);
    if (!lines) return;
    const updatedLines = [...lines];
    const taskDetails = this.detectTasksFromLines(lines);
    if (taskDetails.length === 0) return;
    for (const taskDetail of taskDetails) {
      // A description inside the legacy notation cannot go on the task line
      // and the pass never inserts lines, so converting would delete it. Leave
      // such lines as they are (cards still read them); the migration command
      // converts them with the description written below the task.
      if (this.legacyDescription(lines[taskDetail.startLine])) continue;
      const task = this.parseTaskWithLines(taskDetail.taskMarkdown.split('\n'));
      // only write when the parse really consumed legacy notation
      if (!task?.metadata?.parsedLegacyNotation) continue;
      // legacy span tasks were already registered externally in v1: no createTask
      updatedLines[taskDetail.startLine] =
        this.plugin.taskFormatter.taskToLine(task);
      await this.plugin.storeSyncMappings(task.id, task.metadata.syncMappings);
    }
    await this.replaceTaskLines(file, updatedLines, lines);
  }

  /**
   * One-time migration (command): convert every legacy v1 task line in the
   * vault to the v2 field format. Returns the number of migrated tasks.
   */
  async migrateLegacyTasksInVault(vault: Vault): Promise<number> {
    let migratedCount = 0;
    let skippedWithDescription = 0;
    for (const file of vault.getMarkdownFiles()) {
      const lines = await this.getLinesFromFile(file);
      if (!lines) continue;
      let fileChanged = false;
      // storeSyncMappings is a read-modify-write of the plugin's data.json, so
      // it cannot be fired off from inside the (synchronous) map callback:
      // concurrent writers each start from the same snapshot and the last one
      // to land silently drops the others' mappings. Collect, then persist
      // sequentially once the file's lines are known.
      const pendingMappings: { id: string; mappings: SyncMappings }[] = [];
      const context = markdownSourceContext(lines);
      const updatedLines = lines.map((line, index) => {
        if (!context.taskLines.has(index) || context.unsafeRewriteLines.has(index) ||
            !this.plugin.taskValidator.isTaskCardTaskMarkdown(context.maskedLines[index])) return line;
        if (!this.plugin.taskValidator.hasLegacyNotation(line)) return line;
        const task = this.plugin.taskParser.parseAnyTaskMarkdown(line);
        if (!task || task.content.length === 0) return line;
        // A description held in the legacy notation has no safe place to go:
        // inserted lines can merge with or detach existing subtasks. Keep the
        // line as it is (cards still read it) and report it.
        if (task.description.length > 0) {
          skippedWithDescription++;
          return line;
        }
        const newLine = this.plugin.taskFormatter.taskToLine(task);
        pendingMappings.push({ id: task.id, mappings: task.metadata.syncMappings });
        migratedCount++;
        fileChanged = true;
        return newLine;
      });
      for (const { id, mappings } of pendingMappings) {
        await this.plugin.storeSyncMappings(id, mappings);
      }
      if (fileChanged) {
        await this.updateFileWithNewLines(file, updatedLines, lines);
      }
    }
    if (skippedWithDescription > 0) {
      new Notice(
        `TaskCard: ${skippedWithDescription} legacy task${skippedWithDescription === 1 ? ' keeps its' : 's keep their'} description in the old format and ${skippedWithDescription === 1 ? 'was' : 'were'} left unchanged.`
      );
    }
    return migratedCount;
  }


  // HELPERS

  /** Description carried inside a line's legacy v1 notation ('' if none).
   * Parsing the task line alone, only legacy notation can supply one. */
  private legacyDescription(line: string): string {
    if (!this.plugin.taskValidator.hasLegacyNotation(line)) return '';
    return this.plugin.taskParser.parseAnyTaskMarkdown(line)?.description ?? '';
  }

  parseTaskWithLines(lines: string[]): ObsidianTask {

    function announceError(errorMsg: string): void {
      // Show a notice popup
      new Notice(errorMsg);
      // Log the error
      logger.error(errorMsg);
    }

    const taskMarkdown = lines.join('\n');
    if (this.plugin.taskValidator.isTaskCardTaskMarkdown(lines[0])) {
      const task = this.plugin.taskParser.parseAnyTaskMarkdown(taskMarkdown, announceError);
      // additional logic before adding the task: default project
      if (!task.project?.id && !task.project?.name && this.defaultProject?.id) {
        // logger.debug('No project found, using default project');
        task.project = this.defaultProject;
      }
      return task;
    } else {
      announceError('Failed to parse task: ' + taskMarkdown);
      return null;
    }

  }

  formatTaskWithLines(lines: string[]): string[] {
    const task = this.parseTaskWithLines(lines);
    if (!task) return [''];
    return this.plugin.taskFormatter.taskToMarkdown(task).split('\n');
  }

  /** TaskCard lines in legacy v1 notation: the only lines the reading-view pass touches. */
  // TaskCard-ness is judged on the masked line (literal contexts erased), but
  // legacy notation on the raw line: masking erases `%%* ... *%%` comments.
  private lineNeedsFormatting(maskedLine: string, rawLine: string): boolean {
    return (
      this.plugin.taskValidator.isTaskCardTaskMarkdown(maskedLine) &&
      this.plugin.taskValidator.hasLegacyNotation(rawLine)
    );
  }

  detectTasksFromLines(lines: string[]): TaskDetail[] {
    const taskDetails: TaskDetail[] = [];
    const context = markdownSourceContext(lines);
    let lineIndex = 0;

    for (const line of lines) {
      if (context.taskLines.has(lineIndex) && !context.unsafeRewriteLines.has(lineIndex) &&
          this.lineNeedsFormatting(context.maskedLines[lineIndex], line)) {
        // Count how many lines are in the description
        const descriptionLineCount = countTaskDescriptionLines(lines, lineIndex);

        // Create a string that includes the task and its descriptions
        const taskWithDescription = lines.slice(lineIndex, lineIndex + 1 + descriptionLineCount).join('\n');

        // Create an object with the task, start line, and end line, then add it to the array
        taskDetails.push({
          taskMarkdown: taskWithDescription,
          startLine: lineIndex,
          endLine: lineIndex + 1 + descriptionLineCount,
        });

      }
      lineIndex++;
    }

    return taskDetails;
  }


  async changeIndicatorTagsForFile(file: TFile, newIndicatorTag: string, oldIndicatorTag: string) {
    // iterate over all lines in the file, find formatted tasks
    const lines = await this.getLinesFromFile(file);
    if (!lines) return;
    const updatedLines: string[] = this.changeIndicatorTagsForLines(lines, newIndicatorTag, oldIndicatorTag);
    await this.updateFileWithNewLines(file, updatedLines, lines);
  }

  async changeProjectForFile(file: TFile, newProject: Project, oldProject: Project) {
    // iterate over all lines in the file, find formatted tasks
    const lines = await this.getLinesFromFile(file);
    if (!lines) return;
    const updatedLines: string[] = this.changeProjectForLines(lines, newProject, oldProject);
    await this.updateFileWithNewLines(file, updatedLines, lines);
  }

  changeIndicatorTagsForLines(lines: string[], newIndicatorTag: string, oldIndicatorTag: string): string[] {
    const context = markdownSourceContext(lines);
    return lines.map((line, index) => context.taskLines.has(index) &&
      this.plugin.taskValidator.isTaskCardTaskMarkdown(context.maskedLines[index], oldIndicatorTag)
      ? this.changeIndicatorTagForLine(line, newIndicatorTag, oldIndicatorTag, context.maskedLines[index]) : line);
  }

  changeProjectForLines(lines: string[], newProject: Project, oldProject: Project): string[] {
    const context = markdownSourceContext(lines);
    return lines.map((line, index) => context.taskLines.has(index) && !context.unsafeRewriteLines.has(index) &&
      this.plugin.taskValidator.isTaskCardTaskMarkdown(context.maskedLines[index])
      ? this.changeProjectForLine(line, newProject, oldProject) : line);
  }

  changeIndicatorTagForLine(line: string, newIndicatorTag: string, oldIndicatorTag: string, visibleLine = line) {
    if (this.plugin.taskValidator.isTaskCardTaskMarkdown(line, oldIndicatorTag)) {
      // Rename every real indicator prefix, preserving descendant suffixes
      // and literal tag examples inside code, links, and comments.
      const protectedSource = protectMarkdownSyntax(visibleLine);
      line = line.replace(indicatorTagPattern(oldIndicatorTag, true), (match: string, offset: number) =>
        isTagStart(line, offset) && !protectedSource.contains(offset) &&
          visibleLine.slice(offset, offset + match.length) === match
          ? `#${newIndicatorTag}` : match);
    }
    return line;
  }

  changeProjectForLine(line: string, newProject: Project, oldProject: Project) {
    if (this.plugin.taskValidator.isTaskCardTaskMarkdown(line)) {
      const task = this.plugin.taskParser.parseAnyTaskMarkdown(line);
      // v2 lines carry only the project *name* (the registry may already hold
      // the new name mid-rename), so match by name; ids still match legacy
      // span lines
      const matches =
        task.project &&
        (task.project.name === oldProject.name ||
          (task.project.id && task.project.id === oldProject.id));
      if (!matches) return line;
      // A legacy line's own description cannot be written on one line:
      // converting it here would delete it, so it keeps the old project name.
      if (this.legacyDescription(line)) return line;
      task.project = newProject;
      // rename the project field only: never mint an id on an id-less line.
      // Legacy lines keep the old behavior (their identity lives in the span).
      try {
        return this.plugin.taskFormatter.taskToLine(task, {
          mintId: this.plugin.taskValidator.hasLegacyNotation(line)
        });
      } catch (error) {
        // a line that cannot be patched safely keeps its old project name
        if (error instanceof UnsafeTaskLineEdit) return line;
        throw error;
      }
    }
    return line;
  }

  async getLinesFromFile(file: TFile): Promise<string[] | null> {
    return await this.plugin.fileOperator.getFileLines(file.path);
  }

  /** All-or-nothing: a concurrent change anywhere in the file throws FileWriteConflict. */
  async updateFileWithNewLines(file: TFile, updatedLines: string[], originalLines: string[]) {
    await this.plugin.fileOperator.updateFile(
      file.path,
      updatedLines.join('\n'),
      0,
      originalLines.length,
      undefined,
      {
        source: originalLines.join('\n'),
        // The whole file, not just its old prefix: a line appended meanwhile
        // (for example a new task with the old indicator tag) is a conflict.
        resolveSpan: latest => latest.length === originalLines.length
          ? [0, originalLines.length] : null
      }
    );
  }

  /**
   * Legacy-conversion write: each changed line is applied only at its own
   * index, and only if it is unchanged and still a legacy TaskCard task line
   * in the latest content. Skipped lines are retried on the next
   * pass.
   */
  async replaceTaskLines(file: TFile, updatedLines: string[], originalLines: string[]) {
    const edits: Array<{ line: number; expected: string; replacement: string }> = [];
    updatedLines.forEach((replacement, line) => {
      if (replacement !== originalLines[line]) {
        edits.push({ line, expected: originalLines[line], replacement });
      }
    });
    if (edits.length === 0) return;
    let cachedFor: string[] | null = null;
    let context: ReturnType<typeof markdownSourceContext> | null = null;
    await this.plugin.fileOperator.replaceLines(file.path, edits, (latest, index) => {
      if (cachedFor !== latest) {
        cachedFor = latest;
        context = markdownSourceContext(latest);
      }
      return context.taskLines.has(index) && !context.unsafeRewriteLines.has(index) &&
        this.lineNeedsFormatting(context.maskedLines[index], latest[index]);
    });
  }
}
