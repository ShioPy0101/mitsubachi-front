import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FilePlus,
  FolderPlus,
  LayoutGrid,
  List,
  MoreVertical,
  Move,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Tags,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useContext,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Link,
  useNavigate,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { ApiError, type DuplicateContentFile } from "../api/errors";
import type { DriveItem } from "../api/schemas";
import { AudioRunSettingsPanel } from "../aiMaterials/AudioRunSettingsPanel";
import { AudioOrganizingProgress } from "../aiMaterials/AudioOrganizingProgress";
import { audioJobFailure } from "../aiMaterials/audioJobFailure";
import {
  audioRunDoesNothing,
  normalizeAudioRunSettings,
  useBrowserCapability,
  useStoredAudioRunSettings,
  type AudioRunSettings,
} from "../aiMaterials/audioRunSettings";
import { batchHandoffState } from "../aiMaterials/batch/batchHandoff";
import { AudioAnalysisDetails } from "../aiMaterials/AudioAnalysisDetails";
import { audioJobActive, useAudioOrganizing } from "../aiMaterials/useAudioOrganizing";
import {
  audioFileAccept,
  DRIVE_ITEM_MIME,
  isAudioItem,
  isSupportedAudioFile,
} from "../aiMaterials/audioJobs";
import { AuthContext } from "../auth/AuthContext";
import { Dropdown } from "../components/Dropdown";
import { Button } from "../components/Button";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { ErrorReportPanel } from "../components/ErrorReportPanel";
import { FileTypeIcon } from "../components/FileTypeIcon";
import { IconButton } from "../components/IconButton";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { MediaThumbnail } from "../components/MediaThumbnail";
import { Modal } from "../components/Modal";
import { useToast } from "../components/ToastProvider";
import {
  createExternalShare,
  regenerateExternalSharePassword,
  type CreateExternalShareInput,
  type ExternalShare,
} from "../externalShares/api";
import { normalizeAppError, type AppError } from "../errors/appError";
import {
  canStartOrganizing,
  canOperateAudio,
  readOnlyReason,
  useAudioPreferences,
} from "../aiMaterials/audioPreferences";
import {
  fallbackAudioLimits,
  formatAudioBytes,
  type AudioLimits,
} from "../aiMaterials/audioLimits";
import { selectedOrganizationIdFor } from "./organizationSelection";
import { useSidebarUpload } from "./sidebarUpload";
import { useOrganizationUploadPolicy } from "../organization/uploadPolicy";
import {
  bulkMove,
  bulkDelete,
  bulkDownload,
  bulkPurge,
  bulkRestore,
  bulkRestorePreview,
  checkDriveItemName,
  createDirectory,
  deleteDriveItem,
  downloadDriveItem,
  driveKeys,
  fetchDriveItem,
  fetchDriveItems,
  fetchTrash,
  purgeDriveItem,
  searchDriveItems,
  previewUrl,
  thumbnailUrl,
  renameDriveItem,
  restoreDriveItem,
  restorePreview,
  streamUrl,
  uploadFile,
  normalizeRestorePreview,
  type UploadResolutionPolicy,
  type RestoreConflictResolution,
  type RestorePreviewItem,
  type RestorePreviewRequestItem,
  type RestorePreviewResponse,
} from "./api";
import { AudioFilePreview } from "./AudioFilePreview";
import { TranscriptSearchResults } from "./TranscriptSearchResults";
import { useTranscriptSearch } from "./transcriptSearch";
import { UPLOAD_PARALLEL_LIMIT, runWithConcurrency } from "./runWithConcurrency";
import { storageUsageKey } from "../storage/storageUnits";
import { tagSearchParams } from "../tags/api";
import { TagAssignDialog } from "../tags/TagAssignDialog";
import { TagChips, type FileTag } from "../tags/TagChips";
import { TagSuggestions } from "../tags/TagSuggestions";
import { UploadObservation } from "./uploadObservation";

type DriveMode = "drive" | "trash";
const DRIVE_OPEN_DISTANCE_THRESHOLD = 5;
const FILE_LIST_INITIAL_VIEWPORT_HEIGHT = 640;
const MENU_VIEWPORT_PADDING = 8;
const MENU_OFFSET = 6;
const UPLOAD_PROGRESS_FLUSH_MS = 120;

function driveUiPath(organizationId: number | null, suffix = "") {
  return organizationId == null
    ? `/drive${suffix}`
    : `/organizations/${organizationId}/drive${suffix}`;
}

type AudioUploadRun = {
  settings: AudioRunSettings;
  destination: number | null;
};

type UploadTask = {
  id: string;
  batchId?: string;
  fileName: string;
  file: File;
  parentId: number | null;
  uploadName: string;
  loaded: number;
  total?: number;
  percent?: number;
  status:
    | "queued"
    | "uploading"
    | "processing"
    | "done"
    | "restored"
    | "conflict"
    | "failed"
    | "canceled";
  message?: string;
  error?: AppError;
  abortController?: AbortController;
  sourceTaskId?: string;
  organizeAfterUpload?: boolean;
  audioRun?: AudioUploadRun;
  // 組織を切り替えてもこの画面が残ることがあるため、保存先の組織と一緒に持つ。
  uploaded?: { organizationId: number | null; item: DriveItem };
  hiddenFromAudioProgress?: boolean;
};

type UploadBatch = {
  id: string;
  kind: "files" | "directory";
  scanCompleted: boolean;
  detectedCount: number;
  totalCount: number;
};

type UploadPanelState = "expanded" | "completed" | "dismissed";
type UploadPanelPreference = "auto" | "expanded" | "dismissed";
type NameConflictState = {
  kind: "name";
  organizeAfterUpload?: boolean;
  audioRun?: AudioUploadRun;
  taskId: string;
  file: File;
  parentId: number | null;
  uploadName: string;
  suggestedName: string;
  message: string;
  duplicateFiles: DuplicateContentFile[];
};
type ConflictState = NameConflictState;

type Breadcrumb = NonNullable<DriveItem["breadcrumbs"]>[number];
type MoveDialogState = {
  items: DriveItem[];
  destinationId: number | null;
};

