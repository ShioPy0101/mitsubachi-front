import { QueryClient } from "@tanstack/react-query";

import { isServiceSuspensionCode } from "../serviceStatus/serviceStatus";
import { ApiError } from "./errors";

export function createAppQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          // 停止中は繰り返しても失敗する。復帰したら ServiceStatusNotice が取り直す。
          if (error instanceof ApiError && isServiceSuspensionCode(error.code)) {
            return false;
          }
          if (error instanceof Error && "status" in error) {
            const status = Number(error.status);
            if ([400, 401, 403, 404, 413, 422].includes(status)) return false;
          }
          return failureCount < 2;
        },
      },
    },
  });
}
