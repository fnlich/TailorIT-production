'use client';

import { clsx } from 'clsx';
import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  effectiveTemplateId,
  normalizeResumeDocument,
  PAGE_SIZES,
  resolveDesign,
  RESUME_TEMPLATE_IDS,
  RESUME_TEMPLATES,
  type PageSizeId,
  type ResumeDocument,
  type ResumeTemplateId,
} from '@tailorit/shared';
import { SAMPLE_RESUME, THUMBNAIL_SLOTS, sampleResumeFor } from '@tailorit/resume-templates';
import { roleArchetypeOf, suggestedTemplatesFor, templatesInFieldOrder, type RoleArchetype } from '@tailorit/shared/roles';
import { Badge } from '@/components/ui/Badge';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { FieldSelect } from '../../roles/FieldSelect'; // v33 ROLES
import { useEditorField } from '../../roles/EditorField'; // v33 ROLES
import { ResumeCanvas } from '../pages/ResumeCanvas';
import type { EditorStore } from '../store/store';
import { PanelSection, SidePanel } from './SidePanel';

// Enhancv's Templates panel, docked beside the page: the fifteen templates as the sample person prints in them, in the
// order of RESUME_TEMPLATE_IDS (the four after the owner's originals first, then the five after their 2026-11-29
// designs; a click moves the resume onto that template, its content kept), the document size, and capital or normal
// section titles. v33 ROLES: the resume's
// Field heads the panel; the templates suggested for that field come first (marked), drawn with a sample person of
// that kind of work.

/**
 * v392 FIX-PERF: how far above and below the part of the panel that shows a thumbnail is painted already, as a share of
 * the panel's height (a row of tiles is about a third of it): the next row is painted just before it scrolls in.
 */
const TILE_PAINT_MARGIN = 0.1;

/** v392 FIX-PERF: the nearest ancestor of `element` that scrolls its content up and down; null for the page itself. */
function scrollRootOf(element: Element): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll') return parent;
  }
  return null;
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((item) => b.has(item));

/**
 * v392 FIX-PERF: the tiles in or near the part of the panel that shows (`data-template-tile` under `grid`); null, every
 * tile, until first measured or where the panel does not scroll. Every thumbnail the panel paints is work in every
 * frame the page draws, typing on the page included, wherever it sits in the list (the browser paints the whole list):
 * fifteen of them (v3.9.2's five added to the ten) held keystrokes up past a frame. Measured again when the panel
 * scrolls or a part of it changes size, never on a frame of its own: no IntersectionObserver, which the browser
 * computes in every frame it draws.
 */
function usePaintedTiles(grid: RefObject<HTMLElement | null>, order: string): ReadonlySet<string> | null {
  const [painted, setPainted] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const element = grid.current;
    const root = element ? scrollRootOf(element) : null;
    if (!element || !root) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const view = root.getBoundingClientRect();
      const margin = view.height * TILE_PAINT_MARGIN;
      const next = new Set<string>();
      for (const tile of element.querySelectorAll<HTMLElement>('[data-template-tile]')) {
        const box = tile.getBoundingClientRect();
        if (box.bottom >= view.top - margin && box.top <= view.bottom + margin) next.add(tile.dataset.templateTile ?? '');
      }
      setPainted((previous) => (previous && sameSet(previous, next) ? previous : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    schedule();
    root.addEventListener('scroll', schedule, { passive: true });
    // The panel's height, and the parts above the tiles (the Field select once its field is known) moving them.
    const sizes = new ResizeObserver(schedule);
    sizes.observe(root);
    for (const part of root.children) sizes.observe(part);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('scroll', schedule);
      sizes.disconnect();
    };
  }, [grid, order]);
  return painted;
}

/**
 * One template as the sample person prints in it. It draws once: typing on the page changes none of its props. v392
 * FIX-PERF: painted only while it is in or near the panel's view (`painted`, usePaintedTiles), and measured without a
 * ResizeObserver (a still canvas).
 */
