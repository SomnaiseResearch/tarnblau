'use client';

import { useCallback, useEffect, useRef } from 'react';

/** A signature drawn on screen: strokes of points in 0..1 of the pad, which is `aspect` times as wide as it is high. */
export interface DrawnSignature {
  aspect: number;
  strokes: Array<Array<[number, number]>>;
}

const ASPECT = 3;
/** Points closer than this to the previous one are dropped, which keeps a signature small to send. */
const MIN_STEP = 0.004;
/** The line must be at least as long as the pad is high, so a dot or a tap does not count. */
const MIN_LENGTH = 1;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const round = (value: number) => Math.round(value * 1000) / 1000;

function length(strokes: DrawnSignature['strokes']): number {
  return strokes.reduce(
    (sum, stroke) =>
      sum +
      stroke
        .slice(1)
        .reduce(
          (total, [x, y], index) => total + Math.hypot((x - stroke[index]![0]) * ASPECT, y - stroke[index]![1]),
          0,
        ),
    0,
  );
}

/**
 * Lets the person sign with mouse, pen or finger. Reports the strokes once the line is long enough to be a signature,
 * and null after clearing. The pad keeps its proportions, so the signature looks the same in the document.
 */
export function SignaturePad({
  label,
  clearLabel,
  onChange,
}: {
  label: string;
  clearLabel: string;
  onChange: (signature: DrawnSignature | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<DrawnSignature['strokes']>([]);
  const drawing = useRef(false);

  const redraw = useCallback(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    const { width, height } = element;
    context.clearRect(0, 0, width, height);
    context.lineWidth = 2.2 * (window.devicePixelRatio || 1);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = getComputedStyle(element).color;
    for (const stroke of strokes.current) {
      const points = stroke.map(([x, y]) => [x * width, y * height] as const);
      context.beginPath();
      context.moveTo(points[0]![0], points[0]![1]);
      if (points.length === 1) context.lineTo(points[0]![0] + 0.1, points[0]![1] + 0.1);
      for (let index = 1; index < points.length - 1; index++) {
        const [x, y] = points[index]!;
        const [nx, ny] = points[index + 1]!;
        context.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      }
      if (points.length > 1) context.lineTo(points.at(-1)![0], points.at(-1)![1]);
      context.stroke();
    }
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const resize = () => {
      const rect = element.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      element.width = Math.round(rect.width * ratio);
      element.height = Math.round(rect.height * ratio);
      redraw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [redraw]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [
      round(clamp((event.clientX - rect.left) / rect.width)),
      round(clamp((event.clientY - rect.top) / rect.height)),
    ];
  };

  const report = () => {
    const current = strokes.current;
    onChange(length(current) >= MIN_LENGTH ? { aspect: ASPECT, strokes: current.map((stroke) => [...stroke]) } : null);
  };

  return (
    <div className="space-y-2">
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        className="block aspect-[3/1] w-full max-w-lg cursor-crosshair touch-none rounded-lg border border-dashed border-ink-300 bg-white bg-[linear-gradient(to_bottom,transparent_calc(78%-1px),var(--color-ink-300)_calc(78%-1px),var(--color-ink-300)_78%,transparent_78%)] text-ink-900"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drawing.current = true;
          strokes.current.push([point(event)]);
          redraw();
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const stroke = strokes.current.at(-1)!;
          const next = point(event);
          const last = stroke.at(-1)!;
          if (Math.hypot((next[0] - last[0]) * ASPECT, next[1] - last[1]) < MIN_STEP) return;
          if (stroke.length >= 1000 || strokes.current.flat().length >= 3000) return;
          stroke.push(next);
          redraw();
        }}
        onPointerUp={() => {
          drawing.current = false;
          report();
        }}
        onPointerCancel={() => {
          drawing.current = false;
          report();
        }}
      />
      <button
        type="button"
        className="text-sm text-primary hover:underline"
        onClick={() => {
          strokes.current = [];
          redraw();
          onChange(null);
        }}
      >
        {clearLabel}
      </button>
    </div>
  );
}
