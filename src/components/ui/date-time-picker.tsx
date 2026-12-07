"use client";

import { format } from "date-fns";
import { useState } from "react";
import { cn } from "cn";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";

/** "2030-01-02T09:30" into its day and time, or empty parts. */
function split(value: string): { day: Date | undefined; time: string } {
  const [d = "", t = ""] = value.split("T");
  const [y, m, n] = d.split("-").map(Number);
  return { day: y && m && n ? new Date(y, m - 1, n) : undefined, time: t.slice(0, 5) };
}

/**
 * shadcn's Date and Time picker: the Date Picker beside a time field, as in shadcn's
 * calendar examples. It reads and writes a local "yyyy-MM-ddTHH:mm" value, the same
 * string a datetime-local input uses, so callers keep their date helpers.
 * A day picked before any time gets `defaultTime`.
 */
export function DateTimePicker({
  id,
  label,
  value,
  onChange,
  defaultTime = "09:00",
  className,
}: {
  id?: string;
  /** Names the pair for screen readers, like the field's own label. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  defaultTime?: string;
  className?: string;
}) {
  const parts = split(value);
  const [time, setTime] = useState(parts.time || defaultTime);
  const shown = parts.time || time;
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      <DatePicker
        id={id}
        value={parts.day}
        onChange={(day) => {
          if (day) onChange(`${format(day, "yyyy-MM-dd")}T${shown}`);
        }}
        className="min-w-44 flex-1"
      />
      <Input
        type="time"
        aria-label="Time"
        value={shown}
        onChange={(event) => {
          const next = event.target.value.slice(0, 5);
          if (!next) return;
          setTime(next);
          if (parts.day) onChange(`${format(parts.day, "yyyy-MM-dd")}T${next}`);
        }}
        className="w-32 appearance-none tabular-nums [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none"
      />
    </div>
  );
}
