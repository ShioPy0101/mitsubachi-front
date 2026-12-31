import { useId, type ComponentPropsWithoutRef, type ReactNode } from "react";
import "./optionCards.css";

/** 図解付きの選択肢。カード全体が label なので、どこを押しても選べる。 */
export function OptionCard({
  type,
  label,
  description,
  figure,
  ...input
}: ComponentPropsWithoutRef<"input"> & {
  type: "radio" | "checkbox";
  label: ReactNode;
  description?: string;
  figure: ReactNode;
}) {
  const id = useId();
  // 説明文は選択肢の名前に含めず、補足として読み上げる。
  const name = (
    <span className="option-card-label">
      <input
        type={type}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-description` : undefined}
        {...input}
      />
      <span id={`${id}-label`}>{label}</span>
      {description && (
        <span id={`${id}-description`} className="option-card-description">
          {description}
        </span>
      )}
    </span>
  );
  return (
    <label className={`option-card option-card-${type}`}>
      {type === "radio" ? (
        <>
          {figure}
          {name}
        </>
      ) : (
        <>
          {name}
          {figure}
        </>
      )}
    </label>
  );
}
