<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type { Project } from '../taskModule/project';
  import {
    buildAttributeValueSuggestions,
    type AttributeValueKey,
    type AttributeValueSuggestion
  } from '../autoSuggestions/valueSuggestions';
  import { openSurface } from './openSurface';

  export let field: AttributeValueKey;
  export let query = '';
  export let projects: Project[] = [];
  export let labels: string[] = [];
  export let includeDefaults = true;

  const dispatch = createEventDispatcher<{
    choose: AttributeValueSuggestion;
    dismiss: void;
  }>();

  let suggestions: AttributeValueSuggestion[] = [];
  let selectedIndex = 0;
  let lastSignature = '';

  $: {
    suggestions = buildAttributeValueSuggestions(field, query, {
      projects,
      labels,
      includeDefaults
    });
    const signature = suggestions.map((suggestion) => suggestion.value).join('\u0000');
    if (signature !== lastSignature) {
      selectedIndex = 0;
      lastSignature = signature;
    }
  }

  // a label that does not exist yet is still saved by Enter, so say that instead of "no match"
  $: newLabel = field === 'label' ? query.trim().replace(/^#/, '') : '';
  $: emptyText = newLabel ? `Enter to add #${newLabel}` : 'No matching values';

  function choose(suggestion: AttributeValueSuggestion) {
    dispatch('choose', suggestion);
  }

  export function handleKeydown(event: KeyboardEvent): boolean {
    if (event.key === 'Escape') {
      event.preventDefault();
      dispatch('dismiss');
      return true;
    }
    if (suggestions.length === 0) return false;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      selectedIndex = (selectedIndex + direction + suggestions.length) % suggestions.length;
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      choose(suggestions[selectedIndex]);
      return true;
    }
    return false;
  }
</script>

<div class="task-card-value-suggestions" role="listbox" aria-label={`${field} suggestions`} use:openSurface>
  {#if suggestions.length > 0}
    {#each suggestions as suggestion, index}
      <button
        type="button"
        class="task-card-value-suggestion"
        class:selected={index === selectedIndex}
        class:parsed={suggestion.kind === 'date-preview' || suggestion.kind === 'value-preview'}
        role="option"
        aria-selected={index === selectedIndex}
        on:mouseenter={() => (selectedIndex = index)}
        on:mousedown|preventDefault={() => choose(suggestion)}
      >
        {#if suggestion.color}
          <span class="suggestion-color" style={`background-color: ${suggestion.color}`} />
        {/if}
        <span class="suggestion-label">{suggestion.accentText ?? suggestion.displayText}</span>
        {#if suggestion.hint}
          <span class="suggestion-hint">{suggestion.hint}</span>
        {/if}
      </button>
    {/each}
  {:else}
    <div class="task-card-value-suggestion empty">{emptyText}</div>
  {/if}
  <div class="task-card-value-suggestion-footer">
    <span>↑↓ navigate</span>
    <span>Enter/Tab choose</span>
  </div>
</div>

<style>
  /* surface and row come from the shared floating-surface rules in
     styles.css; only placement and the suggestion-specific parts live here */
  .task-card-value-suggestions {
    position: absolute;
    z-index: 30;
    top: calc(100% + var(--tc-float-offset));
    left: 0;
    min-width: 210px;
    max-width: min(280px, calc(100vw - 32px));
    overflow: hidden;
  }

  .task-card-value-suggestion {
    min-width: 0;
    overflow: hidden;
  }

  /* the value Enter will apply: accent ink; selection stays the neutral fill */
  .task-card-value-suggestion.parsed {
    color: var(--text-accent);
    font-weight: 600;
  }

  .task-card-value-suggestion.empty {
    color: var(--text-muted);
    cursor: default;
  }

  .task-card-value-suggestion.empty:hover {
    background-color: transparent;
  }

  .suggestion-color {
    width: 8px;
    height: 8px;
    flex: 0 0 auto;
    border-radius: 999px;
  }

  .suggestion-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .suggestion-hint {
    max-width: 46%;
    margin-left: auto;
    overflow: hidden;
    flex: 0 1 auto;
    color: var(--text-muted);
    font-weight: 400;
    text-overflow: ellipsis;
  }

  /* footer text lines up with the row text above it */
  .task-card-value-suggestion-footer {
    display: flex;
    justify-content: space-between;
    gap: var(--tc-row-gap);
    margin: var(--tc-float-pad) calc(-1 * var(--tc-float-pad)) 0;
    padding: 6px calc(var(--tc-float-pad) + var(--tc-row-pad-x)) 2px;
    border-top: 1px solid var(--tc-float-border);
    color: var(--text-faint);
    font-size: var(--font-ui-smaller);
    line-height: 1.2;
    white-space: nowrap;
  }
</style>
