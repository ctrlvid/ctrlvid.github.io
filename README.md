# CtrlVid Web

**Ctrl+F for your videos: find the moment they said it.** Save YouTube videos,
search what was said in them, and ask questions about them. It all runs in your
browser: no account, and no server that gets your library.

**[Open CtrlVid](https://ctrlvid.github.io)**: there's nothing to install.

![The front page, with a search for "coffee" that marks the moments it's said in three videos](docs/front-page.png)

There's also **[CtrlVid Offline](https://github.com/heyanantsingh/ctrlvid-offline)**, which you install on your own computer. It does
more: it searches by meaning, and works with the page closed.

- **[Use it](#use-it)** if you just want to try it.
- **[How it works](#how-it-works)** if you're curious.
- **[Learn from it](#learn-from-it)** if you'd like to understand the code, or
  change it.

## Use it

Open **[ctrlvid.github.io](https://ctrlvid.github.io)**. Your library stays in the browser
you open it in, so use the same one next time.

### Or run it yourself

You need [Node.js](https://nodejs.org) 22.12 or newer. Download this project
(the green **Code** button, then **Download ZIP**), open a terminal in its
folder, and run:

```bash
npm install
npm run dev
```

Then open http://127.0.0.1:3200.

### What needs a key

A key is like a password that lets the app use a service in your name.

| What you can do | Key |
| --- | --- |
| Save videos, sort them into collections, search titles and channels, paste transcripts | **None** |
| Have transcripts written for you, and ask questions | **Gemini**, free with a daily limit |
| Follow channels, search descriptions too, and see lengths and dates | YouTube, free, if you like |
| Go on asking when Gemini has no room | Groq, free with a limit, if you like |

The Settings page shows how to make each one, step by step.

### Before you use it

- **You have to be 18 or older**, as Google and Groq ask of anyone who uses
  their AI.
- Each key is a deal between you and that service. Google's terms say Gemini is
  for professional or business purposes and not for consumer use, and Groq's say
  something similar. They don't say what that means for a tool you use
  with your own key, so [read](https://aistudio.google.com/docs/terms)
  [them](https://console.groq.com/docs/legal/services-agreement) and decide.
- With a free Gemini key, Google may use what you send to improve its products,
  and people may read it. Keep private things out of it.
- By using it you agree to
  [YouTube's Terms of Service](https://www.youtube.com/t/terms).

The app shows all of this before you start, and has a page about privacy.

### Good to know

- Your library is only in your browser. **Clearing the browser's data deletes
  it**, so use **Download my library** in Settings now and then.
- Transcripts are only written while the page is open. Close it, and they go on
  the next time.
- Following a channel doesn't save its videos. You choose the ones you want.
- You choose which videos get a transcript. In Settings you can have every new
  one get it by itself.
- Hindi is written in English letters ("naya phone"), so searching for "phone"
  finds it. In Settings you can choose Hindi letters instead.
- You can ask follow-up questions, like "why does he say that?".
- The AI can mishear words and get answers wrong. Every answer links to the
  moments it comes from, so you can check.

## How it works

Most apps have a server that does the work and keeps your data. This one
doesn't. The website only hands your browser some files, and your browser does
the rest.

```mermaid
flowchart LR
    host["Any web host<br/>(only files)"] -->|the page| app
    subgraph browser["Your browser"]
        app["The app"] <--> db[("Your library<br/>and keys")]
    end
    app -->|video IDs| youtube["YouTube"]
    app -->|video links,<br/>questions| gemini["Google Gemini"]
    app -.->|questions,<br/>if you like| groq["Groq"]
```

That has a price and a reward:

| | |
| --- | --- |
| 👍 Costs nothing to run | However many people use it, it's just files |
| 👍 Private | There's no server that could see or lose your library |
| 👎 One browser | It doesn't follow you to your phone, unless you carry the file over |
| 👎 Page has to stay open | Nobody else is there to do the work |

### The life of a video

Here's what happens between pasting a link and getting an answer. Each step is
one small file, so this is also a good order to read the code in.

```mermaid
flowchart TD
    A["1. You paste a link"] --> B["2. The video is saved"]
    B --> C["3. It waits its turn"]
    C --> D["4. Gemini writes down 5 minutes"]
    D -->|more to go| C
    D -->|done| E["5. Lines become passages"]
    E --> F["6. You search for a word"]
    E --> G["7. You ask a question"]
```

1. **A link becomes an ID.** `youtu.be/…`, `/shorts/…`, `/watch?v=…`: all of
   them hide the same 11 characters.
   → [`youtube.ts`](src/lib/youtube.ts), `readVideoId`
2. **The video is saved.** YouTube tells the title, and it goes into the
   browser's own database.
   → [`library.ts`](src/lib/library.ts), `addVideos`, and [`db.ts`](src/lib/db.ts)
3. **It waits its turn.** A list remembers what's left to do, even after you
   close the page.
   → [`queue.ts`](src/lib/queue.ts), `transcribeNextPart`
4. **Gemini listens.** It opens the video itself, given the link, and writes
   down five minutes at a time.
   → [`gemini.ts`](src/lib/gemini.ts), `transcribe`
5. **Lines become passages.** Long enough to make sense alone, short enough to
   point at a moment.
   → [`transcript-text.ts`](src/lib/transcript-text.ts), `groupLines`
6. **Search** looks for each word in every title and passage, and knows that
   "saving" and "saved" belong together.
   → [`search.ts`](src/lib/search.ts) and [`words.ts`](src/lib/words.ts)
7. **Ask** has an AI read your transcripts and answer from only those. If they
   don't all fit, it first picks the videos to read.
   → [`ask.ts`](src/lib/ask.ts), `answerQuestion`

## Learn from it

### Six ideas worth taking with you

Each solves a problem you'll meet in other projects too.

<details>
<summary><b>1. Never trust an AI's answer. Make it show where it's from.</b></summary>

The AI gets your transcripts in numbered passages, and has to end each sentence with a number, like
`[3]`. The app turns the numbers into links to the moments. An answer without
any is not shown at all, because nobody could check it. This way of answering
from given texts is called *RAG*, retrieval-augmented generation.

Look at `readAnswer` in [`ask.ts`](src/lib/ask.ts).
</details>

<details>
<summary><b>2. Cut big jobs into small ones, and save after each.</b></summary>

In tests, the AI sometimes skipped half when asked for ten minutes at once. With five, it
didn't. And if something goes wrong in hour three, two hours and 55 minutes are
already safe.

Look at `PART_SECONDS` and `savePart` in [`queue.ts`](src/lib/queue.ts).
</details>

<details>
<summary><b>3. Not every error is the same.</b></summary>

A busy service: try again in a minute, then two, then four. A used-up daily
limit: wait until midnight in California, where Google's day starts. A private
video: give up on it, and go on with the next. A wrong key: stop everything and
say so.

Look at `recordFailure` in [`queue.ts`](src/lib/queue.ts).
</details>

<details>
<summary><b>4. Go by meaning, not by words.</b></summary>

You ask about "overspending", but the video says "budget". And the answer to
"what's his main point?" isn't in any one sentence. So the AI reads whole
transcripts, about five hours of speech at once.

If you have more than that, the app first asks the AI two things: which videos
sound right, and which words an answer would probably use. It then sends those
videos in full, and the best passages of the others.

Look at `gather` and `lookFor` in [`ask.ts`](src/lib/ask.ts).
</details>

<details>
<summary><b>5. Put private things after the #.</b></summary>

In `/search/?q=secret`, the host of a website sees "secret". In
`/search/#q=secret` it doesn't, because browsers never send what comes after
the `#`.

Look at [`address.ts`](src/lib/address.ts).
</details>

<details>
<summary><b>6. Decide what a page may talk to.</b></summary>

The page holds your keys. A *Content Security Policy* tells the browser to
refuse any connection except to YouTube, Google and Groq, even if bad code ever
got in.

Look at `policy` in [`layout.tsx`](src/app/layout.tsx).
</details>

### Find your way around

```text
src/
├── lib/          what the app does. Start here: no buttons, just logic
├── components/   what you see. The *-view.tsx files are whole pages
└── app/          which address shows which page
tests/            examples of what should happen, checked automatically
```

It's written in [TypeScript](https://www.typescriptlang.org) with
[React](https://react.dev) and [Next.js](https://nextjs.org), styled with
[Tailwind CSS](https://tailwindcss.com). The library is in
[IndexedDB](https://developer.mozilla.org/docs/Web/API/IndexedDB_API), a
database every browser has.

### Change something

The best way to understand code is to break it. After each change, look at the
page, and run `npm test`.

| Try this | Where | Level |
| --- | --- | --- |
| Give the site another name | [`site.ts`](src/lib/site.ts) | 🌱 |
| Change the colors | [`globals.css`](src/app/globals.css) | 🌱 |
| Add your own words to the front page demo | [`example.ts`](src/lib/example.ts) | 🌱 |
| Make a word in the title count twice as much | `score` in [`search.ts`](src/lib/search.ts) | 🌿 |
| Let answers be longer | `INSTRUCTIONS` in [`ask.ts`](src/lib/ask.ts) | 🌿 |
| Sort the Videos page by title | [`videos-view.tsx`](src/components/videos-view.tsx) | 🌿 |
| Understand ß and ü when searching | `matcher` in [`words.ts`](src/lib/words.ts) | 🌳 |
| Add your own notes to a video | a new store in [`db.ts`](src/lib/db.ts), like `collections` | 🌳 |

Broke a test? Good: read what it expected. It's telling you about a case you
hadn't thought of.

### Words you'll meet

| Word | What it means here |
| --- | --- |
| **API** | A way for programs to ask a service for something |
| **Key** | Proves to an API who's asking |
| **Passage** | A few sentences of a transcript, with their time |
| **Job** | A video that's waiting for its transcript |
| **Token** | A piece of a word. AI services count and limit these |
| **Store** | A table in the browser's database |
| **Static site** | A website made of plain files, with no program behind it |

## Put it online

This project's own site goes online by itself: each change to `main` is checked
first, then published by [`website.yml`](.github/workflows/website.yml). To put
up a copy of your own:

```bash
npm run build
```

This makes the whole site in `out/`, about 1 MB. Any web host can serve it. If
it lives in a folder of a site, as on GitHub Pages, build it with
`BASE_PATH=/that-folder npm run build`.

You'd then be the one offering an app, so read the rules first:
[YouTube's](https://developers.google.com/youtube/terms/developer-policies) and
[Google's for Gemini](https://aistudio.google.com/docs/terms). Among other
things, an app offered to people in the EU, Norway, Iceland, Liechtenstein,
Switzerland or the UK may only use Gemini with a paid key. Check that the
privacy page is true for your copy, and change `SOURCE` in
[`site.ts`](src/lib/site.ts) to where yours is.

## Check your changes

```bash
npm test && npm run lint && npm run build
```

## Licence

[MIT](LICENSE): do what you like with it, but there's no guarantee.

Independent, and not made or endorsed by YouTube or Google.
