/* StudyFlow — integrated local-first learning systems */
"use strict";

const SF_KEY = "studyflow-system-v1";
const SUBJECTS = ["未分類","英語","数学","国語","日本史","世界史","地理","公共","理科","情報","資格・検定","その他"];
const SUBJECT_COLORS = ["#74859f","#5eacff","#a78bfa","#ff9d79","#f4c563","#e797cc","#46d9bb","#8ac8ff","#5bdbc8","#b4a3ff","#e8bbff","#99a4bf"];
const SOUND_TYPES = ["chime","pulse","soft","custom","silent"];
const uid = () => globalThis.crypto?.randomUUID?.() || Date.now()+"-"+Math.random().toString(36).slice(2);
const validDate = k => typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k) && dateKey(new Date(k+"T12:00:00")) === k;
const durationText = n => n >= 60 ? Math.floor(n/60)+"時間"+(n%60 ? n%60+"分" : "") : n+"分";
const element = (tag, cls, content) => {
  const el = document.createElement(tag);
  if(cls) el.className=cls;
  if(content!==undefined) el.textContent=content;
  return el;
};
function validPrefs(raw) {
  if (!raw || typeof raw !== "object") raw={};
  return {
    exams: Array.isArray(raw.exams) ? raw.exams.filter(x=>x&&typeof x.id==="string"&&typeof x.name==="string"&&x.name.length<=60&&validDate(x.date)).slice(0,100) : [],
    focusSubject: SUBJECTS.includes(raw.focusSubject) ? raw.focusSubject : "未分類",
    manualSubject: SUBJECTS.includes(raw.manualSubject) ? raw.manualSubject : "未分類",
    focusAlarm: SOUND_TYPES.includes(raw.focusAlarm) ? raw.focusAlarm : "chime",
    breakAlarm: SOUND_TYPES.includes(raw.breakAlarm) ? raw.breakAlarm : "soft",
    volume: Number.isInteger(raw.volume) && raw.volume>=0&&raw.volume<=100 ? raw.volume : 50
  };
}
let prefs=validPrefs({});
try {prefs=validPrefs(JSON.parse(localStorage.getItem(SF_KEY)));} catch(e) {}
function savePrefs() {
  try {localStorage.setItem(SF_KEY,JSON.stringify(prefs)); return true;}
  catch(e){toast("設定を端末に保存できませんでした。");return false;}
}
let sfToastTimer;
function toast(message) {
  $("sfToast").textContent=message; $("sfToast").hidden=false;
  clearTimeout(sfToastTimer);sfToastTimer=setTimeout(()=>$("sfToast").hidden=true,3800);
}
let confirmResolver=null;
function askConfirm(title, message, action="続ける") {
  if(confirmResolver) return Promise.resolve(false);
  $("sfConfirmTitle").textContent=title;$("sfConfirmText").textContent=message;
  $("sfAccept").textContent=action;
  return new Promise(resolve=>{
    confirmResolver=resolve;$("sfConfirm").showModal();$("sfCancel").focus();
  });
}
function closeConfirm(value) {
  if(!confirmResolver)return;
  const resolver=confirmResolver;confirmResolver=null;$("sfConfirm").close();resolver(value);
}
$("sfCancel").addEventListener("click",()=>closeConfirm(false));
$("sfAccept").addEventListener("click",()=>closeConfirm(true));
$("sfConfirm").addEventListener("cancel",e=>{e.preventDefault();closeConfirm(false);});

for(const id of ["manualSubject","focusSubject","journalSubject","recordEditSubject"]) {
  for(const subject of SUBJECTS){const option=element("option","",subject);option.value=subject;$(id).append(option);}
}
for(const id of ["manualSubject","focusSubject"]) {
  $(id).value=prefs[id];$(id).addEventListener("change",()=>{prefs[id]=$(id).value;savePrefs();});
}
function addSubjectMinutes(day,subject,minutes) {
  const key=SUBJECTS.includes(subject)?subject:"未分類";
  if(!day.subjectMinutes || typeof day.subjectMinutes!=="object" || Array.isArray(day.subjectMinutes))day.subjectMinutes={};
  day.subjectMinutes[key]=(Number.isSafeInteger(day.subjectMinutes[key])?day.subjectMinutes[key]:0)+minutes;
}
function splitSubjects(day) {
  const total=Math.max(0,day?.studyMinutes||0);let remaining=total;
  const counts={};
  for(const name of SUBJECTS) {
    const count=day?.subjectMinutes?.[name];
    if(Number.isSafeInteger(count)&&count>0) { counts[name]=Math.min(remaining,count);remaining-=counts[name]; }
  }
  counts["未分類"]=(counts["未分類"]||0)+remaining;return counts;
}

