// Served at /app.js; the version in its URL changes whenever the script does.
export const appJs = `const f=(o)=>new Intl.DateTimeFormat(undefined,o);
const full=f({dateStyle:"medium",timeStyle:"short"}),hm=f({hour:"2-digit",minute:"2-digit"}),md=f({month:"short",day:"numeric"});
for(const t of document.querySelectorAll("time[datetime]")){const d=new Date(t.dateTime);t.title=full.format(d);
t.textContent=t.hasAttribute("data-long")?full.format(d):d.toDateString()===new Date().toDateString()?hm.format(d):md.format(d)}
for(const all of document.querySelectorAll("input.all")){all.hidden=false;
all.onchange=()=>{for(const c of document.querySelectorAll("input[name=id]"))c.checked=all.checked}}
const form=document.querySelector("form.compose");
if(form){const status=form.querySelector(".saved"),state=()=>new URLSearchParams(new FormData(form)).toString();
let last=state(),leaving=false,timer;
const save=async()=>{const now=state();if(now===last)return;
const r=await fetch("/drafts",{method:"POST",body:new URLSearchParams(new FormData(form))});if(!r.ok)return;
const {id}=await r.json();let h=form.querySelector("input[name=draft]");
if(!h){h=document.createElement("input");h.type="hidden";h.name="draft";form.append(h)}
h.value=id;last=state();status.textContent="Draft saved";history.replaceState(null,"","/compose?draft="+id)};
form.addEventListener("input",()=>{status.textContent="";clearTimeout(timer);timer=setTimeout(save,1500)});
form.addEventListener("submit",()=>{leaving=true;clearTimeout(timer)});
addEventListener("beforeunload",(e)=>{if(!leaving&&state()!==last)e.preventDefault()})}`;

export const appJsVersion = [...appJs].reduce((h, ch) => (h * 33 + ch.charCodeAt(0)) >>> 0, 5381).toString(36);
