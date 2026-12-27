import type { ComponentPropsWithoutRef, ReactNode } from "react";
import "./optionCards.css";

/** 図解付きの選択肢。カード全体が label なので、どこを押しても選べる。 */
export function OptionCard({
  type,
  label,
  figure,
  ...input
}: ComponentPropsWithoutRef<"input"> & {
  type: "radio" | "checkbox";
  label: string;
  figure: ReactNode;
}) {
  const name = (
    <span className="option-card-label">
      <input type={type} {...input} />
      {label}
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
