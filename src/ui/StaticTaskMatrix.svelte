<script lang="ts">
    import { PositionedObsidianTask } from "../taskModule/task";
    import StaticTaskItem from './StaticTaskItem.svelte';
    import TaskCardPlugin from "..";
    import { SettingStore } from "../settings";
    import { matrixQuadrant, type MatrixQuadrant } from "../query/matrixQuadrant";
    import { moment } from "../utils/obsidianMoment";
    import { onDestroy } from "svelte";

    export let taskList: PositionedObsidianTask[];
    export let plugin: TaskCardPlugin;

    // Quadrants: important = priority 1 or 2; urgent = overdue, due today, or
    // due within the urgency window (setting); undated tasks are never urgent.
    // One categorization per render pass feeds both the counts and the lists.
    // `today` makes the local date a reactive dependency: urgency shifts at
    // midnight (also after sleep/resume) without waiting for a task refresh.
    let today = moment().format('YYYY-MM-DD');
    const dayTimer = window.setInterval(() => {
        const current = moment().format('YYYY-MM-DD');
        if (current !== today) today = current;
    }, 60_000);
    onDestroy(() => window.clearInterval(dayTimer));

    $: urgentWithinDays = $SettingStore.displaySettings.urgentWithinDays;
    $: categorized = categorize(taskList ?? [], urgentWithinDays, today);
    $: counts = countQuadrants(categorized);

    // `_day` is only the reactive dependency above; `now` is read fresh
    function categorize(tasks: PositionedObsidianTask[], withinDays: number, _day: string) {
        const now = moment();
        return tasks.map((task) => ({ task, quadrant: matrixQuadrant(task, now, withinDays) }));
    }

    function countQuadrants(items: { task: PositionedObsidianTask; quadrant: MatrixQuadrant }[]) {
        const result = {
            do: { count: 0, completedTasks: 0 },
            plan: { count: 0, completedTasks: 0 },
            delegate: { count: 0, completedTasks: 0 },
            delete: { count: 0, completedTasks: 0 }
        };
        for (const { task, quadrant } of items) {
            result[quadrant].count += 1;
            if (task.completed) result[quadrant].completedTasks += 1;
        }
        return result;
    }
</script>

<div class="static-task-matrix">
    <div class="matrix-container">
        <div class="category do">
            <div class="category-head">
                <div class="category-title">Do</div>
                <div class="category-count" title="Completed tasks / tasks in this quadrant">{counts.do.completedTasks}/{counts.do.count}</div>
            </div>
            <div class="task-list">
                <ul class="contain-task-list has-list-bullet">
                {#each categorized as { task: taskItem, quadrant }}
                    {#if quadrant === "do"}
                    <StaticTaskItem {taskItem} {plugin} compact={true} on:completionChange />
                    {/if}
                {/each}
                </ul>
            </div>
        </div>
        <div class="category plan">
            <div class="category-head">
                <div class="category-title">Plan</div>
                <div class="category-count" title="Completed tasks / tasks in this quadrant">{counts.plan.completedTasks}/{counts.plan.count}</div>
            </div>
            <div class="task-list">
                <ul class="contain-task-list has-list-bullet">
                {#each categorized as { task: taskItem, quadrant }}
                    {#if quadrant === "plan"}
                    <StaticTaskItem {taskItem} {plugin} compact={true} on:completionChange />
                    {/if}
                {/each}
                </ul>
            </div>
        </div>
        <div class="category delegate">
            <div class="category-head">
                <div class="category-title">Delegate</div>
                <div class="category-count" title="Completed tasks / tasks in this quadrant">{counts.delegate.completedTasks}/{counts.delegate.count}</div>
            </div>
            <div class="task-list">
                <ul class="contain-task-list has-list-bullet">
                {#each categorized as { task: taskItem, quadrant }}
                    {#if quadrant === "delegate"}
                    <StaticTaskItem {taskItem} {plugin} compact={true} on:completionChange />
                    {/if}
                {/each}
                </ul>
            </div>
        </div>
        <div class="category delete">
            <div class="category-head">
                <div class="category-title">Delete</div>
                <div class="category-count" title="Completed tasks / tasks in this quadrant">{counts.delete.completedTasks}/{counts.delete.count}</div>
            </div>
            <div class="task-list">
                <ul class="contain-task-list has-list-bullet">
                {#each categorized as { task: taskItem, quadrant }}
                    {#if quadrant === "delete"}
                    <StaticTaskItem {taskItem} {plugin} compact={true} on:completionChange />
                    {/if}
                {/each}
                </ul>
            </div>
        </div>
    </div>
</div>


<style>

    *, *::before, *::after {
        box-sizing: border-box;
    }

    .static-task-matrix {
        container: taskcard-matrix / inline-size;
    }

    .matrix-container {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0;
        max-width: 100%;
        overflow-x: hidden;
    }

    .category {
        min-width: 0;
        padding: 8px 10px;
        background: none;
        border: none;
        border-radius: 0;
    }

    /* The query wrapper owns the gap above the footer divider. */
    .category.delegate,
    .category.delete {
        padding-bottom: 0;
    }

    .category.do,
    .category.plan {
        border-bottom: 1px solid var(--background-modifier-border);
    }

    .category.do,
    .category.delegate {
        border-right: 1px solid var(--background-modifier-border);
    }

    /* Phones and narrow panes: two columns leave about ten characters per
       title, so the quadrants stack in priority order instead. */
    @container taskcard-matrix (max-width: 520px) {
        .matrix-container {
            grid-template-columns: minmax(0, 1fr);
        }

        .category.do,
        .category.delegate {
            border-right: none;
        }

        .category.delegate {
            padding-bottom: 8px;
            border-bottom: 1px solid var(--background-modifier-border);
        }
    }

    .category-head {
        display: flex;
        align-items: baseline;
        padding: 0 2px 4px;
    }

    .category-title {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.08em;
    }

    .category-count {
        margin-left: auto;
        color: var(--text-faint);
        font-size: var(--font-ui-smaller);
        font-variant-numeric: tabular-nums;
    }

    .category.do .category-title {
        color: var(--color-red);
    }

    .category.plan .category-title {
        color: var(--color-cyan);
    }

    .category.delegate .category-title {
        color: var(--color-orange);
    }

    .category.delete .category-title {
        color: var(--text-muted);
    }

    .task-list {
        width: 100%;
        max-height: 250px;
        overflow-x: hidden;
        overflow-y: auto;
    }

    .task-list :global(li.obsidian-taskcard + li.obsidian-taskcard) {
        margin-top: 0;
        border-top: 1px solid var(--background-modifier-border);
    }
</style>
