import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, Play, UploadCloud, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { canUseSystemAdmin } from "../../auth/permissions";
import { useAuth } from "../../auth/useAuth";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { IconButton } from "../../components/IconButton";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { Modal } from "../../components/Modal";
import { useToast } from "../../components/ToastProvider";
import { errorMessage } from "../../api/errors";
import { bulkMove, driveKeys } from "../../drive/api";
import { formatStorage } from "../../storage/storageUnits";
import { AudioNamingSettings } from "../AudioNamingSettings";
import { AudioOrganizingProgress } from "../AudioOrganizingProgress";
import { AudioRunSettingsPanel } from "../AudioRunSettingsPanel";
import { audioFileAccept, type AudioOrganizingOptions } from "../audioJobs";
import {
  fallbackAudioLimits,
  formatAudioBytes,
  type AudioLimits,
} from "../audioLimits";
import {
  canStartOrganizing,
  readOnlyReason,
  useAudioPreferences,
} from "../audioPreferences";
import {
  audioRunDoesNothing,
  canPlaceByContent,
  normalizeAudioRunSettings,
  useBrowserCapability,
  useStoredAudioRunSettings,
  type AudioRunSettings,
} from "../audioRunSettings";
import { audioSubmissionKeys } from "../audioSubmissions";
import { OptionCard } from "../OptionCard";
import {
  ContentFolderFigure,
  OneFolderFigure,
  SameFolderFigure,
} from "../optionFigures";
import { useAudioOrganizing } from "../useAudioOrganizing";
import { readBatchHandoff, takeDeviceFiles } from "./batchHandoff";
import { DriveJobHistory } from "./DriveJobHistory";
import { DrivePicker, type FolderChoice } from "./DrivePicker";
import {
  SubmissionHistory,
  SubmissionUsageText,
  useSubmissions,
} from "./SubmissionHistory";
import { useBatchSources, type BatchSource } from "./useBatchSources";
import { useFileDrop } from "./useFileDrop";
import "./batchProcessing.css";

export function BatchProcessingPage() {
  const organizationId = Number(useParams().organizationId);
  const preferences = useAudioPreferences(
    Number.isSafeInteger(organizationId) && organizationId > 0 ? organizationId : null,
  );
  const options = preferences.data?.audio_organizing;
  return (
    <section className="batch-page">
      <div className="page-header">
        <h1>素材整理AI</h1>
        <p className="field-hint">
          複数の音声をまとめて、発話の検出・文字起こし・整理まで行います。
        </p>
      </div>
      {preferences.isPending ? (
        <LoadingIndicator label="設定を読み込んでいます" />
      ) : preferences.isLoadingError ? (
        // 取り直しの失敗では、読み込み済みの設定で画面を保ち、入力中の内容を消さない。
        <ErrorState
          message={errorMessage(preferences.error)}
          onRetry={() => void preferences.refetch()}
        />
      ) : options ? (
        <BatchWorkspace
          // 選んだ音声と進捗を、組織をまたいで持ち越さない。
          key={organizationId}
          organizationId={organizationId}
          options={options}
          canStart={canStartOrganizing(preferences.data, "batch")}
          limits={preferences.data.limits ?? fallbackAudioLimits}
          maxSources={preferences.data.batch_max_sources ?? undefined}
          naming={
            // 名前を付けるのは素材の解析なので、使わない組織には出さない。
            options.gemini && preferences.data.can_manage
              ? (preferences.data.naming_examples ?? undefined)
              : undefined
          }
        />
      ) : preferences.data.enabled ? (
        <ReadOnlyWorkspace
          key={organizationId}
          organizationId={organizationId}
          reason={readOnlyReason(preferences.data)}
        />
      ) : (
        <EmptyState
          title="この組織では利用できません"
          description="AI素材整理の利用は、システム管理者が設定します。"
        />
      )}
    </section>
  );
}

// 所属していない組織や、AI 機能が無効な組織を開いたシステム管理者の画面。
// 処理を動かす useAudioOrganizing を使わず、ほかの人のブラウザ処理を引き継いだり中断したりしないようにする。
function ReadOnlyWorkspace({
  organizationId,
  reason,
}: {
  organizationId: number;
  reason?: string;
}) {
  const { user } = useAuth();
  const submissions = useSubmissions(organizationId, user?.id);
  return (
    <>
      <p className="form-message form-message-info">{reason}</p>
      <SubmissionHistory organizationId={organizationId} query={submissions} />
      <DriveJobHistory organizationId={organizationId} />
    </>
  );
}

