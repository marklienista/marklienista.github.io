(()=>{
"use strict";
const $=id=>document.getElementById(id);
let logged=false, store={};
async function api(url, options={}){
 const response=await fetch(url,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
 let j;try{j=await response.json()}catch{throw Error("Resposta inválida")};if(!response.ok)throw Error(j.error||"Erro de conexão");return j;
}
function toggleLogin(on,email=""){
 logged=on;$("authLogin").hidden=on;$("authLogged").hidden=!on;$("privateContent").hidden=!on;
 $("loggedEmail").textContent=email;$("privateWelcome").textContent=email?"Conectado: "+email:"";
 if(!on){store={};$("loginPassword").value="";if($("docText"))$("docText").textContent="";$("documentDetails").replaceChildren();$("planView").textContent="";$("checklistView").textContent="";$("authError").textContent=""}
}
async function load(k){if(store[k])return store[k];const url={alerts:"alerts",plan:"itinerary",docs:"documents",checklist:"checklist"}[k];store[k]=await api("/api/private/"+url);return store[k]}
function make(name,classes,text){const n=document.createElement(name);if(classes)n.className=classes;if(text)n.textContent=text;return n}
async function tab(name){
 if(!logged)return;
 for(const x of document.querySelectorAll("[data-private-tab]"))x.setAttribute("aria-selected",x.dataset.privateTab===name?"true":"false");
 for(const pane of ["alerts","plan","docs","checklist","finance"])$("panel-"+pane).hidden=pane!==name;
 try{
  if(name==="alerts"){
    let r=await load(name),holder=$("panel-alerts");holder.replaceChildren(make("h3","","Antes de viajar e embarcar"));
    for(const a of r.alerts){const div=make("div","p-alert"),h=make("strong","",a.title),p=make("p","",a.text);div.append(h,p);holder.append(div)}
  }
  if(name==="plan"){const r=await load(name);$("planUpdated").textContent=(r.source||"Roteiro oficial")+" • Sincronização: "+(r.lastSync||"manual");fillDayOptions();showPlan()}
  if(name==="docs"){await load(name);showDocs()}
  if(name==="checklist"){$("checklistView").textContent=(await load(name)).text||"Indisponível"}
 }catch(e){$("panel-"+name).append(make("p","auth-error","Erro: "+e.message))}
}
function findSections(){
 const lines=(store.plan?.text||"").split(/\r?\n/),re=/^(\d{2}\/\d{2})(?:\s+—\s+(.*))?$/;
 let hits=[];
 lines.forEach((t,i)=>{const m=t.trim().match(re);if(m)hits.push({day:m[1],i,title:m[2]||lines[i+1]||""})});
 return {lines,hits}
}
function fillDayOptions(){
 const sel=$("daySelector");if(sel.options.length>1)return;
 const {hits}=findSections(),seen=new Set();
 for(const h of hits){
  if(seen.has(h.day)||h.day==="14/01"&&!h.title.startsWith("Quinta"))continue;
  seen.add(h.day);const op=document.createElement("option");op.value=h.day;op.textContent=h.day+" • "+h.title.substring(0,50);sel.append(op)
 }
}
function showPlan(){
 let text=store.plan?.text||"",d=$("daySelector").value,needle=$("planSearch").value.toLowerCase().trim();
 if(d){const {hits,lines}=findSections();let j=hits.findIndex(h=>h.day===d&&(d!=="14/01"||h.title.startsWith("Quinta")));
  if(j>=0){let start=hits[j].i,end=hits[j+1]?.i||lines.length;
   if(d==="10/01"){const stop=lines.findIndex((s,i)=>i>start&&s.startsWith("Fontes e referências"));if(stop>start&&stop<end)end=stop}
   text=lines.slice(start,end).join("\n");
  }
 }
 if(needle)text=text.split(/\r?\n/).filter(x=>x.toLowerCase().includes(needle)).join("\n")||"Nenhum item encontrado.";
 $("planView").textContent=text;
}
function showDocs(){
 const docs=store.docs?.documents||[],holder=$("documentList");holder.replaceChildren();
 docs.forEach((d,i)=>{const b=make("button","doc-card");b.type="button";b.append(make("span","",d.title),make("small","",d.category||"Documento"));b.onclick=()=>viewDoc(i);holder.append(b)});
 if(docs.length)viewDoc(0);else $("documentDetails").textContent="Nenhum arquivo cadastrado.";
}
function viewDoc(index){
 const d=store.docs.documents[index],holder=$("documentDetails");holder.replaceChildren();
 document.querySelectorAll(".doc-card").forEach((x,i)=>x.classList.toggle("active",i===index));
 holder.append(make("h3","",d.title));
 if(d.note)holder.append(make("p","p-note",d.note));
 if(d.text)holder.append(make("div","doc-paper",d.text));
 if(d.driveId){
  const link=make("a","p-action","Abrir PDF original ↗");link.target="_blank";link.rel="noopener noreferrer";const inside=d.driveId==="165OpN078LSFvT-saYrjRQlPC149C5gAV";link.href=inside?"/api/private/boarding.pdf":"https://drive.google.com/file/d/"+encodeURIComponent(d.driveId)+"/view";
  const preview=make("button","p-action","Visualizar PDF nesta página");preview.type="button";
  preview.onclick=()=>{
   const existing=holder.querySelector("iframe");
   if(existing){existing.remove();return}
   const frame=make("iframe","p-doc-preview");frame.src=inside?"/api/private/boarding.pdf":"https://drive.google.com/file/d/"+encodeURIComponent(d.driveId)+"/preview";frame.loading="lazy";frame.title="Documento "+d.title;holder.append(frame);
  };
  holder.append(preview,link);if(inside)preview.click();
 }
}
$("loginForm").onsubmit=async event=>{
 event.preventDefault();let button=$("loginForm").querySelector("button");button.disabled=true;button.textContent="Verificando…";$("authError").textContent="";
 try{
  const r=await api("/api/login",{method:"POST",body:JSON.stringify({email:$("loginEmail").value,password:$("loginPassword").value})});
  toggleLogin(true,r.email);await tab("alerts");
 }catch(e){$("authError").textContent=e.message}finally{button.disabled=false;button.textContent="Entrar e visualizar a viagem →"}
};
$("logoutButton").onclick=async()=>{try{await api("/api/logout",{method:"POST",body:"{}"})}catch{}toggleLogin(false);$("privado").scrollIntoView({behavior:"smooth"})};
$("goPrivate").onclick=()=>$("privateContent").scrollIntoView({behavior:"smooth"});
$("daySelector").onchange=showPlan;$("planSearch").oninput=showPlan;
document.querySelectorAll("[data-private-tab]").forEach(b=>b.onclick=()=>tab(b.dataset.privateTab));
api("/api/session").then(r=>{if(r.authenticated){toggleLogin(true,r.email);tab("alerts")}}).catch(()=>{});
})();