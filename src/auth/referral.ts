/**
 * LP のコピーボタンが作る紹介リンクの `ref`。招待コードと、コピーされた順の経路を持つ JSON を Base64URL にしたもの。
 *
 * 暗号化ではなく、誰でも読めて書き換えられる。登録方法の出し分けと経路の記録にだけ使い、登録できるかはサーバーが
 * 元の招待リンクで判断する。形式は mitsubachi-lp の src/landing/referral.ts と、サーバーの ReferralRoute にそろえる。
 */
export type ReferralElement = { id: string; source: "lp_copy"; ts: number };

export type Referral = { code: string; route: ReferralElement[] };

const MAX_DEPTH = 20;
/** MAX_DEPTH まで伸びた ref が収まる長さ。 */
const MAX_LENGTH = 2048;
const MAX_CODE_LENGTH = 128;
// 9999年まで。端末の時計はずれるので、今の時刻とは比べない。
const MAX_TIMESTAMP = 253_402_300_799;
const VERSION = 1;

/** 形式の違うもの、未知のバージョン、長すぎるものは、一部だけを使わずに null とする。 */
export function decodeRef(ref: string): Referral | null {
  if (ref.length > MAX_LENGTH || !/^[\w-]+$/.test(ref)) return null;
  let value: unknown;
  try {
    const binary = atob(ref.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (!hasKeys(value, ["i", "m", "r", "v"])) return null;
  const { v, i, r, m } = value;
  if (v !== VERSION || m !== "discord") return null;
  if (typeof i !== "string" || !i || i.length > MAX_CODE_LENGTH) return null;
  if (!isRoute(r)) return null;
  return { code: i, route: r };
}

function isRoute(value: unknown): value is ReferralElement[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= MAX_DEPTH &&
    value.every(isElement) &&
    new Set(value.map(({ id }) => id)).size === value.length
  );
}

function isElement(value: unknown): value is ReferralElement {
  if (!hasKeys(value, ["id", "source", "ts"])) return false;
  const { id, source, ts } = value;
  return (
    typeof id === "string" &&
    /^[\w-]{16}$/.test(id) &&
    source === "lp_copy" &&
    Number.isInteger(ts) &&
    (ts as number) >= 1 &&
    (ts as number) <= MAX_TIMESTAMP
  );
}

/** 決めた項目だけを持つか。keys は並べ替え済みで渡す。 */
function hasKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).sort().join() === keys.join()
  );
}
