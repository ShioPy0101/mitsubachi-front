import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useOutletContext } from "react-router-dom";

import { authKeys } from "../auth/api";
import { useAuth } from "../auth/useAuth";
import { Button } from "../components/Button";
import { ErrorState } from "../components/ErrorState";
import {
  AdminFrame,
  DetailList,
  PaginatedState,
} from "../components/ManagementScaffold";
import { errorMessage } from "../api/errors";
import { useToast } from "../components/ToastProvider";
import { storageDetails } from "../storage/storageUnits";
import { groupKeys } from "../groupApi";
import { adminKeys } from "../systemManagement/api";
import {
  fetchManagedOrganization,
  fetchManagedOrganizations,
  organizationManagementKeys,
  renameManagedOrganization,
} from "./api";
import { organizationManagementPath } from "./paths";
import { usePageSearch } from "./usePageSearch";

export function ManagedOrganizationsPage() {
  const { user } = useAuth();
  const page = usePageSearch();
  const query = useQuery({
    queryKey: organizationManagementKeys.organizations(user?.id ?? 0, page),
    queryFn: ({ signal }) => fetchManagedOrganizations(page, signal),
  });
  return (
    <AdminFrame title="管理対象の組織">
      <PaginatedState query={query}>
        {({ data }) => (
          <ul>
            {data.map((organization) => (
              <li key={organization.id}>
                <Link to={organizationManagementPath(organization.id)}>
                  {organization.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PaginatedState>
    </AdminFrame>
  );
}

export function ManagedOrganizationInfoPage() {
  const { organization } = useOutletContext<{
    organization: Awaited<ReturnType<typeof fetchManagedOrganization>>;
  }>();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const toast = useToast();
  const rename = useMutation({
    mutationFn: (name: string) => renameManagedOrganization(organization.id, name),
    onSuccess: async (updated) => {
      queryClient.setQueryData(
        organizationManagementKeys.organization(user?.id ?? 0, updated.id),
        updated,
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: organizationManagementKeys.viewer(user?.id ?? 0),
        }),
        queryClient.invalidateQueries({ queryKey: groupKeys.detail(updated.id) }),
        queryClient.invalidateQueries({ queryKey: authKeys.me }),
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
      ]);
      toast.show({ tone: "success", message: "組織名を変更しました。" });
    },
  });

  return (
    <AdminFrame title="組織情報">
      <DetailList
        items={[
          { label: "説明", value: organization.description },
          ...storageDetails(organization),
        ]}
      />
      <form
        className="form-stack admin-form"
        onSubmit={(event) => {
          event.preventDefault();
          const name = new FormData(event.currentTarget).get("name");
          if (typeof name !== "string") return;
          const trimmedName = name.trim();
          if (trimmedName && trimmedName !== organization.name)
            rename.mutate(trimmedName);
        }}
      >
        <label className="field">
          <span>組織名</span>
          <input
            key={organization.name}
            name="name"
            defaultValue={organization.name}
            required
          />
        </label>
        {rename.isError ? <ErrorState message={errorMessage(rename.error)} /> : null}
        <Button type="submit" loading={rename.isPending}>
          名前を保存
        </Button>
      </form>
    </AdminFrame>
  );
}
