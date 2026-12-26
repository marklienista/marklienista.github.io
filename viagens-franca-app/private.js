(()=>{
"use strict";
const $=id=>document.getElementById(id);
let logged=false, store={};
async function api(url, options={}){
 const response=await fetch(url,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
 let j;try{j=await response.json()}catch{throw Error("Resposta inválida")};if(!response.ok){const e=new Error(j.error||"Erro de conexão");e.status=response.status;throw e}return j;
}
function toggleLogin(on,email=""){
 logged=on;$("authLogin").hidden=on;$("authLogged").hidden=!on;$("privateContent").hidden=!on;
 document.documentElement.classList.toggle("signed-in",on);
 const dailyNav=$("goDayNav");
 if(dailyNav){dailyNav.href="#guia";dailyNav.textContent="Meu dia";}
 const brand=document.querySelector("a.brand");
 if(brand){brand.href=on?"#guia":"#privado";}
 const mainNav=document.querySelector(".nav-cta");
 if(mainNav){mainNav.href=on?"#guia":"#privado";mainNav.textContent=on?"Meu guia ↗":"Área privada ↗";}

 const dailySection=$("guia");if(dailySection)dailySection.hidden=!on;
 window.dispatchEvent(new CustomEvent("trip-auth-change",{detail:{logged:on,email}}));
 $("loggedEmail").textContent=email;$("privateWelcome").textContent=email?"Conectado: "+email:"";
 if(!on){store={};$("loginPassword").value="";$("documentDetails").replaceChildren();$("planView").textContent="";$("checklistView").textContent="";$("transportView").replaceChildren();$("transportSummary").replaceChildren();$("authError").textContent=""}
}
async function load(k){
 if(store[k])return store[k];
 const url={alerts:"alerts",plan:"itinerary",docs:"documents",checklist:"checklist",transport:"transport"}[k];
 try{
   if(window.TripOffline?.isOffline())throw Error("Modo offline");
   const data=await api("/api/private/"+url);
   store[k]=data;
   await window.TripOffline?.put(url,data);
   return data;
 }catch(e){
   if(e.status===401)throw e;
   const saved=await window.TripOffline?.get(url);
   if(saved){
     window.TripOffline?.markOffline(true);
     store[k]=saved;
     return saved;
   }
   throw e;
 }
}
function make(name,classes,text){const n=document.createElement(name);if(classes)n.className=classes;if(text)n.textContent=text;return n}
async function tab(name){
 if(!logged)return;
 for(const x of document.querySelectorAll("[data-private-tab]"))x.setAttribute("aria-selected",x.dataset.privateTab===name?"true":"false");
 for(const pane of ["alerts","transport","plan","docs","checklist","finance"])$("panel-"+pane).hidden=pane!==name;
 try{
  if(name==="alerts"){
    let r=await load(name),holder=$("panel-alerts");holder.replaceChildren(make("h3","","Antes de viajar e embarcar"));
    for(const a of r.alerts){const div=make("div","p-alert"),h=make("strong","",a.title),p=make("p","",a.text);div.append(h,p);holder.append(div)}
  }
  if(name==="transport"){const r=await load(name);renderTransport(r)}
  if(name==="plan"){const r=await load(name);$("planUpdated").textContent=(r.source||"Roteiro oficial")+" • Sincronização: "+(r.lastSync||"manual");fillDayOptions();showPlan()}
  if(name==="docs"){await load(name);showDocs()}
  if(name==="checklist"){$("checklistView").textContent=(await load(name)).text||"Indisponível"}
 }catch(e){$("panel-"+name).append(make("p","auth-error","Erro: "+e.message))}
}

function renderTransport(data){
 const summary=$("transportSummary"),outer=$("transportView");summary.replaceChildren();outer.replaceChildren();
 const metrics=Array.isArray(data.highlights)?data.highlights:[];
 for(const metric of metrics){
  const b=make("div","transport-metric");b.append(make("strong","",metric.title||""),make("span","",metric.note||""));summary.append(b);
 }
 if(data.pdfId){
  const link=$("transportPDF");link.href="https://drive.google.com/file/d/"+encodeURIComponent(data.pdfId)+"/view";link.hidden=false;
 }else $("transportPDF").hidden=true;
 for(const section of data.sections||[]){
  const box=make("details","transport-city");
  if(section.id==="paris-arrival")box.open=true;
  const sum=make("summary"),nameBox=make("span");
  nameBox.append(make("span","transport-city-title",section.title||""),make("span","transport-city-subtitle",section.period||""));
  sum.append(nameBox);box.append(sum);
  const inner=make("div","transport-inner");
  if(section.caution)inner.append(make("div","transport-caution",section.caution));
  for(const plan of section.plans||[]){
    const b=make("div","transport-plan");b.append(make("h4","",plan.title||""),make("p","t-price",plan.price||""));
    const ol=make("ol","t-steps");
    for(const step of plan.steps||[])ol.append(make("li","",step));
    b.append(ol);inner.append(b);
  }
  const sources=make("div","transport-links");
  for(const source of section.sources||[]){
    if(!source||!source.url||!source.url.startsWith("https://"))continue;
    const anchor=make("a","",source.title||"Fonte oficial");anchor.href=source.url;anchor.target="_blank";anchor.rel="noopener noreferrer";sources.append(anchor);
  }
  inner.append(sources);box.append(inner);outer.append(box);
 }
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
 for(const d of docs){
  if(d.driveId){
   const link=make("a","doc-card");
   link.href="https://drive.google.com/file/d/"+encodeURIComponent(d.driveId)+"/view";
   link.target="_blank";link.rel="noopener noreferrer";
   link.setAttribute("aria-label","Abrir "+d.title+" no Google Drive");
   link.append(make("span","",d.title),make("small","",(d.category||"Documento")+" · Abrir no Google Drive ↗"));
   holder.append(link);
  }else{
   const note=make("div","doc-card");
   note.append(make("span","",d.title||"Informação"),make("small","",d.text||d.note||"Sem arquivo do Google Drive associado."));
   holder.append(note);
  }
 }
 $("documentDetails").textContent=docs.length?
   "Os arquivos abrem diretamente no Google Drive. Entre no app com a conta de Marcelo ou Edineia que possui acesso.":
   "Nenhum documento disponível.";
}

$("loginForm").onsubmit=async event=>{
 event.preventDefault();let button=$("loginForm").querySelector("button");button.disabled=true;button.textContent="Verificando…";$("authError").textContent="";
 try{
  const r=await api("/api/login",{method:"POST",body:JSON.stringify({email:$("loginEmail").value,password:$("loginPassword").value,remember:$("keepLogged")?.checked!==false})});
  await window.TripOffline?.saveSession(r.email,r.expiresAt,r.remember);
  window.TripOffline?.markOffline(false);
  toggleLogin(true,r.email);await tab("alerts");$("guia")?.scrollIntoView({behavior:"smooth",block:"start"});
 }catch(e){$("authError").textContent=e.message}finally{button.disabled=false;button.textContent="Entrar e visualizar a viagem →"}
};
$("logoutButton").onclick=async()=>{
 try{await api("/api/logout",{method:"POST",body:"{}"})}catch{}
 await window.TripOffline?.clear();
 toggleLogin(false);
 $("privado").scrollIntoView({behavior:"smooth"});
};
$("goPrivate").onclick=()=>$("privateContent").scrollIntoView({behavior:"smooth"});
const transportNav=$("goTransportNav");if(transportNav)transportNav.addEventListener("click",()=>{if(logged)tab("transport")});
const docsNav=$("goDocsNav");if(docsNav)docsNav.addEventListener("click",()=>{if(logged)tab("docs")});
const checklistNav=$("goChecklistNav");if(checklistNav)checklistNav.addEventListener("click",()=>{if(logged)tab("checklist")});
$("daySelector").onchange=showPlan;$("planSearch").oninput=showPlan;
document.querySelectorAll("[data-private-tab]").forEach(b=>b.onclick=()=>tab(b.dataset.privateTab));
api("/api/session").then(async r=>{
 if(r.authenticated){
   await window.TripOffline?.saveSession(r.email,r.expiresAt,r.remember);
   window.TripOffline?.markOffline(false);
   toggleLogin(true,r.email);
   tab("alerts");
   if(location.hash==="#agenda"||location.hash==="#destinos")history.replaceState(null,"","#guia");
 }else{
   await window.TripOffline?.clear();
 }
}).catch(async err=>{
 // On a network failure only, the user's previously authorized device can open
 // the locally saved guide. A server response rejecting the session never does.
 if(err?.status)return;
 const local=window.TripOffline?.currentSession();
 const saved=local?await window.TripOffline?.get("dailyGuide"):null;
 if(local&&saved){
   window.TripOffline.markOffline(true);
   toggleLogin(true,local.email);
   tab("alerts");
 }else{
   $("authError").textContent="Sem internet: abra primeiro o guia conectado e use “Salvar guia offline” para preparar este aparelho.";
 }
}).finally(()=>{document.documentElement.classList.remove("auth-pending")});

})();