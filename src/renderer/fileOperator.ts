import { App, TFile } from 'obsidian';
import { replaceQueryBlock } from '../query/queryBlock';
import type { QueryBlockMatch } from '../query/queryBlock';
import TaskCardPlugin from '..';

export class FileWriteConflict extends Error {}

export interface FileSourceExpectation {
  source: string;
  resolveSpan?: (lines: string[]) => [number, number] | null;
}

export class FileOperator {
  app: App;
  plugin: TaskCardPlugin;

  constructor(plugin: TaskCardPlugin, app: App) {
    this.plugin = plugin;
    this.app = app;
  }

  /**
   * getAbstractFileByPath returns a TFile or a TFolder. Casting a folder to
   * TFile and handing it to vault.read/modify fails deep inside Obsidian
   * rather than here, so narrow properly and treat "not a file" the same as
   * "not found" — every caller already handles null.
   */
  private getMarkdownFile(filePath: string): TFile | null {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    return file instanceof TFile ? file : null;
  }

  async getFileContent(filePath: string): Promise<string | null> {
    const file = this.getMarkdownFile(filePath);
    if (!file) return null;
    return await this.app.vault.read(file);
  }

  async getFileLines(filePath: string): Promise<string[] | null> {
    const content = await this.getFileContent(filePath);
    if (content == null) return null; // '' is a valid (empty) file
    return content.split('\n');
  }
  
  async getLineFromFile(filePath: string, lineNumber: number): Promise<string | null> {
    const fileLines = await this.getFileLines(filePath);
    if (!fileLines || lineNumber < 1 || fileLines.length < lineNumber) return null;
    return fileLines[lineNumber - 1];
  }

  async getMarkdownBetweenLines(
    filePath: string,
    lineStart: number,
    lineEnd: number
  ): Promise<string | null> {
    const fileLines = await this.getFileLines(filePath);
    if (!fileLines) return null;
    return fileLines.slice(lineStart, lineEnd).join('\n');
  }

  // Display-only reads are served from Obsidian's cache (which falls back to
  // a disk read when stale). The render path must stay off disk I/O: a disk
  // read yields to the event loop long enough for the browser to paint the
  // raw section HTML, which is the visible "blink" when a card re-renders
  // after its own write-back. The task index refresh (PositionedTaskCache) also
  // reads here: the index is not a write path, and Dataview builds its positions
  // from Obsidian's cached content, so cachedRead is the content they refer to.
  // Writes use vault.process for atomic read-modify-write.
  async getFileContentForDisplay(filePath: string): Promise<string | null> {
    const file = this.getMarkdownFile(filePath);
    if (!file) return null;
    return await this.app.vault.cachedRead(file);
  }

  async getFileLinesForDisplay(filePath: string): Promise<string[] | null> {
    const content = await this.getFileContentForDisplay(filePath);
    if (content == null) return null; // '' is a valid (empty) file
    return content.split('\n');
  }

  async getMarkdownBetweenLinesForDisplay(
    filePath: string,
    lineStart: number,
    lineEnd: number
  ): Promise<string | null> {
    const content = await this.getFileContentForDisplay(filePath);
    if (content == null) return null;
    return content.split('\n').slice(lineStart, lineEnd).join('\n');
  }

  async updateFile(
    filePath: string,
    newContent: string,
    lineStart: number,
    lineEnd: number,
    expectedBlock?: QueryBlockMatch,
    expectedSource?: FileSourceExpectation
  ): Promise<void> {
    const file = this.getMarkdownFile(filePath);
    if (expectedBlock) {
      if (!file) throw new Error("Query file not found.");
      await this.app.vault.process(file, content => replaceQueryBlock(content, newContent, lineStart, expectedBlock));
      return;
    }
    if (!file) {
      if (expectedSource) throw new FileWriteConflict('Task file not found.');
      return;
    }
    await this.app.vault.process(file, content => {
      const lines = content.split('\n');
      const span = expectedSource?.resolveSpan
        ? expectedSource.resolveSpan(lines) : [lineStart, lineEnd];
      if (!span || (expectedSource &&
          lines.slice(span[0], span[1]).join('\n') !== expectedSource.source)) {
        throw new FileWriteConflict('Task source changed before saving.');
      }
      lines.splice(span[0], span[1] - span[0], newContent);
      return lines.join('\n');
    });
  }

  async updateLineInFile(
    filePath: string, lineNumber: number, newContent: string, expectedSource?: string
  ): Promise<void> {
    const file = this.getMarkdownFile(filePath);
    if (!file) {
      if (expectedSource !== undefined) throw new FileWriteConflict('Task file not found.');
      return;
    }
    await this.app.vault.process(file, content => {
      const lines = content.split('\n');
      if (expectedSource !== undefined && lines[lineNumber - 1] !== expectedSource) {
        throw new FileWriteConflict('Task source changed before saving.');
      }
      lines[lineNumber - 1] = newContent;
      return lines.join('\n');
    });
  }

  /**
   * Replace individual lines inside one atomic vault.process. An edit applies
   * only at its own (0-based) index, and only if that line still equals
   * `expected` and `isSafe` (when given) accepts it against the latest lines.
   * There is no relocation: a line that moved or changed is skipped, so an
   * edit can never land on a different line with identical text. Returns the
   * edits that were applied. A missing file applies nothing.
   */
  async replaceLines(
    filePath: string,
    edits: Array<{ line: number; expected: string; replacement: string }>,
    isSafe?: (lines: string[], index: number) => boolean
  ): Promise<Array<{ line: number; expected: string; replacement: string }>> {
    const file = this.getMarkdownFile(filePath);
    if (!file || edits.length === 0) return [];
    let applied: Array<{ line: number; expected: string; replacement: string }> = [];
    await this.app.vault.process(file, content => {
      applied = [];
      const lines = content.split('\n');
      const original = [...lines];
      for (const edit of edits) {
        if (original[edit.line] !== edit.expected) continue;
        if (isSafe && isSafe(original, edit.line) === false) continue;
        lines[edit.line] = edit.replacement;
        applied.push(edit);
      }
      return applied.length === 0 ? content : lines.join('\n');
    });
    return applied;
  }

  getAllFilesAndFolders(): string[] {
    const mdFiles = this.app.vault.getMarkdownFiles();
    const mdPaths = mdFiles.map((file) => file.path);

    // Initialize a Set to store the unique relative paths
    let relativePaths: Set<string> = new Set();
    // Loop through each Markdown file to get its path relative to the root
    mdPaths.forEach((relativePath) => {
      relativePaths.add(relativePath);
      
      // Add folders in between
      let folderPath = '';
      const pathParts = relativePath.split('/');
      for (let i = 0; i < pathParts.length - 1; i++) {
        folderPath += pathParts[i] + '/';
        relativePaths.add(folderPath);
      }
    });
    
    // Convert the Set back to an array of strings
    return Array.from(relativePaths);
  }

  getVaultRoot(): string {
    return this.app.vault.getRoot().path;
  }

}
