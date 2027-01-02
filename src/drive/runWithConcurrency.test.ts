import { expect, it } from "vitest";

import { createConcurrencyLimiter } from "./runWithConcurrency";

it("別々に頼まれた処理も合わせて上限まで進め、失敗しても枠を空けて順に続ける", async () => {
  const limited = createConcurrencyLimiter(2);
  const started: number[] = [];
  const settle: ((fail?: boolean) => void)[] = [];
  const run = (id: number) =>
    limited(() => {
      started.push(id);
      return new Promise<number>((resolve, reject) => {
        settle[id] = (fail) => (fail ? reject(new Error("失敗")) : resolve(id));
      });
    });
  const flush = () => new Promise((resolve) => setTimeout(resolve));

  const first = [run(0), run(1), run(2)];
  const second = [run(3), run(4)];
  await flush();
  expect(started).toEqual([0, 1]);

  settle[0](true);
  await expect(first[0]).rejects.toThrow("失敗");
  await flush();
  expect(started).toEqual([0, 1, 2]);

  settle[1]();
  settle[2]();
  await flush();
  expect(started).toEqual([0, 1, 2, 3, 4]);

  settle[3]();
  settle[4]();
  await expect(Promise.all([...first.slice(1), ...second])).resolves.toEqual([
    1, 2, 3, 4,
  ]);
  const again = run(5);
  await flush();
  settle[5]();
  await expect(again).resolves.toBe(5);
});
