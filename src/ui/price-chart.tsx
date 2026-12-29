"use client";

import type {
  IChartApi,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Bar,
  barAt,
  movingAverage,
  pricePlaces,
  tidyBars,
} from "@/domain/series";
import { cx } from "./kit";
import type { Candle } from "./types";

export type ChartTrade = { side: "buy" | "sell"; at: number };

const SHAPES = ["Candles", "Line", "Area"] as const;
type Shape = (typeof SHAPES)[number];

type Parts = {
  chart: IChartApi;
  price: Record<Shape, ISeriesApi<"Candlestick" | "Line" | "Area">>;
  volume: ISeriesApi<"Histogram">;
  fast: ISeriesApi<"Line">;
  slow: ISeriesApi<"Line">;
  markers: ISeriesMarkersPluginApi<Time>[];
  colors: Record<"up" | "down" | "accent" | "beam" | "faded", string>;
};

const timestamp = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});
const FAST = 20;
const SLOW = 50;
const amount = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const time = (bar: { t: number }) => bar.t as UTCTimestamp;

function Toggle({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 min-h-11 rounded-lg px-2.5 text-xs font-semibold transition-colors",
        on
          ? "bg-accent/12 text-accent ring-1 ring-inset ring-accent/25"
          : "text-faded hover:bg-white/8",
      )}
    >
      {children}
    </button>
  );
}

/**
 * The price chart, on TradingView's Lightweight Charts. Realized adds what
 * belongs to the trader: their buys and sells, and the average they paid.
 */
