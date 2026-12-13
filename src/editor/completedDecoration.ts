import { Component, type App } from 'obsidian';

export const DONE_DECORATION_VAR = '--taskcard-done-decoration';

type DecorationStyle = Pick<
  CSSStyleDeclaration,
  'color' | 'textDecorationColor' | 'textDecorationLine' | 'textDecorationStyle' | 'textDecorationThickness'
>;

/** A `text-decoration` value that redraws a computed one on another element.
 * A colour equal to the text colour is left out, so each piece of the line is
 * struck in its own ink. */
export function decorationValue(style: DecorationStyle): string {
  const line = style.textDecorationLine;
  if (!line || line === 'none') return 'none';
  const color = style.textDecorationColor === style.color ? '' : style.textDecorationColor;
  return [line, style.textDecorationStyle, style.textDecorationThickness, color].filter(Boolean).join(' ');
}

/** What the active theme draws on a plain finished task in Live Preview. */
function readThemeDecoration(body: HTMLElement): string {
  const editor = body.createDiv({ cls: 'markdown-source-view cm-s-obsidian mod-cm6 is-live-preview' });
  editor.hidden = true;
  const line = editor.createDiv({
    cls: 'cm-line HyperMD-list-line HyperMD-list-line-1 HyperMD-task-line',
    attr: { 'data-task': 'x' }
  });
  const value = decorationValue(getComputedStyle(line));
  editor.remove();
  return value;
}

/**
 * Keeps finished TaskCard lines in the editor looking like the theme's own
 * finished tasks. Some themes turn the strike off through Obsidian's
 * --checklist-done-decoration variable, others (Things, Blue Topaz) override
 * the line's rule and leave the variable alone. styles.css has to replace the
 * line's decoration to strike it piece by piece, so the theme's answer is read
 * from a plain line and handed over as a variable.
 */
export class CompletedDecorationSync extends Component {
  private readonly bodies = new Set<HTMLElement>();

  constructor(private readonly app: App) {
    super();
  }

  onload(): void {
    const { workspace } = this.app;
    // css-change: theme, snippet or light/dark. layout-change: popout windows,
    // and theme options that only switch a class on the body.
    this.registerEvent(workspace.on('css-change', () => this.sync()));
    this.registerEvent(workspace.on('layout-change', () => this.sync()));
    workspace.onLayoutReady(() => this.sync());
  }

  onunload(): void {
    for (const body of this.bodies) body.style.removeProperty(DONE_DECORATION_VAR);
    this.bodies.clear();
  }

  private sync(): void {
    const value = readThemeDecoration(document.body);
    this.bodies.clear();
    this.bodies.add(document.body);
    this.app.workspace.iterateAllLeaves((leaf) => {
      this.bodies.add(leaf.view.containerEl.ownerDocument.body);
    });
    for (const body of this.bodies) {
      if (body.style.getPropertyValue(DONE_DECORATION_VAR) !== value) {
        body.style.setProperty(DONE_DECORATION_VAR, value);
      }
    }
  }
}
