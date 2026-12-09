import { escapeRegExp } from '../utils/regexUtils';
import { protectMarkdownSyntax } from '../utils/markdownSyntax';

/**
 * Legacy v1 notation detection shared by the parser and the validator, so the
 * two cannot disagree about what is real legacy notation and what is literal
 * text (code spans, comments, highlights, links...).
 */

const V1_HIDDEN_SPAN = /<span( class="[^"]+")? style="display:none">\{.*\}<\/span>/;

/** The v1 hidden-JSON span of a task line, when it is not literal text. */
export function findV1HiddenSpan(firstLine: string): RegExpExecArray | null {
  const span = V1_HIDDEN_SPAN.exec(firstLine);
  if (!span) return null;
  // Mask the span with non-space filler, not spaces: blank content would break
  // constructs around it (a highlight needs non-space text), hiding that the
  // span sits inside one.
  const withoutSpan = firstLine.slice(0, span.index) + 'x'.repeat(span[0].length) +
    firstLine.slice(span.index + span[0].length);
  return protectMarkdownSyntax(withoutSpan).contains(span.index) ? null : span;
}

/**
 * The `%%* key: value *%%` attribute matches of a task line, exactly as the
 * parser extracts them: matched on the protected text, where only the legacy
 * notation itself is exempt from the `%%...%%` comment protection.
 */
export function findLegacyAttributeMatches(
  line: string, start: string, end: string
): string[] {
  const protectedSource = protectMarkdownSyntax(line, { legacyNotation: { start, end } });
  const pattern = new RegExp(`${escapeRegExp(start)}(.*?)${escapeRegExp(end)}`, 'g');
  return [...protectedSource.text.matchAll(pattern)].map(match => protectedSource.restore(match[0]));
}
