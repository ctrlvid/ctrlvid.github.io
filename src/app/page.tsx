import Link from "next/link";

import { ThemeToggle } from "@/components/theme-toggle";
import { TrySearch } from "@/components/try-search";
import { NAME } from "@/lib/site";

const STEPS = [
  {
    title: "Save videos",
    text: "Paste links to the talks, courses and recipes you keep meaning to go back to.",
  },
  {
    title: "Get what’s said in them",
    text: "Google’s AI listens to each video and writes it down, with times. This needs your free Gemini key. Without one, paste a transcript yourself.",
  },
  {
    title: "Find it, or just ask",
    text: "Search for a word and jump to the second it’s said. Or, with the same key, ask a question and check the answer against the moments it comes from.",
  },
];

const KEYS = [
  {
    can: "Save videos, sort them into collections, search titles and channels, paste transcripts and search them",
    key: "No key",
    limit: "No limit",
  },
  {
    can: "Have transcripts written for you, and ask questions",
    key: "Google Gemini key",
    limit: "A daily limit, then it goes on the next day",
  },
  {
    can: "Follow channels, search descriptions too, and see lengths and dates",
    key: "YouTube key, if you like",
    limit: "Thousands of videos a day",
  },
  {
    can: "Ask more questions, a little faster",
    key: "Groq key, if you like",
    limit: "A daily limit",
  },
];

export default function FrontPage() {
  return (
    <div className="mx-auto max-w-5xl px-5 pb-16">
      <header className="flex items-center justify-between py-5">
        <span className="text-xl font-semibold tracking-tight">{NAME}</span>
        <div className="-mr-3 flex items-center">
          <ThemeToggle />
          <Link
            href="/videos/"
            className="rounded-md px-3 py-2 text-sm font-medium hover:underline"
          >
            Open your library
          </Link>
        </div>
      </header>

      <main>
        <section className="pt-12 pb-14 sm:pt-20">
          <h1 className="max-w-3xl text-5xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-7xl">
            Find the moment they said it.
          </h1>
          <p className="mt-6 max-w-xl text-lg text-muted">
            {NAME} is Ctrl+F for videos. It turns the YouTube videos you save
            into a library you can search and ask questions. It runs in your
            browser: no install, no account, no cost.
          </p>
          <Link
            href="/videos/"
            className="mt-8 inline-block rounded-md bg-accent px-6 py-3 text-lg font-medium text-on-accent"
          >
            Start your library
          </Link>
          <p className="mt-4 max-w-xl text-muted">
            You can start without any key. To have transcripts written for you
            and ask questions, you need one free key from Google.
          </p>
        </section>

        <TrySearch />

        <section className="mt-24">
          <h2 className="text-3xl font-semibold tracking-tight">
            How it works
          </h2>
          <ol className="mt-8 grid gap-8 sm:grid-cols-3">
            {STEPS.map(({ title, text }, index) => (
              <li key={title} className="border-t border-line pt-4">
                <span className="text-accent tabular-nums">{index + 1}</span>
                <h3 className="mt-1 text-lg font-medium">{title}</h3>
                <p className="mt-2 text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-24">
          <h2 className="text-3xl font-semibold tracking-tight">
            What needs a key
          </h2>
          <p className="mt-3 max-w-2xl text-muted">
            Saving and searching don’t. The AI does, because it runs at Google
            in your name. You make the key on Google’s own site, for free and
            without a card. The Settings page takes you through it.
          </p>
          <div className="mt-8 overflow-x-auto">
            <table className="w-full min-w-xl text-left">
              <thead className="text-sm text-muted">
                <tr>
                  <th className="pr-6 pb-3 font-normal">What you can do</th>
                  <th className="pr-6 pb-3 font-normal">Key</th>
                  <th className="pb-3 font-normal">Free up to</th>
                </tr>
              </thead>
              <tbody>
                {KEYS.map(({ can, key, limit }) => (
                  <tr key={key} className="border-t border-line align-top">
                    <td className="py-4 pr-6">{can}</td>
                    <td className="py-4 pr-6 font-medium">{key}</td>
                    <td className="py-4 text-muted">{limit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-24 grid gap-10 sm:grid-cols-2">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">
              Your library stays with you
            </h2>
            <p className="mt-3 text-muted">
              There’s no {NAME} server that keeps your videos, transcripts or
              keys. They’re in your browser, on your device.
            </p>
          </div>
          <div className="space-y-4 text-muted sm:pt-1.5">
            <p>
              That also means nobody can bring it back for you. If you clear
              your browser’s data, the library goes too, so download a copy now
              and then. The same file moves it to another device.
            </p>
            <p>
              Some services get what they need: YouTube is asked about the
              videos you save. With your key, Google gets the links of those
              you want written down, and Google or Groq your questions with the
              parts of your library that match. With a free key, Google may use
              that to improve its products.
            </p>
          </div>
        </section>
      </main>

      <footer className="mt-24 border-t border-line pt-5 text-sm text-muted">
        {NAME} is independent, and isn’t made or endorsed by YouTube or Google.
      </footer>
    </div>
  );
}
