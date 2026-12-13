import { RangeSetBuilder } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import {
  findBlockIdSpan,
  findIndicatorTagSpan,
  findInlineFieldSpans
} from '../src/taskModule/fieldSyntax';
import {
  buildDecorationsForLines,
  getCompletedStrikeSpans,
  getTaskCardConcealPlan
} from '../src/editor/livePreviewConceal';

describe('Live Preview conceal helpers', () => {
  it('conceals real task fields without replacing literal syntax inside code or links', () => {
    const line = '- [ ] Read `#TaskCard [due:: tomorrow]` and [[Note#Details|[due:: literal]]] #TaskCard [due:: 2026-10-11] ^tc-code01';
    const fields = findInlineFieldSpans(line);
    expect(fields.map(field => field.raw)).toEqual(['[due:: 2026-10-11]']);
    expect(findIndicatorTagSpan(line, 'TaskCard')?.from).toBe(line.lastIndexOf('#TaskCard'));
    expect(getTaskCardConcealPlan('- [ ] Read `#TaskCard [due:: tomorrow]`', 'TaskCard')).toBeNull();
  });

  it('finds inline field spans on a canonical v2 line', () => {
    const line =
      '- [ ] Draft Q3 report #report #TaskCard [priority:: high] [due:: 2026-07-10] [scheduled:: 2026-07-11 09:00] [project:: Work] ^tc-4f2a1b';
    const fields = findInlineFieldSpans(line);

    expect(fields.map((field) => field.canonicalKey)).toEqual([
      'priority',
      'due',
      'scheduled',
      'project'
    ]);
    expect(fields.map((field) => line.slice(field.from, field.to))).toEqual([
      '[priority:: high]',
      '[due:: 2026-07-10]',
      '[scheduled:: 2026-07-11 09:00]',
      '[project:: Work]'
    ]);
  });

  it('handles v2 lines without a block id', () => {
    const line = '- [ ] Standup #TaskCard [duration:: 30m] [project:: Team]';

    expect(findBlockIdSpan(line)).toBeNull();
    expect(findIndicatorTagSpan(line, 'TaskCard')).toEqual({
      from: line.indexOf('#TaskCard'),
      to: line.indexOf('#TaskCard') + '#TaskCard'.length
    });
  });

  it('returns no conceal plan for non-TaskCard lines', () => {
    const line = '- [ ] Plain task [due:: 2026-07-10]';
    expect(getTaskCardConcealPlan(line, 'TaskCard')).toBeNull();
  });

  it('styles nested-tag task metadata while keeping the full nested tag visible', () => {
    const line = '- [ ] Draft #TaskCard/work/urgent [priority:: high] [due:: 2026-10-21] ^tc-nested';
    const plan = getTaskCardConcealPlan(line, 'TaskCard');
    expect(plan).not.toBeNull();
    expect(plan!.priorityClass).toBe('taskcard-lp-priority-2');
    expect(plan!.fields.map(field => field.key)).toEqual(['due']);
    expect(plan!.indicatorTag).toBeNull();
    expect(line.slice(plan!.blockId!.from, plan!.blockId!.to)).toBe('^tc-nested');
  });

  it('does not conceal the indicator prefix inside a Unicode label', () => {
    const line = '- [ ] Draft #TaskCard工作 #TaskCard/工作 [due:: 2026-10-21]';
    expect(findIndicatorTagSpan(line, 'TaskCard')).toBeNull();
    expect(getTaskCardConcealPlan(line, 'TaskCard')!.indicatorTag).toBeNull();
  });

  it('builds the expected conceal plan for quiet-inline rendering', () => {
    const line =
      '- [ ] Draft Q3 report #report #TaskCard [priority:: high] [due:: 2026-07-10] [scheduled:: 2026-07-11 09:00] [duration:: 30m] [project:: Work] ^tc-4f2a1b';
    const plan = getTaskCardConcealPlan(line, 'TaskCard');

    expect(plan).not.toBeNull();
    expect(plan!.priorityClass).toBe('taskcard-lp-priority-2');
    expect(plan!.fields.map((field) => ({
      key: field.key,
      displayText: field.displayText,
      icon: field.icon
    }))).toEqual([
      { key: 'due', displayText: 'Jul 10', icon: 'calendar-x' },
      { key: 'scheduled', displayText: 'Jul 11, 9:00', icon: 'calendar-clock' },
      { key: 'duration', displayText: '30m', icon: 'hourglass' },
      { key: 'project', displayText: 'Work', icon: 'folder' }
    ]);
    expect(plan!.hiddenFields).toHaveLength(1);
    expect(line.slice(plan!.hiddenFields[0].from, plan!.hiddenFields[0].to)).toBe(
      '[priority:: high]'
    );
    expect(plan!.blockId).toEqual({
      id: 'tc-4f2a1b',
      from: line.lastIndexOf('^tc-4f2a1b'),
      to: line.length
    });
  });

  it('renders the completion field as a muted chip with the short date format', () => {
    const line =
      '- [x] Request time off work #TaskCard [project:: Japan Trip] [completion:: 2026-07-05] ^tc-xfbe8i';
    const plan = getTaskCardConcealPlan(line, 'TaskCard');

    expect(plan).not.toBeNull();
    expect(plan!.fields.map((field) => ({
      key: field.key,
      displayText: field.displayText,
      icon: field.icon,
      tone: field.tone
    }))).toEqual([
      { key: 'project', displayText: 'Japan Trip', icon: 'folder', tone: 'muted' },
      { key: 'completion', displayText: 'Jul 5', icon: 'calendar-check', tone: 'muted' }
    ]);
  });

  it.each([
    ['highest', 'taskcard-lp-priority-1'],
    ['high', 'taskcard-lp-priority-2'],
    ['medium', 'taskcard-lp-priority-3'],
    ['low', null]
  ])(
    'maps priority %s to the card-matching tint class (Reading-mode parity)',
    (priorityWord, expectedClass) => {
      const line = `- [ ] Task #TaskCard [priority:: ${priorityWord}]`;
      const plan = getTaskCardConcealPlan(line, 'TaskCard');
      expect(plan!.priorityClass).toBe(expectedClass);
    }
  );
});

