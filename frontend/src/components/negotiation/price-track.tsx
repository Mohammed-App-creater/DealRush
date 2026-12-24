"use client";

import { useEffect, useId, useRef, useState } from "react";
import { money } from "@/lib/format";
import type { NegotiationDetail } from "@/lib/types";
import { cn } from "@/lib/utils";
import { clockTime, days, partyOf, standing, trajectory, type Side, type TrajectoryStep } from "./deal-logic";

/** Validated as a pair with the dataviz palette checker (light surface): CVD and normal-vision separation pass, both above 3:1. */
export const SIDE_COLOR: Record<Side, string> = { client: "#5b4be0", freelancer: "#0d9488" };
const SIDE_LABEL: Record<Side, string> = { client: "Client", freelancer: "Freelancer" };

const HEIGHT = 188;
const PAD = { top: 14, right: 16, bottom: 26, left: 52 };

function niceTicks(min: number, max: number): number[] {
  const span = Math.max(1, max - min);
  const rough = span / 3;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? rough;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + 1e-9; value += step) ticks.push(value);
  return ticks;
}

function compactMoney(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: value >= 10_000 ? 1 : 0,
  }).format(value);
}

function Marker({ side, x, y, final, active }: { side: Side; x: number; y: number; final: boolean; active: boolean }) {
  const color = SIDE_COLOR[side];
  const r = active ? 6 : 5;
  return (
    <g>
      {final ? <circle cx={x} cy={y} r={r + 4.5} fill="none" stroke={color} strokeWidth={1.5} /> : null}
      {side === "client" ? (
        <circle cx={x} cy={y} r={r} fill={color} stroke="#fff" strokeWidth={2} />
      ) : (
        <rect
          x={x - r}
          y={y - r}
          width={r * 2}
          height={r * 2}
          fill={color}
          stroke="#fff"
          strokeWidth={2}
          transform={`rotate(45 ${x} ${y})`}
        />
      )}
    </g>
  );
}

function LegendKey({ side }: { side: Side }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
      {side === "client" ? (
        <circle cx="6" cy="6" r="5" fill={SIDE_COLOR.client} />
      ) : (
        <rect x="2" y="2" width="8" height="8" fill={SIDE_COLOR.freelancer} transform="rotate(45 6 6)" />
      )}
    </svg>
  );
}

type Props = Pick<
  NegotiationDetail,
  "offers" | "proposed_price" | "proposed_delivery_days" | "client" | "freelancer" | "budget_min" | "budget_max"
> & { className?: string };

/**
 * How the two prices have moved toward each other. Step lines, because a side's price holds until that side moves again.
 * The offer history below it is the table view of the same data.
 */
