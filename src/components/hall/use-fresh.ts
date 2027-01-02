"use client";

import { useState } from "react";

/**
 * Whose value came or changed while the screen was on: they light up for a
 * moment. `values`: id and value (null = open), the same array while nothing changed.
 */
export function useFresh(values: ReadonlyMap<string, string | null>): ReadonlySet<string> {
  const [seen, setSeen] = useState<{ values: ReadonlyMap<string, string | null>; fresh: ReadonlySet<string> }>({ values, fresh: new Set() });
  if (seen.values === values) return seen.fresh;
  const before = seen.values;
  const changed = [...values].filter(([id, value]) => value !== null && before.has(id) && before.get(id) !== value).map(([id]) => id);
  const now = { values, fresh: changed.length > 0 ? new Set([...seen.fresh].filter((id) => before.has(id)).concat(changed)) : seen.fresh };
  setSeen(now);
  return now.fresh;
}
