import type { Child } from "hono/jsx";
import { version } from "../package.json";
import { appJsVersion } from "./app-js";
import { type Attachment, type Draft, type Folder, type Message, type MessageSummary } from "./db";

const css = `
:root:not([data-theme]){
 --paper:#fafbfc;--surface:#fff;--ink:#1c2230;--slate:#5b6475;--rule:#e3e6eb;
 --accent:#0d6b6b;--accent-hover:#0a5656;--accent-ink:#fff;--accent-wash:#e4f1f0;--danger:#a3262f;--danger-ink:#fff;
 --toast-action:#8fdcd6;--star:#c48a00;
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
 --accent:#4fb3ad;--accent-hover:#6cc6c0;--accent-ink:#0b1a1a;--accent-wash:#1a2e2e;--danger:#f08a91;--danger-ink:#2a0d10;
 --toast-action:#0d6b6b;--star:#f2c14e;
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
.who .count{margin-left:.4rem;font-weight:400;color:var(--slate)}
nav.nav .folders{display:flex;order:-1;padding:.45rem;color:var(--ink);anchor-name:--folders}
nav.nav ul[popover]{position-anchor:--folders;inset:auto;top:anchor(bottom);left:anchor(left);margin:.3rem 0 0;display:none;min-width:12rem;padding:.3rem;border:1px solid var(--rule);border-radius:var(--pico-border-radius);background:var(--surface);color:var(--ink);box-shadow:0 .5rem 1.5rem #0003}
nav.nav ul:popover-open{display:block}
nav.nav hr{margin:.3rem .4rem;border-color:var(--rule)}
.list{grid-area:list;margin:0;display:flex;flex-direction:column;background:var(--surface);min-height:0;min-width:0}
.list .head{display:flex;align-items:center;justify-content:space-between;gap:.5rem;min-height:3rem;padding:.4rem .6rem .4rem 1rem;border-bottom:1px solid var(--rule)}
.list h1{font-size:1rem;margin:0}
.list:has(.picked ol :checked) .head{display:none}
form.picked{display:flex;flex-direction:column;flex:1;min-height:0;margin:0;counter-reset:sel}
.list ol{list-style:none;padding:0;margin:0;overflow-y:auto;flex:1}
.list li{list-style:none;margin:0;padding:0;border-bottom:1px solid var(--rule);display:grid;grid-template-columns:3.15rem 1fr;border-left:3px solid transparent}
.list li:hover{background:color-mix(in srgb,var(--accent-wash) 55%,transparent)}
.list li:has(a[aria-current]),.list li:has(:checked){background:var(--accent-wash)}
.pick{display:grid;place-items:center;align-self:start;margin:0;padding:.7rem 0 0 .4rem;cursor:pointer}
.pick>*{grid-area:1/1}
.pick input[type=checkbox]{margin:0;width:1.2rem;height:1.2rem;opacity:0}
.pick input:checked{counter-increment:sel}
.list li:hover .pick input,.pick:focus-within input,.picked:has(ol :checked) .pick input{opacity:1}
.list li:hover .pick .avatar,.pick:focus-within .avatar,.picked:has(ol :checked) .pick .avatar{visibility:hidden}
.list li a{display:grid;grid-template-columns:1fr auto;column-gap:.6rem;padding:.7rem 1rem .75rem .35rem;color:var(--ink);text-decoration:none;min-width:0}
.list .who,.list .subj,.list .snip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.list .subj,.list .snip{grid-column:1/3}
.list .snip{color:var(--slate);font-size:.875rem}
.list .meta{display:flex;align-items:center;gap:.35rem;color:var(--slate)}
.list time{font-size:.8rem;color:var(--slate)}
.list .starred{color:var(--star);font-size:.85rem}
.list li.unread{border-left-color:var(--accent)}
.list .unread .who,.list .unread .subj{font-weight:700}
.list .unread time{color:var(--accent);font-weight:650}
.list li.more{display:block}
.drafts li{grid-template-columns:1fr}
.drafts li a{padding-left:1rem}
.send .saved{color:var(--slate);font-size:.85rem}
.list li.more a{display:block;padding:.85rem 1rem;text-align:center;color:var(--accent)}
.bulk{display:none;order:-1;flex-wrap:wrap;align-items:center;gap:.35rem;min-height:3rem;padding:.4rem .6rem .4rem 1rem;border-bottom:1px solid var(--rule);background:var(--surface)}
.picked:has(ol :checked) .bulk{display:flex}
.bulk .n::after{content:counter(sel) " selected";font-weight:650;margin-right:.4rem}
.bulk input.all{margin:0 .25rem 0 0}
.bulk button{width:auto;margin:0;padding:.35rem .7rem;font-size:.875rem}
.avatar{display:inline-grid;place-items:center;width:2.25rem;height:2.25rem;border-radius:50%;font-size:.78rem;font-weight:700;
 background:hsl(var(--h) 45% 88%);color:hsl(var(--h) 45% 26%)}
@media (prefers-color-scheme:dark){.avatar{background:hsl(var(--h) 30% 24%);color:hsl(var(--h) 55% 82%)}}
.empty{color:var(--slate);padding:2.5rem 1.25rem;text-align:center}
.read{grid-area:read;overflow-y:auto;min-width:0;padding:1rem}
article.read{margin:0;border-radius:0;box-shadow:none;background:none}
.read .back{display:inline-block;margin-bottom:.75rem}
.subject{display:flex;align-items:flex-start;gap:.5rem;margin-bottom:1rem}
.subject form{margin:0}
.read h2{flex:1;font-family:var(--serif);font-size:1.4rem;line-height:1.25;font-weight:600;margin:0;max-width:40ch;letter-spacing:-.005em}
button.star{background:none;border:0;padding:.15rem .35rem;margin:0;width:auto;font-size:1.4rem;line-height:1;color:var(--slate)}
button.star.on{color:var(--star)}
button.star:hover{background:var(--accent-wash)}
.from{display:grid;grid-template-columns:2.25rem 1fr auto;gap:.1rem .75rem;align-items:center;margin-bottom:1rem}
.from .avatar{grid-row:span 2}
.from .sender{min-width:0;overflow-wrap:anywhere}
.from form{display:inline;margin:0}
.from small{color:var(--slate)}
.from time{color:var(--slate);font-size:.8rem}
.tools{display:flex;flex-wrap:wrap;gap:.5rem 1.25rem;margin:0 0 1.25rem;padding-bottom:1rem;border-bottom:1px solid var(--rule)}
.tools .respond,.tools .file{display:flex;flex-wrap:wrap;gap:.4rem}
.tools form{margin:0}
.tools a[role=button],.tools button{margin:0;padding:.45rem .85rem;font-size:.9rem;width:auto}
.danger:not(.outline):not(.quiet){background:var(--danger);border-color:var(--danger);color:var(--danger-ink)}
.outline.danger{color:var(--danger);border-color:currentColor;background:none}
.quiet.danger{color:var(--danger)}
.confirm{margin:auto;width:min(26rem,calc(100% - 2rem));padding:1.25rem 1.25rem 1rem;border:1px solid var(--rule);border-radius:10px;background:var(--surface);color:var(--ink);box-shadow:0 20px 60px rgb(0 0 0/.28)}
.confirm::backdrop{background:rgb(12 16 22/.45)}
.confirm h2{font-family:inherit;font-size:1.1rem;font-weight:650;margin:0 0 .5rem;max-width:none}
.confirm p{margin:0 0 1.1rem;color:var(--slate);font-size:.95rem}
.confirm .actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:.5rem}
.confirm form{margin:0}
.confirm button,.confirm a[role=button]{width:auto;margin:0;padding:.5rem 1rem}
.toast{position:fixed;z-index:10;left:50%;bottom:1rem;transform:translateX(-50%);display:flex;align-items:center;gap:.75rem;width:max-content;max-width:calc(100% - 2rem);padding:.55rem .5rem .55rem 1rem;border-radius:8px;background:var(--ink);color:var(--paper);box-shadow:0 8px 28px rgb(0 0 0/.22);font-size:.92rem;animation:toast 10s forwards}
.toast:hover,.toast:focus-within{animation-play-state:paused}
.toast form{margin:0}
.toast a,.toast button{background:none;border:0;margin:0;padding:.3rem .55rem;width:auto;font-size:inherit;font-weight:650;color:var(--toast-action);text-decoration:none}
@keyframes toast{0%{opacity:0;translate:0 .5rem}3%,92%{opacity:1;translate:0}100%{opacity:0;visibility:hidden}}
@media (prefers-reduced-motion:reduce){.toast{animation:none}}
.notice{display:flex;align-items:center;gap:.75rem;flex-wrap:wrap;font-size:.875rem;color:var(--ink);background:var(--accent-wash);padding:.5rem .8rem;border-radius:var(--pico-border-radius);margin-bottom:1rem}
.notice a{font-weight:650}
.keys{display:grid;grid-template-columns:auto 1fr;gap:.35rem 1rem;margin:0 0 1rem}
.keys dt{display:flex;gap:.25rem;margin:0}
.keys dd{margin:0}
.blocked{list-style:none;padding:0}
.blocked li{display:flex;align-items:center;justify-content:space-between;gap:1rem;list-style:none}
.blocked form{margin:0}
.notice.warning{color:var(--danger);background:color-mix(in srgb,var(--danger) 12%,transparent)}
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
main.main h1,.main h2{font-size:1.3rem}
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
 .toast{left:1.25rem;transform:none}
 nav.nav .folders{display:none}
 nav.nav ul[popover]{display:flex;position:static;min-width:0;margin:0;padding:0;border:0;background:none;box-shadow:none;overflow:visible}
 nav.nav hr{display:none}
 main.main{padding:1.5rem 2rem}
}
@media (min-width:1100px){
 body:not(.page){grid-template:"top top top" auto "nav list read" 1fr/11.5rem minmax(19rem,26rem) 1fr}
 body.page{grid-template:"top top" auto "nav main" 1fr/11.5rem 1fr}
 .brand{width:10.5rem}
 nav.nav{display:block;padding:.75rem .6rem;border-bottom:0;overflow-y:auto}
 nav.nav .compose{display:block;width:100%;margin:0 0 .9rem}
 nav.nav ul[popover]{display:block}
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
export const fullDate = (ms: number) => fmt(ms, { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }) + " UTC";
const Time = ({ ms, long }: { ms: number; long?: boolean }) => (
  <time datetime={new Date(ms).toISOString()} title={fullDate(ms)} data-long={long ? "" : undefined}>
    {long ? fullDate(ms) : short(ms)}
  </time>
);

type Person = { address: string; name: string };
const people = (json: string) => JSON.parse(json) as Person[];
export const namesOf = (json: string) => people(json).map((r) => r.name || r.address).join(", ");
export const label = (f: View) => f[0].toUpperCase() + f.slice(1);
const display = (m: MessageSummary) => m.from_name || m.from_addr;
const counterpart = (m: MessageSummary) =>
  m.folder === "sent"
    ? { name: `To ${namesOf(m.to_json)}`, address: people(m.to_json)[0]?.address ?? "" }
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

type Counts = Partial<Record<Folder | "drafts", number>>;
export type View = Folder | "starred" | "drafts";
export type Flash = { text: string; undo?: Partial<Record<Folder, string[]>>; unblock?: string[]; view?: string };
const VIEWS: View[] = ["inbox", "starred", "drafts", "sent", "archive", "spam", "trash"];

const Toast = ({ flash }: { flash?: Flash }) =>
  flash ? (
    <div class="toast" role="status">
      <span>{flash.text}</span>
      {flash.view && <a href={flash.view}>View message</a>}
      {flash.undo && (
        <form method="post" action="/restore">
          {Object.entries(flash.undo).flatMap(([folder, ids]) =>
            ids!.map((id) => <input type="hidden" name="restore" value={`${id}:${folder}`} />),
          )}
          {flash.unblock?.map((a) => (
            <input type="hidden" name="unblock" value={a} />
          ))}
          <button type="submit">Undo</button>
        </form>
      )}
    </div>
  ) : null;

const Confirm = ({ id, title, children, action }: { id: string; title: string; children: Child; action: Child }) => (
  <div popover="auto" id={id} role="alertdialog" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} class="confirm">
    <h2 id={`${id}-t`}>{title}</h2>
    <p id={`${id}-d`}>{children}</p>
    <div class="actions">
      <button type="button" class="secondary outline" popovertarget={id} popovertargetaction="hide" autofocus>
        Cancel
      </button>
      {action}
    </div>
  </div>
);
const Ask = ({ id, label: text, class: cls }: { id: string; label: string; class?: string }) => (
  <button type="button" class={cls ?? "outline danger"} popovertarget={id}>
    {text}
  </button>
);
const Clip = () => (
  <svg class="clip" viewBox="0 0 16 16" width="14" height="14" role="img" aria-label="Has attachments">
    <path d="M10.5 4.5 5.8 9.2a1.3 1.3 0 0 0 1.8 1.8l5-5a2.6 2.6 0 0 0-3.7-3.7l-5 5a3.9 3.9 0 0 0 5.5 5.5l4.2-4.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
  </svg>
);

const Page = ({ title, bodyClass, children }: { title: string; bodyClass?: string; children: Child }) => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="color-scheme" content="light dark" />
      <title>{title} · cfmail</title>
      <link rel="stylesheet" href="/pico.css" />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <script src={`/app.js?v=${appJsVersion}`} defer></script>
    </head>
    <body class={bodyClass}>{children}</body>
  </html>
);

const SHORTCUTS: [string[], string][] = [
  [["j", "k"], "Next or previous message in the list"],
  [["o"], "Open the message"],
  [["x"], "Select the message"],
  [["e"], "Archive"],
  [["#"], "Trash"],
  [["!"], "Report spam"],
  [["s"], "Star or unstar"],
  [["U"], "Mark unread"],
  [["I"], "Mark read, for selected messages"],
  [["r"], "Reply"],
  [["a"], "Reply all"],
  [["f"], "Forward"],
  [["c"], "Compose"],
  [["/"], "Search"],
  [["u"], "Back to the list"],
  [["?"], "Show these shortcuts"],
];

const Shortcuts = () => (
  <div id="keys" popover="auto" class="confirm" role="dialog" aria-labelledby="keys-title">
    <h2 id="keys-title">Keyboard shortcuts</h2>
    <dl class="keys">
      {SHORTCUTS.map(([keys, what]) => (
        <>
          <dt>
            {keys.map((k) => (
              <kbd>{k}</kbd>
            ))}
          </dt>
          <dd>{what}</dd>
        </>
      ))}
    </dl>
    <p>With messages selected, e, #, !, s, U and I act on all of them.</p>
  </div>
);

const Chrome = ({ q, current, counts, flash }: { q?: string; current?: View | "settings"; counts: Counts; flash?: Flash }) => (
  <>
    <header class="top">
      <a class="brand" href="/">
        cfmail
      </a>
      <form class="search" method="get" action="/" role="search">
        <input type="search" name="q" value={q ?? ""} placeholder="Search mail" aria-label="Search mail" data-key="/" />
      </form>
      <form class="out" method="post" action="/logout">
        <button type="submit" class="quiet">
          Log out
        </button>
      </form>
    </header>
    <Shortcuts />
    <nav class="nav" aria-label="Mailboxes">
      <a href="/compose" role="button" class="compose" data-key="c">
        Compose
      </a>
      <button type="button" class="folders quiet" popovertarget="folders" aria-label="Folders"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg></button>
      <ul id="folders" popover="auto">
        {VIEWS.map((f) => (
          <li>
            <a href={`/?folder=${f}`} aria-current={f === current ? "page" : undefined}>
              <span>{label(f)}</span>
              {f !== "sent" && f !== "starred" && !!counts[f] && (
                <span class="count">
                  {counts[f]}
                  <span class="sr">{f === "drafts" ? " drafts" : " unread"}</span>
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
    <Toast flash={flash} />
  </>
);

const LOGIN_ERRORS = {
  wrong: "That password is not right. Try again.",
  blocked: "Too many sign-in attempts. Wait a minute, then try again.",
};

export const LoginPage = ({ failed }: { failed?: keyof typeof LOGIN_ERRORS }) => (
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
        {failed && <small id="login-error">{LOGIN_ERRORS[failed]}</small>}
        <button type="submit">Log in</button>
      </form>
    </main>
  </Page>
);

const frameDoc = (html: string, images: boolean, origin: string) =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${images ? `${origin} ` : ""}data: cid:">` +
  `<meta name="referrer" content="no-referrer"><base target="_blank">` +
  `<style>body{font:15px/1.5 system-ui,sans-serif;color:#1c2230;margin:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>` +
  html;
