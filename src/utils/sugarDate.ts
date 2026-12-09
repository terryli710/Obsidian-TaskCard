import SugarCore from 'sugar-core';
import type SugarFull from 'sugar';

// Importing 'sugar' bundles every Sugar module (about 160 KB). Only these date
// methods are used, so load just their modules; each one registers itself on
// the shared sugar-core namespace. The English locale and natural-language
// parser ship with the date core, so parsing behavior is unchanged.
import 'sugar/date/create';
import 'sugar/date/format';
import 'sugar/date/is';
import 'sugar/date/isAfter';
import 'sugar/date/isBefore';
import 'sugar/date/isBetween';
import 'sugar/date/isValid';

type DateApi = Pick<
  typeof SugarFull.Date,
  'create' | 'format' | 'is' | 'isAfter' | 'isBefore' | 'isBetween' | 'isValid'
>;

export const SugarDate = (SugarCore as { Date: DateApi }).Date;
