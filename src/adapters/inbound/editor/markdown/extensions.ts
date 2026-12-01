import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

export const extensions = [
  StarterKit.configure({ trailingNode: false, link: { markdownLinks: true, openOnClick: false } }),
  Markdown,
];
