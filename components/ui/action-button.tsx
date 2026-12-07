import { createElement, type ComponentPropsWithoutRef } from "react";
import { twMerge } from "tailwind-merge";

const tones = {
  brand: "bg-brand text-white enabled:hover:bg-brand-hover",
  danger: "bg-red-700 text-white enabled:hover:bg-red-800",
  success: "bg-emerald-700 text-white enabled:hover:bg-emerald-800",
  info: "bg-blue-700 text-white enabled:hover:bg-blue-800",
  reward: "bg-violet-700 text-white enabled:hover:bg-violet-800",
  neutral: "border border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-100 dark:border-white/15 dark:bg-slate-900 dark:text-slate-100 dark:enabled:hover:bg-slate-800",
} as const;

type ActionButtonProps = ComponentPropsWithoutRef<"button"> & {
  tone?: keyof typeof tones;
  busy?: boolean;
};

/** Native action control: shared brand, focus, touch and pending states. */
export function ActionButton({
  tone = "brand",
  busy = false,
  disabled = false,
  className,
  type = "button",
  children,
  ...props
}: ActionButtonProps) {
  return createElement("button", {
    ...props,
    type,
    disabled: disabled || busy,
    "aria-busy": busy || undefined,
    className: twMerge(
      "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-sky-300 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none sm:rounded-2xl",
      tones[tone],
      className,
    ),
  }, children);
}
