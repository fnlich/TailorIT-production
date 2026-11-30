import { scopedCss } from './templates.css';
import { capsRules, declare, dotBulletRules, MAX_TRACKING, pt, tintOf, V392_COMMON_RULES } from './v392.css';

// Harbor, after the design the owner added on 2026-11-29: a very dark navy block across the top of page 1 (the header
// bleeds, in the primary colour): the name very large and white, the title in the secondary colour (teal), a thin
// light divider, the contacts spread across the width in white, and a teal stripe along its bottom edge. A light
// blue-grey band behind the side column on the right, from the top of every page to its bottom (the background's).
// Section titles after a small teal square, in letter-spaced capitals; in the main column a thin grey rule runs on to
// the column's edge. A role prints the employer in bold after a teal bar, " | place" in grey, the dates in bold on the
// right; then the role in bold (a later role at the same employer: the role and its own dates). Bullets are "•" before
// grey text. In the side column a degree prints its school in bold, the degree, then its years. Changed from the
// design: Open Sans stands in for its Fira Sans (not bundled); the squares and the bar are the teal mixed 62% with
// black, as the design's darker teal.

const NAVY = 'var(--rt-primary)';
const TEAL = 'var(--rt-secondary)';
const TEAL_DARK = 'color-mix(in srgb, var(--rt-secondary) 62%, #000000)';
/** The side column's band: the primary's hue, very light. */
export const HARBOR_BAND = tintOf('--rt-primary', 0.955, 0.3, 7);
const DIVIDER = 'color-mix(in srgb, var(--rt-primary) 55%, #ffffff)';
const DARK = '#1f1f1f';
const TEXT = '#555555';
/** The band starts this far left of the side column's text. */
export const HARBOR_BAND_PAD_PX = 16;

export function harborCss(): string {
  return scopedCss(
    'two-column-harbor',
    `
&{color:${TEXT}}
${capsRules()}
${V392_COMMON_RULES}

.rt-header{display:flex;align-items:center;gap:${pt(16)};padding:${pt(24)} var(--rt-margin) ${pt(16)};background:${NAVY};
  border-bottom:${pt(4)} solid ${TEAL}}
.rt-header-main{display:flex;flex-direction:column;flex:1 1 auto;min-width:0}
.rt-name{font-family:var(--rt-heading-font);font-size:${pt(32)};font-weight:700;line-height:1.1;color:#ffffff}
.rt-title{margin-top:${pt(4)};font-family:var(--rt-heading-font);font-size:${pt(12)};font-weight:600;line-height:1.3;
  color:${TEAL}}
.rt-contacts{margin-top:${pt(10)};padding-top:${pt(8)};border-top:1px solid ${DIVIDER};font-size:${pt(10)};line-height:1.35;
  color:#ffffff}
.rt-contact-line{display:flex;flex-wrap:wrap;justify-content:space-between;gap:${pt(3)} ${pt(16)}}
.rt-contact{min-width:0}
.rt-contact .rt-text{overflow-wrap:anywhere}

.rt-heading{display:flex;align-items:center;gap:${pt(7)}}
.rt-heading::before{content:'';flex:none;width:${pt(7)};height:${pt(7)};background:${TEAL_DARK}}
.rt-heading[data-column=main]::after{content:'';flex:1 1 0;min-width:0;border-top:1px solid #c8c8c8}
.rt-heading-text{font-family:var(--rt-heading-font);font-size:${pt(10)};font-weight:700;line-height:1.3;
  letter-spacing:${MAX_TRACKING};color:${NAVY}}

.rt-group-name{font-weight:700;color:${DARK}}
.rt-strength-title,.rt-language-name{color:${DARK}}

.rt-entry{gap:${pt(3)}}
.rt-entry-head{gap:${pt(1.5)}}
.rt-entry-head[data-head=main] [data-line=head]{padding-left:${pt(7)};border-left:${pt(3)} solid ${TEAL_DARK}}
.rt-entry-head[data-head=main] [data-line=head] .rt-meta-sep,.rt-entry-head[data-head=main] [data-line=head] .rt-meta-item{
  font-size:${pt(9.5)};color:#666666}
.rt-entry-head[data-head=main] .rt-entry-lead{font-family:var(--rt-heading-font);font-size:${pt(12.5)};font-weight:700;
  color:${DARK}}
.rt-entry-head .rt-entry-aside{font-size:${pt(9.5)};font-weight:700;color:#444444}
.rt-entry-head[data-head=main] .rt-entry-second,.rt-entry-head[data-head=continued] .rt-entry-second{font-weight:700;
  color:${DARK}}
.rt-entry-head[data-head=main] [data-line=sub],.rt-entry-head[data-head=main] [data-line=facts],
  .rt-entry-head[data-head=continued] [data-line=sub],.rt-entry-head[data-head=continued] [data-line=facts]{
  padding-left:${pt(10)}}
.rt-entry-head [data-line=facts]{font-size:${pt(9.5)}}
.rt-entry-head[data-head=side] [data-line=title],.rt-entry-head[data-head=school] [data-line=title]{font-weight:700;color:${DARK}}
.rt-entry-head[data-head=side] [data-line=meta],.rt-entry-head[data-head=school] [data-line=meta]{font-size:${pt(9)};
  font-weight:700;color:#5c5c5c}
${dotBulletRules(pt(2), TEXT, 0.3)}

.rt-band{position:absolute;top:0;bottom:0;left:var(--rt-band-x);width:var(--rt-band-w);${declare('background', HARBOR_BAND)}}
`,
  );
}
