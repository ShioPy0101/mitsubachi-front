export function normalizeBrowserTranscript(text: string) {
  const trimmed = text.trim();
  const label =
    /[[(](?:music|noise|silence|applause|inaudible|音楽|雑音|無音|拍手|聞き取り不能)[\])]/giu;
  return trimmed.normalize("NFKC").replace(label, "").trim() ? trimmed : "";
}

export function isInvalidBrowserTranscript(text: string) {
  if ((text.match(/\uFFFD/g)?.length ?? 0) >= 2) return true;

  // 短い相槌の繰り返しと区別するため、連続する長い同文だけを検出する。
  const content = text.normalize("NFKC").replace(/[\s\u0085]+/gu, "");
  const seedLength = 16;
  const lastStart = new Map<string, number>();
  for (let start = 0; start + seedLength <= content.length; start++) {
    const seed = content.slice(start, start + seedLength);
    const previous = lastStart.get(seed);
    lastStart.set(seed, start);
    if (previous === undefined) continue;

    const period = start - previous;
    const length = period * Math.ceil(seedLength / period);
    if (previous + 3 * length > content.length) continue;
    const phrase = content.slice(previous, previous + length);
    if (
      content.startsWith(phrase, previous + length) &&
      content.startsWith(phrase, previous + 2 * length)
    )
      return true;
  }
  return false;
}
