import { useEffect, type ReactNode } from "react";
import { Radio, X } from "lucide-react";
import { useApp, statusLabel } from "../context";

export function Badge({ status }: { status: string }) {
  const { t } = useApp();
  const tone =
    status === "verified" || status === "succeeded" || status === "reachable"
      ? "good"
      : status === "running" || status === "queued"
        ? "live"
        : status === "untested" || status === "skipped"
          ? "neutral"
          : "warn";
  return (
    <span className={`badge ${tone}`}>
      <span className="badge-dot" />
      {statusLabel(status, t)}
    </span>
  );
}

export function Logo() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 32 32">
        <path d="M9 23.5 15 9.5h2l6 14h-2.7l-1.3-3.1h-6l-1.3 3.1H9zm5.1-5.4h3.8L16 13.4l-1.9 4.7z" />
      </svg>
    </span>
  );
}

export function SignalMeter({ delay }: { delay: number | null }) {
  const level =
    !delay || delay <= 0
      ? 0
      : delay < 250
        ? 4
        : delay < 600
          ? 3
          : delay < 1500
            ? 2
            : 1;
  const tone =
    level >= 3 ? "good" : level === 2 ? "mid" : level === 1 ? "slow" : "";
  return (
    <span className={`signal-meter ${tone}`} aria-hidden="true">
      {[1, 2, 3, 4].map((bar) => (
        <i key={bar} className={bar <= level ? "lit" : ""} />
      ))}
    </span>
  );
}

export function Empty({
  icon: Icon = Radio,
  title,
  description,
  children,
}: {
  icon?: typeof Radio;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-emblem">
        <Icon size={18} strokeWidth={1.75} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {children && <div className="empty-actions">{children}</div>}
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
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="modal-head-copy">
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={17} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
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
    <header className="page-header">
      <div className="page-header-copy">
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children && <div className="page-header-actions">{children}</div>}
    </header>
  );
}
