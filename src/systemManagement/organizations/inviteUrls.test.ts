import { expect, it } from "vitest";

import { directInviteUrl, lpInviteUrl, lpPages } from "./inviteUrls";

it("puts the code in the query for direct registration", () => {
  expect(directInviteUrl("fixture+code")).toBe(
    `${window.location.origin}/sign-up/invite?invite=fixture%2Bcode`,
  );
});

it.each(lpPages)(
  "puts the code in the fragment of $path on the configured LP origin",
  ({ path }) => {
    expect(lpInviteUrl("fixture+code", path, "https://lp.example.test")).toBe(
      `https://lp.example.test${path}#invite=fixture%2Bcode`,
    );
  },
);
