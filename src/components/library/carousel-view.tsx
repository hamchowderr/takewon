"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { readSlides, slidesProblem, type CarouselLayout } from "@takewon/step-catalog";
import { useAction, useMutation, useQuery } from "convex/react";
import { Download, FileText, PencilLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { LayoutPicker, SizeSelect } from "@/components/automations/carousel-settings";
import { Button } from "@/components/ui/button";
import {
  Carousel,
  type CarouselApi,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";
import { cn } from "@/lib/utils";

type Part = { _id: Id<"libraryItems">; shortId: string; title: string };

/** Links to a carousel's slides, PDF and zip, fetched once they are known. */
function usePartLinks(organizationId: string, parts: Part[]) {
  const previewLinks = useAction(api.library.library.previewLinks);
  const [links, setLinks] = useState<Map<string, string>>(new Map());
  const key = parts.map((part) => part._id).join(",");
  useEffect(() => {
    if (!key) return;
    let live = true;
    previewLinks({ organizationId, itemIds: key.split(",") as Id<"libraryItems">[] })
      .then((answer) => {
        if (live) setLinks(new Map(answer.map(({ itemId, url }) => [itemId as string, url])));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key, organizationId, previewLinks]);
  return links;
}

/**
 * A carousel's slides to swipe through, as they will be posted, with its PDF and zip to
 * download and its slides to edit and draw again. Shown on the page of each of its files.
 */
export function CarouselView({
  itemId,
  organizationId,
}: {
  itemId: Id<"libraryItems">;
  organizationId: string;
}) {
  const carousel = useQuery(api.style.carousels.forItem, { itemId });
  const parts = useMemo(
    () =>
      carousel
        ? [
            ...carousel.slides,
            ...(carousel.pdf ? [carousel.pdf] : []),
            ...(carousel.zip ? [carousel.zip] : []),
          ]
        : [],
    [carousel],
  );
  const links = usePartLinks(organizationId, parts);
  const [swiper, setSwiper] = useState<CarouselApi>();
  const [picked, setPicked] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);

  // Opened from one slide's page: start on that slide, until another is swiped to.
  const startAt = carousel && carousel.page > 0 ? carousel.page - 1 : 0;
  const at = picked ?? startAt;
  useEffect(() => {
    if (!swiper) return;
    const onSelect = () => setPicked(swiper.selectedScrollSnap());
    swiper.on("select", onSelect);
    swiper.scrollTo(startAt, true);
    return () => {
      swiper.off("select", onSelect);
    };
  }, [swiper, startAt]);

  if (carousel === undefined)
    return <Skeleton className="aspect-[4/5] w-full max-w-md rounded-xl" />;
  if (carousel === null) return null;
  const ratio = carousel.size === "1:1" ? "aspect-square" : "aspect-[4/5]";
  const total = carousel.slides.length;

  return (
    <section className="flex flex-col items-center gap-4" aria-label="Carousel">
      <Carousel setApi={setSwiper} className="w-full max-w-md" opts={{ startIndex: startAt }}>
        <CarouselContent>
          {carousel.slides.map((slide, index) => (
            <CarouselItem key={slide._id}>
              {links.get(slide._id) ? (
                // biome-ignore lint/performance/noImgElement: a signed link to the team's own file
                <img
                  src={links.get(slide._id)}
                  alt={`Slide ${index + 1} of ${total}`}
                  className={cn("w-full rounded-xl object-cover shadow-sm", ratio)}
                  data-testid="carousel-slide"
                />
              ) : (
                <Skeleton className={cn("w-full rounded-xl", ratio)} />
              )}
            </CarouselItem>
          ))}
        </CarouselContent>
        {total > 1 && (
          <>
            <CarouselPrevious className="-left-4 sm:-left-12" />
            <CarouselNext className="-right-4 sm:-right-12" />
          </>
        )}
      </Carousel>
      {total > 1 && (
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Slides">
          {carousel.slides.map((slide, index) => (
            <button
              key={slide._id}
              type="button"
              role="tab"
              aria-selected={index === at}
              aria-label={`Slide ${index + 1}`}
              onClick={() => swiper?.scrollTo(index)}
              className={cn(
                "h-1.5 rounded-full transition-all",
                index === at
                  ? "bg-foreground w-5"
                  : "bg-muted-foreground/30 hover:bg-muted-foreground/60 w-1.5",
              )}
            />
          ))}
        </div>
      )}
      <p className="text-muted-foreground text-sm tabular-nums" aria-live="polite">
        Slide {at + 1} of {total}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {carousel.zip && (
          <Button asChild variant="outline" size="sm" disabled={!links.get(carousel.zip._id)}>
            <a href={links.get(carousel.zip._id)} download>
              <Download />
              Download All Slides
            </a>
          </Button>
        )}
        {carousel.pdf && (
          <Button asChild variant="outline" size="sm" disabled={!links.get(carousel.pdf._id)}>
            <a href={links.get(carousel.pdf._id)} download target="_blank" rel="noreferrer">
              <FileText />
              Download PDF
            </a>
          </Button>
        )}
        {carousel.text !== null && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <PencilLine />
            Edit Slides
          </Button>
        )}
      </div>
      {carousel.text !== null && editing && (
        <EditSlides
          open
          onOpenChange={setEditing}
          itemId={itemId}
          text={carousel.text}
          layout={carousel.layout}
          size={carousel.size}
        />
      )}
    </section>
  );
}

/** Edit Slides: the slides as text and the look, drawn again as a new carousel. */
function EditSlides({
  open,
  onOpenChange,
  itemId,
  text,
  layout,
  size,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemId: Id<"libraryItems">;
  text: string;
  layout: CarouselLayout;
  size: "4:5" | "1:1";
}) {
  const router = useRouter();
  const redraw = useMutation(api.style.carousels.redraw);
  const [draft, setDraft] = useState(text);
  const [look, setLook] = useState<CarouselLayout>(layout);
  const [shape, setShape] = useState<"4:5" | "1:1">(size);
  const [jobId, setJobId] = useState<Id<"jobs"> | null>(null);
  const [sending, setSending] = useState(false);
  const progress = useQuery(api.style.carousels.progress, jobId ? { jobId } : "skip");
  const slides = readSlides(draft);
  const problem = draft.trim() ? slidesProblem(slides) : "Write at least one slide.";

  useEffect(() => {
    if (progress?.status === "done") {
      toast.success(`Drawn again as ${progress.shortIds[0]}.`);
      onOpenChange(false);
      router.push(`/library/${progress.itemId}`);
    }
  }, [progress, onOpenChange, router]);

  async function drawAgain() {
    setSending(true);
    try {
      setJobId(await redraw({ itemId, slides: draft, layout: look, size: shape }));
    } catch (error) {
      toast.error(errorMessage(error, "The carousel could not be drawn again. Try again."));
    } finally {
      setSending(false);
    }
  }

  const drawing = jobId !== null && progress?.status !== "failed";
  return (
    <Dialog open={open} onOpenChange={(next) => !drawing && onOpenChange(next)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit Slides</DialogTitle>
          <DialogDescription>
            Change the words or the look, then draw it again. The new carousel joins the library
            beside this one.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="carousel-slides">Slides</FieldLabel>
            <Textarea
              id="carousel-slides"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={12}
              className="font-mono text-sm"
              disabled={drawing}
            />
            <FieldDescription>
              One slide a block, with a blank line between. The first line is the title; start it
              with Hook:, Point:, List:, Quote:, Number: or CTA: to say what it is. Lines starting
              with &quot;- &quot; are a list. {slides.length}{" "}
              {slides.length === 1 ? "slide" : "slides"}.
            </FieldDescription>
            {problem && <FieldError>{problem}</FieldError>}
          </Field>
          <Field>
            <FieldLabel>Layout</FieldLabel>
            <LayoutPicker value={look} onChange={setLook} />
          </Field>
          <Field className="max-w-xs">
            <FieldLabel htmlFor="carousel-size">Size</FieldLabel>
            <SizeSelect id="carousel-size" value={shape} onChange={setShape} />
          </Field>
          {progress?.status === "failed" && <FieldError>{progress.error}</FieldError>}
        </FieldGroup>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={drawing}>
            Cancel
          </Button>
          <Button onClick={() => void drawAgain()} disabled={!!problem || sending || drawing}>
            {drawing && <Spinner />}
            {drawing ? "Drawing" : "Draw Again"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
