import type { RouteObject } from "react-router-dom";

import { OrganizationManagementLayout } from "./OrganizationManagementLayout";
import { ManagedOrganizationInfoPage } from "./OrganizationPages";
import {
  ManagedMembersPage,
  OrganizationOperationLogsPage,
  OrganizationFileAccessLogsPage,
} from "./OrganizationRecordsPages";
import { OrganizationManagementRedirect } from "./OrganizationManagementRedirect";
import { organizationManagementHome } from "./paths";

export const organizationManagementRoute: RouteObject = {
  path: organizationManagementHome,
  children: [
    { index: true, element: <OrganizationManagementRedirect /> },
    {
      path: "organizations/:organizationId",
      element: <OrganizationManagementLayout />,
      children: [
        { index: true, element: <ManagedOrganizationInfoPage /> },
        { path: "members", element: <ManagedMembersPage /> },
        { path: "operation-logs", element: <OrganizationOperationLogsPage /> },
        { path: "file-access-logs", element: <OrganizationFileAccessLogsPage /> },
      ],
    },
  ],
};
