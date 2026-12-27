import type { Metadata } from "next";
import { Geist } from "next/font/google";

import { NAME } from "@/lib/site";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: NAME, template: `%s · ${NAME}` },
  description:
    "Ctrl+F for your videos. Save YouTube videos, find the moment something was said, and ask questions about them. Runs in your browser, with nothing to install.",
};

// Runs before the first paint, so the light theme doesn't flash dark.
const applyTheme = `try{if(localStorage.theme==="light")document.documentElement.dataset.theme="light"}catch{}`;

// Keys are kept in the browser, so the page may only talk to the services
// they're for, whatever happens to be running in it.
const policy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com",
  "connect-src 'self' https://www.youtube.com https://www.googleapis.com https://generativelanguage.googleapis.com https://api.groq.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {process.env.NODE_ENV === "production" && (
          <meta httpEquiv="Content-Security-Policy" content={policy} />
        )}
        <script dangerouslySetInnerHTML={{ __html: applyTheme }} />
      </head>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