function BatchWorkspace({
  organizationId,
  options,
  canStart,
  limits,
  maxSources = limits.max_sources,
  naming,
}: {
  organizationId: number;
  options: AudioOrganizingOptions;
  canStart: boolean;
  limits: AudioLimits;
  maxSources?: number;
  // 変更できる利用者にだけ渡す、希望する素材名の一覧。
  naming?: string[];
}) {
  const { user } = useAuth();
  const capability = useBrowserCapability();
  const controller = useAudioOrganizing(
    organizationId,
    user?.id,
    options,
    limits,
    "batch",
  );
  const submissions = useSubmissions(organizationId, user?.id);
  return (
    <>
      {canStart ? (
        <BatchForm
          organizationId={organizationId}
          options={options}
          limits={limits}
          maxSources={maxSources}
          controller={controller}
          submissions={submissions}
        />
      ) : (
        <p className="form-message form-message-warn">
          この組織では、新しい一括処理を始められません。過去の処理の確認はできます。
        </p>
      )}
      {naming && (
        <AudioNamingSettings organizationId={organizationId} examples={naming} />
      )}
      <AudioOrganizingProgress
        organizationId={organizationId}
        controller={controller}
        capability={capability}
        uploads={[]}
        onDismissInactiveUploads={() => {}}
        showFinished
      />
      {controller.hasHiddenProgress && (
        <Button type="button" variant="ghost" onClick={controller.showProgress}>
          処理の進捗を表示
        </Button>
      )}
      <SubmissionHistory
        organizationId={organizationId}
        query={submissions}
        controller={controller}
      />
      {canUseSystemAdmin(user) && <DriveJobHistory organizationId={organizationId} />}
    </>
  );
}