// Calendar and analytics
let calendarMonth=new Date();calendarMonth.setDate(1);calendarMonth.setHours(12,0,0,0);
let calendarSelected=currentDate;
const weekdays=["日","月","火","水","木","金","土"];
function renderCalendar() {
  const grid=$("calendarGrid");grid.replaceChildren();
  $("calendarMonth").textContent=calendarMonth.getFullYear()+"年 "+(calendarMonth.getMonth()+1)+"月";
  for(const w of weekdays)grid.append(element("span","calendar-weekday",w));
  const first=new Date(calendarMonth);first.setDate(first.getDate()-first.getDay());
  for(let i=0;i<42;i++){
    const date=new Date(first);date.setDate(date.getDate()+i);const key=dateKey(date);
    const minutes=records[key]?.studyMinutes||0;
    const b=element("button","calendar-day",date.getDate());b.type="button";
    const heat=minutes===0?0:minutes<30?1:minutes<60?2:minutes<120?3:4;
    b.dataset.heat=heat;b.classList.toggle("outside",date.getMonth()!==calendarMonth.getMonth());
    b.classList.toggle("selected",key===calendarSelected);b.classList.toggle("today",key===currentDate);
    b.setAttribute("aria-label",key+" "+minutes+"分");b.setAttribute("aria-pressed",String(key===calendarSelected));
    b.addEventListener("click",()=>{calendarSelected=key;calendarMonth=new Date(date.getFullYear(),date.getMonth(),1,12);renderCalendar();});
    grid.append(b);
  }
  const day=records[calendarSelected]||emptyDay();
  const detail=$("calendarDetail");detail.replaceChildren(element("strong","",formatDate(calendarSelected)),element("span","",durationText(day.studyMinutes)+" · タスク "+day.tasks.filter(t=>t.done).length+"/"+day.tasks.length+" · 集中 "+(day.energySessions?.length||0)+"回"));
  if(day.goal) detail.append(element("small","",day.goal));
  $("editStudyRecord").hidden=calendarSelected>currentDate;
}
$("calendarPrev").addEventListener("click",()=>{calendarMonth.setMonth(calendarMonth.getMonth()-1);calendarSelected=dateKey(calendarMonth);renderCalendar();});
$("calendarNext").addEventListener("click",()=>{calendarMonth.setMonth(calendarMonth.getMonth()+1);calendarSelected=dateKey(calendarMonth);renderCalendar();});
function renderSubjectChart(){
  const period=$("subjectPeriod").value, since=period==="all"?"0000-00-00":shiftStudyDate(currentDate,1-Number(period));
  const sum=Object.fromEntries(SUBJECTS.map(x=>[x,0]));
  for(const [day,record] of Object.entries(records)){
    if(day<since||day>currentDate)continue;
    for(const [name,minutes] of Object.entries(splitSubjects(record)))sum[name]+=minutes;
  }
  const items=Object.entries(sum).filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]);
  const total=items.reduce((n,[,v])=>n+v,0);
  const chart=$("subjectChart");chart.replaceChildren();
  if(!total){chart.append(element("p","empty-message","勉強時間を記録すると、科目ごとの内訳が表示されます。"));return;}
  const strip=element("div","subject-strip");
  for(const [name,minutes] of items){const part=element("i");part.style.flexGrow=minutes;part.style.background=SUBJECT_COLORS[SUBJECTS.indexOf(name)];part.title=name+" "+durationText(minutes);strip.append(part);}
  chart.append(strip);
  for(const [name,minutes] of items){
    const row=element("div","subject-row"), dot=element("i");dot.style.background=SUBJECT_COLORS[SUBJECTS.indexOf(name)];
    row.append(dot,element("span","",name),element("strong","",durationText(minutes)),element("small","",Math.round(minutes/total*100)+"%"));
    chart.append(row);
  }
}
$("subjectPeriod").addEventListener("change",renderSubjectChart);
let recordEditKey=null;
$("editStudyRecord").addEventListener("click",()=>{
  recordEditKey=calendarSelected;
  const counts=splitSubjects(records[recordEditKey]);
  $("recordEditSubject").value=Object.keys(counts).find(k=>counts[k]>0)||"未分類";
  $("recordEditMinutes").value=counts[$("recordEditSubject").value]||0;
  $("recordEditDate").textContent=recordEditKey;$("recordEditMessage").textContent="";
  $("recordEditor").showModal();
});
$("recordEditSubject").addEventListener("change",()=>{$("recordEditMinutes").value=splitSubjects(records[recordEditKey])[$("recordEditSubject").value]||0;});
$("closeRecordEditor").addEventListener("click",()=>$("recordEditor").close());
$("recordEditForm").addEventListener("submit",e=>{
  e.preventDefault();refreshDay();
  const day=records[recordEditKey]||emptyDay(),value=Number($("recordEditMinutes").value),subject=$("recordEditSubject").value;
  if(!validDate(recordEditKey)||recordEditKey>currentDate||!Number.isInteger(value)||value<0||value>1440||!SUBJECTS.includes(subject))return;
  const counts=splitSubjects(day);counts[subject]=value;
  const total=Object.values(counts).reduce((sum,n)=>sum+n,0);
  if(total>1440 && total>=day.studyMinutes){$("recordEditMessage").textContent="1日の合計を1440分以下にしてください。";return;}
  day.studyMinutes=total;day.subjectMinutes=counts;records[recordEditKey]=day;if(recordEditKey===currentDate)data=day;saveData();renderAll();$("recordEditor").close();
  toast(storageAvailable?"勉強時間を修正しました":"修正を端末に保存できませんでした");
});

