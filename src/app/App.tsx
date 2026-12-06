import { Navigate, RouterProvider, createBrowserRouter } from "react-router-dom";

import { QueryClientProvider } from "@tanstack/react-query";

import { createAppQueryClient } from "../api/queryClient";
import { AudioUploadPage } from "../aiMaterials/AudioUploadPage";
import { DriveItemAccessLogDetailPage } from "../admin/drive-item-access-logs/DriveItemAccessLogDetailPage";
import { DriveItemAccessLogsPage } from "../admin/drive-item-access-logs/DriveItemAccessLogsPage";
import { AiAuditPage } from "../admin/ai-audit/AiAuditPage";
import { OperationLogDetailPage } from "../admin/operation-logs/OperationLogDetailPage";
import { OperationLogsPage } from "../admin/operation-logs/OperationLogsPage";
import { SystemEventDetailPage } from "../admin/system-events/SystemEventDetailPage";
import { SystemEventsPage } from "../admin/system-events/SystemEventsPage";
import { UploadMetricsPage } from "../admin/upload-metrics/UploadMetricsPage";
import { UploadMetricDetailPage } from "../admin/upload-metrics/UploadMetricDetailPage";
import { AdminLayout } from "../admin/components/AdminScaffold";
import { AdminDashboardPage } from "../admin/dashboard/AdminDashboardPage";
import { AdminDriveItemDetailPage } from "../admin/drive-items/AdminDriveItemDetailPage";
import { AdminDriveItemsPage } from "../admin/drive-items/AdminDriveItemsPage";
import { AdminOrganizationDetailPage } from "../admin/organizations/AdminOrganizationDetailPage";
import { AdminOrganizationEditPage } from "../admin/organizations/AdminOrganizationEditPage";
import { AdminOrganizationInviteNewPage } from "../admin/organizations/AdminOrganizationInviteNewPage";
import { AdminOrganizationNewPage } from "../admin/organizations/AdminOrganizationNewPage";
import { AdminOrganizationsPage } from "../admin/organizations/AdminOrganizationsPage";
import { AdminUserDetailPage } from "../admin/users/AdminUserDetailPage";
import { AdminUserEditPage } from "../admin/users/AdminUserEditPage";
import { AdminUsersPage } from "../admin/users/AdminUsersPage";
import { AuthProvider } from "../auth/AuthProvider";
import { LoginPage } from "../auth/LoginPage";
import { RequireAuth } from "../auth/RequireAuth";
import { VerifyPage } from "../auth/VerifyPage";
import { useAuth } from "../auth/useAuth";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { ToastProvider } from "../components/ToastProvider";
import { DrivePage } from "../drive/DrivePage";
import { EmailChangeVerifyPage } from "../EmailChangeVerifyPage";
import { PublicSharePage } from "../externalShares/PublicSharePage";
import { GroupDashboardPage } from "../GroupDashboardPage";
import { JoinOrganizationPage } from "../organizationInvitations/JoinOrganizationPage";
import {
  OrganizationInvitationJoinedPage,
  OrganizationInvitationPage,
} from "../organizationInvitations/OrganizationInvitationPage";
import { PrivacyPolicyPage } from "../PrivacyPolicyPage";
import { UserSettingsPage } from "../UserSettingsPage";
import { AppLayout } from "./AppLayout";

