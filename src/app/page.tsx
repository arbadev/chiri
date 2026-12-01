import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BrowserEditor } from "../composition/browser";

export default async function Home() {
  const starterMarkdown = await readFile(join(process.cwd(), "src/content/starter.md"), "utf8");
  return <BrowserEditor starterMarkdown={starterMarkdown} />;
}
