(()=>{
"use strict";
// Offline data is private to this browser profile, never delivered by the service-worker
// cache as an unauthenticated API response. Ticks/task state are deliberately excluded.
const SESSION_KEY="entre-escalas-authorized-device-v1";
const DB="entre-escalas-personal-guide-v1",STORE="offline-sections";
const API={
 dailyGuide:"/api/private/daily-guide",
 itinerary:"/api/private/itinerary",
 transport:"/api/private/transport",
 documents:"/api/private/documents",
 checklist:"/api/private/checklist",
 alerts:"/api/private/alerts"
};
const required=Object.keys(API);
let offline=false,dbPromise=null,preparing=null;
function currentSession(){
 try{
   const obj=JSON.parse(localStorage.getItem(SESSION_KEY)||"null");
   if(!obj||typeof obj.email!=="string"||obj.remember!==true||!Number.isFinite(obj.expiresAt)||Date.now()>=obj.expiresAt){
     return null;
   }
   return obj;
 }catch{return null}
}
function saveSession(email,expiresAt,remember){
 if(!remember){clear().catch(()=>{});return false}
 if(!email||!Number.isFinite(Number(expiresAt))||Number(expiresAt)<=Date.now())return false;
 const old=currentSession();
 if(old&&old.email!==String(email).toLowerCase())clearData().catch(()=>{});
 try{localStorage.setItem(SESSION_KEY,JSON.stringify({email:String(email).trim().toLowerCase(),expiresAt:Number(expiresAt),remember:true}));return true}catch{return false}
}
function openDB(){
 if(dbPromise)return dbPromise;
 dbPromise=new Promise((resolve,reject)=>{
   if(!("indexedDB" in window)){reject(new Error("IndexedDB indisponível"));return}
   const req=indexedDB.open(DB,1);
   req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE)};
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error||new Error("Erro no banco local"));
 }).catch(e=>{dbPromise=null;throw e});
 return dbPromise;
}
async function operation(mode,act){
 const db=await openDB();
 return new Promise((resolve,reject)=>{
   const tx=db.transaction(STORE,mode),store=tx.objectStore(STORE);
   let request;try{request=act(store)}catch(e){reject(e);return}
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error||new Error("Erro de armazenamento offline"));
   tx.onabort=()=>reject(tx.error||new Error("Falha na gravação local"));
 });
}
async function clearData(){
 try{await operation("readwrite",store=>store.clear());return true}catch{return false}
}
async function clear(){
 try{localStorage.removeItem(SESSION_KEY)}catch{}
 markOffline(false);
 return clearData();
}
function cacheKey(key){const session=currentSession();return session&&required.includes(key)?session.email+":"+key:null}
function cleanData(key,data){
 if(key==="dailyGuide"){
   if(!data||!Array.isArray(data.days)||!data.days.length)throw new Error("Guia diário inválido");
   return {days:data.days,docs:data.docs||{},globalDocs:data.globalDocs||[],tasks:[],updated:data.updated||"",timezone:data.timezone||"Europe/Paris"};
 }
 return data;
}
async function put(key,data){
 const k=cacheKey(key);
 if(!k)return false;
 try{await operation("readwrite",store=>store.put({data:cleanData(key,data),savedAt:Date.now()},k));return true}
 catch(e){console.warn("Offline storage failed:",key,e.message);return false}
}
async function get(key){
 const k=cacheKey(key);if(!k)return null;
 try{const row=await operation("readonly",store=>store.get(k));return row?.data||null}catch{return null}
}
async function info(){
 const sess=currentSession();
 if(!sess)return {ready:false,saved:0,total:required.length,last:0,allowed:false};
 const rows=await Promise.all(required.map(async k=>{
   try{
     const key=cacheKey(k),row=await operation("readonly",store=>store.get(key));
     return row?.data?row:null;
   }catch{return null}
 }));
 const valid=rows.filter(Boolean);
 return {ready:valid.length===required.length,saved:valid.length,total:required.length,last:Math.min(...valid.map(x=>x.savedAt||0),Date.now()),allowed:true};
}
function markOffline(on){
 if(offline===!!on)return;
 offline=!!on;
 document.documentElement.classList.toggle("guide-offline",offline);
 window.dispatchEvent(new CustomEvent("trip-offline-change",{detail:{offline}}));
}
function isOffline(){return offline}
async function prepare(){
 if(preparing)return preparing;
 preparing=(async()=>{
   if(!currentSession())throw new Error("É preciso entrar com a opção de manter a sessão ativa.");
   if(!navigator.onLine)throw new Error("Conecte o celular à internet antes de atualizar os dados offline.");
   const result=await Promise.allSettled(required.map(async key=>{
     const response=await fetch(API[key],{credentials:"same-origin",cache:"no-store",headers:{"Accept":"application/json"},signal:AbortSignal.timeout(18000)});
     if(!response.ok)throw new Error(key+": HTTP "+response.status);
     const data=await response.json();
     if(!await put(key,data))throw new Error(key+": não foi possível salvar localmente");
     return key;
   }));
   const errors=result.filter(x=>x.status==="rejected").map(x=>x.reason?.message||"Erro desconhecido");
   const status=await info();
   if(status.ready)markOffline(false);
   return {...status,errors};
 })().finally(()=>{preparing=null});
 return preparing;
}
window.TripOffline={currentSession,saveSession,clear,put,get,info,markOffline,isOffline,prepare,required};
})();