export function PriceTrack({ className, ...detail }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const titleId = useId();

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0]?.contentRect.width ?? 0);
      setWidth((current) => (current === next ? current : next));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const steps = trajectory(detail);
  const now = standing(detail);

  const values = [detail.budget_min, detail.budget_max, ...steps.flatMap((s) => [s.client, s.freelancer])].filter(
    (v): v is number => v !== null,
  );
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const margin = Math.max((hi - lo) * 0.12, hi * 0.02, 1);
  const domain: [number, number] = [Math.max(0, lo - margin), hi + margin];

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  // One extra slot on the right so the last step visibly holds its level.
  const slots = steps.length;
  const x = (index: number) => PAD.left + (slots <= 0 ? 0 : (plotW * index) / slots);
  const y = (value: number) => PAD.top + plotH - ((value - domain[0]) / (domain[1] - domain[0])) * plotH;
  const xEnd = PAD.left + plotW;

  const path = (side: Side): string => {
    let d = "";
    let previous: number | null = null;
    steps.forEach((step) => {
      const value = step[side];
      if (value === null) return;
      if (previous === null) d += `M ${x(step.index)} ${y(value)}`;
      else d += ` H ${x(step.index)} V ${y(value)}`;
      previous = value;
    });
    return previous === null ? "" : `${d} H ${xEnd}`;
  };

  const ticks = niceTicks(domain[0], domain[1]);
  const active: TrajectoryStep | null = activeIndex === null ? null : (steps[activeIndex] ?? null);
  const activeValue = active ? active[active.mover] : null;

  const headline =
    now.agreedAmount !== null
      ? { label: "Agreed at", value: money(now.agreedAmount) }
      : now.gap === null
        ? { label: "Gap", value: "Not yet" }
        : now.gap === 0
          ? { label: "Gap", value: "None" }
          : { label: "Gap", value: money(now.gap) };

  const summary =
    now.agreedAmount !== null
      ? `Both sides agreed at ${money(now.agreedAmount)}.`
      : now.client === null
        ? `The freelancer is asking ${money(now.freelancer ?? detail.proposed_price)}. The client has not named a price yet.`
        : `The client stands at ${money(now.client)}, the freelancer at ${money(now.freelancer ?? detail.proposed_price)}, ${money(now.gap ?? 0)} apart, after ${detail.offers.length} ${detail.offers.length === 1 ? "offer" : "offers"}.`;

  return (
    <section className={cn("space-y-3", className)} aria-labelledby={titleId}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h3 id={titleId} className="text-sm font-semibold text-foreground">
            Price movement
          </h3>
          <p className="text-xs text-muted-foreground">Where each side stands after every offer</p>
        </div>
        <p className="text-right">
          <span className="block text-xs text-muted-foreground">{headline.label}</span>
          <span className="block text-xl font-semibold tabular-nums leading-tight text-foreground">{headline.value}</span>
        </p>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {(["client", "freelancer"] as const).map((side) => (
          <li key={side} className="flex min-w-0 items-center gap-1.5">
            <LegendKey side={side} />
            <span className="truncate text-muted-foreground">
              {SIDE_LABEL[side]} · {partyOf(detail, side).display_name}
            </span>
            <span className="font-semibold tabular-nums text-foreground">{now[side] === null ? "no price yet" : money(now[side]!)}</span>
          </li>
        ))}
        <li className="flex items-center gap-1.5 text-muted-foreground">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <circle cx="7" cy="7" r="2.5" fill="currentColor" />
          </svg>
          Ringed = final offer
        </li>
        <li className="flex items-center gap-1.5 text-muted-foreground">
          <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
            <rect x="0" y="1" width="18" height="10" fill="#eef0fb" />
            <line x1="0" x2="18" y1="1" y2="1" stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 3" />
            <line x1="0" x2="18" y1="11" y2="11" stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 3" />
          </svg>
          Budget {compactMoney(detail.budget_min)} to {compactMoney(detail.budget_max)}
        </li>
      </ul>

      <div ref={wrapRef} className="relative w-full" style={{ height: HEIGHT }}>
        {width > 0 ? (
          <svg width={width} height={HEIGHT} role="group" aria-label={`Price movement chart. ${summary}`} className="block overflow-visible">
            {/* Budget band: the reference both sides negotiate against */}
            <rect
              x={PAD.left}
              y={y(detail.budget_max)}
              width={plotW}
              height={Math.max(1, y(detail.budget_min) - y(detail.budget_max))}
              fill="#eef0fb"
            />
            {[detail.budget_min, detail.budget_max].map((value) => (
              <line
                key={value}
                x1={PAD.left}
                x2={xEnd}
                y1={y(value)}
                y2={y(value)}
                stroke="#64748b"
                strokeWidth={1.5}
                strokeDasharray="6 4"
              />
            ))}

            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={xEnd} y1={y(tick)} y2={y(tick)} stroke="#e5e7f2" strokeWidth={1} />
                <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" className="fill-slate-500 text-[11px] tabular-nums">
                  {compactMoney(tick)}
                </text>
              </g>
            ))}

            {steps.map((step) => (
              <text key={step.index} x={x(step.index)} y={HEIGHT - 8} textAnchor="middle" className="fill-slate-500 text-[11px]">
                {step.index === 0 ? "Proposal" : steps.length > 9 && step.index % 2 === 0 ? "" : `#${step.index}`}
              </text>
            ))}

            {active && activeValue !== null ? (
              <line x1={x(active.index)} x2={x(active.index)} y1={PAD.top} y2={PAD.top + plotH} stroke="#94a3b8" strokeWidth={1} />
            ) : null}

            {(["client", "freelancer"] as const).map((side) => {
              const d = path(side);
              return d ? (
                <path key={side} d={d} fill="none" stroke={SIDE_COLOR[side]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              ) : null;
            })}

            {steps.map((step) => {
              const value = step[step.mover];
              if (value === null) return null;
              return (
                <Marker
                  key={step.index}
                  side={step.mover}
                  x={x(step.index)}
                  y={y(value)}
                  final={Boolean(step.offer?.is_final)}
                  active={activeIndex === step.index}
                />
              );
            })}

            {/* Hit targets: wider than the marks, keyboard reachable */}
            {steps.map((step) => {
              const value = step[step.mover];
              if (value === null) return null;
              const slotWidth = Math.max(24, plotW / slots);
              const name = partyOf(detail, step.mover).display_name;
              return (
                <rect
                  key={step.index}
                  x={x(step.index) - slotWidth / 2}
                  y={PAD.top}
                  width={slotWidth}
                  height={plotH}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={
                    step.offer
                      ? `Offer ${step.index}: ${name} ${step.offer.is_final ? "final offer" : "counteroffer"} ${money(step.offer.amount)}, ${days(step.offer.delivery_days)}, ${step.offer.status}`
                      : `Proposal: ${name} asked ${money(detail.proposed_price)}, ${days(detail.proposed_delivery_days)}`
                  }
                  className="cursor-default outline-none focus-visible:stroke-indigo-500 focus-visible:[stroke-width:2]"
                  onMouseEnter={() => setActiveIndex(step.index)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onFocus={() => setActiveIndex(step.index)}
                  onBlur={() => setActiveIndex(null)}
                />
              );
            })}
          </svg>
        ) : null}

        {active && activeValue !== null && width > 0 ? (
          <div
            className="pointer-events-none absolute z-10 w-max max-w-[13rem] rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md"
            style={{
              top: Math.max(0, y(activeValue) - 70),
              ...(x(active.index) > width / 2 ? { right: width - x(active.index) + 12 } : { left: x(active.index) + 12 }),
            }}
          >
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <LegendKey side={active.mover} />
              {partyOf(detail, active.mover).display_name}
              {active.offer ? ` · ${clockTime(active.offer.created_at)}` : ""}
            </p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
              {money(activeValue)}
              <span className="font-normal text-muted-foreground">
                {" "}
                · {days(active.offer ? active.offer.delivery_days : detail.proposed_delivery_days)}
              </span>
            </p>
            <p className="text-muted-foreground">
              {active.offer ? `${active.offer.is_final ? "Final offer" : "Counteroffer"}, ${active.offer.status}` : "Original proposal"}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
