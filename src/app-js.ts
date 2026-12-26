// Served at /app.js; the version in its URL changes whenever the script does.
export const appJs = `const f=(o)=>new Intl.DateTimeFormat(undefined,o);
const full=f({dateStyle:"medium",timeStyle:"short"}),hm=f({hour:"2-digit",minute:"2-digit"}),md=f({month:"short",day:"numeric"});
for(const t of document.querySelectorAll("time[datetime]")){const d=new Date(t.dateTime);t.title=full.format(d);
t.textContent=t.hasAttribute("data-long")?full.format(d):d.toDateString()===new Date().toDateString()?hm.format(d):md.format(d)}
for(const all of document.querySelectorAll("input.all")){all.hidden=false;
all.onchange=()=>{for(const c of document.querySelectorAll("input[name=id]"))c.checked=all.checked}}
const form=document.querySelector("form.compose");
if(form){const status=form.querySelector(".saved"),picker=form.querySelector("input[name=files]"),
list=form.querySelector(".files"),problem=form.querySelector(".alert.upload");
let dirty=false,busy=0,failed=false,sending=false,leaving=false,shown,timer,queue=Promise.resolve();
const lock=(on)=>{for(const el of form.querySelectorAll("input[name=file],input[name=files]"))el.disabled=on};
const store=async(files)=>{if(!dirty&&!files)return;
const body=new FormData(form);body.delete("files");for(const f of files||[])body.append("files",f);
const was=dirty;dirty=false;lock(true);if(files)status.textContent="Uploading…";
try{const r=await fetch("/drafts",{method:"POST",body});
if(!r.ok)throw r.headers.get("content-type")?.startsWith("text/plain")?await r.text():0;
const d=await r.json();let h=form.querySelector("input[name=draft]");
if(!h){h=document.createElement("input");h.type="hidden";h.name="draft";form.append(h)}
h.value=d.id;if(d.files!==shown)list.innerHTML=shown=d.files;
if(files)problem.textContent="";status.textContent="Draft saved";history.replaceState(null,"","/compose?draft="+d.id)}
catch(e){dirty=was||dirty;status.textContent="";
if(files){failed=true;problem.textContent=typeof e==="string"&&e?e:"The file wasn't attached. Check your connection and try again."}}
finally{lock(false)}};
const from=form.querySelector("#from"),text=form.querySelector("#text");
const signature=()=>[...form.querySelectorAll("#identities option")].find((o)=>o.value===from.value.trim().toLowerCase())?.dataset.signature||"";
let signed=signature();
from.addEventListener("change",()=>{const next=signature(),v=text.value,quote=v.search(/\\n\\n(On .+ wrote:\\n>|-{10} Forwarded message -{10}\\n)/);
const at=quote<0?v.length:quote,block=(s)=>s&&(quote<0?"\\n\\n-- \\n":"\\n\\n")+s,old=block(signed);
signed=next;if(block(next)===old||!v.slice(0,at).endsWith(old))return;
text.value=v.slice(0,at-old.length)+block(next)+v.slice(at);text.dispatchEvent(new Event("input",{bubbles:true}))});
const save=(files)=>{busy++;queue=queue.then(()=>store(files)).finally(()=>busy--)};
picker.addEventListener("change",()=>{const files=[...picker.files];picker.value="";failed=false;if(!files.length)return;
if(files.reduce((n,f)=>n+f.size,0)>picker.dataset.max){problem.textContent=picker.dataset.tooBig;return}save(files)});
form.addEventListener("input",(e)=>{if(e.target===picker)return;dirty=true;status.textContent="";clearTimeout(timer);timer=setTimeout(save,1500)});
form.addEventListener("submit",(e)=>{if(sending){e.preventDefault();return}clearTimeout(timer);
if(!busy){leaving=true;return}e.preventDefault();sending=true;const by=e.submitter;
queue.then(()=>{sending=false;if(!failed)form.requestSubmit(by)})});
addEventListener("beforeunload",(e)=>{if(!leaving&&(dirty||busy))e.preventDefault()})}
const busy=(form,button,on)=>{for(const el of [form,button])on?el.setAttribute("aria-busy","true"):el.removeAttribute("aria-busy");
if(button.dataset.busy){button.dataset.idle??=button.textContent;button.textContent=on?button.dataset.busy:button.dataset.idle}};
addEventListener("submit",(e)=>{if(e.defaultPrevented||!e.submitter)return;
if(e.target.ariaBusy==="true")e.preventDefault();else busy(e.target,e.submitter,true)});
addEventListener("pageshow",(e)=>{if(e.persisted)for(const b of document.querySelectorAll("button[aria-busy=true]"))busy(b.form,b,false)});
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
