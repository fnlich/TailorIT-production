import { scopedCss } from './templates.css';
import { capsRules, dotBulletRules, pt, V392_COMMON_RULES } from './v392.css';

// Cobalt, after the design the owner added on 2026-11-29: a centred header in the primary colour (cobalt blue): the
// name large and bold, the title under it, the contacts small and grey with wide spaces between them, and a thick rule
// in the secondary colour (the same blue) under it all. Two columns, the side column on the right. Section titles in
// bold blue capitals over a thin blue rule. A role prints its title in bold blue, then the employer on the left and
// "dates | place" on the right, small and grey; its description is a grey scope line; bullets are black dots before
// grey text. In the side column an entry prints its name in bold blue over its school or issuer and its years, in grey.
// The name is Lato (the design's Lato-like face), the body Open Sans.

const TEXT = '#4d4d4d';
const GREY = '#666666';

export function cobaltCss(): string {
  return scopedCss(
    'two-column-cobalt',
    `
&{color:${TEXT}}
${capsRules()}
${V392_COMMON_RULES}

.rt-header{display:flex;flex-direction:column-reverse;align-items:center;gap:${pt(8)};padding-bottom:${pt(10)};
  border-bottom:${pt(3.5)} solid var(--rt-secondary)}
.rt-header-main{display:flex;flex-direction:column;align-items:center;max-width:100%;text-align:center}
.rt-name{font-family:var(--rt-heading-font);font-size:${pt(28)};font-weight:700;line-height:1.15;color:var(--rt-primary)}
.rt-title{margin-top:${pt(3)};font-family:var(--rt-heading-font);font-size:${pt(13)};line-height:1.3;color:var(--rt-primary)}
.rt-contacts{display:flex;flex-wrap:wrap;justify-content:center;gap:${pt(2)} ${pt(18)};margin-top:${pt(7)};
  font-size:${pt(8.5)};line-height:1.35;color:${GREY}}
.rt-contact{min-width:0}
.rt-contact .rt-text{overflow-wrap:anywhere}

.rt-heading{padding-bottom:${pt(2.5)};border-bottom:${pt(1.2)} solid var(--rt-secondary)}
.rt-heading-text{font-family:var(--rt-heading-font);font-size:${pt(10)};font-weight:700;line-height:1.3;letter-spacing:0.04em;
  color:var(--rt-primary)}

.rt-group-name{font-family:var(--rt-heading-font);font-size:${pt(9)};font-weight:700;color:var(--rt-primary)}
.rt-strength-title,.rt-language-name{color:var(--rt-primary)}

.rt-entry{gap:${pt(3)}}
.rt-entry-head{gap:${pt(1.5)}}
.rt-entry-head[data-head=main] [data-line=title]{font-family:var(--rt-heading-font);font-size:${pt(12)};font-weight:700;
  color:var(--rt-primary)}
.rt-entry-head[data-head=main] [data-line=sub],.rt-entry-head[data-head=main] [data-line=facts]{font-size:${pt(8.5)};
  color:${GREY}}
.rt-entry-head[data-head=side] [data-line=title]{font-family:var(--rt-heading-font);font-weight:700;color:var(--rt-primary)}
.rt-entry-head[data-head=side] [data-line=subtitle],.rt-entry-head[data-head=side] [data-line=meta],
  .rt-entry-head[data-head=side] [data-line=facts]{color:${GREY}}
.rt-entry-head[data-head=side] [data-line=meta],.rt-entry-head[data-head=side] [data-line=facts]{font-size:${pt(9)}}
.rt-entry-desc{color:${GREY}}
${dotBulletRules(pt(2), '#1f1f1f', 0.32)}
`,
  );
}
