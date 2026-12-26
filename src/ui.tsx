import type { Child } from "hono/jsx";
import { version } from "../package.json";
import { appJsVersion } from "./app-js";
import { MAX_FILE_BYTES, TOO_BIG } from "./send";
import { type Attachment, type Contact, type Delivery, type Draft, type Folder, type Identity, type ListedMessage, type Message, type MessageSummary } from "./db";

const css = `
:root{color-scheme:light dark;
 --desk:#e9edf3;--paper:#fff;--field:#dfe4ec;--ink:#16203d;--pencil:#5d6679;--rule:#dce1e9;
 --accent:#2a43b0;--accent-hover:#203693;--accent-ink:#fff;--wash:color-mix(in srgb,var(--accent) 10%,transparent);
 --danger:#b42318;--danger-ink:#fff;--star:#b7791f;--toast-action:#b8c5ff;
 --sans:Seravek,"Gill Sans Nova",Ubuntu,Calibri,"DejaVu Sans",source-sans-pro,sans-serif;
 --serif:Charter,"Bitstream Charter","Sitka Text",Cambria,"Iowan Old Style",Georgia,serif;
 --mono:ui-monospace,"Cascadia Code","Source Code Pro",Menlo,Consolas,"DejaVu Sans Mono",monospace;
 --r:8px;--lift:0 14px 44px rgb(16 24 48/.2);
 --glass:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237b8496' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='6.5'/%3E%3Cpath d='m16 16 4 4'/%3E%3C/svg%3E")}
@media (prefers-color-scheme:dark){:root{
 --desk:#0e121a;--paper:#161b25;--field:#1e2430;--ink:#e2e6ee;--pencil:#97a1b4;--rule:#252c38;
 --accent:#93a8ff;--accent-hover:#b3c1ff;--accent-ink:#0d1431;
 --danger:#ff8f85;--danger-ink:#2b0a07;--star:#f2c14e;--toast-action:#2a43b0;--lift:0 14px 44px rgb(0 0 0/.55)}}
*,*::before,*::after{box-sizing:border-box}
html,body{height:100%}
body{margin:0;font:15px/1.45 var(--sans);color:var(--ink);background:var(--desk);-webkit-font-smoothing:antialiased;
 display:grid;grid-template:"top" auto "nav" auto "list" 1fr/1fr;height:100dvh;overflow:hidden}
body.reading{grid-template-areas:"top" "nav" "read"}
body.page{grid-template-areas:"top" "nav" "main"}
body.reading .list,body:not(.reading) .read{display:none}
h1,h2,h3{margin:0 0 .75rem;font-weight:650;line-height:1.25;letter-spacing:-.01em}
p{margin:0 0 1rem}
:where(a){color:var(--accent);text-underline-offset:.18em}
:where(a:hover){color:var(--accent-hover)}
form{margin:0}
small{font-size:.85em}
hr{border:0;border-top:1px solid var(--rule);margin:1rem 0}
code,kbd{font-family:var(--mono);font-size:.84em}
code{padding:.1em .35em;border-radius:4px;background:var(--field)}
kbd{display:inline-block;min-width:1.7em;padding:.05em .4em;text-align:center;border:1px solid var(--rule);border-bottom-width:2px;border-radius:5px;background:var(--paper)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
:where(button,a[role=button]){display:inline-flex;align-items:center;justify-content:center;gap:.4rem;margin:0;padding:.45rem .95rem;border:1px solid var(--accent);border-radius:var(--r);background:var(--accent);color:var(--accent-ink);font:inherit;font-weight:600;line-height:1.3;text-decoration:none;white-space:nowrap;cursor:pointer}
:where(button:hover,a[role=button]:hover){background:var(--accent-hover);border-color:var(--accent-hover);color:var(--accent-ink)}
.outline{background:var(--paper);border-color:var(--rule);color:var(--ink)}
.outline:hover{background:var(--wash);border-color:var(--rule);color:var(--ink)}
.quiet{background:none;border-color:transparent;color:var(--pencil);font-weight:500}
.quiet:hover{background:var(--wash);border-color:transparent;color:var(--ink)}
.danger{background:var(--danger);border-color:var(--danger);color:var(--danger-ink)}
.danger:hover{background:color-mix(in srgb,var(--danger) 86%,#000);border-color:transparent;color:var(--danger-ink)}
.outline.danger,.quiet.danger{background:none;color:var(--danger)}
.quiet.danger{border-color:transparent}
.outline.danger{border-color:color-mix(in srgb,var(--danger) 40%,transparent)}
.outline.danger:hover,.quiet.danger:hover{background:color-mix(in srgb,var(--danger) 10%,transparent);color:var(--danger)}
:where(input:not([type=checkbox],[type=radio],[type=hidden]),textarea,select){display:block;width:100%;margin:0;padding:.5rem .7rem;border:1px solid var(--rule);border-radius:var(--r);background:var(--paper);color:var(--ink);font:inherit}
:where(input,textarea,select):focus{border-color:var(--accent)}
::placeholder{color:var(--pencil);opacity:.8}
[aria-invalid=true]{border-color:var(--danger)}
input[type=checkbox]{width:1rem;height:1rem;margin:0;accent-color:var(--accent)}
textarea{resize:vertical}
label{display:block;margin:0 0 .35rem;font-size:.9rem;font-weight:600}
label:not(.pick):has(>input[type=checkbox]){display:flex;align-items:flex-start;gap:.6rem;margin:.9rem 0 1.75rem;font-weight:400;color:var(--pencil)}
label:not(.pick):has(>input[type=checkbox]) input{margin-top:.2rem;flex:none}
fieldset{min-width:0;margin:0;padding:0;border:0}
[role=group]{display:flex;gap:.5rem}
table{width:100%;border-collapse:collapse;margin:0 0 2rem;font-size:.9rem}
th{text-align:left;font-size:.8rem;font-weight:600;color:var(--pencil)}
th,td{padding:.6rem 1rem .6rem 0;border-bottom:1px solid var(--rule);white-space:nowrap}
.overflow-auto{overflow-x:auto}
.top{grid-area:top;display:flex;align-items:center;gap:.6rem;padding:.55rem .75rem}
.brand{font-size:1.1rem;font-weight:700;letter-spacing:-.03em;color:var(--ink);text-decoration:none}
.brand:hover{color:var(--ink)}
.search{flex:1;min-width:0;max-width:36rem}
.search input{height:2.5rem;padding-left:2.4rem;border-color:transparent;border-radius:10px;background:var(--field) var(--glass) no-repeat .8rem 50%/1.05rem}
.search input:focus{background-color:var(--paper);border-color:var(--accent)}
.top .out{margin-left:auto}
nav.nav{grid-area:nav;display:flex;align-items:center;gap:.5rem;padding:0 .75rem .55rem}
nav.nav .folders{order:-1;padding:.45rem;color:var(--ink);anchor-name:--folders}
nav.nav ul{display:flex;gap:.1rem;list-style:none;margin:0;padding:0}
nav.nav ul[popover]{position-anchor:--folders;inset:auto;top:anchor(bottom);left:anchor(left);display:none;min-width:13rem;margin:.35rem 0 0;padding:.35rem;border:1px solid var(--rule);border-radius:12px;background:var(--paper);color:var(--ink);box-shadow:var(--lift)}
nav.nav ul:popover-open{display:block}
nav.nav li a{display:flex;justify-content:space-between;gap:.5rem;padding:.5rem .7rem;border-radius:var(--r);color:var(--ink);text-decoration:none;white-space:nowrap}
nav.nav li a:hover{background:var(--wash)}
nav.nav li a[aria-current]{background:var(--wash);color:var(--accent);font-weight:650}
nav.nav hr{margin:.35rem .5rem}
.nav .count{font-size:.8rem;font-weight:650;color:var(--accent)}
.list{grid-area:list;display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--paper);border-top:1px solid var(--rule)}
.list .head{display:flex;align-items:center;justify-content:space-between;gap:.5rem;min-height:3.1rem;padding:.4rem .6rem .4rem 1rem;border-bottom:1px solid var(--rule)}
.list h1{margin:0;font-size:1.05rem;font-weight:700}
.list:has(.picked ol :checked) .head{display:none}
form.picked{display:flex;flex-direction:column;flex:1;min-height:0;counter-reset:sel}
.list ol{flex:1;overflow-y:auto;list-style:none;margin:0;padding:0}
.list li{display:grid;grid-template-columns:3.25rem 1fr;border-bottom:1px solid var(--rule)}
.list li:hover{background:color-mix(in srgb,var(--accent) 5%,transparent)}
.list li:has(:checked),.list li:has(a[aria-current]){background:var(--wash)}
.list li:has(a[aria-current]){box-shadow:inset 3px 0 var(--accent)}
.pick{display:grid;place-items:center;align-self:start;margin:0;padding:.75rem 0 0 .45rem;cursor:pointer}
.pick>*{grid-area:1/1}
.pick input[type=checkbox]{width:1.15rem;height:1.15rem;opacity:0}
.pick input:checked{counter-increment:sel}
.list li:hover .pick input,.pick:focus-within input,.picked:has(ol :checked) .pick input{opacity:1}
.list li:hover .pick .avatar,.pick:focus-within .avatar,.picked:has(ol :checked) .pick .avatar{visibility:hidden}
.list li a{display:grid;grid-template-columns:1fr auto;column-gap:.6rem;row-gap:.05rem;min-width:0;padding:.7rem 1rem .75rem .35rem;color:var(--ink);text-decoration:none}
.list .who,.list .subj,.list .snip{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.list .who{font-weight:500}
.list .subj,.list .snip{grid-column:1/3}
.list .snip{font-size:.875rem;color:var(--pencil)}
.who .count{margin-left:.4rem;font-weight:400;color:var(--pencil)}
.list .meta{display:flex;align-items:center;gap:.35rem;color:var(--pencil)}
.list time{font-size:.8rem;color:var(--pencil)}
.list .starred{font-size:.85rem;color:var(--star)}
.list .unread .who,.list .unread .subj{font-weight:700}
.list .unread .who::before{content:"";display:inline-block;width:.5rem;height:.5rem;margin-right:.45rem;border-radius:50%;background:var(--accent);vertical-align:.1em}
.list .unread time{font-weight:650;color:var(--accent)}
.list li.more{display:block}
.list li.more a{display:block;padding:.9rem 1rem;text-align:center;color:var(--accent)}
.drafts li{grid-template-columns:1fr}
.drafts li a{padding-left:1rem}
.bulk{display:none;order:-1;flex-wrap:wrap;align-items:center;gap:.35rem;min-height:3.1rem;padding:.4rem .6rem .4rem 1rem;border-bottom:1px solid var(--rule)}
.picked:has(ol :checked) .bulk{display:flex}
.bulk .n::after{content:counter(sel) " selected";margin-right:.4rem;font-weight:650}
.bulk button{padding:.3rem .65rem;font-size:.85rem}
.avatar{display:inline-grid;place-items:center;width:2.25rem;height:2.25rem;border-radius:50%;font-size:.78rem;font-weight:700;background:hsl(var(--h) 45% 88%);color:hsl(var(--h) 45% 26%)}
@media (prefers-color-scheme:dark){.avatar{background:hsl(var(--h) 30% 24%);color:hsl(var(--h) 55% 82%)}}
.empty{padding:2.5rem 1.25rem;text-align:center;color:var(--pencil)}
.read{grid-area:read;min-width:0;overflow-y:auto;padding:1rem 1rem 2rem;background:var(--paper);border-top:1px solid var(--rule)}
.read .back{display:inline-block;margin-bottom:.9rem;text-decoration:none}
.subject{display:flex;align-items:flex-start;gap:.5rem;margin-bottom:1.1rem}
.read h2{flex:1;max-width:36ch;margin:0;font-family:var(--serif);font-size:1.5rem;font-weight:600;line-height:1.2;letter-spacing:-.012em}
button.star{padding:.1rem .35rem;border:0;background:none;color:var(--pencil);font-size:1.4rem;line-height:1}
button.star.on{color:var(--star)}
button.star:hover{background:var(--wash);color:var(--ink)}
.from{display:grid;grid-template-columns:2.25rem 1fr auto;gap:.1rem .75rem;align-items:center;margin-bottom:1.1rem}
.from .avatar{grid-row:span 2}
.from .sender{min-width:0;overflow-wrap:anywhere}
.from form{display:inline}
.from .quiet{padding:.1rem .45rem;font-size:.85rem}
.from small,.from time{color:var(--pencil)}
.from time{font-size:.8rem}
.tools{display:flex;flex-wrap:wrap;gap:.5rem 1.25rem;margin:0 0 1.5rem;padding-bottom:1.1rem;border-bottom:1px solid var(--rule)}
.tools .respond,.tools .file{display:flex;flex-wrap:wrap;gap:.4rem}
.tools a[role=button],.tools button{font-size:.9rem}
.notice{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem;margin-bottom:1rem;padding:.55rem .85rem;border-radius:var(--r);background:var(--wash);font-size:.875rem;color:var(--ink)}
.notice a{font-weight:650}
.notice .quiet{padding:0;color:var(--accent);font-weight:650}
.notice .quiet:hover{background:none;text-decoration:underline}
.notice.warning{background:color-mix(in srgb,var(--danger) 11%,transparent);color:var(--danger)}
.thread{margin:0 0 1.5rem;padding:0;list-style:none;border:1px solid var(--rule);border-radius:var(--r)}
.thread li+li{border-top:1px solid var(--rule)}
.thread a{display:grid;grid-template-columns:auto 1fr auto;gap:.75rem;padding:.5rem .8rem;font-size:.875rem;color:var(--ink);text-decoration:none}
.thread a:hover{background:var(--wash)}
.thread span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--pencil)}
.thread time{color:var(--pencil)}
.letter{max-width:66ch;margin:0;font-family:var(--serif);font-size:1.07rem;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink)}
iframe.html{display:block;width:100%;height:70vh;border:1px solid var(--rule);border-radius:var(--r);background:#fff}
.files{display:flex;flex-wrap:wrap;gap:.5rem;margin:1.5rem 0 0;padding:0;list-style:none}
.files a{display:inline-block;padding:.45rem .8rem;border:1px solid var(--rule);border-radius:var(--r);font-size:.875rem;text-decoration:none}
.files a:hover{background:var(--wash)}
.files small{margin-left:.4rem;color:var(--pencil)}
.files:empty,.files:empty+.hint,.alert:empty{display:none}
.files label.file:has(>input){align-items:center;margin:0;padding:.45rem .8rem;border:1px solid var(--rule);border-radius:var(--r);font-size:.875rem;color:var(--ink);cursor:pointer}
.files label.file:has(>input) input{margin:0}
.files label.file:has(>input:not(:checked)) span{text-decoration:line-through;color:var(--pencil)}
.hint{margin:.4rem 0 0;font-size:.85rem;color:var(--pencil)}
.attach{margin-top:1rem}
.idle{display:grid;place-items:center;height:100%;margin:0;color:var(--pencil)}
.confirm{width:min(26rem,calc(100% - 2rem));margin:auto;padding:1.4rem 1.4rem 1.1rem;border:1px solid var(--rule);border-radius:14px;background:var(--paper);color:var(--ink);box-shadow:var(--lift)}
.confirm::backdrop{background:rgb(10 14 28/.45)}
.confirm h2{margin:0 0 .5rem;font-size:1.1rem}
.confirm p{margin:0 0 1.2rem;font-size:.95rem;color:var(--pencil)}
.confirm .actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:.5rem}
.keys{display:grid;grid-template-columns:auto 1fr;gap:.4rem 1rem;margin:0 0 1rem;font-size:.92rem}
.keys dt{display:flex;gap:.25rem;margin:0}
.keys dd{margin:0}
.toast{position:fixed;z-index:10;left:50%;bottom:1rem;transform:translateX(-50%);display:flex;align-items:center;gap:.75rem;width:max-content;max-width:calc(100% - 2rem);padding:.55rem .5rem .55rem 1rem;border-radius:10px;background:var(--ink);color:var(--paper);box-shadow:var(--lift);font-size:.92rem;animation:toast 10s forwards}
.toast.stay{padding-right:1rem;animation:none}
.failed{color:var(--danger)}
.toast:hover,.toast:focus-within{animation-play-state:paused}
.toast a,.toast button{padding:.3rem .55rem;border:0;background:none;font-size:inherit;font-weight:650;color:var(--toast-action);text-decoration:none}
.toast button:hover{background:color-mix(in srgb,var(--paper) 12%,transparent);color:var(--toast-action)}
button[aria-busy=true]{cursor:progress}
button[data-busy][aria-busy=true]::before{content:"";width:.9em;height:.9em;border:2px solid;border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite}
.confirm:has([aria-busy=true]) [popovertarget]{visibility:hidden}
@keyframes spin{to{rotate:1turn}}
@keyframes toast{0%{opacity:0;translate:0 .5rem}3%,92%{opacity:1;translate:0}100%{opacity:0;visibility:hidden}}
@media (prefers-reduced-motion:reduce){.toast,button[data-busy][aria-busy=true]::before{animation:none}}
main.main{grid-area:main;overflow-y:auto;padding:1.25rem 1rem 2rem;background:var(--paper);border-top:1px solid var(--rule)}
main.main>*{max-width:46rem}
main.main h1{font-size:1.4rem}
main.main h2{margin-top:2.25rem;font-size:1.1rem}
.envelope{display:grid;grid-template-columns:4.25rem 1fr;margin-bottom:1rem}
.envelope>*{border-bottom:1px solid var(--rule)}
.envelope label{display:flex;align-items:center;margin:0;font-weight:500;color:var(--pencil)}
.envelope input{padding:.6rem 0;border-width:0 0 1px;border-color:var(--rule);border-radius:0;background:none}
.envelope input:focus{border-color:var(--accent)}
textarea.body{min-height:42vh;padding:.9rem 1rem;font-family:var(--serif);font-size:1.05rem;line-height:1.6}
.send{display:flex;align-items:center;gap:.5rem;margin-top:.9rem}
.send .saved{font-size:.85rem;color:var(--pencil)}
.alert{font-weight:600;color:var(--danger)}
.blocked{margin:0 0 1rem;padding:0;list-style:none}
.blocked li{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.35rem 0;border-bottom:1px solid var(--rule)}
.identity{border-bottom:1px solid var(--rule)}
.identity summary{padding:.6rem 0;cursor:pointer;overflow-wrap:anywhere}
.identity summary small{color:var(--pencil)}
.identity form{padding:.4rem 0 1rem}
.identity :where(input:not([type=checkbox]),textarea){margin-bottom:.9rem}
.identity label:has(>input[type=checkbox]){margin:0 0 1rem}
code.key{word-break:break-all}
main.login{grid-column:1/-1;grid-row:1/-1;align-self:start;width:calc(100% - 2rem);max-width:22rem;margin:16vh auto 0;padding:2rem 1.75rem;border:1px solid var(--rule);border-radius:14px;background:var(--paper)}
.login h1{margin-bottom:1.5rem;font-size:1.6rem;letter-spacing:-.03em}
.login small{display:block;margin-top:.5rem;color:var(--danger)}
.login button{width:100%;margin-top:1.1rem}
@media (min-width:720px){
 body:not(.page){grid-template:"top top" auto "nav nav" auto "list read" 1fr/minmax(17rem,22rem) 1fr}
 body.reading .list{display:flex}
 body:not(.reading) .read{display:block}
 .list{border-right:1px solid var(--rule)}
 .read{padding:1.75rem 2.25rem 2.5rem}
 .read .back{display:none}
 .read h2{font-size:1.95rem}
 .top{gap:1rem;padding:.6rem 1rem}
 nav.nav{padding:0 1rem .6rem}
 nav.nav .folders{display:none}
 nav.nav ul[popover]{display:flex;position:static;width:auto;height:auto;min-width:0;margin:0;padding:0;border:0;border-radius:0;background:none;box-shadow:none;overflow:visible}
 nav.nav hr{display:none}
 .toast{left:1.25rem;transform:none}
 main.main{padding:1.75rem 2.25rem 2.5rem}
}
@media (min-width:1100px){
 body:not(.page){grid-template:"top top top" auto "nav list read" 1fr/12rem minmax(19rem,26rem) 1fr}
 body.page{grid-template:"top top" auto "nav main" 1fr/12rem 1fr}
 .brand{width:11rem}
 nav.nav{display:block;padding:.4rem .6rem 1rem;overflow-y:auto}
 nav.nav .compose{display:flex;width:100%;margin:0 0 1rem;padding:.6rem}
 nav.nav ul[popover]{display:block}
 nav.nav li a{margin-bottom:.1rem}
 nav.nav hr{display:block;margin:.7rem .5rem}
 .list,.main,.read{border-top:0}
 .list,main.main{border-top-left-radius:14px;box-shadow:-1px 0 var(--rule),0 -1px var(--rule)}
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

type Counts = Partial<Record<Folder | "drafts" | "failed", number>>;
export type View = Folder | "starred" | "drafts";
export type Flash = { text: string; undo?: Partial<Record<Folder, string[]>>; unblock?: string[]; unsend?: string };
const VIEWS: View[] = ["inbox", "starred", "drafts", "sent", "archive", "spam", "trash"];

const Toast = ({ flash }: { flash?: Flash }) =>
  flash ? (
    <div class="toast" role="status">
      <span>{flash.text}</span>
      {flash.unsend && (
        <form method="post" action="/compose/undo">
          <input type="hidden" name="draft" value={flash.unsend} />
          <button type="submit">Undo</button>
        </form>
      )}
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
    {!flash && !!counts.failed && current !== "drafts" && (
      <div class="toast stay" role="status">
        <span>Problem sending {counts.failed === 1 ? "a message" : `${counts.failed} messages`}.</span>
        <a href="/?folder=drafts">Open Drafts</a>
      </div>
    )}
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
              {f !== "starred" && !!counts[f] && (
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
  deliveries: Delivery[];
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

const DELIVERIES: { status: Delivery["status"][]; class: string; text: (who: string) => string }[] = [
  { status: ["bounced", "failed", "rejected"], class: "notice warning", text: (who) => `Not delivered to ${who}.` },
  { status: ["deferred"], class: "notice", text: (who) => `Still trying to reach ${who}.` },
  { status: ["complained"], class: "notice", text: (who) => `Delivered to ${who}, who reported it as spam.` },
];

const DeliveryProblems = ({ deliveries }: { deliveries: Delivery[] }) => (
  <>
    {deliveries.map((d) => {
      const problem = DELIVERIES.find((p) => p.status.includes(d.status));
      return (
        problem && (
          <p class={problem.class} role="note">
            {problem.text(d.recipient)}
            {d.detail && <small>{d.detail}</small>}
          </p>
        )
      );
    })}
  </>
);

const Reader = ({ m, attachments, deliveries, thread, images, origin, offerAlways, replyAll }: Open) => {
  const subject = m.subject || "(no subject)";
  const recipients = (status: Delivery["status"]) =>
    deliveries.filter((d) => d.status === status).map((d) => d.recipient).join(", ");
  const delivered = recipients("delivered");
  const waiting = recipients("sent");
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
        {delivered && <small style="grid-column:2/4">Delivered to {delivered}.</small>}
        {waiting && <small style="grid-column:2/4">No delivery report yet for {waiting}.</small>}
      </div>
      <SenderWarnings m={m} />
      <DeliveryProblems deliveries={deliveries} />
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
                    <button type="submit" class="danger" data-busy="Deleting…">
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
  messages: ListedMessage[];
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
                    <button type="submit" class="danger" data-busy="Emptying…">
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
                    <span class="who">
                      {d.status === "failed" && <span class="failed">Problem sending · </span>}
                      {(d.status === "held" || d.status === "sending") && "Sending… · "}
                      {d.to_list ? `To ${d.to_list}` : "No recipients yet"}
                    </span>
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
                        {m.delivery === "failed" && <span class="failed">Not delivered · </span>}
                        {m.delivery === "delayed" && "Delayed · "}
                        {who.name}
                        {(m.count ?? 1) > 1 && <span class="count">{m.count}</span>}
                      </span>
                      <span class="meta">
                        {!!m.is_starred && (
                          <span class="starred" role="img" aria-label="Starred">
                            ★
                          </span>
                        )}
                        {m.delivery === "delivered" && (
                          <span role="img" aria-label="Delivered" title="Delivered">
                            ✓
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
                      <button type="submit" name="action" value="delete" class="danger" data-busy="Deleting…">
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
  files: Pick<Attachment, "id" | "filename" | "size">[];
};

export const ComposeFiles = ({ files }: Pick<ComposeValues, "files">) => (
  <>
    {files.map((f) => (
      <li>
        <label class="file">
          <input type="checkbox" name="file" value={f.id} checked />
          <span>
            {f.filename ?? "attachment"}
            <small>{Math.ceil(f.size / 1024)} KB</small>
          </span>
        </label>
      </li>
    ))}
  </>
);

// Firefox matches typing against the label only, so it has to hold the address too.
const mailbox = (p: Contact) => (p.name ? `${p.name} <${p.address}>` : undefined);

const addressPattern = (domain: string) => `.+@${domain.replace(/\./g, "\\.")}`;

export const ComposePage = ({
  domain,
  identities,
  contacts,
  counts,
  values,
  error,
  flash,
}: {
  domain: string;
  identities: Identity[];
  contacts: Contact[];
  counts: Counts;
  values: ComposeValues;
  error?: string;
  flash?: Flash;
}) => {
  const title = values.reply ? "Reply" : values.subject.startsWith("Fwd:") ? "Forward" : "New message";
  return (
    <Page title={title} bodyClass="page">
      <Chrome counts={{ ...counts, failed: 0 }} flash={flash} />
      <main class="main">
        <h1>{title}</h1>
        {error && (
          <p class="alert" role="alert">
            {error}
          </p>
        )}
        <form method="post" action="/compose" enctype="multipart/form-data" class="compose" id="compose">
          {values.draft && <input type="hidden" name="draft" value={values.draft} />}
          {values.reply && <input type="hidden" name="reply" value={values.reply} />}
          <div class="envelope">
            <label for="from">From</label>
            <input
              id="from"
              name="from"
              type="email"
              value={values.from}
              required
              pattern={addressPattern(domain)}
              title={`Any address @${domain}`}
              list="identities"
            />
            <label for="to">To</label>
            <input id="to" name="to" type="email" multiple value={values.to} list="people" required autofocus={!values.reply} />
            <label for="cc">Cc</label>
            <input id="cc" name="cc" type="email" multiple value={values.cc} list="people" />
            <label for="bcc">Bcc</label>
            <input id="bcc" name="bcc" type="email" multiple value={values.bcc} list="people" />
            <label for="subject">Subject</label>
            <input id="subject" name="subject" value={values.subject} />
          </div>
          <datalist id="identities">
            {identities.map((i) => (
              <option value={i.address} label={mailbox(i)} data-signature={i.signature} />
            ))}
          </datalist>
          <datalist id="people">
            {contacts.map((p) => (
              <option value={p.address} label={mailbox(p)} />
            ))}
          </datalist>
          <label for="text" class="sr">
            Message
          </label>
          <textarea id="text" name="text" class="body" required autofocus={!!values.reply}>
            {/* The browser drops the first line break. */}
            {"\n"}
            {values.text}
          </textarea>
          <ul class="files" aria-label="Attached files">
            <ComposeFiles files={values.files} />
          </ul>
          <p class="hint">Untick a file to leave it out.</p>
          <label for="attach" class="attach">
            Attach files
          </label>
          <input id="attach" name="files" type="file" multiple data-max={MAX_FILE_BYTES} data-too-big={TOO_BIG} />
          <p class="alert upload" role="alert" />
          <div class="send">
            <button type="submit" data-busy="Sending…">Send</button>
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

const IdentityForm = ({ domain, identity: i }: { domain: string; identity?: Identity }) => {
  const id = (field: string) => `${field}-${i?.address ?? "new"}`;
  return (
    <form method="post" action="/settings/identities">
      {i ? (
        <input type="hidden" name="address" value={i.address} />
      ) : (
        <>
          <label for={id("address")}>Address</label>
          <input
            id={id("address")}
            name="address"
            type="email"
            placeholder={`you@${domain}`}
            pattern={addressPattern(domain)}
            title={`Any address @${domain}`}
            required
          />
        </>
      )}
      <label for={id("name")}>Name people see</label>
      <input id={id("name")} name="name" value={i?.name} maxlength={100} />
      <label for={id("signature")}>Signature</label>
      <textarea id={id("signature")} name="signature" rows={4} maxlength={2000}>
        {"\n"}
        {i?.signature}
      </textarea>
      <label>
        <input type="checkbox" name="is_default" value="1" checked={!!i?.is_default} />
        Write new messages from this address
      </label>
      <div class="send">
        <button type="submit">Save</button>
        {i && (
          <button type="submit" class="quiet danger" formaction="/settings/identities/delete" formnovalidate>
            Remove
          </button>
        )}
      </div>
    </form>
  );
};

export const SettingsPage = ({
  domain,
  identities,
  counts,
  keys,
  newKey,
  flash,
  blocked,
}: {
  domain: string;
  identities: Identity[];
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
      <h2>Your addresses</h2>
      <p>
        Give an address a name and a signature. You can still send from any address @{domain}, listed here or not. The
        signature is added when you write here, not to mail sent through the API or by assistants.
      </p>
      {identities.map((i) => (
        <details class="identity">
          <summary>
            {i.name && <strong>{i.name} </strong>}
            {i.address}
            {!!i.is_default && <small> Default</small>}
          </summary>
          <IdentityForm domain={domain} identity={i} />
        </details>
      ))}
      <details class="identity">
        <summary>Add an address</summary>
        <IdentityForm domain={domain} />
      </details>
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