function BatchForm({
  organizationId,
  options,
  limits,
  maxSources,
  controller,
  submissions,
}: {
  organizationId: number;
  options: AudioOrganizingOptions;
  limits: AudioLimits;
  maxSources: number;
  controller: ReturnType<typeof useAudioOrganizing>;
  submissions: ReturnType<typeof useSubmissions>;
}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const toast = useToast();
  const capability = useBrowserCapability();
  const fileInput = useRef<HTMLInputElement>(null);
  const [picker, setPicker] = useState<"audio" | "folder" | null>(null);
  // null は、ドライブの音声を今のフォルダのまま扱う（端末の音声はドライブの直下に置く）。
  const [folder, setFolder] = useState<FolderChoice | null>(null);
  const { saved, save } = useStoredAudioRunSettings(organizationId, user?.id, "batch");
  const settings = useMemo(
    () => normalizeAudioRunSettings(options, capability, saved),
    [options, capability, saved],
  );
  const [placeByContent, setPlaceByContent] = useState(false);
  const [placementNotice, setPlacementNotice] = useState("");
  const canPlace = canPlaceByContent(options);
  // 内容から保存先を選ぶには素材解析が要る。組織の設定が変わって使えなくなったときも、元のフォルダに戻す。
  const byContent = placeByContent && canPlace && settings.scope === "full";
  const run: AudioRunSettings = { ...settings, placeByContent: byContent };
  const chooseDestination = (next: FolderChoice | null, content = false) => {
    setFolder(next);
    setPlaceByContent(content);
    setPlacementNotice("");
  };
  const changeSettings = (next: AudioRunSettings) => {
    save(normalizeAudioRunSettings(options, capability, next));
    if (byContent && next.scope !== "full") {
      setPlaceByContent(false);
      setPlacementNotice(
        "素材解析を無効にしたため、保存先を「それぞれの音声と同じフォルダ」に戻しました。",
      );
    } else setPlacementNotice("");
  };
  const batch = useBatchSources(organizationId, user?.id, {
    maxSources,
    maxBytes: limits.max_source_bytes,
  });
  const { sources } = batch;
  const location = useLocation();
  const navigate = useNavigate();
  const receivedState = useRef<unknown>(null);
  useEffect(() => {
    const items = readBatchHandoff(location.state, organizationId);
    if (!items || receivedState.current === location.state) return;
    receivedState.current = location.state;
    batch.addItems(items, { keepOverLimit: true });
    // 履歴の state は再読み込みでも残る。一覧から外した音声や開始済みの音声を足し直さないよう、受け取ったら消す。
    void navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: null },
    );
  }, [batch, location, navigate, organizationId]);
  // 応答を失って同じ内容を送り直すときは同じIDを使い、二重に始めたり回数を使ったりしないようにする。
  const attempt = useRef<{ content: string; id: string }>();

  const start = useMutation({
    mutationFn: async () => {
      const items = sources.flatMap(({ item }) => (item ? [item] : []));
      if (folder) {
        const moving = items
          .filter(({ parent_id }) => (parent_id ?? null) !== folder.id)
          .map(({ id }) => id);
        if (moving.length) {
          await bulkMove(organizationId, moving, folder.id);
          batch.setParent(moving, folder.id);
          void client.invalidateQueries({ queryKey: driveKeys.all(organizationId) });
        }
      }
      const ids = items.map(({ id }) => id);
      const content = JSON.stringify([[...ids].sort((a, b) => a - b), run]);
      if (attempt.current?.content !== content)
        attempt.current = { content, id: crypto.randomUUID() };
      if (!(await controller.startSubmission(items, run, attempt.current.id))) return;
      attempt.current = undefined;
      batch.removeItems(ids);
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
    onSettled: () =>
      client.invalidateQueries({
        queryKey: audioSubmissionKeys.all(organizationId, user?.id),
      }),
  });

  const usage = submissions.data?.pages[0]?.usage;
  const failed = sources.some(({ upload }) => upload?.status === "failed");
  const oversized = sources.find(
    ({ item }) => (item?.file_size ?? 0) > limits.max_source_bytes,
  );
  const blocked =
    usage?.remaining === 0
      ? "本日の実行回数の上限に達しています。"
      : sources.length === 0
        ? "音声を追加してください。"
        : batch.uploading
          ? "アップロードが終わると開始できます。"
          : failed
            ? "アップロードに失敗した音声を、再試行するか一覧から外してください。"
            : sources.length > maxSources
              ? `一度に処理できる音声は ${maxSources} 件までです。`
              : oversized
                ? `1ファイル${formatAudioBytes(limits.max_source_bytes)}までです。「${oversized.name}」を一覧から外してください。`
                : sources.some(
                      ({ item }) => item && controller.activeSources.has(item.id),
                    )
                  ? "処理中の音声が含まれています。一覧から外すか、完了までお待ちください。"
                  : audioRunDoesNothing(run)
                    ? "処理内容で、素材の分割か内容の解析を選んでください。"
                    : undefined;

  const split = settings.output === "split";

  const addDeviceFiles = (files: File[]) => {
    if (files.length) batch.addFiles(files, folder?.id ?? null);
  };
  const drop = useFileDrop(addDeviceFiles, start.isPending);
  const receiveFiles = useRef(addDeviceFiles);
  useEffect(() => {
    // StrictMode の確認用の取り外しで、始めたアップロードが止まらないよう、画面が落ち着いてから受け取る。
    const timer = window.setTimeout(() =>
      receiveFiles.current(takeDeviceFiles(organizationId)),
    );
    return () => window.clearTimeout(timer);
  }, [organizationId]);

  return (
    <div className="batch-form">
      <section aria-labelledby="batch-sources-title">
        <h2 id="batch-sources-title">1. 音声を選ぶ</h2>
        <div
          className={`batch-dropzone${drop.active ? " batch-dropzone-active" : ""}`}
          role="group"
          aria-label="音声の追加"
          {...drop.handlers}
        >
          <p role="status">
            {drop.active
              ? "ドロップして音声を追加"
              : "ここに音声ファイルをドラッグ＆ドロップ（複数可）"}
          </p>
          <div className="action-row">
            <Button
              type="button"
              variant="secondary"
              disabled={start.isPending}
              onClick={() => fileInput.current?.click()}
            >
              <UploadCloud size={16} aria-hidden="true" />
              端末から追加
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={start.isPending}
              onClick={() => setPicker("audio")}
            >
              <FolderOpen size={16} aria-hidden="true" />
              ドライブから選ぶ
            </Button>
            <input
              ref={fileInput}
              className="visually-hidden"
              type="file"
              multiple
              tabIndex={-1}
              aria-label="一括処理する音声ファイル"
              accept={audioFileAccept}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                addDeviceFiles(files);
              }}
            />
          </div>
        </div>
        <p className="field-hint">
          MP3・WAV・FLACを {maxSources} 件まで選べます。端末の音声は追加した時点で「
          {folder?.name ?? "ドライブ"}」に保存されます。
        </p>
        {sources.length > 0 && (
          <ul className="batch-sources" aria-label="処理する音声">
            {sources.map((source) => (
              <SourceRow
                key={source.key}
                source={source}
                busy={start.isPending}
                onRemove={() => batch.remove(source.key)}
                onRetry={() => batch.retry(source.key)}
              />
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="batch-settings-title">
        <h2 id="batch-settings-title">2. 処理内容を決める</h2>
        <AudioRunSettingsPanel
          options={options}
          settings={settings}
          onChange={changeSettings}
        />
      </section>
      <section aria-labelledby="batch-destination-title">
        <h2 id="batch-destination-title">3. 保存先を決める</h2>
        <div className="option-choices-container">
          <div
            className="option-choices option-choices-3"
            role="radiogroup"
            aria-labelledby="batch-destination-title"
          >
            <OptionCard
              type="radio"
              name="batch-destination"
              label="それぞれの音声と同じフォルダ"
              description="元の場所に保存します。"
              figure={<SameFolderFigure split={split} />}
              checked={folder === null && !byContent}
              onChange={() => chooseDestination(null)}
            />
            <OptionCard
              type="radio"
              name="batch-destination"
              label="1つのフォルダに集める"
              description="指定した場所に保存します。"
              figure={<OneFolderFigure split={split} />}
              checked={folder !== null}
              onChange={() => setPicker("folder")}
            />
            <OptionCard
              type="radio"
              name="batch-destination"
              label="既存フォルダに振り分ける"
              description="内容に合う場所に保存します。"
              figure={<ContentFolderFigure split={split} />}
              checked={byContent}
              disabled={!canPlace}
              onChange={() => {
                chooseDestination(null, true);
                if (settings.scope === "full") return;
                save(
                  normalizeAudioRunSettings(options, capability, {
                    ...settings,
                    scope: "full",
                  }),
                );
                setPlacementNotice(
                  "保存先の振り分けに必要な素材解析を有効にしました。",
                );
              }}
            />
          </div>
        </div>
        {byContent && (
          <p className="field-hint">
            新しいフォルダは作成しません。該当するフォルダがない場合は、ドライブ直下に保存します。
          </p>
        )}
        {!canPlace && (
          <p className="field-hint">
            既存フォルダへの振り分けは組織の設定で利用できません。
          </p>
        )}
        <p className="field-hint batch-destination-notice" role="status">
          {placementNotice}
        </p>
        {folder && (
          <p className="batch-destination">
            <span>
              保存先：<strong>{folder.name}</strong>
            </span>
            <Button type="button" variant="ghost" onClick={() => setPicker("folder")}>
              変更
            </Button>
            <small>開始すると、選んだ音声もこのフォルダに移動します。</small>
          </p>
        )}
      </section>
      <div className="batch-start">
        <SubmissionUsageText usage={usage} />
        <Button
          type="button"
          loading={start.isPending}
          disabled={!!blocked}
          aria-describedby="batch-start-note"
          onClick={() => start.mutate()}
        >
          <Play size={16} aria-hidden="true" />
          {sources.length > 0
            ? `${sources.length}件の一括処理を開始`
            : "一括処理を開始"}
        </Button>
        <p id="batch-start-note" className="field-hint" role="status">
          {blocked ?? "開始するまで、文字起こしなどのAI処理は行いません。"}
        </p>
      </div>
      <Modal
        open={picker !== null}
        title={picker === "folder" ? "保存先を選ぶ" : "ドライブから音声を選ぶ"}
        onClose={() => setPicker(null)}
      >
        {picker && (
          <DrivePicker
            key={picker}
            organizationId={organizationId}
            target={picker}
            excludedIds={sources.flatMap(({ item }) => (item ? [item.id] : []))}
            onPickItems={(items) => {
              if (batch.addItems(items)) setPicker(null);
            }}
            onPickFolder={(next) => {
              chooseDestination(next);
              setPicker(null);
            }}
          />
        )}
      </Modal>
    </div>
  );
}

function SourceRow({
  source,
  busy,
  onRemove,
  onRetry,
}: {
  source: BatchSource;
  busy: boolean;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const { upload } = source;
  return (
    <li>
      <span className="batch-source-name" title={source.name}>
        {source.name}
      </span>
      <span className="batch-source-state">
        {upload?.status === "failed" ? (
          <span role="alert">失敗：{upload.message}</span>
        ) : upload?.status === "waiting" ? (
          "アップロード待ち"
        ) : upload ? (
          `${upload.message ?? "アップロード中"} ${upload.percent}%`
        ) : source.size != null ? (
          formatStorage(source.size)
        ) : null}
      </span>
      {upload?.status === "failed" && (
        <Button type="button" variant="ghost" disabled={busy} onClick={onRetry}>
          再試行
        </Button>
      )}
      <IconButton
        label={`${source.name}を一覧から外す`}
        disabled={busy}
        onClick={onRemove}
      >
        <X size={16} aria-hidden="true" />
      </IconButton>
    </li>
  );
}
