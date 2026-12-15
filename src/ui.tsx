import type { Child } from "hono/jsx";
import { type Attachment, FOLDERS, type Folder, type Message, type MessageSummary } from "./db";

const css = `
:root:not([data-theme]){
 --paper:#fafbfc;--surface:#fff;--ink:#1c2230;--slate:#5b6475;--rule:#e3e6eb;
 --accent:#0d6b6b;--accent-hover:#0a5656;--accent-ink:#fff;--accent-wash:#e4f1f0;--danger:#a3262f;
 --serif:Charter,"Bitstream Charter","Sitka Text",Cambria,"Iowan Old Style",Georgia,serif;
 --pico-font-size:15px;--pico-line-height:1.45;
 --pico-background-color:var(--paper);--pico-color:var(--ink);--pico-muted-color:var(--slate);
 --pico-muted-border-color:var(--rule);--pico-border-radius:6px;
 --pico-primary:var(--accent);--pico-primary-background:var(--accent);--pico-primary-border:var(--accent);
 --pico-primary-hover:var(--accent-hover);--pico-primary-hover-background:var(--accent-hover);
 --pico-primary-hover-border:var(--accent-hover);--pico-primary-inverse:var(--accent-ink);
 --pico-primary-focus:color-mix(in srgb,var(--accent) 35%,transparent);
 --pico-form-element-spacing-vertical:.45rem;--pico-form-element-spacing-horizontal:.7rem;
}
@media (prefers-color-scheme:dark){:root:not([data-theme]){
 --paper:#14181e;--surface:#1a1f27;--ink:#e6e8ec;--slate:#98a1b2;--rule:#2a303b;
 --accent:#4fb3ad;--accent-hover:#6cc6c0;--accent-ink:#0b1a1a;--accent-wash:#1a2e2e;--danger:#f08a91;
}}
html,body{height:100%}
body{margin:0;display:grid;grid-template:"top" auto "nav" auto "list" 1fr/1fr;height:100dvh;overflow:hidden}
body.reading{grid-template-areas:"top" "nav" "read"}
body.page{grid-template-areas:"top" "nav" "main"}
body.reading .list,body:not(.reading) .read{display:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.top{grid-area:top;display:flex;align-items:center;gap:.5rem;padding:.5rem .75rem;border-bottom:1px solid var(--rule)}
.brand{font-weight:700;letter-spacing:-.01em;color:var(--ink);text-decoration:none}
.top form{margin:0}
.search{flex:1;min-width:0;max-width:34rem}
.search input{margin:0;height:2.4rem}
.top .out{margin-left:auto}
button.quiet,a.quiet{background:none;border:0;color:var(--slate);padding:.45rem .6rem;margin:0;font-size:.9rem;text-decoration:none;width:auto}
button.quiet:hover,a.quiet:hover{color:var(--ink);background:var(--accent-wash)}
nav.nav{grid-area:nav;display:flex;justify-content:flex-start;align-items:center;gap:.5rem;padding:.4rem .75rem;border-bottom:1px solid var(--rule);overflow-x:auto}
nav.nav .compose{margin:0;padding:.45rem .9rem;white-space:nowrap}
nav.nav ul{display:flex;gap:.15rem;list-style:none;padding:0;margin:0}
nav.nav li{display:block;list-style:none;margin:0;padding:0}
nav.nav li a{display:flex;justify-content:space-between;gap:.4rem;margin:0;padding:.5rem .65rem;border-radius:var(--pico-border-radius);color:var(--ink);text-decoration:none;white-space:nowrap}
nav.nav li a:hover{background:var(--accent-wash)}
nav.nav li a[aria-current]{background:var(--accent-wash);color:var(--accent);font-weight:650}
.nav .count{font-size:.8rem;font-weight:650;color:var(--accent)}
nav.nav hr{display:none}
.list{grid-area:list;margin:0;display:flex;flex-direction:column;background:var(--surface);min-height:0;min-width:0}
.list h1{font-size:1rem;margin:0;padding:.75rem 1rem;border-bottom:1px solid var(--rule)}
.list ol{list-style:none;padding:0;margin:0;overflow-y:auto;flex:1}
.list li{list-style:none;margin:0;padding:0;border-bottom:1px solid var(--rule)}
.list li a{display:grid;grid-template-columns:2.25rem 1fr auto;column-gap:.7rem;padding:.7rem 1rem .75rem .85rem;color:var(--ink);text-decoration:none;border-left:3px solid transparent}
.list li a:hover{background:color-mix(in srgb,var(--accent-wash) 55%,transparent)}
.list li a[aria-current]{background:var(--accent-wash)}
.list .avatar{grid-row:span 3}
.list .who,.list .subj,.list .snip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.list .subj,.list .snip{grid-column:2/4}
.list .snip{color:var(--slate);font-size:.875rem}
.list time{font-size:.8rem;color:var(--slate);align-self:baseline}
.list .unread a{border-left-color:var(--accent)}
.list .unread .who,.list .unread .subj{font-weight:700}
.list .unread time{color:var(--accent);font-weight:650}
.list li a.more{display:block;padding:.85rem 1rem;text-align:center;color:var(--accent)}
.avatar{display:inline-grid;place-items:center;width:2.25rem;height:2.25rem;border-radius:50%;font-size:.78rem;font-weight:700;
 background:hsl(var(--h) 45% 88%);color:hsl(var(--h) 45% 26%)}
@media (prefers-color-scheme:dark){.avatar{background:hsl(var(--h) 30% 24%);color:hsl(var(--h) 55% 82%)}}
.empty{color:var(--slate);padding:2.5rem 1.25rem;text-align:center}
.read{grid-area:read;overflow-y:auto;min-width:0;padding:1rem}
article.read{margin:0;border-radius:0;box-shadow:none;background:none}
.read .back{display:inline-block;margin-bottom:.75rem}
.read h2{font-family:var(--serif);font-size:1.4rem;line-height:1.25;font-weight:600;margin:0 0 1rem;max-width:40ch;letter-spacing:-.005em}
.from{display:grid;grid-template-columns:2.25rem 1fr auto;gap:.1rem .75rem;align-items:center;margin-bottom:1rem}
.from .avatar{grid-row:span 2}
.from p{margin:0;min-width:0;overflow-wrap:anywhere}
.from small{color:var(--slate)}
.from time{color:var(--slate);font-size:.8rem}
.tools{display:flex;flex-wrap:wrap;gap:.4rem;margin:0 0 1.25rem;padding-bottom:1rem;border-bottom:1px solid var(--rule)}
.tools form{margin:0}
.tools a[role=button],.tools button{margin:0;padding:.45rem .85rem;font-size:.9rem;width:auto}
.tools .danger{color:var(--danger);border-color:currentColor}
.notice{display:flex;align-items:center;gap:.75rem;flex-wrap:wrap;font-size:.875rem;color:var(--ink);background:var(--accent-wash);padding:.5rem .8rem;border-radius:var(--pico-border-radius);margin-bottom:1rem}
.notice a{font-weight:650}
.thread{margin:0 0 1.25rem;padding:0;list-style:none;border:1px solid var(--rule);border-radius:var(--pico-border-radius)}
.thread li{list-style:none;margin:0;padding:0}
.thread li+li{border-top:1px solid var(--rule)}
.thread a{display:grid;grid-template-columns:auto 1fr auto;gap:.75rem;padding:.5rem .75rem;font-size:.875rem;color:var(--ink);text-decoration:none}
.thread a:hover{background:var(--accent-wash)}
.thread span{color:var(--slate);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.thread time{color:var(--slate)}
.letter{font-family:var(--serif);font-size:1.06rem;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;max-width:68ch;background:none;padding:0;margin:0;color:var(--ink)}
iframe.html{display:block;width:100%;height:70vh;border:1px solid var(--rule);border-radius:var(--pico-border-radius);background:#fff}
.files{margin-top:1.25rem;display:flex;flex-wrap:wrap;gap:.5rem;padding:0;list-style:none}
.files li{list-style:none;margin:0}
.files a{display:inline-block;padding:.45rem .75rem;border:1px solid var(--rule);border-radius:var(--pico-border-radius);font-size:.875rem;text-decoration:none}
.files small{color:var(--slate);margin-left:.35rem}
.idle{display:grid;place-items:center;height:100%;margin:0;color:var(--slate)}
main.main{grid-area:main;overflow-y:auto;padding:1rem;background:var(--surface)}
main.main>*{max-width:46rem}
[role=group] button{white-space:nowrap}
main.main h1{font-size:1.3rem}
.envelope{display:grid;grid-template-columns:4rem 1fr;align-items:center;column-gap:.6rem;border-bottom:1px solid var(--rule);margin-bottom:1rem}
.envelope label{color:var(--slate);font-size:.9rem;margin:0}
.envelope input{margin:.2rem 0}
textarea.body{min-height:40vh;font-family:var(--serif);font-size:1.02rem;line-height:1.6}
.send{display:flex;gap:.75rem;align-items:center}
.send button{width:auto;margin:0}
.alert{color:var(--danger);font-weight:600}
main.login{grid-column:1/-1;grid-row:1/-1;width:100%;max-width:21rem;margin:16vh auto;padding:0 1rem}
.login h1{font-size:1.4rem}
code.key{word-break:break-all}
@media (min-width:720px){
 body:not(.page){grid-template:"top top" auto "nav nav" auto "list read" 1fr/minmax(17rem,22rem) 1fr}
 body.reading .list{display:flex}
 body:not(.reading) .read{display:block}
 .list{border-right:1px solid var(--rule)}
 .read{padding:1.5rem 2rem 2rem}
 .read .back{display:none}
 .read h2{font-size:1.65rem}
 .top{gap:1rem;padding:.55rem 1rem}
 main.main{padding:1.5rem 2rem}
}
@media (min-width:1100px){
 body:not(.page){grid-template:"top top top" auto "nav list read" 1fr/11.5rem minmax(19rem,26rem) 1fr}
 body.page{grid-template:"top top" auto "nav main" 1fr/11.5rem 1fr}
 .brand{width:10.5rem}
 nav.nav{display:block;padding:.75rem .6rem;border-bottom:0;overflow-y:auto}
 nav.nav .compose{display:block;width:100%;margin:0 0 .9rem}
 nav.nav ul{display:block}
 nav.nav li a{margin:0 0 .1rem}
 nav.nav hr{display:block;margin:.6rem .4rem;border-color:var(--rule)}
 .list,main.main{border-left:1px solid var(--rule)}
}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
`;

