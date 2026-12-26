import type { ComponentProps } from "react";

import { Button } from "../components/Button";

/**
 * Discord の認可画面へ進むボタン。色は Discord のブランドカラー（Blurple）と白で、ダークモードでも変えない。
 *
 * ロゴは、描き直しや変形がブランドガイドラインで禁じられているので付けていない。付けるときは、公式サイト
 * （https://discord.com/branding）で配布されている画像をそのまま使うこと。
 */
export function DiscordButton({
  className = "",
  ...props
}: Omit<ComponentProps<typeof Button>, "variant">) {
  return <Button className={`button-discord ${className}`.trim()} {...props} />;
}
