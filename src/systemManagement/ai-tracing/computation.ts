import { z } from "zod";

const computation = z.object({
  name: z.string(),
  runtime: z.string().nullish(),
  outcome: z.string(),
  elapsed_ms: z.number().nullish(),
  model_wait_ms: z.number().nullish(),
  attempts: z.number().nullish(),
  request_bytes: z.number().nullish(),
  request_omitted: z.string().nullish(),
  result: z.record(z.string(), z.union([z.string(), z.number()])).nullish(),
  failures: z
    .array(
      z.object({ at: z.string(), code: z.string(), message: z.string().nullish() }),
    )
    .nullish(),
});
export type Computation = z.infer<typeof computation>;

// イベントの details から読む。形の合わない記録は、ほかのイベントと同じ表示に任せる。
export function readComputation(details: Record<string, unknown>): Computation | null {
  const parsed = computation.safeParse(details.computation);
  return parsed.success ? parsed.data : null;
}
