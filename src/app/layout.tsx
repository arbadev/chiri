import type { Metadata } from "next";
import { themeScript } from "../design/themes";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chiri - Markdown editor",
  description:
    "A Markdown editor whose AI co-author proposes scoped edits as tracked changes to accept, reject or refine.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* A remembered theme goes on before the first paint; React must accept the attribute it did not render. */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
