# Task Card

**把你的任务清楚展示给你。**

如果你在 Obsidian 里面管理任务，那么不用做任何妥协，Task Card 可以把你的 Markdown 格式任务变成卡片。你可以自由展开、完成，还可以汇总成列表或者矩阵。而你的笔记，依然保持纯 Markdown 格式。

![只需在任务上加 #TaskCard，它就会变成一张卡片。](assets/readme/hero.gif)

**安装：** 在 Obsidian 中打开 **设置 → 第三方插件 → 浏览**，搜索 **Task Card**，点 **安装**，再点 **启用**。查询列表和矩阵还需要安装 [Dataview](https://github.com/blacksmithgu/obsidian-dataview)。

[在 Obsidian 中打开](obsidian://show-plugin?id=task-card) · [插件主页](https://community.obsidian.md/plugins/task-card) · [最新版本](https://github.com/terryli710/Obsidian-TaskCard/releases/latest) · [English](README.md)

## 建立一个任务卡片

在任何 Obsidian 任务里面，加上 `#TaskCard`：

```markdown
- [ ] Book a weekend away #TaskCard
```

点击可以展开任务卡，还可以完成子任务。不喜欢 #TaskCard？你可以改成任何标签。

## 从一行任务，到一张完整的卡片

![点击卡片上的 +，依次加上截止日期、时间、时长、优先级、项目、标签和重复规则，然后在描述里写下子任务](assets/readme/grow.gif)

只需点击卡片上的 +，就能直接加上日期、时间、时长、优先级、项目、标签和重复规则；在描述里写上复选框，就是子任务。

## 展开卡片，勾选完成

![展开卡片，完成子任务，笔记无缝同步](assets/readme/edit.gif)

卡片整合了下一步、截止日期和其他任务细节。任务描述、子任务、任务进度，一应俱全。卡片的所有改动都跟 Markdown 笔记一一对应。

```markdown
- [ ] Plan a long weekend in Kyoto #TaskCard #travel [due:: 2026-12-17] [project:: Japan Trip]
    - [x] Save the train tickets
    - [ ] Reserve the riverside ryokan
    - [ ] Map a quiet morning walk
```

## 优雅的任务列表

![把列表按项目分组。](assets/readme/list.gif)

在任意笔记里加入 `taskcard` 代码块，就能把你的所有任务汇总到一起。筛选、分组、排序，都可以定制。可以直接完成任务，也可以跳转到任务所在的笔记。

````markdown
```taskcard
project: ["Japan Trip", "Studio"]
completed: [false]
groupBy: "project"
sortBy: "due"
```
````

点击 Edit，定制你的任务表单。

## 艾森豪威尔矩阵

![四象限矩阵：重要而紧急、重要不紧急、紧急不重要、不紧急不重要。](assets/readme/matrix.gif)

只需加上 `display: "matrix"`，就可以显示成艾森豪威尔矩阵。我们可以把任务划分成 Do（马上做）、Plan（计划做）、Delegate（交给别人）和 Delete（删掉）四类。通过给你的任务设置属性，你可以把它们定义成重要，或者紧急。（具体标准：优先级为高或最高的任务算重要；已逾期、今天到期或在紧急窗口内到期的任务算紧急，紧急窗口默认 3 天，可以在 Task Card 设置里修改；没有日期的任务不算紧急。）

## 编辑笔记，你只需要正常写 Markdown

![在实时预览里输入一条带字段的任务，字段变成小标签](assets/readme/chips.gif)

在实时预览模式下，项目、日期和重复规则会显示成文字旁边的小标签，写的时候笔记依然可读。当然，也可以用命令去快速添加任务：试试 **Quick add task** 命令，然后输入自然语言任务，比如 `Review the draft tomorrow 3pm for 1h !high #writing @Studio every week`。

## 你的主题，你的任务

![同一组卡片依次换上八个 Obsidian 主题，有浅色也有深色](assets/readme/themes.gif)

Task Card 的颜色和字体都来自你的 Obsidian 主题。我们完成了绝大多数主题的适配，让你的 vault 看起来美观且统一。

## 底层依然是纯 Markdown

```markdown
- [ ] Book flights to Tokyo #travel #TaskCard [priority:: high] [due:: 2026-12-16] [project:: Japan Trip] ^tc-b3xr9d
```

- **笔记始终属于你。** 字段用的是 Dataview 行内字段，标签就是普通的 #标签，任务身份用的是 Obsidian 的块 ID。即使你删掉了 Task Card 插件，你的任务依然完全可读。
- **已有任务无缝应用。** [Tasks 插件](https://github.com/obsidian-tasks-group/obsidian-tasks) 的任务保留原来的 emoji 或 Dataview 字段，直到你通过卡片编辑它。
- **重复任务自动生成。** 完成一条重复任务，Task Card 会按 Tasks 的重复语法生成下一条。

## 手动安装

从 [最新版本](https://github.com/terryli710/Obsidian-TaskCard/releases/latest) 下载 `plugin-release.zip`，把 `main.js`、`manifest.json` 和 `styles.css` 放进 `.obsidian/plugins/task-card/`，然后启用 Task Card。

## 常见问题

**手机上能用吗？** 能，桌面端和移动端的 Obsidian 都支持。

**一定要装 Dataview 吗？** 只有查询列表和矩阵需要。单张卡片不需要。

**旧版 Task Card 的任务能迁移吗？** 在命令面板里运行 **Migrate legacy tasks to the new format**。

**我的主题显示不对。** 请 [提交 issue](https://github.com/terryli710/Obsidian-TaskCard/issues)，附上主题名和截图。

## 关于这个项目

Task Card 从 2023 年起由一个人开发和维护。欢迎提交 PR。

[Apache 2.0 许可证](LICENSE)
