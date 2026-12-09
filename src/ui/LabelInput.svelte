


<script lang='ts'>
    import AttributeValueSuggestions from './AttributeValueSuggestions.svelte';
    import type { AttributeValueSuggestion } from '../autoSuggestions/valueSuggestions';

    export let newLabel = '';
    // export let editingIndex = null;
    export let finishLabelEditing;
    export let commitLabelEditing: (updatedLabel: string) => void = () => {};
    export let inputElement: HTMLInputElement;
    export let showSuggestions = false;
    export let labels: string[] = [];

    let suggestionMenu: AttributeValueSuggestions;
    let suggestionsOpen = showSuggestions;

    function handleKeydown(event: KeyboardEvent) {
        const clearing = event.key === 'Enter' && newLabel.trim() === '';
        if (!clearing && suggestionsOpen && suggestionMenu?.handleKeydown(event)) return;
        if (!suggestionsOpen && showSuggestions && event.key === 'ArrowDown') {
            event.preventDefault();
            suggestionsOpen = true;
            return;
        }
        finishLabelEditing(event, newLabel);
    }

    function chooseSuggestion(suggestion: AttributeValueSuggestion) {
        // picking a suggestion (Enter, Tab or click) commits it: one Enter saves
        newLabel = suggestion.value;
        suggestionsOpen = false;
        commitLabelEditing(newLabel);
    }

    setTimeout(() => {
        if (inputElement) {
            inputElement.focus();  // Focus on the input element
            inputElement.select(); // Select all text inside the input element
        }
    }, 0);
</script>

<div class="task-card-label-input-container" class:suggestions-open={suggestionsOpen}>
    <div class="task-card-label-input-left-part">
        <span class="task-card-label-input-prefix">#</span>
    </div>
    <input
        type="text"
        class="task-card-label-input"
        bind:value={newLabel}
        bind:this={inputElement}
        title="Enter to save · Esc to cancel"
        on:focus={() => (suggestionsOpen = showSuggestions)}
        on:input={() => (suggestionsOpen = showSuggestions)}
        on:keydown|stopPropagation={handleKeydown}
        on:blur={() => commitLabelEditing(newLabel)}
    />
    {#if suggestionsOpen}
        <AttributeValueSuggestions
            bind:this={suggestionMenu}
            field="label"
            query={newLabel}
            {labels}
            includeDefaults={false}
            on:choose={(event) => chooseSuggestion(event.detail)}
            on:dismiss={() => (suggestionsOpen = false)}
        />
    {/if}
</div>


<style>
    /* a chip-sized field (21px pill, 10px sides like every chip); fill and
       accent ring come from the shared field rule in styles.css */
    .task-card-label-input-container {
        position: relative;
        display: flex;
        align-items: center;
        gap: 2px;
        box-sizing: border-box;
        height: 21px;
        padding: 0 10px;
        border-radius: 999px;
        font-size: var(--font-ui-smaller);
    }

    .task-card-label-input-left-part {
        display: flex;
        align-items: center;
    }

    .task-card-label-input-prefix {
        color: var(--text-accent);
        line-height: 1;
    }

    .task-card-label-input {
        display: inline-block;
        box-sizing: border-box;
        width: 100px;
        height: 100%;
        flex-grow: 1;
        margin: 0;
        padding: 0;
        border: none;
        border-radius: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        line-height: 1;
        white-space: nowrap;
    }

    .task-card-label-input:focus,
    .task-card-label-input:hover {
        outline: none;
        box-shadow: none;
        background: transparent;
    }
</style>