// Countdown
function dayDistance(to,from=currentDate) {return Math.round((Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000);}
function renderExams(){
  const list=$("examCards");list.replaceChildren();
  const exams=[...prefs.exams].sort((a,b)=>(dayDistance(a.date)<0)-(dayDistance(b.date)<0)||a.date.localeCompare(b.date));
  if(!exams.length)list.append(element("p","empty-message","テストや提出期限を登録すると、残りの日数がわかります。"));
  for(const exam of exams){
    const days=dayDistance(exam.date),card=element("article","exam-card");
    const time=element("div","exam-days",days>0?String(days):days===0?"今日":"終了");time.classList.toggle("exam-urgent",days>=0&&days<=7);
    if(days>0)time.append(element("small","","日"));
    const content=element("div","exam-info");content.append(element("strong","",exam.name),element("small","",exam.date+" · "+(days>0?"あと"+days+"日":days===0?"予定当日":"過去の予定")));
    const remove=element("button","sf-icon-button","×");remove.type="button";remove.setAttribute("aria-label",exam.name+"を削除");
    remove.addEventListener("click",async()=>{if(await askConfirm("予定を削除しますか？",exam.name,"削除する")){prefs.exams=prefs.exams.filter(x=>x.id!==exam.id);savePrefs();renderExams();}});
    card.append(time,content,remove);list.append(card);
  }
}
$("examDate").min=currentDate;$("examDate").value=shiftStudyDate(currentDate,7);
$("examForm").addEventListener("submit",e=>{
  e.preventDefault();refreshDay();const name=$("examName").value.trim(),date=$("examDate").value;
  if(!name||!validDate(date)||date<currentDate){toast("名前と今日以降の日付を入力してください。");return;}
  if(prefs.exams.length>=100){toast("予定は100件までです。");return;}
  prefs.exams.push({id:uid(),name,date});savePrefs();renderExams();$("examName").value="";$("examDetails").open=false;toast("予定を追加しました");
});

// Progress is calculated from actual records, not clicks, and remains consistent after import.
function learningMetrics(){
  const days=Object.entries(records).filter(([key])=>key<=currentDate).map(([,day])=>day);
  const minutes=days.reduce((n,d)=>n+d.studyMinutes,0);
  const tasks=days.reduce((n,d)=>n+d.tasks.filter(t=>t.done).length,0);
  const sessions=new Set(days.flatMap(d=>Array.isArray(d.energySessions)?d.energySessions:[])).size;
  const xp=minutes+tasks*10;
  // thresholds: 100, 150, 200... XP per successive level
  const level=Math.max(1,Math.floor((-75+Math.sqrt(5625+100*xp))/50)+1);
  const threshold=l=>25*(l-1)*(l+2);
  const within=xp-threshold(level), goal=threshold(level+1)-threshold(level);
  return {minutes,tasks,sessions,studyDays:days.filter(d=>d.studyMinutes>0).length,best:calculateBestStreak(),xp,level,within,goal};
}
const badgeDefs=[
  ["✦","最初の一歩","勉強時間を初めて記録","minutes",1,"#7dbbff"],
  ["⚡","集中の始まり","集中タイマーを1回完了","sessions",1,"#c1a1ff"],
  ["✓","タスクマスター","タスク10件を完了","tasks",10,"#64e4bd"],
  ["◷","積み重ね","累計10時間の学習","minutes",600,"#6eb9ff"],
  ["◆","習慣の芽","連続3日勉強","best",3,"#ffab68"],
  ["✹","一週間の軌跡","連続7日勉強","best",7,"#ff9c59"],
  ["✧","AZURE","連続30日勉強","best",30,"#51d2ff"],
  ["✹","PHANTOM","連続100日勉強","best",100,"#c093ff"],
  ["♛","LEGEND","連続365日勉強","best",365,"#ffe085"],
  ["◇","学びの探究者","勉強した日が30日","studyDays",30,"#60ddc7"],
  ["✺","集中の達人","集中タイマー50回完了","sessions",50,"#b892ff"],
  ["✷","百時間の証","累計100時間の学習","minutes",6000,"#f5cf72"]
];
let lastLevel=null,lastUnlocked=null;
function renderAchievements(announce=false){
  const m=learningMetrics(), title=m.level>=30?"学びの先駆者":m.level>=15?"集中の探究者":m.level>=8?"習慣の職人":m.level>=3?"成長する挑戦者":"学びの旅人";
  $("quickLevel").textContent="LEVEL "+String(m.level).padStart(2,"0");
  $("quickXP").textContent=m.xp.toLocaleString("ja-JP")+" XP · 成長を確認";
  $("levelNumber").textContent=String(m.level).padStart(2,"0");$("levelTitle").textContent=title;
  $("totalXP").textContent=m.xp.toLocaleString("ja-JP");$("xpBar").style.width=Math.max(0,Math.min(100,100*m.within/m.goal))+"%";
  $("xpProgress").setAttribute("aria-valuemin","0");$("xpProgress").setAttribute("aria-valuemax",m.goal);$("xpProgress").setAttribute("aria-valuenow",m.within);
  $("xpRemaining").textContent="次のレベルまで "+(m.goal-m.within).toLocaleString("ja-JP")+" XP";
  $("allTime").textContent=durationText(m.minutes);$("allDays").textContent=m.studyDays+"日";$("allSessions").textContent=m.sessions+"回";
  const grid=$("badgeGrid");grid.replaceChildren();let unlocked=0;
  for(const [symbol,name,desc,key,target,color] of badgeDefs){
    const value=Math.min(m[key],target), earned=value>=target;if(earned)unlocked++;
    const card=element("article","badge-card"+(earned?" earned":""));card.style.setProperty("--badge-color",color);
    const icon=element("div","badge-emblem",symbol);
    card.append(icon,element("strong","",name),element("small","",desc),element("span","badge-state",earned?"達成済み":value+" / "+target));
    const progress=element("div","badge-progress"),bar=element("i");bar.style.width=(100*value/target)+"%";progress.append(bar);card.append(progress);grid.append(card);
  }
  $("badgeCount").textContent=unlocked+" / "+badgeDefs.length;
  if(announce && lastLevel!==null && m.level>lastLevel)toast("⚡ LEVEL UP！ レベル "+m.level+" に到達");
  else if(announce && lastUnlocked!==null && unlocked>lastUnlocked)toast("✦ 新しい実績を達成しました！");
  lastLevel=m.level;lastUnlocked=unlocked;
}
function renderQuick(){ $("quickTimer").textContent=energyRunning ? "タイマー作動中" : energyModes.focus.minutes+"分の集中"; }
function refreshDay(){
  const today=dateKey();if(today===currentDate)return;
  currentDate=today;data=records[today]||(records[today]=emptyDay());
  $("todayDate").textContent=new Date().toLocaleDateString("ja-JP",{year:"numeric",month:"long",day:"numeric",weekday:"long"});
  $("examDate").min=today;$("journalDate").max=today;
  calendarMonth=new Date();calendarMonth.setDate(1);calendarSelected=today;
  renderAll();
}
function renderAll(){
  renderTasks();renderStudyTime();renderGoal();renderChart();renderHistory();renderEnergySessions();renderCalendar();renderExams();renderSubjectChart();renderAchievements();renderQuick();
}
const originalSaveData=saveData;
saveData=function(){originalSaveData();renderAchievements(true);renderCalendar();renderSubjectChart();};
const originalSwitch=switchAppTab;
switchAppTab=function(name){refreshDay();originalSwitch(name);renderQuick();if(name==="records"){renderCalendar();renderSubjectChart();}if(name==="achievements")renderAchievements();if(name==="journal")renderJournals();};
document.querySelectorAll("[data-open-tab]").forEach(b=>b.addEventListener("click",()=>switchAppTab(b.dataset.openTab)));
setInterval(()=>{refreshDay();renderQuick();},10000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden){refreshDay();if(energyRunning)tickEnergyTimer();renderQuick();}});

