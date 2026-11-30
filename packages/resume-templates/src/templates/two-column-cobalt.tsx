// @jsxRuntime automatic
// @jsxImportSource react
import { Box } from '../components/blocks/Box';
import { Header } from '../components/blocks/Header';
import type { BlockLook } from '../components/blocks/options';
import type { BoxContent } from '../model/flows';
import type { ResumeView } from '../model/view';
import { cobaltCss } from '../styles/cobalt.css';
import type { TemplateDefinition } from './types';
import { isShortKind, RecipeEntry, ShortEntry, STACKED_LINES, V392_LOOK, type HeadLine } from './v392';

// Cobalt, after the design the owner added on 2026-11-29: a centred header over a thick rule, two columns with the
// side column on the right, ruled section titles. Every entry in the main column prints its title first (a role, a
// degree, a project), then who or where on the left and "dates | place" on the right; in the side column its title
// over its school or issuer, then its dates.

/** The title, then the organisation on the left and the dates and place on the right, then the facts. */
const MAIN_LINES: readonly HeadLine[] = [
  { name: 'title', left: ['title'] },
  { name: 'sub', left: ['subtitle'], right: ['date', 'location', 'link'] },
  { name: 'facts', left: ['details'], separator: ' · ' },
];

function CobaltBox({ content, view, look }: { content: BoxContent; view: ResumeView; look: BlockLook }) {
  if (content.type !== 'entry' || isShortKind(content.entry.kind)) {
    if (content.type === 'entry') return <ShortEntry section={content.section} entry={content.entry} look={look} />;
    return <Box content={content} view={view} look={look} />;
  }
  const side = content.section.column === 'side';
  return (
    <RecipeEntry
      section={content.section}
      entry={content.entry}
      look={look}
      lines={side ? STACKED_LINES : MAIN_LINES}
      name={side ? 'side' : 'main'}
    />
  );
}

export const TWO_COLUMN_COBALT: TemplateDefinition = {
  id: 'two-column-cobalt',
  css: cobaltCss(),
  spacing: {
    afterHeading: 8,
    betweenItems: 8,
    byKind: {
      experience: { betweenItems: 14 },
      projects: { betweenItems: 12 },
      volunteering: { betweenItems: 12 },
      custom: { betweenItems: 12 },
      skills: { betweenItems: 6 },
    },
  },
  look: V392_LOOK,
  Header,
  Box: CobaltBox,
};
