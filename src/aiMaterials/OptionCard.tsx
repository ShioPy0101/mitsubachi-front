import type { ComponentPropsWithoutRef, ReactNode } from "react";
import "./optionCards.css";

/** 図解付きの選択肢。カード全体が label なので、どこを押しても選べる。 */
export function OptionCard({
  label,
  figure,
  ...input
}: ComponentPropsWithoutRef<"input"> & {
  type: "radio" | "checkbox";
  label: string;
  figure: ReactNode;
}) {
  return (
    <label className="option-card">
      {figure}
      <span className="option-card-label">
        <input {...input} />
        {label}
      </span>
    </label>
  );
}
