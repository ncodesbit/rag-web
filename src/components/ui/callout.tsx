import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { AlertIcon, InfoIcon } from "./icons";

type Tone = "info" | "warning" | "error";

const tones: Record<Tone, string> = {
  info: "bg-info-bg text-info-fg border-info-border",
  warning: "bg-warning-bg text-warning-fg border-warning-border",
  error: "bg-error-bg text-error-fg border-error-border",
};

export interface CalloutProps {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** `alert` interrupts screen readers; use it only for errors the user just caused. */
  role?: "alert" | "status" | "note";
}

export function Callout({
  tone = "info",
  title,
  children,
  action,
  className,
  role = "note",
}: CalloutProps) {
  const Icon = tone === "info" ? InfoIcon : AlertIcon;
  return (
    <div
      role={role}
      className={cn("flex gap-2.5 rounded-md border px-3 py-2.5 text-sm", tones[tone], className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 space-y-0.5">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className="text-[13px] leading-5 opacity-95">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0 self-center">{action}</div> : null}
    </div>
  );
}
