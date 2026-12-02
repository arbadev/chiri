import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { connection } from "next/server";
import { BrowserEditor } from "../composition/browser";
import { getProviderName, usesSharedDocuments } from "../composition/server";

export default async function Home() {
  await connection();
  const starterMarkdown = await readFile(join(process.cwd(), "src/content/starter.md"), "utf8");
  return <BrowserEditor starterMarkdown={starterMarkdown} provider={getProviderName()} shared={usesSharedDocuments()} />;
}
