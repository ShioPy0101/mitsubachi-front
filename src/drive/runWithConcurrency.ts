// limit 件までを同時に進め、残りは空いた順に始める。
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
) {
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const item = items[nextIndex];
      nextIndex += 1;
      await worker(item);
    }
  });
  await Promise.all(workers);
}

export const UPLOAD_PARALLEL_LIMIT = 4;

/**
 * 複数回に分けて頼まれた処理も合わせて、limit 件までを同時に進める。残りは頼まれた順に始める。
 *
 * runWithConcurrency の上限は一度に渡した分だけにかかるので、進行中に後から足せる画面ではこちらを使う。
 */
export function createConcurrencyLimiter(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>) => {
    // 空いた枠は running を減らさずに次へ譲る。減らすと、譲った相手が動く前に別の処理が割り込んで上限を超える。
    if (running < limit) running += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
