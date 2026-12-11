const SLASH = 47;

/**
 * Removes the slashes at the start and at the end of a path.
 * It is a loop on purpose: a regular expression for this takes quadratic time on a long run of slashes.
 */
export function trimSlashes(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) === SLASH) start += 1;
  while (end > start && value.charCodeAt(end - 1) === SLASH) end -= 1;
  return value.slice(start, end);
}

/** Removes the slashes at the start of a path. */
export function trimLeadingSlashes(value: string): string {
  let start = 0;
  while (start < value.length && value.charCodeAt(start) === SLASH) start += 1;
  return value.slice(start);
}