// Server renders UTC; /time.js rewrites each <time> into the browser's timezone.
const fmt = (ms: number, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en", { timeZone: "UTC", ...opts }).format(ms);
const short = (ms: number) =>
  new Date(ms).toDateString() === new Date().toDateString()
    ? fmt(ms, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    : fmt(ms, { month: "short", day: "numeric" });
const full = (ms: number) => fmt(ms, { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }) + " UTC";
const Time = ({ ms, long }: { ms: number; long?: boolean }) => (
  <time datetime={new Date(ms).toISOString()} title={full(ms)} data-long={long ? "" : undefined}>
    {long ? full(ms) : short(ms)}
  </time>
);

type Person = { address: string; name: string };
const people = (json: string) => JSON.parse(json) as Person[];
const names = (json: string) => people(json).map((r) => r.name || r.address).join(", ");
const label = (f: Folder) => f[0].toUpperCase() + f.slice(1);
const display = (m: MessageSummary) => m.from_name || m.from_addr;
const counterpart = (m: MessageSummary) =>
  m.folder === "sent"
    ? { name: `To ${names(m.to_json)}`, address: people(m.to_json)[0]?.address ?? "" }
    : { name: display(m), address: m.from_addr };

const Avatar = ({ name, address }: { name: string; address: string }) => {
  const words = name.replace(/^To /, "").split(/[\s@._-]+/).filter(Boolean);
  const initials = ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
  const hue = [...address].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  return (
    <span class="avatar" style={`--h:${hue}`} aria-hidden="true">
      {initials}
    </span>
  );
};

type Counts = Partial<Record<Folder, number>>;

const Page = ({ title, bodyClass, children }: { title: string; bodyClass?: string; children: Child }) => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="color-scheme" content="light dark" />
      <title>{title} · cfmail</title>
      <link rel="stylesheet" href="/pico.css" />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <script src="/time.js" defer></script>
    </head>
    <body class={bodyClass}>{children}</body>
  </html>
);

const Chrome = ({ q, current, counts }: { q?: string; current?: Folder | "settings"; counts: Counts }) => (
  <>
    <header class="top">
      <a class="brand" href="/">
        cfmail
      </a>
      <form class="search" method="get" action="/" role="search">
        <input type="search" name="q" value={q ?? ""} placeholder="Search mail" aria-label="Search mail" accesskey="/" />
      </form>
      <form class="out" method="post" action="/logout">
        <button type="submit" class="quiet">
          Log out
        </button>
      </form>
    </header>
    <nav class="nav" aria-label="Mailboxes">
      <a href="/compose" role="button" class="compose" accesskey="c">
        Compose
      </a>
      <ul>
        {FOLDERS.map((f) => (
          <li>
            <a href={`/?folder=${f}`} aria-current={f === current ? "page" : undefined}>
              <span>{label(f)}</span>
              {f !== "sent" && !!counts[f] && (
                <span class="count">
                  {counts[f]}
                  <span class="sr"> unread</span>
                </span>
              )}
            </a>
          </li>
        ))}
        <li>
          <hr />
        </li>
        <li>
          <a href="/settings" aria-current={current === "settings" ? "page" : undefined}>
            Settings
          </a>
        </li>
      </ul>
    </nav>
  </>
);

export const LoginPage = ({ failed }: { failed?: boolean }) => (
  <Page title="Log in" bodyClass="page">
    <main class="login">
      <h1>cfmail</h1>
      <form method="post" action="/login">
        <label for="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autocomplete="current-password"
          required
          autofocus
          aria-invalid={failed ? "true" : undefined}
          aria-describedby={failed ? "login-error" : undefined}
        />
        {failed && <small id="login-error">That password is not right. Try again.</small>}
        <button type="submit">Log in</button>
      </form>
    </main>
  </Page>
);

const frameDoc = (html: string, images: boolean) =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${images ? "https: " : ""}data: cid:">` +
  `<meta name="referrer" content="no-referrer"><base target="_blank">` +
  `<style>body{font:15px/1.5 system-ui,sans-serif;color:#1c2230;margin:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>` +
  html;
const hasRemote = (html: string) => /(src|background)\s*=\s*["']?https?:|url\(\s*["']?https?:/i.test(html);

type Open = { m: Message; attachments: Omit<Attachment, "r2_key">[]; thread: MessageSummary[]; images: boolean };

const Reader = ({ m, attachments, thread, images }: Open) => {
  const subject = m.subject || "(no subject)";
  return (
    <article class="read" aria-label={subject}>
      <a class="back" href={`/?folder=${m.folder}`}>
        ← {label(m.folder)}
      </a>
      <h2>{subject}</h2>
      <div class="from">
        <Avatar name={display(m)} address={m.from_addr} />
        <p>
          <strong>{display(m)}</strong> {m.from_name && <small>{m.from_addr}</small>}
        </p>
        <Time ms={m.created_at} long />
        <small style="grid-column:2/4">
          to {names(m.to_json)}
          {m.cc_json !== "[]" && <>, cc {names(m.cc_json)}</>}
        </small>
      </div>
      <div class="tools">
        <a href={`/compose?reply=${m.id}`} role="button" accesskey="r">
          Reply
        </a>
        {(["inbox", "archive", "trash"] as const)
          .filter((f) => f !== m.folder && !(f === "inbox" && m.folder === "sent"))
          .map((f) => (
            <form method="post" action={`/m/${m.id}/move`}>
              <input type="hidden" name="folder" value={f} />
              <button
                type="submit"
                class="secondary outline"
                accesskey={f === "archive" ? "e" : f === "trash" ? "#" : undefined}
              >
                {f === "inbox" ? "Move to Inbox" : label(f)}
              </button>
            </form>
          ))}
        {m.folder !== "sent" && (
          <form method="post" action={`/m/${m.id}/unread`}>
            <button type="submit" class="secondary outline" accesskey="u">
              Mark unread
            </button>
          </form>
        )}
        {m.folder === "trash" && (
          <form method="post" action={`/m/${m.id}/delete`}>
            <button type="submit" class="outline danger">
              Delete forever
            </button>
          </form>
        )}
      </div>
      {thread.length > 0 && (
        <ol class="thread" aria-label="Other messages in this conversation">
          {thread.map((t) => (
            <li>
              <a href={`/m/${t.id}`}>
                <strong>{counterpart(t).name}</strong>
                <span>{t.snippet || t.subject}</span>
                <Time ms={t.created_at} />
              </a>
            </li>
          ))}
        </ol>
      )}
      {m.html && !images && hasRemote(m.html) && (
        <p class="notice">
          Remote images are hidden, so the sender can't tell when you open this.
          <a href={`/m/${m.id}?images=1`}>Show images</a>
        </p>
      )}
      {m.html ? (
        <iframe
          class="html"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcdoc={frameDoc(m.html, images)}
          title="Message body"
        />
      ) : (
        <pre class="letter">{m.text}</pre>
      )}
      {attachments.length > 0 && (
        <ul class="files" aria-label="Attachments">
          {attachments.map((a) => (
            <li>
              <a href={`/api/attachments/${a.id}`} download>
                {a.filename ?? "attachment"}
                <small>{Math.ceil(a.size / 1024)} KB</small>
              </a>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
};

type MailProps = {
  folder: Folder;
  q?: string;
  counts: Counts;
  messages: MessageSummary[];
  cursor: string | null;
  open?: Open;
};

export const MailPage = ({ folder, q, counts, messages, cursor, open }: MailProps) => {
  const heading = q ? `Results for “${q}”` : label(folder);
  const older = q ? `/?q=${encodeURIComponent(q)}&cursor=${cursor}` : `/?folder=${folder}&cursor=${cursor}`;
  return (
    <Page title={open ? open.m.subject || "(no subject)" : heading} bodyClass={open ? "reading" : undefined}>
      <Chrome q={q} current={q ? undefined : folder} counts={counts} />
      <section class="list" aria-label={heading}>
        <h1>{heading}</h1>
        {messages.length ? (
          <ol>
            {messages.map((m) => {
              const who = counterpart(m);
              return (
                <li class={m.is_read ? undefined : "unread"}>
                  <a href={`/m/${m.id}`} aria-current={open?.m.id === m.id ? "true" : undefined}>
                    <Avatar {...who} />
                    <span class="who">{who.name}</span>
                    <Time ms={m.created_at} />
                    <span class="subj">{m.subject || "(no subject)"}</span>
                    <span class="snip">{m.snippet}</span>
                  </a>
                </li>
              );
            })}
            {cursor && (
              <li>
                <a class="more" href={older}>
                  Older messages
                </a>
              </li>
            )}
          </ol>
        ) : (
          <p class="empty">
            {q ? "No mail matches that search." : folder === "inbox" ? "Your inbox is empty." : `Nothing in ${label(folder)}.`}
          </p>
        )}
      </section>
      {open ? (
        <Reader {...open} />
      ) : (
        <div class="read">{messages.length > 0 && <p class="idle">Pick a message to read it here.</p>}</div>
      )}
    </Page>
  );
};

export const quoteReply = (m: Message) =>
  `\n\nOn ${full(m.created_at)}, ${display(m)} wrote:\n` +
  (m.text ?? m.snippet)
    .trimEnd()
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

export type ComposeValues = { from: string; to: string; cc: string; subject: string; text: string; reply?: string };

export const ComposePage = ({
  domain,
  counts,
  values,
  error,
}: {
  domain: string;
  counts: Counts;
  values: ComposeValues;
  error?: string;
}) => (
  <Page title={values.reply ? "Reply" : "New message"} bodyClass="page">
    <Chrome counts={counts} />
    <main class="main">
      <h1>{values.reply ? "Reply" : "New message"}</h1>
      {error && (
        <p class="alert" role="alert">
          {error}
        </p>
      )}
      <form method="post" action="/compose">
        {values.reply && <input type="hidden" name="reply" value={values.reply} />}
        <div class="envelope">
          <label for="from">From</label>
          <input
            id="from"
            name="from"
            type="email"
            value={values.from}
            required
            pattern={`.+@${domain.replace(/\./g, "\\.")}`}
            title={`Any address @${domain}`}
          />
          <label for="to">To</label>
          <input id="to" name="to" type="email" multiple value={values.to} required autofocus={!values.reply} />
          <label for="cc">Cc</label>
          <input id="cc" name="cc" type="email" multiple value={values.cc} />
          <label for="subject">Subject</label>
          <input id="subject" name="subject" value={values.subject} />
        </div>
        <label for="text" class="sr">
          Message
        </label>
        <textarea id="text" name="text" class="body" required autofocus={!!values.reply}>
          {values.text}
        </textarea>
        <div class="send">
          <button type="submit">Send</button>
          <a class="quiet" href="/">
            Discard
          </a>
        </div>
      </form>
    </main>
  </Page>
);

type KeyRow = { id: string; name: string; prefix: string; created_at: number; last_used_at: number | null };

export const SettingsPage = ({ counts, keys, newKey }: { counts: Counts; keys: KeyRow[]; newKey?: string }) => (
  <Page title="Settings" bodyClass="page">
    <Chrome current="settings" counts={counts} />
    <main class="main">
      <h1>API keys</h1>
      <p>
        Apps and AI assistants use a key to read and send your mail through the REST API at <code>/api</code> and the
        MCP server at <code>/mcp</code>. Send it as <code>Authorization: Bearer &lt;key&gt;</code>.
      </p>
      {newKey && (
        <p class="notice" role="status">
          <span>
            Copy this key now. It won't be shown again.
            <br />
            <code class="key">{newKey}</code>
          </span>
        </p>
      )}
      <form method="post" action="/settings/keys">
        <fieldset role="group">
          <input name="name" aria-label="Key name" placeholder="Name it after where it's used" required maxlength={100} />
          <button type="submit">Create key</button>
        </fieldset>
      </form>
      {keys.length ? (
        <div class="overflow-auto">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Key</th>
                <th>Created</th>
                <th>Last used</th>
                <th>
                  <span class="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr>
                  <td>{k.name}</td>
                  <td>
                    <code>{k.prefix}…</code>
                  </td>
                  <td>
                    <Time ms={k.created_at} />
                  </td>
                  <td>{k.last_used_at ? <Time ms={k.last_used_at} /> : "Never"}</td>
                  <td>
                    <form method="post" action={`/settings/keys/${k.id}/delete`} style="margin:0">
                      <button type="submit" class="quiet">
                        Revoke
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p class="empty">No keys yet. Create one to connect an app or assistant.</p>
      )}
    </main>
  </Page>
);