export function PriceChart({
  candles,
  label,
  view,
  trades = [],
  averageCost = null,
}: {
  candles: Candle[];
  label: string;
  /** Changes when the chart should fit its data again. */
  view: string;
  trades?: ChartTrade[];
  averageCost?: number | null;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [parts, setParts] = useState<Parts | null>(null);
  const [shape, setShape] = useState<Shape>("Candles");
  const [volume, setVolume] = useState(true);
  const [averages, setAverages] = useState(true);
  const [log, setLog] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const bars = useMemo(() => tidyBars(candles), [candles]);
  const latest = bars[bars.length - 1] as Bar | undefined;
  const empty = !latest;

  // One chart for as long as there is something to draw.
  useEffect(() => {
    const element = box.current;
    if (!element || empty) return;
    let gone = false;
    let made: IChartApi | null = null;
    void import("lightweight-charts").then((lib) => {
      if (gone) return;
      const style = getComputedStyle(document.documentElement);
      const color = (name: string) => style.getPropertyValue(name).trim();
      const colors = {
        up: color("--up"),
        down: color("--down"),
        accent: color("--accent"),
        beam: color("--beam"),
        faded: color("--faded"),
      };
      const grid = { color: "#acdfd01a", style: lib.LineStyle.Dotted };
      const cross = {
        color: "#83efd099",
        labelBackgroundColor: "#135744",
      };
      const chart = lib.createChart(element, {
        autoSize: true,
        layout: {
          background: { type: lib.ColorType.Solid, color: "transparent" },
          textColor: colors.faded,
          fontFamily: getComputedStyle(element).fontFamily,
          // The credit is a link under the chart, where a keyboard reaches it.
          attributionLogo: false,
        },
        grid: { vertLines: grid, horzLines: grid },
        crosshair: {
          mode: lib.CrosshairMode.Normal,
          vertLine: cross,
          horzLine: cross,
        },
        rightPriceScale: { borderColor: "#97cbbd2e" },
        timeScale: { borderColor: "#97cbbd2e", timeVisible: true },
        // The page scrolls with one finger or a plain wheel.
        handleScale: { mouseWheel: false },
        handleScroll: { mouseWheel: false, vertTouchDrag: false },
      });
      made = chart;
      const quiet = { priceLineVisible: false, lastValueVisible: false };
      const thin = { ...quiet, crosshairMarkerVisible: false };
      const line = { color: colors.accent, lineWidth: 2 } as const;
      const price = {
        Candles: chart.addSeries(lib.CandlestickSeries, {
          upColor: colors.up,
          downColor: colors.down,
          borderVisible: false,
          wickUpColor: colors.up,
          wickDownColor: colors.down,
        }),
        Line: chart.addSeries(lib.LineSeries, line),
        Area: chart.addSeries(lib.AreaSeries, {
          lineColor: colors.accent,
          topColor: "#3cd7a366",
          bottomColor: "#3cd7a300",
          lineWidth: 2,
        }),
      };
      const bottom = chart.addSeries(lib.HistogramSeries, {
        ...quiet,
        priceFormat: { type: "volume" },
        priceScaleId: "",
      });
      bottom.priceScale().applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
      });
      chart.priceScale("right").applyOptions({
        scaleMargins: { top: 0.12, bottom: 0.22 },
      });
      chart.subscribeCrosshairMove((event) =>
        setPointed(typeof event.time === "number" ? event.time : null),
      );
      setParts({
        chart,
        price,
        volume: bottom,
        fast: chart.addSeries(lib.LineSeries, {
          ...thin,
          color: "#ffd479",
          lineWidth: 1,
        }),
        slow: chart.addSeries(lib.LineSeries, {
          ...thin,
          color: "#a8c9ff",
          lineWidth: 1,
        }),
        markers: SHAPES.map((name) => lib.createSeriesMarkers(price[name], [])),
        colors,
      });
    });
    return () => {
      gone = true;
      made?.remove();
      setParts(null);
    };
  }, [empty]);

  useEffect(() => {
    if (!parts || !latest) return;
    const { price, colors } = parts;
    const precision = pricePlaces(latest.c);
    const priceFormat = {
      type: "price",
      precision,
      minMove: 10 ** -precision,
    } as const;
    price.Candles.setData(
      bars.map((bar) => ({
        time: time(bar),
        open: bar.o,
        high: bar.h,
        low: bar.l,
        close: bar.c,
      })),
    );
    const closes = bars.map((bar) => ({ time: time(bar), value: bar.c }));
    price.Line.setData(closes);
    price.Area.setData(closes);
    parts.volume.setData(
      bars.map((bar) => ({
        time: time(bar),
        value: bar.v,
        color: `${bar.c >= bar.o ? colors.up : colors.down}59`,
      })),
    );
    for (const [series, length] of [
      [parts.fast, FAST],
      [parts.slow, SLOW],
    ] as const) {
      series.applyOptions({ priceFormat });
      series.setData(
        movingAverage(bars, length).map((point) => ({
          time: time(point),
          value: point.value,
        })),
      );
    }
    for (const name of SHAPES) price[name].applyOptions({ priceFormat });
  }, [parts, bars, latest]);

  useEffect(() => {
    if (!parts) return;
    for (const name of SHAPES) {
      parts.price[name].applyOptions({ visible: name === shape });
    }
    parts.volume.applyOptions({ visible: volume });
    parts.fast.applyOptions({ visible: averages });
    parts.slow.applyOptions({ visible: averages });
    parts.chart.priceScale("right").applyOptions({ mode: log ? 1 : 0 });
  }, [parts, shape, volume, averages, log]);

  // The trader's own marks.
  useEffect(() => {
    if (!parts) return;
    const marks = trades
      .flatMap((trade) => {
        const bar = barAt(bars, trade.at / 1000);
        return bar ? [{ ...trade, bar }] : [];
      })
      .sort((a, b) => a.bar.t - b.bar.t)
      .map(({ side, bar }) => ({
        time: time(bar),
        position: side === "buy" ? "belowBar" : "aboveBar",
        shape: side === "buy" ? "arrowUp" : "arrowDown",
        color: side === "buy" ? parts.colors.up : parts.colors.down,
        text: side === "buy" ? "You bought" : "You sold",
      })) as Parameters<ISeriesMarkersPluginApi<Time>["setMarkers"]>[0];
    for (const layer of parts.markers) layer.setMarkers([...marks]);
  }, [parts, bars, trades]);

  useEffect(() => {
    if (!parts || averageCost === null) return;
    const lines = SHAPES.map(
      (name) =>
        [
          parts.price[name],
          parts.price[name].createPriceLine({
            price: averageCost,
            color: parts.colors.beam,
            lineStyle: 2,
            lineWidth: 1,
            title: "Your average",
          }),
        ] as const,
    );
    return () => {
      // The chart may already be gone, and its lines with it.
      try {
        for (const [series, line] of lines) series.removePriceLine(line);
      } catch {}
    };
  }, [parts, averageCost]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view fits again, new data must not
  useEffect(() => {
    setSelected(null);
    setPointed(null);
    parts?.chart.timeScale().fitContent();
  }, [parts, view]);

  if (!latest) {
    return (
      <p className="py-24 text-center text-sm text-faded">
        No trades in this period yet.
      </p>
    );
  }
  const places = pricePlaces(latest.c);
  const shown = bars.find((bar) => bar.t === (pointed ?? selected)) ?? latest;
  const date = timestamp.format(shown.t * 1000);
  const move = shown.o > 0 ? ((shown.c - shown.o) / shown.o) * 100 : 0;
  const high = Math.max(...bars.map((bar) => bar.h));
  const low = Math.min(...bars.map((bar) => bar.l));

  return (
    <div
      ref={frame}
      className="flex flex-col [&:fullscreen]:bg-panel [&:fullscreen]:p-4 [&:fullscreen_.plot]:h-auto [&:fullscreen_.plot]:grow"
    >
      <div className="flex flex-wrap items-center gap-1 border-b border-line pb-2">
        <fieldset className="flex rounded-lg bg-void/60">
          <legend className="sr-only">Chart type</legend>
          {SHAPES.map((name) => (
            <Toggle
              key={name}
              on={shape === name}
              onClick={() => setShape(name)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                {name === "Candles" ? (
                  <path d="M4 1v3m0 7v4M2 4h4v7H2zM12 0v2m0 6v5m-2-11h4v6h-4z" />
                ) : (
                  <>
                    {name === "Area" && (
                      <path
                        d="M1 12l5-6 4 3 5-7v13H1z"
                        fill="currentColor"
                        opacity=".35"
                        stroke="none"
                      />
                    )}
                    <path d="M1 12l5-6 4 3 5-7" />
                  </>
                )}
              </svg>
              {name}
            </Toggle>
          ))}
        </fieldset>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
        <Toggle on={volume} onClick={() => setVolume(!volume)}>
          Volume
        </Toggle>
        <Toggle on={averages} onClick={() => setAverages(!averages)}>
          Averages
        </Toggle>
        <Toggle on={log} onClick={() => setLog(!log)}>
          Log scale
        </Toggle>
        <span className="ml-auto flex">
          <button
            type="button"
            onClick={() => parts?.chart.timeScale().fitContent()}
            className="min-h-11 rounded-lg px-3 text-xs font-semibold text-faded hover:bg-white/8"
          >
            Fit
          </button>
          <button
            type="button"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : frame.current?.requestFullscreen?.().catch(() => {})
            }
            className="hidden min-h-11 rounded-lg px-3 text-xs font-semibold text-faded hover:bg-white/8 sm:block"
          >
            Full screen
          </button>
        </span>
      </div>
      <p
        className="num flex flex-wrap gap-x-3 gap-y-1.5 py-3 text-xs text-faded"
        aria-hidden="true"
      >
        {(
          [
            ["O", shown.o],
            ["H", shown.h],
            ["L", shown.l],
            ["C", shown.c],
          ] as const
        ).map(([name, value]) => (
          <span key={name}>
            {name}{" "}
            <span className={move >= 0 ? "text-up" : "text-down"}>
              {value.toFixed(places)}
            </span>
          </span>
        ))}
        <span className={move >= 0 ? "text-up" : "text-down"}>
          {move >= 0 ? "+" : ""}
          {move.toFixed(2)}%
        </span>
        <span>Vol {amount.format(shown.v)}</span>
        {averages ? (
          <>
            <span className="text-[#ffd479]">MA {FAST}</span>
            <span className="text-[#a8c9ff]">MA {SLOW}</span>
          </>
        ) : null}
      </p>
      <div
        role="img"
        aria-label={`${label}. Last ${latest.c.toFixed(places)}, high ${high.toFixed(places)}, low ${low.toFixed(places)}.`}
        className="plot num relative h-[21rem] w-full sm:h-[29rem]"
      >
        <div ref={box} className="absolute inset-0" />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 text-xs text-faded">
        <span className="num text-ink">{date} UTC</span>
        {bars.length > 1 && (
          <input
            aria-label="Inspect candle"
            aria-valuetext={`${date} UTC. Open ${shown.o.toFixed(places)}, high ${shown.h.toFixed(places)}, low ${shown.l.toFixed(places)}, close ${shown.c.toFixed(places)}, volume ${amount.format(shown.v)}`}
            type="range"
            min={0}
            max={bars.length - 1}
            value={bars.indexOf(shown)}
            onChange={(event) => {
              const bar = bars[event.target.valueAsNumber];
              setSelected(bar === latest ? null : bar.t);
            }}
            className="h-11 min-w-24 flex-1 cursor-pointer accent-accent"
          />
        )}
        <p className="ml-auto">
          Chart by{" "}
          <a
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4"
          >
            TradingView
          </a>
        </p>
      </div>
    </div>
  );
}
