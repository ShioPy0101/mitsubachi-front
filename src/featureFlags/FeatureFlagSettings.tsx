import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { QueryState } from "../admin/components/AdminScaffold";
import { Button } from "../components/Button";
import { useToast } from "../components/ToastProvider";
import {
  adminFlagsKey,
  createFlagDefinition,
  fetchAdminFlags,
  setFlagOverride,
  updateFlagDefinition,
} from "./api";

export function FeatureFlagSettings({
  organizationId,
  organizationName,
}: {
  organizationId: number;
  organizationName: string;
}) {
  const [newKey, setNewKey] = useState("");
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: adminFlagsKey(organizationId),
    queryFn: () => fetchAdminFlags(organizationId),
  });
  const mutation = useMutation({
    mutationFn: (save: () => Promise<unknown>) => save(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-feature-flags"] }),
        queryClient.invalidateQueries({ queryKey: ["organization-feature-flags"] }),
      ]);
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });

  return (
    <section className="admin-section" aria-labelledby="feature-flags-heading">
      <h2 id="feature-flags-heading">機能フラグ</h2>
      <p>
        設定対象の組織 <strong>{organizationName}</strong>
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(() => createFlagDefinition(newKey), {
            onSuccess: () => setNewKey(""),
          });
        }}
      >
        <label className="field">
          <span>新しい全組織共通の機能キー</span>
          <input
            required
            pattern="[a-z][a-z0-9_]*"
            maxLength={64}
            value={newKey}
            onChange={(event) => setNewKey(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={mutation.isPending}>
          定義を追加
        </Button>
      </form>
      <QueryState query={query}>
        {(flags) =>
          flags.length === 0 ? (
            <p>機能フラグは未登録です。</p>
          ) : (
            <ul>
              {flags.map((flag) => (
                <li key={flag.key}>
                  <fieldset disabled={mutation.isPending}>
                    <legend>{flag.key}</legend>
                    <p>
                      この組織での適用状況{" "}
                      <strong>
                        {flag.emergency_disabled
                          ? "緊急停止中"
                          : (flag.override ?? flag.default_enabled)
                            ? "有効"
                            : "無効"}
                      </strong>
                    </p>
                    <label>
                      この組織での提供
                      <select
                        value={flag.override === null ? "" : String(flag.override)}
                        onChange={(event) => {
                          const value = event.target.value;
                          mutation.mutate(() =>
                            setFlagOverride(
                              organizationId,
                              flag.key,
                              value === "" ? null : value === "true",
                            ),
                          );
                        }}
                      >
                        <option value="">デフォルトに従う</option>
                        <option value="true">有効</option>
                        <option value="false">無効</option>
                      </select>
                    </label>
                    <details>
                      <summary>全組織に適用する設定</summary>
                      <label>
                        <input
                          type="checkbox"
                          checked={flag.default_enabled}
                          disabled={flag.key === "ai_material_management"}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            mutation.mutate(() =>
                              updateFlagDefinition(flag.key, {
                                default_enabled: checked,
                              }),
                            );
                          }}
                        />
                        全組織のデフォルトで有効
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={flag.emergency_disabled}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            mutation.mutate(() =>
                              updateFlagDefinition(flag.key, {
                                emergency_disabled: checked,
                              }),
                            );
                          }}
                        />
                        全組織で緊急停止
                      </label>
                    </details>
                  </fieldset>
                </li>
              ))}
            </ul>
          )
        }
      </QueryState>
    </section>
  );
}
