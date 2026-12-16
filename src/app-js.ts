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
addEventListener("beforeunload",(e)=>{if(!leaving&&state()!==last)e.preventDefault()})}
addEventListener("keydown",(e)=>{if(e.ctrlKey||e.metaKey||e.altKey||e.target.closest("input,textarea,select,[contenteditable]"))return;
const rows=[...document.querySelectorAll("#bulk li > a[href^='/m/']")],i=rows.indexOf(document.activeElement);
let el;
if(e.key==="?")el={click:()=>document.getElementById("keys").togglePopover()};
else if(e.key==="j"||e.key==="k"){const at=i<0?rows.findIndex((a)=>a.ariaCurrent):i;el={click:()=>rows[Math.min(rows.length-1,Math.max(0,at+(e.key==="j"?1:-1)))]?.focus()}}
else if(e.key==="o"&&i>=0)el=rows[i];
else if(e.key==="x"&&i>=0)el=rows[i].parentElement.querySelector("input[name=id]");
else{const k="[data-key='"+CSS.escape(e.key)+"']",scope=document.querySelector("#bulk :checked")?document.querySelector(".bulk"):document.querySelector("article.read");
el=scope?.querySelector(k)||[...document.querySelectorAll(k)].find((x)=>!x.closest(".bulk,article.read"))}
if(!el)return;e.preventDefault();el.tagName==="INPUT"&&el.type!=="checkbox"?el.focus():el.click()})`;

export const appJsVersion = [...appJs].reduce((h, ch) => (h * 33 + ch.charCodeAt(0)) >>> 0, 5381).toString(36);
