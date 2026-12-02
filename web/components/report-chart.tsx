"use client";

import React from "react";
import { z } from "zod";
import { readApiResponse } from "@/lib/api-response";
import { formatDuration, isoWeekMonday, rangeStart } from "@/lib/exercise-series";

// Mirrors CHART-CONTRACT.md (v1) and CHART-CONTRACT-v2.md exactly. Strict: unknown fields reject the whole block.
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
});
const point = z.object({ date: isoDate, value: z.number().finite().min(0) }).strict();
const seriesSchema = (minPoints: number) => z.object({
  key: z.enum(["volume", "max_weight", "total_reps", "best_reps", "longest_hold", "total_hold"]),
  label: z.string().min(1).max(40),
  unit: z.enum(["kg", "lb", "reps", "s"]),
  points: z.array(point).min(minPoints).max(60),
}).strict();
const chartFields = (minPoints: number) => ({
  title: z.string().min(1).max(80),
  current_date: isoDate,
  series: z.array(seriesSchema(minPoints)).min(1).max(2),
});
const templateId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
const chartV1Schema = z.object({ v: z.literal(1), ...chartFields(2) }).strict();
const chartV2Fields = (minPoints: number) => ({ v: z.literal(2), exercise_template_id: templateId, ...chartFields(minPoints) });
export const chartBlockSchema = z.discriminatedUnion("v", [chartV1Schema, z.object(chartV2Fields(2)).strict()]);
export type ChartBlock = z.infer<typeof chartBlockSchema>;
export type ChartV2 = Extract<ChartBlock, { v: 2 }>;
type Series = ChartBlock["series"][number];

export const CHART_RANGES = ["3m", "6m", "9m", "1y"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];
type Granularity = "session" | "week";
/** Range endpoint response (contract v2 §3): points may be 1-60. */
export const rangeResponseSchema = z.object({
  range: z.enum(CHART_RANGES),
  granularity: z.enum(["session", "week"]),
  chart: z.object(chartV2Fields(1)).strict(),
}).strict();
export type RangeView = { range: ChartRange; granularity: Granularity; chart: ChartBlock };

// Generous cap so a pathological block never reaches JSON.parse.
const MAX_BLOCK_CHARS = 20_000;

