import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CoachingText } from "./coaching-text";
import { RangeChartsView, ReportChart, barWidth, cachedRange, clearRangeCache, embeddedRange, loadRange, niceMax, pairSeries, parseChartBlock, type ChartV2 } from "./report-chart";

const weighted = {
  v: 1, title: "Bench press", current_date: "2026-11-18",
  series: [
    { key: "volume", label: "Total volume", unit: "kg", points: [{ date: "2026-08-21", value: 1380 }, { date: "2026-10-02", value: 1450.5 }, { date: "2026-11-18", value: 1312.5 }] },
    { key: "max_weight", label: "Max weight", unit: "kg", points: [{ date: "2026-08-21", value: 60 }, { date: "2026-10-02", value: 62.5 }, { date: "2026-11-18", value: 62.5 }] },
  ],
};
const fence = (body: string) => "Bench press: 3 sets\n\n```nakama-chart\n" + body + "\n```\n\nNext exercise";

describe("ReportChart", () => {
  it("renders an accessible svg per series with a data table", () => {
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(weighted)} />);
    expect(html.match(/<svg width="100%"/g)).toHaveLength(2);
    expect(html.match(/role="img"/g)).toHaveLength(2);
    expect(html).toContain("<title");
    expect(html).toContain("Total volume per session as bars from zero, over 3 sessions. Latest 1,312.5 kg on 18 Nov (highlighted). Highest 1,450.5 kg.");
    expect(html).toContain("Max weight over 3 sessions, from 60 kg on 21 Aug to 62.5 kg on 18 Nov");
    expect(html).toContain("<details");
    expect(html).toContain("Show data");
    expect(html).toContain("<td>1,450.5</td>");
    // y-axis min/max labels with units, first/last dates and the current value are HTML (never scaled svg text)
    expect(html).not.toContain("<text");
    expect(html).toContain("<span>62.5 kg</span><span>60 kg</span>");
    expect(html).toContain("<span>1,500 kg</span><span>0</span>");
    // dates only once, under the bar strip
    expect(html.match(/<span>21 Aug<\/span><span>18 Nov<\/span>/g)).toHaveLength(1);
    expect(html).toMatch(/class="report-chart-current-label"[^>]*>62.5 kg</);
    expect(html).toMatch(/class="report-chart-current-label"[^>]*>1,312.5 kg</);
    // the svg is not a scaled viewBox
    expect(html).not.toContain("viewBox");
    // aria-labelledby ids are unique across the two charts
    const ids = [...html.matchAll(/<title id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(2);
  });

  it("marks the current session by shape and size, not only color", () => {
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(weighted)} />);
    const [line] = html.split("<svg width").slice(1);
    // past sessions: hollow circles; current session: one larger diamond path
    expect(line.match(/<circle [^>]*class="report-chart-dot"/g)).toHaveLength(2);
    expect(line).toMatch(/r="4.75"/);
    // marker ~2x the hollow points (half-diagonal 10 vs r 4.75) with a separate ink halo around it
    expect(line).toContain('<path d="M0,-10L10,0L0,10L-10,0Z" class="report-chart-marker">');
    expect(line).toContain('<path d="M0,-14L14,0L0,14L-14,0Z" class="report-chart-halo">');
    // only the line panel has markers; the totals are bars
    expect(html.match(/<circle/g)).toHaveLength(2);
    expect(html.match(/report-chart-marker/g)).toHaveLength(1);
  });

  it("keeps the exercise title out of the visible chart (the report heading shows it)", () => {
    const title = "Incline dumbbell bench press with a very long descriptive exercise name";
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify({ ...weighted, title })} />);
    expect(html).not.toContain("report-chart-title");
    expect(html).toContain(`<title id="rc`);
    expect(html).toContain(`>${title}: Total volume</title>`);
    expect(html).toContain(`<caption class="report-chart-caption">${title}</caption>`);
    expect(html).not.toContain("<text");
  });

  it("does not repeat the unit for reps", () => {
    const block = { v: 1, title: "Pull up", current_date: "2026-11-18", series: [{ key: "total_reps", label: "Total reps", unit: "reps", points: [{ date: "2026-11-10", value: 24 }, { date: "2026-11-18", value: 30 }] }] };
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(block)} />);
    expect(html).toContain('<figcaption class="report-chart-label">Total reps</figcaption>');
    expect(html).not.toContain("(reps)");
    const weightedHtml = renderToStaticMarkup(<ReportChart text={JSON.stringify(weighted)} />);
    expect(weightedHtml).toContain('<figcaption class="report-chart-label">Total volume (kg)</figcaption>');
  });

  it("renders a single bodyweight series", () => {
    const block = { v: 1, title: "Pull up", current_date: "2026-11-18", series: [{ key: "total_reps", label: "Total reps", unit: "reps", points: [{ date: "2026-11-10", value: 24 }, { date: "2026-11-18", value: 30 }] }] };
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(block)} />);
    expect(html.match(/role="img"/g)).toHaveLength(1);
    expect(html).toContain("Total reps over 2 sessions, from 24 reps on 10 Nov to 30 reps on 18 Nov");
    expect(html).toMatch(/report-chart-current-label"[^>]*>30 reps</);
  });

  it("plots duplicate dates by order", () => {
    const block = { v: 1, title: "Squat", current_date: "2026-11-18", series: [{ key: "max_weight", label: "Max weight", unit: "lb", points: [{ date: "2026-11-18", value: 200 }, { date: "2026-11-18", value: 205 }] }] };
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(block)} />);
    expect(html).toContain("<svg");
    expect(html.match(/<tr>/g)).toHaveLength(3); // header + 2 rows
    expect(html).toContain("from 200 lb on 18 Nov to 205 lb on 18 Nov");
  });

  it("handles a flat series without dividing by zero", () => {
    const block = { ...weighted, series: [{ ...weighted.series[1], points: [{ date: "2026-11-01", value: 50 }, { date: "2026-11-18", value: 50 }] }] };
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(block)} />);
    expect(html).not.toContain("NaN");
  });

  const invalid: Record<string, string> = {
    "not json": "{nope",
    "extra top-level field": JSON.stringify({ ...weighted, extra: 1 }),
    "extra point field": JSON.stringify({ ...weighted, series: [{ ...weighted.series[0], points: [{ date: "2026-08-21", value: 1, note: "x" }, { date: "2026-11-18", value: 2 }] }] }),
    "wrong version": JSON.stringify({ ...weighted, v: 2 }),
    "too many series": JSON.stringify({ ...weighted, series: [...weighted.series, weighted.series[0]] }),
    "one point": JSON.stringify({ ...weighted, series: [{ ...weighted.series[0], points: [{ date: "2026-11-18", value: 1 }] }] }),
    "too many points": JSON.stringify({ ...weighted, series: [{ ...weighted.series[0], points: Array.from({ length: 61 }, () => ({ date: "2026-11-18", value: 1 })) }] }),
    "negative value": JSON.stringify({ ...weighted, series: [{ ...weighted.series[0], points: [{ date: "2026-08-21", value: -1 }, { date: "2026-11-18", value: 2 }] }] }),
    "bad date": JSON.stringify({ ...weighted, current_date: "2026-02-30" }),
    "html title too long": JSON.stringify({ ...weighted, title: "<b>x</b>".repeat(20) }),
    "oversized": JSON.stringify({ ...weighted, padding: "x".repeat(30_000) }),
    "unknown unit": JSON.stringify({ ...weighted, series: [{ ...weighted.series[0], unit: "stone" }] }),
  };
  for (const [name, text] of Object.entries(invalid)) {
    it(`shows "Chart unavailable" for ${name}`, () => {
      expect(parseChartBlock(text)).toBeNull();
      const html = renderToStaticMarkup(<CoachingText text={fence(text)} />);
      expect(html).toContain("Chart unavailable");
      expect(html).not.toContain("<svg");
      expect(html).not.toContain("<pre");
      expect(html).not.toContain("current_date");
    });
  }
});

