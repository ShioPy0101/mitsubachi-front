import { expect, it } from "vitest";

import {
  formatStorage,
  formatStorageLimit,
  formatStoragePercent,
  gigabytesToBytes,
} from "./storageUnits";

it("uses one decimal definition of GB for input and display", () => {
  expect(gigabytesToBytes(15)).toBe(15_000_000_000);
  expect(gigabytesToBytes(0.1)).toBe(100_000_000);
  expect(formatStorage(gigabytesToBytes(8.4))).toBe("8.4 GB");
  expect(formatStorageLimit(gigabytesToBytes(15))).toBe("15 GB");
});

it("keeps small usage and exact limits visible", () => {
  expect(formatStorage(0)).toBe("0 GB");
  expect(formatStorage(1)).toBe("0.1 MB 未満");
  expect(formatStorage(5_200_000)).toBe("5.2 MB");
  expect(formatStorageLimit(gigabytesToBytes(1.25))).toBe("1.25 GB");
});

it("separates unlimited from a zero limit", () => {
  expect(formatStorageLimit(null)).toBe("無制限");
  expect(formatStorageLimit(0)).toBe("0 GB");
  expect(formatStoragePercent(10, null)).toBe("—");
  expect(formatStoragePercent(10, 0)).toBe("—");
  expect(formatStoragePercent(15, 10)).toBe("150%");
});
