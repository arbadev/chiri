import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

export const extensions = [
  StarterKit.configure({
    trailingNode: false,
    link: {
      markdownLinks: true, openOnClick: false,
      shouldAutoLink: text => /^(?:https?|ftp):\/\/[a-z\d-]/i.test(text) || /^www\.[A-Za-z\d-]/.test(text)
        || /^(?:mailto:)?[\w.+-]+@[\w-]+(?:\.[\w-]*[a-z\d])+$/i.test(text),
    },
  }),
  Markdown,
];
