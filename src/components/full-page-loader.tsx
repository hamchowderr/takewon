import { Spinner } from "@/components/ui/spinner";

export function FullPageLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status">
      <Spinner className="text-muted-foreground size-5" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
