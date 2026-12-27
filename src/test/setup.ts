import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";

import { clearCsrfToken } from "../api/client";
import { setServiceStatus } from "../serviceStatus/serviceStatus";

afterEach(() => {
  clearCsrfToken();
  setServiceStatus("available");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
