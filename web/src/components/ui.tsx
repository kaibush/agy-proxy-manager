import { useEffect, type ReactNode } from "react";
import { Globe2, X } from "lucide-react";
import { useApp, statusLabel } from "../context";

export function Badge({ status }: { status: string }) {
  const { t } = useApp();
  return (
    <span
      className={`badge ${status === "verified" || status === "succeeded" ? "good" : status === "running" || status === "queued" ? "blue" : status === "untested" ? "neutral" : "warn"}`}
    >
      <span className="badge-dot" />
      {statusLabel(status, t)}
    </span>
  );
}

export function Logo() {
  return (
    <span className="logo-icon">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <path d="m8 24 8-16 8 16M11.5 18h9" />
      </svg>
    </span>
  );
}

export function Empty({
  icon: Icon = Globe2,
  title,
  description,
  children,
}: {
  icon?: typeof Globe2;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={27} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {children}
    </div>
  );
}

export function Modal({
  title,
  description,
  children,
  onClose,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

export function PageTitle({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="title-actions">{children}</div>
    </div>
  );
}
