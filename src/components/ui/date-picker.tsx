"use client";

import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Years the month and year dropdowns offer either side of this one. */
const YEARS = 10;

/**
 * shadcn's Date Picker: a Popover holding the Calendar, opened from an outline button.
 * Picking a day closes it. The year dropdown reaches ten years back and ten ahead, since
 * the Calendar's own range stops at this year and these days are mostly in the future.
 */
export function DatePicker({
  id,
  value,
  onChange,
  placeholder = "Pick a day",
  className,
}: {
  id?: string;
  value: Date | undefined;
  onChange: (day: Date | undefined) => void;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const year = new Date().getFullYear();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        id={id}
        data-empty={!value}
        className={cn(
          buttonVariants({ variant: "outline" }),
          "justify-between font-normal data-[empty=true]:text-muted-foreground",
          className,
        )}
      >
        {value ? format(value, "PPP") : <span>{placeholder}</span>}
        <CalendarIcon aria-hidden />
      </PopoverTrigger>
      <PopoverContent className="w-auto overflow-hidden p-0" align="start">
        <Calendar
          mode="single"
          selected={value}
          defaultMonth={value}
          captionLayout="dropdown"
          startMonth={new Date(year - YEARS, 0)}
          endMonth={new Date(year + YEARS, 11)}
          onSelect={(day) => {
            onChange(day);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
