// 文字の間に空白を入れて書く文字（ラテン文字・ハングル・キリル文字など）。全角英字は含めない。
const spaced =
  /[\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Greek}0-9A-Za-z\u00c0-\u024f]/u;
const closing = /[\s.!?,;:…"'”’)\]]*$/u;
const opening = /^["'“‘([]*/u;

// 文章区間の本文を 1 つの本文につなぐ。区間の本文は前後の空白を持たないので、
// 空白で区切る言語の文どうしの間にだけ空白を戻す（日本語の文はそのままつなぐ）。
export const joinSentences = (texts: readonly string[]) =>
  texts.reduce((joined, text) => {
    const left = [...joined.replace(closing, "")].at(-1) ?? "";
    const right = [...text.replace(opening, "")][0] ?? "";
    return spaced.test(left) && spaced.test(right)
      ? `${joined} ${text}`
      : joined + text;
  }, "");
