import { X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";

import { repeatsSuspensionNotice } from "../serviceStatus/serviceStatus";
import { IconButton } from "./IconButton";

type Toast = {
  id: number;
  message: string;
  tone: "success" | "danger" | "info" | "warn";
};

type ToastContextValue = {
  show: (toast: Omit<Toast, "id">) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

/** pinned には、自動では消えない通知を渡す。 */
export function ToastProvider({
  children,
  pinned,
}: {
  children: React.ReactNode;
  pinned?: React.ReactNode;
}) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const remove = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback(
    (toast: Omit<Toast, "id">) => {
      if (repeatsSuspensionNotice(toast.message)) return;
      const id = Date.now() + Math.random();
      setToasts((current) => [...current, { ...toast, id }]);
      window.setTimeout(() => remove(id), toast.tone === "danger" ? 6500 : 4200);
    },
    [remove],
  );

  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
        {pinned}
        {toasts.map((toast) => (
          <div className={`toast toast-${toast.tone}`} key={toast.id}>
            <span>{toast.message}</span>
            <IconButton label="通知を閉じる" onClick={() => remove(toast.id)}>
              <X size={16} aria-hidden="true" />
            </IconButton>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}
