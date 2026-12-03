/** A file's name as the agent sees it and picks it by: the end of its address. */
export function fileNames(urls: string[]): { name: string; url: string }[] {
  const seen = new Map<string, number>();
  return urls.map((url) => {
    let name: string;
    try {
      name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "file");
    } catch {
      name = "file";
    }
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return { name: count > 1 ? `${name} (${count})` : name, url };
  });
}
