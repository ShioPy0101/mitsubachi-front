import { useSearchParams } from "react-router-dom";

export function usePageSearch() {
  const [params] = useSearchParams();
  return new URLSearchParams({
    page: params.get("page") ?? "1",
    per_page: params.get("per_page") ?? "20",
  }).toString();
}
