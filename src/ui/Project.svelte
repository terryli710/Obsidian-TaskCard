

<script lang="ts">
  import { TaskDisplayParams } from "../renderer/postProcessor";
  import { Project } from "../taskModule/project";
  import { ObsidianTaskSyncManager } from "../taskModule/taskSyncManager";
  import { logger } from "../utils/log";
  import { SettingStore } from "../settings";
  import { Notice } from "obsidian";
  import Check from 'lucide-svelte/dist/svelte/icons/check.svelte';
  import Plus from 'lucide-svelte/dist/svelte/icons/plus.svelte';
  import { buildPickerOptions } from "../taskModule/project/pickerOptions";
  import { openSurface } from "./openSurface";

  export let taskSyncManager: ObsidianTaskSyncManager;
  export let params: TaskDisplayParams;

  let project: Project | null = taskSyncManager.obsidianTask.hasProject() ? taskSyncManager.obsidianTask.project : null;
  // auto-subscription: disposed by Svelte when the component is destroyed
  $: availableProjects = $SettingStore.userMetadata.projects ?? [];

  let projectPopup: HTMLDivElement;
  let projectWrapper: HTMLDivElement;
  let projectOptionsList: HTMLDivElement;

  // the picker's search field filters the list; a name no project has yet
  // is offered for creation
  let query = '';
  let highlighted = 0;
  let lastQuery = '';

  function isSelecting(manager: ObsidianTaskSyncManager): boolean {
    return manager.getTaskCardStatus('projectStatus') === 'selecting';
  }

  // project names on TaskCard tasks anywhere in the vault, from the task
  // index (empty until Dataview has indexed); read when the picker opens
  function markdownProjectNames(manager: ObsidianTaskSyncManager): unknown[] {
    return manager.plugin?.cache?.taskCache?.database?.getAllIndexValues('project') ?? [];
  }

  $: picker = buildPickerOptions({
    current: project,
    registered: availableProjects,
    markdownNames: isSelecting(taskSyncManager) ? markdownProjectNames(taskSyncManager) : [],
    query
  });
  $: rowCount = picker.options.length + (picker.createName ? 1 : 0);
  $: if (query !== lastQuery) {
    lastQuery = query;
    highlighted = 0;
  }
  $: if (highlighted >= rowCount) highlighted = Math.max(0, rowCount - 1);

  async function toggleProjectPopup() {
    if (taskSyncManager.getTaskCardStatus('projectStatus') === 'selecting') {
      closeProjectPopup();
    } else {
      taskSyncManager.taskCardStatus.projectStatus = 'selecting';
    }
  }

  function closeProjectPopup() {
    query = '';
    highlighted = 0;
    taskSyncManager.taskCardStatus.projectStatus = 'done';
  }

  function focusOnMount(node: HTMLInputElement) {
    setTimeout(() => node.focus(), 0);
  }

  function moveHighlight(step: number) {
    if (rowCount === 0) return;
    highlighted = (highlighted + step + rowCount) % rowCount;
    setTimeout(() => {
      const rows = projectOptionsList?.querySelectorAll('.project-option');
      const row = rows?.[highlighted] as HTMLElement | undefined;
      row?.scrollIntoView?.({ block: 'nearest' });
    }, 0);
  }

  function chooseHighlighted() {
    if (highlighted < picker.options.length) {
      selectProject(picker.options[highlighted]);
    } else if (picker.createName) {
      void createAndSelect(picker.createName);
    }
  }

  // keystrokes stay in the field (stopPropagation on the input), except
  // Escape, which the document listener below turns into a dismiss
  function handleQueryKeydown(event: KeyboardEvent) {
    // an input method (pinyin and the like) is still composing: its Enter
    // picks a candidate, it does not choose a row
    if (isComposing(event)) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveHighlight(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      chooseHighlighted();
    }
  }

  function isComposing(event: KeyboardEvent): boolean {
    return event.isComposing || event.keyCode === 229;
  }

  let creating = false;
  async function createAndSelect(name: string) {
    if (creating) return;
    creating = true;
    let created: Project | null = null;
    try {
      created = await taskSyncManager.plugin.createProject(name);
    } catch (error) {
      logger.error('Creating a project failed:', error);
    } finally {
      creating = false;
    }
    if (!created) {
      new Notice(`TaskCard: could not create project "${name}".`);
      return;
    }
    selectProject(created);
  }

  // The popup is a picker, not a text editor: dismissing it (outside click or
  // Escape) selects nothing and closes. Attached as an action so it covers
  // every path that mounts the popup. Capture phase, so a click swallowed by
  // another widget's stopPropagation still dismisses it.
  function dismissOnOutsideInteraction(node: HTMLElement) {
    const ownerDocument = node.ownerDocument;
    const onDocumentMousedown = (event: MouseEvent) => {
      const path = event.composedPath();
      if (
        path.includes(node) || (projectWrapper && path.includes(projectWrapper))
      ) {
        return;
      }
      closeProjectPopup();
    };
    const onDocumentKeydown = (event: KeyboardEvent) => {
      // Escape while an input method is composing cancels the composition
      if (event.key === 'Escape' && !isComposing(event)) closeProjectPopup();
    };
    ownerDocument.addEventListener('mousedown', onDocumentMousedown, true);
    ownerDocument.addEventListener('keydown', onDocumentKeydown, true);
    return {
      destroy() {
        ownerDocument.removeEventListener('mousedown', onDocumentMousedown, true);
        ownerDocument.removeEventListener('keydown', onDocumentKeydown, true);
      }
    };
  }

  function selectProject(selectedProject: Project) {
    project = selectedProject;
    closeProjectPopup();
    taskSyncManager.updateObsidianTaskAttribute('project', selectedProject);
  }

  function isSameProject(project1: Project | null, project2: Project | null): boolean {
    if (!project1 && !project2) return true;
    if (!project1 || !project2) return false;
    const sameID = (project1.id === project2.id) || (!project1.id && !project2.id);
    const sameName = (project1.name === project2.name) || (!project1.name && !project2.name);
    return sameID && sameName;
  }

  function isSelectEvent(evt: MouseEvent | KeyboardEvent) {
    // return if it's mouse single click or keyboard "Enter" key press
    if (evt.type === 'click') {
      return (evt as MouseEvent).button === 0;
    }
    return evt.type === 'keydown' && ((evt as KeyboardEvent).key === "Enter" || (evt as KeyboardEvent).key === " ");
  }

  function searchProject(evt: MouseEvent | KeyboardEvent, projectName: string) {
    if (!isSelectEvent(evt)) { return; }
    // Obsidian exact phrases escape backslashes and quotes with `\`. Keep the
    // visible native-search query aligned with the v2 on-disk field instead
    // of the retired hidden JSON (`"name":"..."`).
    const escapedProjectName = projectName
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');
    // @ts-ignore
    taskSyncManager.plugin.app.internalPlugins
      .getPluginById('global-search')
      .instance.openGlobalSearch(`task:"project:: ${escapedProjectName}"`);
  }