// Local media database. No uploads or account required.
const DB_NAME="studyflow-media-v1";
let dbPromise=null;
function openMedia(){
  if(dbPromise)return dbPromise;
  dbPromise=new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(new Error("IndexedDB unavailable"));return;}
    const req=indexedDB.open(DB_NAME,1);
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains("assets"))req.result.createObjectStore("assets",{keyPath:"id"});};
    req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();dbPromise=null;};resolve(req.result);};
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(new Error("Database blocked"));
  }).catch(e=>{dbPromise=null;throw e;});
  return dbPromise;
}
async function mediaOp(operation,mode="readonly"){
  const db=await openMedia();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("assets",mode),store=tx.objectStore("assets");let req;
    try{req=operation(store);}catch(e){tx.abort();reject(e);return;}
    tx.oncomplete=()=>resolve(req?.result);
    tx.onerror=()=>reject(tx.error||new Error("Media storage failed"));
    tx.onabort=()=>reject(tx.error||new Error("Media storage cancelled"));
  });
}
const getAssets=()=>mediaOp(s=>s.getAll());
const putAsset=item=>mediaOp(s=>s.put(item),"readwrite");
const deleteAsset=id=>mediaOp(s=>s.delete(id),"readwrite");
function replaceAssets(items){return mediaOp(s=>{s.clear();for(const item of items)s.put(item);},"readwrite");}

