import { html, render, svg } from 'lit';
import { formatDay } from './presentation.ts';
import type { DashboardCase, DashboardEvent } from './types.ts';

export function createHistoryChart(root: Document) {
  let chartDays: Array<{ x: number; y: number; label: string }> = [];
  function renderChart(
    container: HTMLElement,
    cases: readonly DashboardCase[],
    events: readonly DashboardEvent[],
    period: number,
  ) {
    const N = period,
      today = new Date();
    const createdByCase = new Map(cases.map(({ id, created }) => [id, created]));
    today.setHours(23, 59, 59, 999);
    const pts = Array.from({ length: N }, (_, i) => {
      const d = new Date(today);
      d.setDate(d.getDate() - N + 1 + i);
      const count = (k: string) => events.filter((ev) => ev.kind === k && new Date(ev.at) <= d).length;
      return {
        d,
        opened:
          cases.filter((c) => new Date(c.created) <= d).length +
          events.filter(
            (ev) => ev.kind === 'queued' && new Date(ev.at) <= d && (ev.caseId ? createdByCase.get(ev.caseId) : undefined) !== ev.at,
          ).length,
        done: count('confirmed'),
      };
    });
    const max = Math.max(2, ...pts.map((p) => Math.max(p.opened, p.done))),
      cap = max % 2 ? max + 1 : max;
    const X = (i: number) => 32 + (i * 478) / (N - 1),
      Y = (v: number) => 126 - (v * 108) / cap;
    const path = (k: 'opened' | 'done') =>
      pts
        .map((p, i) => {
          const x = X(i).toFixed(1);
          const y = Y(p[k]).toFixed(1);
          return i ? 'H' + x + 'V' + y : 'M' + x + ' ' + y;
        })
        .join(' ');
    chartDays = pts.map((p, i) => ({
      ...p,
      x: X(i),
      y: Y(p.opened),
      label: formatDay(p.d, true) + ' · ' + p.opened + ' Anfragen · ' + p.done + ' bestätigt',
    }));
    const ticks = [0, 0.25, 0.5, 0.75, 1];
    const openedPath = path('opened');
    const last = pts.at(-1);
    const summary = `Anfragen und bestätigte Löschungen der letzten ${N} Tage. Am Periodenende ${last?.opened ?? 0} Anfragen und ${last?.done ?? 0} Bestätigungen.`;
    render(
      html`
        <div class="graph-inspector" tabindex="0" role="slider" aria-label="Tageswerte im Schutzverlauf"
          aria-valuemin="1" aria-valuemax=${N} aria-valuenow=${N} aria-valuetext=${chartDays.at(-1)?.label ?? ''}>
          <svg class="chart" viewBox="0 0 532 158" role="img" aria-label=${summary}>
            <defs>
              <linearGradient id="area" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop stop-color="var(--chart-requests)" stop-opacity=".16" />
                <stop offset="1" stop-color="var(--chart-requests)" stop-opacity=".02" />
              </linearGradient>
            </defs>
            ${ticks.filter((tick) => Number.isInteger(cap * tick)).map((tick) => {
              const value = cap * tick;
              const y = Y(value);
              return svg`<path class="gridline" d=${`M32 ${y}H510`} /><text x="1" y=${y + 4}>${value}</text>`;
            })}
            <path d=${openedPath + ' L510 126 H32 Z'} fill="url(#area)" />
            <path d=${openedPath} fill="none" stroke="var(--chart-requests)" stroke-width="2.6" />
            <path d=${path('done')} fill="none" stroke="var(--chart-confirmed)" stroke-width="2.4" />
            ${ticks.map((tick, i) => {
              const day = Math.round((N - 1) * tick);
              const anchor = i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle';
              return svg`<text x=${X(day)} y="151" text-anchor=${anchor}>${formatDay(pts[day].d)}</text>`;
            })}
            <g class="chart-pointer" visibility="hidden">
              <line y1="12" y2="126" stroke="var(--chart-requests)" stroke-dasharray="3 3" />
              <rect x="-4" width="8" height="8" fill="var(--chart-requests)" stroke="white" stroke-width="2" />
            </g>
          </svg>
          <output class="chart-tip" hidden></output>
        </div>
      `,
      container,
    );
  }
  function inspectDay(box: Element, i: number) {
    const n = Math.min(chartDays.length - 1, Math.max(0, i)),
      point = chartDays[n];
    if (!point) return;
    box.setAttribute('aria-valuenow', String(n + 1));
    box.setAttribute('aria-valuetext', point.label);
    const marker = box.querySelector('.chart-pointer');
    if (!marker) return;
    marker.setAttribute('visibility', 'visible');
    marker.setAttribute('transform', 'translate(' + point.x + ',0)');
    marker.querySelector('rect')?.setAttribute('y', String(point.y - 4));
    const output = box.querySelector('output');
    if (!output) return;
    output.textContent = point.label;
    output.hidden = false;
  }
  function hideDay(box: Element) {
    box.querySelector('.chart-pointer')?.setAttribute('visibility', 'hidden');
    const output = box.querySelector('output');
    if (output) output.hidden = true;
  }
  root.addEventListener('pointermove', (ev) => {
    if (!(ev.target instanceof Element)) return;
    const box = ev.target.closest('.graph-inspector');
    if (!box) return;
    const svg = box.querySelector('svg'),
      matrix = svg?.getScreenCTM();
    if (!matrix) return;
    const x = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(matrix.inverse()).x;
    inspectDay(box, Math.round(((x - 32) / 478) * (chartDays.length - 1)));
  });
  root.addEventListener('pointerout', (ev) => {
    if (!(ev.target instanceof Element)) return;
    const box = ev.target.closest('.graph-inspector');
    if (box && !(ev.relatedTarget instanceof Node && box.contains(ev.relatedTarget)) && box !== root.activeElement) hideDay(box);
  });
  root.addEventListener('focusin', (ev) => {
    if (ev.target instanceof Element && ev.target.matches('.graph-inspector'))
      inspectDay(ev.target, Number(ev.target.getAttribute('aria-valuenow')) - 1);
  });
  root.addEventListener('focusout', (ev) => {
    if (ev.target instanceof Element && ev.target.matches('.graph-inspector')) hideDay(ev.target);
  });
  root.addEventListener('keydown', (ev) => {
    if (!(ev.target instanceof Element) || !ev.target.matches('.graph-inspector')) return;
    const n = Number(ev.target.getAttribute('aria-valuenow')) - 1,
      step = { ArrowLeft: n - 1, ArrowRight: n + 1, Home: 0, End: chartDays.length - 1 }[ev.key];
    if (step !== undefined) {
      ev.preventDefault();
      inspectDay(ev.target, step);
    }
  });

  return renderChart;
}
