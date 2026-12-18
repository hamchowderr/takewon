// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { ChatMarkdown } from "@/components/chat/chat-markdown";

afterEach(cleanup);

test("a reply's lists hang their bullets and numbers in the margin", () => {
  const { container } = render(<ChatMarkdown>{"- First thing\n- Second thing"}</ChatMarkdown>);
  const root = container.firstElementChild as HTMLElement;
  expect(root.className).toContain("[&_ul]:list-outside");
  expect(root.className).toContain("[&_ol]:list-outside");
  expect(container.querySelectorAll("li")).toHaveLength(2);
});
