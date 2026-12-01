import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

export const extensions = [
  StarterKit.configure({
    trailingNode: false,
    link: {
      markdownLinks: true, openOnClick: false,
      shouldAutoLink: text => /^(?:(?:https?|ftp):\/\/|mailto:)/i.test(text)
        || text.startsWith("www.") || /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(text),
    },
  }),
  Markdown,
];