describe('completed task strike', () => {
  const struck = (line: string) =>
    getCompletedStrikeSpans(line, getTaskCardConcealPlan(line, 'TaskCard')!)?.map(span => line.slice(span.from, span.to)) ?? null;

  it.each([
    ['title, labels and metadata', '- [x] Book the transfer #travel #TaskCard #home [priority:: high] [due:: 2026-12-11] [project:: Japan Trip] ^tc-done01',
      ['Book the transfer', '#travel', '#home']],
    ['nested and uppercase', '\t- [X] Return the books #TaskCard ^tc-done02', ['Return the books']],
    ['numbered list', '12. [x] Return the books #TaskCard', ['Return the books']],
    ['title after the metadata', '- [x] #TaskCard [due:: 2026-12-11] Return the books', ['Return the books']],
    ['a field TaskCard does not render', '- [x] Read [[Note#Part|it]] #TaskCard [noted:: 2026-12-07] [project:: Home]',
      ['Read [[Note#Part|it]]', '[noted:: 2026-12-07]']]
  ])('strikes each piece and no space between them: %s', (_name, line, expected) => {
    expect(struck(line)).toEqual(expected);
  });

  it('leaves open and custom statuses to Obsidian', () => {
    expect(struck('- [ ] Open #TaskCard')).toBeNull();
    expect(struck('- [-] Cancelled #TaskCard')).toBeNull();
  });

  it('adds the line class and the strikes in document order', () => {
    const line = '- [x] Book it #travel #TaskCard [priority:: high] [due:: 2026-12-11] ^tc-done03';
    const found: Array<[string, string]> = [];
    buildDecorationsForLines([{ text: line, from: 0 }], 'TaskCard').between(0, line.length, (from, to, value) => {
      found.push([line.slice(from, to), value.spec.class ?? value.spec.attributes?.class ?? 'widget']);
    });
    expect(found).toEqual([
      ['', 'taskcard-lp-priority-2 taskcard-lp-done'],
      ['Book it', 'taskcard-lp-strike'],
      ['#travel', 'taskcard-lp-strike'],
      ['#TaskCard', 'widget'],
      ['[priority:: high]', 'widget'],
      ['[due:: 2026-12-11]', 'widget'],
      ['^tc-done03', 'widget']
    ]);
  });
});

