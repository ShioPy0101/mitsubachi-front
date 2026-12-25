import { useEffect, useState, type ChangeEvent, type CompositionEvent } from "react";

// タグ名の絞り込みの入力。日本語の変換中と、入力が続いている間は、検索語を変えない。
export function useTagQuery(initial: string) {
  const [input, setInput] = useState(initial);
  const [composing, setComposing] = useState(false);
  const [query, setQuery] = useState(initial.trim());
  useEffect(() => {
    if (composing) return;
    const timeout = window.setTimeout(() => setQuery(input.trim()), 300);
    return () => window.clearTimeout(timeout);
  }, [composing, input]);
  return {
    query,
    inputProps: {
      value: input,
      onChange: (event: ChangeEvent<HTMLInputElement>) => setInput(event.target.value),
      onCompositionStart: () => setComposing(true),
      onCompositionEnd: (event: CompositionEvent<HTMLInputElement>) => {
        setComposing(false);
        setInput(event.currentTarget.value);
      },
    },
  };
}