</script>

{#if params.mode === "single-line"}
  <div class="task-card-project" class:has-project={!!project}>
    {#if project}
      <span
      class="project-color"
      style="background-color: {project.color};"
      aria-label="Change Project"
      ></span>
      <span class="project-name-quiet single-line">{project.name}</span>
    {/if}
  </div>
{:else}
  <div class="project-wrapper" bind:this={projectWrapper}>
    {#if isSelecting(taskSyncManager)}
      <!-- one floating surface: a search field, then the current project
           first and checked, the registered projects in settings order, the
           projects found only on Markdown tasks, and a row that creates the
           typed name -->
      <div class="project-popup" bind:this={projectPopup} use:dismissOnOutsideInteraction use:openSurface>
        <input
          type="text"
          class="project-search"
          placeholder="Find or create a project"
          aria-label="Find or create a project"
          spellcheck="false"
          bind:value={query}
          use:focusOnMount
          on:keydown|stopPropagation={handleQueryKeydown}
        />
        <div class="project-options" role="listbox" aria-label="Projects" bind:this={projectOptionsList}>
          {#each picker.options as option, index (option.id || option.name)}
            <div
              class="project-option"
              class:current={isSameProject(project, option)}
              class:highlighted={index === highlighted}
              on:click={() => selectProject(option)}
              on:keydown={(e) => e.key === 'Enter' && selectProject(option)}
              on:mouseenter={() => (highlighted = index)}
              tabindex="-1"
              role="option"
              aria-selected={isSameProject(project, option)}
            >
              <span class="project-option-dot" style="background-color: {option.color};"></span>
              <span class="project-option-name">{option.name}</span>
              {#if isSameProject(project, option)}
                <Check size={14} class="project-option-check" />
              {/if}
            </div>
          {/each}
          {#if picker.createName}
            <div
              class="project-option project-option-create"
              class:highlighted={highlighted === picker.options.length}
              on:click={() => createAndSelect(picker.createName)}
              on:keydown={(e) => e.key === 'Enter' && createAndSelect(picker.createName)}
              on:mouseenter={() => (highlighted = picker.options.length)}
              tabindex="-1"
              role="option"
              aria-selected="false"
            >
              <Plus size={14} class="project-option-plus" />
              <span class="project-option-name">Create "{picker.createName}"</span>
            </div>
          {:else if picker.options.length === 0}
            <div class="project-option project-option-empty">
              {query.trim() ? 'No matching projects' : 'Type a name to create a project'}
            </div>
          {/if}
        </div>
      </div>
    {:else}
      {#if project}
        <div class="task-card-project">
          <div class="project-name project-name-quiet"
            title="search for project: {project.name}"
            on:click={(evt) => searchProject(evt, project.name)}
            on:keydown={(evt) => searchProject(evt, project.name)}
            tabindex="0"
            role="button"
            aria-label="Project - {project.name}"
          >
            {project.name}
          </div>
          <span
            class="project-color clickable-icon"
            style="background-color: {project.color};"
            title="select project"
            on:click={toggleProjectPopup}
            on:keydown={(e) => e.key === 'Enter' && toggleProjectPopup()}
            tabindex="0"
            role="button"
          ></span>
        </div>
      {/if}
    {/if}
  </div>
{/if}

<style>

    
  .project-wrapper {
    position: relative;
    display: flex;
    align-items: center;
  }
  
  .task-card-project {
    flex-shrink: 0;
    white-space: nowrap;
    display: flex;
    align-items: center;
    font-size: var(--font-ui-small);
  }

  /* surface and rows come from the shared floating-surface rules in
     styles.css; it opens below the header row, right-aligned with it */
  .project-wrapper {
    align-self: stretch;
  }

  .project-popup {
    position: absolute;
    top: calc(100% + var(--tc-float-offset));
    right: 0;
    min-width: 200px;
    max-width: min(280px, calc(100vw - 32px));
    z-index: 30;
  }

  /* where the keystrokes go: a row-sized field with the form-field fill and
     the 1px accent ring every TaskCard field uses */
  .project-popup .project-search {
    display: block;
    width: 100%;
    height: var(--tc-row-height);
    box-sizing: border-box;
    margin: 0 0 var(--tc-float-pad);
    padding: 0 var(--tc-row-pad-x);
    border: none;
    border-radius: var(--tc-row-radius);
    background-color: var(--tc-field-bg);
    box-shadow: var(--tc-field-ring);
    color: var(--text-normal);
    font-size: var(--font-ui-small);
  }

  .project-popup .project-search::placeholder {
    color: var(--text-faint);
  }

  /* eight rows, then the list scrolls inside the surface */
  .project-options {
    max-height: calc(var(--tc-row-height) * 8);
    overflow-y: auto;
  }

  /* the row Enter will turn into a new project: accent ink, like the
     value previews in the suggestion lists */
  .project-popup .project-option.project-option-create {
    color: var(--text-accent);
  }

  .project-option :global(.project-option-plus) {
    flex: none;
    width: var(--tc-row-icon);
  }

  .project-popup .project-option.project-option-empty {
    color: var(--text-muted);
    cursor: default;
  }

  .project-popup .project-option.project-option-empty:hover {
    background-color: transparent;
  }

  .project-option-dot {
    flex: none;
    width: 8px;
    height: 8px;
    /* centred in the row's icon column */
    margin: 0 calc((var(--tc-row-icon) - 8px) / 2);
    border-radius: 50%;
  }

  .project-option-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .project-option :global(.project-option-check) {
    flex: none;
    margin-left: auto;
    color: var(--text-accent);
  }

  .project-color {
    /* a solid dot (issue #11): fixed size so a tight flex row can't squash
       it into an oval, and no resting border, which showed as a dark ring
       wherever the card surface isn't --background-primary. 10px + 5px
       margin keeps the old 20px footprint. */
    display: inline-block;
    flex: none;
    width: 10px;
    height: 10px;
    aspect-ratio: 1;
    padding: 0;
    margin: 5px;
    border: none;
    border-radius: 50%;
  }

  .project-color.clickable-icon:hover {
    cursor: pointer;
    /* hover ring outside the dot, so the layout doesn't shift */
    box-shadow: 0 0 0 2px var(--background-modifier-border);
  }

  .project-name {
    background-color: var(--tag-background);
    border: var(--tag-border-width) solid var(--tag-border-color);
    border-radius: var(--tag-radius);
    color: var(--tag-color);
    font-size: var(--tag-size);
    font-weight: var(--tag-weight);
    text-decoration: var(--tag-decoration);
    padding: var(--tag-padding-y) var(--tag-padding-x);
    line-height: 1;
    cursor: pointer;
  }

  /* corner project (pillar-3 refresh): plain muted text next to the color dot,
     no tag chrome — the project reads as context, not as another chip */
  .project-name.project-name-quiet {
    background-color: transparent;
    border: none;
    color: var(--text-muted);
    font-size: var(--font-ui-smaller);
    padding: var(--tag-padding-y) 0;
  }

  .project-name.project-name-quiet:hover {
    background-color: transparent;
    border: none;
    color: var(--text-normal);
    text-decoration: underline;
  }

  .project-name-quiet.single-line {
    color: var(--text-muted);
    font-size: var(--font-ui-smaller);
    max-width: 8em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  </style>
