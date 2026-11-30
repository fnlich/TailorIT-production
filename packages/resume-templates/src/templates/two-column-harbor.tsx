// @jsxRuntime automatic
// @jsxImportSource react
import type { CSSProperties } from 'react';
import { Box } from '../components/blocks/Box';
import { Header } from '../components/blocks/Header';
import type { BlockLook } from '../components/blocks/options';
import type { BoxContent } from '../model/flows';
import { resumeGeometry } from '../model/geometry';
import type { ResumeView } from '../model/view';
import { HARBOR_BAND_PAD_PX, harborCss } from '../styles/harbor.css';
import type { TemplateDefinition } from './types';
import { ColumnHeading, isShortKind, RecipeEntry, SCHOOL_FIRST_LINES, ShortEntry, STACKED_LINES, V392_LOOK, type HeadLine } from './v392';

// Harbor, after the design the owner added on 2026-11-29: a very dark header with a teal stripe and the contacts spread
// across it, a white main column and a light band behind the side column on the right, on every page. A role prints
// the employer, " | place" and its dates, then the role; a later role at the same employer its role and its own dates
// (the spec's `groupRoles`). The design's " | team" after a role has no field of its own: it is left out.

/**
 * The employer, its place and its dates, then the role, then the facts. v392 FIX-PERF (DP2): the employer of a group of
 * roles shows its whole span; its first role then prints its own dates.
 */
const MAIN_LINES: readonly HeadLine[] = [
  { name: 'head', left: ['lead', 'place'], right: ['span'] },
  { name: 'sub', left: ['second'], right: ['groupDate'] },
  { name: 'facts', left: ['details'], separator: ' · ' },
];
/** A later role at the same employer: the role, " | place" when it is not the role's above (v392 FIX-PERF, DP2), its dates. */
const CONTINUED_LINES: readonly HeadLine[] = [
  { name: 'sub', left: ['second', 'ownPlace'], right: ['date'] },
  { name: 'facts', left: ['details'], separator: ' · ' },
];

function HarborBox({ content, view, look }: { content: BoxContent; view: ResumeView; look: BlockLook }) {
  if (content.type === 'heading') return <ColumnHeading section={content.section} view={view} />;
  if (content.type !== 'entry') return <Box content={content} view={view} look={look} />;
  const { section, entry } = content;
  if (isShortKind(entry.kind)) return <ShortEntry section={section} entry={entry} look={look} />;
  if (section.column === 'side') {
    const school = entry.kind === 'education';
    return (
      <RecipeEntry section={section} entry={entry} look={look} lines={school ? SCHOOL_FIRST_LINES : STACKED_LINES} name={school ? 'school' : 'side'} />
    );
  }
  return (
    <RecipeEntry
      section={section}
      entry={entry}
      look={look}
      lines={entry.continues ? CONTINUED_LINES : MAIN_LINES}
      name={entry.continues ? 'continued' : 'main'}
    />
  );
}

/** The band behind the side column, from the top of the page to its bottom (page 1's header covers its top). */
function Background({ view }: { view: ResumeView; page: number }) {
  const geometry = resumeGeometry(view.design, view.spec);
  if (!geometry.side) return null;
  const width = geometry.pageWidth;
  const onLeft = view.spec.side?.position === 'left';
  const edge = onLeft
    ? Math.round((geometry.side.x + geometry.side.width + HARBOR_BAND_PAD_PX) * 100) / 100
    : Math.round((geometry.side.x - HARBOR_BAND_PAD_PX) * 100) / 100;
  const vars = {
    '--rt-band-x': `${onLeft ? 0 : edge}px`,
    '--rt-band-w': `${Math.round((onLeft ? edge : width - edge) * 100) / 100}px`,
  };
  return <div className="rt-band" aria-hidden="true" style={vars as CSSProperties} />;
}

export const TWO_COLUMN_HARBOR: TemplateDefinition = {
  id: 'two-column-harbor',
  css: harborCss(),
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
  Box: HarborBox,
  Background,
};
