"use client";

import * as React from "react";
import { cn } from "cn";

/**
 * Rows as separate soft cards with space between them, like the Automations and Runs lists
 * (ItemRow): each body row gets the surface tone, rounded ends and a darker tone on hover.
 */
const SPACED_ROWS = cn(
  "border-separate border-spacing-y-2",
  "[&_tbody>tr>td]:bg-surface [&_tbody>tr>td]:py-3 [&_tbody>tr>td]:transition-colors",
  "[&_tbody>tr>td:first-child]:rounded-l-xl [&_tbody>tr>td:first-child]:pl-4",
  "[&_tbody>tr>td:last-child]:rounded-r-xl [&_tbody>tr>td:last-child]:pr-4",
  "[&_tbody>tr:hover>td]:bg-muted [&_tbody>tr[data-state=selected]>td]:bg-muted",
  "[&_tbody>tr[data-drop=true]>td]:bg-accent [&_tbody>tr]:hover:bg-transparent",
  "[&_thead>tr>th:first-child]:pl-4 [&_thead>tr>th:last-child]:pr-4",
);

function Table({ className, rows, ...props }: React.ComponentProps<"table"> & { rows?: "spaced" }) {
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto">
      <table
        data-slot="table"
        data-rows={rows}
        className={cn("w-full caption-bottom text-sm", rows === "spaced" && SPACED_ROWS, className)}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:hover:bg-transparent", className)}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("bg-muted/50 font-medium", className)}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className,
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn("p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0", className)}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
