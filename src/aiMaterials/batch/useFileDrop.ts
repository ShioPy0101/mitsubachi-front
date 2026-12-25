import { useEffect, useRef, useState, type DragEvent } from "react";

const hasFiles = (transfer: DataTransfer | null) =>
  !!transfer && Array.from(transfer.types).includes("Files");

// 端末のファイルのドロップを受ける領域。受け取った後の形式・件数・容量の確認は onFiles に任せる。
export function useFileDrop(onFiles: (files: File[]) => void, disabled: boolean) {
  const [active, setActive] = useState(false);
  // 子要素の境界を越えるたびに enter と leave が届くので、入れ子の深さで内外を判断する。
  const depth = useRef(0);

  // 領域を外してドロップすると、ブラウザーがファイルを開いて選択中の音声や送信を失う。
  useEffect(() => {
    const preventOpen = (event: globalThis.DragEvent) => {
      if (hasFiles(event.dataTransfer)) event.preventDefault();
    };
    window.addEventListener("dragover", preventOpen);
    window.addEventListener("drop", preventOpen);
    return () => {
      window.removeEventListener("dragover", preventOpen);
      window.removeEventListener("drop", preventOpen);
    };
  }, []);

  const handlers = {
    onDragEnter: (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      depth.current += 1;
      setActive(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = disabled ? "none" : "copy";
    },
    onDragLeave: (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setActive(false);
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      depth.current = 0;
      setActive(false);
      if (!disabled) onFiles(Array.from(event.dataTransfer.files));
    },
  };
  return { active: active && !disabled, handlers };
}
