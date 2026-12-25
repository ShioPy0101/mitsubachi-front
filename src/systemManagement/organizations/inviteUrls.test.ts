import { expect, it } from "vitest";

import { directInviteUrl, lpInviteUrl } from "./inviteUrls";

it("puts the code in the query for direct registration", () => {
  expect(directInviteUrl("fixture+code")).toBe(
    `${window.location.origin}/sign-up?invite=fixture%2Bcode`,
  );
});

it("puts the code in the fragment of the configured LP origin", () => {
  expect(lpInviteUrl("fixture+code", "https://lp.example.test")).toBe(
    "https://lp.example.test/#invite=fixture%2Bcode",
  );
});
