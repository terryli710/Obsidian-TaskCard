

import { MarkdownRenderChild } from 'obsidian';
import { SvelteComponent } from 'svelte';
import TaskCardPlugin from '..';
import TaskItem from '../ui/TaskItem.svelte';
import {
  ObsidianTaskSyncManager,
  ObsidianTaskSyncProps
} from '../taskModule/taskSyncManager';


export class TaskItemSvelteAdapter extends MarkdownRenderChild {
  taskSync: ObsidianTaskSyncProps;
  taskSyncManager: ObsidianTaskSyncManager;
  svelteComponent: SvelteComponent;
  plugin: TaskCardPlugin;
  private list: HTMLElement | null = null;
  
  constructor(taskSync: ObsidianTaskSyncProps, plugin: TaskCardPlugin) {
    // Obsidian unloads a child once its container has left the page. The Tasks
    // plugin replaces every task item with its own copy, also after the card is
    // there, so the container is the rendered section and not the item.
    super(taskSync.taskMetadata?.sectionEl ?? taskSync.taskItemEl);
    this.taskSync = taskSync;
    this.taskSyncManager = new ObsidianTaskSyncManager(plugin, taskSync);
    this.plugin = plugin;
  }

  onload() {
    this.list = this.taskSync.taskItemEl.parentElement;
    this.svelteComponent = new TaskItem({
      target: this.taskSync.taskItemEl.parentElement,
      props: {
        taskSyncManager: this.taskSyncManager,
        plugin: this.plugin,
        // defaultParams: this.params
      },
      anchor: this.taskSync.taskItemEl
    });

    this.taskSync.taskItemEl.parentElement.classList.add('has-taskcards');
    // New element has been created right before the target element, now hide the target element
    this.taskSync.taskItemEl.addClass('obsidian-taskcard-source-hidden');
    // the card now covers for the raw item; drop the pre-mount visibility hide
    this.taskSync.taskItemEl.classList.remove('obsidian-taskcard-mount-pending');
  }

  onunload() {
    if (this.svelteComponent) {
      this.svelteComponent.$destroy();
      this.svelteComponent = null;
    }
    this.taskSync.taskItemEl?.classList.remove('obsidian-taskcard-source-hidden', 'obsidian-taskcard-mount-pending');
    if (!this.list) return;
    if (!this.list.querySelector(':scope > li.obsidian-taskcard')) this.list.classList.remove('has-taskcards');
    // A copy made by another plugin carries the class that hides the item. Show
    // it again when no card stands in front of it, or the task is gone from view.
    for (const item of this.list.querySelectorAll(':scope > li.obsidian-taskcard-source-hidden')) {
      if (!item.previousElementSibling?.classList.contains('obsidian-taskcard')) {
        item.classList.remove('obsidian-taskcard-source-hidden');
      }
    }
  }
}


