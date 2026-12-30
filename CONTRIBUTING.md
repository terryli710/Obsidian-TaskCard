# Contributing to Task Card

**Something looks wrong?** [Open an issue](https://github.com/terryli710/Obsidian-TaskCard/issues) with your Obsidian version, your theme, the Markdown of the task, and a screenshot.

**Want to change the code?** Please open an issue first, so we agree on the change before you spend time on it. Then:

1. Fork the repository, and run `npm ci`.
2. Run `npm run dev`. It rebuilds `main.js` whenever you save.
3. To try your build, copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/task-card/` of a test vault. Please don't try it in the vault you work in.
4. Before you open a pull request, run `npm test`, `npx eslint .`, and `npm run build`.

A change to how a task is written back to a note needs a test, because it edits people's files. A visual change needs a screenshot in light and in dark mode. In `styles.css`, please don't use `!important` or `:has()`; the comment at the top of the file explains what to do instead.

This repository receives one commit per release. A pull request that is accepted goes into the next release.
