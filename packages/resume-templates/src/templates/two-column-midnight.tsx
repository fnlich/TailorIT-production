// @jsxRuntime automatic
// @jsxImportSource react
import { Fragment } from 'react';
import { Box } from '../components/blocks/Box';
import { Contacts } from '../components/blocks/Header';
import type { BlockLook } from '../components/blocks/options';
import type { BoxContent } from '../model/flows';
import type { ResumeView } from '../model/view';
import { useSlots } from '../slots';
import { midnightCss } from '../styles/midnight.css';
import type { TemplateDefinition } from './types';
import { isShortKind, RecipeEntry, ShortEntry, STACKED_LINES, V392_LOOK, type HeadLine } from './v392';

// Midnight, after the design the owner added on 2026-11-29: everything about the person in a navy block across the top
// of page 1: the name, the title, the career trail (the spec's `careerTrail`), the contacts, the summary (`summary`:
// the summary section prints here) and a row of figures (`metrics`: the years of experience, and strengths written
// "value — label"; the row is left out when there are none). Two columns under it on an off-white page.

/** The employer and its place, then the role and its dates, then the facts. */
const MAIN_LINES: readonly HeadLine[] = [
  { name: 'head', left: ['lead'], right: ['place'] },
  { name: 'sub', left: ['second'], right: ['date'] },
  { name: 'facts', left: ['details'], separator: ' · ' },
];
/** A degree in the side column: the school, the degree, then "years · facts". */
const SCHOOL_LINES: readonly HeadLine[] = [
  { name: 'title', left: ['subtitle'] },
  { name: 'subtitle', left: ['title'] },
  { name: 'meta', left: ['date', 'details'], separator: ' · ' },
  { name: 'facts', left: ['location', 'link'], separator: ' · ' },
];

/** v392 FIX-PERF (DP3): the ref of the section the header prints (the summary's). */
const summaryRef = (view: ResumeView) => view.sections.find((section) => section.inHeader)?.ref ?? 'summary';

function Header({ view }: { view: ResumeView }) {
  const { Text, RichText, Photo } = useSlots();
  const { name, title, photo, trail, summary, metrics } = view.header;
  return (
    <header className="rt-header" data-align="left">
      <div className="rt-header-main">
        <Text field={name} as="h1" className="rt-name" />
        {title ? <Text field={title} as="p" className="rt-title" /> : null}
        {trail ? (
          <p className="rt-trail">
            {trail.map((employer, index) => (
              <Fragment key={index}>
                {index > 0 ? <span className="rt-trail-sep">{' > '}</span> : null}
                {/* v392 FIX-PERF (DP6 L5): an employer never breaks; the trail wraps between them. */}
                <span className="rt-trail-item">{employer}</span>
              </Fragment>
            ))}
          </p>
        ) : null}
        <Contacts view={view} />
        {summary ? (
          // v392 FIX-PERF (DP3): the summary is still the Summary section of the editor (selected, hidden, listed).
          <div className="rt-header-part" data-rt-section={summaryRef(view)}>
            <div className="rt-header-rule" aria-hidden="true" />
            <RichText field={summary} as="div" className="rt-header-summary" />
          </div>
        ) : null}
        {metrics ? (
          <ul className="rt-metrics">
            {metrics.map((metric, index) => (
              <li key={index} className="rt-metric">
                <span className="rt-metric-value">{metric.value}</span>
                <span className="rt-metric-label">{metric.label}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {photo ? <Photo photoId={photo.photoId} shape={photo.shape} className="rt-header-photo" /> : null}
    </header>
  );
}

function MidnightBox({ content, view, look }: { content: BoxContent; view: ResumeView; look: BlockLook }) {
  if (content.type !== 'entry') return <Box content={content} view={view} look={look} />;
  const { section, entry } = content;
  if (isShortKind(entry.kind)) return <ShortEntry section={section} entry={entry} look={look} />;
  if (section.column === 'side') {
    const school = entry.kind === 'education';
    return <RecipeEntry section={section} entry={entry} look={look} lines={school ? SCHOOL_LINES : STACKED_LINES} name={school ? 'school' : 'side'} />;
  }
  return <RecipeEntry section={section} entry={entry} look={look} lines={MAIN_LINES} name="main" />;
}

/** The off-white of every page, behind the text (page 1's header covers its top). */
function Background() {
  return <div className="rt-page" aria-hidden="true" />;
}

export const TWO_COLUMN_MIDNIGHT: TemplateDefinition = {
  id: 'two-column-midnight',
  css: midnightCss(),
  spacing: {
    afterHeading: 9,
    betweenItems: 9,
    byKind: {
      experience: { betweenItems: 16 },
      projects: { betweenItems: 12 },
      volunteering: { betweenItems: 12 },
      custom: { betweenItems: 12 },
      skills: { betweenItems: 7 },
    },
  },
  look: V392_LOOK,
  Header,
  Box: MidnightBox,
  Background,
};