describe("CoachingText chart routing", () => {
  it("renders nakama-chart fences as charts in place", () => {
    const html = renderToStaticMarkup(<CoachingText text={fence(JSON.stringify(weighted))} />);
    expect(html).toContain("<svg");
    expect(html).not.toContain("<pre");
    expect(html).not.toContain("current_date");
    expect(html.indexOf("Bench press: 3 sets")).toBeLessThan(html.indexOf("<svg"));
    expect(html.indexOf("<svg")).toBeLessThan(html.indexOf("Next exercise"));
  });

  it("leaves other code blocks unchanged", () => {
    const html = renderToStaticMarkup(<CoachingText text={"```json\n{\"a\":1}\n```\n\n```\nplain\n```\n\nuse `inline` code"} />);
    expect(html).toContain('<pre><code class="language-json">{&quot;a&quot;:1}\n</code></pre>');
    expect(html).toContain("<pre><code>plain\n</code></pre>");
    expect(html).toContain("<code>inline</code>");
    expect(html).not.toContain("<svg");
  });
});

describe("v2 charts with range toggle", () => {
  const v2 = { ...weighted, v: 2, exercise_template_id: "BENCH_1" };
  const v2Text = JSON.stringify(v2);

  it("v1 blocks have no range toggle", () => {
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(weighted)} />);
    expect(html).not.toContain("report-chart-ranges");
    expect(html).not.toContain("aria-pressed");
  });

  it("v2 blocks show 3M | 6M | 9M | 1Y as pressed-state buttons with 3M selected", () => {
    const html = renderToStaticMarkup(<ReportChart text={v2Text} />);
    expect(html).toContain('role="group" aria-label="Chart range"');
    const buttons = [...html.matchAll(/<button type="button" aria-pressed="(true|false)" aria-label="([^"]+)">([^<]+)<\/button>/g)]
      .map((m) => [m[3], m[1], m[2]]);
    expect(buttons).toEqual([
      ["3M", "true", "Last 3 months"], ["6M", "false", "Last 6 months"], ["9M", "false", "Last 9 months"], ["1Y", "false", "Last 1 year"],
    ]);
    expect(html).toContain("<span>Last 3 months</span>");
    expect(html.match(/role="img"/g)).toHaveLength(2);
    expect(html).toContain("report-chart-current");
  });

  it("shows max weight as the line and volume as the bar strip below it (labels still name each series)", () => {
    const html = renderToStaticMarkup(<ReportChart text={v2Text} />);
    const line = html.indexOf('<figure class="report-chart-series report-chart-max_weight"><figcaption class="report-chart-label">Max weight (kg)</figcaption>');
    const bars = html.indexOf('<figure class="report-chart-series report-chart-bars report-chart-volume"><figcaption class="report-chart-label">Total volume (kg)</figcaption>');
    expect(line).toBeGreaterThan(-1);
    expect(bars).toBeGreaterThan(line);
  });

  it.each([
    ["missing template id", { ...weighted, v: 2 }],
    ["bad template id", { ...v2, exercise_template_id: "../etc" }],
    ["template id on v1", { ...weighted, exercise_template_id: "BENCH_1" }],
  ])("rejects %s", (_, block) => {
    expect(renderToStaticMarkup(<ReportChart text={JSON.stringify(block)} />)).toContain("Chart unavailable");
  });

  const block = parseChartBlock(v2Text) as ChartV2;
  const weekly = {
    range: "9m", granularity: "week",
    chart: { ...v2, title: "Bench Press (Barbell)", series: v2.series.map((s) => ({ ...s, points: [{ date: "2026-03-02", value: 10 }, { date: "2026-11-16", value: 12 }] })) },
  };
  afterEach(() => { vi.unstubAllGlobals(); clearRangeCache(); });

  it("loads a range from the endpoint, validates it, keeps the report title and caches it", async () => {
    const fetchMock = vi.fn(async () => Response.json(weekly));
    vi.stubGlobal("fetch", fetchMock);
    expect(cachedRange(block, "9m")).toBeUndefined();
    const view = await loadRange(block, "9m");
    expect(fetchMock).toHaveBeenCalledWith("/api/hevy/exercise-history?template=BENCH_1&range=9m&end=2026-11-18", { credentials: "same-origin" });
    expect(view.granularity).toBe("week");
    expect(view.chart.title).toBe("Bench press");
    expect(await loadRange(block, "9m")).toBe(view);
    expect(cachedRange(block, "9m")).toBe(view);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("3M never requests anything", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await loadRange(block, "3m")).chart).toBe(block);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["an error status", () => Response.json({ error: "Hevy is temporarily unavailable. Please try again." }, { status: 502 })],
    ["an extra field", () => Response.json({ ...weekly, extra: 1 })],
    ["another exercise", () => Response.json({ ...weekly, chart: { ...weekly.chart, exercise_template_id: "SQUAT" } })],
    ["another range", () => Response.json({ ...weekly, range: "1y" })],
  ])("fails on %s and caches nothing", async (_, reply) => {
    vi.stubGlobal("fetch", vi.fn(async () => reply()));
    await expect(loadRange(block, "9m")).rejects.toThrow();
    expect(cachedRange(block, "9m")).toBeUndefined();
  });

  const embedded = { range: "3m" as const, granularity: "session" as const, chart: block };
  it("shows a loading state over the last good chart", () => {
    const html = renderToStaticMarkup(<RangeChartsView title="Bench press" selected="9m" shown={embedded} status="loading" id="t" onSelect={() => {}} />);
    expect(html).toContain('aria-pressed="true" aria-label="Last 9 months"');
    expect(html).toContain("Loading 9 months…");
    expect(html).toContain('class="report-chart-body is-loading" aria-busy="true"');
    expect(html.match(/role="img"/g)).toHaveLength(2);
  });

  it("shows an error with retry and keeps the last good chart", () => {
    const html = renderToStaticMarkup(<RangeChartsView title="Bench press" selected="1y" shown={embedded} status="error" id="t" onSelect={() => {}} />);
    expect(html).toContain("Couldn&#x27;t load this range");
    expect(html).toContain('<button type="button" class="report-chart-retry">Retry</button>');
    expect(html).toContain("<span>Last 3 months</span>");
    expect(html.match(/role="img"/g)).toHaveLength(2);
  });

  it("labels weekly charts as best session per week", () => {
    const view = { range: "9m" as const, granularity: "week" as const, chart: { ...weekly.chart, v: 2 as const, title: "Bench press" } };
    const html = renderToStaticMarkup(<RangeChartsView title="Bench press" selected="9m" shown={view as never} status="idle" id="t" onSelect={() => {}} />);
    expect(html).toContain("Last 9 months · Best session per week");
    expect(html).toContain("Max weight over 2 weeks (best session per week)");
    expect(html).toContain("Total volume per week as bars from zero, over 2 weeks (best session per week).");
    expect(html).toContain("<th scope=\"col\">Week of</th>");
    // Weekly: the diamond marks the week containing current_date (2026-11-18 is in the week of Monday 16 Nov).
    expect(html.match(/report-chart-marker/g)).toHaveLength(1);
    expect(html).toContain("This workout&#x27;s week highlighted.");
    expect(html).toMatch(/report-chart-current-label"[^>]*>12 kg</);
  });

  it("does not highlight a weekly point from another week", () => {
    const chart = { ...weekly.chart, v: 2 as const, series: weekly.chart.series.map((s) => ({ ...s, points: [{ date: "2026-03-02", value: 10 }, { date: "2026-11-09", value: 12 }] })) };
    const html = renderToStaticMarkup(<RangeChartsView title="Bench press" selected="9m" shown={{ range: "9m", granularity: "week", chart: chart as never }} status="idle" id="t" onSelect={() => {}} />);
    expect(html).not.toContain("report-chart-marker");
  });

  it("draws the line only (no per-point circles) above 20 points, keeping the diamond and the full table", () => {
    const points = (n: number) => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2026, 6, 1) + i * 4 * 864e5).toISOString().slice(0, 10), value: 50 + i }));
    const make = (n: number) => ({ ...v2, current_date: points(n).at(-1)!.date, series: [{ ...v2.series[1], points: points(n) }] });
    const dense = renderToStaticMarkup(<ReportChart text={JSON.stringify(make(21))} />);
    expect(dense).not.toContain("<circle");
    expect(dense).toContain("report-chart-marker");
    expect(dense.match(/class="report-chart-line"/g)).toHaveLength(20);
    expect(dense.match(/<tr>/g)).toHaveLength(22);
    const sparse = renderToStaticMarkup(<ReportChart text={JSON.stringify(make(20))} />);
    expect(sparse.match(/<circle/g)).toHaveLength(19);
  });

  it("draws a single-point range without NaN", () => {
    const one = { ...weekly.chart, v: 2 as const, series: [{ ...v2.series[0], points: [{ date: "2026-11-18", value: 5 }] }] };
    const html = renderToStaticMarkup(<RangeChartsView title="Bench press" selected="6m" shown={{ range: "6m", granularity: "session", chart: one as never }} status="idle" id="t" onSelect={() => {}} />);
    expect(html).not.toContain("NaN");
    expect(html).toContain("report-chart-marker");
  });
});

