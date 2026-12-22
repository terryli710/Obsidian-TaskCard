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
// the importing modules read is declared.
declare module 'markdown-it' {
  interface Token {
    type: string;
    map: [number, number] | null;
    level: number;
    /** 1 opens a block, -1 closes it, 0 stands alone */
    nesting: number;
  }
  class MarkdownIt {
    constructor(...args: unknown[]);
    parse(src: string, env: object): Token[];
    core: { ruler: { disable(names: string[], ignoreInvalid?: boolean): string[] } };
  }
  export default MarkdownIt;
}
