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
 renderOfficialNewYear(day.officialNewYear||null);
 renderMeals(day.meals||[]);
 showDocs(day.docKeys||[]);
 showTasks();
}


function renderOfficialNewYear(data){
 const shell=$("officialNewYear");if(!shell)return;
 if(!data){shell.hidden=true;return}
 shell.hidden=false;
 $("officialNewYearTitle").textContent=data.title||"Réveillon em Paris";
 $("officialNewYearSubtitle").textContent=data.subtitle||"";
 $("officialNewYearVerified").textContent=data.verified||"";
 const timeline=$("officialNewYearSchedule");timeline.replaceChildren();
 for(const event of data.schedule||[]){
   const el=node("div","nye-schedule-row");
   const text=node("div");
   text.append(node("strong","",event.title||""),node("p","",event.detail||""));
   el.append(node("span","nye-time",event.time||""),text);
   timeline.append(el);
 }
 const access=$("officialNewYearAccess");access.replaceChildren();
 for(const point of data.access||[]){
   const el=node("div","nye-access-row");
   el.append(node("strong","",point.name||""),node("p","",point.detail||""));
   if(typeof point.map==="string"&&point.map.startsWith("https://")){
     const link=node("a","","Localizar no Google Maps ↗");
     link.href=point.map;link.target="_blank";link.rel="noopener noreferrer";
     el.append(link);
   }
   access.append(el);
 }
 const safety=$("officialNewYearSafety");safety.replaceChildren();
 for(const text of data.safety||[])safety.append(node("li","",text));
 const metro=$("officialNewYearMetro");metro.replaceChildren();
 const items=[
  ["Gratuidade",data.metro?.opening],
  ["Linhas noturnas",data.metro?.night],
  ["Volta ao hotel",data.metro?.return],
  ["Atenção às estações",data.metro?.closures],
  ["Antes de sair",data.metro?.advice]
 ];
 for(const [label,detail] of items){
   if(!detail)continue;
   const el=node("div","nye-metro-row");
   el.append(node("strong","",label),node("p","",detail));metro.append(el);
 }
 const sources=$("officialNewYearLinks");sources.replaceChildren();
 for(const source of data.links||[]){
   if(!source.url||!source.url.startsWith("https://"))continue;
   const a=node("a","",(source.label||"Fonte oficial")+" ↗");
   a.href=source.url;a.target="_blank";a.rel="noopener noreferrer";
   sources.append(a);
 }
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
function taskItem(t,done,withoutOwner=false){
 const state=states.get(t.id);
 const box=node("label","daily-task-card"+(done?" done":""));
 const check=document.createElement("input");check.type="checkbox";check.checked=done;check.disabled=!syncReady||busy.has(t.id);
 check.setAttribute("aria-label",t.title);
 check.addEventListener("change",()=>tick(t,check.checked));
 const contents=node("div","daily-task-main");
 contents.append(node("div","daily-task-title",withoutOwner?t.title.replace(/^(Marcelo|Edineia) — /,""):t.title));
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
function renderFullChecklist(){
 const root=$("fullChecklistGrid"),message=$("checklistView");
 if(!root||!message)return;
 if(!guide){
  message.textContent="O checklist está sendo preparado.";
  root.hidden=true;return;
 }
 if(window.TripOffline?.isOffline()){
  message.textContent="O checklist compartilhado funciona somente com internet. O guia, os restaurantes e os transportes continuam disponíveis offline.";
  root.hidden=true;return;
 }
 root.hidden=false;
 const people=[
  {assignee:"Marcelo",list:"fullChecklistMarcelo",count:"fullChecklistMarceloCount"},
  {assignee:"Edineia",list:"fullChecklistEdineia",count:"fullChecklistEdineiaCount"},
  {assignee:null,list:"fullChecklistShared",count:"fullChecklistSharedCount"}
 ];
 let remaining=0,completed=0;
 for(const person of people){
  const list=$(person.list);if(!list)continue;list.replaceChildren();
  const assigned=(guide.tasks||[]).filter(t=>person.assignee?t.assignee===person.assignee:!t.assignee);
  const ordered=assigned.slice().sort((a,b)=>Number(!!states.get(a.id)?.done)-Number(!!states.get(b.id)?.done)||a.due.localeCompare(b.due)||a.title.localeCompare(b.title));
  const done=ordered.filter(t=>!!states.get(t.id)?.done).length;
  remaining+=ordered.length-done;completed+=done;
  $(person.count).textContent=(ordered.length-done)+" pendente"+(ordered.length-done===1?"":"s")+" • "+done+" concluída"+(done===1?"":"s");
  for(const task of ordered)list.append(taskItem(task,!!states.get(task.id)?.done,true));
 }
 message.textContent=syncReady?
  "Lista sincronizada: "+remaining+" pendentes e "+completed+" concluídas. Marcelo e Edineia têm marcações individuais; tarefas conjuntas têm somente uma.":
  "Verificando o banco compartilhado. Os ticks ficam desativados até a sincronização.";
}

function showTasks(){
 if(!guide||!selectedDate)return;
 const offline=window.TripOffline?.isOffline()===true;
 $("dailyTasksPanel").hidden=offline;
 if(offline){renderFullChecklist();return;}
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
 renderFullChecklist();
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
async function restoreOnlineGuide(){
 if(!window.TripOffline?.isOffline()||!navigator.onLine)return false;
 try{
  const latest=await api("/api/private/daily-guide");
  if(!Array.isArray(latest.days)||!latest.days.length)return false;
  guide=latest;
  await window.TripOffline?.put("dailyGuide",latest);
  window.TripOffline.markOffline(false);
  loadDays();
  chooseDay(selectedDate||chooseInitialDay(latest.days));
  prepareOffline().catch(()=>{});
  return true;
 }catch{return false}
}
async function refresh(silent=false){
 if(!guide||!account)return;
 if(window.TripOffline?.isOffline()){
  const restored=await restoreOnlineGuide();
  if(!restored)return;
 }
 try{
  const response=await api("/api/private/task-state");
  states=new Map((response.states||[]).filter(x=>x&&x.id).map(x=>[x.id,x]));
  syncReady=true;
  if(!silent||!$("dailySyncMessage").textContent.includes("Salvo para"))$("dailySyncMessage").textContent="Sincronizado entre os dois celulares • Atualizado agora";
 }catch(e){
  syncReady=false;
  $("dailySyncMessage").textContent="A lista compartilhada depende de internet. Reconecte antes de marcar tarefas.";
  if(!navigator.onLine||e instanceof TypeError)window.TripOffline?.markOffline(true);
  console.warn("Task sync unavailable:",e.message);
 }
 showTasks();
}
async function updateOfflineStatus(){
 const offline=window.TripOffline;
 const title=$("offlineStatusTitle"),body=$("offlineStatusText"),btn=$("offlinePrepareButton");
 if(offline?.isOffline()){
  const state=await offline.info();
  title.textContent=state.ready?"Guia disponível sem internet":"Conteúdo offline ainda incompleto";
  body.textContent=state.ready?
   "Exibindo a última versão salva de roteiro, refeições e transportes. A lista de tarefas volta quando houver conexão.":
   "Este aparelho tem apenas "+state.saved+" de "+state.total+" seções salvas. Reconecte-se para concluir antes de fechar a página.";
  btn.textContent="Aguardar conexão";btn.disabled=true;
  $("offlineBanner").hidden=!state.ready;
  return;
 }
 $("offlineBanner").hidden=true;
 const info=await offline?.info();
 if(!info?.allowed){
  title.textContent="Ative o modo offline neste aparelho";
  body.textContent="Para guardar os dados pessoais offline, faça login com “Manter sessão ativa por 30 dias” marcado.";
  btn.disabled=true;btn.textContent="Login permanente necessário";
  return;
 }
 btn.disabled=false;btn.textContent="Atualizar dados offline";
 if(info.ready){
  title.textContent="Guia pronto para funcionar sem internet";
  body.textContent="Roteiro, restaurantes, transportes e documentos de referência salvos neste aparelho. Os ticks continuam online.";
 }else{
  title.textContent="Preparar os dados deste aparelho";
  body.textContent=(info.saved||0)+" de "+info.total+" seções salvas. Toque para completar ou atualizar.";
  btn.textContent="Salvar guia offline";
 }
}
async function prepareOffline(){
 const offline=window.TripOffline;
 if(!offline?.currentSession()||offline.isOffline())return updateOfflineStatus();
 const btn=$("offlinePrepareButton"),title=$("offlineStatusTitle"),body=$("offlineStatusText");
 btn.disabled=true;btn.textContent="Salvando…";
 title.textContent="Salvando conteúdo para uso offline";
 body.textContent="Roteiro, refeições, transportes, guias e documentos. Nenhuma marcação de tarefa será salva aqui.";
 try{
  const saved=await offline.prepare();
  await updateOfflineStatus();
  if(saved.errors?.length){
   body.textContent="Dados parcialmente salvos ("+saved.saved+"/"+saved.total+"). Verifique a conexão e tente novamente.";
   console.warn("Offline cache incomplete",saved.errors);
  }
 }catch(e){
  await updateOfflineStatus();
  body.textContent=e.message||"Não foi possível salvar o guia. Tente novamente conectado.";
 }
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
 for(const id of ["fullChecklistMarcelo","fullChecklistEdineia","fullChecklistShared"]){$(id)?.replaceChildren()}
 if($("checklistView"))$("checklistView").textContent="Acesso encerrado.";
 try{
  if(!guide){
   if(window.TripOffline?.isOffline()){
    guide=await window.TripOffline.get("dailyGuide");
   }else{
    try{
     guide=await api("/api/private/daily-guide");
     await window.TripOffline?.put("dailyGuide",guide);
    }catch(e){
     if(e.status===401)throw e;
     guide=await window.TripOffline?.get("dailyGuide");
     if(guide)window.TripOffline?.markOffline(true);
     else throw e;
    }
   }
   if(!guide||!Array.isArray(guide.days)||!guide.days.length)throw Error("É necessário salvar o guia antes de ficar offline.");
   loadDays();
   selectedDate=chooseInitialDay(guide.days);
  }
  $("dailyLoading").hidden=true;
  $("dailyApp").hidden=false;
  chooseDay(selectedDate);
  await updateOfflineStatus();
  if(!window.TripOffline?.isOffline()){
    await refresh();
    // Prepare all reference sections automatically on the traveller's device.
    prepareOffline().catch(e=>console.warn("Offline preparation:",e.message));
  }
  if(pollHandle===null)pollHandle=setInterval(()=>{
   if(document.visibilityState!=="hidden")refresh(true);
  },25000);
 }catch(e){
  $("dailyLoading").textContent="Não foi possível abrir o guia: "+e.message;
  console.warn("Daily guide:",e.message);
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
$("offlinePrepareButton").addEventListener("click",()=>prepareOffline());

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
window.addEventListener("online",()=>{if(guide&&account)refresh(true)});
window.addEventListener("offline",()=>{if(guide&&account)window.TripOffline?.markOffline(true)});
window.addEventListener("trip-offline-change",()=>{if(guide&&account){showTasks();updateOfflineStatus().catch(()=>{})}});
window.addEventListener("trip-show-checklist",()=>renderFullChecklist());

})();
