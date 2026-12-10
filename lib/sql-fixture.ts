import { Worker } from "node:worker_threads";
import path from "node:path";
import type { DatasetTablePreview } from "@/app/homework/types";

type Result = { columns: string[]; rows: unknown[][] };
export async function runFixture(tables: DatasetTablePreview[], queries: string[]): Promise<Result[]> {
  if (!tables.length || !tables.some(table => table.rows?.length)) throw Error("No populated preview fixture.");
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(process.cwd(), "lib/sql-fixture-worker.cjs"), {
      workerData: { tables, queries }, resourceLimits: { maxOldGenerationSizeMb: 96 },
    });
    const timer = setTimeout(() => { reject(Error("Fixture timed out.")); void worker.terminate(); }, 2500);
    worker.once("message", ({ results, error }) => {
      if (error) reject(Error(error)); else resolve(results);
      void worker.terminate();
    });
    worker.once("error", reject);
    worker.once("exit", () => { clearTimeout(timer); reject(Error("Fixture worker stopped.")); });
  });
}

export function compareFixture(expected: Result, observed: Result, ordered: boolean) {
  const left = expected.rows.map(row => JSON.stringify(row));
  const right = observed.rows.map(row => JSON.stringify(row));
  let firstDifference: { expected: string | null; observed: string | null } | null = null;
  if (ordered) {
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      if (left[i] !== right[i]) {
        firstDifference = { expected: left[i] ?? null, observed: right[i] ?? null };
        break;
      }
    }
  } else {
    const counts = new Map<string, number>();
    for (const row of left) counts.set(row, (counts.get(row) || 0) + 1);
    for (const row of right) counts.set(row, (counts.get(row) || 0) - 1);
    const missing = left.find(row => counts.get(row)! > 0);
    const extra = right.find(row => counts.get(row)! < 0);
    if (missing || extra) firstDifference = { expected: missing ?? null, observed: extra ?? null };
  }
  return { expectedColumns: expected.columns, observedColumns: observed.columns,
    expectedCount: left.length, observedCount: right.length, firstDifference };
}
