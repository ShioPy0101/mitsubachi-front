import bee from "../assets/bee.webp";

/** ロゴマーク。LP と同じ画像を使う。サービス名か見出しと並べるので、読み上げの対象にしない。 */
export function BrandMark() {
  return <img className="brand-mark" src={bee} alt="" width="281" height="260" />;
}