const hasRemote = (html: string) => /(src|background)\s*=\s*["']?https?:|url\(\s*["']?https?:/i.test(html);

type Open = {
  m: Message;
  attachments: Omit<Attachment, "r2_key">[];
  thread: MessageSummary[];
  images: boolean;
  origin: string;
  offerAlways: boolean;
  replyAll: boolean;
};

const MoveButton = ({ id, to }: { id: string; to: Folder }) => (
  <form method="post" action={`/m/${id}/move`}>
    <input type="hidden" name="folder" value={to} />
    <button
      type="submit"
      class="secondary outline"
      data-key={to === "archive" ? "e" : to === "trash" ? "#" : undefined}
    >
      {to === "inbox" ? "Move to Inbox" : to === "archive" ? "Archive" : "Trash"}
    </button>
  </form>
);

const SpamButton = ({ m }: { m: Message }) =>
  m.folder === "sent" ? null : (
    <form method="post" action={`/m/${m.id}/${m.folder === "spam" ? "notspam" : "spam"}`}>
      <button type="submit" class="secondary outline" data-key={m.folder === "spam" ? undefined : "!"}>
        {m.folder === "spam" ? "Not spam" : "Report spam"}
      </button>
    </form>
  );

const SenderWarnings = ({ m }: { m: Message }) => {
  const domain = m.from_addr.split("@")[1];
  const shownAddress = m.from_name?.match(/[^\s<>"]+@[^\s<>"]+/)?.[0];
  return (
    <>
      {m.dmarc === "fail" && (
        <p class="notice warning" role="note">
          This message may not be from {domain}. It failed the checks {domain} publishes for its mail. Don't trust its
          links, attachments or requests for money.
        </p>
      )}
      {m.dmarc && m.dmarc !== "pass" && m.dmarc !== "fail" && (
        <p class="notice" role="note">
          cfmail couldn't verify that this message is from {domain}.
        </p>
      )}
      {shownAddress && shownAddress.toLowerCase() !== m.from_addr.toLowerCase() && (
        <p class="notice warning" role="note">
          The name shows {shownAddress}, but this was sent from {m.from_addr}.
        </p>
      )}
    </>
  );
};

const Reader = ({ m, attachments, thread, images, origin, offerAlways, replyAll }: Open) => {
  const subject = m.subject || "(no subject)";
  const moves = (["inbox", "archive", "trash"] as const).filter(
    (f) => f !== m.folder && !(f === "inbox" && (m.folder === "sent" || m.folder === "spam")),
  );
  return (
    <article class="read" aria-label={subject}>
      <a class="back" href={`/?folder=${m.folder}`} data-key="u">
        ← {label(m.folder)}
      </a>
      <div class="subject">
        <h2>{subject}</h2>
        <form method="post" action={`/m/${m.id}/star`}>
          <button
            type="submit"
            class={m.is_starred ? "star on" : "star"}
            aria-pressed={m.is_starred ? "true" : "false"}
            title={m.is_starred ? "Remove star" : "Star"}
            data-key="s"
          >
            <span aria-hidden="true">{m.is_starred ? "★" : "☆"}</span>
            <span class="sr">Starred</span>
          </button>
        </form>
      </div>
      <div class="from">
        <Avatar name={display(m)} address={m.from_addr} />
        <div class="sender">
          <strong>{display(m)}</strong> {m.from_name && <small>{m.from_addr}</small>}
          {m.unsubscribe && (
            <form method="post" action={`/m/${m.id}/unsubscribe`}>
              <button type="submit" class="quiet">
                Unsubscribe
              </button>
            </form>
          )}
        </div>
        <Time ms={m.created_at} long />
        <small style="grid-column:2/4">
          to {namesOf(m.to_json)}
          {m.cc_json !== "[]" && <>, cc {namesOf(m.cc_json)}</>}
        </small>
      </div>
      <SenderWarnings m={m} />
      <div class="tools">
        <div class="respond">
          <a href={`/compose?reply=${m.id}`} role="button" data-key="r">
            Reply
          </a>
          {replyAll && (
            <a href={`/compose?reply=${m.id}&all=1`} role="button" class="secondary outline" data-key="a">
              Reply all
            </a>
          )}
          <a href={`/compose?forward=${m.id}`} role="button" class="secondary outline" data-key="f">
            Forward
          </a>
        </div>
        <div class="file">
          {moves.map((to) => (
            <MoveButton id={m.id} to={to} />
          ))}
          <SpamButton m={m} />
          {m.folder !== "sent" && (
            <form method="post" action={`/m/${m.id}/unread`}>
              <button type="submit" class="secondary outline" data-key="U">
                Mark unread
              </button>
            </form>
          )}
          {m.folder === "trash" && (
            <>
              <Ask id="delete-forever" label="Delete forever" />
              <Confirm
                id="delete-forever"
                title="Delete this message forever?"
                action={
                  <form method="post" action={`/m/${m.id}/delete`}>
                    <button type="submit" class="danger">
                      Delete forever
                    </button>
                  </form>
                }
              >
                It and its attachments are removed from storage. This can't be undone.
              </Confirm>
            </>
          )}
        </div>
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
      {offerAlways && (
        <form class="notice" method="post" action={`/m/${m.id}/images`}>
          <button type="submit" class="quiet">
            Always show images from {m.from_addr}
          </button>
        </form>
      )}
      {m.html ? (
        <iframe
          class="html"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcdoc={frameDoc(m.html, images, origin)}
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

const BULK_KEYS: Record<string, string> = { archive: "e", trash: "#", read: "I", unread: "U", star: "s", unstar: "s", spam: "!" };

const BULK: Record<View | "search", [string, string][]> = {
  inbox: [["archive", "Archive"], ["trash", "Trash"], ["spam", "Report spam"], ["read", "Read"], ["unread", "Unread"], ["star", "Star"]],
  starred: [["unstar", "Remove star"], ["archive", "Archive"], ["trash", "Trash"], ["read", "Read"]],
  sent: [["trash", "Trash"], ["star", "Star"]],
  archive: [["inbox", "Move to Inbox"], ["trash", "Trash"], ["spam", "Report spam"], ["read", "Read"], ["unread", "Unread"]],
  spam: [["notspam", "Not spam"], ["trash", "Trash"]],
  trash: [["inbox", "Move to Inbox"]],
  drafts: [],
  search: [["archive", "Archive"], ["trash", "Trash"], ["read", "Read"], ["unread", "Unread"]],
};

type MailProps = {
  folder: View;
  q?: string;
  counts: Counts;
  flash?: Flash;
  drafts?: Draft[];
  messages: (MessageSummary & { count?: number })[];
  cursor: string | null;
  open?: Open;
};

export const MailPage = ({ folder, q, counts, flash, drafts, messages, cursor, open }: MailProps) => {
  const heading = q ? `Results for “${q}”` : label(folder);
  const here = q ? `/?q=${encodeURIComponent(q)}` : `/?folder=${folder}`;
  const unread = !q && folder !== "sent" && folder !== "starred" ? counts[folder] : 0;
  const title = open ? open.m.subject || "(no subject)" : unread ? `${heading} (${unread})` : heading;
  return (
    <Page title={title} bodyClass={open ? "reading" : undefined}>
      <Chrome q={q} current={q ? undefined : folder} counts={counts} flash={flash} />
      <section class="list" aria-label={heading}>
        <header class="head">
          <h1>{heading}</h1>
          {folder === "trash" && !q && messages.length > 0 && (
            <>
              <Ask id="empty-trash" label="Empty Trash" class="quiet danger" />
              <Confirm
                id="empty-trash"
                title="Delete everything in Trash forever?"
                action={
                  <form method="post" action="/trash/empty">
                    <button type="submit" class="danger">
                      Empty Trash
                    </button>
                  </form>
                }
              >
                Every message in Trash and its attachments are removed from storage. This can't be undone.
              </Confirm>
            </>
          )}
        </header>
        {drafts ? (
          drafts.length ? (
            <ol class="drafts">
              {drafts.map((d) => (
                <li>
                  <a href={`/compose?draft=${d.id}`}>
                    <span class="who">{d.to_list ? `To ${d.to_list}` : "No recipients yet"}</span>
                    <span class="meta">
                      <Time ms={d.updated_at} />
                    </span>
                    <span class="subj">{d.subject || "(no subject)"}</span>
                    <span class="snip">{d.text.replace(/\s+/g, " ").trim().slice(0, 160)}</span>
                  </a>
                </li>
              ))}
            </ol>
          ) : (
            <p class="empty">No drafts. Anything you start writing is saved here.</p>
          )
        ) : messages.length ? (
          <form id="bulk" method="post" action="/bulk" class="picked">
            <input type="hidden" name="back" value={here} />
            <ol>
              {messages.map((m) => {
                const who = counterpart(m);
                const subject = m.subject || "(no subject)";
                return (
                  <li class={m.is_read ? undefined : "unread"}>
                    <label class="pick">
                      <input type="checkbox" name="id" value={m.id} aria-label={`Select: ${who.name}, ${subject}`} />
                      <Avatar {...who} />
                    </label>
                    <a href={`/m/${m.id}`} aria-current={open?.m.id === m.id ? "true" : undefined}>
                      <span class="who">
                        {who.name}
                        {(m.count ?? 1) > 1 && <span class="count">{m.count}</span>}
                      </span>
                      <span class="meta">
                        {!!m.is_starred && (
                          <span class="starred" role="img" aria-label="Starred">
                            ★
                          </span>
                        )}
                        {!!m.has_attachments && <Clip />}
                        <Time ms={m.created_at} />
                      </span>
                      <span class="subj">{subject}</span>
                      <span class="snip">{m.snippet}</span>
                    </a>
                  </li>
                );
              })}
              {cursor && (
                <li class="more">
                  <a href={`${here}&cursor=${cursor}`}>Older messages</a>
                </li>
              )}
            </ol>
            <div class="bulk" role="toolbar" aria-label="Selected messages">
              <input type="checkbox" class="all" aria-label="Select all on this page" hidden />
              <span class="n" aria-hidden="true" />
              {BULK[q ? "search" : folder].map(([action, text]) => (
                <button type="submit" name="action" value={action} class="secondary outline" data-key={BULK_KEYS[action]}>
                  {text}
                </button>
              ))}
              {folder === "trash" && !q && (
                <>
                  <Ask id="delete-selected" label="Delete forever" />
                  <Confirm
                    id="delete-selected"
                    title="Delete the selected messages forever?"
                    action={
                      <button type="submit" name="action" value="delete" class="danger">
                        Delete forever
                      </button>
                    }
                  >
                    They and their attachments are removed from storage. This can't be undone.
                  </Confirm>
                </>
              )}
              <button type="reset" class="quiet">
                Clear
              </button>
            </div>
          </form>
        ) : (
          <p class="empty">
            {q
              ? "No mail matches that search."
              : folder === "inbox"
                ? "Your inbox is empty."
                : folder === "starred"
                  ? "Star a message to keep it here."
                  : `Nothing in ${label(folder)}.`}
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
  `\n\nOn ${fullDate(m.created_at)}, ${display(m)} wrote:\n` +
  (m.text ?? m.snippet)
    .trimEnd()
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

export type ComposeValues = {
  draft?: string;
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  reply?: string;
  forwardsFiles?: boolean;
};

export const ComposePage = ({
  domain,
  counts,
  values,
  error,
  flash,
}: {
  domain: string;
  counts: Counts;
  values: ComposeValues;
  error?: string;
  flash?: Flash;
}) => {
  const title = values.reply ? "Reply" : values.subject.startsWith("Fwd:") ? "Forward" : "New message";
  return (
    <Page title={title} bodyClass="page">
      <Chrome counts={counts} flash={flash} />
      <main class="main">
        <h1>{title}</h1>
        {error && (
          <p class="alert" role="alert">
            {error}
          </p>
        )}
        <form method="post" action="/compose" class="compose" id="compose">
          {values.draft && <input type="hidden" name="draft" value={values.draft} />}
          {values.reply && <input type="hidden" name="reply" value={values.reply} />}
          {values.forwardsFiles && <input type="hidden" name="forwards" value="1" />}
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
            <label for="bcc">Bcc</label>
            <input id="bcc" name="bcc" type="email" multiple value={values.bcc} />
            <label for="subject">Subject</label>
            <input id="subject" name="subject" value={values.subject} />
          </div>
          {values.forwardsFiles && (
            <p class="notice">The original's attachments aren't forwarded. Download them from the message if you need to send them.</p>
          )}
          <label for="text" class="sr">
            Message
          </label>
          <textarea id="text" name="text" class="body" required autofocus={!!values.reply}>
            {values.text}
          </textarea>
          <div class="send">
            <button type="submit">Send</button>
            <button type="submit" name="intent" value="save" class="secondary outline" formnovalidate>
              Save draft
            </button>
            <Ask id="discard" label="Discard" class="quiet" />
            <span class="saved" aria-live="polite" />
          </div>
        </form>
        <Confirm
          id="discard"
          title="Discard this message?"
          action={
            <button type="submit" form="compose" formaction="/drafts/discard" formnovalidate class="danger">
              Discard
            </button>
          }
        >
          What you've written will be deleted, including any saved draft.
        </Confirm>
      </main>
    </Page>
  );
};

type KeyRow = { id: string; name: string; prefix: string; read_only: number; created_at: number; last_used_at: number | null };

export const SettingsPage = ({
  counts,
  keys,
  newKey,
  flash,
  blocked,
}: {
  counts: Counts;
  keys: KeyRow[];
  newKey?: string;
  flash?: Flash;
  blocked: string[];
}) => (
  <Page title="Settings" bodyClass="page">
    <Chrome current="settings" counts={counts} flash={flash} />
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
        <label>
          <input type="checkbox" name="read_only" value="1" />
          Read only: the key can read mail but not send, change or delete it. Use this for assistants that read mail
          from people you don't know.
        </label>
      </form>
      {keys.length ? (
        <div class="overflow-auto">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Key</th>
                <th>Access</th>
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
                  <td>{k.read_only ? "Read only" : "Read and send"}</td>
                  <td>
                    <Time ms={k.created_at} />
                  </td>
                  <td>{k.last_used_at ? <Time ms={k.last_used_at} /> : "Never"}</td>
                  <td>
                    <Ask id={`revoke-${k.id}`} label="Revoke" class="quiet danger" />
                    <Confirm
                      id={`revoke-${k.id}`}
                      title={`Revoke “${k.name}”?`}
                      action={
                        <form method="post" action={`/settings/keys/${k.id}/delete`}>
                          <button type="submit" class="danger">
                            Revoke key
                          </button>
                        </form>
                      }
                    >
                      Apps and assistants using this key stop working right away. This can't be undone; you'd have to
                      create a new key and set it up again.
                    </Confirm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p class="empty">No keys yet. Create one to connect an app or assistant.</p>
      )}
      <h2>Blocked senders</h2>
      {blocked.length ? (
        <ul class="blocked">
          {blocked.map((a) => (
            <li>
              <span>{a}</span>
              <form method="post" action="/settings/unblock">
                <input type="hidden" name="address" value={a} />
                <button type="submit" class="quiet">
                  Unblock
                </button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p class="empty">No one. Report a message as spam to send its sender's future mail to Spam.</p>
      )}
      <p class="empty">cfmail {version}</p>
    </main>
  </Page>
);
