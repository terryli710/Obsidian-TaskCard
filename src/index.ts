import { App, Plugin } from 'obsidian';
import type { Editor, PluginManifest } from 'obsidian';
import type { TaskCardSettings } from './settings';
import { DefaultSettings, SettingStore, SettingsTab } from './settings';
import { logger } from './utils/log';
import { deepMerge } from './utils/deepMerge';
import AttributeSuggest from './autoSuggestions/EditorSuggestions';
import { ProjectModule } from './taskModule/project';
import type { Project } from './taskModule/project';
import { TaskParser } from './taskModule/taskParser';
import { TaskValidator } from './taskModule/taskValidator';
import { StaticTaskListRenderManager, TaskCardRenderManager } from './renderer/index';
import { FileOperator } from './renderer/fileOperator';
import { TaskFormatter } from './taskModule/taskFormatter';
import { TaskMonitor } from './taskModule/taskMonitor';
import { TaskCardCache } from './query';
import { CreateProjectModal } from './modal/createProjectModal';
import { TaskChangeAPI, TaskChangeEvent, TaskChangeType, getUpdatedProperties } from './taskModule/taskAPI';
import { CodeBlockProcessor } from './renderer/StaticTaskListRenderer';
import type { CalendarPull, SyncMappings, TaskSyncProvider } from './api/syncTypes';
import { ObsidianTask } from './taskModule/task';
import { Notice } from 'obsidian';
import { moveCursor, planBlockInsertion } from './editor/insertion';
import { indicatorTagInsertion } from './taskModule/fieldSyntax';
import { CompletedDecorationSync, createTaskCardLivePreviewConcealExtension } from './editor';
import { QuickAddTaskModal } from './modal/quickAddTaskModal';
import { getDataviewApi } from './utils/dataviewApi';


export default class TaskCardPlugin extends Plugin {
  public settings: TaskCardSettings;
  public projectModule: ProjectModule;
  public taskParser: TaskParser;
  public taskFormatter: TaskFormatter;
  public taskValidator: TaskValidator;
  public taskCardRenderManager: TaskCardRenderManager;
  public staticTaskListRenderManager: StaticTaskListRenderManager;
  public fileOperator: FileOperator;
  public taskMonitor: TaskMonitor;
  public taskChangeAPI: TaskChangeAPI;
  public cache: TaskCardCache;
  // Calendar sync is suspended in this release: no provider is constructed, so
  // these stay null and every sync notification below no-ops. They remain
  // declared for the dev-only provider modules and the tests that inject a
  // fake manager.
  public externalAPIManager: TaskSyncProvider | null = null;
  public googleCalendarPull: CalendarPull | null = null;
  public quickAddLastTargetPath: string | null = null;

  private static instance: TaskCardPlugin;

  constructor(app: App, pluginManifest: PluginManifest) {
    super(app, pluginManifest);
    SettingStore.subscribe((settings) => {
      // logger.info(`Settings updated: ${JSON.stringify(settings)}`);
      this.settings = settings;
    });
    this.projectModule = new ProjectModule();
    this.taskParser = new TaskParser(SettingStore, this.projectModule);
    this.taskFormatter = new TaskFormatter(SettingStore);
    this.taskFormatter.lineStateOf = (line) =>
      this.taskParser.parseAnyTaskMarkdown(line)?.metadata?.sourceLineState;
    this.taskValidator = new TaskValidator(SettingStore);
    this.taskCardRenderManager = new TaskCardRenderManager(this);
    this.fileOperator = new FileOperator(this, this.app);
    this.taskMonitor = new TaskMonitor(this, this.app, SettingStore);
    this.staticTaskListRenderManager = new StaticTaskListRenderManager(this);
    this.taskChangeAPI = new TaskChangeAPI();

    function printChangeListener(event: TaskChangeEvent): void {
      if (event.type === TaskChangeType.UPDATE) {
        const updatedProperties = getUpdatedProperties(event.previousState, event.currentState);
        logger.info(`Updated properties: ${JSON.stringify(updatedProperties)}`);
      } else {
        logger.info(`Received Task Change Event`, event);
      }
    }
    this.taskChangeAPI.registerListener(printChangeListener);
  
    this.cache = new TaskCardCache(this);
  }

  public static getInstance(): TaskCardPlugin {
		return TaskCardPlugin.instance;
	}
  
  async loadSettings() {
    // Load saved settings from storage
    const loadedSettings = (await this.loadData()) as Partial<TaskCardSettings> | null;
  
    // Initialize settings with default values
    const initialSettings = JSON.parse(JSON.stringify(DefaultSettings)) as TaskCardSettings;
  
    // Deep merge the objects
    const mergedSettings = deepMerge<TaskCardSettings>({}, initialSettings, loadedSettings);
  
    // Update the settings in your store
    SettingStore.update(() => mergedSettings);
  }
  