export function parseChartBlock(text: string): ChartBlock | null {
  const raw = text.trim();
  if (!raw || raw.length > MAX_BLOCK_CHARS) return null;
  try {
    const result = chartBlockSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function formatDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
export function formatValue(value: number, unit: Series["unit"]): string {
  return unit === "s" ? formatDuration(value) : `${numberFormat.format(value)} ${unit}`;
}

// Geometry. The SVG is never scaled: y is in CSS px (fixed height) and x is a percentage of the
// plot width, so markers stay round and all text lives in HTML at a fixed >= 12px size.
const PLOT_H = 104;
const DOT_R = 4.75; // hollow session points (2.2px outline in CSS)
const DIAMOND = 10; // half-diagonal of the current-session marker (~2x the hollow points)
const RING = 14; // half-diagonal of its ink halo; the canvas-filled band between them is the gap
const INSET = RING + 3; // keeps every marker, halo and its 2.3px outline included, inside the plot box
const LINE_ONLY_ABOVE = 20; // points

// Totals bar strip under the line panel: zero baseline and one rounded-max gridline.
const BAR_H = 60;
const BAR_TOP = 8; // rounded-max gridline (label centred on it)
const BAR_BASE = 52; // zero baseline
// Bar width is fixed px (centred on its point) so bars stay crisp. It is sized for the narrowest plot (~220px at a
// 360px screen), so neighbouring bars never touch: 14px when sparse, down to 3px for a dense 1Y range.
const NARROWEST_PLOT_W = 220;
const BAR_MAX_W = 14;
const BAR_MIN_W = 3;
export function barWidth(count: number): number {
  if (count <= 1) return BAR_MAX_W;
  const slot = NARROWEST_PLOT_W / (count - 1);
  return Math.max(BAR_MIN_W, Math.min(BAR_MAX_W, Math.floor(slot * 0.6)));
}

/** Rounded axis maximum >= max, e.g. 1,312 -> 1,400, 62 -> 65, 845 -> 850; whole reps, tidy durations. */
export function niceMax(max: number, unit: Series["unit"]): number {
  if (max <= 0) return unit === "s" ? 60 : 1;
  if (unit === "s") {
    const step = max >= 600 ? 60 : max >= 120 ? 30 : max >= 30 ? 10 : 5;
    return Math.ceil(max / step) * step;
  }
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const lead = max / magnitude;
  let step = (magnitude / 10) * (lead < 2.5 ? 1 : 5);
  if (unit === "reps") step = Math.max(1, step);
  return Number((Math.ceil(max / step - 1e-9) * step).toFixed(6));
}

// "Total reps", not "Total reps (reps)"; durations are written m:ss in the values.
const seriesHeading = (s: Series) => s.unit === "reps" || s.unit === "s" ? s.label : `${s.label} (${s.unit})`;
const diamond = (r: number) => `M0,${-r}L${r},0L0,${r}L${-r},0Z`;
const pct = (n: number) => `${Number(n.toFixed(3))}%`;

// Option A: the best-per-session series is the line, the session total is a bar strip under it.
const BEST_KEYS = new Set<Series["key"]>(["max_weight", "best_reps", "longest_hold"]);
const TOTAL_KEYS = new Set<Series["key"]>(["volume", "total_reps", "total_hold"]);
export function pairSeries(series: readonly Series[]): { best: Series; total: Series } | null {
  const best = series.find((s) => BEST_KEYS.has(s.key));
  const total = series.find((s) => TOTAL_KEYS.has(s.key));
  return series.length === 2 && best && total ? { best, total } : null;
}

/** x (% of plot width) per point. Paired panels share one date axis, so a bar sits under its session's point. */
type XScale = (series: Series) => number[];
const ownIndexScale: XScale = ({ points }) => points.map((_, i) => points.length === 1 ? 100 : (100 * i) / (points.length - 1));
function sharedDateScale(a: Series, b: Series): XScale {
  const sameDates = a.points.length === b.points.length && a.points.every((p, i) => p.date === b.points[i].date);
  if (sameDates) return ownIndexScale; // the normal case: one point per session in both series
  const dates = [...new Set([...a.points, ...b.points].map((p) => p.date))].sort();
  const at = (date: string) => dates.length === 1 ? 100 : (100 * dates.indexOf(date)) / (dates.length - 1);
  return ({ points }) => points.map((p) => at(p.date));
}

function spanText(count: number, granularity: Granularity) {
  return granularity === "week"
    ? `${count} ${count === 1 ? "week" : "weeks"} (best session per week)`
    : `${count} ${count === 1 ? "session" : "sessions"}`;
}

function DateAxis({ series }: { series: Series }) {
  const first = series.points[0];
  const last = series.points[series.points.length - 1];
  return <div className="report-chart-xaxis" aria-hidden="true">
    <span>{formatDate(first.date)}</span>{series.points.length > 1 && <span>{formatDate(last.date)}</span>}
  </div>;
}

function SeriesChart({ block, series, id, granularity = "session", xs, dateAxis = true }: {
  block: ChartBlock; series: Series; id: string; granularity?: Granularity; xs: number[]; dateAxis?: boolean;
}) {
  const { points, unit, label } = series;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const flat = max === min;
  const x = (i: number) => xs[i];
  // Flat series sit on the middle of the plot.
  const y = (v: number) => flat ? PLOT_H / 2 : INSET + (PLOT_H - 2 * INSET) * (1 - (v - min) / (max - min));
  const first = points[0];
  const last = points[points.length - 1];
  // The latest point is "this workout": its own date, or for weekly points the Monday of its ISO week.
  const currentKey = granularity === "week" ? isoWeekMonday(block.current_date) : block.current_date;
  const currentIndex = last.date === currentKey ? points.length - 1 : -1;
  // Dense charts draw the line only; the table still lists every point.
  const showDots = points.length <= LINE_ONLY_ABOVE;
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  const desc = `${label} over ${spanText(points.length, granularity)}, from ${formatValue(first.value, unit)} on ${formatDate(first.date)} to ${formatValue(last.value, unit)} on ${formatDate(last.date)}. Lowest ${formatValue(min, unit)}, highest ${formatValue(max, unit)}.${currentIndex >= 0 ? granularity === "week" ? " This workout's week highlighted." : " Latest session highlighted." : ""}`;
  const cy = y(last.value);
  const cx = pct(x(points.length - 1));

  return (
    <figure className={`report-chart-series report-chart-${series.key}`}>
      <figcaption className="report-chart-label">{seriesHeading(series)}</figcaption>
      <div className="report-chart-grid-layout">
        {/* Visual labels only; the svg's title/desc and the data table carry them for screen readers. */}
        <div className="report-chart-current-label" aria-hidden="true">
          {currentIndex >= 0 && formatValue(last.value, unit)}
        </div>
        <div className="report-chart-yaxis" aria-hidden="true" style={{ height: PLOT_H, padding: `${INSET - 8}px 0` }}>
          <span>{formatValue(max, unit)}</span>
          {!flat && <span>{formatValue(min, unit)}</span>}
        </div>
        <svg width="100%" height={PLOT_H} role="img" aria-labelledby={`${titleId} ${descId}`} className="report-chart-svg">
          <title id={titleId}>{`${block.title}: ${label}`}</title>
          <desc id={descId}>{desc}</desc>
          <line x1="0" x2="100%" y1={flat ? PLOT_H / 2 : INSET} y2={flat ? PLOT_H / 2 : INSET} className="report-chart-grid" />
          {!flat && <line x1="0" x2="100%" y1={PLOT_H - INSET} y2={PLOT_H - INSET} className="report-chart-grid" />}
          {currentIndex >= 0 && cy - RING - 3 > 0 &&
            <line x1={cx} x2={cx} y1={0} y2={cy - RING - 3} className="report-chart-leader" />}
          {points.slice(1).map((p, i) => <line key={i} x1={pct(x(i))} y1={y(points[i].value)} x2={pct(x(i + 1))} y2={y(p.value)}
            className="report-chart-line" />)}
          {showDots && points.map((p, i) => i === currentIndex ? null :
            <circle key={i} cx={pct(x(i))} cy={y(p.value)} r={DOT_R} className="report-chart-dot" />)}
          {currentIndex >= 0 &&
            // Nested svg places the marker at a % x; the diamond is drawn around that origin in px.
            <svg x={cx} y={cy} overflow="visible" className="report-chart-current">
              <path d={diamond(RING)} className="report-chart-halo" />
              <path d={diamond(DIAMOND)} className="report-chart-marker" />
            </svg>}
        </svg>
        {dateAxis && <DateAxis series={series} />}
      </div>
    </figure>
  );
}

/** Session totals as bars from zero, on the same x positions as the line panel above; carries the shared dates. */
function BarChart({ block, series, id, granularity = "session", xs }: {
  block: ChartBlock; series: Series; id: string; granularity?: Granularity; xs: number[];
}) {
  const { points, unit, label } = series;
  const top = niceMax(Math.max(...points.map((p) => p.value)), unit);
  const y = (v: number) => BAR_BASE - (BAR_BASE - BAR_TOP) * (v / top);
  const width = barWidth(points.length);
  const last = points[points.length - 1];
  const highest = Math.max(...points.map((p) => p.value));
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  const desc = `${label} per ${granularity === "week" ? "week" : "session"} as bars from zero, over ${spanText(points.length, granularity)}. Latest ${formatValue(last.value, unit)} on ${formatDate(last.date)} (highlighted). Highest ${formatValue(highest, unit)}.`;

  return (
    <figure className={`report-chart-series report-chart-bars report-chart-${series.key}`}>
      <figcaption className="report-chart-label">{seriesHeading(series)}</figcaption>
      <div className="report-chart-grid-layout">
        <div className="report-chart-current-label" aria-hidden="true">{formatValue(last.value, unit)}</div>
        <div className="report-chart-yaxis" aria-hidden="true" style={{ height: BAR_H, padding: `${BAR_TOP - 8}px 0 ${BAR_H - BAR_BASE - 8}px` }}>
          <span>{formatValue(top, unit)}</span>
          <span>{unit === "s" ? "0:00" : "0"}</span>
        </div>
        <svg width="100%" height={BAR_H} role="img" aria-labelledby={`${titleId} ${descId}`} className="report-chart-svg">
          <title id={titleId}>{`${block.title}: ${label}`}</title>
          <desc id={descId}>{desc}</desc>
          <line x1="0" x2="100%" y1={BAR_TOP} y2={BAR_TOP} className="report-chart-grid" />
          <line x1="0" x2="100%" y1={BAR_BASE} y2={BAR_BASE} className="report-chart-grid" />
          {points.map((p, i) => {
            const height = BAR_BASE - y(p.value);
            if (height <= 0) return null;
            const latest = i === points.length - 1;
            return <svg key={i} x={pct(xs[i])} y={0} overflow="visible">
              <rect x={-width / 2} y={y(p.value)} width={width} height={height} rx={Math.min(2.5, width / 2)}
                className={latest ? "report-chart-bar is-latest" : "report-chart-bar"} />
            </svg>;
          })}
        </svg>
        <DateAxis series={series} />
      </div>
    </figure>
  );
}

function DataTable({ block, granularity = "session" }: { block: ChartBlock; granularity?: Granularity }) {
  const [a, b] = block.series;
  return (
    <details className="report-chart-data">
      <summary>Show data</summary>
      <div className="table-scroll">
        <table>
          <caption className="report-chart-caption">{block.title}</caption>
          <thead><tr><th scope="col">#</th><th scope="col">{granularity === "week" ? "Week of" : "Date"}</th>
            {block.series.map((s) => <th key={s.key} scope="col">{seriesHeading(s)}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: Math.max(a.points.length, b?.points.length ?? 0) }, (_, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{formatDate((a.points[i] ?? b!.points[i]).date)}</td>
                {block.series.map((s) => <td key={s.key}>{s.points[i] ? (s.unit === "s" ? formatDuration(s.points[i].value) : numberFormat.format(s.points[i].value)) : "–"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const RANGE_LABELS: Record<ChartRange, { short: string; long: string }> = {
  "3m": { short: "3M", long: "3 months" },
  "6m": { short: "6M", long: "6 months" },
  "9m": { short: "9M", long: "9 months" },
  "1y": { short: "1Y", long: "1 year" },
};

// Per exercise + range + end date, for the life of the page.
const rangeCache = new Map<string, RangeView>();
export function clearRangeCache() { rangeCache.clear(); }
const cacheKey = (block: ChartV2, range: ChartRange) => `${block.exercise_template_id}|${range}|${block.current_date}`;
/**
 * The range the report's own data covers: 3M normally, but when a report charts older sessions (nothing in the
 * last 3 months, so it falls back to up to a year) the data is labelled and opened as 1Y, never as "Last 3 months".
 */
export function embeddedRange(block: ChartV2): ChartRange {
  const first = block.series[0]?.points[0]?.date;
  return first && first < rangeStart(block.current_date, "3m") ? "1y" : "3m";
}
const embeddedView = (block: ChartV2): RangeView => ({ range: embeddedRange(block), granularity: "session", chart: block });

/** The view for a range if it needs no request: the report's own range; others come from the cache. */
export function cachedRange(block: ChartV2, range: ChartRange): RangeView | undefined {
  return range === embeddedRange(block) ? embeddedView(block) : rangeCache.get(cacheKey(block, range));
}

/** Loads a range from the endpoint (or cache) and validates it strictly. Throws on any failure. */
export async function loadRange(block: ChartV2, range: ChartRange): Promise<RangeView> {
  const cached = cachedRange(block, range);
  if (cached) return cached;
  const query = new URLSearchParams({ template: block.exercise_template_id, range, end: block.current_date });
  const response = await fetch(`/api/hevy/exercise-history?${query}`, { credentials: "same-origin" });
  const data = await readApiResponse(response, rangeResponseSchema);
  if (data.chart.exercise_template_id !== block.exercise_template_id || data.range !== range) {
    throw new Error("Unexpected chart range response.");
  }
  // Keep the report's own title; the endpoint's is only Hevy's template name.
  const view: RangeView = { range, granularity: data.granularity, chart: { ...data.chart, title: block.title } };
  rangeCache.set(cacheKey(block, range), view);
  return view;
}

function Charts({ view, id }: { view: RangeView; id: string }) {
  const { chart, granularity } = view;
  const pair = pairSeries(chart.series);
  if (pair) {
    // Best line on top (no dates of its own), totals strip below with the shared dates.
    const xs = sharedDateScale(pair.best, pair.total);
    return <>
      <div className="report-chart-pair">
        <SeriesChart block={chart} series={pair.best} id={`${id}-0`} granularity={granularity} xs={xs(pair.best)} dateAxis={false} />
        <BarChart block={chart} series={pair.total} id={`${id}-1`} granularity={granularity} xs={xs(pair.total)} />
      </div>
      <DataTable block={chart} granularity={granularity} />
    </>;
  }
  // Anything else (a single series, or an unexpected pair in an old payload) keeps one line panel per series.
  return <>
    {chart.series.map((s, i) => <SeriesChart key={s.key} block={chart} series={s} id={`${id}-${i}`}
      granularity={granularity} xs={ownIndexScale(s)} />)}
    <DataTable block={chart} granularity={granularity} />
  </>;
}

type RangeStatus = "idle" | "loading" | "error";

/** Stateless view of a v2 chart with its range toggle. */
export function RangeChartsView({ title, selected, shown, status, id, onSelect }: {
  title: string; selected: ChartRange; shown: RangeView; status: RangeStatus; id: string;
  onSelect: (range: ChartRange) => void;
}) {
  return (
    <section className="report-chart" aria-label={`${title} progress`}>
      <div className="report-chart-ranges" role="group" aria-label="Chart range">
        {CHART_RANGES.map((range) => (
          <button key={range} type="button" aria-pressed={selected === range} aria-label={`Last ${RANGE_LABELS[range].long}`}
            onClick={() => onSelect(range)}>{RANGE_LABELS[range].short}</button>
        ))}
      </div>
      <div className="report-chart-status">
        <span>Last {RANGE_LABELS[shown.range].long}{shown.granularity === "week" ? " · Best session per week" : ""}</span>
        <span role="status" aria-live="polite">
          {status === "loading" && `Loading ${RANGE_LABELS[selected].long}…`}
          {status === "error" && <>Couldn&apos;t load this range<button type="button" className="report-chart-retry"
            onClick={() => onSelect(selected)}>Retry</button></>}
        </span>
      </div>
      <div className={status === "loading" ? "report-chart-body is-loading" : "report-chart-body"} aria-busy={status === "loading"}>
        <Charts view={shown} id={id} />
      </div>
    </section>
  );
}

function RangeCharts({ block, id }: { block: ChartV2; id: string }) {
  const [selected, setSelected] = React.useState<ChartRange>(() => embeddedRange(block));
  const [shown, setShown] = React.useState<RangeView>(() => embeddedView(block));
  const [status, setStatus] = React.useState<RangeStatus>("idle");
  const wanted = React.useRef<ChartRange>(embeddedRange(block));

  const select = (range: ChartRange) => {
    wanted.current = range;
    setSelected(range);
    const cached = cachedRange(block, range);
    if (cached) {
      setShown(cached);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    loadRange(block, range).then((view) => {
      if (wanted.current !== range) return;
      setShown(view);
      setStatus("idle");
    }, () => {
      // The last good chart stays visible.
      if (wanted.current === range) setStatus("error");
    });
  };

  return <RangeChartsView title={block.title} selected={selected} shown={shown} status={status} id={id} onSelect={select} />;
}

export function ReportChart({ text }: { text: string }) {
  const block = parseChartBlock(text);
  const id = `rc${React.useId().replace(/:/g, "")}`;
  if (!block) return <p className="report-chart-unavailable">Chart unavailable</p>;
  if (block.v === 2) return <RangeCharts block={block} id={id} />;
  return (
    <section className="report-chart" aria-label={`${block.title} progress`}>
      <Charts view={{ range: "3m", granularity: "session", chart: block }} id={id} />
    </section>
  );
}
