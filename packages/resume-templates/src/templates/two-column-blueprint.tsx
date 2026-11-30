// @jsxRuntime automatic
// @jsxImportSource react
import type { CSSProperties } from 'react';
import { Box } from '../components/blocks/Box';
import { ContactItems } from '../components/blocks/Header';
import type { BlockLook } from '../components/blocks/options';
import type { BoxContent } from '../model/flows';
import { resumeGeometry } from '../model/geometry';
import type { EntryView, ResumeView, SectionView, TextView } from '../model/view';
import { useSlots } from '../slots';
import { BLUEPRINT_EMPLOYER_GAP_PX, BLUEPRINT_RUNNING_PX, blueprintCss, nodeTop } from '../styles/blueprint.css';
import type { TemplateDefinition } from './types';
import {
  ColumnHeading,
  isShortKind,
  RecipeEntry,
  ShortEntry,
  STACKED_LINES,
  V392_LOOK,
  type HeadLine,
} from './v392';

// Blueprint, after the design the owner added on 2026-11-29: a light banner across the top of page 1 with the name in
// capitals between two node lines; the contacts at the top of the side column on the left (the spec's
// `contactsAt: 'side'`); a navy line between the columns (the background's) that a rule meets at a node at every
// section break and between employers. A role prints the employer and its dates, then the role and its place; a later
// role at the same employer only its own line (the spec's `groupRoles`). In the side column an entry prints its name
// over its issuer, and a degree its years, its school, then the degree. v392 FIX-PERF: the PDF's text reads the
// header, the contacts (their title first), the main column, then the rest of the side column (DP1); a grouped
// employer shows its whole span and a later role its own place (DP2).

/**
 * A role, a degree, a project in the main column: who and when, then what and where, then the facts. v392 FIX-PERF
 * (DP2): the employer of a group of roles shows its whole span; its first role then prints its own dates after its place.
 */
const MAIN_LINES: readonly HeadLine[] = [
  { name: 'head', left: ['lead'], right: ['span'] },
  { name: 'sub', left: ['second'], right: ['place', 'groupDate'], separator: ' · ' },
  { name: 'facts', left: ['details'], separator: ' · ' },
];
/** A later role at the same employer: the role, its place when it is not the role's above (v392 FIX-PERF, DP2), its dates. */
const CONTINUED_LINES: readonly HeadLine[] = [
  { name: 'sub', left: ['second'], right: ['ownPlace', 'date'], separator: ' · ' },
  { name: 'facts', left: ['details'], separator: ' · ' },
];
/** A degree in the side column: the years, the school, the degree, then the facts (a GPA). */
const SCHOOL_LINES: readonly HeadLine[] = [
  { name: 'date', left: ['date'] },
  { name: 'title', left: ['subtitle'] },
  { name: 'subtitle', left: ['title'] },
  { name: 'meta', left: ['location', 'link'], separator: ' · ' },
  { name: 'facts', left: ['details'], separator: ' · ' },
];

function Header({ view }: { view: ResumeView }) {
  const { Text, Photo } = useSlots();
  const { name, title, photo } = view.header;
  return (
    // v392 FIX-PERF (DP6 L3): with a photo, the photo sits outside the right line and the name stays centred.
    <header className="rt-header" data-align="center" data-photo={photo ? '' : undefined}>
      <div className="rt-header-main">
        <div className="rt-name-row">
          <span className="rt-name-rule" data-side="left" aria-hidden="true" />
          <Text field={name} as="h1" className="rt-name" />
          <span className="rt-name-rule" data-side="right" aria-hidden="true" />
        </div>
        {title ? <Text field={title} as="p" className="rt-title" /> : null}
      </div>
      {photo ? <Photo photoId={photo.photoId} shape={photo.shape} className="rt-header-photo" /> : null}
    </header>
  );
}

/** v392 FIX-PERF (DP6 L4): the side column's contacts title, a field of the header. */
function ContactsTitle({ title }: { title: TextView }) {
  const { Text } = useSlots();
  return <Text field={title} as="h2" className="rt-heading-text" />;
}

/** The rule and the node a section break or an employer draws to the line between the columns. */
const Node = () => <span className="rt-node" aria-hidden="true" />;