export function DrivePage({ mode = "drive" }: { mode?: DriveMode }) {
  const params = useParams();
  const auth = useContext(AuthContext);
  const organizationId = params.organizationId
    ? Number(params.organizationId)
    : (selectedOrganizationIdFor("/", auth?.user ?? null) ??
      auth?.user?.organization?.id ??
      null);
  const hasOrganization = organizationId == null || Number.isFinite(organizationId);
  const folderId = params.folderId ? Number(params.folderId) : null;
  const driveOrganizationId =
    mode === "drive" && hasOrganization ? organizationId : null;
  const audioPreferencesQuery = useAudioPreferences(driveOrganizationId);
  const audioPreferences = audioPreferencesQuery.isSuccess
    ? audioPreferencesQuery.data
    : undefined;
  const uploadPolicy = useOrganizationUploadPolicy(driveOrganizationId);
  const audioOptions = audioPreferences?.audio_organizing;
  const audioLimits = audioPreferences?.limits ?? fallbackAudioLimits;
  const capability = useBrowserCapability();
  const { saved: savedAudioSettings, save: saveAudioSettings } =
    useStoredAudioRunSettings(organizationId, auth?.user?.id);
  const audioSettings = useMemo(
    () =>
      audioOptions
        ? normalizeAudioRunSettings(audioOptions, capability, savedAudioSettings)
        : undefined,
    [audioOptions, capability, savedAudioSettings],
  );
  const organizing = useAudioOrganizing(
    organizationId,
    auth?.user?.id,
    audioPreferences?.audio_organizing,
    audioLimits,
  );
  // 入口を閉じた組織でも、始めた処理の進捗と過去の結果は見られる。
  const showsOrganizing = mode === "drive" && !!audioPreferences?.audio_organizing;
  const canOrganize = showsOrganizing && canStartOrganizing(audioPreferences, "drive");
  const [searchParams, setSearchParams] = useSearchParams();
  const driveRootPath = driveUiPath(organizationId);
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const aiFileInputRef = useRef<HTMLInputElement>(null);
  const audioOnlyUploads = uploadPolicy.data?.audio_only_uploads === true;
  const startOrganizing = organizing.start;
  const organizeSelection = useCallback(
    (items: DriveItem[]) => {
      if (!audioSettings || audioRunDoesNothing(audioSettings)) return;
      startOrganizing(
        items,
        true,
        audioSettings,
        audioSettings.destination === "current" ? folderId : audioSettings.folderId,
      );
    },
    [startOrganizing, audioSettings, folderId],
  );
  const showOrganizingProgress = organizing.showProgress;
  useEffect(() => {
    if (!canOrganize || searchParams.get("audioUpload") !== "1") return;
    const next = new URLSearchParams(searchParams);
    next.delete("audioUpload");
    setSearchParams(next, { replace: true });
    aiFileInputRef.current?.click();
  }, [canOrganize, searchParams, setSearchParams]);
  const directoryInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const uploadInProgressRef = useRef(false);
  const uploadProgressPatchesRef = useRef(new Map<string, Partial<UploadTask>>());
  const uploadProgressFlushTimerRef = useRef<number | null>(null);
  const uploadObservationRef = useRef<UploadObservation | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [viewMode, setViewMode] = useState<"files" | "media">("files");
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [dialog, setDialog] = useState<
    | "folder"
    | "rename"
    | "delete"
    | "purge"
    | "preview"
    | "conflict"
    | "nameConflictBatch"
    | "restorePreview"
    | "move"
    | "externalShare"
    | "tags"
    | null
  >(null);
  const [tagItems, setTagItems] = useState<DriveItem[]>([]);
  const [activeItem, setActiveItem] = useState<DriveItem | null>(null);
  const requestedPreviewId = Number(searchParams.get("audioPreview"));
  const linkedPreview =
    mode === "drive" &&
    Number.isSafeInteger(requestedPreviewId) &&
    requestedPreviewId > 0;
  const linkedAudio = useQuery({
    queryKey: driveKeys.detail(organizationId, requestedPreviewId),
    queryFn: () => fetchDriveItem(organizationId, requestedPreviewId),
    enabled: linkedPreview,
    retry: false,
  });
  const previewItem = linkedPreview ? linkedAudio.data : activeItem;
  const previewStart = Number(searchParams.get("audioAt"));
  const previewStartMs =
    linkedPreview && Number.isSafeInteger(previewStart) && previewStart > 0
      ? previewStart
      : undefined;
  const [moveDialog, setMoveDialog] = useState<MoveDialogState | null>(null);
  const [createMenuAnchor, setCreateMenuAnchor] = useState<HTMLButtonElement | null>(
    null,
  );
  const audioSettingsId = useId();
  const { pathname } = useLocation();
  const [audioMenu, setAudioMenu] = useState<{
    pathname: string;
    anchor: HTMLElement;
    trigger: HTMLButtonElement;
  } | null>(null);
  const activeAudioMenu =
    audioMenu?.pathname === pathname && audioMenu.anchor.isConnected ? audioMenu : null;
  const [createdShare, setCreatedShare] = useState<ExternalShare | null>(null);
  const [nameValue, setNameValue] = useState("");
  const [searchInput, setSearchInput] = useState(searchParams.get("q") ?? "");
  const [isSearchComposing, setIsSearchComposing] = useState(false);
  const searchScope =
    searchParams.get("scope") === "organization" ? "organization" : "current";
  const urlQuery = searchParams.get("q") ?? "";
  const searchTerm = urlQuery.trim();
  // 戻る・進むやフォルダー移動で URL の検索語が変わったら、入力欄を URL に合わせる。合わせないと、
  // 下のデバウンスが古い入力を URL に書き戻し、履歴の操作を取り消してしまう。
  // この画面が書いた検索語（writtenQuery）が URL に届いただけのときは、その間に進んだ入力を消さない。
  const [seenQuery, setSeenQuery] = useState(urlQuery);
  const [writtenQuery, setWrittenQuery] = useState(urlQuery);
  if (urlQuery !== seenQuery) {
    setSeenQuery(urlQuery);
    if (urlQuery !== writtenQuery) {
      setWrittenQuery(urlQuery);
      setSearchInput(urlQuery);
    }
  }
  const [uploadTasks, setUploadTasks] = useState<UploadTask[]>([]);
  const [uploadBatch, setUploadBatch] = useState<UploadBatch | null>(null);
  const [uploadPanelPreference, setUploadPanelPreference] =
    useState<UploadPanelPreference>("auto");
  const [isUploading, setIsUploading] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [nameConflictSnapshots, setNameConflictSnapshots] = useState<
    NameConflictState[]
  >([]);
  const [restorePreviewState, setRestorePreviewState] =
    useState<RestorePreviewResponse | null>(null);
  const [restorePreviewIds, setRestorePreviewIds] = useState<number[]>([]);
  const [restorePreviewLoading, setRestorePreviewLoading] = useState(false);
  const [restoreSubmitting, setRestoreSubmitting] = useState(false);
  const [nameConflictMessage, setNameConflictMessage] = useState<string | null>(null);
  const [lastError, setLastError] = useState<AppError | null>(null);
  const [downloadingItemId, setDownloadingItemId] = useState<number | null>(null);
  const [draggingIds, setDraggingIds] = useState<number[]>([]);
  const [dragOverFolderId, setDragOverFolderId] = useState<number | null>(null);
  const [dragOverBreadcrumbId, setDragOverBreadcrumbId] = useState<number | null>(null);

  const listQuery = useQuery({
    queryKey:
      mode === "trash"
        ? driveKeys.trash(organizationId)
        : driveKeys.list(organizationId, folderId),
    queryFn: () =>
      mode === "trash"
        ? fetchTrash(organizationId)
        : fetchDriveItems(organizationId, folderId),
    enabled: hasOrganization,
  });
  const folderQuery = useQuery({
    queryKey: folderId
      ? driveKeys.detail(organizationId, folderId)
      : ["drive-items", organizationId, "root"],
    queryFn: () =>
      folderId ? fetchDriveItem(organizationId, folderId) : Promise.resolve(null),
    enabled: hasOrganization && mode === "drive" && folderId !== null,
  });
  // 文字起こしの検索は、結果を閲覧できるときだけ使える（サーバーも同じ条件で拒否する）。
  // 使えるか分かるまでは、URL で指定されていてもファイル名の検索に切り替えない。
  const transcriptSearchAvailable = audioPreferences?.enabled === true;
  const transcriptRequested = searchParams.get("target") === "transcript";
  const searchTargetPending = transcriptRequested && audioPreferencesQuery.isLoading;
  const transcriptMode =
    transcriptRequested && (transcriptSearchAvailable || searchTargetPending);
  const tagMode = searchParams.get("target") === "tag";
  const requestedTagId = Number(searchParams.get("tag_id"));
  const tagId =
    tagMode && Number.isSafeInteger(requestedTagId) && requestedTagId > 0
      ? requestedTagId
      : null;
  // タグそのものを指定した検索は、検索語が無くても成り立つ。
  const searching = mode === "drive" && (searchTerm.length > 0 || tagId !== null);
  const searchQuery = useInfiniteQuery({
    queryKey: [
      "drive-items",
      organizationId,
      "search",
      { folderId, searchTerm, searchScope, tagMode, tagId },
    ],
    queryFn: ({ pageParam }) =>
      searchDriveItems({
        organizationId,
        query: searchTerm,
        parentId: folderId,
        scope: searchScope,
        page: pageParam,
        tag: tagMode ? { id: tagId } : undefined,
      }),
    initialPageParam: 1,
    getNextPageParam: ({ meta }) =>
      meta.current_page < meta.total_pages ? meta.current_page + 1 : undefined,
    enabled: hasOrganization && searching && !transcriptMode,
  });
  const transcriptSearch = useTranscriptSearch({
    organizationId,
    folderId,
    scope: searchScope,
    query: searchTerm,
    enabled: mode === "drive" && transcriptMode && transcriptSearchAvailable,
  });
  const transcriptResults = transcriptSearch.data?.pages.flatMap(({ data }) => data);
  const moveDestinationQuery = useQuery({
    queryKey: moveDialog?.destinationId
      ? driveKeys.detail(organizationId, moveDialog.destinationId)
      : ["drive-items", organizationId, "move-root"],
    queryFn: () =>
      moveDialog?.destinationId
        ? fetchDriveItem(organizationId, moveDialog.destinationId)
        : Promise.resolve<DriveItem | null>(null),
    enabled: hasOrganization && dialog === "move" && Boolean(moveDialog?.destinationId),
  });
  const moveDestinationItemsQuery = useQuery({
    queryKey: [
      "drive-items",
      organizationId,
      "move-candidates",
      moveDialog?.destinationId ?? null,
    ],
    queryFn: () => fetchDriveItems(organizationId, moveDialog?.destinationId ?? null),
    enabled: hasOrganization && dialog === "move" && moveDialog !== null,
  });

  useEffect(() => {
    if (isSearchComposing) return;
    const timeout = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (searchInput.trim()) {
        next.set("q", searchInput.trim());
        next.set("scope", searchScope);
      } else {
        next.delete("q");
        if (searchScope === "organization") next.set("scope", searchScope);
        else next.delete("scope");
      }
      // 選んだタグの名前を書き換えたら、そのタグだけの検索をやめて、名前の検索に戻す。
      if (searchInput.trim() !== urlQuery.trim()) next.delete("tag_id");
      setWrittenQuery(searchInput.trim());
      setSearchParams(next, { replace: true });
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [
    isSearchComposing,
    searchInput,
    searchParams,
    searchScope,
    setSearchParams,
    urlQuery,
  ]);

  const showsTranscripts = transcriptMode && searchTerm.length > 0;
  const visibleQuery = showsTranscripts
    ? transcriptSearch
    : searching
      ? searchQuery
      : listQuery;
  // 続きのページだけの失敗は、読めている結果を残して一覧の末尾で知らせる。
  const visibleQueryFailed =
    visibleQuery.isError &&
    !(showsTranscripts && transcriptSearch.isFetchNextPageError) &&
    !(searching && searchQuery.isFetchNextPageError);
  const visibleQueryLoading =
    visibleQuery.isLoading || (showsTranscripts && searchTargetPending);
  const items = useMemo(
    () =>
      (showsTranscripts
        ? undefined
        : searching
          ? searchQuery.data?.pages.flatMap(({ data }) => data)
          : listQuery.data) ?? [],
    [listQuery.data, searchQuery.data, searching, showsTranscripts],
  );
  const visibleCount = showsTranscripts
    ? (transcriptResults?.length ?? 0)
    : items.length;
  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.includes(item.id)),
    [items, selectedIds],
  );
  const visibleItemIds = useMemo(() => items.map((item) => item.id), [items]);
  const toggleAllVisible = useCallback(() => {
    // 仮想スクロールではDOM上の行だけを見ると未描画の行が選択漏れするため、
    // 検索・絞り込み後の元データであるitems全体を現在の選択対象にする。
    setSelectedIds((current) => {
      const visibleIds = new Set(visibleItemIds);
      const allVisibleSelected =
        visibleItemIds.length > 0 && visibleItemIds.every((id) => current.includes(id));
      if (allVisibleSelected) return current.filter((id) => !visibleIds.has(id));
      return Array.from(new Set([...current, ...visibleItemIds]));
    });
  }, [visibleItemIds]);
  const breadcrumbs = useMemo<Breadcrumb[]>(
    () => folderQuery.data?.breadcrumbs ?? [{ id: null, name: "ドライブ" }],
    [folderQuery.data?.breadcrumbs],
  );
  const pageLabel = breadcrumbs.map((crumb) => crumb.name).join(" / ");
  const visibleQueryUnauthorized =
    visibleQueryFailed && isUnauthorizedError(visibleQuery.error);
  const visibleQueryError =
    visibleQueryFailed && !visibleQueryUnauthorized
      ? normalizeAppError(visibleQuery.error, {
          operation: searching ? "検索" : "一覧取得",
          page: pageLabel,
        })
      : null;
  const visibleError =
    lastError && !isUnauthorizedError(lastError) ? lastError : visibleQueryError;
  const uploadPanelState = useMemo<UploadPanelState>(() => {
    if (uploadPanelPreference === "dismissed") return "dismissed";
    if (uploadPanelPreference === "expanded") return "expanded";
    if (uploadTasks.some((task) => task.status === "conflict")) return "expanded";
    if (uploadBatch) {
      return isUploadBatchCompleted(uploadBatch, uploadTasks)
        ? "completed"
        : "expanded";
    }
    const visibleTasks = uploadTasks;
    if (
      visibleTasks.length > 0 &&
      visibleTasks.every((task) => task.status === "done" || task.status === "restored")
    ) {
      return "completed";
    }
    return "expanded";
  }, [uploadBatch, uploadPanelPreference, uploadTasks]);
  const uploadsSettled =
    !isUploading &&
    uploadBatch?.scanCompleted !== false &&
    uploadTasks.every((task) =>
      ["done", "restored", "failed", "canceled"].includes(task.status),
    );
  const batchCandidates =
    uploadsSettled && canStartOrganizing(audioPreferences, "batch")
      ? uploadTasks.flatMap(({ audioRun, uploaded }) =>
          uploaded &&
          uploaded.organizationId === organizationId &&
          !audioRun &&
          isAudioItem(uploaded.item) &&
          !organizing.startedSources.has(uploaded.item.id)
            ? [uploaded.item]
            : [],
        )
      : [];
  const invalidateCurrent = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey:
        mode === "trash"
          ? driveKeys.trash(organizationId)
          : driveKeys.list(organizationId, folderId),
    });
    // 左ナビの使用量。一覧の更新を待たせない。
    void queryClient.invalidateQueries({
      queryKey: storageUsageKey(organizationId),
    });
  }, [folderId, mode, organizationId, queryClient]);

  const captureError = useCallback(
    (
      error: unknown,
      operation: string,
      safeDetails?: Record<string, string | number | boolean | null | undefined>,
    ) => {
      const appError = normalizeAppError(error, {
        operation,
        page: pageLabel,
        safeDetails,
      });
      setLastError(appError);
      toast.show({
        tone: appError.level === "warn" ? "warn" : appError.level,
        message: appError.message,
      });
      if (appError.status === 401) void navigate("/sign-in");
      if (appError.status === 404) void invalidateCurrent();
      return appError;
    },
    [invalidateCurrent, navigate, pageLabel, toast],
  );
  const openExternalShareDialog = useCallback((sharingItems: DriveItem[]) => {
    if (sharingItems.length === 0) return;
    setSelectedIds(sharingItems.map((item) => item.id));
    setCreatedShare(null);
    setDialog("externalShare");
  }, []);
  const downloadItem = useCallback(
    async (id: number) => {
      if (downloadingItemId !== null) return;
      setDownloadingItemId(id);
      setLastError(null);
      try {
        await downloadDriveItem(organizationId, id);
      } catch (error) {
        captureError(error, "ダウンロード");
      } finally {
        setDownloadingItemId(null);
      }
    },
    [captureError, downloadingItemId, organizationId],
  );

  const openMoveDialog = useCallback((movingItems: DriveItem[]) => {
    if (movingItems.length === 0) return;
    setMoveDialog({
      items: movingItems,
      destinationId: movingItems[0]?.parent_id ?? null,
    });
    setDialog("move");
  }, []);

  const createMutation = useMutation({
    mutationFn: createDirectory,
    onMutate: () => {
      setNameConflictMessage(null);
    },
    onSuccess: async () => {
      await invalidateCurrent();
      setDialog(null);
      setNameValue("");
      setNameConflictMessage(null);
      setLastError(null);
      toast.show({ tone: "success", message: "フォルダを作成しました。" });
    },
    onError: (error) => {
      if (isNameConflict(error)) {
        const appError = normalizeAppError(error, {
          operation: "フォルダー作成",
          page: pageLabel,
          safeDetails: { itemType: "directory", itemName: nameValue },
        });
        setNameConflictMessage(appError.message);
        setLastError(null);
        setConflict(null);
        setDialog("folder");
        return;
      }
      captureError(error, "フォルダー作成", {
        itemType: "directory",
        itemName: nameValue,
      });
    },
  });
  const renameMutation = useMutation({
    mutationFn: renameDriveItem,
    onMutate: () => {
      setNameConflictMessage(null);
    },
    onSuccess: async () => {
      await invalidateCurrent();
      setDialog(null);
      setNameConflictMessage(null);
      setLastError(null);
      toast.show({ tone: "success", message: "名前を変更しました。" });
    },
    onError: (error) => {
      if (isNameConflict(error)) {
        const appError = normalizeAppError(error, {
          operation: "リネーム",
          page: pageLabel,
          safeDetails: {
            itemType: activeItem?.item_type,
            itemName: nameValue,
          },
        });
        setNameConflictMessage(appError.message);
        setLastError(null);
        setDialog("rename");
        return;
      }
      captureError(error, "リネーム", {
        itemType: activeItem?.item_type,
        itemName: nameValue,
      });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: async () =>
      selectedIds.length > 1
        ? bulkDelete(organizationId, selectedIds)
        : deleteDriveItem(organizationId, selectedIds[0]),
    onSuccess: async (response) => {
      await invalidateCurrent();
      await queryClient.invalidateQueries({
        queryKey: driveKeys.trash(organizationId),
      });
      setSelectedIds([]);
      setDialog(null);
      setLastError(null);
      toast.show({
        tone: "success",
        message: response.message ?? "一括操作が完了しました。",
      });
    },
    onError: (error) =>
      captureError(error, selectedIds.length > 1 ? "一括削除" : "削除"),
  });
  const purgeMutation = useMutation({
    mutationFn: async () => {
      if (selectedIds.length > 1) await bulkPurge(organizationId, selectedIds);
      else await purgeDriveItem(organizationId, selectedIds[0]);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: driveKeys.trash(organizationId),
      });
      await queryClient.invalidateQueries({ queryKey: driveKeys.all(organizationId) });
      setSelectedIds([]);
      setDialog(null);
      setLastError(null);
      toast.show({ tone: "success", message: "完全削除しました。" });
    },
    onError: (error) =>
      captureError(error, selectedIds.length > 1 ? "一括完全削除" : "完全削除"),
  });
  const executeRestorePreview = useCallback(
    async (preview: RestorePreviewResponse, ids: number[]) => {
      setRestoreSubmitting(true);
      try {
        if (ids.length > 1)
          await bulkRestore(organizationId, ids, preview.confirmationToken);
        else await restoreDriveItem(organizationId, ids[0], preview.confirmationToken);
        await queryClient.invalidateQueries({
          queryKey: driveKeys.trash(organizationId),
        });
        await queryClient.invalidateQueries({
          queryKey: driveKeys.all(organizationId),
        });
        setSelectedIds([]);
        setDialog(null);
        setRestorePreviewState(null);
        setRestorePreviewIds([]);
        setLastError(null);
        toast.show({ tone: "success", message: "復元しました。" });
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.code === "restore_state_changed" ||
            error.code === "restore_preview_stale")
        ) {
          const latestPreview = normalizeRestorePreview(error.rawDetails);
          setRestorePreviewState(latestPreview);
          setDialog("restorePreview");
          toast.show({
            tone: "warn",
            message: "確認後に復元先の状態が変更されました。内容を再確認してください",
          });
          return;
        }
        captureError(error, ids.length > 1 ? "一括復元" : "復元");
      } finally {
        setRestoreSubmitting(false);
      }
    },
    [captureError, organizationId, queryClient, toast],
  );

  const refreshRestorePreview = useCallback(
    async (ids: number[], items?: RestorePreviewRequestItem[]) => {
      const preview =
        ids.length > 1
          ? await bulkRestorePreview(organizationId, ids, items)
          : await restorePreview(organizationId, ids[0], items);
      setRestorePreviewState(preview);
      setRestorePreviewIds(ids);
      return preview;
    },
    [organizationId],
  );

  const openRestorePreview = useCallback(async () => {
    if (selectedIds.length === 0 || restorePreviewLoading) return;
    setRestorePreviewLoading(true);
    try {
      const ids = [...selectedIds];
      const preview = await refreshRestorePreview(ids);
      if (preview.summary.conflictCount === 0 && preview.summary.skippedCount === 0) {
        await executeRestorePreview(preview, ids);
        return;
      }
      setDialog("restorePreview");
      setLastError(null);
    } catch (error) {
      captureError(error, selectedIds.length > 1 ? "一括復元確認" : "復元確認");
    } finally {
      setRestorePreviewLoading(false);
    }
  }, [
    captureError,
    executeRestorePreview,
    refreshRestorePreview,
    restorePreviewLoading,
    selectedIds,
  ]);

  const changeRestoreResolution = useCallback(
    async (itemId: number, resolution: RestoreConflictResolution) => {
      if (!restorePreviewState || restorePreviewIds.length === 0) return;
      setRestorePreviewLoading(true);
      try {
        const items = restorePreviewPayload(restorePreviewState).map((item) =>
          item.itemId === itemId ? { ...item, resolution } : item,
        );
        await refreshRestorePreview(restorePreviewIds, items);
      } catch (error) {
        captureError(error, "復元内容確認");
      } finally {
        setRestorePreviewLoading(false);
      }
    },
    [captureError, refreshRestorePreview, restorePreviewIds, restorePreviewState],
  );

  const applyRestoreResolutionToAll = useCallback(
    async (resolution: RestoreConflictResolution) => {
      if (!restorePreviewState || restorePreviewIds.length === 0) return;
      setRestorePreviewLoading(true);
      try {
        const items = restorePreviewPayload(restorePreviewState).map((item) => ({
          ...item,
          resolution,
        }));
        await refreshRestorePreview(restorePreviewIds, items);
      } catch (error) {
        captureError(error, "復元内容確認");
      } finally {
        setRestorePreviewLoading(false);
      }
    },
    [captureError, refreshRestorePreview, restorePreviewIds, restorePreviewState],
  );
  const bulkDownloadMutation = useMutation({
    mutationFn: () => bulkDownload(organizationId, selectedIds),
    onError: (error) => captureError(error, "一括ダウンロード"),
  });
  const externalShareMutation = useMutation({
    mutationFn: (input: Omit<CreateExternalShareInput, "organizationId">) =>
      createExternalShare({ ...input, organizationId }),
    onSuccess: (share) => {
      setCreatedShare(share);
      setLastError(null);
      toast.show({ tone: "success", message: "公開リンクを作成しました。" });
    },
    onError: (error) => captureError(error, "外部公開"),
  });
  const regenerateExternalSharePasswordMutation = useMutation({
    mutationFn: (id: number) => regenerateExternalSharePassword({ id, organizationId }),
    onSuccess: (share) => {
      setCreatedShare((current) => (current ? { ...current, ...share } : share));
      setLastError(null);
      toast.show({ tone: "success", message: "パスワードを再発行しました。" });
    },
    onError: (error) => captureError(error, "パスワード再発行"),
  });
  const moveMutation = useMutation({
    mutationFn: async ({
      ids,
      parentId,
    }: {
      ids: number[];
      parentId: number | null;
      targetName: string;
      source: "drag" | "dialog";
    }) => bulkMove(organizationId, ids, parentId),
    onSuccess: async (response) => {
      await invalidateCurrent();
      await queryClient.invalidateQueries({ queryKey: driveKeys.all(organizationId) });
      if (
        typeof response.organization_id === "number" &&
        response.organization_id !== organizationId
      ) {
        await queryClient.invalidateQueries({
          queryKey: driveKeys.all(response.organization_id),
        });
      }
      setSelectedIds([]);
      setDialog(null);
      setMoveDialog(null);
      setDraggingIds([]);
      setDragOverFolderId(null);
      setDragOverBreadcrumbId(null);
      setLastError(null);
      toast.show({ tone: "success", message: "移動しました。" });
    },
    onError: (error, variables) => {
      const operation =
        variables.source === "drag"
          ? variables.ids.length > 1
            ? "一括ドラッグ移動"
            : "ドラッグ移動"
          : variables.ids.length > 1
            ? "一括移動"
            : "移動";
      return captureError(error, operation, {
        targetFolder: variables.targetName,
      });
    },
    onSettled: () => {
      setDraggingIds([]);
      setDragOverFolderId(null);
      setDragOverBreadcrumbId(null);
    },
  });

  const toggleSelected = (id: number) => {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((itemId) => itemId !== id)
        : [...current, id],
    );
  };

  const openItem = (item: DriveItem) => {
    if (mode === "trash") return;
    if (item.item_type === "directory") {
      setSelectedIds([]);
      void navigate(
        driveUiPath(item.organization_id ?? organizationId, `/folder/${item.id}`),
      );
      return;
    }
    setActiveItem(item);
    setDialog("preview");
  };

  const openTagDialog = (targets: DriveItem[]) => {
    setTagItems(targets);
    setDialog("tags");
  };

  // タグを選んだら、いまの画面のままタグ検索に切り替え、入力の待ち時間を置かずに検索する。
  // 入力欄も同時に合わせる。残っている入力が後から URL に書き戻され、選んだタグを消してしまうため。
  const searchByTag = (tag: Pick<FileTag, "id" | "name">) => {
    setDialog(null);
    setSearchInput(tag.name);
    setWrittenQuery(tag.name);
    void navigate({
      pathname: mode === "trash" ? driveRootPath : pathname,
      search: `?${tagSearchParams(tag)}`,
    });
  };

  // 検索条件（q・scope・target）を URL に残したままプレビューを重ねる。閉じるとこの 2 つだけを消す。
  const openAudioResult = (item: DriveItem, startMs?: number) => {
    const next = new URLSearchParams(searchParams);
    next.set("audioPreview", String(item.id));
    if (startMs === undefined) next.delete("audioAt");
    else next.set("audioAt", String(startMs));
    setSearchParams(next);
  };

  const updateUploadTask = useCallback((id: string, patch: Partial<UploadTask>) => {
    setUploadTasks((current) =>
      current.map((task) => (task.id === id ? { ...task, ...patch } : task)),
    );
  }, []);

  const flushUploadProgress = useCallback(() => {
    if (uploadProgressFlushTimerRef.current !== null) {
      window.clearTimeout(uploadProgressFlushTimerRef.current);
      uploadProgressFlushTimerRef.current = null;
    }
    const patches = uploadProgressPatchesRef.current;
    if (patches.size === 0) return;
    uploadProgressPatchesRef.current = new Map();
    setUploadTasks((current) =>
      current.map((task) => {
        const patch = patches.get(task.id);
        return patch ? { ...task, ...patch } : task;
      }),
    );
  }, []);

  const scheduleUploadProgress = useCallback(
    (id: string, patch: Partial<UploadTask>) => {
      uploadProgressPatchesRef.current.set(id, {
        ...uploadProgressPatchesRef.current.get(id),
        ...patch,
      });
      if (uploadProgressFlushTimerRef.current !== null) return;
      uploadProgressFlushTimerRef.current = window.setTimeout(
        flushUploadProgress,
        UPLOAD_PROGRESS_FLUSH_MS,
      );
    },
    [flushUploadProgress],
  );

  useEffect(
    () => () => {
      if (uploadProgressFlushTimerRef.current !== null) {
        window.clearTimeout(uploadProgressFlushTimerRef.current);
      }
    },
    [],
  );

  const startUploadBatch = useCallback(
    (kind: UploadBatch["kind"], scanCompleted: boolean, detectedCount = 0) => {
      const batchId = createUploadOperationId(`upload-${kind}`);
      setUploadPanelPreference("auto");
      setUploadBatch({
        id: batchId,
        kind,
        scanCompleted,
        detectedCount,
        totalCount: scanCompleted ? detectedCount : 0,
      });
      return batchId;
    },
    [],
  );

  const buildUploadTask = useCallback(
    (
      file: File,
      parentId: number | null,
      batchId: string,
      nameOverride?: string,
    ): UploadTask => {
      const uploadName = nameOverride ?? file.name.replace(/\.[^.]+$/, "");
      return {
        // 同名ファイルは複数同時投入できるため、キューの同一性はファイル名ではなくIDで持つ。
        id: createUploadOperationId("upload-task"),
        batchId,
        fileName: file.name,
        file,
        parentId,
        uploadName,
        loaded: 0,
        total: file.size,
        percent: 0,
        status: "queued",
      };
    },
    [],
  );

  const updateUploadBatch = useCallback((patch: Partial<UploadBatch>) => {
    setUploadBatch((current) => (current ? { ...current, ...patch } : current));
  }, []);

  const uploadSingleFile = useCallback(
    async (
      file: File,
      parentId: number | null,
      nameOverride?: string,
      options: {
        nameConflictAction?: "auto_rename";
        uploadPolicy?: UploadResolutionPolicy;
        operationId?: string;
        suppressNameConflictDialog?: boolean;
        onConflict?: (conflict: ConflictState) => void;
        taskId?: string;
        sourceTaskId?: string;
        batchId?: string;
        organizeAfterUpload?: boolean;
        audioRun?: AudioUploadRun;
      } = {},
    ) => {
      const taskId = options.taskId ?? `${Date.now()}-${Math.random()}`;
      const abortController = new AbortController();
      const uploadName = nameOverride ?? file.name.replace(/\.[^.]+$/, "");
      setUploadPanelPreference("auto");
      setUploadTasks((current) => {
        if (options.taskId) {
          return current.map((task) =>
            task.id === options.taskId
              ? {
                  ...task,
                  batchId: options.batchId ?? task.batchId,
                  file,
                  parentId,
                  uploadName,
                  loaded: 0,
                  total: file.size,
                  percent: 0,
                  status: "uploading",
                  hiddenFromAudioProgress: false,
                  message: undefined,
                  error: undefined,
                  abortController,
                  organizeAfterUpload: options.organizeAfterUpload,
                  audioRun: options.audioRun,
                }
              : task,
          );
        }
        return [
          ...current,
          {
            id: taskId,
            batchId: options.batchId,
            fileName: file.name,
            file,
            parentId,
            uploadName,
            loaded: 0,
            total: file.size,
            percent: 0,
            status: "uploading",
            abortController,
            sourceTaskId: options.sourceTaskId,
            organizeAfterUpload: options.organizeAfterUpload,
            audioRun: options.audioRun,
          },
        ];
      });

      try {
        if (
          (options.organizeAfterUpload || audioOnlyUploads) &&
          !isSupportedAudioFile(file)
        ) {
          throw new ApiError(
            415,
            "MP3・WAV・FLACの音声ファイルを指定してください。",
            [],
            "unsupported_audio",
          );
        }
        const extension = file.name.includes(".")
          ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase()
          : undefined;
        const nameCheck = await checkDriveItemName({
          organizationId,
          name: uploadName,
          itemType: "file",
          parentId,
          extension,
        });
        if (!nameCheck.available) {
          throw new ApiError(
            409,
            "同じ名前のファイルが存在します。",
            [],
            "duplicate_name",
            "/api/v1/drive_items/check_name",
            "name",
            nameCheck.filename,
            undefined,
            {
              suggested_name: nameCheck.conflict?.suggested_name ?? uploadName,
              suggested_filename:
                nameCheck.conflict?.suggested_filename ?? nameCheck.filename,
            },
          );
        }
        uploadObservationRef.current?.begin(file, Boolean(options.sourceTaskId));
        const uploaded = await uploadFile({
          organizationId,
          organizeAfterUpload: options.organizeAfterUpload,
          file,
          name: uploadName,
          parentId,
          nameConflictAction: options.nameConflictAction,
          uploadPolicy: options.uploadPolicy,
          operationId: options.operationId,
          signal: abortController.signal,
          uploadSessionId: uploadObservationRef.current?.uploadSessionId,
          clientUploadId: taskId,
          onRequestId: (requestId) =>
            uploadObservationRef.current?.recordRequestId(requestId),
          onProgress: (progress) => {
            uploadObservationRef.current?.progress(file);
            scheduleUploadProgress(taskId, progress);
          },
        });
        uploadObservationRef.current?.finish(file, 201);
        flushUploadProgress();
        updateUploadTask(taskId, { status: "processing", percent: 100 });
        updateUploadTask(taskId, {
          status: "done",
          message: "完了",
          uploaded: { organizationId, item: uploaded },
        });
        if (options.audioRun)
          startOrganizing(
            [uploaded],
            false,
            options.audioRun.settings,
            options.audioRun.destination,
          );
        return "done";
      } catch (error) {
        uploadObservationRef.current?.finish(
          file,
          error instanceof ApiError ? error.status : 0,
          error instanceof DOMException && error.name === "AbortError"
            ? "cancelled"
            : error instanceof ApiError
              ? error.code
              : "network_error",
        );
        flushUploadProgress();
        if (error instanceof DOMException && error.name === "AbortError") {
          updateUploadTask(taskId, {
            status: "canceled",
            message: "キャンセルしました",
          });
          return "failed";
        }
        const appError = normalizeAppError(error, {
          operation: "ファイルアップロード",
          page: pageLabel,
          safeDetails: { itemType: "file", itemName: file.name },
        });
        if (isNameConflict(error)) {
          const suggestedName = suggestedUploadName(error, file, items, parentId);
          const nameConflict: NameConflictState = {
            kind: "name",
            organizeAfterUpload: options.organizeAfterUpload,
            audioRun: options.audioRun,
            taskId,
            file,
            parentId,
            uploadName,
            suggestedName,
            message: appError.message,
            duplicateFiles: error instanceof ApiError ? error.duplicateFiles : [],
          };
          options.onConflict?.(nameConflict);
          if (!options.suppressNameConflictDialog) {
            setConflict(nameConflict);
            setNameValue(suggestedName);
            setDialog("conflict");
          }
          setLastError(null);
          updateUploadTask(taskId, {
            status: "conflict",
            message: appError.message,
            error: appError,
          });
          return "conflict";
        }
        setLastError(appError);
        updateUploadTask(taskId, {
          status: "failed",
          message: appError.message,
          error: appError,
        });
        return "failed";
      }
    },
    [
      audioOnlyUploads,
      startOrganizing,
      flushUploadProgress,
      items,
      organizationId,
      pageLabel,
      scheduleUploadProgress,
      updateUploadTask,
    ],
  );

  const uploadFiles = useCallback(
    async (files: File[], existingBatchId?: string, organizeAfterUpload = false) => {
      if (mode !== "drive" || files.length === 0) return;
      if (audioSettings && audioRunDoesNothing(audioSettings))
        organizeAfterUpload = false;
      if (organizeAfterUpload && files.length > audioLimits.max_sources) {
        toast.show({
          tone: "info",
          message: `一度に整理できる音声は ${audioLimits.max_sources} 件までです。`,
        });
        return;
      }
      if (
        organizeAfterUpload &&
        files.some((file) => file.size > audioLimits.max_source_bytes)
      ) {
        toast.show({
          tone: "info",
          message: `AI素材整理に使える音声は1ファイル${formatAudioBytes(audioLimits.max_source_bytes)}までです。`,
        });
        return;
      }

      if (uploadInProgressRef.current) {
        toast.show({
          tone: "info",
          message: "アップロード中です。完了してから再度実行してください。",
        });
        return;
      }

      const batchId = existingBatchId ?? startUploadBatch("files", true, files.length);
      const audioRun =
        organizeAfterUpload && audioSettings
          ? {
              settings: audioSettings,
              destination:
                audioSettings.destination === "current"
                  ? folderId
                  : audioSettings.folderId,
            }
          : undefined;
      if (audioRun) showOrganizingProgress();
      if (existingBatchId) {
        updateUploadBatch({
          scanCompleted: true,
          detectedCount: files.length,
          totalCount: files.length,
        });
      }
      const queuedTasks = files.map((file) => ({
        ...buildUploadTask(file, folderId, batchId),
        audioRun,
        organizeAfterUpload,
      }));
      setUploadTasks((current) => [...current, ...queuedTasks]);
      uploadInProgressRef.current = true;
      setIsUploading(true);
      const observation = new UploadObservation(
        files,
        UPLOAD_PARALLEL_LIMIT,
        files.length === 1 ? "single" : "multiple",
        organizationId,
      );
      uploadObservationRef.current = observation;
      void observation.start();
      let succeeded = 0;
      let conflicted = 0;

      try {
        await runWithConcurrency(queuedTasks, UPLOAD_PARALLEL_LIMIT, async (task) => {
          const result = await uploadSingleFile(
            task.file,
            task.parentId,
            task.uploadName,
            {
              taskId: task.id,
              organizeAfterUpload,
              audioRun,
              batchId,
            },
          );
          if (result === "done") succeeded += 1;
          if (result === "conflict") conflicted += 1;
        });

        if (succeeded > 0) {
          await invalidateCurrent();
          for (const file of files) observation.reflected(file);
        }

        toast.show({
          tone:
            succeeded === files.length
              ? "success"
              : succeeded > 0 || conflicted > 0
                ? "info"
                : "danger",
          message:
            succeeded === files.length
              ? `${succeeded}件アップロードしました。`
              : succeeded > 0
                ? `${succeeded}件アップロードしました。${files.length - succeeded}件失敗しました。`
                : conflicted > 0
                  ? "同名のファイルがあります。名前を確認してください。"
                  : "アップロードに失敗しました。",
        });
      } finally {
        if (conflicted === 0) {
          void observation.complete(
            succeeded === files.length
              ? "completed"
              : succeeded > 0
                ? "completed_with_errors"
                : "failed",
          );
          uploadObservationRef.current = null;
        }
        uploadInProgressRef.current = false;
        setIsUploading(false);
      }
    },
    [
      audioLimits,
      audioSettings,
      buildUploadTask,
      folderId,
      invalidateCurrent,
      mode,
      showOrganizingProgress,
      startUploadBatch,
      toast,
      updateUploadBatch,
      uploadSingleFile,
      organizationId,
    ],
  );

  const { sidebarUpload, takeSidebarUpload } = useSidebarUpload();
  useEffect(() => {
    if (
      mode !== "drive" ||
      sidebarUpload?.organizationId !== organizationId ||
      sidebarUpload.folderId !== folderId ||
      !takeSidebarUpload?.(sidebarUpload)
    )
      return;
    // 受け取りの描画と、アップロードの開始に伴う状態の更新を分ける。
    queueMicrotask(() => void uploadFiles(sidebarUpload.files));
  }, [folderId, mode, organizationId, sidebarUpload, takeSidebarUpload, uploadFiles]);

  const cancelUploadConflict = useCallback(
    (currentConflict: ConflictState) => {
      updateUploadTask(currentConflict.taskId, {
        status: "canceled",
        message: "キャンセルしました",
        abortController: undefined,
      });
      setDialog(null);
      setConflict(null);
      toast.show({
        tone: "info",
        message: `「${currentConflict.file.name}」のアップロードをキャンセルしました`,
      });
    },
    [toast, updateUploadTask],
  );

  const dismissNameConflictSnapshot = useCallback((taskId: string) => {
    let shouldClose = false;
    setNameConflictSnapshots((current) => {
      const next = current.filter((snapshot) => snapshot.taskId !== taskId);
      shouldClose = next.length === 0;
      return next;
    });
    if (shouldClose) setDialog(null);
  }, []);

  const skipNameConflictSnapshot = useCallback(
    (snapshot: NameConflictState) => {
      updateUploadTask(snapshot.taskId, {
        status: "canceled",
        message: "名前が重複しているため除外しました",
        abortController: undefined,
      });
      dismissNameConflictSnapshot(snapshot.taskId);
    },
    [dismissNameConflictSnapshot, updateUploadTask],
  );

  const autoRenameNameConflictSnapshot = useCallback(
    async (snapshot: NameConflictState) => {
      const result = await uploadSingleFile(
        snapshot.file,
        snapshot.parentId,
        snapshot.suggestedName,
        {
          taskId: snapshot.taskId,
          organizeAfterUpload: snapshot.organizeAfterUpload,
          audioRun: snapshot.audioRun,
          suppressNameConflictDialog: true,
        },
      );
      if (result === "done") {
        dismissNameConflictSnapshot(snapshot.taskId);
        await invalidateCurrent();
      }
    },
    [dismissNameConflictSnapshot, invalidateCurrent, uploadSingleFile],
  );

  const ensureDirectoryPath = useCallback(
    async (segments: string[]) => {
      let parentId = folderId;
      for (const segment of segments) {
        const siblings = await fetchDriveItems(organizationId, parentId);
        const existing = siblings.find(
          (item) => item.item_type === "directory" && item.name === segment,
        );
        if (existing) {
          parentId = existing.id;
          continue;
        }
        const created = await createDirectory({
          organizationId,
          name: segment,
          parentId,
          uploadSessionId: uploadObservationRef.current?.uploadSessionId,
          clientUploadId: createUploadOperationId("directory-create"),
        });
        parentId = created.id;
      }
      return parentId;
    },
    [folderId, organizationId],
  );

  const uploadDirectory = useCallback(
    async (files: File[], existingBatchId?: string) => {
      const safeFiles = files.filter((file) => safeRelativePath(file));
      if (safeFiles.length !== files.length) {
        toast.show({
          tone: "danger",
          message: "安全でないパスを含むファイルは除外しました。",
        });
      }
      if (safeFiles.length === 0) return;
      if (uploadInProgressRef.current) {
        toast.show({
          tone: "info",
          message: "アップロード中です。完了してから再度実行してください。",
        });
        return;
      }

      const batchId =
        existingBatchId ?? startUploadBatch("directory", true, safeFiles.length);
      updateUploadBatch({
        scanCompleted: true,
        detectedCount: safeFiles.length,
        totalCount: safeFiles.length,
      });
      uploadInProgressRef.current = true;
      setIsUploading(true);
      const observation = new UploadObservation(
        safeFiles,
        UPLOAD_PARALLEL_LIMIT,
        "folder",
        organizationId,
      );
      uploadObservationRef.current = observation;
      void observation.start();
      let succeeded = 0;
      let conflicted = 0;
      const directoryParentCache = new Map<string, Promise<number | null>>();
      const resolveDirectoryParent = (segments: string[]) => {
        const key = segments.join("/");
        const cached = directoryParentCache.get(key);
        if (cached) return cached;
        const promise = ensureDirectoryPath(segments);
        directoryParentCache.set(key, promise);
        return promise;
      };
      try {
        const queuedTasks = await Promise.all(
          safeFiles.map(async (file) => {
            const segments = relativePathSegments(file);
            const fileParentId = await resolveDirectoryParent(segments.slice(0, -1));
            return buildUploadTask(file, fileParentId, batchId);
          }),
        );
        setUploadTasks((current) => [...current, ...queuedTasks]);
        await runWithConcurrency(queuedTasks, UPLOAD_PARALLEL_LIMIT, async (task) => {
          const result = await uploadSingleFile(
            task.file,
            task.parentId,
            task.uploadName,
            {
              taskId: task.id,
              batchId,
            },
          );
          if (result === "done") succeeded += 1;
          if (result === "conflict") conflicted += 1;
        });
        if (succeeded > 0) {
          await invalidateCurrent();
          for (const file of safeFiles) observation.reflected(file);
        }
        toast.show({
          tone:
            succeeded === safeFiles.length
              ? "success"
              : succeeded > 0 || conflicted > 0
                ? "info"
                : "danger",
          message:
            conflicted > 0 && succeeded === 0
              ? "同名のファイルがあります。名前を確認してください。"
              : `${succeeded} / ${safeFiles.length} 件アップロードしました。`,
        });
      } finally {
        if (conflicted === 0) {
          void observation.complete(
            succeeded === safeFiles.length
              ? "completed"
              : succeeded > 0
                ? "completed_with_errors"
                : "failed",
          );
          uploadObservationRef.current = null;
        }
        uploadInProgressRef.current = false;
        setIsUploading(false);
      }
    },
    [
      buildUploadTask,
      ensureDirectoryPath,
      invalidateCurrent,
      startUploadBatch,
      toast,
      updateUploadBatch,
      uploadSingleFile,
      organizationId,
    ],
  );

  const handleUpload = (files: FileList | null) => {
    if (!files?.length) return;
    void uploadFiles(Array.from(files));
  };

  const handleDirectoryUpload = (files: FileList | null) => {
    if (!files?.length) return;
    void uploadDirectory(Array.from(files));
  };

  const handleDragEnter = (event: React.DragEvent<HTMLElement>) => {
    if (mode !== "drive" || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragOver = (event: React.DragEvent<HTMLElement>) => {
    if (mode !== "drive" || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = uploadInProgressRef.current ? "none" : "copy";
  };

  const handleDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (mode !== "drive" || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingFiles(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    if (mode !== "drive" || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);

    if (uploadInProgressRef.current) {
      toast.show({
        tone: "info",
        message: "アップロード中です。完了してから再度実行してください。",
      });
      return;
    }

    const directoryDrop = hasDirectoryEntry(event.dataTransfer);
    const batchId = directoryDrop ? startUploadBatch("directory", false, 0) : undefined;
    let detectedDuringScan = 0;
    let scanFlushTimer: number | null = null;
    const flushDetectedCount = () => {
      if (scanFlushTimer !== null) {
        window.clearTimeout(scanFlushTimer);
        scanFlushTimer = null;
      }
      updateUploadBatch({ detectedCount: detectedDuringScan });
    };
    const scheduleDetectedCount = (count: number) => {
      detectedDuringScan = count;
      if (scanFlushTimer !== null) return;
      scanFlushTimer = window.setTimeout(flushDetectedCount, UPLOAD_PROGRESS_FLUSH_MS);
    };

    void filesFromDataTransfer(event.dataTransfer, {
      onFileDetected: directoryDrop ? scheduleDetectedCount : undefined,
    }).then((files) => {
      if (directoryDrop) flushDetectedCount();
      if (files.length === 0) {
        if (batchId) setUploadBatch(null);
        toast.show({
          tone: "info",
          message: "アップロードできるファイルがありません。",
        });
        return;
      }

      if (
        files.some(
          (file) => (file as File & { webkitRelativePath?: string }).webkitRelativePath,
        )
      ) {
        void uploadDirectory(files, batchId);
      } else {
        void uploadFiles(files, batchId);
      }
    });
  };

  const moveDraggedItems = useCallback(
    (itemIds: number[], targetParentId: number | null, targetName: string) => {
      if (itemIds.length === 0 || moveMutation.isPending) return;
      const movingItems = items.filter((item) => itemIds.includes(item.id));
      if (movingItems.every((item) => (item.parent_id ?? null) === targetParentId)) {
        const appError = normalizeAppError(new Error("同じ場所へは移動できません。"), {
          operation: itemIds.length > 1 ? "一括移動" : "移動",
          page: pageLabel,
          safeDetails: { targetFolder: targetName },
        });
        setLastError(appError);
        return;
      }
      moveMutation.mutate({
        ids: itemIds,
        parentId: targetParentId,
        targetName,
        source: "drag",
      });
    },
    [items, moveMutation, pageLabel],
  );

  const moveItems = useCallback(
    (movingItems: DriveItem[], targetParentId: number | null, targetName: string) => {
      if (movingItems.length === 0 || moveMutation.isPending) return;
      if (movingItems.every((item) => (item.parent_id ?? null) === targetParentId)) {
        const appError = normalizeAppError(new Error("同じ場所へは移動できません。"), {
          operation: movingItems.length > 1 ? "一括移動" : "移動",
          page: pageLabel,
          safeDetails: { targetFolder: targetName },
        });
        setLastError(appError);
        return;
      }
      moveMutation.mutate({
        ids: movingItems.map((item) => item.id),
        parentId: targetParentId,
        targetName,
        source: "dialog",
      });
    },
    [moveMutation, pageLabel],
  );

  const startItemDrag = useCallback(
    (event: React.DragEvent, item: DriveItem) => {
      if (mode === "trash") return;
      if (isNoDragTarget(event.target)) {
        event.preventDefault();
        return;
      }
      const ids = selectedIds.includes(item.id) ? selectedIds : [item.id];
      setDraggingIds(ids);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(DRIVE_ITEM_MIME, JSON.stringify({ itemIds: ids }));
      event.dataTransfer.setData("text/plain", `${ids.length}件を移動`);
    },
    [mode, selectedIds],
  );

  const endItemDrag = useCallback(() => {
    setDraggingIds([]);
    setDragOverFolderId(null);
    setDragOverBreadcrumbId(null);
  }, []);

  useEffect(() => {
    const preventFileOpen = (event: DragEvent) => {
      if (!event.dataTransfer || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
    };

    window.addEventListener("dragover", preventFileOpen);
    window.addEventListener("drop", preventFileOpen);
    return () => {
      window.removeEventListener("dragover", preventFileOpen);
      window.removeEventListener("drop", preventFileOpen);
    };
  }, []);

  const driveContent = (
    <section
      className={`drive-page ${isDraggingFiles ? "drag-active" : ""} ${
        selectedIds.length > 0 ? "has-selection" : ""
      }`.trim()}
      aria-busy={visibleQuery.isFetching || isUploading}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {mode === "drive" && isDraggingFiles ? (
        <div className="drop-overlay" role="status" aria-live="polite">
          <FilePlus size={20} aria-hidden="true" />
          <span>ここにファイルをドロップしてアップロード</span>
        </div>
      ) : null}
      <div className="page-header">
        <nav className="breadcrumbs" aria-label="パンくず">
          {breadcrumbs.map((crumb, index) => {
            const current = index === breadcrumbs.length - 1;
            const to =
              crumb.id === null
                ? driveRootPath
                : driveUiPath(organizationId, `/folder/${crumb.id}`);
            return (
              <span
                key={crumb.id ?? "root"}
                className={`breadcrumb-item ${dragOverBreadcrumbId === crumb.id ? "drop-target" : ""}`.trim()}
                onDragOver={(event) => {
                  if (draggingIds.length === 0 || current) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDragOverBreadcrumbId(crumb.id);
                }}
                onDragLeave={() => setDragOverBreadcrumbId(null)}
                onDrop={(event) => {
                  if (draggingIds.length === 0 || current) return;
                  const payload = dragMovePayload(event.dataTransfer);
                  if (!payload) return;
                  event.preventDefault();
                  moveDraggedItems(payload.itemIds, crumb.id, crumb.name);
                }}
              >
                {index > 0 ? <span aria-hidden="true">/</span> : null}
                {current ? (
                  <span aria-current="page">{crumb.name}</span>
                ) : (
                  <Link to={to}>{crumb.name}</Link>
                )}
              </span>
            );
          })}
        </nav>
        {draggingIds.length > 0 ? (
          <p className="drag-status" role="status">
            {draggingIds.length}件を移動中
          </p>
        ) : null}
        <h1>{mode === "trash" ? "ゴミ箱" : (folderQuery.data?.name ?? "ドライブ")}</h1>
      </div>
      {mode === "drive" ? (
        <form
          className="drive-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const next = new URLSearchParams(searchParams);
            if (searchInput.trim()) next.set("q", searchInput.trim());
            else next.delete("q");
            next.set("scope", searchScope);
            if (searchInput.trim() !== searchTerm) next.delete("tag_id");
            setWrittenQuery(searchInput.trim());
            setSearchParams(next);
          }}
        >
          <label className="field drive-search-field">
            <span>
              {transcriptMode
                ? "文字起こしを検索"
                : tagMode
                  ? "タグを検索"
                  : "ファイル・フォルダーを検索"}
            </span>
            <div className="search-input">
              <Search size={16} aria-hidden="true" />
              <input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                onCompositionStart={() => setIsSearchComposing(true)}
                onCompositionEnd={(event) => {
                  setIsSearchComposing(false);
                  setSearchInput(event.currentTarget.value);
                }}
                placeholder={
                  transcriptMode
                    ? "文字起こしに含まれる言葉"
                    : tagMode
                      ? "タグ名"
                      : "ファイル名、拡張子、作成者名"
                }
              />
              {searchInput ? (
                <IconButton label="検索を解除" onClick={() => setSearchInput("")}>
                  <X size={16} aria-hidden="true" />
                </IconButton>
              ) : null}
            </div>
          </label>
          <label className="field scope-field">
            <span>検索対象</span>
            <select
              value={transcriptMode ? "transcript" : tagMode ? "tag" : "files"}
              onChange={(event) => {
                const next = new URLSearchParams(searchParams);
                if (event.target.value === "files") next.delete("target");
                else next.set("target", event.target.value);
                next.delete("tag_id");
                setSearchParams(next);
              }}
            >
              <option value="files">ファイル・フォルダー</option>
              <option value="tag">タグ</option>
              {/* 利用可否を確かめている間も、URL で指定された検索対象を選択肢から落とさない。 */}
              {transcriptSearchAvailable || transcriptMode ? (
                <option value="transcript">文字起こし</option>
              ) : null}
            </select>
          </label>
          <label className="field scope-field">
            <span>検索範囲</span>
            <select
              value={searchScope}
              onChange={(event) => {
                const next = new URLSearchParams(searchParams);
                next.set("scope", event.target.value);
                setSearchParams(next);
              }}
            >
              <option value="current">現在のフォルダー</option>
              <option value="organization">グループ全体</option>
            </select>
          </label>
          <p className="search-status" role="status" aria-live="polite">
            {searching
              ? showsTranscripts
                ? visibleQueryLoading
                  ? "検索しています"
                  : `${transcriptSearch.data?.pages[0]?.meta.total_count ?? 0}件のファイルで見つかりました`
                : searchQuery.isFetching && !searchQuery.isFetchingNextPage
                  ? "検索しています"
                  : `${searchQuery.data?.pages[0]?.meta.total_count ?? items.length}件見つかりました`
              : "現在のフォルダーを表示中"}
          </p>
          {tagMode && tagId === null && organizationId !== null ? (
            <TagSuggestions
              organizationId={organizationId}
              query={searchTerm}
              onSelect={searchByTag}
            />
          ) : null}
        </form>
      ) : null}
      <div className="toolbar drive-toolbar">
        <div
          className="drive-toolbar-primary"
          role="group"
          aria-label="ファイル一覧の操作"
        >
          {mode === "drive" ? (
            <div className="create-menu-wrap">
              <Button
                type="button"
                aria-label="新規作成メニューを開く"
                aria-haspopup="menu"
                aria-expanded={createMenuAnchor !== null}
                onClick={(event) => {
                  const anchor = event.currentTarget;
                  setAudioMenu(null);
                  setCreateMenuAnchor((current) => (current ? null : anchor));
                }}
              >
                <FilePlus size={16} aria-hidden="true" />
                新規作成
              </Button>
              {createMenuAnchor ? (
                <CreateMenu
                  anchor={createMenuAnchor}
                  uploading={isUploading}
                  onClose={() => setCreateMenuAnchor(null)}
                  onCreateFolder={() => {
                    setCreateMenuAnchor(null);
                    setDialog("folder");
                  }}
                  onUploadFiles={() => {
                    setCreateMenuAnchor(null);
                    fileInputRef.current?.click();
                  }}
                  onUploadDirectory={() => {
                    setCreateMenuAnchor(null);
                    directoryInputRef.current?.click();
                  }}
                />
              ) : null}
            </div>
          ) : null}
          {canOrganize && organizationId !== null && audioOptions && audioSettings && (
            <>
              <div className="audio-upload-split">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isUploading}
                  onClick={() => {
                    setAudioMenu(null);
                    aiFileInputRef.current?.click();
                  }}
                >
                  <Sparkles size={16} aria-hidden="true" />
                  <span>AI素材アップロード</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  aria-label="AI素材整理の設定"
                  className="audio-upload-chevron"
                  aria-expanded={!!activeAudioMenu}
                  aria-controls={activeAudioMenu ? audioSettingsId : undefined}
                  onClick={(event) => {
                    const trigger = event.currentTarget;
                    const anchor = trigger.parentElement;
                    setCreateMenuAnchor(null);
                    if (anchor)
                      setAudioMenu(
                        activeAudioMenu ? null : { pathname, anchor, trigger },
                      );
                  }}
                >
                  <ChevronDown size={16} aria-hidden="true" />
                </Button>
              </div>
              {activeAudioMenu && (
                <Dropdown
                  id={audioSettingsId}
                  anchor={activeAudioMenu.anchor}
                  trigger={activeAudioMenu.trigger}
                  className="audio-settings-dropdown"
                  role="group"
                  aria-label="AI素材整理の設定"
                  onClose={() => setAudioMenu(null)}
                >
                  <AudioRunSettingsPanel
                    options={audioOptions}
                    settings={audioSettings}
                    onChange={(settings) =>
                      saveAudioSettings(
                        normalizeAudioRunSettings(audioOptions, capability, settings),
                      )
                    }
                  />
                </Dropdown>
              )}
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={() => void listQuery.refetch()}
          >
            <RefreshCw size={16} aria-hidden="true" />
            更新
          </Button>
        </div>
        {mode === "drive" ? (
          <div className="view-mode-switch" role="group" aria-label="表示形式">
            <Button
              type="button"
              variant="ghost"
              aria-pressed={viewMode === "files"}
              onClick={() => setViewMode("files")}
            >
              <List size={16} aria-hidden="true" />
              ファイル
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-pressed={viewMode === "media"}
              onClick={() => setViewMode("media")}
            >
              <LayoutGrid size={16} aria-hidden="true" />
              画像プレビュー
            </Button>
          </div>
        ) : null}
        <input
          ref={fileInputRef}
          accept={audioOnlyUploads ? audioFileAccept : undefined}
          className="visually-hidden"
          type="file"
          multiple
          disabled={isUploading}
          onChange={(event) => {
            handleUpload(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
        {organizing.hasHiddenProgress && (
          <Button type="button" variant="ghost" onClick={showOrganizingProgress}>
            AI素材整理の進捗を表示
          </Button>
        )}
        {canOrganize ? (
          <input
            id="drive-ai-upload"
            aria-label="AI素材を選択"
            ref={aiFileInputRef}
            className="visually-hidden"
            type="file"
            multiple
            accept={audioFileAccept}
            disabled={isUploading}
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              void uploadFiles(files, undefined, true);
            }}
          />
        ) : null}
        <input
          ref={directoryInputRef}
          className="visually-hidden"
          type="file"
          multiple
          disabled={isUploading}
          onChange={(event) => {
            handleDirectoryUpload(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
          {...{ webkitdirectory: "" }}
        />
      </div>
      {selectedIds.length > 0 ? (
        <div
          className="toolbar selection-toolbar mobile-selection-bar"
          role="region"
          aria-label="選択中の項目を操作"
        >
          <div className="selection-summary">
            <strong>{selectedIds.length}件選択中</strong>
            <Button type="button" variant="ghost" onClick={() => setSelectedIds([])}>
              選択解除
            </Button>
          </div>
          <div className="selection-actions">
            {mode === "trash" ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  loading={restorePreviewLoading || restoreSubmitting}
                  onClick={() => void openRestorePreview()}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  <span className="selection-action-label">復元</span>
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => setDialog("purge")}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  <span className="selection-action-label">完全削除</span>
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => openMoveDialog(selectedItems)}
                >
                  <Move size={16} aria-hidden="true" />
                  <span className="selection-action-label">移動</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => bulkDownloadMutation.mutate()}
                >
                  <Download size={16} aria-hidden="true" />
                  <span className="selection-action-label">ダウンロード</span>
                </Button>
                {canOrganize ? (
                  <AudioOrganizeAction
                    items={selectedItems}
                    limits={audioLimits}
                    busy={selectedItems.some(({ id }) =>
                      organizing.activeSources.has(id),
                    )}
                    onOrganize={organizeSelection}
                  />
                ) : null}
                {organizationId !== null ? (
                  <Button
                    type="button"
                    variant="secondary"
                    // フォルダーにはタグを付けられない。
                    disabled={!selectedItems.some(isFile)}
                    onClick={() => openTagDialog(selectedItems)}
                  >
                    <Tags size={16} aria-hidden="true" />
                    <span className="selection-action-label">タグ</span>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => openExternalShareDialog(selectedItems)}
                >
                  <Share2 size={16} aria-hidden="true" />
                  <span className="selection-action-label">外部公開</span>
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => setDialog("delete")}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  <span className="selection-action-label">削除</span>
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}
      {uploadTasks.length > 0 || uploadBatch ? (
        <UploadProgressPanel
          tasks={uploadTasks}
          batch={uploadBatch}
          state={uploadPanelState}
          audioCount={batchCandidates.length}
          onOrganizeAudio={() => {
            if (organizationId === null) return;
            void navigate(`/organizations/${organizationId}/ai-batch`, {
              state: batchHandoffState(organizationId, batchCandidates),
            });
          }}
          onCancel={(task) => task.abortController?.abort()}
          onRetry={(task) =>
            void uploadSingleFile(task.file, task.parentId, task.uploadName, {
              taskId: task.id,
              organizeAfterUpload: task.organizeAfterUpload,
              audioRun: task.audioRun,
              batchId: task.batchId,
            })
          }
          onShowDetails={() => setUploadPanelPreference("expanded")}
          onDismiss={() => {
            setUploadTasks([]);
            setUploadBatch(null);
            setUploadPanelPreference("dismissed");
          }}
          onRemoveTask={(task) =>
            setUploadTasks((current) =>
              current.filter((candidate) => candidate.id !== task.id),
            )
          }
          onClearCompleted={() =>
            setUploadTasks((current) =>
              current.filter(
                (task) => task.status !== "done" && task.status !== "restored",
              ),
            )
          }
        />
      ) : null}
      {showsOrganizing && organizationId !== null ? (
        <AudioOrganizingProgress
          organizationId={organizationId}
          controller={organizing}
          capability={capability}
          uploads={uploadTasks.filter(
            (task) =>
              task.audioRun &&
              !task.hiddenFromAudioProgress &&
              !["done", "restored"].includes(task.status),
          )}
          onDismissInactiveUploads={() =>
            setUploadTasks((current) =>
              current.map((task) =>
                task.audioRun &&
                ["failed", "canceled", "conflict"].includes(task.status)
                  ? { ...task, hiddenFromAudioProgress: true }
                  : task,
              ),
            )
          }
        />
      ) : null}
      {visibleError ? (
        <ErrorReportPanel
          error={visibleError}
          onRetry={() => {
            if (visibleError.operation?.includes("検索") && !showsTranscripts)
              void searchQuery.refetch();
            else void visibleQuery.refetch();
          }}
        />
      ) : null}
      {!visibleQuery.isLoading &&
      visibleQuery.isFetching &&
      !(showsTranscripts && transcriptSearch.isFetchingNextPage) &&
      !(searching && searchQuery.isFetchingNextPage) ? (
        <div className="list-refresh-status" role="status" aria-live="polite">
          <RefreshCw className="spin" size={14} aria-hidden="true" />
          一覧を更新しています
        </div>
      ) : null}
      {visibleQueryLoading ? <FileListSkeleton /> : null}
      {visibleQueryFailed ? (
        visibleQueryUnauthorized ? (
          <ErrorState
            title="セッションの有効期限が切れました"
            message="再度ログインしてください。"
          />
        ) : (
          <ErrorState
            message={errorMessage(visibleQuery.error)}
            onRetry={() => {
              captureError(visibleQuery.error, searching ? "検索" : "一覧取得");
              void visibleQuery.refetch();
            }}
          />
        )
      ) : null}
      {!visibleQueryLoading && !visibleQueryFailed && visibleCount === 0 ? (
        <EmptyState
          title={
            searching
              ? "検索結果はありません。"
              : mode === "trash"
                ? "ゴミ箱は空です。"
                : "このフォルダは空です。"
          }
          description={
            showsTranscripts
              ? "言葉や検索範囲を変えてお試しください。補正中の音声は、完了すると検索できます。"
              : mode === "drive" && !searching
                ? "フォルダ作成またはアップロードから始められます。"
                : undefined
          }
        />
      ) : null}
      {showsTranscripts && organizationId !== null && transcriptResults?.length ? (
        <TranscriptSearchResults
          organizationId={organizationId}
          query={searchTerm}
          results={transcriptResults}
          hasMore={transcriptSearch.hasNextPage}
          loadingMore={transcriptSearch.isFetchingNextPage}
          loadMoreFailed={transcriptSearch.isFetchNextPageError}
          onLoadMore={() => void transcriptSearch.fetchNextPage()}
          onOpen={openAudioResult}
          onOpenFolder={(parentId) =>
            void navigate(
              parentId === null
                ? driveRootPath
                : driveUiPath(organizationId, `/folder/${parentId}`),
            )
          }
        />
      ) : null}
      {items.length > 0 && (mode === "trash" || viewMode === "files") ? (
        <FileTable
          items={items}
          selectedIds={selectedIds}
          onToggle={toggleSelected}
          onToggleAll={toggleAllVisible}
          onOpen={openItem}
          onRename={(item) => {
            setActiveItem(item);
            setNameValue(item.name);
            setNameConflictMessage(null);
            setDialog("rename");
          }}
          onMove={(item) => openMoveDialog([item])}
          onExternalShare={(item) => openExternalShareDialog([item])}
          onEditTags={
            organizationId === null ? undefined : (item) => openTagDialog([item])
          }
          onSelectTag={searchByTag}
          onDownload={(id) => void downloadItem(id)}
          downloadingItemId={downloadingItemId}
          onDragStart={startItemDrag}
          onDragEnd={endItemDrag}
          onDropToFolder={(event, item) => {
            const payload = dragMovePayload(event.dataTransfer);
            if (!payload) return;
            moveDraggedItems(payload.itemIds, item.id, item.name);
          }}
          onDragOverFolder={setDragOverFolderId}
          onOpenParent={(parentId) =>
            void navigate(
              parentId === null
                ? driveRootPath
                : driveUiPath(organizationId, `/folder/${parentId}`),
            )
          }
          draggingIds={draggingIds}
          dragOverFolderId={dragOverFolderId}
          trash={mode === "trash"}
          searchMode={searching}
          pendingAudioFolders={organizing.jobs
            .filter(
              (job) =>
                audioJobActive(job) &&
                !audioJobFailure(job, organizing.localFailures[job.id]) &&
                job.output_folder_id !== null,
            )
            .map((job) => job.output_folder_id!)}
          onOrganize={canOrganize ? organizeSelection : undefined}
          organizing={organizing.activeSources}
          audioLimits={audioLimits}
        />
      ) : null}
      {items.length > 0 && mode === "drive" && viewMode === "media" ? (
        <DriveMediaGrid
          organizationId={organizationId}
          items={items}
          selectedIds={selectedIds}
          onToggle={toggleSelected}
          onOpen={openItem}
          onDownload={(id) => void downloadItem(id)}
          downloadingItemId={downloadingItemId}
        />
      ) : null}
      {searching && !showsTranscripts && searchQuery.hasNextPage ? (
        <div className="transcript-results-more">
          <Button
            type="button"
            variant="secondary"
            loading={searchQuery.isFetchingNextPage}
            onClick={() => void searchQuery.fetchNextPage()}
          >
            さらに表示（{items.length} /{" "}
            {searchQuery.data?.pages[0]?.meta.total_count ?? items.length}件）
          </Button>
          {searchQuery.isFetchNextPageError ? (
            <p role="alert">続きを取得できませんでした。もう一度お試しください。</p>
          ) : null}
        </div>
      ) : null}
      <Modal
        open={dialog === "folder"}
        title="新しいフォルダ"
        onClose={() => {
          setDialog(null);
          setNameConflictMessage(null);
        }}
      >
        <NameForm
          value={nameValue}
          submitLabel="作成"
          loading={createMutation.isPending}
          message={dialog === "folder" ? (nameConflictMessage ?? undefined) : undefined}
          messageTone="info"
          onChange={setNameValue}
          onSubmit={(name) =>
            createMutation.mutate({ organizationId, name, parentId: folderId })
          }
        />
      </Modal>
      <Modal
        open={dialog === "rename"}
        title="名前を変更"
        onClose={() => {
          setDialog(null);
          setNameConflictMessage(null);
        }}
      >
        <NameForm
          value={nameValue}
          submitLabel="変更"
          loading={renameMutation.isPending}
          message={dialog === "rename" ? (nameConflictMessage ?? undefined) : undefined}
          messageTone="info"
          onChange={setNameValue}
          onSubmit={(name) => {
            if (activeItem && name !== activeItem.name)
              renameMutation.mutate({ organizationId, id: activeItem.id, name });
          }}
        />
      </Modal>
      <Modal
        open={dialog === "conflict"}
        title="名前の重複"
        onClose={() => {
          if (conflict && !isUploading) cancelUploadConflict(conflict);
        }}
      >
        {conflict?.kind === "name" ? (
          <NameForm
            value={nameValue}
            submitLabel="名前を変更して再試行"
            loading={isUploading}
            message={conflict.message}
            messageTone="info"
            duplicateFiles={conflict.duplicateFiles}
            onOpenDuplicateLocation={(parentId) => {
              setDialog(null);
              void navigate(
                parentId === null
                  ? driveRootPath
                  : driveUiPath(organizationId, `/folder/${parentId}`),
              );
            }}
            onChange={setNameValue}
            onSubmit={(name) => {
              setDialog(null);
              void uploadSingleFile(conflict.file, conflict.parentId, name, {
                taskId: conflict.taskId,
                organizeAfterUpload: conflict.organizeAfterUpload,
                audioRun: conflict.audioRun,
              }).then(async (succeeded) => {
                if (succeeded === "done") await invalidateCurrent();
              });
            }}
          />
        ) : null}
      </Modal>
      <Modal
        open={dialog === "nameConflictBatch" && nameConflictSnapshots.length > 0}
        title="アップロード名の重複"
        onClose={() => {
          for (const snapshot of nameConflictSnapshots) {
            skipNameConflictSnapshot(snapshot);
          }
          setDialog(null);
        }}
      >
        {nameConflictSnapshots.length > 0 ? (
          <NameConflictBatchDialog
            conflicts={nameConflictSnapshots}
            loading={isUploading}
            onAutoRename={(snapshot) => void autoRenameNameConflictSnapshot(snapshot)}
            onSkip={skipNameConflictSnapshot}
            onAutoRenameAll={() => {
              void Promise.all(
                nameConflictSnapshots.map((snapshot) =>
                  autoRenameNameConflictSnapshot(snapshot),
                ),
              );
            }}
            onSkipAll={() => {
              for (const snapshot of nameConflictSnapshots) {
                skipNameConflictSnapshot(snapshot);
              }
            }}
            onOpenDuplicateLocation={(parentId) => {
              setDialog(null);
              void navigate(
                parentId === null
                  ? driveRootPath
                  : driveUiPath(organizationId, `/folder/${parentId}`),
              );
            }}
          />
        ) : null}
      </Modal>
      <Modal
        open={dialog === "restorePreview"}
        title={
          restorePreviewIds.length > 1
            ? `復元内容の確認（${restorePreviewIds.length}件）`
            : "復元内容の確認"
        }
        onClose={() => {
          if (restoreSubmitting) return;
          setDialog(null);
          setRestorePreviewState(null);
          setRestorePreviewIds([]);
        }}
      >
        {restorePreviewState ? (
          <RestorePreviewDialog
            preview={restorePreviewState}
            loading={restorePreviewLoading || restoreSubmitting}
            onApplyAll={(resolution) => void applyRestoreResolutionToAll(resolution)}
            onChangeResolution={(itemId, resolution) =>
              void changeRestoreResolution(itemId, resolution)
            }
            onCancel={() => {
              setDialog(null);
              setRestorePreviewState(null);
              setRestorePreviewIds([]);
            }}
            onSubmit={() =>
              void executeRestorePreview(restorePreviewState, restorePreviewIds)
            }
          />
        ) : null}
      </Modal>
      <ConfirmDialog
        open={dialog === "delete"}
        title="ゴミ箱へ移動"
        message={
          selectedItems.length === 1
            ? `「${selectedItems[0].name}」をゴミ箱へ移動しますか？`
            : "選択した項目をゴミ箱へ移動しますか？"
        }
        confirmLabel="削除"
        danger
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
        onClose={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === "purge"}
        title="完全削除"
        message={
          selectedItems.length === 1
            ? `「${selectedItems[0].name}」を完全に削除します。この操作は取り消せません。`
            : "選択した項目を完全に削除します。この操作は取り消せません。"
        }
        confirmLabel="完全削除"
        danger
        loading={purgeMutation.isPending}
        onConfirm={() => purgeMutation.mutate()}
        onClose={() => setDialog(null)}
      />
      <Modal
        open={dialog === "externalShare"}
        title={
          createdShare?.share_url ? "公開リンクを作成しました" : "外部公開リンクを作成"
        }
        onClose={() => {
          setDialog(null);
          setCreatedShare(null);
        }}
      >
        <ExternalShareDialog
          items={selectedItems}
          createdShare={createdShare}
          loading={externalShareMutation.isPending}
          regeneratingPassword={regenerateExternalSharePasswordMutation.isPending}
          onRegeneratePassword={(id) => {
            if (
              window.confirm(
                "現在のパスワードは無効になります。新しいパスワードを再発行しますか？",
              )
            ) {
              regenerateExternalSharePasswordMutation.mutate(id);
            }
          }}
          onSubmit={(input) => externalShareMutation.mutate(input)}
        />
      </Modal>
      <Modal
        open={dialog === "preview" || linkedPreview}
        title={previewItem?.name ?? "プレビュー"}
        className={
          previewItem?.content_type?.startsWith("audio/")
            ? "audio-file-preview-modal"
            : undefined
        }
        onClose={() => {
          setDialog(null);
          if (linkedPreview) {
            const next = new URLSearchParams(searchParams);
            next.delete("audioPreview");
            next.delete("audioAt");
            setSearchParams(next, { replace: true });
          }
        }}
      >
        {(dialog === "preview" || linkedPreview) && previewItem ? (
          <>
            {mode === "drive" && organizationId !== null && isFile(previewItem) ? (
              <div className="preview-tags" role="group" aria-label="タグ">
                <TagChips tags={previewItem.tags} onSelect={searchByTag} />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => openTagDialog([previewItem])}
                >
                  <Tags size={16} aria-hidden="true" />
                  タグを編集
                </Button>
              </div>
            ) : null}
            {previewItem.content_type?.startsWith("audio/") ? (
              <AudioFilePreview
                key={`${previewItem.id}:${previewStartMs ?? 0}`}
                organizationId={organizationId}
                actor={auth?.user?.id}
                item={previewItem}
                startMs={previewStartMs}
                showAnalysis={audioPreferences?.enabled && isAudioItem(previewItem)}
                // 再取得が一時的に失敗しても、入力中の編集を閉じない。
                readOnly={!canOperateAudio(audioPreferencesQuery.data)}
                readOnlyNote={readOnlyReason(audioPreferencesQuery.data)}
              />
            ) : (
              <Preview organizationId={organizationId} item={previewItem} />
            )}
            {organizationId !== null &&
            audioPreferences?.enabled &&
            isAudioItem(previewItem) &&
            !previewItem.content_type?.startsWith("audio/") ? (
              <AudioAnalysisDetails
                organizationId={organizationId}
                itemId={previewItem.id}
              />
            ) : null}
          </>
        ) : linkedPreview ? (
          linkedAudio.isError ? (
            <p role="alert">
              この音声を開けません。移動先や閲覧権限を確認してください。
            </p>
          ) : (
            <p role="status">音声を読み込み中</p>
          )
        ) : null}
      </Modal>
      <Modal
        open={dialog === "tags"}
        title="タグを編集"
        onClose={() => setDialog(null)}
      >
        {dialog === "tags" && organizationId !== null ? (
          <TagAssignDialog
            organizationId={organizationId}
            items={tagItems}
            onClose={() => setDialog(null)}
          />
        ) : null}
      </Modal>
      <Modal
        open={dialog === "move"}
        title="移動先を選択"
        onClose={() => {
          setDialog(null);
          setMoveDialog(null);
        }}
      >
        {moveDialog ? (
          <MoveDestinationDialog
            movingItems={moveDialog.items}
            destinationId={moveDialog.destinationId}
            destination={moveDestinationQuery.data ?? null}
            candidates={(moveDestinationItemsQuery.data ?? []).filter(
              (item) => item.item_type === "directory" && !item.deleted_at,
            )}
            loading={
              moveDestinationItemsQuery.isLoading || moveDestinationQuery.isLoading
            }
            error={moveDestinationItemsQuery.error ?? moveDestinationQuery.error}
            moving={moveMutation.isPending}
            onRetry={() => {
              void moveDestinationItemsQuery.refetch();
              if (moveDialog.destinationId !== null)
                void moveDestinationQuery.refetch();
            }}
            onDestinationChange={(destinationId) =>
              setMoveDialog((current) => current && { ...current, destinationId })
            }
            onMove={(destinationId, destinationName) =>
              moveItems(moveDialog.items, destinationId, destinationName)
            }
          />
        ) : null}
      </Modal>
    </section>
  );
  return driveContent;
}

function FileTable({
  items,
  selectedIds,
  trash,
  searchMode,
  onToggle,
  onToggleAll,
  onOpen,
  onRename,
  onMove,
  onExternalShare,
  onEditTags,
  onSelectTag,
  onDownload,
  onDragStart,
  onDragEnd,
  onDropToFolder,
  onDragOverFolder,
  onOpenParent,
  draggingIds,
  dragOverFolderId,
  downloadingItemId,
  onOrganize,
  organizing,
  audioLimits,
  pendingAudioFolders,
}: {
  items: DriveItem[];
  selectedIds: number[];
  trash: boolean;
  searchMode: boolean;
  onToggle: (id: number) => void;
  onToggleAll: () => void;
  onOpen: (item: DriveItem) => void;
  onRename: (item: DriveItem) => void;
  onMove: (item: DriveItem) => void;
  onExternalShare: (item: DriveItem) => void;
  onEditTags?: (item: DriveItem) => void;
  onSelectTag: (tag: FileTag) => void;
  onDownload: (id: number) => void;
  onDragStart: (event: React.DragEvent, item: DriveItem) => void;
  onDragEnd: () => void;
  onDropToFolder: (event: React.DragEvent, item: DriveItem) => void;
  onDragOverFolder: (id: number | null) => void;
  onOpenParent: (parentId: number | null) => void;
  draggingIds: number[];
  dragOverFolderId: number | null;
  downloadingItemId: number | null;
  onOrganize?: (items: DriveItem[]) => void;
  organizing: ReadonlySet<number>;
  audioLimits: AudioLimits;
  pendingAudioFolders: number[];
}) {
  const listViewportRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const [openMenu, setOpenMenu] = useState<{
    id: number;
    anchor: HTMLElement;
    pointer?: { x: number; y: number };
  } | null>(null);
  const pointerStartRef = useRef<{
    id: number;
    x: number;
    y: number;
    dragged: boolean;
  } | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getItemKey: (index) => items[index]?.id ?? index,
    getScrollElement: () => listViewportRef.current,
    estimateSize: () => 64,
    overscan: 8,
    initialRect: { width: 0, height: FILE_LIST_INITIAL_VIEWPORT_HEIGHT },
    observeElementRect: (instance, callback) => {
      const element = instance.scrollElement;
      if (!element) return undefined;

      const measure = () => {
        const rect = element.getBoundingClientRect();
        // 初回レイアウトが未確定でも空描画を避け、実ブラウザではResizeObserverの値へ更新する。
        callback({
          width: rect.width || element.clientWidth,
          height:
            rect.height || element.clientHeight || FILE_LIST_INITIAL_VIEWPORT_HEIGHT,
        });
      };
      measure();

      if (typeof ResizeObserver === "undefined") return undefined;
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      return () => observer.disconnect();
    },
  });
  const virtualRows = rowVirtualizer.getVirtualItems();
  const selectedItemCount = items.filter((item) =>
    selectedIds.includes(item.id),
  ).length;
  const allSelected = items.length > 0 && selectedItemCount === items.length;
  const partiallySelected = selectedItemCount > 0 && !allSelected;

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = partiallySelected;
  }, [partiallySelected]);

  useEffect(() => {
    if (openMenu === null) return;
    const close = () => setOpenMenu(null);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [openMenu]);

  const handleCentralPointerDown = (event: React.PointerEvent, item: DriveItem) => {
    if (trash || isNoDragTarget(event.target)) return;
    pointerStartRef.current = {
      id: item.id,
      x: event.clientX,
      y: event.clientY,
      dragged: false,
    };
  };

  const handleCentralPointerUp = (event: React.PointerEvent, item: DriveItem) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start || start.id !== item.id || start.dragged) return;
    const distance = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (distance < DRIVE_OPEN_DISTANCE_THRESHOLD) onOpen(item);
  };

  const handleCentralKeyDown = (event: React.KeyboardEvent, item: DriveItem) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onOpen(item);
  };

  return (
    <div className={`file-list${trash ? " file-list-trash" : ""}`}>
      <div ref={listViewportRef} className="file-list-viewport">
        <table>
          <caption className="visually-hidden">ファイルとフォルダーの一覧</caption>
          <thead>
            <tr>
              <th scope="col">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  aria-label="現在の一覧をすべて選択"
                  checked={allSelected}
                  onChange={onToggleAll}
                />
              </th>
              <th scope="col">名前</th>
              <th scope="col">作成者</th>
              <th scope="col">更新日時</th>
              <th scope="col">サイズ</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
            {virtualRows.map((virtualRow) => {
              const item = items[virtualRow.index];
              if (!item) return null;
              const itemName = displayName(item);
              const mobileMetadata = `${item.owner_display_name ?? "不明"} ・ ${formatDate(
                item.updated_at,
              )} ・ ${formatSize(item.file_size)}${
                searchMode && item.parent_name ? ` ・ ${item.parent_name}` : ""
              }`;
              return (
                <tr
                  key={item.id}
                  ref={rowVirtualizer.measureElement}
                  data-index={virtualRow.index}
                  data-selected={selectedIds.includes(item.id)}
                  style={{
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className={[
                    "virtual-row",
                    "file-row",
                    selectedIds.includes(item.id) ? "selected" : "",
                    item.item_type === "directory" ? "directory-row" : "",
                    draggingIds.includes(item.id) ? "dragging-row" : "",
                    dragOverFolderId === item.id ? "drop-target" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  tabIndex={0}
                  onContextMenu={(event) => {
                    if (trash) return;
                    event.preventDefault();
                    setOpenMenu({
                      id: item.id,
                      anchor: event.currentTarget,
                      pointer: { x: event.clientX, y: event.clientY },
                    });
                  }}
                  onDragOver={(event) => {
                    if (item.item_type !== "directory" || draggingIds.length === 0)
                      return;
                    if (draggingIds.includes(item.id)) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    onDragOverFolder(item.id);
                  }}
                  onDragLeave={() => onDragOverFolder(null)}
                  onDrop={(event) => {
                    if (item.item_type !== "directory" || draggingIds.length === 0)
                      return;
                    if (!dragMovePayload(event.dataTransfer)) return;
                    event.preventDefault();
                    onDropToFolder(event, item);
                  }}
                >
                  <td className="file-select-cell">
                    <input
                      data-no-drag
                      type="checkbox"
                      aria-label={`${item.name}を選択`}
                      checked={selectedIds.includes(item.id)}
                      onChange={() => onToggle(item.id)}
                    />
                  </td>
                  <td className="drive-item-drag-cell" colSpan={4}>
                    <div
                      className="drive-item-info-action"
                      role="button"
                      tabIndex={trash ? -1 : 0}
                      aria-label={`${itemName}を開く`}
                      draggable={!trash}
                      onPointerDown={(event) => handleCentralPointerDown(event, item)}
                      onPointerUp={(event) => handleCentralPointerUp(event, item)}
                      onPointerCancel={() => {
                        pointerStartRef.current = null;
                      }}
                      onKeyDown={(event) => handleCentralKeyDown(event, item)}
                      onDragStart={(event) => {
                        if (pointerStartRef.current?.id === item.id) {
                          pointerStartRef.current.dragged = true;
                        }
                        onDragStart(event, item);
                      }}
                      onDragEnd={onDragEnd}
                    >
                      <div className="file-name-cell file-row-main">
                        <span className="file-name-content">
                          <FileTypeIcon item={item} />
                          <span className="file-name-line">
                            <span className="file-name" title={itemName}>
                              {itemName}
                            </span>
                            {!trash && item.ai_collection_pending && (
                              <AudioCollectionBadge />
                            )}
                          </span>
                        </span>
                        {!item.ai_collection_pending &&
                        item.parent_id != null &&
                        pendingAudioFolders.includes(item.parent_id) &&
                        /^segment_\d+$/.test(item.name) &&
                        isAudioItem(item) ? (
                          <span className="muted">整理中</span>
                        ) : null}
                        <span className="mobile-meta" title={mobileMetadata}>
                          {mobileMetadata}
                        </span>
                        {searchMode && item.parent_name ? (
                          <button
                            data-no-drag
                            type="button"
                            className="file-location"
                            onClick={() => onOpenParent(item.parent_id ?? null)}
                          >
                            場所: {item.parent_name}
                          </button>
                        ) : null}
                        <TagChips tags={item.tags} max={2} onSelect={onSelectTag} />
                      </div>
                      <span className="drive-item-owner">
                        {item.owner_display_name ?? "不明"}
                      </span>
                      <span className="drive-item-updated">
                        {formatDate(item.updated_at)}
                      </span>
                      <span className="drive-item-size">
                        {formatSize(item.file_size)}
                      </span>
                    </div>
                  </td>
                  <td className="file-actions-cell">
                    <div className="row-actions">
                      {!trash ? (
                        <>
                          <IconButton
                            data-no-drag
                            label={
                              downloadingItemId === item.id
                                ? `${item.name}をダウンロード中`
                                : `${item.name}をダウンロード`
                            }
                            disabled={downloadingItemId !== null}
                            onClick={() => onDownload(item.id)}
                          >
                            <Download size={20} aria-hidden="true" />
                          </IconButton>
                          <IconButton
                            data-no-drag
                            label={`${item.name}の操作メニュー`}
                            aria-haspopup="menu"
                            aria-expanded={openMenu?.id === item.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              const anchor = event.currentTarget;
                              setOpenMenu((current) =>
                                current?.id === item.id
                                  ? null
                                  : { id: item.id, anchor },
                              );
                            }}
                          >
                            <MoreVertical size={20} aria-hidden="true" />
                          </IconButton>
                          {openMenu?.id === item.id ? (
                            <ItemActionMenu
                              anchor={openMenu.anchor}
                              item={item}
                              onClose={() => setOpenMenu(null)}
                              onMove={onMove}
                              onRename={onRename}
                              onExternalShare={onExternalShare}
                              onEditTags={onEditTags}
                              pointer={openMenu.pointer}
                              organizeItems={
                                openMenu.pointer && selectedIds.includes(item.id)
                                  ? items.filter((row) => selectedIds.includes(row.id))
                                  : [item]
                              }
                              onOrganize={onOrganize}
                              organizing={organizing}
                              audioLimits={audioLimits}
                            />
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DriveMediaGrid({
  organizationId,
  items,
  selectedIds,
  onToggle,
  onOpen,
  onDownload,
  downloadingItemId,
}: {
  organizationId: number | null;
  items: DriveItem[];
  selectedIds: number[];
  onToggle: (id: number) => void;
  onOpen: (item: DriveItem) => void;
  onDownload: (id: number) => void;
  downloadingItemId: number | null;
}) {
  return (
    <div className="media-preview-grid" aria-label="画像プレビュー一覧">
      {items.map((item) => {
        const itemName = displayName(item);
        return (
          <article
            key={item.id}
            className="media-preview-tile"
            data-selected={selectedIds.includes(item.id)}
          >
            <input
              className="media-preview-select"
              type="checkbox"
              aria-label={`${itemName}を選択`}
              checked={selectedIds.includes(item.id)}
              onChange={() => onToggle(item.id)}
            />
            <button
              type="button"
              className="media-preview-open"
              onClick={() => onOpen(item)}
              aria-label={`${itemName}を開く`}
            >
              <span className="media-preview-image">
                <MediaThumbnail
                  item={{ ...item, name: itemName }}
                  src={thumbnailUrl(organizationId, item.id)}
                />
              </span>
              <span className="media-preview-name-line">
                <span className="media-preview-name" title={itemName}>
                  {itemName}
                </span>
                {item.ai_collection_pending && <AudioCollectionBadge />}
              </span>
              <span className="media-preview-meta">
                {item.item_type === "directory"
                  ? "フォルダー"
                  : `${item.extension?.toUpperCase() ?? "ファイル"} ・ ${formatSize(item.file_size)}`}
              </span>
            </button>
            {item.item_type === "file" ? (
              <IconButton
                label={`${itemName}をダウンロード`}
                className="media-preview-download"
                disabled={downloadingItemId !== null}
                onClick={() => onDownload(item.id)}
              >
                <Download size={18} aria-hidden="true" />
              </IconButton>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

function AudioCollectionBadge() {
  return (
    <span className="audio-collection-badge" title="AI全体補正が未完了">
      AI<span className="visually-hidden">全体補正が未完了</span>
    </span>
  );
}

function FileListSkeleton() {
  return (
    <div className="file-list file-list-skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">一覧を読み込んでいます</span>
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="skeleton-row">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

function CreateMenu({
  anchor,
  uploading,
  onClose,
  onCreateFolder,
  onUploadFiles,
  onUploadDirectory,
}: {
  anchor: HTMLButtonElement;
  uploading: boolean;
  onClose: () => void;
  onCreateFolder: () => void;
  onUploadFiles: () => void;
  onUploadDirectory: () => void;
}) {
  return (
    <Dropdown
      anchor={anchor}
      className="create-menu"
      role="menu"
      initialFocus={'[role="menuitem"]:not(:disabled)'}
      onClose={onClose}
      onKeyDown={(event) => handleMenuKeyDown(event, onClose)}
    >
      <button type="button" role="menuitem" onClick={onCreateFolder}>
        <FolderPlus size={16} aria-hidden="true" />
        新しいフォルダ
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={uploading}
        onClick={onUploadFiles}
      >
        <FilePlus size={16} aria-hidden="true" />
        ファイルをアップロード
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={uploading}
        onClick={onUploadDirectory}
      >
        <UploadCloud size={16} aria-hidden="true" />
        フォルダーをアップロード
      </button>
    </Dropdown>
  );
}

function handleMenuKeyDown(
  event: React.KeyboardEvent<HTMLElement>,
  onClose: () => void,
) {
  const menuItems = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled)',
    ),
  );
  const currentIndex = menuItems.findIndex((item) => item === document.activeElement);
  if (event.key === "Escape") {
    event.preventDefault();
    onClose();
    return;
  }
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;

  event.preventDefault();
  const direction = event.key === "ArrowDown" ? 1 : -1;
  const nextIndex =
    currentIndex === -1
      ? 0
      : (currentIndex + direction + menuItems.length) % menuItems.length;
  menuItems[nextIndex]?.focus();
}

function AudioOrganizeAction({
  items,
  busy,
  inMenu,
  limits,
  onOrganize,
}: {
  items: DriveItem[];
  busy: boolean;
  inMenu?: boolean;
  limits: AudioLimits;
  onOrganize: (items: DriveItem[]) => void;
}) {
  const reason =
    items.length > limits.max_sources
      ? `一度に整理できる音声は${limits.max_sources}件までです`
      : items.some((item) => !isAudioItem(item))
        ? "MP3・WAV・FLACのファイルだけを選択してください"
        : undefined;
  if (items.length === 1 && reason) return null;
  const action = (
    <>
      <Sparkles size={16} aria-hidden="true" />
      <span>AIで素材を整理{reason && <small>（{reason}）</small>}</span>
    </>
  );
  const props = {
    title: reason ?? (busy ? "この音声は整理中です" : undefined),
    disabled: busy || !!reason,
    onClick: () => onOrganize(items),
  };
  return inMenu ? (
    <button type="button" role="menuitem" {...props}>
      {action}
    </button>
  ) : (
    <Button type="button" variant="secondary" {...props}>
      {action}
    </Button>
  );
}

function ItemActionMenu({
  anchor,
  item,
  onClose,
  onMove,
  onRename,
  onExternalShare,
  onEditTags,
  pointer,
  organizeItems,
  onOrganize,
  organizing,
  audioLimits,
}: {
  anchor: HTMLElement;
  pointer?: { x: number; y: number };
  organizeItems: DriveItem[];
  onOrganize?: (items: DriveItem[]) => void;
  organizing: ReadonlySet<number>;
  audioLimits: AudioLimits;
  item: DriveItem;
  onClose: () => void;
  onMove: (item: DriveItem) => void;
  onRename: (item: DriveItem) => void;
  onExternalShare: (item: DriveItem) => void;
  onEditTags?: (item: DriveItem) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    placement: "top" | "bottom";
    ready: boolean;
  }>({ top: 0, left: 0, placement: "bottom", ready: false });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const anchorRect = pointer
      ? {
          top: pointer.y,
          bottom: pointer.y,
          right: pointer.x + menu.getBoundingClientRect().width,
        }
      : anchor.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const spaceBelow =
      viewportHeight - anchorRect.bottom - MENU_OFFSET - MENU_VIEWPORT_PADDING;
    const spaceAbove = anchorRect.top - MENU_OFFSET - MENU_VIEWPORT_PADDING;
    const opensUp = menuRect.height > spaceBelow && spaceAbove > spaceBelow;
    const top = opensUp
      ? Math.max(MENU_VIEWPORT_PADDING, anchorRect.top - menuRect.height - MENU_OFFSET)
      : Math.min(
          viewportHeight - menuRect.height - MENU_VIEWPORT_PADDING,
          anchorRect.bottom + MENU_OFFSET,
        );
    const left = Math.min(
      Math.max(MENU_VIEWPORT_PADDING, anchorRect.right - menuRect.width),
      viewportWidth - menuRect.width - MENU_VIEWPORT_PADDING,
    );

    setPosition({
      top,
      left,
      placement: opensUp ? "top" : "bottom",
      ready: true,
    });
  }, [anchor, pointer]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [anchor, onClose]);

  useEffect(() => {
    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      ?.focus();
  }, []);

  return createPortal(
    <div
      ref={menuRef}
      className="item-menu"
      role="menu"
      data-no-drag
      data-placement={position.placement}
      onKeyDown={(event) => handleMenuKeyDown(event, onClose)}
      style={{
        position: "fixed",
        top: position.top,
        left: position.left,
        visibility: position.ready ? "visible" : "hidden",
      }}
    >
      {onOrganize && (organizeItems.length > 1 || isAudioItem(item)) ? (
        <AudioOrganizeAction
          items={organizeItems}
          busy={organizeItems.some(({ id }) => organizing.has(id))}
          limits={audioLimits}
          inMenu
          onOrganize={(selected) => {
            onClose();
            onOrganize(selected);
          }}
        />
      ) : null}
      <button
        type="button"
        role="menuitem"
        data-no-drag
        onClick={() => {
          onClose();
          onMove(item);
        }}
      >
        <Move size={16} aria-hidden="true" />
        移動
      </button>
      <button
        type="button"
        role="menuitem"
        data-no-drag
        onClick={() => {
          onClose();
          onExternalShare(item);
        }}
      >
        <Share2 size={16} aria-hidden="true" />
        外部公開
      </button>
      {onEditTags && isFile(item) ? (
        <button
          type="button"
          role="menuitem"
          data-no-drag
          onClick={() => {
            onClose();
            onEditTags(item);
          }}
        >
          <Tags size={16} aria-hidden="true" />
          タグを編集
        </button>
      ) : null}
      <button
        type="button"
        role="menuitem"
        data-no-drag
        onClick={() => {
          onClose();
          onRename(item);
        }}
      >
        <MoreVertical size={16} aria-hidden="true" />
        名前を変更
      </button>
    </div>,
    document.body,
  );
}

function ExternalShareDialog({
  items,
  createdShare,
  loading,
  regeneratingPassword,
  onRegeneratePassword,
  onSubmit,
}: {
  items: DriveItem[];
  createdShare: ExternalShare | null;
  loading: boolean;
  regeneratingPassword: boolean;
  onRegeneratePassword: (id: number) => void;
  onSubmit: (input: {
    name: string;
    driveItemIds: number[];
    expiresAt: string | null;
    allowDownload: boolean;
    allowBulkDownload: boolean;
    passwordProtected: boolean;
    folderShareMode: "snapshot" | "dynamic";
  }) => void;
}) {
  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowBulkDownload, setAllowBulkDownload] = useState(true);
  const [passwordProtected, setPasswordProtected] = useState(false);
  const [followFolders, setFollowFolders] = useState(false);
  const hasFolder = items.some((item) => item.item_type === "directory");
  const effectiveName = name || defaultExternalShareName(items);

  if (createdShare?.share_url) {
    return (
      <div className="external-share-result">
        <input readOnly value={createdShare.share_url} aria-label="公開URL" />
        {createdShare.generated_password ? (
          <>
            <label className="field">
              <span>パスワード</span>
              <input
                readOnly
                value={createdShare.generated_password}
                aria-label="生成されたパスワード"
              />
            </label>
            <p className="external-share-once-note">
              このパスワードは再表示できません。安全な方法で共有してください。
            </p>
          </>
        ) : null}
        <div className="modal-actions">
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              void navigator.clipboard?.writeText(createdShare.share_url ?? "")
            }
          >
            <Copy size={16} aria-hidden="true" />
            URLをコピー
          </Button>
          {createdShare.generated_password ? (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard?.writeText(
                    createdShare.generated_password ?? "",
                  )
                }
              >
                <Copy size={16} aria-hidden="true" />
                パスワードをコピー
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard?.writeText(
                    `公開URL: ${createdShare.share_url}\nパスワード: ${createdShare.generated_password}`,
                  )
                }
              >
                <Copy size={16} aria-hidden="true" />
                まとめてコピー
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            onClick={() =>
              window.open(createdShare.share_url, "_blank", "noopener,noreferrer")
            }
          >
            <ExternalLink size={16} aria-hidden="true" />
            リンクを開く
          </Button>
          {createdShare.password_required ? (
            <Button
              type="button"
              variant="secondary"
              loading={regeneratingPassword}
              onClick={() => onRegeneratePassword(createdShare.id)}
            >
              <RefreshCw size={16} aria-hidden="true" />
              パスワードを再発行
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <form
      className="form-stack external-share-form"
      onSubmit={(event) => {
        event.preventDefault();
        const expiresAt = expiresInDays
          ? new Date(
              Date.now() + Number(expiresInDays) * 24 * 60 * 60 * 1000,
            ).toISOString()
          : null;
        onSubmit({
          name: effectiveName.trim(),
          driveItemIds: items.map((item) => item.id),
          expiresAt,
          allowDownload,
          allowBulkDownload: allowDownload && allowBulkDownload,
          passwordProtected,
          folderShareMode: hasFolder && followFolders ? "dynamic" : "snapshot",
        });
      }}
    >
      <div className="external-share-targets">
        <span>公開対象</span>
        <ul>
          {items.slice(0, 6).map((item) => (
            <li key={item.id}>{displayName(item)}</li>
          ))}
        </ul>
        <strong>合計 {items.length}件</strong>
      </div>
      <label className="field">
        <span>公開名</span>
        <input
          value={effectiveName}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="field">
        <span>有効期限</span>
        <select
          value={expiresInDays}
          onChange={(event) => setExpiresInDays(event.target.value)}
        >
          <option value="1">1日間</option>
          <option value="7">7日間</option>
          <option value="30">30日間</option>
          <option value="">無期限</option>
        </select>
      </label>
      <fieldset className="check-stack">
        <legend>ダウンロード</legend>
        <label>
          <input
            type="checkbox"
            checked={allowDownload}
            onChange={(event) => setAllowDownload(event.target.checked)}
          />
          個別ダウンロードを許可
        </label>
        <label>
          <input
            type="checkbox"
            checked={allowBulkDownload}
            disabled={!allowDownload}
            onChange={(event) => setAllowBulkDownload(event.target.checked)}
          />
          一括ダウンロードを許可
        </label>
      </fieldset>
      <fieldset className="check-stack">
        <legend>パスワード保護</legend>
        <label>
          <input
            type="checkbox"
            checked={passwordProtected}
            onChange={(event) => setPasswordProtected(event.target.checked)}
          />
          パスワード保護を有効にする
        </label>
      </fieldset>
      {hasFolder ? (
        <fieldset className="check-stack">
          <legend>フォルダ内の今後の変更を共有に反映する</legend>
          <label>
            <input
              type="checkbox"
              checked={followFolders}
              onChange={(event) => setFollowFolders(event.target.checked)}
            />
            反映する
          </label>
          <p>
            {followFolders
              ? "今後追加されるファイルも公開対象になります。"
              : "共有作成時点のファイルだけを公開します。"}
          </p>
        </fieldset>
      ) : null}
      <div className="modal-actions">
        <Button
          type="submit"
          loading={loading}
          disabled={!effectiveName.trim() || items.length === 0}
        >
          公開リンクを作成
        </Button>
      </div>
    </form>
  );
}

function defaultExternalShareName(items: DriveItem[]) {
  if (items.length === 1) return displayName(items[0]);
  return `${new Date().toLocaleDateString("ja-JP", { year: "numeric", month: "long" })} 共有データ`;
}

function MoveDestinationDialog({
  movingItems,
  destinationId,
  destination,
  candidates,
  loading,
  error,
  moving,
  onRetry,
  onDestinationChange,
  onMove,
}: {
  movingItems: DriveItem[];
  destinationId: number | null;
  destination: DriveItem | null;
  candidates: DriveItem[];
  loading: boolean;
  error: unknown;
  moving: boolean;
  onRetry: () => void;
  onDestinationChange: (id: number | null) => void;
  onMove: (id: number | null, name: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const breadcrumbs = destination?.breadcrumbs ?? [{ id: null, name: "ドライブ" }];
  const disabledReason = moveDestinationDisabledReason(
    movingItems,
    destinationId,
    breadcrumbs,
  );
  const filteredCandidates = candidates.filter((candidate) =>
    candidate.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  const parentCrumb = breadcrumbs.at(-2);
  const destinationName = destination?.name ?? "ドライブ";

  return (
    <div className="move-dialog" data-no-drag>
      <p className="move-dialog-summary">{movingItems.length}件の項目を移動</p>
      <nav className="move-breadcrumbs" aria-label="移動先">
        {breadcrumbs.map((crumb, index) => {
          const current = index === breadcrumbs.length - 1;
          return (
            <span key={crumb.id ?? "root"}>
              {index > 0 ? <span aria-hidden="true">/</span> : null}
              <button
                type="button"
                data-no-drag
                disabled={current}
                aria-current={current ? "page" : undefined}
                onClick={() => onDestinationChange(crumb.id)}
              >
                {crumb.name}
              </button>
            </span>
          );
        })}
      </nav>
      <div className="move-dialog-controls">
        <Button
          type="button"
          variant="secondary"
          disabled={destinationId === null}
          onClick={() => onDestinationChange(parentCrumb?.id ?? null)}
        >
          <ChevronUp size={16} aria-hidden="true" />
          一つ上へ
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDestinationChange(null)}>
          ドライブへ
        </Button>
      </div>
      <label className="field">
        <span>ディレクトリ名検索</span>
        <input
          data-no-drag
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="移動先フォルダを絞り込み"
        />
      </label>
      {error ? (
        <ErrorState message={errorMessage(error)} onRetry={onRetry} />
      ) : (
        <ul className="move-candidate-list" aria-busy={loading}>
          {loading ? <LoadingIndicator label="移動先を読み込んでいます" /> : null}
          {!loading && filteredCandidates.length === 0 ? (
            <p className="move-empty">直下に移動先候補のフォルダはありません。</p>
          ) : null}
          {filteredCandidates.map((candidate) => {
            const reason = moveDestinationDisabledReason(movingItems, candidate.id, [
              ...breadcrumbs,
              { id: candidate.id, name: candidate.name },
            ]);
            return (
              <li key={candidate.id}>
                <button
                  type="button"
                  className="move-candidate"
                  data-no-drag
                  disabled={Boolean(reason)}
                  title={reason ?? `${candidate.name}を開く`}
                  onClick={() => onDestinationChange(candidate.id)}
                >
                  <FileTypeIcon item={candidate} />
                  <span>{candidate.name}</span>
                  {reason ? <small>{reason}</small> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {disabledReason ? (
        <p className="form-message form-message-warn">{disabledReason}</p>
      ) : null}
      <div className="modal-actions">
        <Button
          type="button"
          loading={moving}
          disabled={Boolean(disabledReason)}
          onClick={() => onMove(destinationId, destinationName)}
        >
          ここに移動
        </Button>
      </div>
    </div>
  );
}

function NameForm({
  value,
  submitLabel,
  loading,
  message,
  messageTone = "danger",
  duplicateFiles = [],
  onOpenDuplicateLocation,
  onChange,
  onSubmit,
}: {
  value: string;
  submitLabel: string;
  loading: boolean;
  message?: string;
  messageTone?: "info" | "warn" | "danger";
  duplicateFiles?: DuplicateContentFile[];
  onOpenDuplicateLocation?: (parentId: number | null) => void;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
}) {
  const trimmed = value.trim();
  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed) onSubmit(trimmed);
      }}
    >
      {message ? (
        <p className={`form-message form-message-${messageTone}`}>{message}</p>
      ) : null}
      {duplicateFiles.length > 0 ? (
        <div className="duplicate-files" aria-label="同じ内容の既存ファイル">
          <ul>
            {duplicateFiles.map((file) => (
              <li key={file.id}>
                <div>
                  <strong>{file.name}</strong>
                  <span>
                    保存先: {file.deleted ? "ごみ箱" : (file.parent_name ?? "ドライブ")}
                  </span>
                  {file.owner_display_name ? (
                    <span>アップロード者: {file.owner_display_name}</span>
                  ) : null}
                  {file.created_at ? (
                    <span>作成日時: {formatDate(file.created_at)}</span>
                  ) : null}
                  <span>サイズ: {formatSize(file.file_size)}</span>
                </div>
                {!file.deleted && onOpenDuplicateLocation ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => onOpenDuplicateLocation(file.parent_id)}
                  >
                    保存先を開く
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <label className="field">
        <span>名前</span>
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoFocus
        />
      </label>
      <div className="modal-actions">
        <Button type="submit" loading={loading} disabled={!trimmed}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

function NameConflictBatchDialog({
  conflicts,
  loading,
  onAutoRename,
  onSkip,
  onAutoRenameAll,
  onSkipAll,
  onOpenDuplicateLocation,
}: {
  conflicts: NameConflictState[];
  loading: boolean;
  onAutoRename: (conflict: NameConflictState) => void;
  onSkip: (conflict: NameConflictState) => void;
  onAutoRenameAll: () => void;
  onSkipAll: () => void;
  onOpenDuplicateLocation: (parentId: number | null) => void;
}) {
  return (
    <div className="form-stack">
      <p className="form-message form-message-info">
        名前が重複しているファイルが{conflicts.length}件あります。
      </p>
      <div className="upload-bulk-actions" aria-label="名前競合の一括操作">
        <Button
          type="button"
          variant="secondary"
          disabled={loading || conflicts.length === 0}
          onClick={onAutoRenameAll}
        >
          同名をすべて自動リネーム
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={loading || conflicts.length === 0}
          onClick={onSkipAll}
        >
          同名をすべてスキップ
        </Button>
      </div>
      <div className="duplicate-files" aria-label="名前が重複しているファイル">
        <ul>
          {conflicts.map((conflict) => (
            <li key={conflict.taskId}>
              <div>
                <strong>{conflict.file.name}</strong>
                <span>アップロード名: {conflict.uploadName}</span>
                <span>自動リネーム: {conflict.suggestedName}</span>
                {conflict.duplicateFiles[0] ? (
                  <span>競合先: {conflict.duplicateFiles[0].name}</span>
                ) : null}
              </div>
              <div className="upload-conflict-row-actions">
                {conflict.duplicateFiles[0] ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={loading}
                    onClick={() =>
                      onOpenDuplicateLocation(
                        conflict.duplicateFiles[0]?.parent_id ?? null,
                      )
                    }
                  >
                    保存先を開く
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loading}
                  onClick={() => onAutoRename(conflict)}
                >
                  自動リネーム
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={loading}
                  onClick={() => onSkip(conflict)}
                >
                  スキップ
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function RestorePreviewDialog({
  preview,
  loading,
  onApplyAll,
  onChangeResolution,
  onCancel,
  onSubmit,
}: {
  preview: RestorePreviewResponse;
  loading: boolean;
  onApplyAll: (resolution: RestoreConflictResolution) => void;
  onChangeResolution: (itemId: number, resolution: RestoreConflictResolution) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const conflictItems = preview.items.filter(
    (item) => item.conflictType !== "none" || item.after.resolution === "skip",
  );
  const hasNameConflict = conflictItems.some((item) =>
    item.conflictType.includes("name_conflict"),
  );
  const hasSkippable = conflictItems.length > 0;

  return (
    <div className="restore-preview form-stack">
      <div className="restore-preview-summary" aria-label="復元内容サマリー">
        <span>競合 {preview.summary.conflictCount} 件</span>
        <span>復元可能 {preview.summary.restorableCount} 件</span>
        <span>スキップ {preview.summary.skippedCount} 件</span>
        <span>名前変更 {preview.summary.renameCount} 件</span>
        <span>
          ゴミ箱へ移動{" "}
          {preview.summary.trashExistingCount ?? preview.summary.purgeExistingCount} 件
        </span>
      </div>
      {conflictItems.length > 1 ? (
        <div className="restore-preview-bulk-actions">
          {hasNameConflict ? (
            <Button
              type="button"
              variant="secondary"
              disabled={loading}
              onClick={() => onApplyAll("rename")}
            >
              すべて自動リネーム
            </Button>
          ) : null}
          {hasNameConflict ? (
            <Button
              type="button"
              variant="secondary"
              disabled={loading}
              onClick={() => onApplyAll("trash_existing")}
            >
              すべて現在の同名項目をゴミ箱へ移して復元
            </Button>
          ) : null}
          {hasSkippable ? (
            <Button
              type="button"
              variant="ghost"
              disabled={loading}
              onClick={() => onApplyAll("skip")}
            >
              すべてスキップ
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="restore-preview-list">
        {conflictItems.map((item) => (
          <article
            key={item.itemId}
            className={`restore-preview-card ${item.after.resolution === "skip" ? "is-skipped" : ""}`.trim()}
          >
            <header>
              <div>
                <strong>{item.before.name}</strong>
                <span>{item.itemType === "directory" ? "フォルダー" : "ファイル"}</span>
              </div>
              <span className={`status-pill status-${item.conflictType}`}>
                {restoreConflictLabel(item)}
              </span>
            </header>
            {item.itemType === "directory" ? (
              <p className="form-message form-message-info">
                配下 {item.childrenCount}{" "}
                件を含めて確認します。競合する配下項目は一覧に表示されます。
              </p>
            ) : null}
            <div className="restore-preview-compare">
              <section>
                <h3>処理前</h3>
                <dl>
                  <div>
                    <dt>元の名前</dt>
                    <dd>{item.before.name}</dd>
                  </div>
                  <div>
                    <dt>元の親フォルダ</dt>
                    <dd>{item.before.parentPath ?? "不明"}</dd>
                  </div>
                  <div>
                    <dt>現在の状態</dt>
                    <dd>
                      {item.before.state === "trashed" ? "ゴミ箱" : item.before.state}
                    </dd>
                  </div>
                  <div>
                    <dt>競合理由</dt>
                    <dd>{item.before.reason ?? "競合なし"}</dd>
                  </div>
                  <div>
                    <dt>復元可能</dt>
                    <dd>{item.before.restorable ? "可能" : "確認が必要"}</dd>
                  </div>
                </dl>
              </section>
              <section>
                <h3>処理後</h3>
                <dl>
                  <div>
                    <dt>最終的な名前</dt>
                    <dd
                      className={
                        item.before.name !== item.after.name ? "changed-value" : ""
                      }
                    >
                      {item.after.name ?? "復元しない"}
                    </dd>
                  </div>
                  <div>
                    <dt>実際の復元先</dt>
                    <dd
                      className={
                        item.before.parentPath !== item.after.parentPath
                          ? "changed-value"
                          : ""
                      }
                    >
                      {item.after.parentPath ?? "未選択"}
                    </dd>
                  </div>
                  <div>
                    <dt>解決方法</dt>
                    <dd>{restoreResolutionLabel(item.after.resolution)}</dd>
                  </div>
                  <div>
                    <dt>復元後の状態</dt>
                    <dd>{item.after.restorable ? "通常領域" : "スキップ"}</dd>
                  </div>
                  <div>
                    <dt>既存項目への影響</dt>
                    <dd
                      className={
                        (item.after.existingItemWillBeTrashed ??
                        item.after.existingItemWillBePurged)
                          ? "danger-value"
                          : ""
                      }
                    >
                      {item.after.impact}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
            {(item.after.existingItemWillBeTrashed ??
              item.after.existingItemWillBePurged) &&
            item.after.existingItem ? (
              <p className="form-message form-message-warn">
                「{item.after.existingItem.name}」をゴミ箱へ移動します。
                {item.after.existingItem.purgeNote}
              </p>
            ) : null}
            {item.conflictType.includes("missing_parent") ? (
              <p className="form-message form-message-warn">
                元の復元先が存在しません。ルートに復元するか、別のフォルダを選択してください。
              </p>
            ) : null}
            <label className="field">
              <span>解決方法</span>
              <select
                value={item.after.resolution}
                disabled={loading}
                onChange={(event) =>
                  onChangeResolution(
                    item.itemId,
                    event.target.value as RestoreConflictResolution,
                  )
                }
              >
                {item.conflictType.includes("name_conflict") ? (
                  <option value="rename">別名で復元</option>
                ) : null}
                {item.conflictType.includes("name_conflict") ? (
                  <option value="trash_existing">
                    現在の同名項目をゴミ箱へ移して復元
                  </option>
                ) : null}
                {item.conflictType.includes("missing_parent") ? (
                  <option value="restore_to_root">ドライブのルートに復元</option>
                ) : null}
                <option value="select_destination">別のフォルダを選択</option>
                <option value="skip">この項目をスキップ</option>
              </select>
            </label>
          </article>
        ))}
      </div>
      <div className="modal-actions">
        <Button type="button" variant="ghost" disabled={loading} onClick={onCancel}>
          キャンセル
        </Button>
        <Button
          type="button"
          loading={loading}
          disabled={
            preview.items.every((item) => item.after.resolution === "skip") ||
            preview.items.some((item) => !item.after.restorable)
          }
          onClick={onSubmit}
        >
          復元実行
        </Button>
      </div>
    </div>
  );
}

function UploadProgressPanel({
  tasks,
  batch,
  state,
  audioCount,
  onOrganizeAudio,
  onCancel,
  onRetry,
  onShowDetails,
  onDismiss,
  onRemoveTask,
  onClearCompleted,
}: {
  tasks: UploadTask[];
  batch: UploadBatch | null;
  state: UploadPanelState;
  audioCount: number;
  onOrganizeAudio: () => void;
  onCancel: (task: UploadTask) => void;
  onRetry: (task: UploadTask) => void;
  onShowDetails: () => void;
  onDismiss: () => void;
  onRemoveTask: (task: UploadTask) => void;
  onClearCompleted: () => void;
}) {
  const audioCountId = useId();
  const visibleTasks = tasks;
  const completedCount = visibleTasks.filter(
    (task) => task.status === "done" || task.status === "restored",
  ).length;
  const failedCount = visibleTasks.filter((task) => task.status === "failed").length;
  const conflictCount = visibleTasks.filter(
    (task) => task.status === "conflict",
  ).length;
  const cancelledCount = visibleTasks.filter(
    (task) => task.status === "canceled",
  ).length;
  const finishedCount = completedCount + failedCount + conflictCount + cancelledCount;
  const displayTotal = batch?.scanCompleted
    ? batch.totalCount
    : (batch?.detectedCount ?? visibleTasks.length);
  const totalBytes = visibleTasks.reduce((sum, task) => sum + (task.total ?? 0), 0);
  const loadedBytes = visibleTasks.reduce((sum, task) => sum + task.loaded, 0);
  // バッチ全体の進捗は開始時に確定した件数を分母にする。
  // 完了行を非表示にしても分母が縮むと、全体進捗が実処理とずれて見えるため。
  const percent =
    batch && displayTotal > 0
      ? Math.round((finishedCount / displayTotal) * 100)
      : totalBytes
        ? Math.round((loadedBytes / totalBytes) * 100)
        : undefined;
  const hasCompleted = completedCount > 0;
  const organizeAction = audioCount > 0 && (
    <>
      <span id={audioCountId}>対象の音声 {audioCount}件</span>
      <Button
        type="button"
        variant="secondary"
        aria-describedby={audioCountId}
        onClick={onOrganizeAudio}
      >
        <Sparkles size={16} aria-hidden="true" />
        AIで素材を整理
      </Button>
    </>
  );
  if (state === "dismissed") return null;
  if (state === "completed") {
    return (
      <section
        className="upload-progress upload-progress-compact"
        aria-label="アップロード進捗"
      >
        <div>
          <h2>{finishedCount}件のアップロード処理が完了しました</h2>
          <span>
            成功: {completedCount}件{failedCount > 0 ? ` / 失敗: ${failedCount}件` : ""}
            {conflictCount > 0 ? ` / 確認待ち: ${conflictCount}件` : ""}
            {cancelledCount > 0 ? ` / キャンセル: ${cancelledCount}件` : ""}
          </span>
        </div>
        <div className="upload-progress-actions">
          {organizeAction}
          <Button type="button" variant="secondary" onClick={onShowDetails}>
            詳細を表示
          </Button>
          <Button type="button" variant="ghost" onClick={onDismiss}>
            閉じる
          </Button>
        </div>
      </section>
    );
  }
  return (
    <section className="upload-progress" aria-label="アップロード進捗">
      <div className="upload-progress-header">
        <div>
          <h2>
            {batch && !batch.scanCompleted
              ? "ファイルを確認しています"
              : "アップロード状況"}
          </h2>
          <span>
            {batch && !batch.scanCompleted
              ? `${batch.detectedCount}件検出済み`
              : `${finishedCount} / ${displayTotal} 件完了`}
          </span>
        </div>
        {hasCompleted ? (
          <div className="upload-progress-actions">
            {organizeAction}
            <Button type="button" variant="ghost" onClick={onClearCompleted}>
              完了済みを非表示
            </Button>
          </div>
        ) : null}
      </div>
      <ProgressBar percent={percent} />
      <ul>
        {visibleTasks.map((task) => (
          <li key={task.id}>
            <div>
              <strong>{task.fileName}</strong>
              <span>
                {formatSize(task.loaded)} / {formatSize(task.total)}{" "}
                {task.percent !== undefined ? `${task.percent}%` : ""}
              </span>
              <span>{uploadStatusText(task)}</span>
            </div>
            {task.status === "uploading" ? (
              <Button type="button" variant="ghost" onClick={() => onCancel(task)}>
                キャンセル
              </Button>
            ) : null}
            {task.status === "failed" || task.status === "canceled" ? (
              <Button type="button" variant="secondary" onClick={() => onRetry(task)}>
                再試行
              </Button>
            ) : null}
            {task.status === "done" || task.status === "restored" ? (
              <Button type="button" variant="ghost" onClick={() => onRemoveTask(task)}>
                削除
              </Button>
            ) : null}
            <ProgressBar percent={task.percent} />
            {task.error ? (
              <ErrorReportPanel error={task.error} onRetry={() => onRetry(task)} />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProgressBar({ percent }: { percent?: number }) {
  return (
    <div
      className="progress-bar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      role="progressbar"
    >
      <span style={{ width: `${percent ?? 100}%` }} />
    </div>
  );
}

function Preview({
  organizationId,
  item,
}: {
  organizationId: number | null;
  item: DriveItem;
}) {
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const stopMedia = useCallback(() => {
    const media = mediaRef.current;
    if (!media) return;
    media.pause();
    media.currentTime = 0;
    media.removeAttribute("src");
    media.load();
  }, []);

  useEffect(() => stopMedia, [stopMedia]);

  if (item.content_type?.startsWith("image/")) {
    return (
      <img
        className="preview-media"
        src={previewUrl(organizationId, item.id)}
        alt={item.name}
      />
    );
  }
  if (item.content_type === "application/pdf") {
    return (
      <iframe
        className="preview-frame"
        src={previewUrl(organizationId, item.id)}
        title={item.name}
      />
    );
  }
  if (item.content_type?.startsWith("video/")) {
    return (
      <video
        ref={(element) => {
          if (element) mediaRef.current = element;
        }}
        className="preview-media"
        src={streamUrl(organizationId, item.id)}
        controls
        preload="metadata"
      />
    );
  }
  return <p>このファイルはプレビューできません。ダウンロードして確認してください。</p>;
}

function isFile(item: DriveItem) {
  return item.item_type === "file";
}

function displayName(item: DriveItem) {
  if (item.item_type === "directory" || !item.extension) return item.name;
  return `${item.name}.${item.extension}`;
}

function formatDate(value?: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("ja-JP", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function formatSize(value?: number | null) {
  if (value === undefined || value === null) return "-";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function uploadStatusText(task: UploadTask) {
  if (task.status === "queued") return "待機中";
  if (task.status === "processing")
    return "アップロード完了。サーバーで処理しています。";
  if (task.status === "done") return "完了";
  if (task.status === "restored") return "ゴミ箱から復元済み";
  if (task.status === "conflict") return task.message ?? "確認が必要です";
  if (task.status === "failed") return task.message ?? "失敗";
  if (task.status === "canceled") return task.message ?? "キャンセルしました";
  return "アップロード中";
}

function isUploadBatchCompleted(batch: UploadBatch, tasks: UploadTask[]) {
  if (!batch.scanCompleted) return false;
  const batchTasks = tasks.filter((task) => task.batchId === batch.id);
  const succeededCount = batchTasks.filter(
    (task) => task.status === "done" || task.status === "restored",
  ).length;
  const failedCount = batchTasks.filter((task) => task.status === "failed").length;
  const conflictCount = batchTasks.filter((task) => task.status === "conflict").length;
  const cancelledCount = batchTasks.filter((task) => task.status === "canceled").length;
  return (
    succeededCount + failedCount + conflictCount + cancelledCount === batch.totalCount
  );
}

function restorePreviewPayload(
  preview: RestorePreviewResponse,
): RestorePreviewRequestItem[] {
  return preview.items.map((item) => ({
    itemId: item.itemId,
    resolution: item.after.resolution,
    destinationParentId: item.after.parentId,
    expectedName: item.after.name,
    expectedExistingItemId: item.existingItemId,
  }));
}

function restoreConflictLabel(item: RestorePreviewItem) {
  if (item.conflictType === "name_conflict_and_missing_parent")
    return "同名競合 / 親フォルダなし";
  if (item.conflictType === "name_conflict") return "同名競合";
  if (item.conflictType === "missing_parent") return "親フォルダなし";
  return "競合なし";
}

function restoreResolutionLabel(resolution: RestoreConflictResolution) {
  if (resolution === "trash_existing") return "現在の同名項目をゴミ箱へ移して復元";
  if (resolution === "restore") return "そのまま復元";
  if (resolution === "select_destination") return "別のフォルダを選択";
  if (resolution === "restore_to_root") return "ドライブのルートに復元";
  if (resolution === "skip") return "この項目をスキップ";
  return "自動リネームして復元";
}

function isNameConflict(error: unknown) {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    (error.code === "duplicate_name" || error.code === "name_conflict")
  );
}

function suggestedUploadName(
  error: unknown,
  file: File,
  items: DriveItem[],
  parentId: number | null,
) {
  if (
    error instanceof ApiError &&
    typeof error.safeDetails?.suggested_name === "string"
  ) {
    return error.safeDetails.suggested_name;
  }
  const existingFilenames = items
    .filter(
      (item) => (item.parent_id ?? null) === parentId && item.item_type === "file",
    )
    .map(displayName);
  return nextAvailableUploadName(file.name, existingFilenames);
}

function nextAvailableUploadName(filename: string, existingFilenames: string[]) {
  const match = /^(.*?)(\.[^.]+)?$/.exec(filename);
  const base = match?.[1] || filename;
  const extension = match?.[2] ?? "";
  const existing = new Set(existingFilenames);
  if (!existing.has(`${base}${extension}`)) return base;

  let index = 1;
  while (existing.has(`${base}（${index}）${extension}`)) {
    index += 1;
  }
  return `${base}（${index}）`;
}

function createUploadOperationId(prefix: string) {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

function relativePathSegments(file: File) {
  const relativePath = (file as File & { webkitRelativePath?: string })
    .webkitRelativePath;
  return (relativePath || file.name).split(/[\\/]+/).filter(Boolean);
}

function safeRelativePath(file: File) {
  return relativePathSegments(file).every(
    (part) =>
      part !== "." &&
      part !== ".." &&
      Array.from(part).every((char) => {
        const code = char.charCodeAt(0);
        return code > 31 && code !== 127;
      }),
  );
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "処理に失敗しました。";
}

function isUnauthorizedError(error: unknown) {
  if (error instanceof ApiError) return error.status === 401;
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error as { status?: unknown }).status === 401
  );
}

function hasFiles(dataTransfer: DataTransfer) {
  return Array.from(dataTransfer.types).includes("Files");
}

function hasDirectoryEntry(dataTransfer: DataTransfer) {
  return Array.from(dataTransfer.items).some((item) => {
    const entryItem = item as DataTransferItem & {
      webkitGetAsEntry?: () => unknown;
    };
    const entry = entryItem.webkitGetAsEntry?.();
    return isBrowserFileSystemEntry(entry) && entry.isDirectory;
  });
}

function dragMovePayload(dataTransfer: DataTransfer) {
  const raw = dataTransfer.getData(DRIVE_ITEM_MIME);
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (isDragMovePayload(parsed)) {
      return { itemIds: parsed.itemIds };
    }
  } catch {
    return null;
  }

  return null;
}

function isDragMovePayload(value: unknown): value is { itemIds: number[] } {
  if (typeof value !== "object" || value === null || !("itemIds" in value)) {
    return false;
  }
  const itemIds = value.itemIds;
  return Array.isArray(itemIds) && itemIds.every((id) => Number.isInteger(id));
}

function isNoDragTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  const interactive = target.closest(
    "button, a, input, select, textarea, [role='button'], [data-no-drag]",
  );
  const centralAction = target.closest(".drive-item-info-action");
  if (centralAction) return Boolean(interactive && interactive !== centralAction);
  return Boolean(interactive);
}

function moveDestinationDisabledReason(
  movingItems: DriveItem[],
  destinationId: number | null,
  destinationBreadcrumbs: Breadcrumb[],
) {
  if (movingItems.some((item) => item.id === destinationId)) {
    return "移動対象自身へは移動できません。";
  }
  if (movingItems.every((item) => (item.parent_id ?? null) === destinationId)) {
    return "現在と同じ場所です。";
  }

  const movingDirectoryIds = new Set(
    movingItems.filter((item) => item.item_type === "directory").map((item) => item.id),
  );
  if (
    destinationId !== null &&
    destinationBreadcrumbs.some(
      (crumb) => crumb.id !== null && movingDirectoryIds.has(crumb.id),
    )
  ) {
    return "フォルダーを自身の配下へは移動できません。";
  }

  return null;
}

async function filesFromDataTransfer(
  dataTransfer: DataTransfer,
  options: { onFileDetected?: (count: number) => void } = {},
) {
  const entries: BrowserFileSystemEntry[] = [];
  for (const item of Array.from(dataTransfer.items)) {
    const entryItem = item as DataTransferItem & {
      webkitGetAsEntry?: () => unknown;
    };
    const entry = entryItem.webkitGetAsEntry?.();
    if (isBrowserFileSystemEntry(entry)) entries.push(entry);
  }

  if (entries.some((entry) => entry.isDirectory)) {
    let detectedCount = 0;
    const files = await Promise.all(
      entries.map((entry) =>
        filesFromEntry(entry, "", () => {
          detectedCount += 1;
          options.onFileDetected?.(detectedCount);
        }),
      ),
    );
    return files.flat();
  }

  if (dataTransfer.items.length > 0) {
    return Array.from(dataTransfer.items)
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
  }

  return Array.from(dataTransfer.files);
}

type BrowserFileSystemEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
};

function isBrowserFileSystemEntry(value: unknown): value is BrowserFileSystemEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "isFile" in value &&
    "isDirectory" in value &&
    "name" in value
  );
}

type BrowserFileSystemFileEntry = BrowserFileSystemEntry & {
  file: (success: (file: File) => void, failure: (error: DOMException) => void) => void;
};

type BrowserFileSystemDirectoryEntry = BrowserFileSystemEntry & {
  createReader: () => {
    readEntries: (
      success: (entries: BrowserFileSystemEntry[]) => void,
      failure: (error: DOMException) => void,
    ) => void;
  };
};

async function filesFromEntry(
  entry: BrowserFileSystemEntry,
  parentPath: string,
  onFileDetected?: () => void,
): Promise<File[]> {
  const path = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as BrowserFileSystemFileEntry).file(resolve, reject);
    });
    Object.defineProperty(file, "webkitRelativePath", {
      value: path,
      configurable: true,
    });
    onFileDetected?.();
    return [file];
  }

  const directory = entry as BrowserFileSystemDirectoryEntry;
  const reader = directory.createReader();
  const files: File[] = [];

  while (true) {
    // Chromium系ではreadEntries()が一度に最大100件程度しか返さないため、空になるまで読む。
    const chunk = await new Promise<BrowserFileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (chunk.length === 0) break;
    const nestedFiles = await Promise.all(
      chunk.map((child) => filesFromEntry(child, path, onFileDetected)),
    );
    files.push(...nestedFiles.flat());
  }

  return files;
}
