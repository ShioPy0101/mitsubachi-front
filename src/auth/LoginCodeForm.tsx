import { LogIn } from "lucide-react";
import { useState } from "react";

import { Button } from "../components/Button";
import { FieldError } from "../components/FieldError";
import { verifyLoginCode } from "./api";
import { forgetLoginRequest } from "./loginRequest";
import { useCompleteAuthentication } from "./useCompleteAuthentication";

/**
 * メールのリンクを開く代わりに、確認コードでこの画面にログインする。
 * iOS のホーム画面のアプリや、メールを別の端末で受け取る場合に使う。
 */
export function LoginCodeForm() {
  const [code, setCode] = useState("");
  const mutation = useCompleteAuthentication(async (input: string) => {
    const verification = await verifyLoginCode(input);
    forgetLoginRequest();
    return verification;
  });

  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (code.trim()) mutation.mutate(code);
      }}
    >
      <label className="field">
        <span>メールに記載の確認コード</span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            if (mutation.isError) mutation.reset();
          }}
          aria-invalid={mutation.isError}
        />
        <FieldError error={mutation.error?.message} />
      </label>
      <Button
        type="submit"
        variant="secondary"
        disabled={!code.trim()}
        loading={mutation.isPending}
      >
        <LogIn size={16} aria-hidden="true" />
        確認コードでログイン
      </Button>
    </form>
  );
}
