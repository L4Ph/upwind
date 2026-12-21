/**
 * Readers for JSON this tool did not write: artifacts a workflow run uploaded and the feed branch
 * it reads back. Every field is validated, every string bounded, and anything unrecognized refused
 * rather than guessed at.
 */

export const MAX_NAME = 4000;
export const MAX_PATH = 1024;
export const MAX_CASES = 20_000;
export const MAX_PATHS = 64;
export const MAX_VERSION = 64;
export const MAX_STATUS = 32;
export const MAX_WHY = 512;
export const MAX_URL = 512;
export const MAX_ID = 256;
export const MAX_SHARDS = 64;
export const MAX_LINE = 32;
export const MAX_TIME = 64;

export function recordOf(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

export function textOf(value: unknown, what: string, max = MAX_NAME): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    throw new TypeError(`${what} is not bounded nonempty text`);
  }
  return value;
}

export function integerOf(
  value: unknown,
  what: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new TypeError(`${what} is not an integer from ${String(min)} to ${String(max)}`);
  }
  return value;
}

export function nonNegativeOf(value: unknown, what: string): number {
  return integerOf(value, what, 0);
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new TypeError(`${what} is not one of ${allowed.join(', ')}`);
  }
  return value as T;
}

/** A Next.js release number: `16.5.3`, `16.6.0-canary.28`, `16.6.0-rc.1`. Never a path. */
export function versionOf(value: unknown, what: string): string {
  if (
    typeof value !== 'string' ||
    value.length > MAX_VERSION ||
    !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/u.test(value)
  ) {
    throw new TypeError(`${what} is not a Next.js version`);
  }
  return value;
}

export function commitOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || !/^[a-f\d]{40}$/u.test(value)) {
    throw new TypeError(`${what} is not a full Git commit SHA`);
  }
  return value;
}

export function booleanOf(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') {
    throw new TypeError(`${what} is not a boolean`);
  }
  return value;
}
