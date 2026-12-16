/**
 * Decides when a live camera frame is worth reading.
 *
 * Reading every frame would be slow, costly, and would exhaust the per-user AI
 * limit (15 requests a minute, shared with answers). A frame is read only when
 * the view is steady, not blank, and different from the last one read.
 */
export const SAMPLE_WIDTH = 32;
export const SAMPLE_HEIGHT = 24;
export const SAMPLE_INTERVAL_MS = 400;
/** At most 10 a minute, which leaves room for questions. */
export const MIN_READ_INTERVAL_MS = 6_000;
/** Automatic reads before live reading pauses and waits for a tap. */
export const MAX_UNATTENDED_READS = 20;

const STEADY_MAX_DIFF = 7;
const STEADY_SAMPLES = 2;
const CHANGED_MIN_DIFF = 11;
/**
 * Judged on single cells, not the average: a tail number on white paint, or one
 * white work order swapped for another, barely moves the average.
 */
const DETAIL_MIN_STEP = 25;
const DETAIL_MIN_CELLS = 4;
const CHANGED_MIN_SHARE = 0.04;

export function toGray(rgba: ArrayLike<number>): Float32Array {
  const gray = new Float32Array(Math.floor(rgba.length / 4));
  for (let i = 0; i < gray.length; i++) {
    gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  return gray;
}

function mean(values: Float32Array, map: (v: number, i: number) => number): number {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += map(values[i], i);
  return sum / (values.length || 1);
}

function difference(a: Float32Array, b: Float32Array): number {
  return mean(a, (v, i) => Math.abs(v - b[i]));
}

function cellsApart(a: Float32Array, from: (i: number) => number): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - from(i)) >= DETAIL_MIN_STEP) count++;
  return count;
}

function isBlank(a: Float32Array): boolean {
  const average = mean(a, (v) => v);
  return cellsApart(a, () => average) < DETAIL_MIN_CELLS;
}

export class FrameGate {
  private previous: Float32Array | null = null;
  private lastRead: Float32Array | null = null;
  private lastReadAt = -Infinity;
  private steady = 0;
  private movedSinceRead = false;
  private unattended = 0;

  /** Feed one sample; true means "read this frame now". */
  offer(sample: Float32Array, now: number): boolean {
    const still = this.previous !== null && difference(sample, this.previous) <= STEADY_MAX_DIFF;
    this.previous = sample;
    this.steady = still ? this.steady + 1 : 0;
    if (!still) this.movedSinceRead = true;

    if (this.steady < STEADY_SAMPLES || this.exhausted) return false;
    if (now - this.lastReadAt < MIN_READ_INTERVAL_MS) return false;
    if (isBlank(sample) || !this.isNewView(sample)) return false;

    this.lastRead = sample;
    this.lastReadAt = now;
    this.movedSinceRead = false;
    this.unattended += 1;
    return true;
  }

  private isNewView(sample: Float32Array): boolean {
    const last = this.lastRead;
    if (!last) return true;
    if (difference(sample, last) >= CHANGED_MIN_DIFF) return true;
    // Small differences count only after a real movement, or hand shake would
    // re-read the same page over and over.
    return (
      this.movedSinceRead && cellsApart(sample, (i) => last[i]) >= sample.length * CHANGED_MIN_SHARE
    );
  }

  get exhausted(): boolean {
    return this.unattended >= MAX_UNATTENDED_READS;
  }

  /** The mechanic touched the screen: live reading may carry on. */
  attend(): void {
    this.unattended = 0;
  }
}
