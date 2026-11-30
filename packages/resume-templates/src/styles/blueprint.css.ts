import { scopedCss } from './templates.css';
import {
  capsRules,
  declare,
  dotBulletRules,
  ICON_CONTACT_RULES,
  MAX_TRACKING,
  pt,
  tintOf,
  V392_COMMON_RULES,
} from './v392.css';

// Blueprint, after the design the owner added on 2026-11-29: a light banner in a tint of the primary colour (navy) across
// the top of page 1 (the header bleeds), the name in heavy, letter-spaced capitals between two thin lines that each end
// in a hollow circle, the title under it; on every later page a short banner with the name and "title · Page N" (the
// background's). Two columns, the side column on the left, split by a navy line (the background's) that a rule meets
// at a hollow node at every section break, and between employers in the main column. A pink dot behind the first
// letter of every section title. Changed from the design: the dot is the secondary colour mixed 72% with white, so the
// navy letter on it reads at 4.5:1; Poppins (bold) stands in for the name's Montserrat-like heavy face, Open Sans for
// the humanist body. v392 FIX-PERF: the PDF's text reads the header, the contacts, the main column, then the rest of
// the side column (the main column and the side's sections painted in that order, DP1); no node at the top of a
// column on a later page (L1); with a photo, the photo outside the right line and the name centred (L3); a side
// degree's school in capitals (L6); the summary justified in the main column only (L8).

/** The banner: the primary's hue, light. */
export const BLUEPRINT_BANNER = tintOf('--rt-primary', 0.93, 0.45, 14);
/** The dot behind a section title's first letter. */
const DOT = 'color-mix(in srgb, var(--rt-secondary) 72%, #ffffff)';
const TEXT = '#333333';
const GREY = '#666666';
/** The rule and its node: 1.5pt lines, a 9px hollow circle. */
const LINE_PX = 2;
const NODE_PX = 9;
/** The space above an employer in the main column (its rule sits half way). */
export const BLUEPRINT_EMPLOYER_GAP_PX = 20;
/** v392 FIX-PERF (DP6 L3): the header photo's size (the shared photo rules'). */
const PHOTO_PX = 72;
/** The short banner at the top of every page after the first (6% of a Letter page). */
export const BLUEPRINT_RUNNING_PX = 63;

/** Where a section break's rule sits above a title: half way up the space between the sections. */
export const nodeTop = (gapPx: number) => `${Math.round((-gapPx / 2 - LINE_PX / 2) * 100) / 100}px`;

const node = (side: 'left' | 'right') => `${side}:${-NODE_PX / 2}px`;

