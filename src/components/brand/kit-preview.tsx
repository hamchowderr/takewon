"use client";

import type { BrandKit } from "@convex/lib/brandKits";

import { useFileLink } from "@/lib/use-brand-upload";

const HEX = /^#[0-9A-Fa-f]{6}$|^[A-Za-z]+$/;
const color = (value: string | undefined, fallback: string) =>
  value && HEX.test(value) ? value : fallback;

/**
 * A vertical frame drawn from a kit: its background, logo, a heading in its heading font
 * and a caption line with the spoken word in the accent colour, and its colours under it.
 * With a person on camera, their name lower third too. It is a sketch of the kit, not a
 * render: the toolkit draws the real thing.
 */
export function KitPreview({
  kit,
  name,
  lowerThird,
  label = `Preview of ${name}'s brand kit`,
}: {
  kit: BrandKit;
  name: string;
  label?: string;
  lowerThird?: { name: string; title: string } | null;
}) {
  const logo = useFileLink(kit.logos?.light ?? kit.logos?.full ?? kit.logos?.mark);
  const background = color(kit.colors?.background, "#18181B");
  const text = color(kit.colors?.text, "#FFFFFF");
  const main = color(kit.colors?.primary, text);
  const accent = color(kit.colors?.accent, "#FACC15");
  const swatches = [
    kit.colors?.primary,
    kit.colors?.accent,
    kit.colors?.background,
    kit.colors?.text,
    ...(kit.colors?.extra ?? []),
  ].filter((value): value is string => Boolean(value && HEX.test(value)));
  const heading = kit.fonts?.heading;
  return (
    <figure className="flex w-56 flex-col gap-3" aria-label={label}>
      {/* A frame of video in the brand's own colors, the same in light and dark. */}
      <div
        data-allow-bright
        className="relative flex aspect-[9/16] flex-col justify-between overflow-hidden rounded-2xl p-4 shadow-sm"
        style={{ backgroundColor: background }}
      >
        <div className="flex h-8 items-center">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="max-h-8 max-w-24 object-contain" />
          ) : (
            <span className="text-xs font-semibold" style={{ color: text }}>
              {name}
            </span>
          )}
        </div>
        <p
          className="text-xl leading-tight font-bold text-balance"
          style={{ color: main, fontFamily: heading ? `"${heading}", system-ui` : undefined }}
        >
          How we film a week of posts in one day
        </p>
        {lowerThird?.name && (
          <div className="flex flex-col self-start" data-lower-third>
            <span
              className="rounded-t-sm px-2 py-0.5 text-sm font-bold"
              style={{ backgroundColor: main, color: background }}
            >
              {lowerThird.name}
            </span>
            {lowerThird.title && (
              <span
                className="rounded-b-sm px-2 py-0.5 text-xs"
                style={{ backgroundColor: background, color: text }}
              >
                {lowerThird.title}
              </span>
            )}
          </div>
        )}
        <p
          className="self-center rounded-md px-2 py-1 text-center text-sm font-bold uppercase"
          style={{
            color: text,
            fontFamily: kit.fonts?.captions ? `"${kit.fonts.captions}", system-ui` : undefined,
          }}
        >
          Every <span style={{ color: accent }}>word</span> on brand
        </p>
      </div>
      <figcaption className="flex flex-col gap-2">
        {swatches.length > 0 ? (
          <span className="flex gap-1.5" aria-label="Colours">
            {swatches.map((swatch, index) => (
              <span
                key={`${swatch}-${index}`}
                title={swatch}
                className="size-5 rounded-md ring-1 ring-black/10"
                style={{ backgroundColor: swatch }}
              />
            ))}
          </span>
        ) : (
          <span className="text-muted-foreground text-xs">No colours yet.</span>
        )}
        <span className="text-muted-foreground text-xs">
          {[heading, kit.fonts?.body].filter(Boolean).join(" and ") || "The Bold Font"}
        </span>
      </figcaption>
    </figure>
  );
}
