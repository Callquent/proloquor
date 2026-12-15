export const MODEL_PATH: string;
export const QUALITY_CLASSES: readonly ["flou", "sombre", "claire"];
export const DEFAULT_THRESHOLD: number;
export const DEFAULT_IMAGE_SIZE: number;
export type QualityThresholds = { flou: number; sombre: number; claire: number };
export type QualityMeasure =
  | { ok: true; flou: number; sombre: number; claire: number }
  | { ok: false; error: string };
export type QualityVerdict = { reason: "floue" | "sombre" | "claire"; score: number };
export function thresholdsFromEnv(env?: Record<string, string | undefined>): QualityThresholds;
export function imageSizeFromEnv(env?: Record<string, string | undefined>): number;
export function qualityEnabled(thresholds?: QualityThresholds): boolean;
export function warmUpQuality(): void;
export function preprocessQuality(input: Buffer, size?: number): Promise<{ x: Float32Array; w: number; h: number }>;
export function measureQuality(input: Buffer): Promise<QualityMeasure>;
export function judgeQuality(m: QualityMeasure | null, thresholds?: QualityThresholds): QualityVerdict | null;
