'use client';

import { type DateTimeFormatOptions, useFormatter, useTranslations } from 'next-intl';
import { type KeyboardEvent, type PointerEvent, useCallback, useRef, useState } from 'react';
import type { Summary } from './hooks';

type Point = Summary['history'][number];

/** The plot's height in pixels until it is measured; it grows with its card, never below this. */
const PLOT_HEIGHT = 224;

/**
 * The top of the value axis: the smallest clean number at or above the highest value that splits into two to four
 * equal steps, so the grid lines carry whole, round values.
 */
export function axisTop(max: number): { top: number; step: number } {
  let best = { top: 4, step: 2 };
  if (max <= 4) return best;
  best = { top: Number.POSITIVE_INFINITY, step: 1 };
  for (let scale = 1; scale <= max * 10; scale *= 10) {
    for (const base of [1, 2, 2.5, 5]) {
      const step = base * scale;
      if (!Number.isInteger(step)) continue;
      const steps = Math.max(2, Math.ceil(max / step));
      if (steps <= 4 && steps * step < best.top) best = { top: steps * step, step };
    }
  }
  return best;
}

/** A step line through one value per day: each day is a column of the same width, the value holds across it. */
function stepPath(values: number[], y: (value: number) => number): string {
  return values.map((value, day) => (day === 0 ? `M0 ${y(value)} H1` : `V${y(value)} H${day + 1}`)).join(' ');
}

/**
 * Cumulative progress since the first request: the cases there are (the tiles' "brokers contacted") as a blue line
 * with the share still in progress as a light band beneath it, and the cases done as a green line over a green wash.
 * It ends on the tiles' numbers, because the API counts both from the same cases. Hover, touch or the arrow keys
 * show any day; a table holds every change for screen readers.
 */
