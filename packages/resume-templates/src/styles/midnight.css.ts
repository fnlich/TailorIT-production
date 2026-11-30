import { scopedCss } from './templates.css';
import { capsRules, dotBulletRules, MAX_TRACKING, pt, V392_COMMON_RULES } from './v392.css';

// Midnight, after the design the owner added on 2026-11-29: a deep navy block across the top of page 1 (the header
// bleeds, in the primary colour) with the name huge and cream, the title in the secondary colour (orange), a career
// trail of the employers in bold white, the contacts in a muted blue-grey, a thin rule, the summary in a light
// blue-grey and a row of up to five tiles of a lighter navy, each a big orange figure over a tiny label. Under it two
// columns on a warm off-white page (the background's): section titles in small orange capitals over an orange rule;
// a role prints its employer large and bold with its place small and grey beside it, then the role with its dates,
// an italic grey scope line and dark bullets before grey text; in the side column skill groups are small grey
// capitals over bold skills, a degree its school in bold, the degree, then "years · GPA". Changed from the design: the
// titles on the off-white page are the orange mixed 62% with black, so they read at 4.5:1 (the bright orange is kept
// on the navy); Poppins stands in for the name's geometric face, Open Sans for the body. v392 FIX-PERF (DP6 L5): a
// contact and an employer of the trail never break; the lines wrap between them.

const NAVY = 'var(--rt-primary)';
const ORANGE = 'var(--rt-secondary)';
/** The page's off-white: a touch of the orange in a light grey. */
export const MIDNIGHT_PAGE = 'color-mix(in srgb, var(--rt-secondary) 5%, #f8f8f8)';
const CREAM = 'color-mix(in srgb, var(--rt-secondary) 8%, #f6f6f6)';
const MUTED = 'color-mix(in srgb, var(--rt-primary) 22%, #ffffff)';
const SUMMARY = 'color-mix(in srgb, var(--rt-primary) 12%, #ffffff)';
const HEADER_RULE = 'color-mix(in srgb, var(--rt-primary) 60%, #ffffff)';
const TILE = 'color-mix(in srgb, var(--rt-primary) 88%, #ffffff)';
const TILE_LABEL = 'color-mix(in srgb, var(--rt-primary) 25%, #ffffff)';
const TITLE_ON_PAGE = 'color-mix(in srgb, var(--rt-secondary) 62%, #000000)';
const DARK = '#1f1f1f';
const TEXT = '#4a4a4a';
const GREY = '#5c5c5c';

export function midnightCss(): string {
  return scopedCss(
    'two-column-midnight',
    `
&{color:${TEXT}}
${capsRules({ headings: ['.rt-group-name', '.rt-metric-label'] })}
${V392_COMMON_RULES}

.rt-header{display:flex;align-items:flex-start;gap:${pt(16)};padding:${pt(30)} var(--rt-margin) ${pt(24)};background:${NAVY}}
.rt-header-main{display:flex;flex-direction:column;flex:1 1 auto;min-width:0}
.rt-name{font-family:var(--rt-heading-font);font-size:${pt(36)};font-weight:700;line-height:1.1;color:${CREAM}}
.rt-title{margin-top:${pt(4)};font-family:var(--rt-heading-font);font-size:${pt(13)};line-height:1.3;color:${ORANGE}}
.rt-trail{margin-top:${pt(6)};font-family:var(--rt-heading-font);font-size:${pt(9.5)};font-weight:700;line-height:1.35;
  color:#ffffff}
.rt-trail-sep{white-space:pre-wrap}
.rt-trail-item{white-space:nowrap}
.rt-contacts{margin-top:${pt(5)};font-size:${pt(9)};line-height:1.4;color:${MUTED}}
.rt-contact{display:inline;white-space:nowrap}
.rt-contact .rt-text{white-space:nowrap}
.rt-contact-sep{white-space:pre-wrap}
.rt-header-rule{height:1px;margin:${pt(12)} 0;background:${HEADER_RULE}}
.rt-header-summary{color:${SUMMARY}}
.rt-metrics{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:${pt(8)};margin-top:${pt(14)}}
.rt-metric{display:flex;flex-direction:column;gap:${pt(2)};min-width:0;padding:${pt(8)} ${pt(10)};border-radius:${pt(3)};
  background:${TILE}}
.rt-metric-value{font-family:var(--rt-heading-font);font-size:${pt(20)};font-weight:700;line-height:1.1;color:${ORANGE}}
.rt-metric-label{font-size:${pt(6)};font-weight:700;line-height:1.3;letter-spacing:0.08em;color:${TILE_LABEL}}

.rt-heading{padding-bottom:${pt(3)};border-bottom:${pt(1.2)} solid ${ORANGE}}
.rt-heading-text{font-family:var(--rt-heading-font);font-size:${pt(8.5)};font-weight:700;line-height:1.3;
  letter-spacing:${MAX_TRACKING};color:${TITLE_ON_PAGE}}

.rt-group-name{font-size:${pt(8.5)};font-weight:700;letter-spacing:0.06em;color:${GREY}}
.rt-skill-list{font-size:${pt(10)};font-weight:700;color:${DARK}}
.rt-strength-title,.rt-language-name{color:${DARK}}

.rt-entry{gap:${pt(3)}}
.rt-entry-head{gap:${pt(1)}}
.rt-entry-head[data-head=main] .rt-entry-line{justify-content:flex-start;gap:${pt(8)}}
.rt-entry-head[data-head=main] .rt-entry-main{flex:0 1 auto}
.rt-entry-head[data-head=main] .rt-entry-lead{font-family:var(--rt-heading-font);font-size:${pt(14)};font-weight:700;
  color:${DARK}}
.rt-entry-head[data-head=main] .rt-entry-second{font-family:var(--rt-heading-font);font-size:${pt(11.5)};color:${DARK}}
.rt-entry-head[data-head=main] .rt-entry-aside,.rt-entry-head[data-head=main] [data-line=facts]{font-size:${pt(8.5)};
  color:${GREY}}
.rt-entry-head[data-head=side] [data-line=title],.rt-entry-head[data-head=school] [data-line=title]{font-weight:700;
  color:${DARK}}
.rt-entry-head [data-line=subtitle],.rt-entry-head [data-line=meta],.rt-entry-head [data-line=facts]{color:${GREY}}
.rt-entry-head [data-line=meta],.rt-entry-head [data-line=facts]{font-size:${pt(9)}}
.rt-entry-desc{font-style:italic;color:${GREY}}
${dotBulletRules(pt(2), DARK, 0.32)}

.rt-page{position:absolute;left:0;top:0;width:100%;height:100%;background:${MIDNIGHT_PAGE}}
`,
  );
}
