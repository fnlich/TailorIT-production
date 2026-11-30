// @jsxRuntime automatic
// @jsxImportSource react
import type { CSSProperties, ReactNode } from 'react';
import type { ToggleKind } from '@tailorit/shared';
import {
  Bullets,
  DatePart,
  Detail,
  LinkPart,
  LocationPart,
  ORGANISATION_FIRST,
  Separated,
} from '../components/blocks/Entry';
import { ENHANCV_OPTIONS, blockOptions, type BlockLook, type BlockOptions } from '../components/blocks/options';
import { LanguageEntry, StrengthEntry } from '../components/blocks/ShortEntries';
import { printsSideContacts } from '../model/flows';
import type { EntryView, ResumeView, SectionView, TextView } from '../model/view';
import { useSlots } from '../slots';

// What the five templates after the designs the owner added on 2026-11-29 (v3.9.2: Blueprint, Cobalt, Midnight,
// Harbor, Heritage) share: their section settings, the section title that knows its column and whether a section
// break is above it, and entry heads written as recipes (which parts each line holds, on its left and on its right).
// The designs show a role, a degree or a certificate; every other kind takes the recipe of the one it is most like.

/** Skills and other words as comma lists, no proficiency dots (the person can turn tags or dots on). */
export const V392_DEFAULTS: BlockOptions = { ...ENHANCV_OPTIONS, skillsLayout: 'list', showLevel: false };

/** The look of the shared blocks the five draw with (their languages, strengths, skills, summary and lists). */
export const V392_LOOK: BlockLook = {
  icons: false,
  entryHead: 'stacked',
  separators: false,
  language: 'inline',
  tags: true,
  inlineGroupNames: false,
  defaults: V392_DEFAULTS,
};

/** Whether `section` is the first thing in its column, so no section break is above it. */
export function opensColumn(view: ResumeView, section: SectionView): boolean {
  if (section.column === 'side' && printsSideContacts(view)) return false;
  return view.sections.find((other) => other.column === section.column && !other.inHeader)?.ref === section.ref;
}

/** Custom properties a template's own element carries (the only style the page may set besides the layout's). */
export type TemplateVars = Readonly<Record<`--rt-${string}`, string>>;

/**
 * A section title that knows its column (`data-column`) and whether a section break is above it (`data-break`), so a
 * template can draw a rule to the line between the columns, or only in the main column. `before` is drawn ahead of the
 * title (a marker, a node); `vars` are custom properties its CSS reads.
 */
export function ColumnHeading({
  section,
  view,
  before,
  vars,
}: {
  section: SectionView;
  view: ResumeView;
  before?: ReactNode;
  vars?: TemplateVars;
}) {
  const { Text } = useSlots();
  return (
    <div
      className="rt-heading"
      data-column={section.column}
      data-break={opensColumn(view, section) ? undefined : ''}
      style={vars as CSSProperties | undefined}
    >
      {before}
      <Text field={section.heading} as="h2" className="rt-heading-text" />
    </div>
  );
}

/**
 * A part of an entry's head: `lead` is the organisation of a kind that names one (a role's company, a degree's school)
 * and the title of any other; `second` is the other of the two. `place` is the location and the link.
 */
export type HeadPart =
  | 'lead'
  | 'second'
  | 'title'
  | 'subtitle'
  | 'date'
  | 'location'
  | 'link'
  | 'place'
  | 'details'
  /** v392 FIX-PERF (DP2): the employer's whole span on the first role of a group, else the dates. */
  | 'span'
  /** v392 FIX-PERF (DP2): the role's own dates when the employer line shows the group's span; nothing otherwise. */
  | 'groupDate'
  /** v392 FIX-PERF (DP2): the place, unless it is the one of the role above in the group. */
  | 'ownPlace';

/** One line of a head: its parts on the left (the first one the entry's heading), and on the right. */
export interface HeadLine {
  /** `data-line`, so the template's CSS can size each line. */
  name: string;
  left: readonly HeadPart[];
  right?: readonly HeadPart[];
  /** Between two parts of one side; " | " when not set. */
  separator?: string;
}

const BAR = ' | ';

