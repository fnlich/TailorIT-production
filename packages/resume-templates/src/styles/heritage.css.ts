import { scopedCss } from './templates.css';
import { capsRules, dotBulletRules, ICON_CONTACT_RULES, pt, V392_COMMON_RULES } from './v392.css';

// Heritage, after the design the owner added on 2026-11-29: one column in a book serif. The name large, bold and in the
// primary colour (olive gold), the title in italics, the contacts after thin-line icons, spread across a thin box in
// the primary colour. Section titles large, in the primary colour, followed by a line in the secondary colour (gold)
// that runs on to the right margin at the foot of the title. Roles, degrees, projects and the other full entries sit on
// a gold timeline: a gold dot at the first line, a gold bar down the entry; a role prints the employer and the place
// (in italics, on the right), then the role and the dates (in italics, on the right); a degree its school " | place"
// and its years, then a gold bullet and the degree. Certificates and the other short entries print on one line after
// a gold dot, "Name | issuer"; skills as gold-bulleted "Group: skills" lines; bullets are small gold dots before grey
// text. Changed from the design: Gelasio (bundled, Georgia's widths) stands in for its Lora-like serif.

const OLIVE = 'var(--rt-primary)';
const GOLD = 'var(--rt-secondary)';
const DARK = '#222222';
const TEXT = '#555555';

/** The kinds on the timeline: a bar down the entry and a dot at its first line. */
const RAIL = ['experience', 'education', 'projects', 'volunteering', 'custom'];
/** The short kinds: one line after a dot. */
const DOTTED = ['certifications', 'awards', 'publications', 'courses', 'references'];
/**
 * v392 FIX-PERF (DP6 L7): the one dot of the lists and the short entries (skills, strengths, certificates...): the same
 * size at the same place, so they line up down the page.
 */
const DOT_INDENT = pt(15);
const DOT = `content:'';position:absolute;left:${pt(3)};top:calc((var(--rt-line-height) - 0.5) * 0.5em);width:0.5em;height:0.5em;
  border-radius:50%;background:${GOLD}`;
const of = (kinds: readonly string[], inner = '') => kinds.map((kind) => `.rt-entry[data-kind=${kind}]${inner}`).join(',');

export function heritageCss(): string {
  return scopedCss(
    'one-column-heritage',
    `
&{color:${TEXT}}
${capsRules()}
${V392_COMMON_RULES}
${ICON_CONTACT_RULES}

.rt-header{display:flex;align-items:flex-start;gap:${pt(16)}}
.rt-header-main{display:flex;flex-direction:column;flex:1 1 auto;min-width:0}
.rt-name{font-family:var(--rt-heading-font);font-size:${pt(30)};font-weight:700;line-height:1.15;color:${OLIVE}}
.rt-title{margin-top:${pt(2)};font-family:var(--rt-heading-font);font-size:${pt(15)};font-style:italic;line-height:1.3;
  color:${DARK}}
.rt-contacts{flex-direction:row;flex-wrap:wrap;justify-content:space-between;gap:${pt(4)} ${pt(14)};margin-top:${pt(12)};
  padding:${pt(6)} ${pt(10)};border:${pt(1)} solid ${OLIVE};font-size:${pt(10)};color:#333333}
.rt-contact .rt-icon{color:${OLIVE}}

.rt-heading{display:flex;align-items:flex-end;gap:${pt(10)}}
.rt-heading::after{content:'';flex:1 1 0;min-width:0;margin-bottom:${pt(5)};border-bottom:${pt(1.5)} solid ${GOLD}}
.rt-heading-text{font-family:var(--rt-heading-font);font-size:${pt(18)};font-weight:600;line-height:1.25;color:${OLIVE}}

.rt-summary{color:${TEXT}}
.rt-skill-list,.rt-strength-line{position:relative;padding-left:${DOT_INDENT}}
.rt-skill-list::before,.rt-strength-line::before{${DOT}}
.rt-group-name,.rt-group-sep,.rt-strength-title,.rt-strength-sep{font-weight:700;color:${DARK}}
.rt-strength-title{display:inline}
.rt-language-name{color:${DARK}}

.rt-entry{gap:${pt(3)}}
${of(RAIL)}{position:relative;margin-left:${pt(4)};padding-left:${pt(14)};border-left:${pt(2.5)} solid ${GOLD}}
${of(RAIL, '::before')}{content:'';position:absolute;left:${pt(-4.75)};top:${pt(4.2)};width:${pt(7)};height:${pt(7)};
  border-radius:50%;background:${GOLD}}
${of(DOTTED)}{position:relative;padding-left:${DOT_INDENT}}
${of(DOTTED, '::before')}{${DOT}}
.rt-entry-head{gap:${pt(1)}}
.rt-entry-line{display:flex;align-items:baseline;justify-content:space-between;gap:0.75em}
.rt-entry-lead,.rt-entry-sub,.rt-entry-head[data-head=school] [data-line=head] .rt-entry-subtitle{font-family:var(--rt-heading-font);
  font-size:${pt(11)};font-weight:700;color:${DARK}}
.rt-entry-aside,.rt-entry-head[data-head=school] [data-line=head] .rt-meta-item{font-style:italic;color:${TEXT}}
.rt-entry-head[data-head=inline] .rt-entry-title{font-weight:700;color:${DARK}}
.rt-entry-head[data-head=inline] .rt-entry-subtitle{font-style:italic}
.rt-entry-head[data-head=inline] .rt-entry-line{display:block}
.rt-entry-head[data-head=inline] .rt-entry-title{display:inline}
.rt-entry-head[data-head=school] [data-line=degree]{position:relative;padding-left:${pt(12)};color:${DARK}}
.rt-entry-head[data-head=school] [data-line=degree]::before{content:'';position:absolute;left:${pt(1)};
  top:calc((var(--rt-line-height) - 0.4) * 0.5em);width:0.4em;height:0.4em;border-radius:50%;background:${GOLD}}
.rt-details{display:flex;flex-wrap:wrap;gap:0 1em;font-size:${pt(9.5)};color:${TEXT}}
${dotBulletRules(pt(2), GOLD, 0.34)}
`,
  );
}
