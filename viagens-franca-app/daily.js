(()=>{
"use strict";
const $=id=>document.getElementById(id);
const fmtDay=new Intl.DateTimeFormat("pt-BR",{timeZone:"Europe/Paris",day:"2-digit",month:"long",year:"numeric"});
const fmtTime=new Intl.DateTimeFormat("pt-BR",{timeZone:"Europe/Paris",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
let guide=null,selectedDate="",states=new Map(),syncReady=false,account="",pollHandle=null,loading=null,busy=new Set();
function node(tag,cls,txt){
 const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined&&txt!==null)n.textContent=String(txt);return n;
}
async function api(route,opts={}){
 const result=await fetch(route,{credentials:"same-origin",cache:"no-store",...opts,headers:{"Content-Type":"application/json",...(opts.headers||{})}});
 let payload;try{payload=await result.json()}catch{throw Error("Resposta inesperada do servidor.")};
 if(!result.ok)throw Error(payload?.error||"Falha ao acessar a viagem.");
 return payload;
}
function parisToday(){
 const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const get=t=>p.find(x=>x.type===t)?.value||"";
 return get("year")+"-"+get("month")+"-"+get("day");
}
function chooseInitialDay(days){
 const d=parisToday();
 const eligible=days.filter(x=>x.date<=d);
 return eligible.length?eligible[eligible.length-1].date:days[0]?.date||"";
}
function dayLabel(day){return day.date.slice(8,10)+"/"+day.date.slice(5,7)}
function loadDays(){
 const strip=$("dailyStrip");strip.replaceChildren();
 guide.days.forEach(day=>{
  const b=node("button","daily-day");b.type="button";b.setAttribute("role","tab");b.dataset.date=day.date;
  b.append(node("span","",day.day),node("strong","",dayLabel(day)),node("small","",day.place));
  b.addEventListener("click",()=>chooseDay(day.date));
  strip.append(b);
 });
}
function chooseDay(date){
 if(!guide)return;
 selectedDate=guide.days.some(d=>d.date===date)?date:chooseInitialDay(guide.days);
 $("dailyStrip").querySelectorAll(".daily-day").forEach(b=>{
  const selected=b.dataset.date===selectedDate;
  b.setAttribute("aria-selected",String(selected));
  b.tabIndex=selected?0:-1;
  if(selected)b.scrollIntoView({block:"nearest",inline:"center",behavior:"smooth"});
 });
 displayDay();
}
function displayDay(){
 const day=guide.days.find(d=>d.date===selectedDate);if(!day)return;
 $("dailyMeta").textContent=fmtDay.format(new Date(day.date+"T12:00:00Z"))+" • "+day.day;
 $("dailyName").textContent=day.title;
 $("dailyPlace").textContent=day.place;
 $("dailyTransport").textContent=day.transport||"Consultar o roteiro completo.";
 $("dailyNotice").hidden=!day.notice;
 $("dailyNotice").textContent=day.notice||"";
 $("dailyCounts").replaceChildren(node("strong","",String(guide.days.indexOf(day)+1)+" de "+guide.days.length),node("span","",day.events.length+" etapas no roteiro"));
 const events=$("dailyEvents");events.replaceChildren();
 (day.events||[]).forEach(item=>{
  const el=node("div","daily-event");const time=node("span","daily-event-time",item.at);
  const body=node("div");body.append(node("div","daily-event-title",item.title),node("div","daily-event-desc",item.detail));
  el.append(time,body);events.append(el);
 });
 renderMeals(day.meals||[]);
 showDocs(day.docKeys||[]);
 showTasks();
}

function renderMeals(meals){
 const holder=$("dailyMeals");holder.replaceChildren();
 const pdf=$("dailyOpenRestaurantPDF");
 if(pdf&&guide?.docs?.restaurant?.driveId)pdf.href=documentURL(guide.docs.restaurant);
 if(!Array.isArray(meals)||!meals.length){
  holder.append(node("p","daily-helper","Sem restaurante ou refeição específica para este dia. Consultar a programação do navio ou escolher conforme a fome."));
  return;
 }
 for(const m of meals){
  const card=node("article","daily-meal");
  const head=node("div","daily-meal-top");
  head.append(node("span","daily-meal-type",m.type||"Refeição"),node("span","daily-meal-time",m.time||"Horário flexível"));
  card.append(head,node("div","daily-meal-place",m.place||"A definir"));
  if(m.description)card.append(node("p","daily-meal-desc",m.description));
  if(m.budget)card.append(node("div","daily-meal-budget",m.budget));
  if(m.note)card.append(node("div","daily-meal-note",m.note));
  const links=node("div","daily-meal-links");
  for(const l of [
   {text:"Ver no Google Maps ↗",url:m.map},
   {text:"Site / cardápio ↗",url:m.site}
  ]){
   if(typeof l.url!=="string"||!l.url.startsWith("https://"))continue;
   const a=node("a","",l.text);a.href=l.url;a.target="_blank";a.rel="noopener noreferrer";links.append(a);
  }
  if(links.children.length)card.append(links);
  holder.append(card);
 }
}

function docData(k){return guide?.docs?.[k]||null}
function addDocButtons(holder,keys){
 holder.replaceChildren();
 const seen=new Set();
 for(const key of keys){
  if(seen.has(key))continue;seen.add(key);
  const d=docData(key);if(!d||!d.driveId)continue;
  const link=node("a","daily-document");
  link.href=documentURL(d);link.target="_blank";link.rel="noopener noreferrer";
  link.setAttribute("aria-label","Abrir "+d.title+" no Google Drive");
  const caption=node("span","");
  caption.append(node("span","",d.title),node("small","",(d.type||"Documento")+" · Google Drive"));
  link.append(caption);
  holder.append(link);
 }
}
function showDocs(keys){
 const list=$("dailyDocuments");addDocButtons(list,keys);
 $("dailyDocsCount").textContent=list.children.length+" arquivos";
 addDocButtons($("dailyGeneralDocs"),guide.globalDocs||[]);
}
function documentURL(d){return "https://drive.google.com/file/d/"+encodeURIComponent(d.driveId)+"/view"}

function actor(email){
 return String(email||"").toLowerCase().startsWith("edineia")?"Edineia":String(email||"").toLowerCase().startsWith("marklienista")?"Marcelo":"Viajante";
}
function taskItem(t,done){
 const state=states.get(t.id);
 const box=node("label","daily-task-card"+(done?" done":""));
 const check=document.createElement("input");check.type="checkbox";check.checked=done;check.disabled=!syncReady||busy.has(t.id);
 check.setAttribute("aria-label",t.title);
 check.addEventListener("change",()=>tick(t,check.checked));
 const contents=node("div","daily-task-main");
 contents.append(node("div","daily-task-title",t.title));
 const due=t.due.slice(8,10)+"/"+t.due.slice(5,7);
 contents.append(node("div","daily-task-meta",(t.priority==="essential"?"Essencial • ":"")+"Até "+due));
 if(t.detail)contents.append(node("div","daily-task-details",t.detail));
 if(done&&state?.by){
  let timestamp="";
  try{timestamp=" • "+fmtTime.format(new Date(state.at))}catch{}
  contents.append(node("div","daily-task-updated","Concluída por "+actor(state.by)+timestamp));
 }
 box.append(check,contents);return box;
}
function showTasks(){
 if(!guide||!selectedDate)return;
 const visible=(guide.tasks||[]).filter(t=>t.due<=selectedDate);
 const pending=visible.filter(t=>!states.get(t.id)?.done);
 const completed=visible.filter(t=>!!states.get(t.id)?.done);
 const target=$("dailyTasksPending");target.replaceChildren();
 for(const t of pending)target.append(taskItem(t,false));
 if(!pending.length)target.append(node("p","daily-helper",syncReady?"Tudo em dia até esta data.":"Não foi possível confirmar o estado das tarefas. Conecte-se para sincronizar."));
 const done=$("dailyTasksDone");done.replaceChildren();
 for(const t of completed)done.append(taskItem(t,true));
 $("dailyDoneDetails").hidden=!completed.length;
 $("dailyDoneCount").textContent=String(completed.length);
 $("dailyTaskCounts").textContent=pending.length+" pendente"+(pending.length===1?"":"s")+" até "+dayLabel({date:selectedDate})+" • "+completed.length+" concluída"+(completed.length===1?"":"s");
}
async function tick(t,desired){
 if(!syncReady||busy.has(t.id))return;
 busy.add(t.id);showTasks();
 const marker=$("dailySyncMessage");
 marker.textContent="Salvando a tarefa para os dois…";
 try{
  const result=await api("/api/private/task-state",{method:"POST",body:JSON.stringify({id:t.id,done:desired})});
  if(!result.saved||!result.state)throw Error("Servidor não confirmou o salvamento.");
  states.set(t.id,result.state);syncReady=true;
  marker.textContent="Salvo para Marcelo e Edineia. Concluído por "+actor(result.state.by)+".";
  await refresh(true);
 }catch(e){
  marker.textContent="Não foi possível salvar a tarefa. Nenhum tick foi confirmado. "+e.message;
 }finally{busy.delete(t.id);showTasks();}
}
async function refresh(silent=false){
 if(!guide||!account)return;
 try{
  const response=await api("/api/private/task-state");
  states=new Map((response.states||[]).filter(x=>x&&x.id).map(x=>[x.id,x]));
  syncReady=true;
  if(!silent||!$("dailySyncMessage").textContent.includes("Salvo para"))$("dailySyncMessage").textContent="Sincronizado entre os dois celulares • Atualizado agora";
 }catch(e){
  syncReady=false;
  $("dailySyncMessage").textContent="Sem conexão com a lista compartilhada. Tente atualizar antes de marcar ticks.";
  console.error("Task sync:",e.message);
 }
 showTasks();
}
function openLegacyTab(type){
 const button=document.querySelector('[data-private-tab="'+type+'"]');
 if(button)button.click();
 $("privado")?.scrollIntoView({behavior:"smooth",block:"start"});
}
async function start(email){
 account=email;
 $("dailyAccount").textContent=actor(email)+" • sessão ativa";
 $("guia").hidden=false;
 $("dailyLoading").hidden=false;
 $("dailyApp").hidden=true;
 try{
  if(!guide){
   guide=await api("/api/private/daily-guide");
   if(!Array.isArray(guide.days)||!guide.days.length)throw Error("Nenhum dia cadastrado.");
   loadDays();
   selectedDate=chooseInitialDay(guide.days);
  }
  $("dailyLoading").hidden=true;
  $("dailyApp").hidden=false;
  chooseDay(selectedDate);
  await refresh();
  if(pollHandle===null)pollHandle=setInterval(()=>{if(document.visibilityState!=="hidden")refresh(true)},25000);
 }catch(e){
  $("dailyLoading").textContent="Não foi possível abrir o guia diário: "+e.message+". Reabra a página quando houver conexão.";
  console.error("Daily guide:",e.message);
 }
}
function stop(){
 account="";guide=null;selectedDate="";states.clear();syncReady=false;busy.clear();
 if(pollHandle!==null){clearInterval(pollHandle);pollHandle=null;}
 $("guia").hidden=true;
 $("dailyApp").hidden=true;

}
$("dailyLogout").addEventListener("click",()=>$("logoutButton")?.click());
$("dailyRefresh").addEventListener("click",()=>refresh());

$("dailyOpenRoteiro").addEventListener("click",()=>{
 openLegacyTab("plan");
 const day=selectedDate.slice(8,10)+"/"+selectedDate.slice(5,7);
 const sel=$("daySelector");
 if(sel){
  const option=[...sel.options].find(x=>x.value===day);
  if(option){sel.value=option.value;sel.dispatchEvent(new Event("change"));}
 }
});
$("dailyOpenTransport").addEventListener("click",()=>openLegacyTab("transport"));
window.addEventListener("trip-auth-change",e=>{
 if(e.detail?.logged)start(e.detail.email);
 else stop();
});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&guide&&account)refresh(true)});
})();