let journalRows=[],photoBlob=null,previewURL=null,journalURLs=[],journalVersion=0,photoVersion=0,editingJournal=null;
$("journalDate").max=currentDate;$("journalDate").value=currentDate;
function clearPhoto(){
  photoVersion++;
  photoBlob=null;$("journalPhoto").value="";$("photoPreview").hidden=true;$("clearPhoto").hidden=true;
  if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;$("photoPreview").removeAttribute("src");
}
$("choosePhoto").addEventListener("click",()=>$("journalPhoto").click());
$("clearPhoto").addEventListener("click",clearPhoto);
function cancelJournalEdit(){
  editingJournal=null;clearPhoto();$("journalText").value="";$("journalDate").value=currentDate;
  $("journalSave").textContent="日記を保存";$("cancelJournalEdit").hidden=true;
}
$("cancelJournalEdit").addEventListener("click",cancelJournalEdit);
function editJournal(row){
  editingJournal=row;clearPhoto();$("journalDate").value=row.date;$("journalSubject").value=row.subject;$("journalText").value=row.text;
  if(row.blob){photoBlob=row.blob;previewURL=URL.createObjectURL(row.blob);$("photoPreview").src=previewURL;$("photoPreview").hidden=false;$("clearPhoto").hidden=false;}
  $("journalSave").textContent="日記を更新";$("cancelJournalEdit").hidden=false;$("journalMessage").textContent="";$("journalText").focus();
}
async function compressPhoto(file){
  if(!file.type.startsWith("image/")||file.size>25*1024*1024)throw new Error("25MB以下の画像を選んでください。");
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    const scale=Math.min(1,1600/Math.max(img.width,img.height));const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.83));if(!blob)throw new Error("画像を変換できません。");return blob;
  }finally{URL.revokeObjectURL(url);}
}
$("journalPhoto").addEventListener("change",async e=>{
  const file=e.target.files[0];if(!file)return;clearPhoto();const token=photoVersion;
  $("journalSave").disabled=true;$("journalMessage").textContent="写真を準備中…";
  try{const blob=await compressPhoto(file);if(token!==photoVersion)return;photoBlob=blob;previewURL=URL.createObjectURL(blob);$("photoPreview").src=previewURL;$("photoPreview").hidden=false;$("clearPhoto").hidden=false;$("journalMessage").textContent="";}
  catch(err){$("journalMessage").textContent="写真を読み込めませんでした。JPEG、PNGなどの画像を選んでください。";}
  finally{$("journalSave").disabled=false;}
});
$("journalForm").addEventListener("submit",async e=>{
  e.preventDefault();refreshDay();
  const date=$("journalDate").value,subject=$("journalSubject").value,text=$("journalText").value.trim();
  if(!validDate(date)||date>currentDate||(!text&&!photoBlob)){$("journalMessage").textContent="日付を確認し、メモまたは写真を追加してね。";return;}
  $("journalSave").disabled=true;
  try{
    const row={id:editingJournal?.id||uid(),kind:"journal",date,subject,text,createdAt:editingJournal?.createdAt||Date.now(),blob:photoBlob};
    await putAsset(row);cancelJournalEdit();$("journalMessage").textContent="日記を保存しました。";await loadMedia();toast("日記を保存しました");
  }catch(error){$("journalMessage").textContent="日記を保存できませんでした。端末の空き容量やブラウザ設定を確認してね。";}
  finally{$("journalSave").disabled=false;}
});
function renderJournals(){
  journalURLs.forEach(URL.revokeObjectURL);journalURLs=[];const list=$("journalList");list.replaceChildren();
  $("journalCount").textContent=journalRows.length+" 件";
  if(!journalRows.length){list.append(element("p","empty-message","まだ日記がありません。今日の学びから残してみよう。"));return;}
  for(const row of [...journalRows].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt-a.createdAt)){
    const card=element("article","journal-card");
    if(row.blob instanceof Blob){const img=element("img","journal-image");img.alt="学習日記の写真";img.loading="lazy";img.src=URL.createObjectURL(row.blob);journalURLs.push(img.src);card.append(img);}
    const content=element("div","journal-body"),head=element("div","journal-head");
    head.append(element("small","journal-date",row.date),element("span","journal-tag",row.subject));
    const edit=element("button","sf-icon-button journal-edit","✎");edit.type="button";edit.setAttribute("aria-label","日記を編集");edit.addEventListener("click",()=>editJournal(row));
    const remove=element("button","sf-icon-button","×");remove.type="button";remove.setAttribute("aria-label","日記を削除");
    remove.addEventListener("click",async()=>{if(!await askConfirm("日記を削除しますか？","写真とメモが削除されます。","削除する"))return;try{await deleteAsset(row.id);if(editingJournal?.id===row.id)cancelJournalEdit();await loadMedia();toast("日記を削除しました");}catch(e){toast("日記を削除できませんでした");}});
    head.append(edit,remove);content.append(head);if(row.text)content.append(element("p","journal-text",row.text));card.append(content);list.append(card);
  }
}

