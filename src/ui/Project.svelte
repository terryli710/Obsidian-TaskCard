

<script lang="ts">
  import { TaskDisplayParams } from "../renderer/postProcessor";
  import { Project } from "../taskModule/project";
  import { ObsidianTaskSyncManager } from "../taskModule/taskSyncManager";
  import { logger } from "../utils/log";
  import { SettingStore } from "../settings";
  import { afterUpdate } from "svelte";
  import Check from 'lucide-svelte/dist/svelte/icons/check.svelte';

  export let taskSyncManager: ObsidianTaskSyncManager;
  export let params: TaskDisplayParams;

  // TODO: if there's too many project, the popup or dropdown should show which?

  let project: Project | null = taskSyncManager.obsidianTask.hasProject() ? taskSyncManager.obsidianTask.project : null;
  // auto-subscription: disposed by Svelte when the component is destroyed
  $: availableProjects = $SettingStore.userMetadata.projects;
  $: pickerProjects = project
    ? [project, ...availableProjects.filter((p) => !isSameProject(project, p))]
    : availableProjects;

  let projectPopup: HTMLDivElement;
  let projectWrapper: HTMLDivElement;

  async function toggleProjectPopup() {
    if (taskSyncManager.getTaskCardStatus('projectStatus') === 'selecting') {
      closeProjectPopup();
    } else {
      taskSyncManager.taskCardStatus.projectStatus = 'selecting';
    }
  }

  function closeProjectPopup() {
    taskSyncManager.taskCardStatus.projectStatus = 'done';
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
      if (event.key === 'Escape') closeProjectPopup();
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
  <div class="task-card-project">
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
    {#if taskSyncManager.getTaskCardStatus('projectStatus') === 'selecting' && availableProjects.length > 0}
      <!-- one list in the shared floating-surface style: the current project
           first and checked, then the rest in settings order -->
      <div class="project-popup" role="listbox" aria-label="Projects" bind:this={projectPopup} use:dismissOnOutsideInteraction>
        {#each pickerProjects as option (option.id ?? option.name)}
          <div
            class="project-option"
            class:current={isSameProject(project, option)}
            on:click={() => selectProject(option)}
            on:keydown={(e) => e.key === 'Enter' && selectProject(option)}
            tabindex="0"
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
    min-width: 180px;
    z-index: 30;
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
