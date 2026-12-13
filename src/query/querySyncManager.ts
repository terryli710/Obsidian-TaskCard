import { MarkdownPostProcessorContext, Notice } from "obsidian";
import { get } from 'svelte/store';
import TaskCardPlugin from "..";
import { SettingStore } from "../settings";
import { Project } from "../taskModule/project";
import { buildPickerOptions } from "../taskModule/project/pickerOptions";
import { PositionedObsidianTask } from "../taskModule/task";
import { logger } from "../utils/log";
import { MultipleAttributeTaskQuery } from "./cache";

import { normalizeListPresentation } from './listPresentation';
import type { ListPresentation } from './listPresentation';

function parsePresentationValue(value: string): unknown {
    try { return JSON.parse(value); } catch { return value; }
}

export interface TaskQueryOptions {
    priorityOptions: number[];
    projectOptions: Project[];
    labelOptions: string[];
    completedOptions: string[];
}

export type QueryDisplayMode = 'list' | 'matrix';

export function normalizeQueryDisplayMode(value: unknown): QueryDisplayMode {
    return value === 'matrix' ? 'matrix' : 'list';
}

function parseQueryDisplayMode(value: string): QueryDisplayMode | null {
    let parsedValue: unknown = value;

    try {
        parsedValue = JSON.parse(value);
    } catch {
        // Unlike the other query values, display also supports a bare token.
    }

    return parsedValue === 'list' || parsedValue === 'matrix'
        ? parsedValue
        : null;
}


export class QuerySyncManager {
    plugin: TaskCardPlugin;
    blockLanguage: string;
    source: string;
    taskQuery: MultipleAttributeTaskQuery;
    defaultQuery: MultipleAttributeTaskQuery;
    editMode: boolean = true;
    displayMode: QueryDisplayMode | null = null;
    options: TaskQueryOptions;
    listPresentation: ListPresentation = normalizeListPresentation();
    private pendingSave: Promise<void> | undefined;
    codeBlockMetadata: {
        sectionEl: HTMLElement;
        ctx: MarkdownPostProcessorContext;
        sourcePath: string;
        lineStart: number | null;
        lineEnd: number | null;
    }

    constructor(plugin: TaskCardPlugin,
        blockLanguage: string,
        source: string,
        codeBlockMetadata: {
            sectionEl: HTMLElement;
            ctx: MarkdownPostProcessorContext;
            sourcePath: string;
            lineStart: number | null;
            lineEnd: number | null;
        }) {
        this.plugin = plugin;
        this.blockLanguage = blockLanguage;
        this.source = source;
        this.codeBlockMetadata = codeBlockMetadata;
        this.taskQuery = this.queryParser(this.source);
        this.options = {
            priorityOptions: [],
            projectOptions: [],
            labelOptions: [],
            completedOptions: []
        }
        this.defaultQuery = {
            priorityQuery: [],
            projectQuery: [],
            labelQuery: [],
            completedQuery: [],
            scheduleDateTimeQuery: ['', ''],
            filePathQuery: '',
        };
        // this.initOptions();
    }

