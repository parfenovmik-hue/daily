import {compareProjects,taskScheduleDate,taskCounts,groupDayPlan,readableText,searchContents,ACCENTS} from './ui-view.js';
import {parseWishInput,wishMetadataPatch,wishDisplayTitle} from './wish-input.js';
import {VERSION,taskInProgress,taskFlag,flagPatch,dayKey,addDays,weekStart,dayView,goalProgress,rescheduleBlockTasks,taskTransferChanges,statistics,periodRange,effectiveProject,unpack,validRecord} from './model.js';
import {CloudSync,loadConnection,parseConnection,redeemCode,connectionKey} from './cloud.js';
import {DailyStore} from './store.js';
import {authClient,SupabaseCloud,passwordLogin,sendPasswordReset,updatePassword,consumeAuthRedirect,AUTH_STORAGE_KEY,fetchWishCard} from './supabase.js';
import {atomicStoreMutation,waitForStoreMutations} from './persistence.js';
import {icon} from './icons.js';
import {PageSlide} from './motion.js';
import {openPicker,mountDateCalendar} from './pickers.js';

const root=document.getElementById('daily');
if(root&&!root.dataset.started){root.dataset.started='yes';start().catch(error=>{root.innerHTML='<main class="signin"><h1>Daily</h1><p>Не удалось открыть локальное хранилище. Проверь, что браузеру разрешено сохранять данные.</p><button onclick="location.reload()">Попробовать снова</button></main>';console.error(error);});}
async function start(){
 let localMode=true;
 let account=localStorage.getItem('daily-local-account');if(!account){account='local_'+crypto.randomUUID();localStorage.setItem('daily-local-account',account);}
 const store=await new DailyStore(account).load();
 const prefKey='daily-preferences-'+account;
 let prefs={};try{prefs=JSON.parse(localStorage.getItem(prefKey)||'{}');}catch{}
 let cloudConfig=loadConnection(account),cloud=prefs.syncProvider==='supabase'?new SupabaseCloud(prefs.cloudUserId):cloudConfig?new CloudSync(cloudConfig):null;
 if(cloud)localMode=false;let pendingCloud=null,pairCode='',authPendingEmail='';
 const ui={screen:'day',followToday:true,offlineReady:false,day:dayKey(),week:weekStart(dayKey()),month:dayKey().slice(0,7),projectId:'',goalId:'',period:'week',reportDay:dayKey(),shoppingCategory:prefs.shoppingCategory||'home',showWishDone:false,searchQuery:'',searchScope:'all',searchLimit:50,infoEditing:false,sheet:null,undo:store.undo,actionId:'',selected:new Set(),sync:navigator.onLine?'connecting':'offline',syncError:'',toast:null,history:[],lastSwipe:0,animating:false};
 // Remember opened blocks in the day view until the app reloads.
 const expandedDayBlocks=new Set();
 const dayBlockKey=id=>ui.day+'/'+id;
 let actionTrigger=null,pendingSheetFocus=null;
 let syncing=false,syncTimer,retryTimer,retry=3000,toastTimer,shakeEnabled=false,lastShake=0,shakePeaks=0,lastPeak=0,lastAccel=null;
 const $=(q,el=root)=>el.querySelector(q);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const attrs=s=>esc(s);
 let renderData=null;
 const all=()=>renderData?.entities||store.entities();
 const list=kind=>renderData?.byKind.get(kind)||store.entities(kind).sort(kind==='project'?compareProjects:(a,b)=>(a.order??a.createdAt??0)-(b.order??b.createdAt??0));
 const get=id=>{const e=store.get(id);return e&&!e.deleted?e:null;};
 const money=(n,c='RUB')=>{try{return new Intl.NumberFormat('ru-RU',{style:'currency',currency:c||'RUB',minimumFractionDigits:0,maximumFractionDigits:2}).format(n);}catch{return new Intl.NumberFormat('ru-RU').format(n)+' '+c;}};
 const parseNumber=v=>Math.max(0,Number(String(v||'').replace(/\s/g,'').replace(',','.'))||0);
 const dateFull=s=>new Date(s+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
 const dateCounts=()=>renderData?.counts||taskCounts(all());
 const dateOf=t=>taskScheduleDate(t,{get});
 const compactDate=date=>date?date.slice(8,10)+'.'+date.slice(5,7):'';
 const dateLong=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString('ru-RU',{day:'numeric',month:'long',weekday:'long'});};
 const dateShort=s=>s===dayKey()?'сегодня':s===addDays(dayKey(),1)?'завтра':s===addDays(dayKey(),-1)?'вчера':new Date(s+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
 const dayTitle=()=>ui.day===dayKey()?'Сегодня':ui.day===addDays(dayKey(),1)?'Завтра':ui.day===addDays(dayKey(),-1)?'Вчера':new Date(ui.day+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
 const plural=(n,forms)=>forms[n%10===1&&n%100!==11?0:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?1:2];
 const button=(action,text,extra='')=>`<button type="button" data-action="${action}" ${extra}>${text}</button>`;
 const projectOf=t=>get(t.projectId||get(t.goalId)?.projectId);
 const colors={graphite:'#7d8592',petrol:'#3a7771',wine:'#7d8592',blue:'#54719c',lime:'#a6be46'};
 function projectMark(p){return `<span class="project-dot" style="background:${colors[p.color]||colors.graphite}"></span>`;}
 function projectChip(t){const p=projectOf(t);return p?button('project',projectMark(p)+`<span>${esc(Array.from(p.title).slice(0,12).join(''))}${Array.from(p.title).length>12?'…':''}</span>`,`class="project-tag" data-id="${p.id}" aria-label="Проект ${attrs(p.title)}"`):'';}

 function syncLabel(){if(localMode)return `${icon('check',13)} На устройстве`;const n=Object.keys(store.dirty).length;return !navigator.onLine?`${icon('offline',13)} Без сети${n?' · '+n:''}`:ui.sync==='syncing'?`${icon('sync',13)} Синхронизация…`:ui.sync==='error'?`${icon('sync',13)} ${n?'Ждут отправки · '+n:'Повторить'}`:n?`${icon('sync',13)} На устройстве · ${n}`:`${icon('check',13)} Синхронизировано`;}
 function updateSync(){const el=$('#sync');if(el){el.innerHTML=syncLabel();el.classList.toggle('error',ui.sync==='error');el.setAttribute('aria-label','Синхронизация: '+el.textContent.trim());}const box=$('#connection-status');if(box)box.innerHTML=connectionStatus();}
 function connectionStatus(){if(localMode||ui.screen==='day'||(!ui.syncError&&navigator.onLine))return'';return `<div class="connection-notice" role="status">${icon(navigator.onLine?'sync':'offline',16)}<span>${navigator.onLine?'Изменения ждут отправки.':'Без сети. Изменения остаются на устройстве.'}</span>${button('sync-now','Повторить')}</div>`;}
 function applyAccent(){root.style.setProperty('--color-accent',ACCENTS.some(a=>a.value===prefs.accent)?prefs.accent:'#3a7771');}
 function contextRows(items,options={}){let last;return items.map(t=>{const d=options.actualDate?t.completedDate:dateOf(t),label=d?dateLong(d):'Без даты';const heading=d===last?'':`<h3 class="task-date-context">${esc(label)}</h3>`;last=d;return heading+taskRow(t,{...options,context:false});}).join('');}
 function emptyState(title,text,action,label){return `<div class="empty"><strong>${esc(title)}</strong><p>${esc(text)}</p>${action?button(action,label,'class="primary empty-action"'):''}</div>`;}
 function addLabel(){return ui.screen==='projects'?'Новый проект':ui.screen==='wishes'?'Добавить в Вишлист':ui.screen==='shopping'?'Добавить покупки':ui.screen==='goal'?'Добавить задачу в блок':ui.screen==='project'?'Добавить задачу в проект':'Новая задача';}
 function infoHTML(){const p=get(ui.projectId);if(!p)return emptyState('Проект недоступен','Вернись к списку проектов.','projects','Проекты');return `<div class="context-bar">${button('back',icon('left',20)+'Назад','class="back"')}${button(ui.infoEditing?'info-cancel':'info-edit',icon(ui.infoEditing?'close':'edit',17)+(ui.infoEditing?'К чтению':'Изменить'),'class="context-edit"')}</div>${ui.infoEditing?`<form id="project-info-form" autocomplete="off"><label class="field">Информация проекта<textarea class="info-editor" name="info" aria-label="Информация проекта" placeholder="Описание, ссылки и важные пометки">${esc(p.info||'')}</textarea></label><div id="info-error" class="sheet-error" role="alert"></div><button class="primary" type="submit">Сохранить информацию</button></form>`:`<article class="project-material"><h2>${esc(p.title)}</h2>${p.info?`<div class="material-text">${readableText(p.info)}</div>`:emptyState('Материалов пока нет','Здесь можно сохранить описание, ссылки и пометки.','info-edit','Добавить информацию')}</article>`}`;}
 function installBody(){const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone;if(installed)return '<p class="transfer-title">Daily уже установлен</p><p class="quiet">Открывай приложение привычной иконкой. Обновление применяется после сохранения и закрытия открытых редакторов.</p>';const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;return `<p class="transfer-title">${apple?'На iPhone и iPad':'На телефон или компьютер'}</p><p class="quiet">${apple?'Открой Daily в Safari. Нажми «Поделиться», затем «На экран Домой».':'В Chrome или Edge открой меню браузера и выбери установку приложения. На Mac в Safari используй «Добавить в Dock», если этот пункт доступен.'}</p><p class="quiet">После первого запуска с сетью проверь открытие без интернета. Способ установки зависит от браузера.</p>`;}
 function openWishReader(id,origin){
  if(get(id)?.kind!=='wish')return;
  sheet('Желание',wishReaderBody,{id,kind:'wish-reader'});
  ui.sheet.readerOrigin=origin||{focus:ui.sheet.returnFocus,scroll:{left:scrollX,top:scrollY}};
 }
 function wishReaderBody(s){const w=get(s.id);if(w?.kind!=='wish')return '<p class="empty">Запись больше недоступна.</p>';return `<article class="reader-content" tabindex="0" aria-label="Полный текст записи"><h2>${esc(wishDisplayTitle(w))}</h2>${w.image?`<img class="wish-detail-image" src="${attrs(w.image)}" alt="${attrs(w.productTitle||w.title)}" referrerpolicy="no-referrer">`:''}${w.productTitle&&w.productTitle!==w.title?`<p class="product-name">${esc(w.productTitle)}</p>`:''}${w.notes?`<div class="material-text">${readableText(w.notes)}</div>`:''}${wishPrice(w)}${w.url?`<a class="merchant-link" href="${attrs(w.url)}" target="_blank" rel="noopener noreferrer">Открыть магазин ${icon('right',16)}</a>`:''}</article><div class="reader-actions wish-reader-actions">${button('wish-reader-edit','Редактировать',`class="primary reader-complete" data-id="${w.id}"`)}${w.url?button('wish-enrich',w.status==='loading'?'Получаем данные…':'Обновить по ссылке',`class="secondary" data-id="${w.id}" ${w.status==='loading'?'disabled':''}`):''}${button('wish-toggle',icon(w.done?'checked':'select',22),`class="icon-action" data-id="${w.id}" aria-label="${w.done?'Вернуть в список':'Отметить готовым'}"`)}</div>`;}
 function wishPrice(w){if(!w.price&&!w.extra)return'';return `<div class="price">${w.price?esc(money(w.price,w.currency)):''}${w.extra?`<small>+ ${w.estimated?'≈':''}${esc(money(w.extra,w.currency))}</small>`:''}</div>${w.price&&w.extra?`<p class="price-total">Всего ${w.estimated?'≈':''}${esc(money(w.price+w.extra,w.currency))}</p>`:''}`;}
 function openWishShare(id){const w=get(id);if(w?.kind!=='wish')return;const origin=ui.sheet?.readerOrigin;sheet('Карточка для близких',`<form id="wish-share-form"><p class="transfer-title">${esc(w.title||w.productTitle)}</p><p class="quiet">Выбери, что включить в картинку. Поделиться можно будет через системное меню или сохранить PNG.</p><label class="check-field"><input type="checkbox" name="notes" checked>Включить личные пометки</label><label class="check-field"><input type="checkbox" name="price" checked>Включить цену</label><div class="sheet-error" id="share-error" role="alert"></div><button class="primary" type="submit" name="mode" value="${navigator.canShare?'share':'download'}">${navigator.canShare?'Поделиться':'Сохранить PNG'}</button>${navigator.canShare?'<button class="secondary section" type="submit" name="mode" value="download">Сохранить PNG</button>':''}</form>`,{id,kind:'wish-share'});ui.sheet.returnWish={id,origin};}
 async function shareWish(id,options){const w=get(id);if(!w)return;const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)throw Error('Не удалось создать картинку');canvas.width=840;const lines=[];const wrap=(text,size,weight='400')=>{ctx.font=`${weight} ${size}px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif`;for(const para of String(text||'').split('\n')){let line='';for(let word of para.split(/\s+/)){while(ctx.measureText(word).width>696){if(line){lines.push({text:line,size,weight});line='';}let part='';for(const char of word){if(ctx.measureText(part+char).width>696)break;part+=char;}lines.push({text:part,size,weight});word=word.slice(part.length);}if(ctx.measureText(line+' '+word).width>696&&line){lines.push({text:line,size,weight});line=word;}else line+=(line?' ':'')+word;}lines.push({text:line,size,weight});}};wrap(w.title||w.productTitle||'Вишлист',34,'600');if(options.notes&&w.notes){lines.push({text:'',size:16});wrap(w.notes,26);}if(options.price&&(w.price||w.extra)){lines.push({text:'',size:16});wrap(money((w.price||0)+(w.extra||0),w.currency)+(w.estimated&&w.extra?' · примерно':''),27,'600');}if(w.url){lines.push({text:'',size:12});wrap(new URL(w.url).hostname,22);}const height=lines.reduce((a,l)=>a+l.size*1.5,0)+200;canvas.height=Math.max(420,Math.ceil(height));ctx.fillStyle='#f3f5f4';ctx.fillRect(0,0,840,canvas.height);ctx.fillStyle='#3a7771';ctx.fillRect(64,56,56,5);let y=110;for(const l of lines){ctx.fillStyle=l.size===22?'#5d6b70':'#252d30';ctx.font=`${l.weight||'400'} ${l.size}px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif`;ctx.fillText(l.text,64,y);y+=l.size*1.5;}ctx.fillStyle='#5d6b70';ctx.font='20px -apple-system,sans-serif';ctx.fillText('Daily · Вишлист',64,canvas.height-45);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Не удалось сохранить картинку');const file=new File([blob],'daily-wishlist.png',{type:'image/png'});if(!options.download&&navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file]});return;}catch(error){if(error.name==='AbortError')return;}}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('Карточка сохранена как PNG');}
 function savePrefs(){try{localStorage.setItem(prefKey,JSON.stringify(prefs));return true;}catch{return false;}}
 function notify(text,undo=false){ui.toast={text,undo};clearTimeout(toastTimer);drawToast();toastTimer=setTimeout(()=>{ui.toast=null;drawToast();},undo?4000:2800);}
 function drawToast(){const box=$('#toast-root');if(box)box.innerHTML=ui.toast?`<div class="toast" role="status"><span>${esc(ui.toast.text)}</span>${ui.toast.undo?button('undo','Отменить'):''}</div>`:'';}
 const draftFormIds=new Set(['entry-form','project-form','shopping-edit','shopping-add','wish-quick','wish-form','day-focus-form','project-info-form']);
 const draftFields=['type','title','date','time','projectId','goalId','important','flag','steps','pendingStep','editingStep'];
 function draftKey(form){if(!form||!draftFormIds.has(form.id))return '';if(form.dataset.draftKey)return form.dataset.draftKey;if(form.id==='entry-form')return 'entry:'+(ui.sheet?.id||'new:'+(ui.sheet?.draft?.type||'task'));if(form.id==='shopping-add')return 'shopping-add:'+ui.shoppingCategory;if(form.id==='day-focus-form')return 'day-focus:'+ui.day;if(form.id==='project-info-form')return 'info:'+ui.projectId;return form.id+':'+(ui.sheet?.id||'new');}
 function plainFormValues(form){const out={};for(const [name,value]of new FormData(form))if(typeof value==='string')out[name]=value;for(const el of form.querySelectorAll('input[type=checkbox]'))if(el.name)out[el.name]=el.checked;return out;}
 function formDraftData(form){let data=plainFormValues(form);if(form.id==='entry-form'){data={...ui.sheet.draft,...data};data.steps||=[];data.pendingStep||='';data.editingStep=Number.isInteger(data.editingStep)?data.editingStep:null;data=Object.fromEntries(draftFields.filter(k=>data[k]!==undefined).map(k=>[k,structuredClone(data[k])]));}return data;}
 function captureFormDraft(form){const key=draftKey(form);if(key)form.dataset.draftKey=key;if(!key||form.dataset.draftClean==='true'||(form.closest('.sheet')&&ui.sheet?.skipDraftCapture))return;const data=formDraftData(form);if(form.id==='entry-form')ui.sheet.draft={...ui.sheet.draft,...data};prefs.uiDrafts||={};if(JSON.stringify(data)===form.dataset.initialDraft){if(prefs.uiDrafts[key]){delete prefs.uiDrafts[key];savePrefs();}return;}prefs.uiDrafts[key]={data,at:Date.now()};const keys=Object.keys(prefs.uiDrafts).sort((a,b)=>prefs.uiDrafts[a].at-prefs.uiDrafts[b].at);while(keys.length>32)delete prefs.uiDrafts[keys.shift()];ui.draftStorageError=!savePrefs();if(ui.draftStorageError&&!form.querySelector('.draft-warning')){const warn=document.createElement('p');warn.className='draft-warning';warn.setAttribute('role','alert');warn.textContent='Черновик не удалось сохранить. Не закрывай приложение, пока не сохранится сама запись.';form.prepend(warn);}else if(!ui.draftStorageError)form.querySelector('.draft-warning')?.remove();}
 function captureOpenDrafts(){for(const form of root.querySelectorAll('form'))captureFormDraft(form);}
 function restoreFormDraft(form){const key=draftKey(form);if(key){form.dataset.draftKey=key;const baseline=formDraftData(form);if(form.id==='entry-form'&&!ui.sheet?.id){baseline.title='';baseline.steps=[];baseline.pendingStep='';baseline.editingStep=null;}form.dataset.initialDraft=JSON.stringify(baseline);}const saved=prefs.uiDrafts?.[key]?.data;if(!saved)return;form.dataset.restoredDraft='true';for(const [name,value]of Object.entries(saved)){const field=form.elements.namedItem(name);if(!field||!('value'in field))continue;if(field.type==='checkbox')field.checked=!!value;else field.value=String(value??'');}if(form.id==='entry-form'){ui.sheet.draft={...ui.sheet.draft,...saved};updateEntry();const toggle=form.querySelector('[data-action=entry-important]');if(toggle){toggle.setAttribute('aria-pressed',String(!!ui.sheet.draft.important));toggle.innerHTML=icon('flagmark',15)+'<span>Важно</span>';}if(ui.sheet.draft.type==='goal'&&$('#block-steps'))refreshSteps();}}
 function clearFormDraft(form){if(form)form.dataset.draftClean='true';const key=draftKey(form);if(key&&prefs.uiDrafts){delete prefs.uiDrafts[key];savePrefs();}if(form?.closest('.sheet')&&ui.sheet)ui.sheet.skipDraftCapture=true;}
 function clearRecordDrafts(ids){if(!prefs.uiDrafts||!ids.length)return;const removed=new Set(ids);for(const key of Object.keys(prefs.uiDrafts)){const i=key.indexOf(':');if(removed.has(key.slice(i+1)))delete prefs.uiDrafts[key];}savePrefs();}
 function decorateDraftNotices(){for(const form of root.querySelectorAll('[data-restored-draft=true]')){if(form.querySelector('.draft-notice'))continue;const saved=prefs.uiDrafts?.[draftKey(form)]?.data;if(!saved)continue;const meaningful=String(saved.title||saved.text||saved.info||saved.pendingStep||'').trim()||saved.steps?.length;if(!meaningful)continue;const notice=document.createElement('div');notice.className='draft-notice';notice.innerHTML='<span>Восстановлен черновик</span>'+button('draft-discard','Сбросить');form.prepend(notice);}}
 function storageErrorHTML(){return ui.storageError?`<div class="storage-error" role="alert"><p>${esc(ui.storageError)}</p>${button('retry-save','Повторить сохранение')}${button('backup','Скачать резервную копию')}</div>`:'';}
 function drawStorageError(){const box=$('#storage-error-root');if(box)box.innerHTML=storageErrorHTML();}
 function clearStorageFailure(){ui.storageError='';ui.failedMutation=null;drawStorageError();}
 function storageFailure(error,retry){ui.storageError='Не удалось сохранить на устройстве. Изменения не применены. Повтори сохранение; введённый текст остаётся в форме.';const form=$('.sheet form')||$('#project-info-form')||$('#shopping-add');ui.failedMutation={...retry,formKey:draftKey(form)};const box=form?.querySelector('.sheet-error');if(box)box.textContent='Не удалось сохранить. Введённые данные остаются в форме.';if(form){form.dataset.saveError='true';const submit=form.querySelector('[type=submit]');if(submit)submit.textContent='Повторить сохранение';}for(const input of root.querySelectorAll('[data-check],[data-shop-check]')){const item=get(input.dataset.check||input.dataset.shopCheck);if(item)input.checked=!!item.done;}if(!$('.sheet form')&&!$('#project-info-form')&&!$('#shopping-add'))render();drawStorageError();updateSync();}
 async function retryFailedSave(){const form=$('.sheet form')||$('#project-info-form')||($('#shopping-add')?.elements.title.value.trim()?$('#shopping-add'):null),retry=ui.failedMutation;if(form&&(!retry?.formKey||draftKey(form)===retry.formKey)){form.requestSubmit();return;}if(retry?.formKey){notify('Открой исходную форму: её черновик сохранён.');return;}if(!retry)return;if(retry.kind==='undo')return undo();return perform(retry.changes,retry.label);}
 function fieldError(form,field,message,boxId){const input=form?.elements.namedItem(field),box=document.getElementById(boxId);if(box){box.textContent=message;if(input){input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',boxId);input.focus({preventScroll:false});}}}
 const pendingRecordIds=new Set(),pendingControls=new WeakMap();
 function markRecordsPending(ids,value){for(const id of ids){if(value)pendingRecordIds.add(id);else pendingRecordIds.delete(id);}for(const row of root.querySelectorAll('[data-row]'))if(ids.includes(row.dataset.row)){if(value)row.setAttribute('aria-busy','true');else row.removeAttribute('aria-busy');}for(const el of root.querySelectorAll('[data-check],[data-shop-check],[data-action=task-toggle],[data-action=task-progress],[data-action=wish-toggle],[data-action=delete]')){if(!ids.includes(el.dataset.check||el.dataset.shopCheck||el.dataset.id))continue;if(value){pendingControls.set(el,el.disabled);el.disabled=true;}else if(pendingControls.has(el)){el.disabled=pendingControls.get(el);pendingControls.delete(el);}}}
 function fieldDefault(value){return typeof value==='boolean'?false:typeof value==='number'?0:'';}
 async function perform(changes,label='Сохранено'){
  captureOpenDrafts();const requested=structuredClone(changes),ids=[...new Set(requested.map(c=>c.id))];if(ids.some(id=>pendingRecordIds.has(id))){notify('Изменение ещё сохраняется');return false;}markRecordsPending(ids,true);
  try{await atomicStoreMutation(store,()=>{const before=[];for(const c of requested){const old=store.get(c.id);if(old)before.push({id:c.id,kind:old.kind,patch:Object.fromEntries(Object.entries(c.patch).map(([key,value])=>[key,old[key]??fieldDefault(value)]))});else before.push({id:c.id,kind:c.kind,patch:{deleted:true}});store.patch(c.id,c.kind,c.patch);}store.undo.push({before,label,at:Date.now()});if(store.undo.length>20)store.undo.shift();});}
  catch(error){storageFailure(error,{kind:'perform',changes:requested,label});return false;}finally{markRecordsPending(ids,false);}
  clearStorageFailure();render();notify(label,true);scheduleSync();return true;
 }
 async function create(kind,values,label){const id=kind+'_'+crypto.randomUUID();return await perform([{id,kind,patch:{createdAt:Date.now(),deleted:false,...values}}],label)?id:null;}
 async function undo(){
  await waitForStoreMutations(store);store.trimUndo();if(!store.undo.length)return false;captureOpenDrafts();
  try{await atomicStoreMutation(store,()=>{store.trimUndo();const last=store.undo.pop();if(!last)throw Error('Нет действия для отмены');for(const c of last.before)store.patch(c.id,c.kind,c.patch);});}
  catch(error){storageFailure(error,{kind:'undo'});return false;}
  clearStorageFailure();closeSheet(false);render();notify('Действие отменено');scheduleSync();return true;
 }
 function scheduleSync(delay=800){clearTimeout(syncTimer);syncTimer=setTimeout(syncNow,delay);updateSync();}
 async function syncNow(){
  if(syncing)return;syncing=true;const activeCloud=cloud;
  try{
   await waitForStoreMutations(store);
   if(localMode){ui.sync='local';return;}if(!navigator.onLine){ui.sync='offline';return;}ui.sync='syncing';updateSync();const beforeRecords=JSON.stringify(store.records);
   do{
    await waitForStoreMutations(store);
    const ids=[];let size=0;for(const id of Object.keys(store.dirty)){const length=JSON.stringify(store.records[id]).length;if(ids.length&&(size+length>650000||ids.length>=100))break;ids.push(id);size+=length;}const sent=Object.fromEntries(ids.map(id=>[id,store.dirty[id]]));
    const data=await activeCloud.request('sync',ids.map(id=>store.records[id]));if(cloud!==activeCloud)return;if(prefs.cloudUserId&&data.user.id!==prefs.cloudUserId)throw Error('Аккаунт сервера не совпадает');if(!Array.isArray(data.records)||!Array.isArray(data.accepted))throw Error('Некорректный ответ');
    await atomicStoreMutation(store,()=>{store.merge(data.records);store.purge(data.purged||[]);for(const id of data.accepted)if(store.dirty[id]===sent[id])delete store.dirty[id];});clearRecordDrafts(data.purged||[]);
    if(!ids.length||!Object.keys(store.dirty).length)break;
   }while(true);
   ui.sync='ok';ui.syncError='';ui.authRequired=false;prefs.lastSync=Date.now();savePrefs();retry=3000;clearTimeout(retryTimer);
   if(!ui.sheet&&!isTyping()&&beforeRecords!==JSON.stringify(store.records))render();
  }catch(error){if(cloud!==activeCloud)return;ui.authRequired=error.code==='AUTH';ui.sync='error';ui.syncError=error.message||'Синхронизация недоступна';clearTimeout(retryTimer);if(error.code!=='AUTH')retryTimer=setTimeout(syncNow,retry);retry=Math.min(60000,retry*2);}
  finally{syncing=false;updateSync();}
 }
 function isTyping(){const a=document.activeElement;return !!a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);}
 function taskRow(t,{context=false,carried=false,actualDate=false,hideProject=false}={}){
  const selecting=ui.selected.size>0;const goal=get(t.goalId),early=ui.screen==='day'&&t.done&&t.completedDate&&t.completedDate<t.date&&ui.day===t.date;
  const schedule=early?'заранее':t.time||(carried?compactDate(dateOf(t)):'');
  const p=projectOf(t),project=p&&!hideProject&&!(ui.screen==='project'&&p.id===ui.projectId)&&!(ui.screen==='goal'&&p.id===get(ui.goalId)?.projectId)?projectChip(t):'',goalLink=goal&&!(ui.screen==='goal'&&goal.id===ui.goalId)?button('goal',icon('arrow',18),`class="goal-chip" data-id="${goal.id}" aria-label="Блок: ${attrs(goal.title)}"`):'';
  return `<div class="row task-row ${ui.selected.has(t.id)?'is-selected':''} ${t.done?'done':''} ${project?'has-project':''} ${goalLink?'has-goal':''}" data-row="${t.id}"><label class="check-hit"><input type="checkbox" data-${selecting?'select':'check'}="${t.id}" ${selecting&&t.done?'disabled':''} ${(selecting?ui.selected.has(t.id):t.done)?'checked':''} aria-label="${selecting?'Выбрать':t.done?'Вернуть':'Выполнить'}: ${attrs(t.title)}"></label>${taskFlag(t)?button('task-flag',icon(taskFlag(t),14),`class="important" data-id="${t.id}" aria-label="Снять важность: ${attrs(t.title)}"`):''}${!t.time&&!t.done?progressButton(t):button('task',esc(schedule),`class="task-schedule" data-id="${t.id}" aria-label="Открыть задачу${schedule?' · '+attrs(schedule):''}" tabindex="-1"`)}<button type="button" class="task-title" data-action="${selecting?'task-select':'task'}" data-id="${t.id}" aria-pressed="${ui.selected.has(t.id)}" aria-haspopup="dialog" aria-label="${attrs(t.title)}"><span class="task-preview">${project||goalLink?'<span class="task-text-reserve" aria-hidden="true"></span>':''}${esc(t.title)}</span></button><div class="task-meta"><div class="task-meta-top">${goalLink}</div><div class="task-project">${project}</div></div></div>${ui.actionId===t.id?`<div class="task-swipe-actions" role="group" aria-label="Действия с задачей">${button('important',icon('flagmark',18)+(t.important?'Снять важность':'Важно'),`data-id="${t.id}"`)}${button('task-select',icon('select',18)+'Выбрать',`data-id="${t.id}"`)}${button('swipe-close',icon('close',18),'aria-label="Закрыть действия"')}</div>`:''}`;
 }
 function progressButton(task,reader=false){
  const active=taskInProgress(task),label=active?'Снять отметку «В процессе»':'Отметить «В процессе»';
  return button('task-progress',icon(active?'work':'play',reader?16:15)+(reader?'<span>'+(active?'В процессе':'В работу')+'</span>':''),
   `class="${reader?'reader-work-state':'task-schedule task-progress'}" data-id="${task.id}" aria-pressed="${active}" aria-label="${attrs(label+': '+task.title)}" title="${attrs(label)}"`);
 }
 async function toggleTaskProgress(id){
  const task=get(id);
  if(task?.kind!=='task'||task.done||task.time)return false;
  const active=!taskInProgress(task);
  if(!await perform([{id,kind:'task',patch:{inProgress:active}}],active?'Задача в процессе':'Отметка «В процессе» снята'))return false;
  requestAnimationFrame(()=>{
   const target=$('.sheet [data-action=task-progress]')||root.querySelector(`[data-row="${id}"] [data-action=task-progress]`);
   target?.focus({preventScroll:true});
  });
  return true;
 }
 function taskReaderBody(s){const t=get(s.id);if(t?.kind!=='task')return '<p class="empty">Задача больше недоступна.</p>';const p=projectOf(t),g=get(t.goalId),date=dateOf(t),early=t.done&&t.completedDate&&t.date&&t.completedDate<t.date;return `<article class="reader-content" tabindex="0" aria-label="Полный текст и свойства задачи"><div class="reader-chips">${!t.time&&!t.done?progressButton(t,true):''}<span>${date?esc(dateLong(date)):'Без даты'}</span>${t.time?`<span>${esc(t.time)}</span>`:''}${taskFlag(t)?`<span>${icon(taskFlag(t),14)} Важное</span>`:''}${t.done?`<span>${early?'Сделано заранее':'Сделано'}${t.completedDate?' · '+esc(dateFull(t.completedDate)):''}</span>`:''}</div><p class="task-created">${createdLabel(t)}</p><div class="reader-text">${readableText(t.title)}</div>${p||g?`<dl class="reader-properties">${p?`<dt>Проект</dt><dd>${button('project',esc(p.title)+icon('right',16),`data-id="${p.id}"`)}</dd>`:''}${g?`<dt>Блок</dt><dd>${button('goal',esc(g.title)+icon('right',16),`data-id="${g.id}"`)}</dd>`:''}</dl>`:''}</article><div class="reader-actions task-reader-actions">${button('reader-edit','Редактировать',`class="primary" data-id="${s.id}"`)}<div class="task-secondary-actions"><div class="reader-context-actions">${button('reader-move',icon('calendar',19)+'Перенести',`class="reader-move" data-id="${s.id}"`)}${button('task-select','Выбрать',`class="reader-move" data-id="${s.id}"`)}</div>${taskIconActions(t)}</div></div>`;}
 function createdLabel(task){
  return task.createdAt?'Добавлено '+new Date(task.createdAt).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}):'Дата добавления неизвестна';
 }
 function taskIconActions(task){
  return `<div class="task-icon-actions">${button('delete',icon('trash',20),`class="icon-action" data-id="${task.id}" aria-label="Удалить задачу" title="Удалить задачу"`)}${button('task-toggle',icon(task.done?'checked':'select',22),`class="icon-action" data-id="${task.id}" aria-label="${task.done?'Вернуть в работу':'Отметить выполненной'}" title="${task.done?'Вернуть в работу':'Отметить выполненной'}"`)}</div>`;
 }
 function selectedTasks(){return [...ui.selected].map(get).filter(t=>t?.kind==='task'&&!t.done);}
 function toggleSelection(id){
  if(get(id)?.kind!=='task'||get(id).done)return;
  if(ui.selected.has(id))ui.selected.delete(id);else ui.selected.add(id);
  ui.actionId='';render();
 }
 function selectionHTML(){
  if(!ui.selected.size)return '';
  return `<div class="selection-toolbar" role="region" aria-label="Выбранные задачи"><span>Выбрано · ${ui.selected.size}</span>${button('selection-move',icon('calendar',18)+'Перенести')}${button('selection-all','Все на экране')}${button('selection-cancel',icon('close',20),'aria-label="Отменить выбор"')}</div>`;
 }
 function dayFocus(date=ui.day){return get('day_'+date);}
 function dayFocusTitle(date=ui.day){const focus=dayFocus(date);return focus?(get(focus.projectId)?.title||focus.title):'';}
 function openDayFocus(){
  const focus=dayFocus();
  sheet('Проект дня',`<form id="day-focus-form" autocomplete="off"><p class="quiet focus-help">Выбери проект или напиши своё название для этого дня.</p><div class="focus-projects">${list('project').map(p=>button('focus-project',projectMark(p)+esc(p.title),`data-id="${p.id}" aria-pressed="${focus?.projectId===p.id}"`)).join('')}</div><input type="hidden" name="projectId" value="${attrs(focus?.projectId||'')}"><label class="field">Название<input name="title" maxlength="120" placeholder="Например, день для себя" value="${attrs(dayFocusTitle())}"></label><div id="focus-error" class="sheet-error" role="alert"></div><button type="submit" class="primary">Сохранить</button>${focus?button('focus-clear','Убрать проект дня','class="secondary section"'):''}</form>`,{kind:'day-focus'});
 }
 async function saveDayFocus(){
  const form=$('#day-focus-form'),title=form.elements.title.value.trim(),projectId=form.elements.projectId.value;
  if(!title){fieldError(form,'title','Напиши название или выбери проект.','focus-error');return;}
  const id='day_'+ui.day,prior=get(id);
  if(await perform([{id,kind:'day',patch:{date:ui.day,title,projectId,deleted:false,...(!prior?{createdAt:Date.now()}:{})}}],'Проект дня сохранён')){
   clearFormDraft(form);closeSheet();
  }
 }
 function carriedTasks(importantOnly=false){
  return list('task').filter(t=>!t.done&&dateOf(t)&&dateOf(t)<ui.day&&(!importantOnly||t.important));
 }
 function carriedHTML(){return section(ui.carriedImportant?'Важное с прошлых дней':'С прошлых дней',carriedTasks(ui.carriedImportant),{carried:true,context:true})||emptyState('Здесь пока пусто','Незавершённые задачи появятся здесь после назначенного дня.');}
 function openTaskReader(id,origin){
  if(get(id)?.kind!=='task')return;
  const position={left:scrollX,top:scrollY};
  sheet('Задача',taskReaderBody,{id,kind:'task-reader'});
  ui.sheet.readerOrigin=origin||{focus:ui.sheet.returnFocus,scroll:position};
  if(origin)ui.sheet.returnFocus=origin.focus;
 }
 function returnToTaskReader(target){closeSheet(false);render();openTaskReader(target.id,target.origin);}
 function closeTaskPanel(){
  const s=ui.sheet;if(s?.returnWish){const target=s.returnWish;closeSheet(false);render();openWishReader(target.id,target.origin);return;}if(s?.returnReader){returnToTaskReader(s.returnReader);return;}
  const position=s?.readerOrigin?.scroll;closeSheet();
  if(position)requestAnimationFrame(()=>{if(!ui.sheet)window.scrollTo({...position,behavior:'instant'});});
 }
 function section(title,items,options={}){if(!items.length)return'';return `<section class="section ${options.className||''}"><div class="heading"><h2>${title}</h2><span class="quiet">${items.length}</span></div>${options.context?contextRows(items,options):items.map(t=>taskRow(t,options)).join('')}</section>`;}
 function weekHTML(){const counts=dateCounts();return `<div class="week-clip"><div class="week">${button('week-prev',icon('left',16),'class="arrow" aria-label="Предыдущая неделя"')}${Array.from({length:7},(_,i)=>{const d=addDays(ui.week,i),count=counts[d]||0;return button('day',`${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][i]}<b>${Number(d.slice(-2))}</b><span class="week-load" aria-hidden="true">${count||''}</span>`,`aria-label="${attrs(dateLong(d))} · ${count} ${plural(count,['задача','задачи','задач'])}" aria-pressed="${d===ui.day}" ${d===dayKey()?'aria-current="date"':''} data-day="${d}" class="${d===ui.day?'selected':''}"`);}).join('')}${button('week-next',icon('right',16),'class="arrow" aria-label="Следующая неделя"')}</div></div>`;}
 function dayToolsHTML(important,carried,queued){
  const link=(action,label,symbol,count)=>button(action,`${icon(symbol,15)}<span>${label}</span><b>${count}</b>`,`aria-label="${label}: ${count}"`);
  return `<details class="day-tools"><summary>Прошлое и очередь ${icon('chevron',14)}</summary><div class="day-tools-panel">
   ${link('review-important','Важное с прошлых дней','flagmark',important)}
   ${link('review-carried','С прошлых дней','history',carried)}
   ${link('queue','Без даты','inbox',queued)}
  </div></details>`;
 }
 function dayFocusButton(focus){
  const title=dayFocusTitle();
  return button('day-focus',`<span><small>Проект дня</small><strong>${esc(title||'Выбрать')}</strong></span>${icon('chevron',16)}`,
   `class="day-focus ${focus?'has-focus':''}" aria-label="Проект дня: ${attrs(title||'выбрать')}"`);
 }
 function dayHTML(){
  const view=dayView(list('task'),ui.day),focus=dayFocus();
  const plan=groupDayPlan(all(),ui.day,focus?.projectId);
  const focusInGroup=!!focus?.projectId&&plan.some(group=>group.projectId===focus.projectId);
  const focusButton=dayFocusButton(focus);
  const queued=queueTasks().length+list('goal').filter(g=>!g.closed&&!g.date).length;
  const carried=carriedTasks(),important=carried.filter(t=>t.important).length;
  const away=ui.day!==dayKey(),count=dateCounts()[ui.day]||0;
  const now=new Date(),monthEnd=new Date(now.getFullYear(),now.getMonth()+1,0).getDate();
  const summary=!away&&[1,monthEnd].includes(now.getDate())?button('monthly','Итоги месяца '+icon('right',16),'class="summary-link"'):'';
  const timed=plan[0]?.key==='timed'?dayGroupHTML(plan[0]):'';
  const projects=plan.slice(timed?1:0).map(group=>{
   const groupFocus=focusInGroup&&group.projectId===focus.projectId?focusButton:'';
   return dayGroupHTML(group,groupFocus);
  }).join('');
  const standaloneFocus=focusInGroup?'':`<div class="day-focus-standalone">${focusButton}</div>`;
  const completed=view.done.length&&!count
   ?`<div class="day-complete" role="status" tabindex="-1"><span class="day-complete-mark">${icon('check',19)}</span><div><h3>${away?'План выполнен':'На сегодня всё'}</h3>${away?'':'<p>Намеченные дела сделаны. Можно выдохнуть.</p>'}</div></div>`
   :'';
  const empty=plan.length||completed?'':emptyState('День пока свободен','Добавь дело, которое хочешь запомнить.','add','Добавить задачу');
  return `${summary}<div class="day-workspace"><div class="day-plan">
   <div class="day-plan-head"><h2 tabindex="-1">План дня <span>${count}</span></h2>
    ${away?button('return-today','К сегодня','class="return-today"'):''}
    ${dayToolsHTML(important,carried.length,queued)}
   </div>
   <div class="day-groups">${timed}${standaloneFocus}${projects}${completed||empty}</div>
  </div><div class="day-done">${section('Сделано',view.done)}</div></div>`;
 }
 function queuePageHTML(){const blocks=list('goal').filter(g=>!g.closed&&!g.date),tasks=queueTasks();return blocks.length||tasks.length?`${blocks.length?`<section class="section queue-blocks"><div class="heading"><h2>Блоки</h2><span>${blocks.length}</span></div>${blocks.map(queueBlock).join('')}</section>`:''}${section('Задачи',tasks)}`:emptyState('Здесь дела без выбранного дня','Добавь задачу сейчас, а дату можно выбрать позже.','add','Добавить задачу');}
 function queueTasks(){return list('task').filter(t=>!t.done&&!t.date&&(!get(t.goalId)||get(t.goalId).closed));}
 function queueBlock(g){const p=goalProgress(g,list('task'));return button('goal',`<span>${esc(g.title)}<small>${!p.total?'Пока без шагов':p.ready?'Готово к закрытию':p.done+' из '+p.total+' сделано'}</small></span>${icon('right',18)}`,`class="block-queue-row" data-id="${g.id}"`);}
 function dayGroupHTML(group,focusButton=''){
  const timed=group.key==='timed';
  const title=timed?'По времени':focusButton||esc(group.title);
  const count=timed?'':`<span class="quiet" aria-label="${group.count} ${plural(group.count,['задача','задачи','задач'])}">${group.count||'Блоки'}</span>`;
  const rows=group.items.map(item=>item.entity.kind==='goal'?plannedBlock(item,!timed):taskRow(item.entity,{hideProject:!timed})).join('');
  return `<section class="day-group" data-day-group="${attrs(group.key)}">
   <div class="heading"><h3>${title}</h3>${count}</div><div class="day-sheet">${rows}</div>
  </section>`;
 }
 function blockToggleLabel(title,expanded){
  return (expanded?'Свернуть':'Развернуть')+' задачи блока «'+title+'»';
 }
 function plannedBlock({entity:g,children,timedCount},hideProject){
  const expanded=expandedDayBlocks.has(dayBlockKey(g.id));
  const stepsId='day-block-steps-'+g.id;
  const toggle=children.length?button('day-block-toggle',icon('chevron',18),
   `class="day-block-toggle" data-id="${attrs(g.id)}" aria-expanded="${expanded}" aria-controls="${attrs(stepsId)}" aria-label="${attrs(blockToggleLabel(g.title,expanded))}"`):'';
  const steps=children.length
   ?`<div class="planned-block-steps" id="${attrs(stepsId)}"${expanded?'':' hidden'}>${children.map(t=>taskRow(t,{hideProject})).join('')}</div>`:'';
  return `<section class="planned-block" data-row="${attrs(g.id)}">
   <div class="planned-block-header">${projectGoalCard(g,{day:true})}${toggle}</div>
   ${timedCount?`<p class="block-timed-hint">По времени выше: ${timedCount}</p>`:''}
   ${steps}
  </section>`;
 }
 function toggleDayBlock(trigger,id){
  const block=trigger.closest('.planned-block'),steps=block?.querySelector('.planned-block-steps'),goal=get(id);
  if(ui.screen!=='day'||!steps||goal?.kind!=='goal')return;
  const expand=steps.hidden,key=dayBlockKey(id);
  if(expand)expandedDayBlocks.add(key);
  else{
   expandedDayBlocks.delete(key);
   if(steps.contains(document.activeElement))trigger.focus({preventScroll:true});
  }
  steps.hidden=!expand;
  trigger.setAttribute('aria-expanded',String(expand));
  trigger.setAttribute('aria-label',blockToggleLabel(goal.title,expand));
  if(expand)queueTaskPreviewOverflow();
 }
 function projectTitle(id){return get(id)?.title||'Без проекта';}
 function projectGoalCard(g,{day=false}={}){const p=goalProgress(g,list('task'));return button('goal',`${day?'<span class="day-block-type">Блок задач</span>':''}<div class="heading"><h3>${esc(g.title)}</h3><span>${p.total?p.done+' / '+p.total:''}</span></div><div class="quiet ${p.ready?'ready-text':''}">${!g.closed&&g.date?esc(dateFull(g.date))+' · ':''}${g.closed?'Закрыт · '+esc(dateShort(g.closedDate)):p.ready?'Готово к закрытию':p.total?'В работе':'Пока без шагов'}</div>${p.total?`<div class="progress" aria-hidden="true"><i style="width:${p.done/p.total*100}%"></i></div>`:''}`,`class="goal ${p.ready?'ready':''}" data-id="${g.id}"`);}
 function projectsHTML(){const projects=list('project');return `${projects.length>1?button('projects-sort',ui.projectSorting?'Готово':'Изменить порядок',`class="secondary" aria-pressed="${!!ui.projectSorting}"`):''}<div class="project-grid">${projects.map((p,index)=>{const tasks=list('task').filter(t=>projectOf(t)?.id===p.id&&!t.done);return `<div class="project-item">${button('project',`<span class="mark" style="color:${colors[p.color]||colors.graphite}">${projectMark(p)}</span><strong>${esc(p.title)}</strong><span class="quiet">${list('goal').filter(g=>g.projectId===p.id&&!g.closed).length} ${plural(list('goal').filter(g=>g.projectId===p.id&&!g.closed).length,['блок','блока','блоков'])} · ${tasks.length} ${plural(tasks.length,['задача','задачи','задач'])}</span>`,`class="project-tile" data-id="${p.id}"`)}${ui.projectSorting?`<div class="project-order-controls">${button('project-order',icon('left',18),`class="secondary project-up" data-id="${p.id}" data-offset="-1" aria-label="Поднять проект ${attrs(p.title)}" ${index===0?'disabled':''}`)}${button('project-order',icon('right',18),`class="secondary project-down" data-id="${p.id}" data-offset="1" aria-label="Опустить проект ${attrs(p.title)}" ${index===projects.length-1?'disabled':''}`)}</div>`:''}</div>`;}).join('')}</div>${!projects.length?'<div class="empty">Здесь будут твои проекты.<br>Создай первый, когда захочешь объединить задачи.</div>':''}${button('project',`<span>Без проекта</span><span class="trailing">${list('task').filter(t=>!projectOf(t)&&!t.done).length}</span>`,'class="menu-link" data-id=""')}${button('project-new',icon('plus',18)+'Новый проект','class="secondary section"')}`;}
 function projectDoneHTML(goals,tasks){const closed=goals.filter(g=>g.closed).sort((a,b)=>(b.closedAt||0)-(a.closedAt||0)),done=tasks.filter(t=>t.done);if(!closed.length&&!done.length)return '';const counts=[closed.length?closed.length+' '+plural(closed.length,['блок','блока','блоков']):'',done.length?done.length+' '+plural(done.length,['задача','задачи','задач']):''].filter(Boolean).join(' · ');return `<section class="section" data-project-done><div class="heading"><h2>Сделано</h2><span class="quiet">${counts}</span></div>${closed.map(projectGoalCard).join('')}${contextRows(done,{context:true,actualDate:true})}</section>`;}
 function projectHTML(){const id=ui.projectId,goals=list('goal').filter(g=>(g.projectId||'')===id),tasks=list('task').filter(t=>projectOf(t)?.id===id&&!get(t.goalId));return `<div class="context-bar">${button('back',icon('left',20)+'Назад','class="back"')}${id?button('project-edit',icon('edit',17)+'Изменить','class="context-edit" aria-label="Изменить проект"'):''}</div><div class="project-top-actions">${button('task-new-project',icon('plus',18)+'Задача','class="primary"')}${button('goal-new',icon('plus',18)+'Блок задач','class="secondary"')}</div>${id?button('project-info',`${icon('info')}<span>Информация проекта<small>Описание, ссылки и пометки</small></span>`,'class="menu-link project-information"'):''}<section class="section"><div class="heading"><h2>Блоки</h2><span class="quiet">${goals.filter(g=>!g.closed).length}</span></div>${goals.filter(g=>!g.closed).map(projectGoalCard).join('')||'<div class="section-empty">Пока нет открытых блоков.</div>'}</section>${section('Самостоятельные задачи',tasks.filter(t=>!t.done),{context:true})}${projectDoneHTML(goals,tasks)}`;}
 function goalHTML(){const g=get(ui.goalId);if(!g)return emptyState('Блок недоступен','Вернись к проектам.','projects','Проекты');const tasks=list('task').filter(t=>t.goalId===g.id),p=goalProgress(g,tasks);return `<div class="context-bar">${button('back',icon('left',20)+'Назад','class="back"')}${button('goal-edit',icon('edit',17)+'Изменить','class="context-edit" aria-label="Изменить блок"')}</div>${button('project',esc(projectTitle(g.projectId))+icon('right',16),`class="parent-context" data-id="${g.projectId||''}"`)}${p.total?`<div class="block-summary"><span>${p.done} из ${p.total} сделано</span><span class="quiet">${g.closed?'Закрыт':p.ready?'Готово к закрытию':'В работе'}</span><div class="progress" aria-hidden="true"><i style="width:${p.done/p.total*100}%"></i></div></div>`:'<p class="section-empty">Пока без шагов. Добавляй задачи по одной.</p>'}${p.ready?`<div class="block-ready-message"><p>Все шаги сделаны. Закрой блок, когда сочтёшь его завершённым.</p>${button('goal-close','Закрыть блок','class="primary"')}</div>`:''}${!g.closed?button('task-new-goal',icon('plus',18)+'Добавить задачу',`class="${p.ready?'secondary':'primary'} block-add"`):''}${section('Шаги',tasks.filter(t=>!t.done),{context:true})}${section('Сделано',tasks.filter(t=>t.done),{context:true,actualDate:true})}${g.closed?button('goal-reopen','Вернуть блок в работу','class="secondary section"'):''}`;}
 function searchResults(){const q=ui.searchQuery.trim();if(!q)return '<p class="empty">Ищи задачи, проекты и покупки. Область можно выбрать выше.</p>';const found=searchContents(all(),q,ui.searchScope);return `<p class="quiet search-count" role="status">${found.length?'Найдено: '+found.length:'Ничего не найдено'}</p>${found.length?`<div class="search-list">${found.slice(0,ui.searchLimit).map(e=>{if(e.kind==='task'){const date=e.done?e.completedDate:dateOf(e);return `<article class="search-result"><div class="search-context">${date?button('search-day',esc((e.done?'Сделано · ':'')+dateLong(date)),`data-date="${date}"`):'<span>Без даты</span>'}</div>${taskRow(e)}</article>`;}const labels={project:'Проект',goal:'Блок задач',shopping:'Покупка',wish:'Вишлист'},action=e.kind==='wish'?'wish-open':e.kind==='shopping'?'search-shopping':e.kind==='goal'?'goal':'project';return button(action,`<span>${esc(e.title||e.productTitle||labels[e.kind])}<small>${labels[e.kind]}${e.done?' · готово':''}</small></span>${icon('right',17)}`,`class="menu-link search-entity" data-id="${e.id}"`);}).join('')}</div>${found.length>ui.searchLimit?button('search-more','Показать ещё','class="secondary section"'):''}`:'<p class="section-empty">Попробуй другое слово или выбери другую область поиска.</p>'}`;}
 function searchHTML(){return `<form id="task-search" role="search" autocomplete="off"><label class="search-field">${icon('search',19)}<input type="search" name="query" data-task-search value="${attrs(ui.searchQuery)}" maxlength="300" placeholder="Название или пометка" aria-label="Поиск в Daily" enterkeyhint="search"><button type="button" data-action="search-clear" aria-label="Очистить поиск" ${ui.searchQuery?'':'hidden'}>${icon('close',18)}</button></label><label class="search-scope">Область<select name="searchScope" data-search-scope>${[['all','Все разделы'],['task','Задачи'],['project','Проекты'],['goal','Блоки'],['shopping','Покупки'],['wish','Вишлист']].map(([v,l])=>`<option value="${v}" ${ui.searchScope===v?'selected':''}>${l}</option>`).join('')}</select></label></form><section id="search-results" aria-label="Результаты поиска">${searchResults()}</section>`;}
 function refreshSearch(){const box=$('#search-results');if(box)box.innerHTML=searchResults();const clear=$('[data-action="search-clear"]');if(clear)clear.hidden=!ui.searchQuery;}
 function openSearch(){visit('search');requestAnimationFrame(()=>$('[data-task-search]')?.focus({preventScroll:true}));}
 function calendarHTML(){const[y,m]=ui.month.split('-').map(Number),first=new Date(y,m-1,1),lead=(first.getDay()+6)%7,start=addDays(dayKey(first),-lead),counts=dateCounts();return `<div class="month-nav">${button('month-prev',icon('left',19),'aria-label="Предыдущий месяц"')}<h2 class="month-title" aria-live="polite">${first.toLocaleDateString('ru-RU',{month:'long',year:'numeric'}).replace(' г.','')}</h2>${button('month-next',icon('right',19),'aria-label="Следующий месяц"')}</div><div class="calendar">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>`<span class="weekday">${d}</span>`).join('')}${Array.from({length:42},(_,i)=>{const d=addDays(start,i),count=counts[d]||0;return button('day',`${Number(d.slice(-2))}<small>${count||''}</small>`,`data-day="${d}" class="${d===ui.day?'selected':''} ${d.slice(0,7)!==ui.month?'faded':''}" aria-pressed="${d===ui.day}" ${d===dayKey()?'aria-current="date"':''} aria-label="${attrs(dateLong(d))}: ${count} ${plural(count,['задача','задачи','задач'])}"`);}).join('')}</div>${button('return-today','К сегодняшнему дню','class="secondary section"')}<p class="quiet section">Под датой — незавершённые задачи, включая шаги запланированных блоков. Сам блок отдельно не прибавляется.</p>`;}
 function shoppingRow(item){return `<div class="row ${item.done?'done':''}" data-row="${item.id}"><label class="check-hit"><input type="checkbox" data-shop-check="${item.id}" ${item.done?'checked':''} aria-label="${item.done?'Вернуть':'Куплено'}: ${attrs(item.title)}"></label>${button('shopping-edit',esc(item.title),`class="task-title" data-id="${item.id}"`)}</div>${ui.actionId===item.id?`<div class="swipe-menu">${button('shopping-move','В другой раздел',`data-id="${item.id}"`)}${button('delete','Удалить',`data-id="${item.id}" class="danger"`)}</div>`:''}`;}
 function shoppingHTML(){const items=list('shopping').filter(e=>(e.category||'home')===ui.shoppingCategory),done=items.filter(e=>e.done);return `<div class="segments">${[['home','Текущее'],['repair','Плановое']].map(([id,label])=>button('shopping-category',label,`data-value="${id}" class="${ui.shoppingCategory===id?'active':''}" aria-pressed="${ui.shoppingCategory===id}"`)).join('')}</div><p class="quiet shopping-explanation">${ui.shoppingCategory==='home'?'Список для следующего похода в магазин.':'Покупки, которые можно запланировать позже.'}</p><form autocomplete="off" id="shopping-add" class="quick-add"><textarea name="title" rows="1" enterkeyhint="enter" placeholder="Что купить?" aria-label="Новые покупки">${esc(prefs.shopDraft||'')}</textarea><button type="submit">Добавить</button></form><p class="quick-add-help">Можно вставить список — по покупке на строку.</p><div class="section"><div class="heading"><h3>Купить</h3><span class="quiet">${items.filter(e=>!e.done).length}</span></div>${items.filter(e=>!e.done).map(shoppingRow).join('')||'<div class="empty">Список пока пуст.</div>'}</div>${done.length?`<section class="section"><div class="heading"><h3>Куплено · ${done.length}</h3>${button('shopping-clear',`Убрать купленное · ${done.length}`)}</div>${done.map(shoppingRow).join('')}</section>`:''}`;}
 function wishTile(w){
  return `<article class="wishlist-card"><button type="button" data-action="wish-open" data-id="${w.id}" class="wishlist-preview" aria-label="${attrs(wishDisplayTitle(w))}"><span class="wishlist-image">${w.image?`<img src="${attrs(w.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:icon('image',32)}</span><strong>${esc(wishDisplayTitle(w))}</strong>${w.title&&w.productTitle&&w.title!==w.productTitle?`<span class="product-name">${esc(w.productTitle)}</span>`:''}${wishPrice(w)}</button><div class="wishlist-card-footer"><span class="quiet">${w.status==='loading'?'Получаем данные…':w.status==='partial'?'Данные найдены частично':w.status==='manual'?'Можно дополнить вручную':''}</span>${button('wish-toggle',icon(w.done?'checked':'select',22),`class="icon-action" data-id="${w.id}" aria-label="${w.done?'Вернуть желание':'Отметить желание выполненным'}"`)}</div></article>`;
 }
 function wishHTML(){
  const wishes=list('wish'),items=wishes.filter(w=>!!w.done===!!ui.showWishDone),done=wishes.filter(w=>w.done);
  return `${!ui.showWishDone?`<form autocomplete="off" id="wish-quick" class="wish-quick"><textarea name="text" rows="2" maxlength="12000" aria-label="Новое желание" placeholder="Ссылка на товар или услугу. Можно добавить свои пометки."></textarea><div id="wish-quick-error" class="sheet-error" role="alert"></div><button type="submit" class="primary">Добавить в Вишлист</button></form>`:''}<div class="wishlist-grid">${items.map(wishTile).join('')}</div>${!items.length?emptyState(ui.showWishDone?'Пока нет исполненных желаний':'Что хочется сохранить?','В карточке будут название, изображение и цена, если их удалось получить по ссылке.'):''}${!ui.showWishDone?button('wishes-done','Уже есть · '+done.length,'class="secondary section"'):''}`;
 }

 function reportsHTML(){const range=periodRange(ui.period,ui.reportDay),stats=statistics(list('task'),list('goal'),range,all()),diff=stats.done.length-stats.previous;const startLabel=ui.period==='day'?dateLong(range.start):new Date(range.start+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short'})+' — '+new Date(range.end+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short'});let bins=[];if(ui.period==='week')bins=Array.from({length:7},(_,i)=>({start:addDays(range.start,i),end:addDays(range.start,i),label:['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][i]}));if(ui.period==='month')for(let d=range.start;d<=range.end;d=addDays(d,7))bins.push({start:d,end:addDays(d,6)<range.end?addDays(d,6):range.end,label:Number(d.slice(-2))+'–'+Number((addDays(d,6)<range.end?addDays(d,6):range.end).slice(-2))});bins=bins.map(b=>({...b,n:stats.done.filter(t=>t.completedDate>=b.start&&t.completedDate<=b.end).length}));const max=Math.max(1,...bins.map(b=>b.n));return `<div class="segments">${[['day','День'],['week','Неделя'],['month','Месяц']].map(([p,label])=>button('report-period',label,`data-value="${p}" class="${ui.period===p?'active':''}" aria-pressed="${ui.period===p}"`)).join('')}</div><div class="report-period">${button('report-prev',icon('left',17),'aria-label="Предыдущий период"')}<span class="quiet">${esc(startLabel)}</span>${button('report-next',icon('right',17),'aria-label="Следующий период"')}</div><div class="report-number">${stats.done.length}</div><div class="report-caption">${plural(stats.done.length,['задача выполнена','задачи выполнены','задач выполнено'])}</div>${stats.done.length||stats.previous?`<div class="comparison">${diff>0?'+':''}${diff} к предыдущему периоду</div>`:''}${bins.length&&stats.done.length?`<div class="bars" role="img" aria-label="${attrs(bins.map(b=>b.label+': '+b.n).join(', '))}">${bins.map(b=>`<div class="bar"><small>${b.n}</small><i style="height:${b.n/max*80}px"></i><span>${b.label}</span></div>`).join('')}</div>`:''}<section class="section"><h3>По проектам</h3>${Object.entries(stats.distribution).sort((a,b)=>b[1]-a[1]).map(([id,n])=>button('project',`<div class="label"><span>${esc(projectTitle(id))}</span><span>${n} · ${Math.round(n/stats.done.length*100)}%</span></div><div class="track"><i style="width:${n/stats.done.length*100}%"></i></div>`,`class="distribution" data-id="${id}"`)).join('')||'<div class="empty">Здесь появится распределение выполненных задач.</div>'}</section><section class="section"><div class="heading"><h3>Закрытые блоки</h3><span class="quiet">${stats.closed.length}</span></div>${stats.closed.map(g=>button('goal',esc(g.title),`class="menu-link" data-id="${g.id}"`)).join('')||'<div class="section-empty">В этом периоде ещё нет закрытых блоков.</div>'}</section>${stats.done.length?`<section class="section"><h3>Сделано за период</h3>${stats.done.map(t=>taskRow(t,{context:true,actualDate:true})).join('')}</section>`:''}`;}
 function moreHTML(){return `${button('shopping',`${icon('basket')}<span>Покупки<small>Текущее и плановое</small></span>${icon('right',17)}`,'class="menu-link"')}${button('wishes',`${icon('gift')}<span>Вишлист<small>Для себя и близких</small></span>${icon('right',17)}`,'class="menu-link"')}${button('settings',`${icon('settings')}<span>Настройки<small>Синхронизация, данные, приложение</small></span>${icon('right',17)}`,'class="menu-link settings-entry section"')}`;}
 function settingsHTML(){const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone;return `<div class="account-card"><h2>${cloud?esc(prefs.cloudName||'Твой аккаунт'):'Записи на этом устройстве'}</h2><p class="quiet">${cloud?'Изменения сохраняются локально и синхронизируются с другими устройствами.':'Подключи синхронизацию, чтобы видеть записи на других устройствах.'}</p>${cloud?button('cloud-code','Подключить другое устройство','class="secondary"'):button('cloud-connect','Войти по почте','class="primary"')}${cloud&&(cloud.provider!=='supabase'||ui.authRequired)?button('cloud-connect','Войти по почте','class="secondary section"'):''}</div><section class="settings-group"><h2>Данные</h2><div class="settings-list">${cloud?button('sync-now',icon('sync')+' Синхронизировать сейчас'):''}${button('backup',icon('download')+' Скачать резервную копию')}</div>${cloud?`<p class="account-note">${ui.syncError?'Отправка не завершена. Повторим при подключении.':prefs.lastSync?'Последняя синхронизация: '+esc(new Date(prefs.lastSync).toLocaleString('ru-RU')):'Ожидается первая синхронизация.'}</p>`:''}</section><section class="settings-group"><h2>Действия</h2><div class="settings-list">${button('undo',icon('undo')+' Отменить последнее действие'+(ui.undo.at(-1)?`<small>${esc(ui.undo.at(-1).label)}</small>`:''),ui.undo.length?'':'disabled')}${button('shake',icon('undo')+' Отмена встряхиванием · '+(shakeEnabled?'включена':'выключена'))}</div><p class="account-note">Можно отменить 20 последних действий на этом устройстве в течение 48 часов.</p></section><section class="settings-group"><h2>Оформление</h2><div class="accent-options" role="group" aria-label="Акцентный цвет">${ACCENTS.map(a=>button('accent',`<i style="background:${a.value}"></i>${a.label}`,`data-value="${a.value}" aria-pressed="${(prefs.accent||'#3a7771')===a.value}"`)).join('')}</div></section><section class="settings-group"><h2>Приложение</h2><div class="settings-list">${button('install-info',icon('info')+(installed?'Установка и обновление':'Установить приложение'))}</div><details class="account-note"><summary>О хранении и восстановлении</summary><p>Записи сохраняются на этом устройстве. Резервная копия помогает сохранить их отдельно. Синхронизация подключается по желанию. Оболочка приложения ${ui.offlineReady?'готова для запуска без сети':'проверяется при следующем запуске с сетью'}.</p></details><details class="account-note"><summary>Быстрые клавиши</summary><p>N — новая задача; Ctrl/Cmd+K — поиск; Ctrl/Cmd+Z — отмена; Alt+стрелки — порядок задач; Escape — закрыть окно.</p></details><p class="account-note">Daily ${VERSION}</p>${cloud?button('cloud-disconnect','Отключить синхронизацию','class="secondary section"'):''}</section>`;}
 function shellHTML(){
  const titles={carried:ui.carriedImportant?'Важное с прошлых дней':'С прошлых дней',day:dayTitle(),search:'Поиск',projects:'Проекты',project:projectTitle(ui.projectId),goal:get(ui.goalId)?.title||'Блок',info:'Информация',queue:'Без даты',calendar:'Календарь',shopping:'Покупки',wishes:ui.showWishDone?'Готово':'Вишлист',reports:'Итоги',more:'Ещё',settings:'Настройки'};
  const active=['calendar','search','queue','carried'].includes(ui.screen)?'day':['project','goal','info'].includes(ui.screen)?'projects':['shopping','wishes','settings'].includes(ui.screen)?'more':ui.screen;
  const sub=ui.screen==='day'?dateLong(ui.day):ui.screen==='projects'?'Направления, задачи и блоки':ui.screen==='queue'?'Без назначенного дня':ui.screen==='wishes'?'Для себя и близких':ui.screen==='reports'?'Результаты, которые стоит заметить':'';
  const content={carried:carriedHTML,day:dayHTML,search:searchHTML,queue:queuePageHTML,projects:projectsHTML,project:projectHTML,goal:goalHTML,calendar:calendarHTML,shopping:shoppingHTML,wishes:wishHTML,reports:reportsHTML,more:moreHTML,settings:settingsHTML,info:infoHTML};
  return `<div class="device folio" data-screen="${ui.screen}"><header><div class="page-heading ${ui.screen!=='day'?'simple':''} ${['day','calendar'].includes(ui.screen)?'with-actions':''}"><h1 class="screen-title">${esc(titles[ui.screen]||'Daily')}</h1>${ui.screen!=='reports'?`<div class="header-actions">${ui.screen==='day'?button('calendar',icon('calendar',18)+'<span>Календарь</span>','class="calendar-link" aria-label="Открыть календарь"'):''}${button('search',icon('search',20),'class="search-open" aria-label="Поиск по задачам" title="Поиск по задачам"')}</div>`:''}<div class="sub">${esc(sub)}</div>${button('sync-now',syncLabel(),`id="sync" class="sync-chip ${ui.sync==='error'?'error':''}" aria-label="${attrs(syncLabel().replace(/<[^>]*>/g,'').trim())}"`)}</div>${ui.screen==='day'?weekHTML():''}</header><main id="page">${['shopping','wishes','settings','calendar','queue','search','carried'].includes(ui.screen)?button('back',icon('left',20)+(ui.screen==='wishes'&&ui.showWishDone?'К списку':'Назад'),'class="back"'):''}<div id="connection-status">${connectionStatus()}</div>${selectionHTML()}${(content[ui.screen]||dayHTML)()}</main><nav aria-label="Разделы Daily">${[['day','sun','Сегодня'],['projects','flag','Проекты'],['add','plus','Добавить'],['more','grid','Ещё'],['reports','chart','Итоги']].map(([page,i,label])=>button(page,icon(i,page==='add'?25:20)+(page==='add'?'':label),`class="${page==='add'?'nav-add':active===page?'active':''}" aria-label="${page==='add'?attrs(addLabel()):label}" title="${page==='add'?attrs(addLabel()):label}" ${active===page?'aria-current="page"':''}`)).join('')}</nav></div><div id="storage-error-root">${storageErrorHTML()}</div><div id="dialog-root"></div><div id="toast-root" aria-live="polite"></div>`;
 }
 // Keep native block/float wrapping; only decorate actual overflow. Read all
 // sizes before changing classes so a long day needs one layout, not one per row.
 let taskPreviewFrame=0;
 function queueTaskPreviewOverflow(){if(taskPreviewFrame)return;taskPreviewFrame=requestAnimationFrame(()=>{taskPreviewFrame=0;const previews=[...root.querySelectorAll('.task-preview')],overflow=previews.map(el=>el.scrollHeight>el.clientHeight+1);previews.forEach((el,i)=>el.classList.toggle('is-truncated',overflow[i]));});}
 function render(force=false){for(const id of ui.selected){const task=get(id);if(!task||task.done)ui.selected.delete(id);}captureOpenDrafts();if((ui.animating||pan?.active||$('.picker-overlay'))&&!force){ui.renderPending=true;return;}ui.renderPending=false;resetPan();applyAccent();const entities=store.entities(),byKind=new Map();for(const e of entities){if(!byKind.has(e.kind))byKind.set(e.kind,[]);byKind.get(e.kind).push(e);}for(const [kind,rows] of byKind)rows.sort(kind==='project'?compareProjects:(a,b)=>(a.order??a.createdAt??0)-(b.order??b.createdAt??0));renderData={entities,byKind,counts:taskCounts(entities)};try{root.innerHTML=shellHTML();queueTaskPreviewOverflow();drawToast();drawStorageError();for(const form of root.querySelectorAll('form'))restoreFormDraft(form);decorateDraftNotices();if(ui.sheet)drawSheet();else restoreSheetFocus();}finally{renderData=null;}}
 function visit(screen,properties={},history=true){captureOpenDrafts();if(ui.screen===screen&&Object.keys(properties).every(k=>ui[k]===properties[k])){restoreSheetFocus();return;}const origin=ui.sheet?.readerOrigin;if(ui.sheet)closeSheet(false);if(history)ui.history.push({screen:ui.screen,projectId:ui.projectId,goalId:ui.goalId,day:ui.day,week:ui.week,month:ui.month,followToday:ui.followToday,searchQuery:ui.searchQuery,searchScope:ui.searchScope,showWishDone:ui.showWishDone,infoEditing:ui.infoEditing,position:origin?.scroll||{top:scrollY,left:scrollX},focus:origin?.focus||{action:actionTrigger?.dataset.action,id:actionTrigger?.dataset.id,dayTools:!!actionTrigger?.closest('.day-tools')}});ui.selected.clear();Object.assign(ui,properties,{screen,actionId:''});render();window.scrollTo({top:0,behavior:'instant'});}
 function goBack(){if(ui.sheet){closeTaskPanel();return;}if(!ui.history.length){visit('projects',{},false);return;}slideTo('back',-1,ui.history.at(-1),()=>ui.history.pop());}
 function sheet(title,body,{save='',action='',draft=null,kind='',id=''}={}){captureOpenDrafts();viewportChanged();const origin=actionTrigger||document.activeElement;const returnFocus=ui.sheet?.returnFocus||{screen:ui.screen,action:origin?.dataset.action,id:origin?.dataset.id,field:origin?.dataset.field,value:origin?.dataset.value,taskTitle:origin?.classList.contains('task-title')};ui.sheet={title,body,save,action,draft,kind,id,returnFocus};drawSheet();}
 function restoreSheetFocus(){if(!pendingSheetFocus)return;requestAnimationFrame(()=>{if(ui.sheet||!pendingSheetFocus)return;const origin=pendingSheetFocus;pendingSheetFocus=null;const target=origin.screen===ui.screen&&Array.from(root.querySelectorAll('[data-action]')).find(el=>el.dataset.action===origin.action&&(!origin.taskTitle||el.classList.contains('task-title'))&&['id','field','value'].every(key=>!origin[key]||el.dataset[key]===origin[key])&&!el.disabled&&el.getClientRects().length);(target||root.querySelector('nav [aria-current="page"]')||root.querySelector('[data-action="add"]'))?.focus({preventScroll:true});});}
 function drawSheet(){const s=ui.sheet;if(!s)return;document.body.classList.add('sheet-open');document.documentElement.classList.add('sheet-open');if($('.device'))$('.device').inert=true;$('#dialog-root').innerHTML=`<div class="sheet-backdrop" data-action="sheet-cancel"></div><section class="sheet ${['task-reader','wish-reader'].includes(s.kind)?'task-reader':''} ${s.body===entryBody?'entry-sheet':''} ${s.body===entryBody&&s.id&&s.kind==='goal'?'compact-block-editor':''}" role="dialog" aria-modal="true" aria-label="${attrs(s.title)}"><div class="sheet-head ${s.body===entryBody?'entry-head':''}">${button('sheet-cancel',['task-reader','wish-reader'].includes(s.kind)?'Закрыть':'Отмена')}<h2>${esc(s.title)}</h2><span></span></div><div class="sheet-body">${typeof s.body==='function'?s.body(s):s.body}</div></section>`;for(const form of root.querySelectorAll('.sheet form'))restoreFormDraft(form);if(s.kind==='transfer'){
  const task=get(s.id);
  mountDateCalendar($('#transfer-calendar'),{value:(task&&dateOf(task))||ui.day,counts:dateCounts(),onSelect:date=>moveTask('',date)});
 }if($('#block-steps'))refreshSteps();decorateDraftNotices();requestAnimationFrame(()=>{const focus=$('.sheet textarea')||$('.sheet input:not([type=checkbox]):not([type=hidden])')||$('.sheet-head button');focus?.focus({preventScroll:true});});}
 function closeSheet(redraw=true){captureOpenDrafts();if(ui.sheet)pendingSheetFocus=ui.sheet.returnFocus;ui.sheet=null;document.body.classList.remove('sheet-open');document.documentElement.classList.remove('sheet-open');if($('.device'))$('.device').inert=false;const el=$('#dialog-root');if(el)el.innerHTML='';if(redraw)render();}
 function readForm(){const form=$('.sheet form');if(!form)return{};const out=Object.fromEntries(new FormData(form));form.querySelectorAll('input[type=checkbox]').forEach(e=>out[e.name]=e.checked);return out;}
 function options(kind,value='',filter=()=>true){return list(kind).filter(filter).map(e=>`<option value="${e.id}" ${e.id===value?'selected':''}>${esc(e.title)}</option>`).join('');}
 function dateStripTiles(start,editing,selected){
  const today=dayKey();
  return Array.from({length:7},(_,offset)=>{
   const date=addDays(start,offset),project=dayFocusTitle(date);
   const weekday=new Date(date+'T12:00:00').toLocaleDateString('ru-RU',{weekday:'short'});
   const label=dateLong(date)+(project?', проект дня — '+project:'');
   return button(editing?'entry-date':'move-task',
    `<span class="date-strip-weekday">${esc(weekday)}</span><strong>${compactDate(date)}</strong><small>${esc(project)}</small>`,
    `class="date-strip-tile" aria-label="${attrs(label)}" ${project?`title="${attrs(project)}"`:''} ${date===today?'aria-current="date"':''}
     ${editing?`data-value="${date}" aria-pressed="${selected===date}"`:`data-day="${date}"`}`);
  }).join('');
 }
 function dateStripRange(start){return `С ${dateFull(start)} по ${dateFull(addDays(start,6))}`;}
 function dateStrip(s,editing=false){
  const start=s.dateStripStart??=dayKey();
  return `<div class="date-strip ${editing?'entry-week':'transfer-days'}" role="group" aria-label="Быстрый выбор даты">
   ${button('date-strip-page',icon('left',16),'data-offset="-1" aria-label="Более ранние даты"')}
   <div class="date-strip-track">${dateStripTiles(start,editing,s.draft?.date)}</div>
   ${button('date-strip-page',icon('right',16),'data-offset="1" aria-label="Более поздние даты"')}
   <span class="date-strip-range" role="status">${esc(dateStripRange(start))}</span>
  </div>`;
 }
 function pageDateStrip(control){
  const s=ui.sheet,editing=s.kind==='task',strip=control.closest('.date-strip');
  const track=strip.querySelector('.date-strip-track'),direction=Number(control.dataset.offset);
  const boundary=direction>0?track.scrollWidth-track.clientWidth:0;
  if(Math.abs(track.scrollLeft-boundary)>2){
   const tileStep=track.children[1].offsetLeft-track.firstElementChild.offsetLeft;
   const pageSize=Math.max(1,Math.floor(track.clientWidth/tileStep));
   track.scrollLeft+=direction*pageSize*tileStep;
   return;
  }
  const start=s.dateStripStart=addDays(s.dateStripStart,direction*7);
  track.innerHTML=dateStripTiles(start,editing,editing?readForm().date:'');
  track.scrollLeft=direction>0?0:track.scrollWidth;
  strip.querySelector('.date-strip-range').textContent=dateStripRange(start);
 }
 function entryBody(s){
 const d=s.draft,type=d.type,hidden=(name,value)=>`<input type="hidden" name="${name}" value="${attrs(value||'')}">`,picker=(name,label)=>button('entry-picker',`<span>${esc(label)}</span>${icon(name==='date'?'calendar':name==='time'?'clock':'chevron',16)}`,`class="entry-picker" data-field="${name}"`)+hidden(name,d[name]);
 const stamp=date=>new Date(date+'T12:00:00').toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'short'});
 return `<form autocomplete="off" id="entry-form" class="${type==='goal'?'block-entry':''}"><textarea name="title" rows="2" enterkeyhint="enter" aria-label="${type==='goal'?'Название блока':'Текст задачи'}" placeholder="${type==='goal'?'Название блока задач':'Что нужно сделать?'}" required>${esc(d.title||'')}</textarea>${!s.id?`<div class="entry-types">${['task','goal'].map(v=>button('entry-type',v==='task'?'Задача':'Блок задач',`data-value="${v}" class="${type===v?'active':''}" aria-pressed="${type===v}"`)).join('')}</div>`:''}
 ${type==='task'?`<div class="entry-flags">${button('entry-date','Без даты, в очередь',`data-value="" class="queue-toggle ${(d.date||'')===''?'active':''}" aria-pressed="${!d.date}"`)}${button('entry-important',icon('flagmark',15)+'<span>Важно</span>',`class="importance-toggle" aria-pressed="${!!d.important}"`)}<input type="checkbox" name="important" ${d.important?'checked':''} hidden>${hidden('flag',taskFlag(d))}</div>${s.id?dateStrip(s,true):`<div class="entry-dates">${[['Сегодня',0],['Завтра',1],['Послезавтра',2],['Через 7 дней',7]].map(([label,n])=>{const date=addDays(dayKey(),n);return button('entry-date',`${n===2?'<span class="quick-date-full">Послезавтра</span><span class="quick-date-short">Через 2 дня</span>':label}<small>${esc(stamp(date))}</small>`,`data-value="${date}" class="${d.date===date?'active':''}" aria-pressed="${d.date===date}"`);}).join('')}</div>`}<div class="entry-grid">${picker('date',d.date?dateFull(d.date):(d.type==='goal'?'Без даты, в очередь':'Дата'))}${picker('time',d.time||'Время')}</div><div class="entry-grid">${picker('projectId',get(d.projectId)?.title||'Проект')}${picker('goalId',get(d.goalId)?.title||'Блок')}</div>`:`<div class="entry-grid">${picker('date',d.date?dateFull(d.date):'Без даты, в очередь')}${picker('projectId',get(d.projectId)?.title||'Проект')}</div>${!s.id?`<div class="block-composer"><div class="heading"><h3>${button('steps-review',`Все шаги · ${(d.steps||[]).length}`,'class="steps-review"')}</h3><div class="step-pages">${button('steps-page',icon('left',16),'data-value="-1" aria-label="Предыдущие задачи"')}${button('steps-page',icon('right',16),'data-value="1" aria-label="Следующие задачи"')}</div></div><div id="block-steps">${stepPreview(s)}</div><div class="step-field"><textarea name="pendingStep" rows="1" enterkeyhint="done" placeholder="Задача ${(d.steps||[]).length+1}" aria-label="Следующая задача блока">${esc(d.pendingStep||'')}</textarea>${button('step-confirm',icon('check',20),'class="step-confirm" aria-label="Добавить задачу в блок"')}${button('step-cancel',icon('close',18),'aria-label="Отменить изменение шага" hidden')}</div></div>`:''}`}
 <div id="form-error" class="sheet-error" role="alert"></div><div class="entry-footer"><button type="submit" class="primary">${s.id?'Сохранить':type==='goal'?'Добавить блок':'Добавить задачу'}</button>${s.id&&type==='task'?`<div class="task-secondary-actions"><span class="task-created">${createdLabel(get(s.id))}</span>${taskIconActions(get(s.id))}</div>`:s.id?button('delete','Удалить блок',`data-id="${s.id}" class="danger"`):''}</div></form>`;
 }
 function stepCapacity(){return Math.max(1,Math.min(4,Math.floor((Math.min(490,(window.visualViewport?.height||innerHeight)-32)-350)/32)));}
 function stepPreview(s){const steps=s.draft.steps||[],start=Math.max(0,Math.min(s.stepPage??Math.max(0,steps.length-stepCapacity()),Math.max(0,steps.length-stepCapacity())));s.stepPage=start;return steps.slice(start,start+stepCapacity()).map((text,i)=>`<div class="step-saved"><button type="button" data-action="step-edit" data-index="${start+i}"><span>${start+i+1}.</span> ${esc(text)}</button>${button('step-remove',icon('close',15),`data-index="${start+i}" aria-label="Убрать задачу ${start+i+1}"`)}</div>`).join('')||'<p class="quiet">Добавляй задачи по одной — галочкой справа.</p>';}
 function refreshSteps(){const s=ui.sheet,form=$('#entry-form');s.draft={...s.draft,...readForm()};s.draft.steps||=[];$('#block-steps').innerHTML=stepPreview(s);$('.steps-review').textContent='Все шаги · '+s.draft.steps.length;const cancel=form.querySelector('[data-action=step-cancel]');if(cancel)cancel.hidden=!Number.isInteger(s.draft.editingStep);form.elements.pendingStep.value=s.draft.pendingStep||'';form.elements.pendingStep.placeholder=Number.isInteger(s.draft.editingStep)?'Изменение шага '+(s.draft.editingStep+1):'Задача '+(s.draft.steps.length+1);for(const b of form.querySelectorAll('[data-action=steps-page]'))b.disabled=Number(b.dataset.value)<0?s.stepPage<=0:s.stepPage+stepCapacity()>=s.draft.steps.length;captureFormDraft(form);}
 function editStep(index){const s=ui.sheet,f=$('#entry-form');if(f.elements.pendingStep.value.trim())confirmStep();s.draft.editingStep=index;s.draft.pendingStep=s.draft.steps[index];f.elements.pendingStep.value=s.draft.pendingStep;refreshSteps();requestAnimationFrame(()=>f.elements.pendingStep.focus({preventScroll:true}));}
 function confirmStep(){const f=$('#entry-form'),s=ui.sheet,text=f.elements.pendingStep?.value.trim();if(!text)return;s.draft={...s.draft,...readForm()};if(Number.isInteger(s.draft.editingStep))s.draft.steps[s.draft.editingStep]=text;else s.draft.steps=[...(s.draft.steps||[]),text];delete s.draft.editingStep;s.draft.pendingStep='';s.stepPage=Math.max(0,s.draft.steps.length-stepCapacity());f.elements.pendingStep.value='';refreshSteps();f.elements.pendingStep.focus({preventScroll:true});}
 function switchEntry(type){captureOpenDrafts();const s=ui.sheet,keepKeyboard=(window.visualViewport?.height||innerHeight)<innerHeight*.8,current={...s.draft,...readForm()};if(type===current.type)return;s.modes||={};s.modes[current.type]=current;s.draft=s.modes[type]||{...current,type,steps:[...(current.steps||[])]};const body=$('.entry-sheet .sheet-body');body.innerHTML=entryBody(s);s.kind=type;s.title=type==='goal'?'Новый блок':'Новая задача';$('.sheet').setAttribute('aria-label',s.title);$('.sheet-head h2').textContent=s.title;restoreFormDraft($('#entry-form'));decorateDraftNotices();captureFormDraft($('#entry-form'));body.scrollTop=0;(keepKeyboard?body.querySelector('textarea'):body.querySelector(`[data-value="${type}"]`))?.focus({preventScroll:true});}
 function updateEntry(){const form=$('#entry-form');if(!form)return;const d={...ui.sheet.draft,...readForm()};ui.sheet.draft=d;for(const b of form.querySelectorAll('[data-action="entry-date"]')){const on=b.dataset.value===(d.date||'');b.classList.toggle('active',on);b.setAttribute('aria-pressed',on);}for(const name of ['date','time','projectId','goalId']){const b=form.querySelector(`[data-field="${name}"]`);if(b){b.querySelector('span').textContent=name==='date'?(d.date?dateFull(d.date):(d.type==='goal'?'Без даты, в очередь':'Дата')):name==='time'?(d.time||'Время'):get(d[name])?.title||(name==='projectId'?'Проект':'Блок');if(name==='time')b.disabled=!d.date;}}captureFormDraft(form);}
 async function editTaskFlag(id){
  const task=get(id);if(task?.kind!=='task')return;
  ui.actionId='';
  await perform([{id,kind:'task',patch:flagPatch(task.important?'':'flagmark')}],task.important?'Важность снята':'Отмечено важным');
 }
 function editDraftFlag(){
  const form=$('#entry-form'),draft={...ui.sheet.draft,...readForm()},patch=flagPatch(draft.important?'':'flagmark');
  Object.assign(ui.sheet.draft,patch);form.elements.important.checked=patch.important;form.elements.flag.value=patch.flag;
  const control=form.querySelector('[data-action="entry-important"]');
  control.setAttribute('aria-pressed',String(patch.important));captureFormDraft(form);
 }
 function entryPicker(field){const form=$('#entry-form'),d={...ui.sheet.draft,...readForm()};if(field==='time'&&!d.date)return;let items=[];if(field==='projectId')items=[{value:'',label:'Без проекта'},...list('project').map(p=>({value:p.id,label:p.title}))];if(field==='goalId')items=[{value:'',label:'Без блока'},...list('goal').filter(g=>!g.closed&&(g.projectId||'')===(d.projectId||'')).map(g=>({value:g.id,label:g.title}))];openPicker(root,{kind:field,value:d[field]||'',items,counts:dateCounts(),allowUndated:d.type==='goal',height:['date','time'].includes(field)?$('.entry-sheet')?.getBoundingClientRect().height:undefined,onSelect:value=>{form.elements[field].value=value;if(field==='projectId'&&form.elements.goalId)form.elements.goalId.value='';if(field==='date'&&!value&&form.elements.time)form.elements.time.value='';updateEntry();}});}
 function openEntry(id='',preset={}){const e=get(id),type=e?.kind==='goal'||preset.type==='goal'?'goal':'task',defaults={type,title:e?.title||(!id&&type==='task'?prefs.taskDraft:'')||'',date:e?(e.date||''):['day','calendar'].includes(ui.screen)?ui.day:'',time:'',projectId:['project','info'].includes(ui.screen)?ui.projectId:ui.screen==='goal'?get(ui.goalId)?.projectId||'':'',goalId:ui.screen==='goal'?ui.goalId:'',important:false,...e,...preset};if(e?.kind==='task')defaults.projectId=projectOf(e)?.id||'';sheet(e?'Изменить '+(type==='goal'?'блок':'задачу'):(type==='goal'?'Новый блок':'Новая задача'),entryBody,{save:e?'Сохранить':'Добавить',action:'entry-save',draft:defaults,id,kind:type});}
 async function saveEntry(){const s=ui.sheet;if(!s)return;const d={...s.draft,...readForm()},title=String(d.title||'').trim();if(!title){fieldError($('#entry-form'),'title','Напиши название.','form-error');return;}s.draft=d;captureFormDraft($('#entry-form'));let id=s.id,saved=false;
  const values=d.type==='goal'?{title,date:d.date||'',projectId:d.projectId||'',...(!id?{closed:false,closedAt:0,closedDate:''}:{})}:{title,date:d.date||'',time:d.date?d.time||'':'',goalId:d.goalId||'',projectId:d.goalId?'':d.projectId||'',...flagPatch(d.important?('flagmark'):''),...(!id?{done:false,completedAt:0,completedDate:''}:{})};
  if(d.type==='goal'&&!id){id='goal_'+crypto.randomUUID();const now=Date.now(),changes=[{id,kind:'goal',patch:{...values,createdAt:now,deleted:false}}];const stepTexts=[...(d.steps||[])];if(d.pendingStep?.trim()){if(Number.isInteger(d.editingStep))stepTexts[d.editingStep]=d.pendingStep;else stepTexts.push(d.pendingStep);}for(const text of stepTexts){const childTitle=String(text).trim();if(childTitle)changes.push({id:'task_'+crypto.randomUUID(),kind:'task',patch:{title:childTitle,goalId:id,projectId:'',date:'',time:'',important:false,done:false,completedAt:0,completedDate:'',createdAt:now+changes.length,deleted:false}});}saved=await perform(changes,'Блок и задачи добавлены');}else if(id){
   const changes=[{id,kind:d.type,patch:values}];
   if(d.type==='goal')changes.push(...rescheduleBlockTasks(get(id),list('task'),values.date));
   saved=await perform(changes,'Изменения сохранены');
  }else{ id=await create(d.type,values,'Задача добавлена');saved=!!id;}
  if(!saved)return false;clearFormDraft($('#entry-form'));prefs.taskDraft='';savePrefs();if(s.returnReader){returnToTaskReader(s.returnReader);return;}closeSheet(false);if(d.type==='goal')visit('goal',{goalId:id});else render();
 }
 async function toggleTask(id){const t=get(id);if(!t)return false;const done=!t.done,changes=[{id,kind:'task',patch:{done,inProgress:false,completedAt:done?Date.now():0,completedDate:done?dayKey():''}}];const g=get(t.goalId);if(!done&&g?.closed)changes.push({id:g.id,kind:'goal',patch:{closed:false,closedAt:0,closedDate:''}});if(!await perform(changes,done?'Задача выполнена':'Задача возвращена в работу'))return false;closeSheet(false);render();navigator.vibrate?.(8);return true;}
 function openTransfer(id){
  const ids=Array.isArray(id)?id:[id],tasks=ids.map(get).filter(t=>t?.kind==='task'&&!t.done);
  if(!tasks.length)return;
  sheet('Перенести',s=>`<p class="transfer-title transfer-preview">${tasks.length===1?esc(tasks[0].title):'Выбрано задач: '+tasks.length}</p>
   ${dateStrip(s)}<div id="transfer-calendar" class="transfer-calendar"></div>
   ${tasks.some(t=>dateOf(t))?button('move-task','<span>Убрать дату</span><small>Отправить в очередь</small>','class="transfer-queue" data-day=""'):''}
   ${tasks.some(t=>t.time)?'<p class="field-help">При выборе даты время сохранится.</p>':''}
   ${tasks.some(t=>get(t.goalId)?.date)?'<p class="field-help">При отправке в очередь задача выйдет из запланированного блока.</p>':''}`,{id:tasks[0].id,kind:'transfer'});
  ui.sheet.transferIds=tasks.map(t=>t.id);
 }
 async function moveTask(id,date){
  const ids=ui.sheet?.transferIds||[id],tasks=ids.map(get).filter(t=>t?.kind==='task'&&!t.done),target=ui.sheet?.returnReader;
  if(!tasks.length)return false;
  const changes=taskTransferChanges(tasks,all(),date);
  if(!await perform(changes,date?'Перенесено: '+dateShort(date):'Перенесено в очередь'))return false;
  ui.selected.clear();closeSheet(false);render();if(target)openTaskReader(target.id,target.origin);return true;
 }
 function openProject(id=''){const p=get(id)||{title:'',color:'graphite'};sheet(id?'Редактировать проект':'Новый проект',`<form autocomplete="off" id="project-form"><label class="field">Название<input name="title" maxlength="80" value="${attrs(p.title)}" placeholder="Название проекта" required></label><p class="field-help">Полное название видно в проекте. В компактной подписи оно может сокращаться.</p><input name="color" type="hidden" value="${attrs(p.color)}"><div class="color-options">${Object.entries({graphite:'Графит',petrol:'Петроль',blue:'Синий',lime:'Лайм'}).map(([v,l])=>button('project-color',`<i style="background:${colors[v]}"></i>${l}`,`data-value="${v}" aria-pressed="${p.color===v}"`)).join('')}</div><div id="project-error" class="sheet-error" role="alert"></div><button type="submit" class="primary">${id?'Сохранить изменения':'Создать проект'}</button>${id?button('project-delete',icon('trash',17)+'Удалить проект',`data-id="${id}" class="danger project-delete"`):''}</form>`,{id});}
 async function saveProject(){const s=ui.sheet,d=readForm(),title=String(d.title||'').trim();if(!title)return false;if(Array.from(title).length>80){fieldError($('#project-form'),'title','Сократи название до 80 символов.','project-error');return false;}const values={title,symbol:get(s.id)?.symbol||'',color:colors[d.color]?d.color:'graphite',...(!s.id?{info:''}:{})};let id=s.id;if(id){if(!await perform([{id,kind:'project',patch:values}],'Проект сохранён'))return false;}else{id=await create('project',values,'Проект создан');if(!id)return false;}clearFormDraft($('#project-form'));closeSheet(false);visit('project',{projectId:id});return true;}
 function openShopping(id=''){const item=get(id)||{title:'',category:ui.shoppingCategory};sheet('Покупка',`<form autocomplete="off" id="shopping-edit"><label class="field">Название<textarea name="title" required>${esc(item.title)}</textarea></label><label class="field">Раздел<select name="category"><option value="home" ${item.category==='home'?'selected':''}>Текущее</option><option value="repair" ${item.category==='repair'?'selected':''}>Плановое</option></select></label><button type="submit" class="primary">Сохранить</button>${id?button('shopping-relocate',item.category==='repair'?'Перенести в Текущее':'Перенести в Плановое','class="secondary section"')+button('delete','Удалить',`class="danger section" data-id="${id}"`):''}</form>`,{id,save:'Сохранить',action:'shopping-save'});}
 async function saveShopping(){const s=ui.sheet,d=readForm(),title=String(d.title||'').trim();if(!title)return false;const values={title,category:d.category==='repair'?'repair':'home'};if(s.id){if(!await perform([{id:s.id,kind:'shopping',patch:values}],'Покупка сохранена'))return false;}else if(!await create('shopping',{...values,done:false,completedAt:0},'Покупка добавлена'))return false;clearFormDraft($('#shopping-edit'));closeSheet();return true;}
 function openWish(id=''){
  if(!id){
   if(ui.screen!=='wishes')visit('wishes');
   const input=$('#wish-quick textarea');input?.focus();input?.scrollIntoView({block:'center',behavior:'smooth'});return;
  }
  const w=get(id);if(w?.kind!=='wish')return;
  sheet('Редактировать желание',`<form id="wish-form" autocomplete="off"><label class="field">Свой заголовок<input name="title" value="${attrs(w.title)}" placeholder="Например, подарок маме"></label><label class="field">Название товара или услуги<input name="productTitle" value="${attrs(w.productTitle)}"></label><label class="field">Ссылка<input name="url" type="url" value="${attrs(w.url)}" placeholder="https://"></label><label class="field">Изображение<input name="image" type="url" value="${attrs(w.image)}" placeholder="https://"></label><div class="form-row"><label class="field">Цена<input name="price" inputmode="decimal" value="${w.price||''}"></label><label class="field">Дополнительно к цене<input name="extra" inputmode="decimal" value="${w.extra||''}"></label></div><input type="hidden" name="currency" value="${attrs(w.currency||'RUB')}"><label class="field">Заметки<textarea name="notes">${esc(w.notes)}</textarea></label><div id="form-error" class="sheet-error" role="alert"></div><button type="submit" class="primary">Сохранить</button><div class="task-icon-actions">${button('delete',icon('trash',20),`class="icon-action" data-id="${id}" aria-label="Удалить желание"`)}</div></form>`,{id,kind:'wish-editor'});
 }
 function validHTTPS(value){if(!value)return true;try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}
 async function saveWish(){const s=ui.sheet,d=readForm(),title=String(d.title||'').trim(),productTitle=String(d.productTitle||'').trim(),url=String(d.url||'').trim(),image=String(d.image||'').trim();if(!title&&!productTitle&&!url){$('#form-error').textContent='Добавь название или ссылку.';return;}if(!validHTTPS(url)||!validHTTPS(image)){fieldError($('#wish-form'),!validHTTPS(url)?'url':'image','Нужна полная HTTPS-ссылка.','form-error');return;}const previous=get(s.id);const changedURL=previous?.url!==url;const values={title,productTitle,url,image,notes:String(d.notes||'').trim(),price:parseNumber(d.price),currency:d.currency||'RUB',extra:parseNumber(d.extra),estimated:!!d.estimated,...(!s.id?{done:false,completedAt:0}:{}),status:changedURL&&url?'loading':url&&!productTitle?'manual':'ready'};if(changedURL&&previous){
   for(const field of ['productTitle','image','price'])if(values[field]===previous[field])values[field]=field==='price'?0:'';
  }
  let id=s.id;if(id){if(!await perform([{id,kind:'wish',patch:values}],'Запись сохранена'))return false;}else{id=await create('wish',values,'Добавлено в Вишлист');if(!id)return false;}clearFormDraft($('#wish-form'));const target=s.returnWish;closeSheet(false);render();if(target)openWishReader(id,target.origin);if(changedURL&&url)void enrichWish(id);return true;}
 const enrichingWishes=new Set();
 async function enrichWish(id,refresh=false){
  const before=get(id);
  if(!before?.url||enrichingWishes.has(id))return false;
  if(!cloud){if(refresh)notify('Войди по почте в настройках, чтобы получить данные по ссылке.');return false;}
  if(!navigator.onLine){if(refresh)notify('Данные по ссылке можно получить после подключения к интернету.');return false;}
  const activeCloud=cloud,recordBefore=structuredClone(store.records[id]),snapshot=structuredClone(before);
  enrichingWishes.add(id);
  try{
   const card=activeCloud.provider==='supabase'?await fetchWishCard(snapshot.url):(await activeCloud.request('wish-card',[],{url:snapshot.url,refresh})).card;
   if(activeCloud!==cloud)return false;
   await atomicStoreMutation(store,()=>{
    const current=store.get(id),record=store.records[id];
    const patch=wishMetadataPatch(snapshot,current,card,refresh);
    if(!patch||JSON.stringify(record?.fields.url)!==JSON.stringify(recordBefore?.fields.url))return;
    // Value equality alone misses a manual edit that was later changed back.
    for(const key of Object.keys(patch))if(JSON.stringify(record?.fields[key])!==JSON.stringify(recordBefore?.fields[key]))delete patch[key];
    if(JSON.stringify(record?.fields.price)!==JSON.stringify(recordBefore?.fields.price))delete patch.currency;
    if(JSON.stringify(record?.fields.status)===JSON.stringify(recordBefore?.fields.status)){
     patch.status=(patch.productTitle||current.productTitle)&&(patch.image||current.image)&&(patch.price||current.price)?'ready':'partial';
    }
    if(Object.keys(patch).length)store.patch(id,'wish',patch);
   });
   scheduleSync();if(!ui.sheet||ui.sheet.kind==='wish-reader')render();return true;
  }catch(error){
   if(activeCloud===cloud){
    await atomicStoreMutation(store,()=>{
     const current=store.get(id);
     if(current&&!current.deleted&&current.url===snapshot.url&&current.status==='loading'&&JSON.stringify(store.records[id]?.fields.url)===JSON.stringify(recordBefore?.fields.url))store.patch(id,'wish',{status:'manual'});
    });
    scheduleSync();if(!ui.sheet||ui.sheet.kind==='wish-reader')render();notify(error.message||'Ссылка сохранена. Не удалось получить данные.');
   }
   return false;
  }finally{
   enrichingWishes.delete(id);
   const current=get(id);
   if(activeCloud===cloud&&current?.status==='loading'&&JSON.stringify(store.records[id]?.fields.url)!==JSON.stringify(recordBefore?.fields.url))void enrichWish(id);
  }
 }

 async function remove(id){const e=get(id);if(!e)return false;const changes=[{id,kind:e.kind,patch:{deleted:true}}];if(e.kind==='project'){for(const x of all().filter(x=>['task','goal'].includes(x.kind)&&x.projectId===id))changes.push({id:x.id,kind:x.kind,patch:{projectId:''}});}if(e.kind==='goal'){for(const t of list('task').filter(t=>t.goalId===id))changes.push({id:t.id,kind:'task',patch:{goalId:'',projectId:effectiveProject(t,all())}});}if(!await perform(changes,e.kind==='goal'?'Блок удалён; задачи сохранены':'Удалено'))return false;const form=$('.sheet form');if(form)clearFormDraft(form);clearRecordDrafts([id]);closeSheet(false);if(e.kind==='project'||ui.screen==='goal'&&ui.goalId===id)visit('projects');else render();return true;}
 function openCloud(){openAuth();}
 function openAuth(){sheet('Войти в Daily',`<form autocomplete="on" id="supabase-login"><p class="quiet">Войди с почтой, на которую тебе открыт доступ. Записи появятся после подключения.</p><label class="field">Почта<input name="email" type="email" autocomplete="username" inputmode="email" value="${attrs(authPendingEmail)}" required placeholder="you@example.com"></label><label class="field">Пароль<input name="password" type="password" autocomplete="current-password" required></label><div id="auth-error" class="sheet-error" role="alert"></div><button type="submit" class="primary">Войти</button>${button('auth-reset','Задать или восстановить пароль','class="secondary section"')}${button('cloud-legacy','Подключиться по прежнему коду','class="secondary section"')}</form>`);}
 function openPasswordSetup(){sheet('Пароль для Daily',`<form id="supabase-password"><p class="quiet">Придумай пароль для входа на своих устройствах.</p><label class="field">Новый пароль<input name="password" type="password" minlength="8" autocomplete="new-password" required></label><div id="auth-error" class="sheet-error" role="alert"></div><button type="submit" class="primary">Сохранить и продолжить</button></form>`);}

 async function prepareSupabase(){
  const client=authClient(),{data,error}=await client.auth.getUser();if(error||!data?.user)throw Error('Не удалось проверить вход. Запроси новый код.');
  const next=new SupabaseCloud(data.user.id,client),remote=await next.request('hello');
  let same=prefs.syncProvider==='supabase'&&prefs.cloudUserId===data.user.id;
  if(!same&&cloudConfig){try{const legacy=await new CloudSync(cloudConfig).request('hello');same=legacy.supabaseUserId===data.user.id&&(!prefs.cloudUserId||prefs.cloudUserId===legacy.user.id);}catch{}}
  const other=!same&&(!!prefs.cloudUserId||Object.keys(store.records).length>0);
  pendingCloud={provider:'supabase',client:next,remote,other,config:null};
  sheet('Подключить свои записи',`<p class="transfer-title">${esc(remote.user.name)}</p><p class="quiet">${other?'Откроем отдельный профиль. Нынешние записи останутся на устройстве и не попадут в другой аккаунт.':`В аккаунте ${remote.records.filter(r=>r.kind==='task'&&!r.fields.deleted?.value).length} задач. Записи и несинхронизированные изменения этого профиля сохранятся.`}</p>${button('cloud-apply',other?'Открыть профиль':'Подключить','class="primary"')}`);
 }
 function openLegacyCloud(){sheet('Синхронизация',`<form autocomplete="off" id="cloud-form"><p class="transfer-title">Подключить устройство</p><p class="quiet">Введи одноразовый код с подключённого устройства. После проверки увидишь имя аккаунта и сможешь подтвердить подключение. Записи на устройстве сохранятся.</p><label class="field">Код подключения<input name="connection" class="pairing-code" autocapitalize="characters" spellcheck="false" placeholder="A1B2-C3D4-E5F6" required></label><label class="upload-button section">Выбрать файл подключения<input type="file" accept="application/json,.json" data-cloud-file aria-label="Файл подключения Daily"></label><div id="cloud-error" class="sheet-error" role="alert"></div><button type="submit" class="primary">Проверить подключение</button></form>`);}
 async function checkCloud(value){const config=typeof value==='string'&&/^[a-f0-9\s-]{12,16}$/i.test(value.trim())?await redeemCode(value):parseConnection(value),client=new CloudSync(config),hello=await client.request('hello'),remote=await client.request('sync');if(hello.user.id!==remote.user.id)throw Error('Аккаунт сервера не совпадает');const remoteSummary=remote.records.filter(r=>!r.fields.deleted?.value).map(unpack);const other=!!prefs.cloudUserId&&prefs.cloudUserId!==remote.user.id;pendingCloud={config,client,remote,other};sheet(other?'Другой пользователь':'Подключить синхронизацию',`<p class="transfer-title">${esc(remote.user.name)}</p><p class="quiet">${other?'Текущие записи останутся в прежнем локальном профиле. Откроем отдельный профиль этого пользователя.':`На устройстве: ${list('task').length} задач, ${list('project').length} проектов.<br>В аккаунте: ${remoteSummary.filter(e=>e.kind==='task').length} задач, ${remoteSummary.filter(e=>e.kind==='project').length} проектов.<br>Объединим их с покупками и личным списком. Перед подключением сохраним локальную копию.`}</p>${button('cloud-apply',other?'Переключиться на пользователя':'Объединить и подключить','class="primary"')}`);}
 async function applyCloud(){
  if(!pendingCloud)return;const p=pendingCloud;await waitForStoreMutations(store);
  await store.adapter.write('before-cloud-'+account+'-'+Date.now(),{records:structuredClone(store.records),dirty:structuredClone(store.dirty),actor:store.actor,clock:store.clock,sequence:store.sequence});
  const profiles=JSON.parse(localStorage.getItem('daily-cloud-profiles')||'{}');
  if(p.other){const next=profiles[p.remote.user.id]||'local_'+crypto.randomUUID();profiles[p.remote.user.id]=next;localStorage.setItem('daily-cloud-profiles',JSON.stringify(profiles));localStorage.setItem('daily-local-account',next);if(p.config)localStorage.setItem(connectionKey(next),JSON.stringify(p.config));const key='daily-preferences-'+next,pr=JSON.parse(localStorage.getItem(key)||'{}');localStorage.setItem(key,JSON.stringify({...pr,syncProvider:p.provider||'gas',cloudUserId:p.remote.user.id,cloudName:p.remote.user.name}));location.reload();return;}
  await atomicStoreMutation(store,()=>{const ids=Object.keys(store.records);store.merge(p.remote.records);store.purge(p.remote.purged||[]);for(const id of ids)if(store.records[id])store.dirty[id]=++store.sequence;});
  pendingCloud=null;cloud=p.client;localMode=false;prefs.cloudUserId=p.remote.user.id;prefs.cloudName=p.remote.user.name;prefs.syncProvider=p.provider||'gas';savePrefs();
  if(p.config){cloudConfig=p.config;localStorage.setItem(connectionKey(account),JSON.stringify(p.config));}
  profiles[prefs.cloudUserId]=account;localStorage.setItem('daily-cloud-profiles',JSON.stringify(profiles));closeSheet(false);render();scheduleSync(0);notify('Подключено. Синхронизируем записи…');
 }

 function backup(){const data={app:'daily',version:VERSION,exportedAt:new Date().toISOString(),records:Object.values(store.records)},blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='daily-'+dayKey()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 let pan=null;
 const targetSelector=type=>type==='week'?'.week':type==='month'?'.calendar':type==='day'?'#page':'.device';
 function preview(changes,selector){const old={...ui};Object.assign(ui,changes);const template=document.createElement('template');try{template.innerHTML=shellHTML();return template.content.querySelector(selector);}finally{Object.assign(ui,old);}}
 function destination(type,direction){if(type==='week')return {week:addDays(ui.week,direction*7)};if(type==='month'){const[y,m]=ui.month.split('-').map(Number);return{month:dayKey(new Date(y,m-1+direction,1)).slice(0,7)};}if(type==='back')return ui.history.at(-1);const date=addDays(ui.day,direction);return{day:date,week:weekStart(date),followToday:date===dayKey(),screen:'day',actionId:''};}
 function makeSlide(type,direction,changes){const selector=targetSelector(type),surface=$(selector),incoming=preview(changes,selector);let indicator;
 if(type==='day'){const week=$('.week'),buttons=[...week.querySelectorAll('[data-day]')],from=week.querySelector('.selected'),to=buttons.find(b=>b.dataset.day===changes.day)||buttons[(new Date(changes.day+'T12:00:00').getDay()+6)%7];if(from&&to){const r=from.getBoundingClientRect(),t=to.getBoundingClientRect(),w=week.getBoundingClientRect(),el=document.createElement('span');el.className='week-marker';el.setAttribute('aria-hidden','true');Object.assign(el.style,{left:r.left-w.left+'px',top:r.top-w.top+'px',width:r.width+'px',height:r.height+'px'});week.classList.add('selection-moving');week.append(el);indicator={el,week,delta:t.left-r.left,from,to};}}
 return surface&&incoming?new PageSlide(surface,incoming,{direction,back:type==='back',indicator}):null;}
 async function slideTo(type,direction,changes,after,existing){if(ui.animating||!changes)return;ui.animating=true;let motion=existing;try{if(!motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches)motion=makeSlide(type,direction,changes);if(motion)await motion.finish(true);if(type==='day'||type==='back')ui.selected.clear();Object.assign(ui,changes);after?.();render(true);if(type==='back')requestAnimationFrame(()=>{window.scrollTo({...changes.position||{top:0,left:0},behavior:'instant'});const target=changes.focus?.dayTools?$('.day-tools summary'):[...root.querySelectorAll('[data-action]')].find(e=>e.dataset.action===changes.focus?.action&&e.dataset.id===changes.focus?.id);target?.focus({preventScroll:true});});}finally{motion?.dispose();ui.animating=false;}}
 function moveDay(date){if(ui.screen==='day'&&date===ui.day){if(ui.week!==weekStart(date)){ui.week=weekStart(date);render();}return;}closeSheet(false);ui.selected.clear();Object.assign(ui,{day:date,followToday:date===dayKey(),week:weekStart(date),screen:'day',actionId:''});render();}
 function moveWeek(n){slideTo('week',n,destination('week',n));}
 function moveMonth(n){slideTo('month',n,destination('month',n));}
 root.addEventListener('error',e=>{const img=e.target;if(img.tagName!=='IMG')return;if(img.closest('.wish-image')){img.closest('.wish-image').hidden=true;const article=img.closest('.wish');article?.classList.remove('has-image');article?.classList.add('text-only');}else if(img.classList.contains('wish-detail-image'))img.hidden=true;},true);
 let sheetDrag=null;
 function beginSheetDrag(point,target){
  if(!ui.sheet||$('.picker-overlay')||sheetDrag)return;
  const panel=target.closest('.sheet');
  if(!panel||target.closest('input,textarea,select,button,a,label'))return;
  const scroller=target.closest('.reader-content,.sheet-body');
  if(scroller&&scroller.scrollTop>1&&!target.closest('.sheet-head'))return;
  sheetDrag={panel,scroller,x:point.clientX,y:point.clientY,active:false};
 }
 function moveSheetDrag(point,event){
  const drag=sheetDrag;if(!drag)return;
  const dx=point.clientX-drag.x,dy=point.clientY-drag.y;
  if(!drag.active&&(Math.abs(dx)>12||dy< -8)){sheetDrag=null;return;}
  if(!drag.active&&dy>10&&dy>Math.abs(dx)*1.5){
   if(drag.scroller?.scrollTop>1){sheetDrag=null;return;}
   drag.active=true;document.activeElement?.blur();
  }
  if(!drag.active)return;
  if(event.cancelable)event.preventDefault();
  drag.distance=Math.max(0,dy);drag.panel.style.transform=`translate3d(-50%,${drag.distance}px,0)`;
 }
 async function endSheetDrag(cancelled=false){
  const drag=sheetDrag;sheetDrag=null;if(!drag?.active)return;
  const close=!cancelled&&drag.distance>Math.min(100,drag.panel.clientHeight*.2);
  ui.lastSwipe=Date.now();
  const from=drag.panel.style.transform;drag.panel.style.transform='';
  const distance=close?drag.panel.clientHeight:0;
  await drag.panel.animate([{transform:from},{transform:`translate3d(-50%,${distance}px,0)`}],{duration:matchMedia('(prefers-reduced-motion: reduce)').matches?0:180,easing:'cubic-bezier(.22,.72,.18,1)',fill:'forwards'}).finished.catch(()=>{});
  if(close&&drag.panel.isConnected){
   const s=ui.sheet;
   if(s?.kind==='task-reader'||s?.body===entryBody&&s?.kind==='task'){
    const position=s.readerOrigin?.scroll||s.returnReader?.origin?.scroll;
    closeSheet();
    if(position)requestAnimationFrame(()=>{if(!ui.sheet)window.scrollTo({...position,behavior:'instant'});});
   }else closeTaskPanel();
  }
 }
 root.addEventListener('touchstart',e=>{if(e.touches.length===1)beginSheetDrag(e.touches[0],e.target);},{passive:true});
 root.addEventListener('touchmove',e=>{if(e.touches.length===1)moveSheetDrag(e.touches[0],e);},{passive:false});
 root.addEventListener('touchend',()=>{void endSheetDrag();});
 root.addEventListener('touchcancel',()=>{void endSheetDrag(true);});
 root.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===0)beginSheetDrag(e,e.target);});
 root.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')moveSheetDrag(e,e);});
 root.addEventListener('pointerup',e=>{if(e.pointerType==='mouse')void endSheetDrag();});
 root.addEventListener('pointerdown',e=>{
  if(pan||!e.isPrimary||ui.sheet||ui.animating||e.target.closest('input,textarea,select,nav,.day-tools,.day-block-toggle,.toast,.motion-viewport,.picker-overlay'))return;
  const edge=e.clientX-root.getBoundingClientRect().left<=24&&ui.history.length>0,row=e.target.closest('[data-row]'),week=e.target.closest('.week'),month=e.target.closest('.calendar'),type=edge?'back':row?'task':week?'week':month?'month':ui.screen==='day'?'day':null;if(!type)return;
  pan={isTouch:e.pointerType==='touch',pointerId:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastAt:e.timeStamp,velocity:0,type,id:row?.dataset.row,surface:row||week||month||$('#page'),active:false,motion:null};
  if(!ui.selected.size&&ui.screen!=='search'&&!row?.closest('[data-day-group=timed]')&&type==='task'&&['task','goal'].includes(get(row.dataset.row)?.kind)&&!get(row.dataset.row)?.done&&!get(row.dataset.row)?.closed){const p=pan;p.hold=setTimeout(()=>beginReorder(p),450);}
 });
 root.addEventListener('pointermove',e=>{if(!pan||e.pointerId!==pan.pointerId)return;const p=pan,dx=e.clientX-p.x,dy=e.clientY-p.y;if(p.type==='reorder'){moveReorder(p,e.clientY);return;}if(Math.abs(dx)>8||Math.abs(dy)>8)clearTimeout(p.hold);if(!p.active&&Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){pan=null;return;}if(!p.active&&Math.abs(dx)>9&&Math.abs(dx)>Math.abs(dy)*1.3){p.active=true;p.direction=p.type==='back'?-1:dx<0?1:-1;root.setPointerCapture?.(e.pointerId);if(p.type!=='task'){p.changes=destination(p.type,p.direction);p.motion=makeSlide(p.type,p.direction,p.changes);}}
  if(!p.active)return;const elapsed=e.timeStamp-p.lastAt;if(elapsed>0)p.velocity=(e.clientX-p.lastX)/elapsed;p.lastX=e.clientX;p.lastAt=e.timeStamp;
  if(p.type==='task'){paintTaskHint(p,dx);p.surface.style.transform=`translate3d(${Math.max(-100,Math.min(100,dx*.6))}px,0,0)`;return;}let x=p.direction===1?Math.min(0,dx):Math.max(0,dx);x=Math.max(-p.motion?.width||-innerWidth,Math.min(p.motion?.width||innerWidth,x));p.motion?.paint(x);
 });
 function clearDragSelection(){window.getSelection()?.removeAllRanges();}
 root.addEventListener('selectstart',e=>{if(pan?.type==='reorder'||e.target.closest?.('[data-row]'))e.preventDefault();});
 document.addEventListener('selectionchange',()=>{if(pan?.type==='reorder'&&window.getSelection()?.rangeCount)clearDragSelection();});
 function beginReorder(p){if(pan!==p||p.active||!p.surface.isConnected)return;clearDragSelection();p.type='reorder';p.active=true;p.group=p.surface.parentElement;const r=p.surface.getBoundingClientRect();p.offset=p.y-r.top;p.ghost=p.surface.cloneNode(true);p.ghost.classList.add('drag-ghost');p.ghost.removeAttribute('data-row');p.ghost.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));p.ghost.setAttribute('aria-hidden','true');Object.assign(p.ghost.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px'});root.append(p.ghost);p.surface.classList.add('reordering');root.classList.add('reorder-active');root.setPointerCapture?.(p.pointerId);navigator.vibrate?.(12);}
 function moveReorder(p,y){p.ghost.style.top=(y-p.offset)+'px';let target=document.elementFromPoint(p.x,y)?.closest('[data-row]');while(target&&target.parentElement!==p.group)target=target.parentElement?.closest('[data-row]');if(target&&target!==p.surface&&target.parentElement===p.group&&!get(target.dataset.row)?.done){const r=target.getBoundingClientRect();if(y>r.top+r.height/2)target.after(p.surface);else target.before(p.surface);}const bottom=$('nav')?.getBoundingClientRect().top||innerHeight;if(y>bottom-45)window.scrollBy(0,12);else if(y<90)window.scrollBy(0,-12);}
 async function finishReorder(p){clearTimeout(p.hold);if(root.hasPointerCapture?.(p.pointerId))root.releasePointerCapture(p.pointerId);const ids=[...p.group.querySelectorAll(':scope > [data-row]')].map(n=>n.dataset.row).filter(id=>['task','goal'].includes(get(id)?.kind)&&!get(id)?.done&&!get(id)?.closed);endReorder(p);ui.lastSwipe=Date.now();await perform(ids.map((id,i)=>({id,kind:get(id).kind,patch:{order:i+1}})),'Порядок сохранён');}
 function endReorder(p){clearDragSelection();p.ghost?.remove();p.surface?.classList.remove('reordering');root.classList.remove('reorder-active');}
 root.addEventListener('touchmove',e=>{if(pan?.type==='reorder'){e.preventDefault();const t=e.touches[0];if(t)moveReorder(pan,t.clientY);}},{passive:false});
 root.addEventListener('touchend',async e=>{if(pan?.type==='reorder'){e.preventDefault();const p=pan;pan=null;await finishReorder(p);}},{passive:false});
 root.addEventListener('touchcancel',()=>{if(pan?.type==='reorder'){const p=pan;pan=null;endReorder(p);render();}});
 root.addEventListener('contextmenu',e=>{if(e.target.closest('[data-row]'))e.preventDefault();});
 function paintTaskHint(p,dx){if(!p.hint){const h=document.createElement('div');h.className='task-swipe-hint';h.setAttribute('aria-hidden','true');p.surface.parentNode.insertBefore(h,p.surface);p.hint=h;}const r=p.surface.getBoundingClientRect();p.hint.style.height=r.height+'px';p.hint.style.marginBottom=-r.height+'px';p.hint.classList.toggle('to-left',dx<0);p.hint.innerHTML=dx>0?(['task','goal'].includes(get(p.id)?.kind)?icon('edit',18)+'<span>Изменить</span>':icon('move',18)+'<span>Перенести</span>'):icon('flagmark',18)+'<span>Важно · Выбрать</span>';p.hint.style.opacity=String(Math.min(1,Math.abs(dx)/65));}
 async function cancelPan(p){clearTimeout(p.hold);if(p.type==='reorder'){endReorder(p);render();return;}p.hint?.remove();if(p.motion){ui.animating=true;try{await p.motion.finish(false);}finally{p.motion.dispose();ui.animating=false;if(ui.renderPending)render();}}else if(p.surface){const from=p.surface.style.transform;p.surface.style.transform='';if(from)p.surface.animate([{transform:from},{transform:'translate3d(0,0,0)'}],{duration:matchMedia('(prefers-reduced-motion: reduce)').matches?0:220,easing:'cubic-bezier(.22,.72,.18,1)'});if(ui.renderPending)render();}}
 root.addEventListener('pointerup',async e=>{if(!pan||e.pointerId!==pan.pointerId)return;const p=pan;pan=null;clearTimeout(p.hold);if(p.type==='reorder'){await finishReorder(p);return;}const dx=e.clientX-p.x,dy=e.clientY-p.y;if(root.hasPointerCapture?.(e.pointerId))root.releasePointerCapture(e.pointerId);if(!p.active)return;ui.lastSwipe=Date.now();if(p.type==='task'){if(Math.abs(dx)<65||Math.abs(dx)<Math.abs(dy)*1.5){await cancelPan(p);return;}await cancelPan(p);if(!get(p.id))return;if(dx>0){if(['task','goal'].includes(get(p.id)?.kind)){actionTrigger=p.surface.querySelector('.task-title,[data-action=goal]');openEntry(p.id);}else openTransfer(p.id);}else{const t=get(p.id);if(t?.kind==='shopping'){ui.actionId=t.id;render();}else if(t?.kind==='task'){ui.actionId=t.id;render();}}return;}const signed=-p.direction*dx,width=p.motion?.width||innerWidth,commit=signed>width*.24||(signed>30&&-p.direction*p.velocity>.35);if(!commit){await cancelPan(p);return;}await slideTo(p.type,p.direction,p.changes,p.type==='back'?()=>ui.history.pop():null,p.motion);});
 function resetPan(){if(!pan)return;const p=pan;pan=null;clearTimeout(p.hold);if(p.type==='reorder')endReorder(p);p.hint?.remove();p.motion?.dispose();if(p.type==='task'&&p.surface)p.surface.style.transform='';}
 root.addEventListener('pointercancel',()=>{if(pan?.type==='reorder'&&pan.isTouch)return;if(pan){const p=pan;pan=null;cancelPan(p);}});
 root.addEventListener('lostpointercapture',e=>{if(e.target===root&&pan&&!(pan.type==='reorder'&&pan.isTouch)){const p=pan;pan=null;cancelPan(p);}});
 window.addEventListener('blur',resetPan);
 window.addEventListener('resize',resetPan);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)resetPan();});
 root.addEventListener('click',async e=>{
  if(ui.animating||Date.now()-ui.lastSwipe<350){e.preventDefault();return;}
  const b=e.target.closest('[data-action]')||(!e.target.closest('button,input,label')?e.target.closest('.task-row')?.querySelector('.task-title'):null);if(!b)return;const action=b.dataset.action,id=b.dataset.id;actionTrigger=b;
  try{
   switch(action){
    case'cloud-connect':openCloud();break;
    case'auth-email':openAuth();break;
    case'auth-reset':{const form=$('#supabase-login'),email=form?.elements.email;if(!email?.reportValidity())break;try{authPendingEmail=email.value.trim().toLowerCase();b.disabled=true;await sendPasswordReset(authPendingEmail);sheet('Проверь почту',`<p class="quiet">Если на ${esc(authPendingEmail)} открыт доступ, придёт письмо со ссылкой. Открой её, задай пароль, затем вернись в Daily.</p>${button('auth-email','Вернуться ко входу','class="primary"')}`);}catch(error){fieldError(form,'email',error.message,'auth-error');}finally{b.disabled=false;}break;}
    case'cloud-legacy':openLegacyCloud();break;
    case'cloud-apply':await applyCloud();break;
    case'cloud-code':if(cloud?.provider==='supabase'){sheet('Другое устройство','<p class="quiet">Открой Daily на другом устройстве и войди с той же почтой. Записи появятся после подключения.</p>');break;}try{sheet('Другое устройство','<p class="quiet">Готовим код…</p>');const p=await cloud.request('pair-create');pairCode=p.code;sheet('Другое устройство',`<p class="transfer-title">Введи код на другом устройстве</p><p class="quiet">Daily → Ещё → Настройки → Подключить синхронизацию</p><input class="connection-code pairing-code" readonly aria-label="Одноразовый код" value="${attrs(pairCode)}"><p class="quiet">Действует 10 минут и только один раз.</p>${button('cloud-copy','Скопировать код','class="primary"')}`);}catch(error){notify(error.message);closeSheet();}break;
    case'cloud-copy':try{await navigator.clipboard.writeText(pairCode);notify('Код скопирован');}catch{notify('Выдели код и скопируй вручную');}break;
    case'cloud-disconnect':if(cloud?.provider==='supabase'){await authClient().auth.signOut({scope:'local'}).catch(()=>{});localStorage.removeItem(AUTH_STORAGE_KEY);}prefs.syncProvider='';savePrefs();localStorage.removeItem(connectionKey(account));cloud=null;cloudConfig=null;localMode=true;render();notify('Синхронизация отключена. Записи остались на устройстве.');break;
    case'back':goBack();break;
    case'day':
     if(b.dataset.day){
      moveDay(b.dataset.day);
      if(e.detail===0)$('header .week .selected')?.focus({preventScroll:true});
     }else{moveDay(dayKey());window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}
     break;
    case'return-today':
     moveDay(dayKey());
     if(e.detail===0)$('header .week .selected')?.focus();
     break;
    case'week-prev':moveWeek(-1);break;case'week-next':moveWeek(1);break;
    case'month-prev':moveMonth(-1);break;case'month-next':moveMonth(1);break;
    case'calendar':visit('calendar',{month:ui.day.slice(0,7)});break;
    case'search':openSearch();break;
    case'search-shopping':{const item=get(id);visit('shopping',{shoppingCategory:item?.category||'home'});openShopping(id);break;}
    case'accent':if(ACCENTS.some(a=>a.value===b.dataset.value)){prefs.accent=b.dataset.value;savePrefs();applyAccent();render();}break;
    case'review-carried':visit('carried',{carriedImportant:false});break;
    case'review-important':visit('carried',{carriedImportant:true});break;
    case'day-focus':openDayFocus();break;
    case'focus-project':{const form=$('#day-focus-form');form.elements.projectId.value=id;form.elements.title.value=get(id).title;for(const b of form.querySelectorAll('[data-action=focus-project]'))b.setAttribute('aria-pressed',String(b.dataset.id===id));captureFormDraft(form);break;}
    case'focus-clear':{const form=$('#day-focus-form');if(await perform([{id:'day_'+ui.day,kind:'day',patch:{deleted:true}}],'Проект дня убран')){clearFormDraft(form);closeSheet();}break;}
    case'task-select':if(ui.sheet)closeSheet(false);toggleSelection(id);break;
    case'selection-cancel':ui.selected.clear();render();break;
    case'selection-all':
     for(const row of root.querySelectorAll('[data-row]')){
      if(row.closest('[hidden]'))continue;
      const task=get(row.dataset.row);
      if(task?.kind==='task'&&!task.done)ui.selected.add(task.id);
     }
     render();
     break;
    case'selection-move':openTransfer(selectedTasks().map(t=>t.id));break;
    case'search-clear':{ui.searchQuery='';ui.searchLimit=50;const input=$('[data-task-search]');input.value='';refreshSearch();input.focus({preventScroll:true});break;}
    case'search-more':ui.searchLimit+=50;refreshSearch();break;
    case'search-day':visit('day',{day:b.dataset.date,week:weekStart(b.dataset.date),followToday:b.dataset.date===dayKey()});break;
    case'task-flag':editTaskFlag(id);break;
    case'projects':visit('projects');break;case'project':visit('project',{projectId:id||''});break;
    case'day-block-toggle':toggleDayBlock(b,id);break;
    case'goal':visit('goal',{goalId:id});break;case'queue':visit('queue');break;
    case'more':visit('more');break;case'settings':visit('settings');break;
    case'reports':visit('reports',{reportDay:dayKey()});break;
    case'monthly':{const now=new Date();visit('reports',{period:'month',reportDay:now.getDate()===1?addDays(dayKey(),-1):dayKey()});break;}
    case'report-period':ui.period=b.dataset.value;render();break;
    case'report-prev':case'report-next':{const n=action==='report-next'?1:-1;if(ui.period==='month'){const[y,m]=ui.reportDay.split('-').map(Number);ui.reportDay=dayKey(new Date(y,m-1+n,1));}else ui.reportDay=addDays(ui.reportDay,n*(ui.period==='week'?7:1));render();break;}
    case'add':if(ui.screen==='shopping'){const input=$('#shopping-add textarea');input?.focus();input?.scrollIntoView({block:'center'});}else if(ui.screen==='wishes')openWish();else if(ui.screen==='projects')openProject();else openEntry();break;
    case'task':openTaskReader(id);break;
    case'reader-edit':{if(ui.sheet?.kind!=='task-reader')break;if(get(id)?.kind!=='task'){closeTaskPanel();notify('Задача больше недоступна.');break;}const target={id,origin:ui.sheet.readerOrigin};openEntry(id);ui.sheet.returnReader=target;break;}
    case'reader-move':{if(ui.sheet?.kind!=='task-reader')break;if(get(id)?.kind!=='task'){closeTaskPanel();notify('Задача больше недоступна.');break;}const target={id,origin:ui.sheet.readerOrigin};openTransfer(id);ui.sheet.returnReader=target;break;}
    case'task-progress':await toggleTaskProgress(id);break;
    case'task-toggle':await toggleTask(id);break;
    case'task-new-project':openEntry('',{projectId:ui.projectId,goalId:''});break;
    case'task-new-goal':openEntry('',{projectId:get(ui.goalId)?.projectId||'',goalId:ui.goalId,date:''});break;
    case'goal-new':openEntry('',{type:'goal',projectId:ui.projectId,goalId:''});break;
    case'goal-edit':openEntry(ui.goalId);break;
    case'goal-close':{const g=get(ui.goalId),progress=goalProgress(g,list('task'));if(progress.ready)await perform([{id:g.id,kind:'goal',patch:{closed:true,closedAt:Date.now(),closedDate:dayKey()}}],'Блок закрыт');break;}
    case'goal-reopen':await perform([{id:ui.goalId,kind:'goal',patch:{closed:false,closedAt:0,closedDate:''}}],'Блок возвращён в работу');break;
    case'step-confirm':confirmStep();break;
    case'steps-page':{ui.sheet.stepPage=(ui.sheet.stepPage||0)+Number(b.dataset.value)*stepCapacity();refreshSteps();break;}
    case'step-remove':{const d=ui.sheet.draft,i=Number(b.dataset.index);d.steps.splice(i,1);if(d.editingStep===i){delete d.editingStep;d.pendingStep='';$('#entry-form').elements.pendingStep.value='';}else if(d.editingStep>i)d.editingStep--;refreshSteps();break;}
    case'step-edit':editStep(Number(b.dataset.index));break;
    case'step-cancel':delete ui.sheet.draft.editingStep;ui.sheet.draft.pendingStep='';$('#entry-form').elements.pendingStep.value='';refreshSteps();break;
    case'steps-review':{const steps=ui.sheet.draft.steps||[];if(!steps.length){notify('Добавь первый шаг полем ниже');break;}openPicker(root,{kind:'steps',value:'',items:steps.map((text,i)=>({value:String(i),label:(i+1)+'. '+text})),onSelect:value=>editStep(Number(value))});break;}
    case'entry-type':switchEntry(b.dataset.value);break;
    case'date-strip-page':pageDateStrip(b);break;
    case'entry-date':{const f=$('#entry-form');f.elements.date.value=b.dataset.value;if(!b.dataset.value)f.elements.time.value='';updateEntry();break;}
    case'transfer-date':{const f=$('#transfer-form');openPicker(root,{kind:'date',value:f.elements.date.value,onSelect:value=>{if(!value){moveTask(ui.sheet.id,'');return;}f.elements.date.value=value;b.querySelector('span').textContent=dateShort(value);}});break;}
    case'entry-picker':entryPicker(b.dataset.field);break;
    case'entry-important':editDraftFlag();break;
    case'entry-save':await saveEntry();break;
    case'project-delete':{const p=get(id);sheet('Удалить проект?',`<p class="transfer-title">${esc(p.title)}</p><p class="quiet">Задачи и блоки сохранятся без проекта. Удаление можно отменить.</p>${button('delete','Удалить проект',`data-id="${id}" class="primary destructive"`)}${button('sheet-cancel','Оставить проект','class="secondary section"')}`);break;}
    case'project-color':{const f=$('#project-form');f.elements.color.value=b.dataset.value;for(const c of f.querySelectorAll('[data-action="project-color"]'))c.setAttribute('aria-pressed',String(c===b));break;}
    case'projects-sort':ui.projectSorting=!ui.projectSorting;render();break;
    case'project-order':{const projects=[...list('project')],from=projects.findIndex(p=>p.id===id),to=from+Number(b.dataset.offset);if(from<0||to<0||to>=projects.length)break;[projects[from],projects[to]]=[projects[to],projects[from]];await perform(projects.map((p,index)=>({id:p.id,kind:'project',patch:{order:index+1}})),'Порядок проектов сохранён');root.querySelector(`[data-action="project-order"][data-id="${id}"][data-offset="${b.dataset.offset}"]:not(:disabled)`)?.focus({preventScroll:true});break;}
    case'project-new':openProject();break;case'project-edit':openProject(ui.projectId);break;case'project-save':await saveProject();break;
    case'project-info':visit('info',{infoEditing:false});break;
    case'info-edit':ui.infoEditing=true;render();break;
    case'info-cancel':ui.infoEditing=false;render();break;
    case'important':editTaskFlag(id);break;
    case'swipe-close':ui.actionId='';render();break;
    case'move-task':await moveTask(id,b.dataset.day||'');break;
    case'delete':await remove(id);break;
    case'shopping':visit('shopping');break;case'shopping-category':ui.shoppingCategory=b.dataset.value;prefs.shoppingCategory=ui.shoppingCategory;savePrefs();render();break;
    case'shopping-edit':openShopping(id);break;case'shopping-save':await saveShopping();break;
    case'shopping-relocate':{const f=$('#shopping-edit');f.elements.category.value=f.elements.category.value==='repair'?'home':'repair';await saveShopping();break;}
    case'shopping-move':{const t=get(id);ui.actionId='';await perform([{id,kind:'shopping',patch:{category:t.category==='repair'?'home':'repair'}}],'Покупка перенесена');break;}
    case'shopping-clear':await perform(list('shopping').filter(t=>t.done&&(t.category||'home')===ui.shoppingCategory).map(t=>({id:t.id,kind:'shopping',patch:{deleted:true}})),'Купленное убрано');break;
    case'wishes':visit('wishes',{showWishDone:false});break;case'wishes-done':visit('wishes',{showWishDone:true});break;
    case'wish-open':openWishReader(id);break;
    case'wish-reader-edit':{const origin=ui.sheet?.readerOrigin;openWish(id);ui.sheet.returnWish={id,origin};break;}
    case'wish-share':openWishShare(id);break;
    case'wish-enrich':void enrichWish(id,true);break;case'wish-edit':openWish(id);break;case'wish-save':await saveWish();break;
    case'wish-toggle':{const w=get(id);if(await perform([{id,kind:'wish',patch:{done:!w.done,completedAt:w.done?0:Date.now()}}],w.done?'Возвращено в Вишлист':'Отмечено готовым'))closeSheet();break;}
    case'sheet-cancel':closeTaskPanel();break;case'undo':await undo();break;
    case'confirm-undo':closeSheet(false);await undo();break;
    case'sync-now':if(ui.authRequired){openCloud();break;}await syncNow();if(ui.sync==='error')notify(ui.syncError);else notify(localMode?'Сохранено на устройстве. Облачная синхронизация пока не подключена.':'Данные синхронизированы');break;
    case'backup':backup();break;
    case'retry-save':await retryFailedSave();break;
    case'draft-discard':{const form=b.closest('form'),s=ui.sheet,entry=form?.id==='entry-form';clearFormDraft(form);if(entry){prefs.taskDraft='';savePrefs();}if(s){const id=s.id,kind=s.kind,target=s.returnWish,reader=s.returnReader;closeSheet(false);if(entry)openEntry(id,{type:s.draft?.type||'task'});else if(form.id==='project-form')openProject(id);else if(form.id==='shopping-edit')openShopping(id);else if(form.id==='day-focus-form')openDayFocus();else if(form.id==='wish-form'||form.id==='wish-quick')openWish(id);if(ui.sheet){if(target)ui.sheet.returnWish=target;if(reader)ui.sheet.returnReader=reader;}}else render();break;}
    case'shake':await enableShake();break;
    case'install-info':sheet('Daily на устройстве',installBody());break;
   }
  }catch(error){console.error(error);notify('Не удалось выполнить действие. '+(error.message||''));}finally{actionTrigger=null;}
 });
 root.addEventListener('change',async e=>{
  const el=e.target;if(el.form){delete el.form.dataset.draftClean;captureFormDraft(el.form);}
  if(el.hasAttribute('data-search-scope')){ui.searchScope=el.value;ui.searchLimit=50;refreshSearch();return;}
  if(el.hasAttribute('data-cloud-file')){try{const file=el.files?.[0];if(!file)return;if(file.size>10000)throw Error('Неверный файл подключения');await checkCloud(JSON.parse(await file.text()));}catch(error){const box=$('#cloud-error');if(box)box.textContent=error.message;else notify(error.message);}return;}
  if(el.dataset.select){toggleSelection(el.dataset.select);return;}
  if(el.dataset.check){
   const restoreFocus=ui.screen==='day'&&document.activeElement===el&&el.matches(':focus-visible');
   const checkboxes=restoreFocus?[...root.querySelectorAll('.day-groups [data-check],.day-done [data-check]')]:[];
   const index=checkboxes.indexOf(el);
   const nextId=(checkboxes[index+1]||checkboxes[index-1])?.dataset.check;
   if(await toggleTask(el.dataset.check)&&restoreFocus){
    const next=nextId&&root.querySelector(`[data-check="${CSS.escape(nextId)}"]`);
    (next||root.querySelector('.day-complete,.day-plan-head h2'))?.focus();
   }
   return;
  }
  if(el.dataset.shopCheck){const t=get(el.dataset.shopCheck);await perform([{id:t.id,kind:'shopping',patch:{done:el.checked,completedAt:el.checked?Date.now():0}}],el.checked?'Куплено':'Возвращено в список');return;}
  if(el.closest('#entry-form')){
   const form=el.closest('form');if(el.name==='date'){form.elements.time.disabled=!el.value;if(!el.value)form.elements.time.value='';}
   if(el.name==='projectId'){const current=form.elements.goalId;if(current){current.innerHTML='<option value="">Без блока</option>'+options('goal','',g=>!g.closed&&(g.projectId||'')===el.value);}}
  }
 });
 root.addEventListener('input',e=>{const el=e.target;if(el.form){delete el.form.dataset.draftClean;captureFormDraft(el.form);}if(el.hasAttribute('data-task-search')){ui.searchQuery=el.value;ui.searchLimit=50;refreshSearch();return;}if(el.name==='title'&&el.form?.id==='day-focus-form'){el.form.elements.projectId.value='';for(const b of el.form.querySelectorAll('[data-action=focus-project]'))b.setAttribute('aria-pressed','false');}if(el.name==='symbol'&&el.form?.id==='project-form'){el.form.elements.logo.value='';$('#project-logo-preview').innerHTML='';}if(el.closest('#entry-form')&&ui.sheet?.draft)ui.sheet.draft={...ui.sheet.draft,...readForm()};if(el.name==='title'&&el.closest('#entry-form')&&!ui.sheet?.id&&ui.sheet?.draft?.type==='task'){prefs.taskDraft=el.value;savePrefs();}if(el.closest('#shopping-add')){prefs.shopDraft=el.value;savePrefs();}});
 const pendingForms=new WeakSet();
 root.addEventListener('submit',async e=>{
  e.preventDefault();const form=e.target;if(pendingForms.has(form))return;pendingForms.add(form);captureFormDraft(form);for(const el of form.querySelectorAll('[aria-invalid]')){el.removeAttribute('aria-invalid');el.removeAttribute('aria-describedby');}const submit=form.querySelector('[type=submit]'),wasDisabled=submit?.disabled;if(submit)submit.disabled=true;
  try{
   if(form.id==='task-search'){form.elements.query.blur();refreshSearch();}
   else if(form.id==='supabase-login'){try{authPendingEmail=form.elements.email.value.trim().toLowerCase();await passwordLogin(authPendingEmail,form.elements.password.value);await prepareSupabase();}catch(error){fieldError(form,'password',error.message,'auth-error');}}
   else if(form.id==='supabase-password'){try{await updatePassword(form.elements.password.value);await prepareSupabase();}catch(error){fieldError(form,'password',error.message,'auth-error');}}
   else if(form.id==='cloud-form'){const submit=form.querySelector('[type=submit]');submit.disabled=true;try{await checkCloud(form.elements.connection.value);}catch(error){fieldError($('#cloud-form'),'connection',error.message,'cloud-error');}finally{submit.disabled=false;}}
   else if(form.id==='wish-quick'){try{const values=parseWishInput(form.elements.text.value);const id=await create('wish',{...values,productTitle:'',image:'',price:0,currency:'RUB',extra:0,estimated:true,done:false,completedAt:0,status:values.url&&cloud?'loading':values.url?'manual':'ready'},'Добавлено в Вишлист');if(id){const form=$('#wish-quick');clearFormDraft(form);if(form)form.elements.text.value='';render();if(values.url&&cloud)void enrichWish(id);}}catch(error){fieldError($('#wish-quick'),'text',error.message,'wish-quick-error');}}
   else if(form.id==='day-focus-form')await saveDayFocus();
   else if(form.id==='entry-form')await saveEntry();
   else if(form.id==='project-form')await saveProject();
   else if(form.id==='shopping-edit')await saveShopping();
   else if(form.id==='wish-form')await saveWish();
   else if(form.id==='project-info-form'){const value=form.elements.info.value;if(await perform([{id:ui.projectId,kind:'project',patch:{info:value}}],'Информация сохранена')){clearFormDraft($('#project-info-form'));ui.infoEditing=false;render();}}
   else if(form.id==='wish-share-form'){const submit=form.querySelector('[type=submit]');submit.disabled=true;try{await shareWish(ui.sheet.id,{notes:form.elements.notes.checked,price:form.elements.price.checked,download:e.submitter?.value==='download'});}catch(error){$('#share-error').textContent=error.message;}finally{submit.disabled=false;}}
   else if(form.id==='transfer-form')await moveTask(ui.sheet.id,form.elements.date.value);
   else if(form.id==='shopping-add'){const lines=form.elements.title.value.split('\n').map(t=>t.replace(/^[-•*]\s*/,'').trim()).filter(Boolean);if(!lines.length)return;const changes=lines.map(title=>({id:'shopping_'+crypto.randomUUID(),kind:'shopping',patch:{createdAt:Date.now(),deleted:false,title,category:ui.shoppingCategory,done:false,completedAt:0}}));if(await perform(changes,'Добавлено покупок: '+lines.length)){clearFormDraft($('#shopping-add'));prefs.shopDraft='';savePrefs();render();}}
  }catch(error){console.error(error);notify(error.message||'Не удалось сохранить');}finally{pendingForms.delete(form);if(submit?.isConnected)submit.disabled=!!wasDisabled;}
 });
 window.addEventListener('pagehide',captureOpenDrafts);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)captureOpenDrafts();});
 window.addEventListener('beforeunload',e=>{captureOpenDrafts();if(ui.draftStorageError){e.preventDefault();e.returnValue='';}});
 root.addEventListener('error',e=>{if(e.target.tagName==='IMG'){const image=e.target,preview=image.closest('.wishlist-image');if(preview){preview.innerHTML=icon('image',32);return;}const box=image.closest('.wish-image'),item=image.closest('.wish');if(box)box.hidden=true;else image.remove();if(item){item.classList.remove('has-image');item.classList.add('text-only');}}},true);
 // Keep keyboard focus clear of the fixed bottom navigation on phones.
 root.addEventListener('focusin',e=>{
  const dock=$('[data-screen=day] nav'),target=e.target;
  if(!dock||!target.closest('[data-screen=day] main')||!target.matches(':focus-visible'))return;
  requestAnimationFrame(()=>{
   if(document.activeElement!==target)return;
   const nav=dock.getBoundingClientRect(),rect=target.getBoundingClientRect();
   if(nav.right>rect.left&&nav.left<rect.right&&rect.bottom>nav.top-10)
    window.scrollBy({top:rect.bottom-nav.top+10,behavior:'instant'});
  });
 });
 document.addEventListener('pointerdown',e=>{
  const tools=$('.day-tools[open]');
  if(tools&&!tools.contains(e.target))tools.open=false;
 });
 document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!ui.sheet){e.preventDefault();openSearch();return;}
  if(e.key==='Escape'){
   const tools=$('.day-tools[open]');
   if(ui.sheet)closeTaskPanel();
   else if(tools){tools.open=false;tools.querySelector('summary').focus();}
   else if(ui.selected.size){ui.selected.clear();render();}else if(ui.actionId){ui.actionId='';render();}else if(ui.history.length)goBack();return;}
  if(ui.sheet&&e.target.name==='pendingStep'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();confirmStep();return;}
  if(ui.sheet&&e.key==='Tab'){const focusables=Array.from($('.sheet').querySelectorAll('button:not([disabled]),input:not([disabled]),textarea,select,a[href],[tabindex="0"]')).filter(el=>el.offsetParent!==null);if(!focusables.length)return;const first=focusables[0],last=focusables.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
  if(isTyping()||ui.sheet)return;
  if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){const row=e.target.closest('[data-row]'),item=row&&get(row.dataset.row);if(['task','goal'].includes(item?.kind)&&!item.done&&!item.closed){e.preventDefault();const group=row.parentElement,rows=[...group.querySelectorAll(':scope > [data-row]')].filter(n=>['task','goal'].includes(get(n.dataset.row)?.kind)&&!get(n.dataset.row)?.done&&!get(n.dataset.row)?.closed),i=rows.indexOf(row),target=rows[i+(e.key==='ArrowUp'?-1:1)];if(target){if(e.key==='ArrowUp')target.before(row);else target.after(row);const ids=[...group.querySelectorAll(':scope > [data-row]')].map(n=>n.dataset.row).filter(id=>['task','goal'].includes(get(id)?.kind)&&!get(id)?.done&&!get(id)?.closed);perform(ids.map((id,n)=>({id,kind:get(id).kind,patch:{order:n+1}})),'Порядок сохранён').then(()=>root.querySelector(`[data-row="${item.id}"] .task-title`)?.focus({preventScroll:true}));}return;}}

  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo();}
  else if(!e.metaKey&&!e.ctrlKey&&e.key.toLowerCase()==='n'){e.preventDefault();openEntry();}
  else if(ui.screen==='day'&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();moveDay(addDays(ui.day,e.key==='ArrowRight'?1:-1));}
 });
 async function enableShake(){
  if(!window.DeviceMotionEvent){notify('На этом устройстве используй кнопку «Отменить»');return;}
  try{if(typeof DeviceMotionEvent.requestPermission==='function'){const status=await DeviceMotionEvent.requestPermission();if(status!=='granted'){notify('Разрешение на движение не получено');return;}}if(!shakeEnabled){window.addEventListener('devicemotion',onMotion);shakeEnabled=true;}notify('Отмена встряхиванием включена');render();}catch{notify('Не удалось включить. Кнопка отмены остаётся доступной.');}
 }
 function onMotion(event){const a=event.accelerationIncludingGravity;if(!a||a.x===null)return;const now=Date.now();if(lastAccel){const delta=Math.abs(a.x-lastAccel.x)+Math.abs(a.y-lastAccel.y)+Math.abs(a.z-lastAccel.z);if(delta>24&&now-lastPeak>120){shakePeaks=now-lastPeak<800?shakePeaks+1:1;lastPeak=now;if(shakePeaks>=2&&now-lastShake>2500&&ui.undo.length&&!ui.sheet){lastShake=now;shakePeaks=0;document.activeElement?.blur();window.getSelection()?.removeAllRanges();sheet('Отменить действие?',`<p class="transfer-title">${esc(ui.undo.at(-1).label)}</p>${button('confirm-undo','Отменить последнее действие','class="primary"')}${button('sheet-cancel','Оставить как есть','class="secondary section"')}`);}}}lastAccel={x:a.x,y:a.y,z:a.z};}
 function viewportChanged(){queueTaskPreviewOverflow();const v=window.visualViewport,height=v?.height||innerHeight;const safe=getComputedStyle(root),available=height-(parseFloat(safe.getPropertyValue('--safe-top'))||0)-(parseFloat(safe.getPropertyValue('--safe-bottom'))||0);root.dataset.compactViewport=String(available<440);root.dataset.tinyViewport=String(available<330);root.style.setProperty('--visual-height',height+'px');if(!v)return;root.style.setProperty('--keyboard-inset',Math.max(0,window.innerHeight-v.height-v.offsetTop)+'px');if(ui.sheet?.draft?.type==='goal'&&$('#block-steps'))refreshSteps();}window.visualViewport?.addEventListener('resize',viewportChanged);window.visualViewport?.addEventListener('scroll',viewportChanged);window.addEventListener('resize',viewportChanged);const taskPreviewResize=new ResizeObserver(queueTaskPreviewOverflow);taskPreviewResize.observe(root);viewportChanged();
 let handlingAuthRedirect=false;async function handleAuthRedirect(){if(handlingAuthRedirect)return;handlingAuthRedirect=true;try{const type=await consumeAuthRedirect();if(type==='invite'||type==='recovery')openPasswordSetup();else if(type)await prepareSupabase();}catch(error){notify(error.message);}finally{handlingAuthRedirect=false;}}window.addEventListener('hashchange',handleAuthRedirect);
 render();scheduleSync(100);void handleAuthRedirect();if(cloud&&navigator.onLine)for(const w of list('wish').filter(w=>w.status==='loading'))void enrichWish(w.id);
 window.addEventListener('online',()=>{scheduleSync(100);for(const w of list('wish').filter(w=>w.status==='loading'))enrichWish(w.id);});
 window.addEventListener('offline',()=>{ui.sync='offline';updateSync();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){if(ui.followToday&&ui.day!==dayKey()){ui.day=dayKey();ui.week=weekStart(ui.day);}scheduleSync(100);if(ui.screen==='day'&&!ui.sheet&&!isTyping())render();}});
 setInterval(()=>{if(document.visibilityState==='visible')syncNow();},30000);
 if('serviceWorker'in navigator&&((location.protocol==='https:'&&!['localhost','127.0.0.1'].includes(location.hostname))||new URL(location.href).searchParams.has('offline-test'))){
  navigator.serviceWorker.register('./sw.js?account='+encodeURIComponent(account)).then(reg=>{reg.update();navigator.serviceWorker.ready.then(()=>{ui.offlineReady=true;if(ui.screen==='settings'&&!ui.sheet)render();});}).catch(()=>notify('Офлайн-оболочка пока не сохранилась. Повтори открытие с интернетом.'));
 }
}
