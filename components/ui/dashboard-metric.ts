import { createElement as h, type ElementType } from "react";
import { twMerge } from "tailwind-merge";

const tones = {
  neutral: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  info: "bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200",
  reward: "bg-violet-50 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200",
  success: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
  warning: "bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200",
} as const;

type MetricProps = {
  label: string;
  value: number;
  icon: ElementType;
  tone?: keyof typeof tones;
  sublabel?: string;
};

const surface = "min-w-0 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-sm";
const numberStyle = "text-3xl font-bold tabular-nums tracking-tight break-words";

function content({ label, value, icon: Icon, tone = "neutral", sublabel }: MetricProps) {
  return [
    h("span", { key: "label", className: "flex min-w-0 items-center gap-2" },
      h("span", { className: twMerge("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", tones[tone]) },
        h(Icon, { "aria-hidden": true, className: "h-5 w-5" })),
      h("span", { className: "min-w-0 text-sm font-semibold text-foreground break-words" }, label)),
    h("span", { key: "value", className: numberStyle }, value.toLocaleString("es-PA")),
    sublabel ? h("span", { key: "sub", className: "text-xs leading-relaxed text-muted-foreground break-words" }, sublabel) : null,
  ];
}

export function DashboardMetric(props: MetricProps) {
  return h("div", { className: twMerge(surface, "flex flex-col gap-3") }, ...content(props));
}

type AttentionProps = Omit<MetricProps, "sublabel"> & {
  subtitle?: string;
  onClick: () => void;
  actionLabel: string;
  attention?: boolean;
  warningLabel?: string;
};

/** An actionable metric uses one native button, never nested interactive controls. */
export function DashboardAttention({ subtitle, onClick, actionLabel, attention = false, warningLabel = "Requiere atención", ...props }: AttentionProps) {
  return h("button", {
    type: "button",
    onClick,
    className: twMerge(surface, "flex min-h-11 w-full flex-col items-start gap-3 text-left transition-colors enabled:hover:border-primary/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-sky-300 motion-reduce:transition-none"),
  },
    ...content({ ...props, sublabel: subtitle }),
    attention ? h("span", { className: "rounded-lg bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200" }, warningLabel) : null,
    h("span", { className: "mt-auto text-sm font-semibold text-primary" }, actionLabel),
  );
}
