import { expect, it } from "vitest";
import { tracingQuery } from "./query";

it("sends the chosen ID type, only the page's own filters, and whole local days", () => {
  const query = new URLSearchParams(
    tracingQuery(
      new URLSearchParams(
        "id_type=batch_id&id=%23279&model=gemini&verdict=unusable&from=2026-12-01&to=2026-12-01&page=2",
      ),
      ["model"],
    ),
  );
  expect(query.get("batch_id")).toBe("279");
  expect(query.get("model")).toBe("gemini");
  expect(query.has("verdict")).toBe(false);
  expect(query.get("page")).toBe("2");
  // 終わりの日も1日分を含める。
  expect(Date.parse(query.get("to")!) - Date.parse(query.get("from")!)).toBe(
    24 * 60 * 60 * 1000,
  );
});

it("treats an unknown ID type as a job ID and starts at page 1", () => {
  expect(tracingQuery(new URLSearchParams("id_type=x&id=5"), [])).toBe(
    "?audio_job_id=5&page=1",
  );
});
