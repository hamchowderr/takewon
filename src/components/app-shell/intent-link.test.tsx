import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const linkProps = vi.hoisted(() => [] as Array<{ href: string; prefetch: unknown }>);

vi.mock("next/link", () => ({
  default: ({ prefetch, href, ...rest }: { prefetch: unknown; href: string }) => {
    linkProps.push({ href, prefetch });
    return <a href={href} {...rest} />;
  },
}));

import { IntentLink } from "./intent-link";

const lastPrefetch = () => linkProps.at(-1)?.prefetch;

beforeEach(() => {
  linkProps.length = 0;
});

describe("a menu link", () => {
  test("does not fetch its page ahead while it only sits in the menu", () => {
    render(<IntentLink href="/library">Library</IntentLink>);
    expect(lastPrefetch()).toBe(false);
  });

  test.each([
    ["hovered", (link: HTMLElement) => fireEvent.mouseEnter(link)],
    ["focused", (link: HTMLElement) => fireEvent.focus(link)],
    ["touched", (link: HTMLElement) => fireEvent.touchStart(link)],
  ])("fetches its page ahead once %s", (_how, show) => {
    render(<IntentLink href="/library">Library</IntentLink>);
    show(screen.getByRole("link", { name: "Library" }));
    expect(lastPrefetch()).toBeNull();
  });

  test("still runs the handlers the menu gives it", () => {
    const onMouseEnter = vi.fn();
    const onFocus = vi.fn();
    render(
      <IntentLink href="/library" onMouseEnter={onMouseEnter} onFocus={onFocus}>
        Library
      </IntentLink>,
    );
    const link = screen.getByRole("link", { name: "Library" });
    fireEvent.mouseEnter(link);
    fireEvent.focus(link);
    expect(onMouseEnter).toHaveBeenCalledOnce();
    expect(onFocus).toHaveBeenCalledOnce();
  });
});
