import { lengthEm } from './originals.css';
import { FIRST_LINE, HEADER_PHOTO_RULES, levelRules, ROW_RULES, TAG_RULES } from './templates.css';

// What the five templates after the designs the owner added on 2026-11-29 (v3.9.2) share. Their designs set body text
// at 10.5pt; every length here is in em of the body text, so the Font size control scales the page and the default
// size prints the design's numbers. Colours are the design's two (Primary and Secondary), the two mixed with white or
// black, or a light tint of the primary that keeps its hue (`tintOf`); every other colour is a grey.

/** A length of the designs, in em of their 10.5pt body text. */
export const pt = (value: number) => lengthEm(value, 10.5);

/**
 * A light tint of a design colour that keeps its hue (a banner, a band): `oklch` from the colour at the lightness and
 * a share of its chroma given, after the plain mix with white for a browser that cannot read it.
 */
export function tintOf(variable: '--rt-primary' | '--rt-secondary', lightness: number, chroma: number, fallbackShare: number): string[] {
  return [
    `color-mix(in srgb, var(${variable}) ${fallbackShare}%, #ffffff)`,
    `oklch(from var(${variable}) ${lightness} calc(c * ${chroma}) h)`,
  ];
}

/** `property` set to each value in turn: a browser keeps the last one it can read. */
export const declare = (property: string, values: readonly string[]) => values.map((value) => `${property}:${value}`).join(';');

/**
 * The two capitals switches, each with the selectors of the template's own that follow it (a running name, a small
 * label); the standard selector stays last, so each rule ends `[data-uppercase-…] .rt-name{…}` or
 * `… .rt-heading-text{…}`.
 */
export function capsRules(extra: { name?: readonly string[]; headings?: readonly string[] } = {}): string {
  const name = [...(extra.name ?? []), '.rt-name'].map((selector) => `&[data-uppercase-name] ${selector}`);
  const headings = [...(extra.headings ?? []), '.rt-heading-text'].map((selector) => `&[data-uppercase-headings] ${selector}`);
  return `${name.join(',')}{text-transform:uppercase}\n${headings.join(',')}{text-transform:uppercase}`;
}

/** Round bullets of `color`, a hanging indent; flush when the section turns the marker off. */
export const dotBulletRules = (gap: string, color: string, size = 0.36) => `
.rt-bullets{display:flex;flex-direction:column;gap:${gap}}
.rt-bullet{position:relative;padding-left:1.1em}
.rt-bullet::before{content:'';position:absolute;left:0.3em;top:calc((var(--rt-line-height) - ${size}) * 0.5em);
  width:${size}em;height:${size}em;border-radius:50%;background:${color}}
.rt-bullets-plain .rt-bullet{padding-left:0}
.rt-bullets-plain .rt-bullet::before{display:none}
`;

/**
 * The most letter-spacing a word may have and still be read as one word in a PDF's text (0.12em reads "W O R D"). v392
 * FIX-PERF (owner choice): 0.10em on the five's section titles, the widest that still reads as whole words.
 */
export const MAX_TRACKING = '0.1em';

/**
 * The rules every one of the five has. First, every box's own element is positioned: a page is printed (and its text
 * read, by an applicant tracking system too) in the order it is painted, and a positioned element is painted after
 * everything that is not; with all of them positioned, the order is the page's own (the header, the main column, the
 * side column), whatever a template positions to draw its rules, dots and nodes. Then links that look like text, the
 * photo, rows, languages, the proficiency dots and tags (when the person turns them on), the icons, strengths (a bold
 * title over its description), and the lines of an entry head drawn from a recipe: the parts on the left, the aside on
 * the right. v392 FIX-PERF (DP1): the side column's contacts list is positioned too, so their title is read before them.
 */
export const V392_COMMON_RULES = `
.rt-header,.rt-heading,.rt-entry,.rt-language,.rt-strength,.rt-row,.rt-summary,.rt-skills,.rt-chips,.rt-side-contacts{
  position:relative}
.rt-side-contacts .rt-contacts{position:relative}
.rt-contact-link,.rt-meta-link{color:inherit;text-decoration:none}
.rt-icon{display:block;flex:none;width:1em;height:1em;overflow:visible}
${HEADER_PHOTO_RULES}
${ROW_RULES}
.rt-language{display:flex;align-items:flex-start;justify-content:space-between;gap:0.75em}
.rt-language-text{display:block;min-width:0}
.rt-language-name{font-weight:700}
${levelRules('var(--rt-secondary)')}
.rt-skills{display:flex;flex-direction:column;gap:0.15em}
.rt-tags{display:flex;flex-wrap:wrap;gap:0.4em 0.6em}
${TAG_RULES}
.rt-strength{display:flex;align-items:flex-start;gap:0.6em}
.rt-strength-text{display:flex;flex-direction:column;gap:0.1em;min-width:0}
.rt-strength-title{font-weight:700}
.rt-entry{display:flex;flex-direction:column}
.rt-entry-head{display:flex;flex-direction:column}
.rt-entry-line{display:flex;align-items:baseline;justify-content:space-between;gap:0.75em}
.rt-entry-main{flex:1 1 auto;min-width:0}
.rt-entry-main .rt-entry-title,.rt-entry-main .rt-entry-subtitle{display:inline}
.rt-entry-aside{flex:none;text-align:right}
.rt-entry-aside .rt-text{white-space:pre}
.rt-contact .rt-icon{margin-top:${FIRST_LINE}}
`;

/** The contacts one to a line, each after its icon (a side column's contacts, or a header's). */
export const ICON_CONTACT_RULES = `
.rt-contacts{display:flex;flex-direction:column;gap:0.3em}
.rt-contact{display:flex;align-items:flex-start;gap:0.5em;min-width:0}
.rt-contact .rt-text{overflow-wrap:anywhere}
`;
