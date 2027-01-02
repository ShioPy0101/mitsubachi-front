import { useEffect } from "react";
import {
  Navigate,
  RouterProvider,
  createBrowserRouter,
  useLocation,
} from "react-router-dom";

import { QueryClientProvider } from "@tanstack/react-query";

import { BatchProcessingPage } from "../aiMaterials/batch/BatchProcessingPage";
import { createAppQueryClient } from "../api/queryClient";
import { AuthProvider } from "../auth/AuthProvider";
import { InviteSignUpPage } from "../auth/InviteSignUpPage";
import { LoginPage } from "../auth/LoginPage";
import { RequireAuth } from "../auth/RequireAuth";
import { VerifyPage } from "../auth/VerifyPage";
import { useAuth } from "../auth/useAuth";
import { DiscordCallbackPage } from "../auth/DiscordCallbackPage";
import { DiscordLinkPage } from "../auth/DiscordLinkPage";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { ToastProvider, useToast } from "../components/ToastProvider";
import { selectedOrganizationIdFor } from "../drive/organizationSelection";
import { organizationManagementRoute } from "../organizationManagement/routes";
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
import { hasUnfinishedWork } from "../hooks/useLeaveConfirmation";
import { onNotificationOpened } from "../pwa/pushNotifications";
import { UserSettingsPage } from "../UserSettingsPage";
import { ServiceStatusNotice } from "../serviceStatus/ServiceStatusNotice";
import { systemManagementRoute } from "../systemManagement/routes";
import { TagsPage } from "../tags/TagsPage";
import { AppLayout } from "./AppLayout";

const queryClient = createAppQueryClient();

const router = createBrowserRouter([
  { path: "/sign-in", element: <LoginPage key="sign-in" mode="login" /> },
  { path: "/sign-up", element: <LoginPage key="sign-up" mode="register" /> },
  { path: "/sign-up/invite", element: <InviteSignUpPage /> },
  { path: "/login", element: <LegacyLoginRoute /> },
  { path: "/privacy", element: <PrivacyPolicyPage /> },
  { path: "/auth/verify", element: <VerifyPage /> },
  { path: "/auth/discord/callback", element: <DiscordCallbackPage /> },
  { path: "/settings/discord-link", element: <DiscordLinkPage /> },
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
            path: "/organizations/:organizationId/drive/folder/:folderId",
            element: <DrivePage />,
          },
          {
            path: "/organizations/:organizationId/ai-batch",
            element: <BatchProcessingPage />,
          },
          {
            path: "/organizations/:organizationId/trash",
            element: <DrivePage mode="trash" />,
          },
          { path: "/organizations/:organizationId/tags", element: <TagsPage /> },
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
      organizationManagementRoute,
      systemManagementRoute,
    ],
  },
  {
    path: "/403",
    element: <StatePage title="403" message="この画面を利用する権限がありません。" />,
  },
  { path: "*", element: <StatePage title="404" message="ページが見つかりません。" /> },
]);

function LegacyLoginRoute() {
  const state: unknown = useLocation().state;
  return <Navigate to="/sign-in" state={state} replace />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider pinned={<ServiceStatusNotice />}>
        <NotificationNavigation />
        <AuthProvider>
          <ErrorBoundary>
            <RouterProvider router={router} />
          </ErrorBoundary>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function NotificationNavigation() {
  const toast = useToast();
  useEffect(
    () =>
      onNotificationOpened((path) => {
        if (!hasUnfinishedWork()) {
          void router.navigate(path);
          return;
        }
        // 画面を移ると、進行中のアップロードやブラウザでの処理が止まる。
        toast.show({
          tone: "info",
          message:
            "アップロードなどが進行中のため、画面を移動しませんでした。終わってから結果を確認してください。",
        });
      }),
    [toast],
  );
  return null;
}

function NavigateToDrive() {
  const auth = useAuth();
  const organizationId = selectedOrganizationIdFor("/", auth.user);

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
