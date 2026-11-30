// @jsxRuntime automatic
// @jsxImportSource react
import { Box } from '../components/blocks/Box';
import { Header } from '../components/blocks/Header';
import type { BlockLook } from '../components/blocks/options';
import type { BoxContent } from '../model/flows';
import type { ResumeView } from '../model/view';
import { heritageCss } from '../styles/heritage.css';
import type { TemplateDefinition } from './types';
import { RecipeEntry, V392_DEFAULTS, type HeadLine } from './v392';

// Heritage, after the design the owner added on 2026-11-29: one column in a book serif with a gold timeline. A role (and
// a project, a volunteering role, a custom entry) prints the classic two lines: the employer and the place, then the
// role and the dates. A degree prints its school " | place" with its years on the right, then the degree after a gold
// bullet. Certificates, awards, publications, courses and references print on one line, "Name | issuer | date".

const HERITAGE_LOOK: BlockLook = {
  icons: false,
  entryHead: 'classic',
  entryHeadByKind: { certifications: 'inline', awards: 'inline', publications: 'inline', courses: 'inline', references: 'inline' },
  separators: false,
  language: 'inline',
  tags: true,
  inlineGroupNames: true,
  strength: 'inline',
  defaults: V392_DEFAULTS,
};

/** A degree: the school, its place and its years, then the degree after a bullet, then the facts. */
const SCHOOL_LINES: readonly HeadLine[] = [
  { name: 'head', left: ['subtitle', 'location', 'link'], right: ['date'] },
  { name: 'degree', left: ['title'] },
  { name: 'facts', left: ['details'], separator: ' · ' },
];

function HeritageBox({ content, view, look }: { content: BoxContent; view: ResumeView; look: BlockLook }) {
  if (content.type === 'entry' && content.entry.kind === 'education') {
    return <RecipeEntry section={content.section} entry={content.entry} look={look} lines={SCHOOL_LINES} name="school" />;
  }
  return <Box content={content} view={view} look={look} />;
}

export const ONE_COLUMN_HERITAGE: TemplateDefinition = {
  id: 'one-column-heritage',
  css: heritageCss(),
  spacing: {
    afterHeading: 9,
    betweenItems: 8,
    byKind: {
      experience: { betweenItems: 14 },
      education: { betweenItems: 10 },
      projects: { betweenItems: 12 },
      volunteering: { betweenItems: 12 },
      custom: { betweenItems: 12 },
      skills: { betweenItems: 3 },
      strengths: { betweenItems: 3 },
      languages: { betweenItems: 3 },
    },
  },
  look: HERITAGE_LOOK,
  Header,
  Box: HeritageBox,
};