const queryClient = createAppQueryClient();

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/privacy", element: <PrivacyPolicyPage /> },
  { path: "/auth/verify", element: <VerifyPage /> },
  { path: "/settings/email-change/verify", element: <EmailChangeVerifyPage /> },
  { path: "/share/:token", element: <PublicSharePage /> },
  {
    path: "/organization-invitations/:token",
    element: <OrganizationInvitationPage />,
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: <NavigateToDrive /> },
          { path: "/organizations/:organizationId/drive", element: <DrivePage /> },
          {
            path: "/organizations/:organizationId/ai-materials",
            element: <AudioUploadPage />,
          },
          {
            path: "/organizations/:organizationId/drive/folder/:folderId",
            element: <DrivePage />,
          },
          {
            path: "/organizations/:organizationId/trash",
            element: <DrivePage mode="trash" />,
          },
          {
            path: "/organizations/:organizationId/settings/group",
            element: <GroupDashboardPage />,
          },
          { path: "/drive", element: <DrivePage /> },
          { path: "/drive/folder/:folderId", element: <DrivePage /> },
          { path: "/trash", element: <DrivePage mode="trash" /> },
          { path: "/organizations/join", element: <JoinOrganizationPage /> },
          {
            path: "/organization-invitations/:token/joined",
            element: <OrganizationInvitationJoinedPage />,
          },
          { path: "/settings/user", element: <UserSettingsPage /> },
          { path: "/settings/group", element: <GroupDashboardPage /> },
        ],
      },
      {
        element: <RequireAuth admin />,
        children: [
          {
            element: <AdminLayout />,
            children: [
              {
                path: "/organizations/:organizationId/admin",
                element: <Navigate to="dashboard" replace />,
              },
              {
                path: "/organizations/:organizationId/admin/dashboard",
                element: <AdminDashboardPage />,
              },
              {
                path: "/organizations/:organizationId/admin/users",
                element: <AdminUsersPage />,
              },
              {
                path: "/organizations/:organizationId/admin/users/:userId/edit",
                element: <AdminUserEditPage />,
              },
              {
                path: "/organizations/:organizationId/admin/users/:userId",
                element: <AdminUserDetailPage />,
              },
              {
                path: "/organizations/:organizationId/admin/drive-items",
                element: <AdminDriveItemsPage />,
              },
              {
                path: "/organizations/:organizationId/admin/drive-items/:driveItemId",
                element: <AdminDriveItemDetailPage />,
              },
              {
                path: "/organizations/:organizationId/admin/ai-audit-logs",
                element: <AiAuditPage />,
              },
              {
                path: "/organizations/:organizationId/admin/operation-logs",
                element: <OperationLogsPage />,
              },
              {
                path: "/organizations/:organizationId/admin/operation-logs/:operationLogId",
                element: <OperationLogDetailPage />,
              },
              {
                path: "/organizations/:organizationId/admin/file-access-logs",
                element: <DriveItemAccessLogsPage />,
              },
              {
                path: "/organizations/:organizationId/admin/file-access-logs/:driveItemAccessLogId",
                element: <DriveItemAccessLogDetailPage />,
              },
              {
                path: "/organizations/:organizationId/admin/system-events",
                element: <SystemEventsPage />,
              },
              {
                path: "/organizations/:organizationId/admin/system-events/:systemEventId",
                element: <SystemEventDetailPage />,
              },
              { path: "/admin", element: <Navigate to="/system-admin" replace /> },
              { path: "/system-admin", element: <Navigate to="dashboard" replace /> },
              { path: "/system-admin/dashboard", element: <AdminDashboardPage /> },
              {
                path: "/system-admin/organizations",
                element: <AdminOrganizationsPage />,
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
              { path: "/system-admin/ai-audit-logs", element: <AiAuditPage /> },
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
      },
    ],
  },
  {
    path: "/403",
    element: <StatePage title="403" message="この画面を利用する権限がありません。" />,
  },
  { path: "*", element: <StatePage title="404" message="ページが見つかりません。" /> },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <ErrorBoundary>
            <RouterProvider router={router} />
          </ErrorBoundary>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function NavigateToDrive() {
  const auth = useAuth();
  const organizationId = auth.user?.memberships[0]?.organization.id;

  return (
    <Navigate
      to={organizationId ? `/organizations/${organizationId}/drive` : "/drive"}
      replace
    />
  );
}

function StatePage({ title, message }: { title: string; message: string }) {
  return (
    <main className="state-page">
      <h1>{title}</h1>
      <p>{message}</p>
    </main>
  );
}
