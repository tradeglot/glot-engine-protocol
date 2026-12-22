// Backtest analyses and `profile/run` (spec §4, §4.6). Each takes the `backtest/run` parameters;
// Monte Carlo takes a report or a list of trade results instead. Statistics are JSON numbers.
import type { Amount, BacktestParams } from "./protocol";

/** `{from, to, step}` per input; at most 3 inputs and 400 trials. */
export type InputRanges = Record<string, { from: number; to: number; step: number }>;

export type AnalysisMetric =
  | "netProfit"
  | "profitFactor"
  | "sharpe"
  | "sortino"
  | "recoveryFactor"
  | "winRate"
  | "expectancyR";

export interface AnalysisWarning {
  code: string;
  message: string;
}

export interface OptimizeParams extends BacktestParams {
  ranges: InputRanges;
  metric?: AnalysisMetric;
}

export interface OptimizeResult {
  metric: AnalysisMetric;
  inputs: { name: string; values: unknown[] }[];
  /** Scored on the in-sample segment only; `score` is null when the metric has no value. */
  trials: { inputs: Record<string, unknown>; score: number | null; trades: number }[];
  trialCount: number;
  best: { inputs: Record<string, unknown>; score: number };
  /** The best trial's glot-report, with `trials` set to the trial count. */
  report: unknown;
  warnings: AnalysisWarning[];
}

export interface WalkForwardParams extends BacktestParams {
  windows: number;
  trainBars: number;
  stepBars: number;
  anchored?: boolean;
  ranges?: InputRanges;
  metric?: AnalysisMetric;
}

export interface WalkForwardWindow {
  window: number;
  train: { from: number; to: number };
  test: { from: number; to: number };
  inputs: Record<string, unknown>;
  /** glot-report metrics (money as `{amount, currency}`). */
  inSample: Record<string, unknown>;
  outOfSample: Record<string, unknown>;
}

export interface WalkForwardResult {
  windows: WalkForwardWindow[];
  anchored: boolean;
  trainBars: number;
  stepBars: number;
  metric: AnalysisMetric;
  trialsPerWindow: number;
  inSampleNetProfit: number;
  outOfSampleNetProfit: number;
  /** Walk-forward efficiency: out-of-sample profit rate over in-sample profit rate. */
  efficiency: number | null;
  equity: { time: number; netProfit: number }[];
}

export interface MonteCarloParams {
  report?: unknown;
  /** Profit and loss per trade; wins over `report`. */
  pnl?: number[];
  capital: Amount;
  runs?: number;
  method?: "shuffle" | "bootstrap" | "skip";
  seed?: number;
  confidence?: number;
  ruinLevel?: number;
  skipPct?: number;
}

export interface Spread {
  low: number;
  median: number;
  high: number;
  histogram: { from: number; to: number; counts: number[] };
}

export interface MonteCarloResult {
  method: string;
  runs: number;
  seed: number;
  basis?: string;
  trades: number;
  capital: number;
  confidence: number;
  ruinLevel: number;
  original: { netProfit: number; maxDrawdown: number; recoveryFactor: number };
  netProfit: Spread;
  maxDrawdown: Spread;
  recoveryFactor: Spread;
  probabilityOfRuin: number;
  warnings: AnalysisWarning[];
  note: string;
}

export interface RepaintParams extends BacktestParams {
  bars?: number;
}

export interface RepaintDiff {
  bar: number;
  time: number;
  kind: "line" | "signal";
  name: string;
  history: unknown;
  realtime: unknown;
  /** The first program value that differs, for a `signal`. */
  variable?: string | null;
  severity: "warn" | "fail";
}

export interface RepaintResult {
  checkedBars: number;
  status: "pass" | "warn" | "fail";
  mode: string;
  diffs: RepaintDiff[];
  note: string;
}

/** `profile/run`: steps (counted evaluations, not time) per bar, line and function. */
export interface ProfileResult {
  bars: number;
  steps: {
    total: number;
    perBarP50: number;
    perBarP95: number;
    perBarMax: number;
    maxBar: number;
    maxBarTime: number | null;
  };
  limit: { stepsPerBar: number; level: "local" | 1 | 2 | 3; usedPct: number };
  perBar: number[];
  /** `line` 0 is work that belongs to no line. */
  lines: { line: number; steps: number; pct: number }[];
  functions: { name: string; steps: number; calls: number; pct: number }[];
  error: string | null;
  note: string;
}
