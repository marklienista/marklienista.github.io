'use strict';
const http=require('http');
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const restaurantMealsByDay=require('./meals');
const officialNewYear=require('./newyear');
const PORT=Number(process.env.PORT||10000);
const ROOT=__dirname;
const COOKIE='__Host-entre_escalas';
const sessionSecret=process.env.SESSION_SECRET||'';
const USERS=[
  {email:(process.env.USER1_EMAIL||'').trim().toLowerCase(),salt:process.env.USER1_SALT||'',hash:process.env.USER1_HASH||''},
  {email:(process.env.USER2_EMAIL||'').trim().toLowerCase(),salt:process.env.USER2_SALT||'',hash:process.env.USER2_HASH||''}
].filter(u=>u.email&&u.salt&&u.hash);
const attempts=new Map();
const LIMIT=8, WINDOW=15*60*1000;
const TYPES={'.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.ico':'image/x-icon'};
const FILES={'/':'index.html','/index.html':'index.html','/favicon.svg':'favicon.svg','/manifest.webmanifest':'manifest.webmanifest','/sw.js':'sw.js','/offline.js':'offline.js','/private.js':'private.js','/daily.js':'daily.js'};
const safeJSON=x=>JSON.stringify(x);
function send(res,status,data,type='application/json; charset=utf-8',additional={}){
  res.writeHead(status,Object.assign({'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY','X-Robots-Tag':'noindex,nofollow','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://commons.wikimedia.org https://upload.wikimedia.org https://thumb.wikimedia.org; frame-src 'self' https://drive.google.com https://docs.google.com; connect-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests", 'Permissions-Policy':'camera=(),microphone=(),geolocation=()'},additional));
  res.end(data);
}
function textResponse(res,status,obj,extra){send(res,status,safeJSON(obj),'application/json; charset=utf-8',extra||{})}
function ipOf(req){return String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'unknown').split(',')[0].trim().slice(0,80)}
function getCookie(req,name){let raw=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='));return raw?raw.substring(name.length+1):''}
function sign(message){return crypto.createHmac('sha256',sessionSecret).update(message).digest('base64url')}
function readSession(req){
 if(!sessionSecret) return null;
 let t=getCookie(req,COOKIE);if(!t||t.length>2000)return null;
 let i=t.lastIndexOf('.');if(i<0)return null;
 let msg=t.substring(0,i),mac=t.substring(i+1),good=sign(msg);
 const a=Buffer.from(mac),b=Buffer.from(good);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return null;
 try{const s=JSON.parse(Buffer.from(msg,'base64url').toString('utf8'));if(!s.email||!USERS.some(u=>u.email===s.email)||!s.exp||Date.now()>s.exp)return null;return s}catch{return null}
}
function verify(email,password){
 const user=USERS.find(u=>u.email===email);
 if(!user)return false;
 try{let salt=Buffer.from(user.salt,'hex'),correct=Buffer.from(user.hash,'hex');const result=crypto.scryptSync(password,salt,correct.length,{N:16384,r:8,p:1,maxmem:64*1024*1024});return crypto.timingSafeEqual(result,correct)}catch{return false}
}
function getLimiter(req){const key=ipOf(req),now=Date.now();const entry=attempts.get(key)||{since:now,count:0};if(now-entry.since>WINDOW){entry.since=now;entry.count=0};attempts.set(key,entry);return entry}
function content(req){return new Promise((resolve,reject)=>{let total='',len=0;req.on('data',x=>{len+=x.length;if(len>12000){reject(new Error('too-large'));req.destroy()}else total+=x.toString()});req.on('end',()=>resolve(total));req.on('error',reject)})}
function isValidOrigin(req){const origin=req.headers.origin;if(!origin)return true;try{const u=new URL(origin);return u.host===req.headers.host&&u.protocol==='https:'}catch{return false}}
function requireAuth(req,res){let s=readSession(req);if(!s){textResponse(res,401,{error:'Acesso restrito. Faça login.'});return null}return s}
function envDocs(){try{const obj=JSON.parse(process.env.TRIP_DOCS_JSON||'[]');return Array.isArray(obj)?obj:[]}catch{return []}}
function envAlerts(){try{return JSON.parse(process.env.TRIP_ALERTS_JSON||'[]')}catch{return []}}

function dailyGuide(){try{const g=JSON.parse(process.env.TRIP_DAILY_GUIDE_JSON||'{}');return g&&Array.isArray(g.days)&&Array.isArray(g.tasks)?g:null}catch{return null}}

// Tarefas com uma providência distinta por viajante têm duas marcações independentes.
// Tarefas logísticas compartilhadas permanecem com apenas uma marcação.
const INDIVIDUAL_TASKS=Object.freeze({
 "voos-checkin-ida":{title:"Fazer o check-in da Avianca na ida",detail:"Conferir sua reserva, documentos, assentos, horários e bagagem; guardar seu cartão de embarque no próprio celular."},
 "imprimir-msc":{title:"Imprimir seus documentos de embarque da MSC",detail:"Imprimir o formulário de embarque e as etiquetas da sua bagagem para apresentar no terminal em 03/01."},
 "offline-celulares":{title:"Baixar e testar documentos offline no próprio celular",detail:"Marcar os PDFs indispensáveis das cinco pastas Off individualmente no Google Drive; testar com o modo avião e salvar cópias no app Arquivos."},
 "esim-dados":{title:"Preparar seu eSIM de internet",detail:"Instalar ou finalizar o eSIM de 10 GB no próprio aparelho, se ainda estiver pendente, observando início de validade e redes compatíveis."},
 "mapas-apps":{title:"Instalar apps e mapas offline no próprio celular",detail:"Preparar mapas de Paris, cidades das escalas e Nice; instalar Avianca, MSC for Me, SNCF Connect, Sagrada Família e tradutor."},
 "bagagem-inverno":{title:"Conferir sua mala e itens de inverno",detail:"Verificar seu passaporte, roupas térmicas, casaco, medicamentos pessoais, carregadores e itens da bagagem de mão."},
 "msc-emergencia":{title:"Conferir seu contato de emergência no E-Ticket MSC",detail:"Garantir telefone completo e válido no seu formulário de embarque, corrigindo o +55+55 junto à MSC/Marítimos, se necessário."},
 "festival-acesso":{title:"Deixar seu ingresso do Festival du Merveilleux acessível",detail:"Ter seu ingresso disponível no Google Drive/Arquivos; entrada em 29/12 das 15h às 15h30."},
 "navigo-compra":{title:"Resolver seu próprio bilhete Navigo para Paris",detail:"Comprar ou configurar o Navigo no seu iPhone; se o SMS falhar, utilizar bilhete físico válido desde CDG."},
 "louvre-bilhete":{title:"Deixar seu ingresso do Louvre pronto",detail:"Apresentar seu ingresso para 30/12 às 18h30. Entrada antecipada não é garantida."},
 "torre-eiffel":{title:"Separar seu ingresso da Torre Eiffel",detail:"Ter seu ingresso de 31/12 às 14h30 disponível; chegar ao controle às 13h55."},
 "tgv-2jan":{title:"Conferir seu bilhete TGV Paris → Marselha",detail:"Verificar seu bilhete nominal e o embarque na Gare de Lyon em 02/01 às 14h38."},
 "msc-checkin":{title:"Fazer seu check-in presencial na MSC",detail:"Apresentar seu passaporte e E-Ticket no terminal MSC de Marselha em 03/01, na janela das 14h às 15h."},
 "msc-seguranca":{title:"Participar das instruções de segurança da MSC",detail:"Conferir seu cartão de embarque, cabine 11191 e ponto de encontro L; cumprir a orientação de segurança."},
 "msc-roaming":{title:"Desligar seu roaming marítimo",detail:"Deixar os dados móveis/roaming marítimo desativados no próprio celular quando estiver em alto-mar; MSC for Me usa rede do navio."},
 "barcelona-audio":{title:"Baixar seu audioguia da Sagrada Família",detail:"Instalar o aplicativo oficial e baixar o audioguia em português no seu celular antes de 09/01."},
 "barcelona-tickets":{title:"Apresentar seu ingresso pessoal da Sagrada Família",detail:"Entrada às 10h45 de 09/01 pela Carrer de la Marina; levar documento de identidade com foto."},
 "nice-bike":{title:"Verificar seu aplicativo de bicicletas em Nice",detail:"Se for pedalar, comparar Lime/Pony e conferir pagamento, tarifa, disponibilidade e zona de estacionamento no seu aparelho."},
 "nice-bagagem":{title:"Preparar sua mala para o TGV Nice → Paris",detail:"Organizar seus pertences e bilhete para sair de Nice no dia 15/01 às 09h55."},
 "tgv-15jan":{title:"Conferir seu bilhete TGV Nice → Paris",detail:"Localizar seu bilhete para o vagão 13, lugares 355/358 do casal, e chegar à estação com antecedência."},
 "avianca-checkin-volta":{title:"Fazer seu check-in Avianca da volta",detail:"Conferir sua reserva Paris → Bogotá → Guarulhos, assento, cartão de embarque e bagagem."}
});
function expandedTripTasks(guide){
 return guide.tasks.flatMap(task=>{
  const individual=INDIVIDUAL_TASKS[task.id];
  if(!individual)return [task];
  return [
   {...task,id:task.id+"-marcelo",title:"Marcelo — "+individual.title,detail:individual.detail,assignee:"Marcelo",assigneeEmail:"marklienista@gmail.com",sharedOriginalId:task.id},
   {...task,id:task.id+"-edineia",title:"Edineia — "+individual.title,detail:individual.detail,assignee:"Edineia",assigneeEmail:"edineiajv@gmail.com",sharedOriginalId:task.id}
  ];
 });
}

const NEON_DB=process.env.NEON_TRAVEL_DATABASE_URL||'';
async function neonQuery(query,params=[]){
 if(!NEON_DB)throw new Error('SYNC_NOT_CONFIGURED');
 const uri=new URL(NEON_DB);
 if(uri.protocol!=='postgresql:'&&uri.protocol!=='postgres:')throw new Error('Invalid database protocol');
 const apiHost=uri.hostname.replace(/^[^.]+\./,'api.');
 const response=await fetch('https://'+apiHost+'/sql',{
   method:'POST',
   headers:{'Content-Type':'application/json','Neon-Connection-String':NEON_DB,'Neon-Raw-Text-Output':'true','Neon-Array-Mode':'true'},
   body:JSON.stringify({query,params:params.map(v=>v===null?null:String(v))}),
   signal:AbortSignal.timeout(16000)
 });
 if(!response.ok)throw new Error('Database HTTP '+response.status);
 const raw=await response.json();
 if(!Array.isArray(raw.rows)||!Array.isArray(raw.fields))throw new Error('Invalid database response');
 return raw.rows.map(row=>Object.fromEntries(raw.fields.map((f,i)=>[f.name,row[i]])));
}
const TASK_READ="SELECT task_id,done,updated_by,updated_at,version FROM public.travel_task_state ORDER BY updated_at DESC";
const TASK_WRITE="INSERT INTO public.travel_task_state (task_id,done,updated_by) VALUES ($1,$2::boolean,$3) ON CONFLICT (task_id) DO UPDATE SET done=EXCLUDED.done,updated_by=EXCLUDED.updated_by,updated_at=now(),version=public.travel_task_state.version+1 RETURNING task_id,done,updated_by,updated_at,version";
const TASK_HISTORY="INSERT INTO public.travel_task_history(task_id,done,updated_by) VALUES ($1,$2::boolean,$3)";
function statusRow(row){return {id:row.task_id,done:row.done===true||row.done==='t'||row.done==='true',by:row.updated_by,at:row.updated_at,version:Number(row.version||1)}}

function handle(req,res){
 const url=new URL(req.url,'https://trip.local'), route=url.pathname;
 if(route==='/healthz')return textResponse(res,200,{ok:true});
 if(route==='/api/session') {const user=readSession(req);return textResponse(res,200,{authenticated:!!user,email:user?.email||null,remember:!!user?.remember,expiresAt:user?.exp||null})}
 if(route==='/api/login'&&req.method==='POST'){
   if(!isValidOrigin(req))return textResponse(res,403,{error:'Origem não autorizada.'});
   const limiter=getLimiter(req);if(limiter.count>=LIMIT)return textResponse(res,429,{error:'Muitas tentativas. Tente novamente mais tarde.'});
   return content(req).then(raw=>{
     let body;try{body=JSON.parse(raw)}catch{return textResponse(res,400,{error:'Dados inválidos.'})}
     const email=String(body.email||'').trim().toLowerCase(),password=String(body.password||'');
     if(!email||password.length>300||!verify(email,password)){
       limiter.count++;return textResponse(res,401,{error:'E-mail ou senha incorretos.'})
     }
     attempts.delete(ipOf(req));
     const remember=body.remember!==false; // sessão longa apenas em aparelhos pessoais
     const duration=remember?30*24*3600:12*3600;
     const msg=Buffer.from(JSON.stringify({email,iat:Date.now(),exp:Date.now()+duration*1000,remember,nonce:crypto.randomBytes(10).toString('hex')})).toString('base64url');
     const cookie=COOKIE+'='+msg+'.'+sign(msg)+'; Max-Age='+duration+'; HttpOnly; Secure; SameSite=Strict; Path=/';
     return textResponse(res,200,{ok:true,email,remember,expiresAt:Date.now()+duration*1000}, {'Set-Cookie':cookie})
   }).catch(()=>{if(!res.headersSent)textResponse(res,400,{error:'Falha na requisição.'})})
 }
 if(route==='/api/logout'&&req.method==='POST'){
   if(!isValidOrigin(req))return textResponse(res,403,{error:'Origem não autorizada.'});
   return textResponse(res,200,{ok:true},{'Set-Cookie':COOKIE+'=; Max-Age=0; HttpOnly; Secure; SameSite=Strict; Path=/'})
 }
 if(route==='/api/private/daily-guide'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   const guide=dailyGuide();if(!guide)return textResponse(res,503,{error:'Guia diário ainda não configurado.'});
   const docs={...guide.docs,bagreturn:{title:'Bagagem despachada de Marcelo - volta',type:'Bagagem',driveId:'1MPJNlFroFjTdCcDUORrv81LyD8zNmooS'}};
   const days=guide.days.map(d=>{
     const raw=(d.docKeys||[]).map(k=>d.date>='2027-01-16'&&k==='bagm'?'bagreturn':k);
     // O guia gastronômico acompanha todos os dias; a seção refeições resume o planejamento vigente.
     const docKeys=[...new Set([...raw,'restaurant'])];
     const meals=Array.isArray(restaurantMealsByDay[d.date])?restaurantMealsByDay[d.date]:[];
     if(d.date==='2026-12-31'){
       const events=(d.events||[]).flatMap(evt=>{
         if(evt.at==='19:00+')return [{...evt,at:'19:00',detail:'Abertura oficial dos acessos. Após a ceia da Rue Cler, preferir acesso sul pela Avenue Montaigne ou Franklin D. Roosevelt se autorizado; verificar os pontos verdes do mapa oficial.'}];
         if(evt.at==='00:00')return [
           {at:'23:50',title:'Projeções no Arco do Triunfo',detail:'Espetáculo oficial Paris infini (mapping).'},
           {...evt,detail:'Fogos e contagem regressiva a partir de meia-noite. Duração anunciada: dez minutos.'},
           {at:'00:10',title:'Fim previsto do show',detail:'Aguarde a dispersão com segurança e consulte o metrô da madrugada antes de retornar a Saint-Mandé.'}
         ];
         return [evt];
       });
       const transport=d.transport+' Réveillon: transporte gratuito de 31/12 às 17h a 01/01 às 12h, exceto zonas aeroportuárias. A linha 1 tem serviço noturno em estações selecionadas, mas Saint-Mandé não consta entre elas; verificar Château de Vincennes ou Nation para o retorno.';
       return {...d,events,docKeys,meals,transport,notice:'Réveillon: entrada gratuita a partir das 19h, acesso pela Concorde/Montaigne/Matignon/Franklin D. Roosevelt. Haverá revistas, bloqueios e estações temporariamente fechadas; veja abaixo a seção com informações oficiais.',officialNewYear};
     }
     return {...d,docKeys,meals};
   });
   return textResponse(res,200,{days,tasks:expandedTripTasks(guide),docs,globalDocs:guide.globalDocs||[],updated:guide.updated||'26/12/2026',timezone:'Europe/Paris'})
 }
 if(route==='/api/private/task-state'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   return neonQuery(TASK_READ).then(rows=>textResponse(res,200,{states:rows.map(statusRow),synced:true})).catch(e=>{
     console.error('Task read failed:',e.message);
     return textResponse(res,503,{error:'Não foi possível consultar os ticks compartilhados. Tente novamente; nenhum estado foi alterado.'})
   })
 }
 if(route==='/api/private/task-state'&&req.method==='POST'){
   const user=requireAuth(req,res);if(!user)return;
   if(!isValidOrigin(req))return textResponse(res,403,{error:'Origem não autorizada.'});
   const guide=dailyGuide();if(!guide)return textResponse(res,503,{error:'Lista de tarefas indisponível.'});
   return content(req).then(async raw=>{
     let body;try{body=JSON.parse(raw)}catch{return textResponse(res,400,{error:'Dados inválidos.'})}
     const id=String(body.id||'');
     if(typeof body.done!=='boolean'||!expandedTripTasks(guide).some(x=>x.id===id))return textResponse(res,400,{error:'Tarefa inválida.'});
     const rows=await neonQuery(TASK_WRITE,[id,body.done,user.email]);
     if(!rows.length)throw Error('No row returned after saving');
     neonQuery(TASK_HISTORY,[id,body.done,user.email]).catch(e=>console.error('Task history error:',e.message));
     return textResponse(res,200,{saved:true,state:statusRow(rows[0])});
   }).catch(e=>{
     console.error('Task write failed:',e.message);
     if(!res.headersSent)return textResponse(res,503,{error:'Não foi possível salvar o tick. Tente novamente.'})
   })
 }
 if(route==='/api/private/itinerary'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   return textResponse(res,200,{text:process.env.TRIP_ITINERARY_TEXT||'',source:'Roteiro oficial no Google Docs, atualização manual no site.',lastSync:process.env.TRIP_SYNC_DATE||'Não informada'})
 }
 if(route==='/api/private/checklist'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   return textResponse(res,200,{text:process.env.TRIP_CHECKLIST_TEXT||'',source:'Checklist do Google Drive, edição manual.'})
 }
 if(route==='/api/private/boarding.pdf'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   const parts=[];for(let i=0;i<40;i++){const x=process.env['BOARDING_PDF_B64_'+i];if(!x)break;parts.push(x)}
   if(!parts.length)return textResponse(res,404,{error:'PDF ainda não importado.'});
   const pdf=Buffer.from(parts.join(''),'base64');
   if(pdf.subarray(0,4).toString()!=='%PDF')return textResponse(res,500,{error:'PDF inválido.'});
   return send(res,200,pdf,'application/pdf',{'Content-Disposition':'inline; filename="MSC-Euribia-embarque.pdf"'});
 }
 if(route==='/api/private/documents'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   const documents=envDocs();const travelPdf=process.env.TRIP_TRANSPORT_PDF_ID;
   if(travelPdf&&!documents.some(d=>d.driveId===travelPdf))documents.unshift({title:'Guia de Transportes Europa 2026-2027 - atualizado',category:'Transportes',driveId:travelPdf,text:'Planos A, B e C para Paris; metrô, ônibus e RER; Marselha e conexão MSC; Barcelona; Nice, Mônaco, Èze e Villefranche; táxi para CDG; compras confirmadas e fontes oficiais.',note:'Documento atualizado em 25/12/2026. Também disponível na aba Transportes.'});
   const extraOfflineDocs=[
     {id:process.env.TRIP_ROUTE_PDF_ID,title:'Roteiro completo - PDF atualizado',category:'Roteiros',note:'Cópia para consulta offline da versão oficial de 22/12/2026.'},
     {id:process.env.TRIP_RESTAURANTS_PDF_ID,title:'Restaurantes - À mesa pela Europa',category:'Restaurantes',note:'Guia ilustrado para consultar antes de escolher as refeições.'},
     {id:process.env.TRIP_CHECKLIST_PDF_ID,title:'Checklist - PDF para consulta offline',category:'Organização',note:'Acompanhe o checklist oficial; esta versão em PDF não sincroniza mudanças posteriores.'}
   ];
   for(const file of extraOfflineDocs){if(file.id&&!documents.some(d=>d.driveId===file.id))documents.unshift({title:file.title,category:file.category,driveId:file.id,text:'',note:file.note});}
   return textResponse(res,200,{documents})
 }
 if(route==='/api/private/alerts'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   return textResponse(res,200,{alerts:envAlerts()})
 }
 if(route==='/api/private/transport'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   try{
     const obj=JSON.parse(process.env.TRIP_TRANSPORT_JSON||'{}');
     if(!obj||!Array.isArray(obj.sections))return textResponse(res,200,{sections:[],highlights:[],pdfId:null});
     const sections=obj.sections.map(section=>{
       if(section.id==='marseille'){
         const plans=(section.plans||[]).map((plan,i)=>i===1?{
           ...plan,title:'Plano B - desembarque posterior ao horário das 11h57',
           price:'Sem nova passagem: ambos possuem 1 VOYAGE ZOU! de 10/01, válido em qualquer TER ZOU! do mesmo dia e percurso.',
           steps:[
             'O navio chega às 09h e o desembarque pode demorar 2 a 4 horas. Consultar os horários TER/ZOU! para o dia, inclusive o último serviço.',
             'A SNCF confirma que o horário de 11h57 é indicativo. Se perderem esse trem, usar um TER ZOU! posterior em 10/01, no mesmo sentido Marseille → Nice.',
             'Não é válido no dia seguinte nem em TGV. Self-assist é opcional para quem quer chegar mais cedo.']
         }:i===0?{...plan,steps:[
            '03/01: táxi do hotel ao terminal MSC. Check-in confirmado das 14h às 15h.',
            '10/01: desembarcar conforme liberação da MSC; táxi até Saint-Charles. Se conseguirem sair cedo, aproveitar o TER das 11h57; se não, tomar outro TER ZOU! do dia.',
            'Checar o horário do último trem do dia. Não há necessidade de trocar o bilhete por causa do horário.']} :plan);
         return {...section,caution:'Bilhetes de ambos são 1 VOYAGE ZOU! para 10/01, no sentido Marseille → Nice. Podem usar qualquer TER ZOU! dessa data; o horário de 11h57 é apenas indicativo. O cuidado é consultar os trens posteriores e o último serviço do dia.',plans};
       }
       if(section.id==='trains'){
         const plans=(section.plans||[]).map((p,i)=>i===1?{...p,
           price:'Marseille → Nice em 10/01; horário 11h57 indicativo; € 85 para dois, já pago',
           steps:['Ambos têm bilhetes 1 VOYAGE ZOU!, válidos para qualquer TER ZOU! de 10/01 no mesmo percurso e sentido.','Se o desembarque da MSC demorar, pegar um TER posterior sem pagar novamente. Conferir o último trem.']
         }:p);
         return {...section,caution:'Os três trechos estão pagos. Para 10/01, 11h57 é horário de referência, não um embarque obrigatório. O bilhete 1 VOYAGE ZOU! é válido em outro TER ZOU! do mesmo dia e percurso.',plans};
       }
       if(section.id==='benefits'){
         const plans=(section.plans||[]).map(p=>({...p,title:'C6 Carbon Mastercard Black - benefícios conferidos',steps:['Os viajantes confirmaram em 25/12 que os benefícios e regras do cartão já foram verificados.','Apresentar cartões, QR Codes e demais documentos exigidos para os benefícios identificados, conforme cada regra.','Seguro MTA 120 para ambos com cruzeiro e Tunísia cobertos, segundo confirmação dos viajantes. Não comprar cobertura duplicada.']}));
         return {...section,caution:'Benefícios do cartão e cobertura do seguro já foram conferidos pelos viajantes em 25/12. As regras específicas de cada prestador continuam aplicáveis.',plans};
       }
       if(section.id==='paris-return'){
         const plans=(section.plans||[]).map(p=>p.title.includes('táxi')?{...p,steps:(p.steps||[]).map(x=>x.includes('Mastercard')||x.includes('concierge')?'Benefícios Mastercard já conferidos em 25/12. Comparar preço do táxi oficial e reservar com antecedência.':x)}:p);
         return {...section,plans};
       }
       return section;
     });
     return textResponse(res,200,{...obj,sections,pdfId:process.env.TRIP_TRANSPORT_PDF_ID||null});
   }catch(e){return textResponse(res,503,{error:'Guia de transporte temporariamente indisponível.'})}
 }
 if(route==='/api/private/summary'&&req.method==='GET'){
   if(!requireAuth(req,res))return;
   return textResponse(res,200,{travellers:'Dois adultos',trip:'28/12/2026 a 17/01/2027',cruise:'MSC Euribia, 03–10/01/2027',board:'03/01: check-in 14h–15h; saída 18h',port:'Marseille Provence Cruise Terminal, Môle Léon Gourret, Porte 4',train:'10/01: trem Marseille Saint-Charles → Nice às 11h57 (plano de contingência necessário)',hotel:'Informações específicas apenas no roteiro autenticado.'})
 }
 if(req.method!=='GET'&&req.method!=='HEAD')return textResponse(res,405,{error:'Método não permitido.'});
 const target=FILES[route];if(!target)return textResponse(res,404,{error:'Não encontrado.'});
 const full=path.join(ROOT,target);
 fs.readFile(full,(e,b)=>{if(e)return textResponse(res,404,{error:'Não encontrado.'});send(res,200,b,TYPES[path.extname(full)]||'application/octet-stream',{'Cache-Control':['index.html','offline.js','private.js','daily.js','sw.js'].includes(target)?'no-store':'public, max-age=3600'})});
}
if(!sessionSecret||USERS.length!==2)console.error('Authentication not configured; private areas remain inaccessible.');
const server=http.createServer((req,res)=>{try{handle(req,res)}catch(e){textResponse(res,500,{error:'Erro interno.'})}});
server.listen(PORT,'0.0.0.0',()=>console.log('Trip guide listening on '+PORT));
if(NEON_DB){neonQuery("SELECT COUNT(*)::int AS count FROM public.travel_task_state").then(rows=>console.log('Shared trip task DB reachable; rows:',rows[0]?.count)).catch(e=>console.error('Shared trip task DB connectivity error:',e.message))}

