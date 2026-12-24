"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, moneyCompact, number } from "@/lib/format";
import type { ChartPoint } from "@/lib/types";

/** Series colours, checked as a pair with the dataviz palette validator on a white surface. */
export const SERIES_1 = "#5b4be0";
export const SERIES_2 = "#0d9488";

type Format = "money" | "count";

interface TooltipShape {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<{ value?: unknown; name?: unknown; color?: string; dataKey?: unknown }>;
}

function ChartTooltip({ active, label, payload, format }: TooltipShape & { format: Format }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="text-muted-foreground">{label}</p>
      {payload.map((entry) => (
        <p key={String(entry.dataKey)} className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold tabular-nums text-foreground">
          <span className="size-2 rounded-sm" style={{ backgroundColor: entry.color }} aria-hidden="true" />
          {format === "money" ? money(Number(entry.value)) : number(Number(entry.value))}
          <span className="font-normal text-muted-foreground">{String(entry.name)}</span>
        </p>
      ))}
    </div>
  );
}

interface Props {
  data: ChartPoint[];
  /** What `value` measures, e.g. "proposals". Used in the tooltip, the legend and the table for screen readers. */
  seriesLabel: string;
  /** Only rendered when the data carries `value2`. */
  series2Label?: string;
  format: Format;
  /** One sentence describing the chart for assistive technology. */
  summary: string;
  height?: number;
  /** Maps raw labels (dates, slugs) to what is shown on the axis. */
  formatLabel?: (label: string) => string;
}

/** Column chart for the dashboards: thin rounded columns, hairline grid, hover and keyboard tooltip, screen-reader table. */
export function DashboardBarChart({ data, seriesLabel, series2Label = "Second series", format, summary, height = 240, formatLabel }: Props) {
  const rows = data.map((point) => ({ ...point, label: formatLabel ? formatLabel(point.label) : point.label }));
  const hasSecond = rows.some((point) => typeof point.value2 === "number");
  const allZero = rows.every((point) => !point.value && !point.value2);
  const tick = (value: number) => (format === "money" ? moneyCompact(value) : number(value));

  if (rows.length === 0) {
    return (
      <p className="flex items-center justify-center rounded-xl bg-muted/50 text-sm text-muted-foreground" style={{ height }}>
        No data for this period yet
      </p>
    );
  }

  return (
    <figure className="m-0">
      {hasSecond ? (
        <ul className="mb-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ backgroundColor: SERIES_1 }} aria-hidden="true" />
            {seriesLabel}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ backgroundColor: SERIES_2 }} aria-hidden="true" />
            {series2Label}
          </li>
        </ul>
      ) : null}
      <div className="relative" style={{ height }} role="img" aria-label={summary}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2} accessibilityLayer>
            <CartesianGrid vertical={false} stroke="#e8e9f3" />
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "#d9dbea" }} tick={{ fontSize: 12, fill: "#5b6478" }} tickMargin={8} interval="preserveStartEnd" minTickGap={8} />
            <YAxis
              width={format === "money" ? 52 : 32}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: "#5b6478" }}
              tickFormatter={tick}
              allowDecimals={false}
              domain={allZero ? [0, 4] : [0, "auto"]}
            />
            <Tooltip cursor={{ fill: "#eef0fb" }} content={(props) => <ChartTooltip {...(props as TooltipShape)} format={format} />} />
            <Bar dataKey="value" name={seriesLabel} fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            {hasSecond ? <Bar dataKey="value2" name={series2Label} fill={SERIES_2} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} /> : null}
          </BarChart>
        </ResponsiveContainer>
        {allZero ? (
          <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-muted-foreground">Nothing recorded in this period yet</p>
        ) : null}
      </div>
      <div className="sr-only">
      <table>
        <caption>{summary}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">{seriesLabel}</th>
            {hasSecond ? <th scope="col">{series2Label}</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((point) => (
            <tr key={point.label}>
              <th scope="row">{point.label}</th>
              <td>{format === "money" ? money(point.value) : number(point.value)}</td>
              {hasSecond ? <td>{format === "money" ? money(point.value2) : number(point.value2)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  );
}

/** Ranked horizontal bars as plain HTML: label, bar, value. For short categorical lists. */
export function RankedBars({ rows, format, emptyText }: { rows: { key: string; label: string; value: number }[]; format: Format; emptyText: string }) {
  const max = Math.max(0, ...rows.map((row) => row.value));
  if (rows.length === 0 || max === 0) return <p className="rounded-xl bg-muted/50 px-4 py-8 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
          <span className="truncate text-foreground/90">{row.label}</span>
          <span className="h-2.5 rounded-r bg-muted" aria-hidden="true">
            <span className="block h-full rounded-r" style={{ width: `${(row.value / max) * 100}%`, backgroundColor: SERIES_1, minWidth: row.value > 0 ? 4 : 0 }} />
          </span>
          <span className="w-12 text-right font-medium tabular-nums text-foreground">{format === "money" ? moneyCompact(row.value) : number(row.value)}</span>
        </li>
      ))}
    </ul>
  );
}