// Distinct non-musical notification tones; custom local audio/video can be previewed.
let alarmAsset=null,audioCtx=null,activeOscillators=[],activeGain=null,mediaURL=null;
const alarmPlayer=document.createElement("audio");alarmPlayer.preload="none";alarmPlayer.hidden=true;document.body.append(alarmPlayer);
let alarmStopTimer=null;
function stopAlarm(){
  clearTimeout(alarmStopTimer);
  for(const o of activeOscillators){try{o.stop();}catch(e){}}
  activeOscillators=[];if(activeGain){try{activeGain.disconnect();}catch(e){}activeGain=null;}
  alarmPlayer.pause();alarmPlayer.removeAttribute("src");alarmPlayer.load();if(mediaURL)URL.revokeObjectURL(mediaURL);mediaURL=null;
}
async function unlockAudio(){
  try{if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==="suspended")await audioCtx.resume();return audioCtx;}
  catch(e){return null;}
}
async function playAlarm(mode,preview=false){
  stopAlarm();
  const type=prefs[mode==="focus"?"focusAlarm":"breakAlarm"];if(type==="silent"||prefs.volume===0){if(preview)$("alarmMessage").textContent="音なし";return;}
  if(type==="custom"){
    if(!alarmAsset?.blob){$("alarmMessage").textContent="カスタム音声を選んでください。";if(preview)return;return playBuiltIn("chime");}
    mediaURL=URL.createObjectURL(alarmAsset.blob);alarmPlayer.src=mediaURL;alarmPlayer.volume=prefs.volume/100;
    try{await alarmPlayer.play();alarmStopTimer=setTimeout(stopAlarm,12000);if(preview)$("alarmMessage").textContent="試聴中（最大12秒）";}
    catch(e){$("alarmMessage").textContent="音声を再生できません。このブラウザで再生できる形式か確認してください。";if(!preview)await playBuiltIn("chime");}
  } else {await playBuiltIn(type);if(preview)$("alarmMessage").textContent="通知音を試聴しました。";}
}
async function playBuiltIn(type){
  const ctx=await unlockAudio();if(!ctx||ctx.state!=="running"){ $("alarmMessage").textContent="音声の再生には画面上で一度操作が必要です。";return; }
  const master=ctx.createGain();activeGain=master;master.gain.value=prefs.volume/100*0.18;master.connect(ctx.destination);
  // Repeated short alert pulses, deliberately not a melody.
  const pattern=type==="pulse"?{hz:880,starts:[0,.22,.44],length:.12}:type==="soft"?{hz:440,starts:[0,.36],length:.27}:{hz:660,starts:[0,.46],length:.28};
  for(const offset of pattern.starts){
    const oscillator=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+offset+.02;
    oscillator.type=type==="pulse"?"triangle":"sine";oscillator.frequency.value=pattern.hz;
    gain.gain.setValueAtTime(.001,t);gain.gain.exponentialRampToValueAtTime(1,t+.018);gain.gain.exponentialRampToValueAtTime(.001,t+pattern.length);
    oscillator.connect(gain);gain.connect(master);oscillator.start(t);oscillator.stop(t+pattern.length+.015);activeOscillators.push(oscillator);
  }
}
function renderAlarmSettings(){
  $("focusAlarm").value=prefs.focusAlarm;$("breakAlarm").value=prefs.breakAlarm;$("alarmVolume").value=prefs.volume;$("volumeLabel").textContent=prefs.volume+"%";
  $("alarmFileName").textContent=alarmAsset?"保存済み: "+alarmAsset.name:"カスタム音声は未設定";$("removeAlarm").disabled=!alarmAsset;
}
for(const id of ["focusAlarm","breakAlarm"]){$(id).addEventListener("change",()=>{prefs[id]=$(id).value;savePrefs();stopAlarm();});}
$("alarmVolume").addEventListener("input",()=>{prefs.volume=Number($("alarmVolume").value);$("volumeLabel").textContent=prefs.volume+"%";alarmPlayer.volume=prefs.volume/100;if(activeGain)activeGain.gain.value=prefs.volume/100*.18;});
$("alarmVolume").addEventListener("change",savePrefs);
$("stopPreview").addEventListener("click",()=>{stopAlarm();$("alarmMessage").textContent="試聴を停止しました。";});
$("previewFocus").addEventListener("click",()=>playAlarm("focus",true));$("previewBreak").addEventListener("click",()=>playAlarm("short",true));
$("chooseAlarm").addEventListener("click",()=>$("alarmFile").click());
$("alarmFile").addEventListener("change",async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(!/^(audio|video)\//.test(file.type)||file.size>20*1024*1024)throw Error("20MB以下の音声・動画を選んでください。");
    const item={id:"custom-alarm",kind:"alarm",name:file.name.slice(0,200),blob:file};
    await putAsset(item);alarmAsset=item;prefs.focusAlarm="custom";savePrefs();renderAlarmSettings();$("alarmMessage").textContent="カスタム音声を保存しました。試聴で再生を確認してください。";
  }catch(err){$("alarmMessage").textContent="音声を保存できませんでした。20MB以下の対応ファイルを選んでください。";}
  finally{e.target.value="";}
});
$("removeAlarm").addEventListener("click",async()=>{
  if(!await askConfirm("カスタム音声を削除しますか？","標準通知音に戻ります。","削除する"))return;
  try{stopAlarm();await deleteAsset("custom-alarm");alarmAsset=null;if(prefs.focusAlarm==="custom")prefs.focusAlarm="chime";if(prefs.breakAlarm==="custom")prefs.breakAlarm="soft";savePrefs();renderAlarmSettings();}catch(e){toast("音声を削除できませんでした");}
});
$("energyStart").addEventListener("click",()=>{unlockAudio();renderQuick();});
$("saveEnergySettings").addEventListener("click",renderQuick);
function onTimerFinished(result){
  playAlarm(energyMode).catch(()=>{});renderQuick();
  if(result){showFocusComplete(result);return;}
  if(energyMode!=="focus"){
    if(!$("energyConfirmModal").hidden)closeEnergyConfirm();
    if(!$("breakComplete").open)$("breakComplete").showModal();
  }
}
$("nextFocus").addEventListener("click",()=>{stopAlarm();$("breakComplete").close();switchAppTab("focus");setEnergyMode("focus",true);saveEnergyState();});
$("breakClose").addEventListener("click",()=>{stopAlarm();$("breakComplete").close();});
$("breakComplete").addEventListener("cancel",()=>stopAlarm());focusComplete.addEventListener("close",stopAlarm);
async function loadMedia(){
  const version=++journalVersion;
  try{
    const assets=await getAssets();if(version!==journalVersion)return;
    journalRows=assets.filter(a=>a.kind==="journal");alarmAsset=assets.find(a=>a.id==="custom-alarm")||null;
    renderJournals();renderAlarmSettings();
  }catch(e){$("journalMessage").textContent="このブラウザでは写真・音声の保存が使えない場合があります。";$("alarmMessage").textContent="カスタム音声の保存先を開けませんでした。";}
}