  /**
   * Register a project typed into a card's project picker: palette color,
   * saved to settings. A name that is already registered returns that
   * project instead of a duplicate.
   */
  async createProject(name: string): Promise<Project | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const existing = this.projectModule.getProjectByName(trimmed);
    if (existing) return existing;
    const project = this.projectModule.addProjectByName(trimmed);
    if (!project) return null;
    try {
      await this.saveProjects();
    } catch (error) {
      // not saved means not created: take it out again so it does not
      // linger in the pickers until the next reload
      logger.error('Saving a new project failed:', error);
      this.projectModule.deleteProjectById(project.id);
      SettingStore.update((old) => {
        old.userMetadata.projects = this.projectModule.getProjectsData();
        return old;
      });
      return null;
    }
    return project;
  }

  /** Write the project registry to settings. */
  async saveProjects(): Promise<void> {
    await this.writeSettings(
      (old) => (old.userMetadata.projects = this.projectModule.getProjectsData())
    );
  }

  async writeSettings(
    changeOpts: (settings: TaskCardSettings) => void
  ): Promise<void> {
    SettingStore.update((old) => {
      changeOpts(old);
      return old;
    });
    await this.saveData(this.settings);
  }

  // v2 keeps external sync mappings out of the note: they live in the plugin
  // data store keyed by the task's block id (docs/format-spec.md § Machine tier)

  getSyncMappings(taskId: string): SyncMappings | undefined {
    return this.settings.userMetadata.syncMappingsById?.[taskId];
  }

  async storeSyncMappings(taskId: string, syncMappings: SyncMappings): Promise<void> {
    if (!taskId || !syncMappings || Object.keys(syncMappings).length === 0) return;
    await this.writeSettings((old) => {
      old.userMetadata.syncMappingsById = {
        ...(old.userMetadata.syncMappingsById || {}),
        [taskId]: syncMappings
      };
    });
  }

  async removeSyncMappings(taskId: string): Promise<void> {
    if (!taskId || !this.settings.userMetadata.syncMappingsById?.[taskId]) return;
    await this.writeSettings((old) => {
      delete old.userMetadata.syncMappingsById[taskId];
    });
  }

  /** Attach stored sync mappings to a task parsed from a v2 line. */
  hydrateSyncMappings(task: ObsidianTask): void {
    if (task.metadata.syncMappings) return;
    const stored = this.getSyncMappings(task.id);
    if (stored) task.metadata.syncMappings = stored;
  }

  registerEvents() {
    this.registerEvent(
      this.app.workspace.on(
        'layout-change', 
        () => this.taskMonitor.layoutChangeHandler()
        )
    );

    // @ts-ignore
    this.registerEvent(this.app.metadataCache.on("dataview:metadata-change",
    (type: string, file: { path: string }, oldPath?: string) => {
      // update cache tasks
      this.cache.taskCache
        .refreshTasksByFileList([file.path], type === 'rename' && oldPath ? [oldPath] : [])
        .catch((err) =>
          logger.error(`Failed to refresh task cache for ${file.path}: ${err}`)
        );
    }));

    // this.registerEvent(this.app.workspace.on('file-open', () => logger.debug('file-open')));
    // this.registerEvent(this.app.workspace.on('layout-change', () => logger.debug('layout-change')));
    // this.registerEvent(this.app.workspace.on('window-open', () => logger.debug('window-open')));
    // this.registerEvent(this.app.workspace.on('window-close', () => logger.debug('window-close')));4
    // this.registerEvent(this.app.workspace.on('active-leaf-change', () => logger.debug('active-leaf-change')));

  }

  registerCommands() {
    // v2: display mode is a plugin setting, not per-line metadata in notes
    this.addCommand({
      id: 'preview-display-mode',
      name: 'Preview display mode',
      callback: () => {
        this.writeSettings(
          (old) => (old.displaySettings.defaultMode = 'single-line')
        ).catch((err) => logger.error(`Failed to save display mode: ${err}`));
      }
    })

    this.addCommand({
      id: 'detailed-display-mode',
      name: 'Detailed display mode',
      callback: () => {
        this.writeSettings(
          (old) => (old.displaySettings.defaultMode = 'multi-line')
        ).catch((err) => logger.error(`Failed to save display mode: ${err}`));
      }
    })

    this.addCommand({
      id: 'migrate-legacy-tasks',
      name: 'Migrate legacy tasks to the new format',
      callback: async () => {
        const migratedCount = await this.taskMonitor.migrateLegacyTasksInVault(
          this.app.vault
        );
        new Notice(
          `TaskCard: migrated ${migratedCount} legacy task${
            migratedCount === 1 ? '' : 's'
          } to the new format.`
        );
      }
    })

    this.addCommand({
      id: 'add-query',
      name: 'Add query',
      editorCallback: (editor: Editor) => {
        const plan = planBlockInsertion(
          editor.getValue().split('\n'), editor.getCursor().line,
          `\`\`\`${this.settings.parsingSettings.blockLanguage}\n\`\`\``
        );
        editor.replaceRange(plan.insertText, plan.insertFrom);
      }
    })

    this.addCommand({
      id: 'add-task',
      name: 'Add task in a new line',
      editorCallback: (editor: Editor) => {
        const plan = planBlockInsertion(
          editor.getValue().split('\n'), editor.getCursor().line,
          `- [ ]  #${this.settings.parsingSettings.indicatorTag}`
        );
        editor.replaceRange(plan.insertText, plan.insertFrom);
        moveCursor(editor, { line: plan.line, ch: 6 });
      }
    })

    this.addCommand({
      id: 'quick-add-task',
      name: 'Quick add task',
      callback: () => {
        new QuickAddTaskModal(this.app, this).open();
      }
    })

    this.addCommand({
      id: 'append-indicator-tag',
      name: 'Append indicator tag',
      editorCallback: (editor: Editor) => {
        const { line } = editor.getCursor();
        const tag = indicatorTagInsertion(editor.getLine(line), this.settings.parsingSettings.indicatorTag);
        if (tag) editor.replaceRange(tag.text, { line, ch: tag.at });
      }
    })

    // a command to pop up a modal to create a new project
    this.addCommand({
      id: 'create-project',
      name: 'Create a new project',
      callback: () => {
        const projectCreationModel = new CreateProjectModal(this.app, (result) => {
          // the registry lives in settings: without saving, the project
          // vanished on the next reload and never reached the pickers
          const added = this.projectModule.addProject(result);
          if (added) {
            this.saveProjects().catch((error) => {
              logger.error('Saving a new project failed:', error);
              new Notice('TaskCard: could not save the new project.');
            });
          }
          return added;
        });
        projectCreationModel.open();
      }
    })

    // a command to append indicator tag to each of the selected line, if they are tasks (and not subtasks)
    this.addCommand({
      id: 'add-indicator-tag',
      name: 'Add indicator tags to selected tasks',
      editorCallback: (editor: Editor) => {
        const selectionLines = editor.getSelection().split('\n');
        let isTask: boolean = false;
        let indentation: number = 0;
        let prevIsTask: boolean = false;
        let prevIndentation: number = 0;
        let newLines: string[] = [];
        for (let i = 0; i < selectionLines.length; i++) {
          const line = selectionLines[i];
          isTask = /^-\s*\[[ \-+*]\]/.test(line.trim());
          indentation = line.length - line.trimStart().length;
          const isSubTask = prevIsTask && prevIndentation < indentation;
          if (isTask && !isSubTask) {
            // Append the indicator tag to the task and continue the loop instead of breaking it
            const tag = indicatorTagInsertion(line, this.settings.parsingSettings.indicatorTag);
            newLines.push(tag ? line.slice(0, tag.at) + tag.text + line.slice(tag.at) : line);
          } else {
            // If it's not a task, or it's a subtask, just add the original line
            newLines.push(line);
          }
          // Save the current task status and indentation for the next iteration
          prevIsTask = isTask;
          prevIndentation = indentation;
        }
        // After exiting the loop, we need to join the new lines and replace the editor's selection with the new string
        const newSelection = newLines.join('\n');
        editor.replaceSelection(newSelection);
      },
    });
  }

  registerPostProcessors() {
    const cardPostProcessor = this.taskCardRenderManager.getPostProcessor();
    this.registerMarkdownPostProcessor(
      cardPostProcessor,
      cardPostProcessor.sortOrder
    );

  let taskCardMarkdownCodeBlockProcessor: CodeBlockProcessor;

  const registerCodeBlockProcessor = () => {
    if (taskCardMarkdownCodeBlockProcessor) return;
    this.registerMarkdownCodeBlockProcessor('taskcard',
      taskCardMarkdownCodeBlockProcessor = this.staticTaskListRenderManager.getCodeBlockProcessor()
    );
  };

  const initializeCache = () => {
    this.cache.taskCache.initializeAndRefreshAllTasks()
      .catch((error) => logger.error('Initial task indexing failed:', error))
      // register after the first fill so open query blocks render with data
      .finally(registerCodeBlockProcessor);
  };

  // "dataview:index-ready" fires only once per Dataview load; when this plugin
  // loads after Dataview is already indexed (e.g. plugin reload) the event
  // never arrives, so the current index state must be checked directly.
  // DataviewApi.index is typed through a lib-relative path TS cannot resolve
  const dataviewApi = getDataviewApi(this.app) as { index?: { initialized?: boolean } } | undefined;
  if (dataviewApi?.index?.initialized) {
    initializeCache();
  }

  //@ts-ignore
  this.registerEvent(this.app.metadataCache.on("dataview:index-ready", () => {
    initializeCache();
  }));

  // Dataview missing or never ready: still render query blocks so they can
  // show the Dataview guidance page.
  window.setTimeout(registerCodeBlockProcessor, 3000);

  }

  async onload() {
    await this.loadSettings();
    this.projectModule.updateProjects(
      this.settings.userMetadata.projects
    );
    this.addSettingTab(new SettingsTab(this.app, this));
    this.registerEditorExtension(createTaskCardLivePreviewConcealExtension());
    this.addChild(new CompletedDecorationSync(this.app));
    this.registerEditorSuggest(new AttributeSuggest(this.app));
    this.registerPostProcessors();
    this.registerEvents();
    this.registerCommands();
    TaskCardPlugin.instance = this;

    logger.info('Plugin loaded.');
  }
}
