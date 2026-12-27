import { Navigate, type RouteObject } from "react-router-dom";
import { RequireAuth } from "../auth/RequireAuth";
import { AiAuditPage } from "./ai-audit/AiAuditPage";
import { DriveItemAccessLogDetailPage } from "./drive-item-access-logs/DriveItemAccessLogDetailPage";
import { DriveItemAccessLogsPage } from "./drive-item-access-logs/DriveItemAccessLogsPage";
import { OperationLogDetailPage } from "./operation-logs/OperationLogDetailPage";
import { OperationLogsPage } from "./operation-logs/OperationLogsPage";
import { SystemEventDetailPage } from "./system-events/SystemEventDetailPage";
import { SystemEventsPage } from "./system-events/SystemEventsPage";
import { UploadMetricsPage } from "./upload-metrics/UploadMetricsPage";
import { UploadMetricDetailPage } from "./upload-metrics/UploadMetricDetailPage";
import { AdminMonitoringPage } from "./components/AdminMonitoringPage";
import { ProviderQuotaPage } from "./settings/ProviderQuotaPage";
import { AiJobDetailPage } from "./ai-tracing/AiJobDetailPage";
import { AiJobsPage } from "./ai-tracing/AiJobsPage";
import { AiRequestDetailPage } from "./ai-tracing/AiRequestDetailPage";
import { AiRequestsPage } from "./ai-tracing/AiRequestsPage";
import { AiStatusPage } from "./ai-tracing/AiStatusPage";
import { AiUsagePoliciesPage } from "./ai-usage-policies/AiUsagePoliciesPage";
import { AdminLayout } from "./components/AdminScaffold";
import { AdminDashboardPage } from "./dashboard/AdminDashboardPage";
import { AdminDriveItemDetailPage } from "./drive-items/AdminDriveItemDetailPage";
import { AdminDriveItemsPage } from "./drive-items/AdminDriveItemsPage";
import { OrganizationReservationDetailPage } from "./organization-reservations/OrganizationReservationDetailPage";
import { OrganizationReservationNewPage } from "./organization-reservations/OrganizationReservationNewPage";
import { OrganizationReservationsPage } from "./organization-reservations/OrganizationReservationsPage";
import { OrganizationSignupLinkDetailPage } from "./organization-signup-links/OrganizationSignupLinkDetailPage";
import { OrganizationSignupLinkNewPage } from "./organization-signup-links/OrganizationSignupLinkNewPage";
import { OrganizationSignupLinksPage } from "./organization-signup-links/OrganizationSignupLinksPage";
import { AdminOrganizationDetailPage } from "./organizations/AdminOrganizationDetailPage";
import { AdminOrganizationMembersPage } from "./organizations/AdminOrganizationMembersPage";
import { AdminOrganizationEditPage } from "./organizations/AdminOrganizationEditPage";
import { AdminOrganizationInviteNewPage } from "./organizations/AdminOrganizationInviteNewPage";
import { AdminOrganizationNewPage } from "./organizations/AdminOrganizationNewPage";
import { AdminOrganizationsPage } from "./organizations/AdminOrganizationsPage";
import { AdminUserDetailPage } from "./users/AdminUserDetailPage";
import { AdminUserEditPage } from "./users/AdminUserEditPage";
import { AdminUsersPage } from "./users/AdminUsersPage";

export const systemManagementRoute: RouteObject = {
  element: <RequireAuth system />,
  children: [
    {
      element: <AdminLayout />,
      children: [
        { path: "/admin", element: <Navigate to="/system-admin" replace /> },
        { path: "/system-admin", element: <Navigate to="dashboard" replace /> },
        {
          path: "/system-admin/ai-provider-quota",
          element: <ProviderQuotaPage />,
        },
        {
          path: "/system-admin/ai-usage-policies",
          element: <AiUsagePoliciesPage />,
        },
        {
          path: "/system-admin/ai-collection-board",
          element: <Navigate to="/system-admin/ai-status" replace />,
        },
        { path: "/system-admin/ai-status", element: <AiStatusPage /> },
        { path: "/system-admin/ai-jobs", element: <AiJobsPage /> },
        { path: "/system-admin/ai-jobs/:jobId", element: <AiJobDetailPage /> },
        { path: "/system-admin/ai-requests", element: <AiRequestsPage /> },
        {
          path: "/system-admin/ai-requests/:requestKey",
          element: <AiRequestDetailPage />,
        },
        {
          path: "/system-admin/ai-gateway-settings",
          element: <Navigate to="/system-admin/ai-provider-quota" replace />,
        },
        { path: "/system-admin/monitoring", element: <AdminMonitoringPage /> },
        { path: "/system-admin/dashboard", element: <AdminDashboardPage /> },
        {
          path: "/system-admin/organizations",
          element: <AdminOrganizationsPage />,
        },
        {
          path: "/system-admin/organization-reservations",
          element: <OrganizationReservationsPage />,
        },
        {
          path: "/system-admin/organization-reservations/new",
          element: <OrganizationReservationNewPage />,
        },
        {
          path: "/system-admin/organization-reservations/:reservationId",
          element: <OrganizationReservationDetailPage />,
        },
        {
          path: "/system-admin/organization-signup-links",
          element: <OrganizationSignupLinksPage />,
        },
        {
          path: "/system-admin/organization-signup-links/new",
          element: <OrganizationSignupLinkNewPage />,
        },
        {
          path: "/system-admin/organization-signup-links/:signupLinkId",
          element: <OrganizationSignupLinkDetailPage />,
        },
        {
          path: "/system-admin/organizations/new",
          element: <AdminOrganizationNewPage />,
        },
        {
          path: "/system-admin/organizations/:organizationId/invites/new",
          element: <AdminOrganizationInviteNewPage />,
        },
        {
          path: "/system-admin/organizations/:organizationId/members",
          element: <AdminOrganizationMembersPage />,
        },
        {
          path: "/system-admin/organizations/:organizationId/edit",
          element: <AdminOrganizationEditPage />,
        },
        {
          path: "/system-admin/organizations/:organizationId",
          element: <AdminOrganizationDetailPage />,
        },
        { path: "/system-admin/users", element: <AdminUsersPage /> },
        {
          path: "/system-admin/users/:userId/edit",
          element: <AdminUserEditPage />,
        },
        { path: "/system-admin/users/:userId", element: <AdminUserDetailPage /> },
        {
          path: "/system-admin/drive-items",
          element: <AdminDriveItemsPage />,
        },
        {
          path: "/system-admin/drive-items/:driveItemId",
          element: <AdminDriveItemDetailPage />,
        },
        {
          path: "/system-admin/operation-logs",
          element: <OperationLogsPage />,
        },
        {
          path: "/system-admin/operation-logs/:operationLogId",
          element: <OperationLogDetailPage />,
        },
        {
          path: "/system-admin/file-access-logs",
          element: <DriveItemAccessLogsPage />,
        },
        {
          path: "/system-admin/file-access-logs/:driveItemAccessLogId",
          element: <DriveItemAccessLogDetailPage />,
        },
        { path: "/system-admin/system-events", element: <SystemEventsPage /> },
        { path: "/system-admin/ai-audit-logs", element: <AiAuditPage /> },
        { path: "/system-admin/upload-metrics", element: <UploadMetricsPage /> },
        {
          path: "/system-admin/upload-metrics/:uploadSessionId",
          element: <UploadMetricDetailPage />,
        },
        {
          path: "/system-admin/system-events/:systemEventId",
          element: <SystemEventDetailPage />,
        },
      ],
    },
  ],
};