// Full backup, compatible with StudyFlow v2 JSON exports.
// Assets use base64 only inside the exported file; normal storage is binary IndexedDB.
function blobToBase64(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});}
async function serializeAsset(asset){
  const {blob,...meta}=asset;return {...meta,media:blob?{type:blob.type,base64:await blobToBase64(blob)}:null};
}
function deserializeAsset(asset){
  if(!asset||typeof asset.id!=="string"||asset.id.length>150)throw Error("Invalid asset");
  let blob=null;
  if(asset.media!==null&&asset.media!==undefined){
    const m=asset.media;if(typeof m.base64!=="string"||typeof m.type!=="string"||m.base64.length>28*1024*1024)throw Error("Invalid media");
    const binary=atob(m.base64);const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));blob=new Blob([bytes],{type:m.type});
  }
  if(asset.kind==="alarm"&&asset.id==="custom-alarm"&&typeof asset.name==="string"&&blob&&/^(audio|video)\//.test(blob.type)&&blob.size<=20*1024*1024)return {id:asset.id,kind:"alarm",name:asset.name.slice(0,200),blob};
  if(asset.kind==="journal"&&asset.id!=="custom-alarm"&&validDate(asset.date)&&SUBJECTS.includes(asset.subject)&&typeof asset.text==="string"&&asset.text.length<=1000&&Number.isFinite(asset.createdAt)&&(!blob||(/^image\/(jpeg|png|webp)$/.test(blob.type)&&blob.size<=10*1024*1024)))return {id:asset.id,kind:"journal",date:asset.date,subject:asset.subject,text:asset.text,createdAt:asset.createdAt,blob};
  throw Error("Invalid asset");
}
function settingsSnapshot(){return Object.fromEntries(Object.entries(energyModes).map(([key,mode])=>[key,mode.minutes]));}
function validTimerSettings(s){return s&&["focus","short","long"].every(k=>Number.isInteger(s[k])&&s[k]>=1&&s[k]<=(k==="focus"?120:60));}
$("exportButton").addEventListener("click",async()=>{
  $("exportButton").disabled=true;$("backupMessage").textContent="バックアップを準備中…";
  try{
    let assets=null,warning="";
    try{assets=await Promise.all((await getAssets()).map(serializeAsset));}catch(e){warning=" ※写真・音声は読み込めなかったため含まれていません。";}
    const payload={app:"StudyFlow",version:3,exportedAt:new Date().toISOString(),records,prefs,timerSettings:settingsSnapshot(),assets};
    const blob=new Blob([JSON.stringify(payload)],{type:"application/json"});
    const url=URL.createObjectURL(blob),link=element("a");link.href=url;link.download="studyflow-backup-"+currentDate+".json";document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    $("backupMessage").textContent="バックアップを書き出しました。"+warning;
  }catch(e){$("backupMessage").textContent="書き出せませんでした。端末の空き容量を確認してください。";}
  finally{$("exportButton").disabled=false;}
});
$("importButton").addEventListener("click",()=>$("importFile").click());
$("importFile").addEventListener("change",async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(file.size>150*1024*1024)throw Error("大きすぎるファイル");
    const parsed=JSON.parse(await file.text());
    if(!validRecords(parsed.records)||!Object.keys(parsed.records).every(validDate))throw Error("Invalid records");
    const isV3=parsed.app==="StudyFlow"&&parsed.version===3;
    let assets=null;if(isV3&&parsed.assets!==null&&!Array.isArray(parsed.assets))throw Error("Invalid backup media");if(isV3&&Array.isArray(parsed.assets)){assets=parsed.assets.map(deserializeAsset);if(new Set(assets.map(a=>a.id)).size!==assets.length)throw Error("Duplicate assets");}
    if(energyRunning||(energySessionId&&energyRemaining>0)){$("backupMessage").textContent="タイマーを終了またはリセットしてから読み込んでください。";return;}
    const message=assets!==null?"現在の勉強記録・日記・音声・設定がバックアップの内容に置き換わります。先に現在のデータの書き出しをおすすめします。":"現在の勉強記録が置き換わります。写真・音声はそのまま残ります。先に現在のデータを書き出すことをおすすめします。";
    if(!await askConfirm("バックアップを読み込みますか？",message,"読み込む"))return;
    const oldRecords=localStorage.getItem(STORAGE_KEY),oldPrefs=localStorage.getItem(SF_KEY),oldSettings=localStorage.getItem(ENERGY_SETTINGS_KEY);
    const nextPrefs=isV3?validPrefs(parsed.prefs):prefs;
    const nextSettings=isV3&&validTimerSettings(parsed.timerSettings)?parsed.timerSettings:settingsSnapshot();
    try{
      localStorage.setItem(STORAGE_KEY,JSON.stringify(parsed.records));
      localStorage.setItem(SF_KEY,JSON.stringify(nextPrefs));
      localStorage.setItem(ENERGY_SETTINGS_KEY,JSON.stringify(nextSettings));
      if(assets!==null)await replaceAssets(assets);
    }catch(error){
      // Restore the original text stores if media transaction failed.
      for(const [key,value] of [[STORAGE_KEY,oldRecords],[SF_KEY,oldPrefs],[ENERGY_SETTINGS_KEY,oldSettings]])try{value===null?localStorage.removeItem(key):localStorage.setItem(key,value);}catch(_){}
      throw error;
    }
    records=parsed.records;data=records[currentDate]||(records[currentDate]=emptyDay());prefs=nextPrefs;storageAvailable=true;saveMessage="";
    for(const [key,value] of Object.entries(nextSettings))energyModes[key].minutes=value;
    for(const id of ["manualSubject","focusSubject"])$(id).value=prefs[id];
    resetEnergyTimer();saveEnergyState();renderEnergySettings();updateEnergySaveButton();cancelJournalEdit();
    await loadMedia();renderAll();$("backupMessage").textContent="バックアップを読み込みました。";toast("バックアップを復元しました");
  }catch(error){$("backupMessage").textContent="読み込めませんでした。バックアップの形式・保存容量を確認してください。";console.warn(error);}
  finally{e.target.value="";}
});

// Cross-tab record updates (timer sessions should be controlled in a single tab).
window.addEventListener("storage",e=>{
  if(e.key===STORAGE_KEY&&e.newValue){try{const updated=JSON.parse(e.newValue);if(validRecords(updated)){records=updated;data=records[currentDate]||(records[currentDate]=emptyDay());renderAll();}}catch(error){}}
});

// Initial state restore only after controls and new systems are ready.
renderAlarmSettings();renderAll();restoreEnergyState();renderQuick();loadMedia();
