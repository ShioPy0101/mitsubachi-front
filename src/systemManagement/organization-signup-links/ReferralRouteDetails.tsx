import { contactLabel } from "../../auth/contactLabel";
import { formatDateTime } from "../../components/auditFormat";
import type { ReferralRoute } from "./api";

const sources: Record<string, string> = { lp_copy: "LPでコピー" };

/** 登録までに経た紹介リンク。誰がコピーしたかは分からないので、紹介者としては示さない。 */
export function ReferralRouteDetails({ route }: { route: ReferralRoute | null }) {
  if (!route) return <>直接</>;
  return (
    <details>
      <summary>紹介（コピー{route.length}回）</summary>
      <ol>
        {route.map((element) => (
          <li key={element.id}>
            <div>
              {sources[element.source] ?? element.source} <code>{element.id}</code>
            </div>
            <div>{formatDateTime(new Date(element.ts * 1000).toISOString())}</div>
            <div>このリンクから登録：{registrantsLabel(element)}</div>
            <div>この先も含む登録：{element.descendant_count}件</div>
          </li>
        ))}
      </ol>
    </details>
  );
}

function registrantsLabel({ registrants, registrant_count }: ReferralRoute[number]) {
  if (registrant_count === 0) return "なし";
  const names = registrants
    .map((registrant) => `${registrant.display_name}（${contactLabel(registrant)}）`)
    .join("、");
  const rest = registrant_count - registrants.length;
  return rest > 0 ? `${names}、ほか${rest}人` : names;
}