describe("How to read this report", () => {
  it("appears collapsed under messages with charts only", () => {
    const withChart = renderToStaticMarkup(<CoachingText text={fence(JSON.stringify(weighted))} />);
    expect(withChart).toContain('<details class="report-guide"><summary>How to read this report</summary>');
    expect(withChart).not.toContain("<details class=\"report-guide\" open");
    for (const term of ["Estimated 1RM", "Epley", "Top set", "Total volume", "3-month average", "PR", "diamond", "Best session per week", "Warm-up, drop and failure sets"]) {
      expect(withChart).toContain(term);
    }
    expect(withChart.indexOf("Next exercise")).toBeLessThan(withChart.indexOf("report-guide"));
    expect(renderToStaticMarkup(<CoachingText text={"Just chatting about `nakama-chart` blocks\n\n```json\n{}\n```"} />)).not.toContain("report-guide");
  });
});

describe("hold charts", () => {
  it("shows durations as m:ss without a unit suffix", () => {
    const block = { v: 1, title: "Plank", current_date: "2026-11-18", series: [{ key: "longest_hold", label: "Longest hold", unit: "s", points: [{ date: "2026-11-10", value: 45 }, { date: "2026-11-18", value: 65 }] }] };
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(block)} />);
    expect(html).toContain('<figcaption class="report-chart-label">Longest hold</figcaption>');
    expect(html).toContain("from 0:45 on 10 Nov to 1:05 on 18 Nov");
    expect(html).toContain("<td>1:05</td>");
  });
});

