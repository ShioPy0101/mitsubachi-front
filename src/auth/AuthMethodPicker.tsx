export type AuthMethod = "email" | "discord";

const labels: Record<AuthMethod, string> = {
  email: "メールアドレス",
  discord: "Discord",
};

/** 認証方式を選ぶ。選べる方式が1つだけのときは、呼び出し側で出さない。 */
export function AuthMethodPicker({
  legend,
  methods,
  value,
  onChange,
}: {
  legend: string;
  methods: AuthMethod[];
  value: AuthMethod | null;
  onChange: (method: AuthMethod) => void;
}) {
  return (
    <fieldset className="form-group">
      <legend>{legend}</legend>
      <div className="auth-methods">
        {methods.map((method) => (
          <label key={method} className="auth-method">
            <input
              type="radio"
              name="auth-method"
              checked={value === method}
              onChange={() => onChange(method)}
            />
            <span>{labels[method]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