export function ProgressChart({ history, totals }: { history: Point[]; totals: Summary['totals'] }) {
  const t = useTranslations('app');
  const format = useFormatter();
  const [active, setActive] = useState<number | null>(null);
  // The plot fills its card, so its height is measured: end labels closer than 18 pixels would collide.
  const [plotHeight, setPlotHeight] = useState(PLOT_HEIGHT);
  const observer = useRef<ResizeObserver | null>(null);
  const plotRef = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!element) return;
    observer.current = new ResizeObserver(([entry]) => {
      if (entry) setPlotHeight(entry.contentRect.height);
    });
    observer.current.observe(element);
  }, []);
  if (history.length < 2) {
    return (
      <section className="flex flex-col rounded-xl border bg-card p-5 xl:p-6">
        <h2 className="font-semibold">{t('history')}</h2>
        <p className="mt-4 text-sm text-muted-foreground">{t('historyEmpty')}</p>
      </section>
    );
  }
  const days = history.length;
  const { top, step } = axisTop(Math.max(...history.map((point) => point.total)));
  const y = (value: number) => 100 - (value / top) * 100;
  const totalLine = stepPath(
    history.map((point) => point.total),
    y,
  );
  const doneLine = stepPath(
    history.map((point) => point.done),
    y,
  );
  const reversed = [...history].reverse();
  // The band between both lines: along the total line, then back along the done line.
  const band = `${totalLine} ${reversed
    .map((point, index) => `H${days - index} V${y(point.done)} H${days - index - 1}`)
    .join(' ')} Z`;
  const doneArea = `${doneLine} V100 H0 Z`;
  const ticks = Array.from({ length: top / step + 1 }, (_, index) => index * step);
  const last = history[days - 1]!;
  const since = history.find((point) => point.total > 0) ?? history[0]!;
  const day = (point: Point, options: DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
    format.dateTime(new Date(`${point.day}T12:00:00Z`), { ...options, timeZone: 'UTC' });
  const shown = active === null ? null : history[active]!;
  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * days);
    setActive(Math.min(days - 1, Math.max(0, index)));
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -days, End: days };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    setActive(Math.min(days - 1, Math.max(0, (active ?? days - 1) + move)));
  };
  // End labels sit beside the last values; two that would overlap give way to the legend, which has both.
  const endGap = (Math.abs(y(last.total) - y(last.done)) / 100) * plotHeight;
  const endLabels = endGap >= 18 ? [last.total, last.done] : last.total === last.done ? [last.total] : [];
  const legend = [
    { key: 'line', tone: 'bg-chart-1', label: t('statBrokers'), value: totals.brokers },
    { key: 'band', tone: 'bg-chart-1/20', label: t('statInProgress'), value: totals.inProgress },
    { key: 'line', tone: 'bg-chart-2', label: t('statResolved'), value: totals.resolved },
  ];
  const changes = history.filter(
    (point, index) =>
      index === 0 || point.total !== history[index - 1]!.total || point.done !== history[index - 1]!.done,
  );
  return (
    <section className="flex flex-col rounded-xl border bg-card p-5 xl:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <h2 className="font-semibold">{t('history')}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t('historySince', { date: day(since, { day: 'numeric', month: 'long', year: 'numeric' }) })}
          </p>
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
          {legend.map((item) => (
            <li key={item.label} className="flex items-center gap-2">
              <span
                className={
                  item.key === 'line' ? `h-0.5 w-3.5 rounded-full ${item.tone}` : `size-3 rounded-sm ${item.tone}`
                }
                aria-hidden="true"
              />
              {item.label}
              <span className="font-semibold text-foreground">{item.value}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-6 flex min-h-56 flex-1 flex-col pr-9 pl-11">
        <div ref={plotRef} className="relative min-h-0 flex-1">
          {ticks.map((tick) => (
            <span
              key={`label-${tick}`}
              className="absolute right-full mr-3 -translate-y-1/2 text-right text-[11px] leading-none text-muted-foreground tabular-nums"
              style={{ top: `${y(tick)}%` }}
              aria-hidden="true"
            >
              {tick}
            </span>
          ))}
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute inset-x-0 border-t border-border"
              style={{ top: `${y(tick)}%` }}
              aria-hidden="true"
            />
          ))}
          <svg
            className="absolute inset-0 size-full overflow-visible"
            viewBox={`0 0 ${days} 100`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d={band} className="fill-chart-1/10" />
            <path d={doneArea} className="fill-chart-2/15" />
            <path
              d={totalLine}
              className="fill-none stroke-chart-1"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={doneLine}
              className="fill-none stroke-chart-2"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {[
            { value: last.total, tone: 'bg-chart-1' },
            { value: last.done, tone: 'bg-chart-2' },
          ].map((dot) => (
            <span
              key={dot.tone}
              className={`absolute right-0 size-2.5 translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card ${dot.tone}`}
              style={{ top: `${y(dot.value)}%` }}
              aria-hidden="true"
            />
          ))}
          {endLabels.map((value, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: at most two labels, total first
              key={index}
              className="absolute left-full ml-3 -translate-y-1/2 text-xs font-semibold text-foreground tabular-nums"
              style={{ top: `${y(value)}%` }}
              aria-hidden="true"
            >
              {value}
            </span>
          ))}
          {shown ? (
            <>
              <span
                className="pointer-events-none absolute inset-y-0 w-px bg-foreground/25"
                style={{ left: `${((active! + 0.5) / days) * 100}%` }}
                aria-hidden="true"
              />
              {[
                { value: shown.total, tone: 'bg-chart-1' },
                { value: shown.done, tone: 'bg-chart-2' },
              ].map((dot) => (
                <span
                  key={dot.tone}
                  className={`pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card ${dot.tone}`}
                  style={{ left: `${((active! + 0.5) / days) * 100}%`, top: `${y(dot.value)}%` }}
                  aria-hidden="true"
                />
              ))}
              <div
                className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-lg border bg-popover px-3 py-2.5 text-xs shadow-md"
                style={
                  active! / days < 0.55
                    ? { left: `calc(${((active! + 0.5) / days) * 100}% + 12px)` }
                    : { right: `calc(${100 - ((active! + 0.5) / days) * 100}% + 12px)` }
                }
                role="status"
              >
                <p className="mb-1.5 text-muted-foreground">
                  {day(shown, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}
                </p>
                {[
                  { tone: 'bg-chart-1', value: shown.total, label: t('statBrokers') },
                  { tone: 'bg-chart-1/40', value: shown.total - shown.done, label: t('statInProgress') },
                  { tone: 'bg-chart-2', value: shown.done, label: t('statResolved') },
                ].map((row) => (
                  <p key={row.label} className="flex items-center gap-2 py-0.5">
                    <span className={`h-0.5 w-3 rounded-full ${row.tone}`} aria-hidden="true" />
                    <span className="font-semibold text-foreground tabular-nums">{row.value}</span>
                    <span className="text-muted-foreground">{row.label}</span>
                  </p>
                ))}
              </div>
            </>
          ) : null}
          <div
            className="absolute inset-0 cursor-crosshair touch-pan-y rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card"
            role="slider"
            tabIndex={0}
            aria-label={t('historyChart', {
              brokers: totals.brokers,
              inProgress: totals.inProgress,
              resolved: totals.resolved,
            })}
            aria-valuemin={1}
            aria-valuemax={days}
            aria-valuenow={(active ?? days - 1) + 1}
            aria-valuetext={day(shown ?? last, { day: 'numeric', month: 'long', year: 'numeric' })}
            onPointerMove={pick}
            onPointerDown={pick}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive((current) => current ?? days - 1)}
            onBlur={() => setActive(null)}
            onKeyDown={keys}
          />
        </div>
        <div className="mt-2 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
          <span>{day(history[0]!)}</span>
          {days > 6 ? <span>{day(history[Math.floor((days - 1) / 2)]!)}</span> : null}
          <span>{t('historyToday')}</span>
        </div>
      </div>
      {/* A table holds every change for screen readers; a table ignores the sr-only size, its wrapper does not. */}
      <div className="sr-only">
        <table>
          <caption>{t('history')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('historyDay')}</th>
              <th scope="col">{t('statBrokers')}</th>
              <th scope="col">{t('statInProgress')}</th>
              <th scope="col">{t('statResolved')}</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((point) => (
              <tr key={point.day}>
                <th scope="row">{day(point, { day: 'numeric', month: 'long', year: 'numeric' })}</th>
                <td>{point.total}</td>
                <td>{point.total - point.done}</td>
                <td>{point.done}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
