import type { Clock } from "@/ports/clock";

export const systemClock: Clock = { now: () => Date.now() };

export class FakeClock implements Clock {
  private ms: number;

  constructor(start: number | string = "2027-01-01T00:00:00Z") {
    this.ms = typeof start === "string" ? Date.parse(start) : start;
  }

  now(): number {
    return this.ms;
  }

  set(time: number | string): void {
    this.ms = typeof time === "string" ? Date.parse(time) : time;
  }

  advance(ms: number): void {
    this.ms += ms;
  }
}

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Real time plus an offset a dev panel can grow. Used by REALIZED_FAKES=1. */
export class OffsetClock implements Clock {
  private offset = 0;

  now(): number {
    return Date.now() + this.offset;
  }

  advance(ms: number): void {
    this.offset += ms;
  }
}
