import { writable } from 'svelte/store';
import { App } from 'obsidian';
import { TaskParser } from '../../src/taskModule/taskParser';
import { TaskFormatter } from '../../src/taskModule/taskFormatter';
import { TaskValidator } from '../../src/taskModule/taskValidator';
import { ProjectModule } from '../../src/taskModule/project';
import { ObsidianTaskSyncManager } from '../../src/taskModule/taskSyncManager';
import { FileOperator } from '../../src/renderer/fileOperator';
import { countTaskDescriptionLines } from '../../src/utils/taskLine';

/** Opens a card on a whole note and saves edits through the real write path. */
const NOTE_PATH = 'Note.md';

export function makeNoteHarness({ writeCompletionDate = true } = {}) {
  const settings = writable({
    parsingSettings: {
      indicatorTag: 'TaskCard',
      markdownStartingNotation: '%%*',
      markdownEndingNotation: '*%%',
      markdownSuffix: ' .',
      blockLanguage: 'taskcard',
      writeCompletionDate
    },
    displaySettings: { defaultMode: 'single-line' },
    userMetadata: { projects: [], defaultProject: { id: '', name: '' } }
  }) as any;
  const parser = new TaskParser(settings, new ProjectModule());
  const formatter = new TaskFormatter(settings);
  formatter.lineStateOf = (line) => parser.parseAnyTaskMarkdown(line)?.metadata?.sourceLineState;
  const validator = new TaskValidator(settings);

  /** The card for the task on line `start` of `content`. */
  function openCard(content: string, start: number) {
    const app = new App();
    (app.vault as any).__setFile(NOTE_PATH, content);
    const plugin: any = {
      app, taskParser: parser, taskFormatter: formatter, taskValidator: validator, externalAPIManager: null,
      storeSyncMappings: async () => undefined, removeSyncMappings: async () => undefined
    };
    plugin.fileOperator = new FileOperator(plugin, app);
    const rawLines = content.split('\n');
    const end = start + 1 + countTaskDescriptionLines(rawLines, start);
    const task = parser.parseAnyTaskFromFileLines(rawLines.slice(start, end));
    const info = { text: content, lineStart: start, lineEnd: end - 1 };
    const manager = new ObsidianTaskSyncManager(plugin, {
      obsidianTask: task,
      taskMetadata: {
        sectionEl: {} as any, ctx: { getSectionInfo: () => info } as any, sourcePath: NOTE_PATH,
        mdSectionInfo: info as any, lineStartInSection: 0, lineEndsInSection: end - start
      }
    });
    return { rawLines, start, end, task, manager, read: () => (app.vault as any).__getContent(NOTE_PATH) as string };
  }

  return { parser, formatter, validator, openCard };
}