describe("bodyweight rep charts", () => {
  const body = (extra: object[]) => ({ v: 1, title: "Sit-up", current_date: "2026-11-18", series: [
    { key: "total_reps", label: "Total reps", unit: "reps", points: [{ date: "2026-11-10", value: 40 }, { date: "2026-11-18", value: 58 }] }, ...extra] });
  it("renders total reps with max reps per set, and still renders old payloads without it", () => {
    const both = renderToStaticMarkup(<ReportChart text={JSON.stringify(body([{ key: "best_reps", label: "Max reps per set", unit: "reps", points: [{ date: "2026-11-10", value: 18 }, { date: "2026-11-18", value: 22 }] }]))} />);
    expect(both.match(/role="img"/g)).toHaveLength(2);
    expect(both).toContain('<figcaption class="report-chart-label">Max reps per set</figcaption>');
    const old = renderToStaticMarkup(<ReportChart text={JSON.stringify(body([]))} />);
    expect(old.match(/role="img"/g)).toHaveLength(1);
    expect(old).not.toContain("chart unavailable");
  });
});

describe("older-data charts and series colours", () => {
  const v2 = (first: string) => parseChartBlock(JSON.stringify({
    v: 2, exercise_template_id: "PLANK", title: "Plank", current_date: "2026-11-13",
    series: [{ key: "longest_hold", label: "Longest hold", unit: "s", points: [{ date: first, value: 96 }, { date: "2026-11-13", value: 120 }] }],
  })) as ChartV2;
  it("opens on 1Y when the report's own data reaches back past 3 months, never labelling it 3M", () => {
    clearRangeCache();
    const old = v2("2026-07-13");
    expect(embeddedRange(old)).toBe("1y");
    expect(cachedRange(old, "1y")?.chart).toBe(old);
    expect(cachedRange(old, "3m")).toBeUndefined();
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(old)} />);
    expect(html).toContain("<span>Last 1 year</span>");
    expect(html).not.toContain("<span>Last 3 months</span>");
    expect(html).toContain('aria-pressed="true" aria-label="Last 1 year"');
    const recent = v2("2026-10-20");
    expect(embeddedRange(recent)).toBe("3m");
    expect(cachedRange(recent, "3m")?.chart).toBe(recent);
  });
  it("gives max reps its own secondary colour, with a caption swatch matching the line", () => {
    const css = readFileSync(`${process.cwd()}/app/globals.css`, "utf8");
    expect(css).toMatch(/\.report-chart-best_reps[^{]*\{ --series: rgb\(var\(--chart-2\)\); \}/);
    expect(css).toMatch(/\.report-chart-label::before \{[^}]*background: var\(--series\)/);
  });
});