describe('buildDecorationsForLines (real RangeSetBuilder path)', () => {
  const linesFrom = (source: string) => {
    let from = 0;
    return source.split('\n').map(text => {
      const line = { text, from };
      from += text.length + 1;
      return line;
    });
  };

  it.each([
    ['frontmatter', ['---', 'example: |', '  - [ ] example #TaskCard [due:: tomorrow]', '---']],
    ['backticks', ['```md', '- [ ] example #TaskCard [due:: tomorrow]', '```']],
    ['tildes', ['~~~md', '- [ ] example #TaskCard [due:: tomorrow]', '~~~']],
    ['comment', ['%% opening', '- [ ] example #TaskCard [due:: tomorrow]', 'closing %%']],
    ['quoted fence', ['> [!note]', '> ```md', '> - [ ] example #TaskCard [due:: tomorrow]', '> ```']]
  ])('leaves literal task syntax visible in %s', (_name, source) => {
    expect(buildDecorationsForLines(linesFrom((source as string[]).join('\n')), 'TaskCard').size).toBe(0);
  });

  it('resumes concealment after a closed fence or comment', () => {
    const task = '- [ ] example #TaskCard [due:: 2026-10-21] ^tc-example';
    const source = ['```', task, '```', '%%', task, '%%', task].join('\n');
    expect(buildDecorationsForLines(linesFrom(source), 'TaskCard').size).toBe(3);
  });

  it('derives context from outside the viewport and retains source offsets after comments', () => {
    const source = linesFrom('~~~\n- [ ] literal #TaskCard [due:: tomorrow]\n~~~\n- [ ] real 🔥 %% hidden %% #TaskCard [due:: tomorrow]');
    expect(buildDecorationsForLines([source[1]], 'TaskCard', [], source).size).toBe(0);
    const result = buildDecorationsForLines([source[3]], 'TaskCard', [], source);
    const ranges: Array<[number, number]> = [];
    result.between(0, source[3].from + source[3].text.length, (from, to) => { ranges.push([from, to]); });
    expect(ranges).toEqual([
      [source[3].from + source[3].text.indexOf('#TaskCard'), source[3].from + source[3].text.indexOf('#TaskCard') + 9],
      [source[3].from + source[3].text.indexOf('[due::'), source[3].from + source[3].text.length]
    ]);
  });

  it('documents the ordering bug: naive per-loop insertion order throws', () => {
    // Reproduces the pre-fix buildDecorations shape — fields added first
    // (ascending), then hiddenFields/indicatorTag/blockId in a second loop.
    // The indicator tag sits earlier in the line than the fields already
    // added, so RangeSetBuilder.add() throws on out-of-order `from`.
    const line =
      '- [ ] content #labels #TaskCard [priority:: high] [due:: 2026-07-10] [repeat:: every week] [project:: Work] ^tc-4f2a1b';
    const plan = getTaskCardConcealPlan(line, 'TaskCard')!;
    const builder = new RangeSetBuilder<Decoration>();
    const mark = Decoration.mark({ class: 'x' });

    for (const field of plan.fields) {
      builder.add(field.from, field.to, mark);
    }

    expect(() => {
      for (const span of [...plan.hiddenFields, plan.indicatorTag, plan.blockId]) {
        if (!span) continue;
        builder.add(span.from, span.to, mark);
      }
    }).toThrow(/sorted by `from`/);
  });

  it('builds decorations for the spec canonical line without throwing, with the expected range count', () => {
    const line =
      '- [ ] content #labels #TaskCard [priority:: high] [due:: 2026-07-10] [repeat:: every week] [project:: Work] ^tc-4f2a1b';

    let result: ReturnType<typeof buildDecorationsForLines>;
    expect(() => {
      result = buildDecorationsForLines([{ text: line, from: 0 }], 'TaskCard', []);
    }).not.toThrow();

    // 1 priority line decoration + 3 field widgets (due, repeat, project)
    // + 3 hidden spans (priority field, indicator tag, block id) = 7
    expect(result!.size).toBe(7);
  });

  it('builds decorations for a line without priority or a block id, without throwing', () => {
    const line = '- [ ] Standup #TaskCard [duration:: 30m] [project:: Team]';

    let result: ReturnType<typeof buildDecorationsForLines>;
    expect(() => {
      result = buildDecorationsForLines([{ text: line, from: 0 }], 'TaskCard', []);
    }).not.toThrow();

    // 2 field widgets (duration, project) + 1 hidden span (indicator tag) = 3
    expect(result!.size).toBe(3);
  });

  it('skips a span that intersects the current selection, leaving it as raw text', () => {
    const line = '- [ ] Standup #TaskCard [duration:: 30m] [project:: Team]';
    const durationFrom = line.indexOf('[duration');

    const result = buildDecorationsForLines(
      [{ text: line, from: 0 }],
      'TaskCard',
      [{ from: durationFrom + 1, to: durationFrom + 1 }]
    );

    // duration field is revealed (cursor inside it) -> only project field +
    // indicator tag remain concealed
    expect(result.size).toBe(2);
  });
});
