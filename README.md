# Task Card

**See your tasks clearly.**

If you manage tasks in Obsidian, Task Card turns your Markdown tasks into cards without compromise. You can expand them, complete them, and gather them into a list or matrix. Meanwhile, your notes stay in plain Markdown.

![Add #TaskCard to a task and it becomes a card.](assets/readme/hero.gif)

**Install:** In Obsidian, open **Settings → Community plugins → Browse**, search for **Task Card**, click **Install**, and then **Enable**. Query lists and the matrix also require [Dataview](https://github.com/blacksmithgu/obsidian-dataview).

[Open in Obsidian](obsidian://show-plugin?id=task-card) · [Community page](https://community.obsidian.md/plugins/task-card) · [Latest release](https://github.com/terryli710/Obsidian-TaskCard/releases/latest) · [中文](README.zh-CN.md)

## Make a task card

Add `#TaskCard` to any Obsidian task:

```markdown
- [ ] Book a weekend away #TaskCard
```

Click to expand the task card and check off subtasks. Don't like #TaskCard? You can change it to any tag you want.

## From one line to a full card

![Click + on a card to add a due date, a time, a duration, a priority, a project, a label and a repeat rule, then write subtasks in the description](assets/readme/grow.gif)

Just click the + on the card to directly add a date, time, duration, priority, project, label, and repeat rule. Add checkboxes in the description to create subtasks.

## Open a card, check it off

![Open a card, check off a subtask, and the note stays in sync](assets/readme/edit.gif)

The card brings together the next step, due date, and other task details. Task description, subtasks, and progress are all right there. Every change you make on the card maps one-to-one to your Markdown note.

```markdown
- [ ] Plan a long weekend in Kyoto #TaskCard #travel [due:: 2026-12-17] [project:: Japan Trip]
    - [x] Save the train tickets
    - [ ] Reserve the riverside ryokan
    - [ ] Map a quiet morning walk
```

## An elegant task list

![A list grouped by project.](assets/readme/list.gif)

Add a `taskcard` code block to any note to gather all your tasks together. You can customize the filtering, grouping, and sorting. Complete tasks directly from the list, or jump straight to the note where a task lives.

````markdown
```taskcard
project: ["Japan Trip", "Studio"]
completed: [false]
groupBy: "project"
sortBy: "due"
```
````

Click **Edit** to customize your task form.

## Eisenhower matrix

![A four-quadrant matrix: important and urgent, important but not urgent, urgent but not important, neither.](assets/readme/matrix.gif)

Just add `display: "matrix"` to display your tasks as an Eisenhower matrix. We can sort tasks into four categories: Do, Plan, Delegate and Delete. By setting properties on your tasks, you can define them as important or urgent. (The criteria: a task is important if its priority is high or highest; it is urgent if it is overdue, due today, or due within the urgency window. The urgency window defaults to 3 days and can be changed in the Task Card settings. Tasks without a date are never urgent.)

## Editing a note? Just write Markdown

![Type a task with fields in Live Preview; the fields turn into small chips](assets/readme/chips.gif)

In Live Preview, projects, dates, and repeat rules appear as small chips next to the text, keeping your notes readable as you write. You can also use a command to add tasks quickly: try the **Quick add task** command and type a natural language task, like `Review the draft tomorrow 3pm for 1h !high #writing @Studio every week`.

## Your theme. Your tasks.

![The same cards in eight Obsidian themes, light and dark, one after another](assets/readme/themes.gif)

Task Card pulls its colors and fonts directly from your Obsidian theme. We have adapted it for the vast majority of themes, so your vault looks beautiful and consistent.

## Still plain Markdown underneath

```markdown
- [ ] Book flights to Tokyo #travel #TaskCard [priority:: high] [due:: 2026-12-16] [project:: Japan Trip] ^tc-b3xr9d
```

- **Your notes stay yours.** Fields use Dataview inline fields, labels are just normal #hashtags, and task identity uses Obsidian's block IDs. Even if you delete the Task Card plugin, your tasks remain completely readable.
- **Existing tasks just work.** Tasks from the [Tasks plugin](https://github.com/obsidian-tasks-group/obsidian-tasks) keep their original emoji or Dataview fields until you edit them through a card.
- **Recurring tasks create themselves.** When you complete a repeating task, Task Card generates the next one using the Tasks recurrence syntax.

## Manual install

Download `plugin-release.zip` from the [latest release](https://github.com/terryli710/Obsidian-TaskCard/releases/latest), put `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/task-card/`, and then enable Task Card.

## Questions

**Does it work on mobile?** Yes, both desktop and mobile versions of Obsidian are supported.

**Do I need Dataview?** It is only needed for query lists and the matrix. Single cards do not need it.

**Can I migrate older Task Card tasks?** Run **Migrate legacy tasks to the new format** in the command palette.

**My theme looks off.** [Open an issue](https://github.com/terryli710/Obsidian-TaskCard/issues) with the theme name and a screenshot.

## About this project

Task Card has been developed and maintained by one person since 2023. Pull requests are welcome.

[Apache 2.0 license](LICENSE)