/** The fields of a part, each drawn as its kind of part (a field, a date, a place, a link, a fact). */
function partNodes(entry: EntryView, part: HeadPart, heading: { taken: boolean }): ReactNode[] {
  const organisationFirst = ORGANISATION_FIRST.has(entry.kind);
  const field = (view: TextView | null, classes: string): ReactNode[] => {
    if (!view) return [];
    const as = heading.taken ? 'span' : 'h3';
    heading.taken = true;
    return [<FieldText key={`${classes}:${view.path}`} field={view} as={as} className={classes} />];
  };
  switch (part) {
    case 'lead':
      return organisationFirst
        ? field(entry.subtitle, 'rt-entry-subtitle rt-entry-lead')
        : field(entry.title, 'rt-entry-title rt-entry-lead');
    case 'second':
      return organisationFirst
        ? field(entry.title, 'rt-entry-title rt-entry-second')
        : field(entry.subtitle, 'rt-entry-subtitle rt-entry-second');
    case 'title':
      return field(entry.title, 'rt-entry-title');
    case 'subtitle':
      return field(entry.subtitle, 'rt-entry-subtitle');
    case 'date':
      return entry.date ? [<DatePart key="date" field={entry.date} />] : [];
    case 'location':
      return entry.location ? [<LocationPart key="location" field={entry.location} />] : [];
    case 'link':
      return entry.link ? [<LinkPart key="link" link={entry.link} />] : [];
    case 'place':
      return [...partNodes(entry, 'location', heading), ...partNodes(entry, 'link', heading)];
    case 'details':
      return entry.details.map((detail) => <Detail key={detail.path} detail={detail} />);
    case 'span':
      return entry.span ? [<DatePart key="span" field={entry.span} />] : partNodes(entry, 'date', heading);
    case 'groupDate':
      return entry.span ? partNodes(entry, 'date', heading) : [];
    case 'ownPlace':
      return entry.samePlace ? [] : partNodes(entry, 'place', heading);
  }
}

function FieldText({ field, as, className }: { field: TextView; as: 'span' | 'h3'; className: string }) {
  const { Text } = useSlots();
  return <Text field={field} as={as} className={className} />;
}

/** An entry's head drawn from `lines`: a line prints when one of its parts has something. */
export function RecipeHead({ entry, lines, name }: { entry: EntryView; lines: readonly HeadLine[]; name: string }) {
  const heading = { taken: false };
  const drawn = lines
    .map((line) => {
      const left = line.left.flatMap((part) => partNodes(entry, part, heading));
      const right = (line.right ?? []).flatMap((part) => partNodes(entry, part, heading));
      if (left.length === 0 && right.length === 0) return null;
      const separator = line.separator ?? BAR;
      return (
        <div key={line.name} className="rt-entry-line" data-line={line.name}>
          {left.length > 0 ? (
            <div className="rt-entry-main">
              <Separated parts={left} separator={separator} />
            </div>
          ) : null}
          {right.length > 0 ? (
            <span className="rt-entry-aside">
              <Separated parts={right} separator={separator} />
            </span>
          ) : null}
        </div>
      );
    })
    .filter(Boolean);
  if (drawn.length === 0) return null;
  return (
    <div className="rt-entry-head" data-head={name}>
      {drawn}
    </div>
  );
}

/** A full entry: its head from `lines`, then its description and its bullets; `before` is drawn ahead of the head. */
export function RecipeEntry({
  section,
  entry,
  look,
  lines,
  name,
  before,
  attributes,
}: {
  section: SectionView;
  entry: EntryView;
  look: BlockLook;
  lines: readonly HeadLine[];
  name: string;
  before?: ReactNode;
  attributes?: Readonly<Record<`data-${string}`, string | undefined>>;
}) {
  const { RichText } = useSlots();
  return (
    <div className="rt-entry" data-kind={entry.kind} {...attributes}>
      {before}
      <RecipeHead entry={entry} lines={lines} name={name} />
      {entry.description ? <RichText field={entry.description} as="div" className="rt-entry-desc" /> : null}
      <Bullets bullets={entry.bullets} marker={blockOptions(section, look).showBulletMarker} />
    </div>
  );
}

/** Whether an entry of `kind` is a short one the shared blocks draw (a language, a strength). */
export function isShortKind(kind: ToggleKind): kind is 'languages' | 'strengths' {
  return kind === 'languages' || kind === 'strengths';
}

/** A language or a strength, drawn by the shared blocks in `look`. */
export function ShortEntry({ section, entry, look }: { section: SectionView; entry: EntryView; look: BlockLook }) {
  if (entry.kind === 'languages') return <LanguageEntry section={section} entry={entry} look={look} />;
  return <StrengthEntry entry={entry} look={look} />;
}

// ----------------------------------------------------------------------------------------------------- recipes

/** A title over its subtitle, then the dates, place and link on one line, then the facts: a side column's entry. */
export const STACKED_LINES: readonly HeadLine[] = [
  { name: 'title', left: ['title'] },
  { name: 'subtitle', left: ['subtitle'] },
  { name: 'meta', left: ['date', 'location', 'link'], separator: ' · ' },
  { name: 'facts', left: ['details'], separator: ' · ' },
];

/** A degree in a side column, the school first: the school, the degree, then the years and the facts. */
export const SCHOOL_FIRST_LINES: readonly HeadLine[] = [
  { name: 'title', left: ['subtitle'] },
  { name: 'subtitle', left: ['title'] },
  { name: 'meta', left: ['date', 'location', 'link'], separator: ' · ' },
  { name: 'facts', left: ['details'], separator: ' · ' },
];
