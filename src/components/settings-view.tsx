"use client";

import Link from "next/link";
import {
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";

import { DownloadButton } from "@/components/download-button";
import { RemoveButton } from "@/components/remove-button";
import { WithLibrary } from "@/components/with-library";
import { startAnew } from "@/lib/agreement";
import { restoreBackup, type Restored } from "@/lib/backup";
import { checkChannels } from "@/lib/channels";
import type { HindiLetters, KeyName } from "@/lib/db";
import { formatTime, plural } from "@/lib/format";
import {
  deleteEverything,
  removeKey,
  saveKey,
  setAutomatic,
  setHindiLetters,
} from "@/lib/library";
import { attempt } from "@/lib/problem";
import { NAME } from "@/lib/site";
import type { Library } from "@/lib/store";

export const SettingsView = () => (
  <WithLibrary>
    {(library) => (
      <div className="max-w-3xl">
        <Keys library={library} />
        <Automatic library={library} />
        <Hindi library={library} />
        <YourLibrary library={library} />
      </div>
    )}
  </WithLibrary>
);

function Keys({ library: { keys } }: { library: Library }) {
  return (
    <section>
      <h1 className="text-2xl font-semibold tracking-tight">Your keys</h1>
      <p className="mt-2">
        You can save videos, search their titles and paste transcripts without
        any key. To have transcripts written for you, or to ask questions, you
        need the first one. To follow channels, you need the second.
      </p>
      <p className="mt-2 text-muted">
        A key is like a password that lets {NAME} use a service for you. Each
        is free to make, stays in this browser, and is only sent to its own
        service.
      </p>

      <Service
        name="gemini"
        title="Google Gemini"
        need="For transcripts and Ask"
        added={keys.gemini}
        does="Writes down what’s said in your videos, and answers your questions on the Ask page. Free up to a daily limit, then it goes on the next day."
        note="Google gets the links of those videos, your questions, and the transcripts or descriptions needed to answer them. With a free key, Google may use these to improve its products."
      >
        <li>
          Open <Out href="https://aistudio.google.com/apikey" />, log in with
          your Google account, and create a key.
        </li>
        <li>Copy the key and paste it here.</li>
      </Service>

      <Service
        name="youtube"
        title="YouTube"
        need="Optional"
        added={keys.youtube}
        does="Lets you follow channels. Also adds descriptions, lengths, dates and view counts to your videos, so you can search and ask about descriptions too. Free for thousands of videos a day."
      >
        <li>
          Open <Out href="https://console.cloud.google.com/projectcreate" />,
          log in with any Google account, and create a project. Its name
          doesn’t matter.
        </li>
        <li>
          Open{" "}
          <Out href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" />{" "}
          and press Enable. This turns on YouTube for your project.
        </li>
        <li>
          Open <Out href="https://console.cloud.google.com/apis/credentials" />
          , press Create credentials, then API key. If you’re asked what the
          key may be used for, choose YouTube Data API v3.
        </li>
        <li>Copy the key and paste it here.</li>
      </Service>

      <Service
        name="groq"
        title="Groq"
        need="Optional"
        added={keys.groq}
        does="Answers questions on the Ask page when Gemini has reached its limit. It can’t read whole transcripts, so it goes by the parts that match your question."
        note="It gets your questions, and the parts of your library that match them."
      >
        <li>
          Open <Out href="https://console.groq.com/keys" />, log in, and create
          a key.
        </li>
        <li>Copy the key and paste it here.</li>
      </Service>

      {keys.gemini && (
        <Link
          href="/videos/"
          className="mt-8 inline-block rounded-md bg-accent px-5 py-2.5 font-medium text-on-accent"
        >
          Go to your videos
        </Link>
      )}
    </section>
  );
}

function Service({
  name,
  title,
  need,
  added,
  does,
  note,
  children,
}: {
  name: KeyName;
  title: string;
  need: "For transcripts and Ask" | "Optional";
  added: boolean;
  does: string;
  /** What it gets to see. */
  note?: string;
  /** The steps to get a key. */
  children: ReactNode;
}) {
  const steps = (
    <>
      <ol className="mt-4 list-decimal space-y-2 pl-5 marker:text-muted">
        {children}
      </ol>
      <KeyForm name={name} service={title} />
    </>
  );

  return (
    <section
      aria-labelledby={name}
      className="mt-6 rounded-lg border border-line p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id={name} className="text-lg font-semibold">
          {title}
        </h2>
        <span
          role="status"
          className={`text-sm ${added || need !== "Optional" ? "text-accent" : "text-muted"}`}
        >
          {added ? "Key added" : need}
        </span>
      </div>
      <p className="mt-1">{does}</p>
      {note && <p className="mt-2 text-sm text-muted">{note}</p>}
      {added ? (
        <div className="mt-3 flex flex-wrap items-start gap-x-4">
          <details className="min-w-0 flex-1 basis-64">
            <summary className="w-fit cursor-pointer py-1 text-sm text-muted hover:text-ink">
              Use another key
            </summary>
            {steps}
          </details>
          <RemoveButton
            title={`the ${title} key`}
            action={() => removeKey(name)}
          />
        </div>
      ) : (
        steps
      )}
    </section>
  );
}

function Out({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="break-words underline"
    >
      {href.replace("https://", "")}
    </a>
  );
}

/** Takes a key for a service. Keeps what's typed if it isn't accepted. */
function KeyForm({ name, service }: { name: KeyName; service: string }) {
  const id = useId();
  const [key, setKey] = useState("");
  const [result, setResult] = useState<{ error?: string }>();
  const [pending, startTransition] = useTransition();

  function save() {
    if (pending) return;
    startTransition(async () => {
      const error = await attempt(() => saveKey(name, key));
      setResult({ error });
      if (!error) setKey("");
    });
  }

  return (
    <form
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        Your {service} key
      </label>
      {name === "gemini" && (
        // Google only allows paid keys in apps offered to people there.
        <label className="mt-2 mb-3 flex cursor-pointer items-start gap-3 text-sm">
          <input
            type="checkbox"
            required
            className="mt-0.5 size-4 shrink-0 accent-accent"
          />
          <span>
            I’m not in the EU, Norway, Iceland, Liechtenstein, Switzerland or
            the UK, or billing is turned on for this key’s project. Google asks
            for that there.
          </span>
        </label>
      )}
      <div className="mt-1.5 flex flex-wrap gap-2">
        {/* Has no name, so it can't end up in the address before this runs. */}
        <input
          id={id}
          value={key}
          onChange={(event) => setKey(event.target.value)}
          required
          maxLength={500}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={!!result?.error}
          className="min-w-0 flex-1 basis-60 rounded-md border border-line bg-panel px-3 py-2 text-base"
        />
        <button
          aria-disabled={pending}
          className="rounded-md bg-accent px-4 py-2 font-medium text-on-accent aria-disabled:opacity-60"
        >
          {pending ? "Checking…" : "Check and save"}
        </button>
      </div>
      {!pending && result && (
        <p
          role={result.error ? "alert" : "status"}
          className={`mt-2 text-sm ${result.error ? "text-danger" : "text-accent"}`}
        >
          {result.error ?? "It works. The new key is in use."}
        </p>
      )}
    </form>
  );
}

/** Turns getting transcripts for new videos on and off. */
function Automatic({
  library: { keys, automatic },
}: {
  library: Library;
}) {
  const id = useId();
  const [error, setError] = useState<string>();
  const on = automatic && keys.gemini;

  return (
    <section className="mt-14">
      <h2 className="text-2xl font-semibold tracking-tight">
        Automatic transcripts
      </h2>
      <label
        className={`mt-4 flex w-fit items-center gap-3 font-medium ${keys.gemini ? "cursor-pointer" : "text-muted"}`}
      >
        <input
          type="checkbox"
          role="switch"
          checked={on}
          disabled={!keys.gemini}
          aria-describedby={id}
          onChange={async (event) =>
            setError(await attempt(() => setAutomatic(event.target.checked)))
          }
          className="peer sr-only"
        />
        <span
          aria-hidden
          className="flex h-7 w-12 shrink-0 items-center rounded-full border border-line bg-panel p-1 peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-disabled:opacity-50 peer-checked:[&>span]:translate-x-5 peer-checked:[&>span]:bg-on-accent"
        >
          <span className="size-4.5 rounded-full bg-muted transition-transform" />
        </span>
        Get a transcript for every new video
      </label>
      <p id={id} className="mt-3 text-muted">
        {keys.gemini
          ? "When it’s off, you press a button for the ones you want. When it’s on, each new video uses some of your Gemini key’s free daily limit. Music is left out, and videos you already have don’t change."
          : "This needs a Gemini key. Add one above first."}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

const LETTERS: { value: HindiLetters; name: string; example: string }[] = [
  {
    value: "english",
    name: "English letters",
    example: "Naya phone kharidne mein koi excitement nahi hai",
  },
  {
    value: "hindi",
    name: "Hindi letters",
    example: "नया फोन खरीदने में कोई एक्साइटमेंट नहीं है",
  },
];

/** Chooses the letters Hindi is written in. */
function Hindi({ library: { hindiLetters } }: { library: Library }) {
  const id = useId();
  const [error, setError] = useState<string>();

  return (
    <section className="mt-14">
      <fieldset aria-describedby={id}>
        <legend className="text-2xl font-semibold tracking-tight">
          Hindi in transcripts
        </legend>
        <div className="mt-4 space-y-3">
          {LETTERS.map(({ value, name, example }) => (
            <label key={value} className="flex w-fit cursor-pointer items-start gap-3">
              <input
                type="radio"
                name={`${id}-letters`}
                checked={hindiLetters === value}
                onChange={async () =>
                  setError(await attempt(() => setHindiLetters(value)))
                }
                className="mt-1.5 shrink-0 accent-accent"
              />
              <span>
                <span className="font-medium">{name}</span>
                <span className="block text-muted">{example}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p id={id} className="mt-3 text-muted">
        With English letters, searching for words like “phone” finds Hindi
        videos too. Transcripts you already have don’t change: to get one
        again, open it and press Replace.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

const listAdded = (added: Restored) =>
  new Intl.ListFormat("en").format(
    (["video", "transcript", "collection", "channel"] as const).flatMap(
      (noun) => {
        const count = added[`${noun}s`];
        return count > 0 ? plural(count, noun) : [];
      },
    ),
  );

function YourLibrary({
  library: { videos, changes, downloadedAt },
}: {
  library: Library;
}) {
  const section = useRef<HTMLElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  // The browser looks for #library before the library has been opened.
  useEffect(() => {
    if (window.location.hash === "#library") section.current?.scrollIntoView();
  }, []);

  async function restore(file: File) {
    setMessage(undefined);
    setError(
      await attempt(async () => {
        const added = await restoreBackup(await file.text());
        checkChannels().catch((error) => console.warn(error));
        setMessage(
          Object.values(added).some((count) => count > 0)
            ? `Added ${listAdded(added)}.`
            : "Everything in that file is already in your library.",
        );
      }),
    );
  }

  return (
    <section ref={section} className="mt-14" id="library">
      <h2 className="text-2xl font-semibold tracking-tight">Your library</h2>
      <p className="mt-2 text-muted">
        Your {videos.length > 0 ? plural(videos.length, "video") : "videos"} and
        transcripts are kept in this browser, on this device, and nowhere else.
        Clearing the browser’s data deletes them, and Safari may do so by
        itself if you don’t visit for a week. A downloaded copy keeps them
        safe, and brings them to another browser or device.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {videos.length > 0 && <DownloadButton />}
        <button
          type="button"
          onClick={() => picker.current?.click()}
          className="rounded-md border border-line px-4 py-2 font-medium hover:bg-panel"
        >
          Open a downloaded library
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          aria-label="Downloaded library"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void restore(file);
          }}
        />
      </div>
      <p className="mt-3 text-sm text-muted">
        {downloadedAt
          ? `Last downloaded ${formatTime(downloadedAt)}${changes > 0 ? `, with ${plural(changes, "addition")} since` : ""}. `
          : ""}
        Keys aren’t part of the copy. Opening one adds to what’s here, and
        replaces nothing.
      </p>
      <h3 className="mt-8 font-semibold">Delete everything</h3>
      <p className="mt-1 text-muted">
        Your videos, transcripts, collections, channels, keys and settings. It’s
        gone right away and can’t be brought back.
      </p>
      <div className="mt-1 -ml-1.5">
        <RemoveButton
          title="everything"
          verb="Delete"
          note="Really everything?"
          action={async () => {
            await deleteEverything();
            startAnew();
          }}
        />
      </div>
      <p role="status" className="mt-2 text-sm text-accent empty:hidden">
        {message}
      </p>
      <p role="alert" className="mt-2 text-sm text-danger empty:hidden">
        {error}
      </p>
    </section>
  );
}
