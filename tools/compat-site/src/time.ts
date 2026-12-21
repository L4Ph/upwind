/* eslint-disable unicorn/prefer-temporal -- The pinned Node 24 runtime does not provide Temporal. */

import { MAX_TIME } from './validate.ts';

/** The current time, as an ISO-8601 UTC timestamp without milliseconds. */
export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z');
}

/** An ISO-8601 time that `Date` can read, kept as written. */
export function parseIso(value: string): string {
  if (Number.isNaN(Date.parse(value))) {
    throw new TypeError('expected an ISO-8601 time');
  }
  return value;
}

/** An ISO-8601 time field of an untrusted record: bounded text that `Date` can read. */
export function timeOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_TIME) {
    throw new TypeError(`${what} is not an ISO-8601 time`);
  }
  return parseIso(value);
}