export function blueprintCss(): string {
  return scopedCss(
    'two-column-blueprint',
    `
&{color:${TEXT}}
${capsRules({ name: ['.rt-running-name'] })}
${V392_COMMON_RULES}
${ICON_CONTACT_RULES}

.rt-header{display:flex;flex-direction:row-reverse;align-items:center;gap:${pt(14)};padding:${pt(22)} var(--rt-margin);
  ${declare('background', BLUEPRINT_BANNER)}}
.rt-header-main{display:flex;flex-direction:column;flex:1 1 auto;min-width:0}
.rt-name-row{display:flex;align-items:center;gap:${pt(10)}}
.rt-name-rule{position:relative;flex:1 1 0;min-width:${pt(18)};height:${pt(1)};background:var(--rt-primary)}
.rt-name-rule[data-side=left]{margin-left:calc(-1 * var(--rt-margin))}
.rt-name-rule[data-side=right]{margin-right:calc(-1 * var(--rt-margin))}
.rt-name-rule::after{content:'';position:absolute;top:50%;width:${pt(6)};height:${pt(6)};margin-top:${pt(-3)};
  border:${pt(1)} solid var(--rt-primary);border-radius:50%;background:#ffffff}
.rt-name-rule[data-side=left]::after{right:${pt(-3)}}
.rt-name-rule[data-side=right]::after{left:${pt(-3)}}
.rt-name{flex:0 1 auto;min-width:0;font-family:var(--rt-heading-font);font-size:${pt(33)};font-weight:700;
  line-height:1.15;letter-spacing:0.06em;text-align:center;color:var(--rt-primary)}
.rt-title{margin-top:${pt(4)};font-size:${pt(12)};line-height:1.3;letter-spacing:0.08em;text-align:center;
  color:var(--rt-primary)}
.rt-header[data-photo] .rt-header-main{margin:0 ${pt(14)};padding:0 ${PHOTO_PX}px}
.rt-header[data-photo] .rt-header-photo{position:absolute;top:50%;right:var(--rt-margin);margin-top:${-PHOTO_PX / 2}px}
.rt-header[data-photo] .rt-name-rule[data-side=left]{margin-left:calc(-1 * var(--rt-margin) - ${PHOTO_PX}px - ${pt(14)})}
.rt-header[data-photo] .rt-name-rule[data-side=right]{margin-right:0}

.rt-heading{position:relative;z-index:0;padding-left:${pt(2)}}
.rt-heading::before{content:'';position:absolute;z-index:-1;left:${pt(-4)};top:${pt(-3.5)};width:${pt(13)};height:${pt(13)};
  border-radius:50%;background:${DOT}}
.rt-heading-text{font-family:var(--rt-heading-font);font-size:${pt(12.5)};font-weight:700;line-height:1.25;
  letter-spacing:${MAX_TRACKING};color:var(--rt-primary)}
.rt-node{display:none;position:absolute;height:${LINE_PX}px;background:var(--rt-primary)}
.rt-node::after{content:'';position:absolute;top:50%;width:${NODE_PX}px;height:${NODE_PX}px;margin-top:${-NODE_PX / 2}px;
  border:${LINE_PX}px solid var(--rt-primary);border-radius:50%;background:#ffffff}
.rt-heading[data-break] .rt-node{display:block;top:var(--rt-node-top)}
.rt-heading[data-column=main] .rt-node,.rt-entry[data-column=main] .rt-node{left:calc(var(--rt-col-gap) * -0.5);right:0}
.rt-heading[data-column=side] .rt-node{left:0;right:calc(var(--rt-col-gap) * -0.5)}
.rt-heading[data-column=main] .rt-node::after,.rt-entry[data-column=main] .rt-node::after{${node('left')}}
.rt-heading[data-column=side] .rt-node::after{${node('right')}}
.rt-entry[data-break] .rt-node{display:block;top:${-BLUEPRINT_EMPLOYER_GAP_PX / 2 - LINE_PX / 2}px}
[data-rt-page-top] .rt-node{display:none}

.rt-paint{position:relative}
.rt-paint[data-column=main]{z-index:1}
.rt-paint[data-column=side]{z-index:2}

.rt-side-contacts{display:flex;flex-direction:column;gap:${pt(8)}}
.rt-contact .rt-icon{color:var(--rt-primary)}

.rt-paint[data-column=main] .rt-summary{text-align:justify}
.rt-group-name{font-size:${pt(10)};font-weight:700;color:var(--rt-primary)}
.rt-strength-title,.rt-language-name{color:var(--rt-primary)}

.rt-entry{position:relative;gap:${pt(3)}}
.rt-entry-head{gap:${pt(1)}}
.rt-entry-head[data-head=main] .rt-entry-lead{font-family:var(--rt-heading-font);font-size:${pt(11.5)};font-weight:700;
  color:var(--rt-primary)}
.rt-entry-head[data-head=main] .rt-entry-second{font-weight:400;color:#1f1f1f}
.rt-entry-head[data-head=main] .rt-entry-aside{font-size:${pt(9.5)};color:${GREY}}
.rt-entry-head[data-head=continued] .rt-entry-second{font-weight:700;color:#1f1f1f}
.rt-entry-head[data-head=continued] .rt-entry-aside{font-size:${pt(9.5)};color:${GREY}}
.rt-entry-head[data-head=side] [data-line=title],.rt-entry-head[data-head=school] [data-line=title]{font-size:${pt(10)};
  font-weight:700;color:var(--rt-primary)}
.rt-entry-head[data-head=school] [data-line=date]{font-weight:700;color:#1f1f1f}
.rt-entry-head[data-head=school] [data-line=title]{text-transform:uppercase}
.rt-entry-head [data-line=meta],.rt-entry-head [data-line=facts]{font-size:${pt(9.5)};color:${GREY}}
${dotBulletRules(pt(2), 'var(--rt-primary)', 0.32)}

.rt-running{position:absolute;left:0;top:0;width:100%;height:${BLUEPRINT_RUNNING_PX}px;display:flex;align-items:center;justify-content:space-between;
  gap:${pt(16)};padding:0 var(--rt-margin);${declare('background', BLUEPRINT_BANNER)};color:var(--rt-primary)}
.rt-running-name{font-family:var(--rt-heading-font);font-size:${pt(15)};font-weight:700;line-height:1.2;letter-spacing:0.06em;
  white-space:nowrap}
.rt-running-title{font-size:${pt(11)};line-height:1.2;letter-spacing:0.08em;text-align:right}
.rt-spine{position:absolute;left:calc(var(--rt-spine-x) - ${LINE_PX / 2}px);width:${LINE_PX}px;background:var(--rt-primary)}
`,
  );
}
