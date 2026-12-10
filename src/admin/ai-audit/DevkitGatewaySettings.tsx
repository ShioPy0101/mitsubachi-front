import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { QueryState } from "../components/AdminScaffold";

const path = "/api/v1/system_admin/ai_devkit_gateway_settings";
const key = ["system-admin", "devkit-gateway-settings"];
const schema = z.object({
  data: z.object({ request_limit: z.number().int().nonnegative() }),
});

export function DevkitGatewaySettings() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: async () => schema.parse(await apiRequest(path)).data,
  });
  const save = useMutation({
    mutationFn: async (limit: number) =>
      schema.parse(
        await apiRequest(path, { method: "PATCH", body: { request_limit: limit } }),
      ).data,
    onSuccess: (data) => {
      client.setQueryData(key, data);
      void client.invalidateQueries({ queryKey: ["ai-audit"] });
    },
  });

  return (
    <section className="admin-section">
      <h2>開発用Gatewayの上限設定</h2>
      <QueryState query={query}>
        {({ request_limit }) => (
          <form
            className="admin-form"
            key={request_limit}
            onSubmit={(event) => {
              event.preventDefault();
              const limit = new FormData(event.currentTarget).get("request_limit");
              if (typeof limit === "string" && limit !== "") save.mutate(Number(limit));
            }}
          >
            <label>
              起動後のリクエスト回数上限
              <input
                type="number"
                name="request_limit"
                min={0}
                max={2_147_483_647}
                step={1}
                required
                defaultValue={request_limit}
              />
            </label>
            <p>
              文字起こしとAI補正で共用します。0回にすると外部APIへの送信を止めます。
            </p>
            <Button type="submit" disabled={save.isPending}>
              保存
            </Button>
            {save.isSuccess && <p role="status">上限を保存しました。</p>}
            {save.isError && <p role="alert">{save.error.message}</p>}
          </form>
        )}
      </QueryState>
    </section>
  );
}