    queryParser(source: string): MultipleAttributeTaskQuery {
        const lines = source.split('\n');
        this.displayMode = null;
        this.listPresentation = normalizeListPresentation();
        const query: MultipleAttributeTaskQuery = {
            priorityQuery: [],
            projectQuery: [],
            labelQuery: [],
            completedQuery: [],
            scheduleDateTimeQuery: ['', ''],
            filePathQuery: '',
        };
    
        for (const line of lines) {
            const indexOfFirstColon = line.indexOf(':');

            const key = line.substring(0, indexOfFirstColon).trim();
            const value = line.substring(indexOfFirstColon + 1).trim();
        
            if (key === 'priority') {
                query.priorityQuery = JSON.parse(value) as MultipleAttributeTaskQuery['priorityQuery'];
            } else if (key === 'project') {
                query.projectQuery = JSON.parse(value) as MultipleAttributeTaskQuery['projectQuery'];
            } else if (key === 'label') {
                query.labelQuery = JSON.parse(value) as MultipleAttributeTaskQuery['labelQuery'];
            } else if (key === 'completed') {
                query.completedQuery = JSON.parse(value) as MultipleAttributeTaskQuery['completedQuery'];
            } else if (key === 'schedule') {
                query.scheduleDateTimeQuery = JSON.parse(value) as MultipleAttributeTaskQuery['scheduleDateTimeQuery'];
            } else if (key === 'file') {
                query.filePathQuery = value.replace(/['"]+/g, '');
            } else if (key === 'display') {
                this.displayMode = parseQueryDisplayMode(value);
            } else if (key === 'groupBy' || key === 'sortBy' || key === 'completedLast') {
                this.listPresentation = normalizeListPresentation({
                    ...this.listPresentation, [key]: parsePresentationValue(value)
                });
            } else if (key === 'editMode') {
                this.editMode = JSON.parse(value) as boolean;
            }
        }
    
        return query;
    }

    private getLabelsFromDatabase(): string[] {
        // Index keys are the comma-joined labels of each task
        // (cache.ts: createIndex('labels', ...)): a task with no labels
        // yields '' and a multi-label task '#a,#b' — split and drop empties.
        // Only strings and string arrays are meaningful here; anything else
        // used to be String()-ed into the literal text "[object Object]" and
        // offered to the user as a selectable label.
        const labels = this.plugin.cache.taskCache.database
            .getAllIndexValues('labels')
            .reduce<string[]>((acc, val) => {
                if (Array.isArray(val)) {
                    return acc.concat(
                        val.filter((v): v is string => typeof v === 'string')
                    );
                }
                if (typeof val === 'string') return acc.concat(val.split(','));
                return acc;
            }, [] as string[]);
        return Array.from(new Set(labels.filter((l) => l && l.trim())));
    }

    // Registered projects first, then projects that exist only on Markdown
    // tasks (an inline [project:: Friends] never added in settings), the same
    // list the card's project picker shows. The filter matches by name.
    private getProjectOptions(): Project[] {
        const markdownNames = this.plugin.cache.taskCache.database.getAllIndexValues('project') ?? [];
        return buildPickerOptions({
            current: null,
            registered: get(SettingStore).userMetadata.projects ?? [],
            markdownNames
        }).options;
    }

    private initOptions() {
        this.options.completedOptions = ['true', 'false'];
        this.options.priorityOptions = [1, 2, 3, 4];
        this.options.projectOptions = this.getProjectOptions();
        this.options.labelOptions = this.getLabelsFromDatabase();
    }

    getOptions(): TaskQueryOptions {
        this.initOptions();
        return this.options;
    }

    refreshOptions() {
        this.options.projectOptions = this.getProjectOptions();
        this.options.labelOptions = this.getLabelsFromDatabase();
    }

    // Method to set default query values
    setDefaultQueryValues(query: MultipleAttributeTaskQuery) {
        const target = query as Record<string, unknown>;
        const defaults = this.defaultQuery as Record<string, unknown>;
        for (const key in defaults) {
            if (target[key] === undefined || target[key] === null) {
                target[key] = defaults[key];
            }
        }
        return query;
    }

    queryFormatter(query: MultipleAttributeTaskQuery): string {
        let source = "";
        
        if (query.priorityQuery !== undefined && query.priorityQuery !== null) {
            source += `priority: ${JSON.stringify(query.priorityQuery)}\n`;
        }
        
        if (query.projectQuery !== undefined && query.projectQuery !== null) {
            source += `project: ${JSON.stringify(query.projectQuery)}\n`;
        }
        
        if (query.labelQuery !== undefined && query.labelQuery !== null) {
            source += `label: ${JSON.stringify(query.labelQuery)}\n`;
        }
        
        if (query.completedQuery !== undefined && query.completedQuery !== null) {
            source += `completed: ${JSON.stringify(query.completedQuery)}\n`;
        }
        
        if (query.scheduleDateTimeQuery !== undefined && query.scheduleDateTimeQuery !== null) {
            source += `schedule: ${JSON.stringify(query.scheduleDateTimeQuery)}\n`;
        }
        
        if (query.filePathQuery !== undefined && query.filePathQuery !== null) {
            source += `file: "${query.filePathQuery}"\n`;
        }

        if (this.displayMode !== null) {
            source += `display: ${JSON.stringify(this.displayMode)}\n`;
        }

        const presentation = normalizeListPresentation(this.listPresentation);
        if (presentation.groupBy !== 'none') source += `groupBy: ${JSON.stringify(presentation.groupBy)}\n`;
        if (presentation.sortBy !== 'original') source += `sortBy: ${JSON.stringify(presentation.sortBy)}\n`;
        if (presentation.completedLast) source += 'completedLast: true\n';

        if (this.editMode !== undefined && this.editMode !== null) {
            source += `editMode: ${JSON.stringify(this.editMode)}\n`;
        }
        
        return source.trim(); // Remove the trailing newline
        }
    
    formatCodeBlock(queryString: string) {
        return `\`\`\`${this.blockLanguage}\n${queryString}\n\`\`\``;
    }

    updateTaskQueryToFile(taskQuery: MultipleAttributeTaskQuery, editMode: boolean = true): Promise<void> {
        this.editMode = editMode;
        const filledQuery = this.setDefaultQueryValues(taskQuery);
        const querySource = this.queryFormatter(filledQuery);
        const newQuery = this.formatCodeBlock(querySource);
        this.updateCodeBlockMetadata();
        if (this.codeBlockMetadata.lineStart === null || this.codeBlockMetadata.lineEnd === null) {
            logger.warn(`Unable to locate the taskcard query block in ${this.codeBlockMetadata.sourcePath}; query not saved.`);
            new Notice('TaskCard: unable to locate this query block in the file. The query was not saved — please re-open the note and try again.');
            return Promise.resolve();
        }
        // Svelte event handlers may ignore the returned promise. Report failed
        // writes here so they still reach the user, matching the Notice above.
        const path = this.codeBlockMetadata.sourcePath;
        const lineStart = this.codeBlockMetadata.lineStart;
        const lineEnd = this.codeBlockMetadata.lineEnd;
        const write = async () => {
            await this.plugin.fileOperator.updateFile(path, newQuery, lineStart, lineEnd + 1,
                { language: this.blockLanguage, source: this.source });
            this.source = querySource;
        };
        // A second control can change before the first save remounts the
        // renderer. Keep writes in order and match the last saved source.
        const result = (this.pendingSave !== undefined ? this.pendingSave.then(write) : write()).catch(err => {
            logger.error(`Failed to write query block to ${path}: ${err}`);
            new Notice('TaskCard: failed to save the query block. Please try again.');
        });
        this.pendingSave = result;
        void result.then(() => { if (this.pendingSave === result) this.pendingSave = undefined; });
        return result;
    }

    updateCodeBlockMetadata() {
        const mdSectionInfo = this.codeBlockMetadata.ctx.getSectionInfo(this.codeBlockMetadata.sectionEl);
        this.codeBlockMetadata.sourcePath = this.codeBlockMetadata.ctx.sourcePath;
        // keep the last known span when the section element is already detached
        if (!mdSectionInfo) return;
        this.codeBlockMetadata.lineStart = mdSectionInfo.lineStart;
        this.codeBlockMetadata.lineEnd = mdSectionInfo.lineEnd;
    }

    toEditMode() {
        void this.updateTaskQueryToFile(this.taskQuery, true);
    }

    async getFilteredTasks(): Promise<PositionedObsidianTask[]> {
        const filteredTasksProps = await this.plugin.cache.taskCache.queryTasks(this.taskQuery);
        const filteredTasks = filteredTasksProps.map((taskProps) => new PositionedObsidianTask(taskProps));
        return filteredTasks;
    }
}
