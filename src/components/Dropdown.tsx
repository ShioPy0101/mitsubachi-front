import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import { createPortal } from "react-dom";

const viewportPadding = 8;
const anchorOffset = 6;

type DropdownProps = ComponentPropsWithoutRef<"div"> & {
  anchor: HTMLElement;
  trigger?: HTMLElement;
  initialFocus?: string;
  onClose: () => void;
};

export function Dropdown({
  anchor,
  trigger = anchor,
  initialFocus,
  onClose,
  onKeyDown,
  className,
  children,
  ...props
}: DropdownProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  }>();

  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const update = () => {
      const anchorRect = anchor.getBoundingClientRect();
      const rect = menu.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight =
        document.documentElement.clientHeight || window.innerHeight;
      const height = Math.max(
        rect.height,
        menu.scrollHeight + menu.offsetHeight - menu.clientHeight,
      );
      const belowTop = Math.max(viewportPadding, anchorRect.bottom + anchorOffset);
      const aboveBottom = Math.min(
        viewportHeight - viewportPadding,
        anchorRect.top - anchorOffset,
      );
      const below = viewportHeight - viewportPadding - belowTop;
      const above = aboveBottom - viewportPadding;
      const opensUp = height > below && above > below;
      const maxHeight = Math.max(0, opensUp ? above : below);
      const top = opensUp ? aboveBottom - Math.min(height, maxHeight) : belowTop;
      const left =
        anchorRect.left >= 0 && anchorRect.left + rect.width <= viewportWidth
          ? anchorRect.left
          : Math.max(
              viewportPadding,
              Math.min(anchorRect.left, viewportWidth - rect.width - viewportPadding),
            );
      setPosition((previous) =>
        previous?.left === left &&
        previous.top === top &&
        previous.maxHeight === maxHeight
          ? previous
          : { left, top, maxHeight },
      );
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(anchor);
    observer?.observe(menu);
    for (const element of menu.children) observer?.observe(element);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      observer?.disconnect();
    };
  }, [anchor]);

  useEffect(() => {
    const target = initialFocus
      ? ref.current?.querySelector<HTMLElement>(initialFocus)
      : ref.current;
    target?.focus({ preventScroll: true });
  }, [initialFocus]);

  useEffect(() => {
    const closeOnPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        !(target instanceof Node) ||
        ref.current?.contains(target) ||
        anchor.contains(target)
      )
        return;
      onClose();
    };
    document.addEventListener("pointerdown", closeOnPointerDown);
    return () => document.removeEventListener("pointerdown", closeOnPointerDown);
  }, [anchor, onClose]);

  return createPortal(
    <div
      {...props}
      ref={ref}
      className={`item-menu anchored-dropdown${className ? ` ${className}` : ""}`}
      tabIndex={-1}
      style={{ position: "fixed", ...position }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          trigger.focus({ preventScroll: true });
          return;
        }
        onKeyDown?.(event);
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