function Entry({ section, entry, look }: { section: SectionView; entry: EntryView; look: BlockLook }) {
  if (section.column === 'side') {
    const lines = entry.kind === 'education' ? SCHOOL_LINES : STACKED_LINES;
    return <RecipeEntry section={section} entry={entry} look={look} lines={lines} name={entry.kind === 'education' ? 'school' : 'side'} />;
  }
  const entries = section.body.type === 'entries' ? section.body.entries : [];
  // A rule between employers: above every role but the first, and not above a later role at the same employer.
  const between = entry.kind === 'experience' && entries[0]?.id !== entry.id && !entry.continues;
  return (
    <RecipeEntry
      section={section}
      entry={entry}
      look={look}
      lines={entry.continues ? CONTINUED_LINES : MAIN_LINES}
      name={entry.continues ? 'continued' : 'main'}
      before={between ? <Node /> : null}
      attributes={{ 'data-column': section.column, 'data-break': between ? '' : undefined }}
    />
  );
}

/**
 * v392 FIX-PERF (DP1): each box of the columns in a layer of its column, the main column's under the side column's: the
 * PDF (and an applicant tracking system reading its text) lists what is painted in order, so the header and the side
 * column's contacts (no layer) come first, then the main column, then the rest of the side column.
 */
function BlueprintBox(props: { content: BoxContent; view: ResumeView; look: BlockLook }) {
  const { content } = props;
  if (content.type === 'contacts') return <BlueprintContent {...props} />;
  return (
    <div className="rt-paint" data-column={content.section.column}>
      <BlueprintContent {...props} />
    </div>
  );
}

function BlueprintContent({ content, view, look }: { content: BoxContent; view: ResumeView; look: BlockLook }) {
  switch (content.type) {
    case 'heading':
      return (
        <ColumnHeading
          section={content.section}
          view={view}
          before={<Node />}
          vars={{ '--rt-node-top': nodeTop(view.design.sectionSpacingPx) }}
        />
      );
    case 'entry':
      if (isShortKind(content.entry.kind)) return <ShortEntry section={content.section} entry={content.entry} look={look} />;
      return <Entry section={content.section} entry={content.entry} look={look} />;
    case 'contacts':
      return (
        <div className="rt-side-contacts">
          <div className="rt-heading" data-column="side">
            <ContactsTitle title={content.title} />
          </div>
          <div className="rt-contacts" data-style="icons">
            <ContactItems view={view} contacts={content.contacts} />
          </div>
        </div>
      );
    default:
      return <Box content={content} view={view} look={look} />;
  }
}

/**
 * The line between the columns on every page, from the top of the page (behind page 1's banner, so it starts under it)
 * or from under the short banner of a later page, to the bottom margin; and that short banner: the name, then the title
 * and the page's number.
 */
function Background({ view, page }: { view: ResumeView; page: number }) {
  const geometry = resumeGeometry(view.design, view.spec);
  const side = geometry.side;
  const x = side
    ? Math.round((view.spec.side?.position === 'left' ? side.x + side.width + geometry.columnGap / 2 : side.x - geometry.columnGap / 2) * 100) / 100
    : null;
  const top = page === 0 ? 0 : BLUEPRINT_RUNNING_PX;
  const name = view.header.name.text;
  const title = view.header.title?.text ?? '';
  const pageLabel = `Page ${page + 1}`;
  return (
    <>
      {x !== null ? (
        // Only as wide as the line: nothing of it lies behind the text.
        <div
          className="rt-spine"
          aria-hidden="true"
          style={{ top, height: Math.round((geometry.pageHeight - geometry.marginBottom - top) * 100) / 100, '--rt-spine-x': `${x}px` } as CSSProperties}
        />
      ) : null}
      {page > 0 ? (
        <div className="rt-running" aria-hidden="true">
          <span className="rt-running-name">{name}</span>
          <span className="rt-running-title">{title ? `${title} · ${pageLabel}` : pageLabel}</span>
        </div>
      ) : null}
    </>
  );
}

const BLUEPRINT_LOOK: BlockLook = V392_LOOK;

export const TWO_COLUMN_BLUEPRINT: TemplateDefinition = {
  id: 'two-column-blueprint',
  css: blueprintCss(),
  spacing: {
    afterHeading: 9,
    betweenItems: 9,
    byKind: {
      experience: { betweenItems: BLUEPRINT_EMPLOYER_GAP_PX },
      projects: { betweenItems: 14 },
      volunteering: { betweenItems: 14 },
      custom: { betweenItems: 14 },
      skills: { betweenItems: 7 },
    },
  },
  look: BLUEPRINT_LOOK,
  Header,
  Box: BlueprintBox,
  Background,
  marksPageTops: true, // v392 FIX-PERF (DP6 L1): no node at the top of a column on a later page
};
