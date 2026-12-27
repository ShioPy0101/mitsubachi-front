import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "../components/Button";
import { FieldError } from "../components/FieldError";
import { useToast } from "../components/ToastProvider";
import { login, registerByInvite } from "./api";
import type { AuthFormProps } from "./authForm";

const emailSchema = z.object({
  email: z.string().email("メールアドレスを入力してください。"),
  displayName: z.string().max(50, "表示名は50文字以内で入力してください。").optional(),
});

type EmailFormValues = z.infer<typeof emailSchema>;

/** メールアドレスでのログインと新規登録。確認メールを送るところまでを受け持つ。 */
export function EmailAuthForm({
  id,
  mode,
  resolveInviteCode,
  onInvitationError,
  sentNotice,
}: AuthFormProps & {
  /** 登録の確認メールを送った後の案内。先頭に宛先を付けて示す。 */
  sentNotice?: string;
}) {
  const toast = useToast();
  const form = useForm<EmailFormValues>({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: "", displayName: "" },
  });
  const mutation = useMutation({
    mutationFn: ({
      email,
      displayName,
      inviteCode,
    }: EmailFormValues & { inviteCode?: string }) =>
      mode === "login"
        ? login(email)
        : registerByInvite(email, inviteCode ?? "", displayName ?? ""),
    // 送った値には招待コードが入る。画面を離れた後もキャッシュに残さない。
    gcTime: 0,
    onSuccess: () => {
      toast.show({
        tone: "success",
        message: "メールを送信しました。受信したリンクから続行してください。",
      });
    },
    onError: (error) => {
      if (onInvitationError(error)) return;
      toast.show({
        tone: "danger",
        message: error instanceof Error ? error.message : "送信に失敗しました。",
      });
    },
  });
  // ログインでは、登録の有無を推測できないようサーバーが常に同じ応答を返すため、送信済みとは示さない。
  const sentEmail =
    mode === "register" && mutation.isSuccess ? mutation.variables.email : null;

  return (
    <form
      id={id}
      className="form-stack"
      noValidate
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          const inviteCode = resolveInviteCode();
          if (inviteCode === null) return;
          mutation.mutate({ ...values, inviteCode });
        })(event)
      }
    >
      <p>入力したメールアドレスに確認メールを送信します。</p>
      <label className="field">
        <span>メールアドレス</span>
        <input
          type="email"
          autoComplete="email"
          aria-invalid={Boolean(form.formState.errors.email)}
          {...form.register("email")}
        />
        <FieldError error={form.formState.errors.email?.message} />
      </label>
      {mode === "register" ? (
        <label className="field">
          <span>表示名</span>
          <input
            type="text"
            autoComplete="name"
            aria-invalid={Boolean(form.formState.errors.displayName)}
            {...form.register("displayName")}
          />
          <FieldError error={form.formState.errors.displayName?.message} />
        </label>
      ) : null}
      <Button type="submit" loading={mutation.isPending}>
        <Mail size={16} aria-hidden="true" />
        {sentEmail ? "メールを再送信" : "メールを送信"}
      </Button>
      {sentEmail ? (
        <p role="status">
          {sentEmail} {sentNotice}
        </p>
      ) : null}
    </form>
  );
}
