import type { RouteObject } from "react-router-dom";

import { OrganizationManagementLayout } from "./OrganizationManagementLayout";
import {
  ManagedOrganizationInfoPage,
  ManagedOrganizationsPage,
} from "./OrganizationPages";
import {
  ManagedMembersPage,
  OrganizationOperationLogsPage,
  OrganizationFileAccessLogsPage,
} from "./OrganizationRecordsPages";
import { organizationManagementHome } from "./paths";

export const organizationManagementRoute: RouteObject = {
  path: organizationManagementHome,
  element: <OrganizationManagementLayout />,
  children: [
    { index: true, element: <ManagedOrganizationsPage /> },
    {
      path: "organizations/:organizationId",
      children: [
        { index: true, element: <ManagedOrganizationInfoPage /> },
        { path: "members", element: <ManagedMembersPage /> },
        { path: "operation-logs", element: <OrganizationOperationLogsPage /> },
        { path: "file-access-logs", element: <OrganizationFileAccessLogsPage /> },
      ],
    },
  ],
};