const TemplateTile = memo(function TemplateTile({
  templateId,
  current,
  store,
  archetype,
  suggested,
  painted,
}: {
  templateId: ResumeTemplateId;
  current: boolean;
  store: EditorStore;
  archetype: RoleArchetype | null;
  suggested: boolean;
  painted: boolean;
}) {
  // v33 ROLES: the sample of the resume's kind of work (SAMPLE_RESUME without a field).
  const document = useMemo(
    () => normalizeResumeDocument({ templateId }, archetype ? sampleResumeFor(archetype) : SAMPLE_RESUME),
    [templateId, archetype],
  );
  const page = PAGE_SIZES.letter;
  return (
    <button
      type="button"
      aria-pressed={current}
      data-template-tile={templateId}
      onClick={() => store.setTemplate(templateId)}
      className="group flex flex-col gap-2 rounded-control text-left outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span
        className={clsx(
          'relative block w-full overflow-hidden rounded-control border bg-surface',
          current ? 'border-primary ring-2 ring-primary' : 'border-border group-hover:border-control-hover group-hover:shadow-card',
        )}
        style={{ aspectRatio: `${page.widthPx} / ${page.heightPx}` }}
      >
        {/* Contained: nothing the page does (typing, a reflow) touches a thumbnail's style or layout. v392 FIX-PERF: away
            from the panel's view, not painted either. */}
        <span
          aria-hidden="true"
          inert
          data-tile-painted={painted ? '' : undefined}
          className={clsx('pointer-events-none absolute inset-0 [contain:strict]', !painted && '[content-visibility:hidden]')}
        >
          <ResumeCanvas document={document} mode="static" slots={THUMBNAIL_SLOTS} still />
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-foreground">
        {RESUME_TEMPLATES[templateId].name}
        {suggested ? <Badge tone="neutral">Suggested</Badge> : null}
      </span>
    </button>
  );
});

export function TemplatesPanel({ document, store, onClose }: { document: ResumeDocument; store: EditorStore; onClose(): void }) {
  const current = effectiveTemplateId(document);
  const design = resolveDesign(document.design, RESUME_TEMPLATES[current]);
  return (
    <SidePanel title="Templates" onClose={onClose}>
      <TemplatesPanelBody current={current} pageSize={design.pageSize} uppercaseHeadings={design.uppercaseHeadings} store={store} />
    </SidePanel>
  );
}

/**
 * The panel's Field, size, titles and tiles. v392 FIX-PERF: drawn again only when the template, the size or the titles
 * change, not on each keystroke on the page (the panel gets the whole document).
 */
const TemplatesPanelBody = memo(function TemplatesPanelBody({
  current,
  pageSize,
  uppercaseHeadings,
  store,
}: {
  current: ResumeTemplateId;
  pageSize: PageSizeId;
  uppercaseHeadings: boolean;
  store: EditorStore;
}) {
  const field = useEditorField();
  const archetype = field.familyId ? roleArchetypeOf(field.familyId) : null;
  const suggested = suggestedTemplatesFor(field.familyId);
  const order = templatesInFieldOrder(RESUME_TEMPLATE_IDS, field.familyId);
  const grid = useRef<HTMLDivElement | null>(null);
  const painted = usePaintedTiles(grid, order.join()); // v392 FIX-PERF
  return (
    <>
      {field.resumeId ? <FieldSelect resumeId={field.resumeId} /> : null}
      <PanelSection title="Document size">
        <SegmentedControl
          aria-label="Document size"
          size="sm"
          value={pageSize}
          onValueChange={(size) => store.setPageSize(size)}
          items={[
            { value: 'a4', label: 'A4' },
            { value: 'letter', label: 'US Letter' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Section titles">
        <SegmentedControl
          aria-label="Section titles"
          size="sm"
          value={uppercaseHeadings ? 'upper' : 'normal'}
          onValueChange={(value) => store.setUppercaseHeadings(value === 'upper')}
          items={[
            { value: 'normal', label: 'Aa' },
            { value: 'upper', label: 'AA' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Templates">
        <div ref={grid} className="grid grid-cols-2 gap-4">
          {order.map((templateId) => (
            <TemplateTile
              key={templateId}
              templateId={templateId}
              current={templateId === current}
              store={store}
              archetype={archetype}
              suggested={suggested.includes(templateId)}
              painted={painted === null || painted.has(templateId)}
            />
          ))}
        </div>
      </PanelSection>
    </>
  );
});
