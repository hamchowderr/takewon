import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * One part of a brand kit (logos, colours, fonts) as a quiet card, its settings side by side
 * in a grid: two across, or three for short ones, and one across on a phone.
 */
export function KitSection({
  title,
  description,
  columns = 2,
  children,
  className,
  ...props
}: {
  title: string;
  description?: ReactNode;
  columns?: 1 | 2 | 3;
  children: ReactNode;
  className?: string;
} & Omit<React.ComponentProps<"section">, "title">) {
  return (
    <section className={cn("bg-surface flex flex-col gap-5 rounded-xl p-5", className)} {...props}>
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium">{title}</h2>
        {description && <p className="text-muted-foreground text-sm text-pretty">{description}</p>}
      </div>
      <div
        className={cn(
          "grid grid-cols-1 gap-x-6 gap-y-5",
          columns === 2 && "sm:grid-cols-2",
          columns === 3 && "sm:grid-cols-2 xl:grid-cols-3",
        )}
      >
        {children}
      </div>
    </section>
  );
}

/** One kit setting: its name and a short line above the control, the control full width. */
export function KitField({
  label,
  htmlFor,
  description,
  children,
  className,
  ...props
}: {
  label: ReactNode;
  htmlFor?: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
} & React.ComponentProps<"div">) {
  return (
    <div data-setting-row className={cn("flex min-w-0 flex-col gap-2", className)} {...props}>
      <div className="flex flex-col gap-0.5">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-sm font-medium">
            {label}
          </label>
        ) : (
          <span className="text-sm font-medium">{label}</span>
        )}
        {description && (
          <span className="text-muted-foreground text-xs text-pretty">{description}</span>
        )}
      </div>
      {children}
    </div>
  );
}
