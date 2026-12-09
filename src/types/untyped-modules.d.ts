// sugar-core and the per-method sugar modules ship no module typings; they are
// only imported by src/utils/sugarDate.ts, which supplies the real types.
declare module 'sugar-core' {
  const SugarCore: unknown;
  export default SugarCore;
}
declare module 'sugar/date/create';
declare module 'sugar/date/format';
declare module 'sugar/date/is';
declare module 'sugar/date/isAfter';
declare module 'sugar/date/isBefore';
declare module 'sugar/date/isBetween';
declare module 'sugar/date/isValid';

// markdown-it ships no typings; only the block-token surface that
// markdownSourceContext.ts and descriptionMarkdown.ts read is declared.
declare module 'markdown-it' {
  interface Token {
    type: string;
    map: [number, number] | null;
  }
  class MarkdownIt {
    constructor(...args: unknown[]);
    parse(src: string, env: object): Token[];
    core: { ruler: { disable(names: string[], ignoreInvalid?: boolean): string[] } };
  }
  export default MarkdownIt;
}

// uuid ships no typings here; only v4 is used (src/taskModule/project).
declare module 'uuid' {
  export function v4(): string;
}