describe("option A: totals as a bar strip under the best line", () => {
  const dates = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 0, 5) + i * 6 * 864e5).toISOString().slice(0, 10));
  const kinds = {
    strength: { best: ["max_weight", "Max weight", "kg"], total: ["volume", "Total volume", "kg"], bestFirst: false, heading: "Total volume (kg)" },
    bodyweight: { best: ["best_reps", "Max reps per set", "reps"], total: ["total_reps", "Total reps", "reps"], bestFirst: false, heading: "Total reps" },
    hold: { best: ["longest_hold", "Longest hold", "s"], total: ["total_hold", "Total hold time", "s"], bestFirst: true, heading: "Total hold time" },
  } as const;
  const make = (kind: keyof typeof kinds, n = 6, v: 1 | 2 = 2) => {
    const k = kinds[kind];
    const ds = dates(n);
    const series = (key: string, label: string, unit: string, f: (i: number) => number) => ({ key, label, unit, points: ds.map((date, i) => ({ date, value: f(i) })) });
    const best = series(k.best[0], k.best[1], k.best[2], (i: number) => 40 + i * 2);
    const total = series(k.total[0], k.total[1], k.total[2], (i: number) => 300 + i * 25);
    return { v, ...(v === 2 ? { exercise_template_id: "EX_1" } : {}), title: "Exercise", current_date: ds.at(-1)!,
      series: k.bestFirst ? [best, total] : [total, best] };
  };
  const barsOf = (html: string) => html.slice(html.indexOf("report-chart-bars"));
  const rects = (html: string) => [...barsOf(html).matchAll(/<svg x="([\d.]+)%" y="0" overflow="visible"><rect x="([-\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="[\d.]+" class="([^"]+)"/g)]
    .map((m) => ({ x: Number(m[1]), left: Number(m[2]), y: Number(m[3]), width: Number(m[4]), height: Number(m[5]), cls: m[6] }));
  const dotXs = (html: string) => [...html.matchAll(/<circle cx="([\d.]+)%"/g)].map((m) => Number(m[1]));

  it.each(Object.keys(kinds) as (keyof typeof kinds)[])("%s: bar panel from zero under the line, same x per session", (kind) => {
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(make(kind))} />);
    expect(html).toContain(`<figcaption class="report-chart-label">${kinds[kind].heading}</figcaption>`);
    expect(html.indexOf(`report-chart-${kinds[kind].best[0]}"`)).toBeLessThan(html.indexOf("report-chart-bars"));
    const bars = rects(html);
    expect(bars).toHaveLength(6);
    // zero baseline: every bar ends on the baseline gridline at y=52
    expect(barsOf(html)).toContain('<line x1="0" x2="100%" y1="52" y2="52" class="report-chart-grid">');
    for (const bar of bars) expect(bar.y + bar.height).toBeCloseTo(52, 6);
    // the y axis starts at 0 (m:ss for holds)
    expect(barsOf(html)).toContain(kind === "hold" ? "<span>0:00</span>" : "<span>0</span>");
    // each bar centred on its session's point (the latest point is the diamond at 100%)
    expect(bars.map((b) => b.x)).toEqual([...dotXs(html), 100]);
    for (const bar of bars) expect(bar.left).toBe(-bar.width / 2);
    // latest bar emphasised and labelled; others muted
    expect(bars.map((b) => b.cls)).toEqual([...Array(5).fill("report-chart-bar"), "report-chart-bar is-latest"]);
    const latest = kind === "hold" ? "7:05" : kind === "bodyweight" ? "425 reps" : "425 kg";
    expect(barsOf(html)).toMatch(new RegExp(`report-chart-current-label"[^>]*>${latest}<`));
    // shared dates only under the bars
    expect(html.match(/class="report-chart-xaxis"/g)).toHaveLength(1);
    expect(html.indexOf("report-chart-xaxis")).toBeGreaterThan(html.indexOf("report-chart-bars"));
    // Show data lists both series
    expect(html).toContain(`<th scope="col">${kinds[kind].heading}</th>`);
    expect(html.match(/<th scope="col">/g)).toHaveLength(4);
  });

  it("taller bars for larger totals, scaled to a rounded max", () => {
    const bars = rects(renderToStaticMarkup(<ReportChart text={JSON.stringify(make("strength"))} />));
    for (let i = 1; i < bars.length; i++) expect(bars[i].height).toBeGreaterThan(bars[i - 1].height);
    // max 425 kg -> axis 450 kg; 425/450 of the 44px plot
    expect(bars.at(-1)!.height).toBeCloseTo(44 * 425 / 450, 3);
    expect(niceMax(1312, "kg")).toBe(1400);
    expect(niceMax(62, "reps")).toBe(65);
    expect(niceMax(845, "kg")).toBe(850);
    expect(niceMax(9, "reps")).toBe(9);
    expect(niceMax(425, "s")).toBe(450);
    expect(niceMax(0, "kg")).toBe(1);
  });

  it("thin bars for a dense 1Y range, never below 3px and never overlapping at the narrowest plot", () => {
    expect(barWidth(9)).toBe(14);
    expect(barWidth(2)).toBe(14);
    for (let n = 2; n <= 60; n++) {
      const w = barWidth(n);
      expect(w).toBeGreaterThanOrEqual(3);
      expect(w).toBeLessThanOrEqual(14);
      if (n > 1) expect(w).toBeLessThan(220 / (n - 1)); // a gap remains between neighbours
    }
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(make("strength", 53))} />);
    const bars = rects(html);
    expect(bars).toHaveLength(53);
    expect(new Set(bars.map((b) => b.width))).toEqual(new Set([barWidth(53)]));
    expect(barWidth(53)).toBe(3);
  });

  it("v1 payloads and old single-series payloads still render", () => {
    const v1 = renderToStaticMarkup(<ReportChart text={JSON.stringify(make("strength", 4, 1))} />);
    expect(v1).toContain("report-chart-bars");
    expect(v1).not.toContain("Chart unavailable");
    const single = { v: 1, title: "Plank", current_date: "2026-11-18", series: [{ key: "total_hold", label: "Total hold time", unit: "s", points: [{ date: "2026-11-10", value: 45 }, { date: "2026-11-18", value: 65 }] }] };
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(single)} />);
    expect(html).not.toContain("report-chart-bars");
    expect(html).toContain("report-chart-line");
  });

  it("pairs by key, not order, and leaves unexpected pairs as two lines", () => {
    const s = (key: string) => ({ key, label: key, unit: "kg", points: [] }) as never;
    expect(pairSeries([s("volume"), s("max_weight")])?.best).toEqual(s("max_weight"));
    expect(pairSeries([s("longest_hold"), s("total_hold")])?.total).toEqual(s("total_hold"));
    expect(pairSeries([s("volume"), s("total_reps")])).toBeNull();
    expect(pairSeries([s("max_weight")])).toBeNull();
  });

  it("aligns bars by date when the two series cover different sessions", () => {
    const block = make("strength", 4, 1);
    block.series[0].points = block.series[0].points.slice(1); // totals miss the first session
    const html = renderToStaticMarkup(<ReportChart text={JSON.stringify(block)} />);
    const xs = dotXs(html);
    expect(rects(html).map((b) => b.x)).toEqual([...xs.slice(1), 100]);
  });

  it("bar colour is the secondary series token, line the primary, and forced colours paint bars", () => {
    const css = readFileSync(`${process.cwd()}/app/globals.css`, "utf8");
    expect(css).toContain(".report-chart-pair > .report-chart-series { --series: rgb(var(--chart-1)); }");
    expect(css).toMatch(/\.report-chart-pair > \.report-chart-bars \{ --series: rgb\(var\(--chart-2\)\);/);
    expect(css).toContain(".report-chart-bar.is-latest { opacity: 1; }");
    expect(css).toMatch(/forced-colors: active\)[^\n]*\.report-chart-bar \{ fill: CanvasText; \}/);
    expect(css).toMatch(/\.report-chart-line \{[^}]*stroke-width: 2\.6;[^}]*stroke-linejoin: round/);
    expect(css).toMatch(/\.report-chart-dot \{[^}]*stroke-width: 2\.2;/);
    expect(css).toMatch(/\.report-chart-halo \{[^}]*stroke-width: 2\.3;/);
  });
});
