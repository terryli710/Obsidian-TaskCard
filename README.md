# Task Card

**See your tasks clearly.**

Task Card turns the Markdown tasks in your Obsidian notes into cards you can open, edit, check off, and gather into a list or matrix, while your notes stay plain Markdown.

![Type a task with #TaskCard, switch to Reading view, and it is a card. Open it and add a due date.](assets/readme/first-card.gif)

**Install:** In Obsidian, open **Settings → Community plugins**. If they are off, click **Exit Restricted mode** (**Turn on community plugins** in older versions). Click **Browse**, search for **Task Card**, click **Install** and then **Enable**, and close the settings. Query lists and the matrix also require [Dataview](https://github.com/blacksmithgu/obsidian-dataview).

[Open in Obsidian](obsidian://show-plugin?id=task-card) · [Community page](https://community.obsidian.md/plugins/task-card) · [Latest release](https://github.com/terryli710/Obsidian-TaskCard/releases/latest) · [中文](README.zh-CN.md)

## Your first card in 60 seconds

1. Add `#TaskCard` to a task in any note:

   ```markdown
   - [ ] Book a weekend away #TaskCard
   ```

2. Switch the note to Reading view: press **Ctrl+E** (**Cmd+E** on a Mac), or click the book icon at the top right of the note. The task is now a card.
3. Click the card to open it, then click **+** at its bottom right to add a due date, a project, or a description. For a date, type something like `friday` and press Enter.

A closed card shows the title, the scheduled time, and the progress of its subtasks; open it to see the due date and the rest. Press the keys from step 2 again to go back to writing. While you write, the task stays a line of text, and the tag shows only when your cursor is on it. Don't like #TaskCard? You can change it to any tag you want in the Task Card settings.

## From one line to a full card

![Click + on a card to add a due date, a time, a duration, a priority, a project, a label and a repeat rule, then write subtasks in the description](assets/readme/grow.gif)

Open a card and click **+** to add a date, duration, priority, project, label, or repeat rule. **Due** is the deadline, and **Scheduled** is when you plan to do it. Both also take a time, like `friday 3pm`. To create subtasks, start each line of the description with `- [ ]`.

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

Click **Edit** below the list to change these options in a form.

## Eisenhower matrix

![A four-quadrant matrix: important and urgent, important but not urgent, urgent but not important, neither.](assets/readme/matrix.gif)

Just add `display: "matrix"` to display your tasks as an Eisenhower matrix. We can sort tasks into four categories: Do, Plan, Delegate and Delete. By setting properties on your tasks, you can define them as important or urgent. (The criteria: a task is important if its priority is high or highest; it is urgent if it is overdue, due today, or due within the urgency window. The urgency window defaults to 3 days and can be changed in the Task Card settings. Tasks without a date are never urgent.)

## Editing a note? Just write Markdown

![Type a task with fields in Live Preview; the fields turn into small chips](assets/readme/chips.gif)

In Live Preview, projects, dates, and repeat rules appear as small chips next to the text, keeping your notes readable as you write. You can also use a command to add tasks quickly: try the **Quick add task** command and type a natural language task, like `Review the draft tomorrow 3pm for 1h !high #writing @Studio every week`. The task goes into the note you have open, and the date becomes its due date. (`@Studio` works once Studio is one of your projects. You add projects from a card or in the Task Card settings.)

## Your theme. Your tasks.

![The same cards in eight Obsidian themes, light and dark, one after another](assets/readme/themes.gif)

Task Card pulls its colors and fonts directly from your Obsidian theme. We have adapted it for the vast majority of themes, so your vault looks beautiful and consistent.

## Still plain Markdown underneath

```markdown
- [ ] Book flights to Tokyo #travel #TaskCard [priority:: high] [due:: 2026-12-16] [project:: Japan Trip] ^tc-b3xr9d
```

- **Your notes stay yours.** Fields use Dataview inline fields, labels are just normal #hashtags. The first time you edit a card, its line also gets a short ID at the end, like `^tc-b3xr9d`, which is an Obsidian block ID. Even if you delete the Task Card plugin, your tasks remain completely readable.
- **Existing tasks just work.** Tasks from the [Tasks plugin](https://github.com/obsidian-tasks-group/obsidian-tasks) keep their original emoji or Dataview fields until you edit them through a card. Ticking a task keeps its format too.
- **Recurring tasks create themselves.** When you complete a repeating task, Task Card generates the next one using the Tasks recurrence syntax.

## Manual install

Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/terryli710/Obsidian-TaskCard/releases/latest), and put them into the folder `.obsidian/plugins/task-card/` in your vault. Create the folder if it does not exist; `.obsidian` is a hidden folder. Restart Obsidian, open **Settings → Community plugins**, click **Exit Restricted mode** if community plugins are off, and turn on Task Card.

## Questions

**Does it work on mobile?** Yes, both desktop and mobile versions of Obsidian are supported.

**Do I need Dataview?** It is only needed for query lists and the matrix. Single cards do not need it.

**Can I migrate older Task Card tasks?** Run **Migrate legacy tasks to the new format** in the command palette.

**My theme looks off.** [Open an issue](https://github.com/terryli710/Obsidian-TaskCard/issues) with the theme name and a screenshot.

## About this project

Task Card has been developed and maintained by one person since 2023. Pull requests are welcome.

[Apache 2.0 license](LICENSE)
