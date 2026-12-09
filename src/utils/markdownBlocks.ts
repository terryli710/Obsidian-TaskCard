import MarkdownIt from 'markdown-it';

/** Core stages that only fill or rewrite inline children. Block structure
 * (token types and source line maps) is fixed once the 'block' stage runs. */
export const INLINE_CORE_STAGES = ['inline', 'linkify', 'replacements', 'smartquotes', 'text_join'];

/** A markdown-it instance for callers that read only block tokens' `type`
 * and `map`. Skipping inline tokenization leaves those identical and saves
 * about a tenth of a task index pass. Never read `children` from its output.
 */
export function blockStructureParser(): MarkdownIt {
  const parser = new MarkdownIt();
  parser.core.ruler.disable(INLINE_CORE_STAGES);
  return parser;
}
