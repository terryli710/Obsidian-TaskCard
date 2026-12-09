import { MarkdownPostProcessorContext } from 'obsidian';
import { DocPosition, TextPosition } from '../taskModule/task';
import TaskCardPlugin from "..";
import type { QueryResult } from "obsidian-dataview/lib/api/plugin-api";
import type { STask } from 'obsidian-dataview/lib/data-model/serialized/markdown';
import { get } from 'svelte/store';
import { SettingStore } from "../settings";
import { QueryAndTaskListSvelteAdapter } from './queryAndTaskListSvelteAdapter';


export interface MarkdownTaskMetadata {
    originalText: string;
    docPosition: DocPosition;
  }

export interface CodeBlockProcessor {
    (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): void | Promise<unknown>;
  }

export enum StaticTaskCardDisplayMode {
    normal,
    compact,
  }

export class StaticTaskListRenderManager {
      plugin: TaskCardPlugin;
      constructor(plugin: TaskCardPlugin) {
        this.plugin = plugin;
    }

    async extractMarkdownTaskMetadata(queryResult: QueryResult): Promise<MarkdownTaskMetadata[]> {
        const mdTaskMetadataList: MarkdownTaskMetadata[] = [];
      
        for (const task of queryResult.values as unknown as STask[]) {
          const filePath = task.path;
          // const lineNumber = task.line;
          const startPosition: TextPosition = { line: task.position.start.line, col: task.position.start.col };
          const endPosition: TextPosition = { line: task.position.end.line, col: task.position.end.col };
          const originalText = `- [${task.status}] ` + task.text;

          // Use FileOperator to get the original text
          // const originalText = await fileOperator.getLineFromFile(filePath, lineNumber);

          const isValid = this.plugin.taskValidator.isTaskCardTaskMarkdown(originalText);
          if (!isValid) { continue; }

          if (originalText !== null) {
            const markdownTaskMetadata: MarkdownTaskMetadata = {
              originalText: originalText,
              docPosition: {
                filePath: filePath,
                start: startPosition,
                end: endPosition
              }
            }

            mdTaskMetadataList.push(markdownTaskMetadata);
          }
        }

        return mdTaskMetadataList;
      }


    getCodeBlockProcessor(): CodeBlockProcessor {
        const codeBlockProcessor: CodeBlockProcessor = async (source, el, ctx) => {
          if (el.closest('[data-taskcard-markdown]')) {
            // A query embedded in a task must not recursively query/render
            // that same task. Keep its code readable inside the description.
            const pre = el.ownerDocument.createElement('pre');
            const code = pre.appendChild(el.ownerDocument.createElement('code'));
            code.textContent = source;
            el.replaceChildren(pre);
            return;
          }
          const blockLanguage = get(SettingStore).parsingSettings.blockLanguage;
          const processor = new QueryAndTaskListSvelteAdapter(this.plugin, blockLanguage, source, el, ctx);
          // let Obsidian drive load/unload so the Svelte component is destroyed
          // when the block re-renders
          ctx.addChild(processor);
        };
        return codeBlockProcessor;
    }
}
