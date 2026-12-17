import { expect, test } from "vitest";
import { keyInBucket } from "./make";

test("a converted video's link names its key in the team's bucket, or none", () => {
  const storage = { endpoint: "https://s3.example.com", bucket: "team" };
  expect(keyInBucket(storage as never, "https://s3.example.com/team/out/a.mp4")).toBe("out/a.mp4");
  expect(keyInBucket(storage as never, "https://elsewhere.example/a.mp4")).toBeNull();
  expect(keyInBucket({ bucket: "team" } as never, "https://s3.example.com/team/a.mp4")).toBeNull();
});
