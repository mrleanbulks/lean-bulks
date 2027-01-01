'use strict';
const PLAN=[{name:'Upper A',focus:'Chest emphasis',day:'Mon',ex:[['Incline dumbbell press',3,'6–10',150],['Chest-supported row',3,'8–12',120],['Flat machine chest press',2,'8–12',120],['Lat pulldown',2,'8–12',120],['Cable lateral raise',3,'12–20',60],['Incline dumbbell curl',2,'10–15',75,'A'],['Overhead cable triceps extension',2,'10–15',75,'A']]},{name:'Lower A',focus:'Quads & abs',day:'Tue',ex:[['Hack squat',3,'6–10',150],['Seated leg curl',3,'10–15',90],['Leg press',2,'10–15',120],['Leg extension',2,'12–15',60],['Standing calf raise',2,'10–15',75,'A'],['Weighted cable crunch',3,'10–15',75,'A']]},{name:'Upper B',focus:'Back & shoulders',day:'Thu',ex:[['Neutral-grip lat pulldown',3,'8–12',120],['Incline machine press',3,'8–12',120],['Seated cable row',2,'8–12',120],['Cable chest fly',2,'10–15',90],['Cable lateral raise',3,'12–20',75,'A'],['Reverse pec deck',2,'12–20',75,'A'],['Preacher curl',1,'10–15',75,'B'],['Triceps pushdown',1,'10–15',75,'B']]},{name:'Lower B',focus:'Posterior chain & abs',day:'Fri',ex:[['Bulgarian split squat',3,'8–12',120],['Weighted 45° back extension',3,'10–15',90],['Lying leg curl',3,'10–15',90],['Seated calf raise',2,'12–20',75,'A'],['Hanging leg raise',3,'10–15',75,'A']]}];
const KEY='lean-bulks-preview-v1', $=id=>document.getElementById(id);const today=()=>{let d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};const fresh=()=>({version:1,sessions:{},body:[],prefs:{goal:null,autoTimer:true},lastView:{}});let state=fresh(),selectedProgram='starter',mode='locked',client=null,account=null,revision=0,dirty=false,saveJob=null,saveDelay=null,conflict=false,authMode='login',recovering=false,authEpoch=0,loadingUid=null;let date=today(),day=0,view='workout',timerEnd=0,timerHandle=null,toastHandle=null;const scheduled=()=>{let d=new Date(date+'T12:00:00').getDay(), p=currentPlan();let i=p.findIndex(x=>x.day===['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d]);return i<0?0:i};day=Number.isInteger(state.lastView?.day)&&state.lastView.date===date?state.lastView.day:scheduled();if(day<0||day>=currentPlan().length)day=0;
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}function fmtDate(s){return new Date(s+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}function number(n){return Number(n).toLocaleString(undefined,{maximumFractionDigits:1})}function toast(t){$('toast').textContent=t;$('toast').classList.add('show');clearTimeout(toastHandle);toastHandle=setTimeout(()=>$('toast').classList.remove('show'),2600)}function status(t){$('saveStatus').textContent=t}function pendingKey(uid){return 'lean-bulks-pending-'+uid}function clearPending(uid) {
  try { localStorage.removeItem(pendingKey(uid)); } catch {}
}

function save() {
  if (mode === 'preview') {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      status('Saved on device');
    } catch { status('Not saved. Export a backup.'); }
    return;
  }
  if (mode !== 'cloud' || !account) return;
  dirty = true;
  status(conflict ? 'Conflict. Export a backup.' : 'Saving…');
  clearTimeout(saveDelay);
  if (!conflict) saveDelay = setTimeout(flush, 350);
}

async function flush() {
  clearTimeout(saveDelay);
  if (saveJob) {
    await saveJob;
    if (!dirty) return true;
  }
  if (mode !== 'cloud' || !account || conflict) return false;
  if (!dirty) return true;

  const uid = account.id;
  const epoch = authEpoch;
  const rev = revision;
  const payload = clone(state);
  dirty = false;
  const task = (async () => {
    try {
      const result = await client.from('training_logs')
        .update({data: payload, revision: rev + 1, updated_at: new Date().toISOString()})
        .eq('user_id', uid).eq('revision', rev)
        .select('revision').maybeSingle();
      if (mode !== 'cloud' || authEpoch !== epoch) return false;
      if (result.error) throw result.error;
      if (!result.data) {
        conflict = true;
        throw Error('The cloud log changed on another device.');
      }
      revision = result.data.revision;
      clearPending(uid);
      status(dirty ? 'Saving…' : 'Saved to cloud');
      return true;
    } catch {
      if (mode === 'cloud' && authEpoch === epoch) {
        dirty = true;
        status(conflict ? 'Conflict. Export a backup.' : 'Unsaved. Retry sync.');
        toast(conflict ? 'Another device changed this log. Export a backup before reloading.'
          : 'Cloud save failed. Keep this page open and retry.');
      }
      return false;
    }
  })();
  saveJob = task;
  const ok = await task;
  if (saveJob === task) saveJob = null;
  return ok && dirty && authEpoch === epoch ? flush() : ok;
}

function currentPlan(){return programById(selectedProgram)}function programById(id){return id==='starter'?PLAN:state.programs?.[id]?.days||PLAN}function sessionPlan(s){return s.plan||PLAN[s.day]}function sessionKey(d=date,i=day,id=selectedProgram){return id==='starter'?d+'|'+i:d+'|'+id+'|'+i}function keyFor(s){return sessionKey(s.date,s.day,s.programId||'starter')}function previous(name){let list=Object.values(state.sessions).filter(s=>s.date<date).sort((a,b)=>b.date.localeCompare(a.date));for(let s of list){let p=sessionPlan(s);if(!p)continue;let j=p.ex.findIndex(e=>e[0]===name);if(j>=0){let sets=(s.sets[j]||[]).filter(x=>x.done);if(sets.length)return {date:s.date,sets}}}return null}function createSession(){return {date,day,programId:selectedProgram,plan:JSON.parse(JSON.stringify(currentPlan()[day])),finished:false,sets:currentPlan()[day].ex.map(e=>{let old=previous(e[0]);return Array.from({length:e[1]},(_,i)=>({w:old?.sets[i]?.w??old?.sets[0]?.w??'',r:'',done:false}))})}}function getSession(){return state.sessions[sessionKey()]||createSession()}let draft=getSession();function persistDraft(){state.sessions[sessionKey()]=draft;save()}function count(s){return s.sets.flat().filter(x=>x.done).length}function total(s){return s.sets.flat().length}function anyLogged(s){return count(s)>0||s.sets.flat().some(x=>x.r!=='')}function updateHeader(){let n=count(draft),t=total(draft);$('sessionTitle').textContent=sessionPlan(draft).name+' · '+sessionPlan(draft).focus;$('setCount').textContent=n+' / '+t+' sets';$('setBar').style.width=(100*n/t)+'%';$('statusPill').textContent=draft.finished?'Finished':n===t?'All sets done':n?'In progress':'Ready';$('sessionInfo').innerHTML='<strong>'+esc(sessionPlan(draft).day)+'</strong> split · '+esc(fmtDate(date))+' · '+t+' working sets';$('finish').textContent=draft.finished?'Reopen workout':'Finish workout';$('finish').disabled=!draft.finished&&n===0;if(typeof lb4Update==='function')lb4Update()}
function renderWorkout(){ $('sessionDate').value=date;$('activeProgramLabel').textContent=selectedProgram==='starter'?'Original four-day split':state.programs?.[selectedProgram]?.name||'Program';$('programModeLabel').textContent=selectedProgram!==(state.activeProgram||'starter')?'Viewing an archived program':'Current program';$('workoutPlanButton').textContent=selectedProgram!==(state.activeProgram||'starter')?'Back to current':'Change plan';$('dayTabs').innerHTML=currentPlan().map((p,i)=>`<button class="day ${i===day?'active':''}" data-day="${i}" aria-pressed="${i===day}"><span class="daytag">${esc(p.day)}</span><strong>${esc(p.name)}</strong><small>${esc(p.focus)}</small></button>`).join('');$('exercises').innerHTML=sessionPlan(draft).ex.map((e,i)=>{let old=previous(e[0]),sets=draft.sets[i];return `<article class="panel exercise ${sets.every(s=>s.done)?'all-done':''}" data-ex="${i}"><div class="ex-head"><span class="ex-num">${i+1}</span><div class="ex-title"><h3>${esc(e[0])}</h3><div class="ex-meta">${e[1]} × ${esc(e[2])} reps · ${e[4]?'Superset '+esc(e[4]):e[3]+'s rest'}</div></div></div><div class="last">${old?'Last: '+old.sets.map(s=>`${esc(s.w)} × ${esc(s.r)}`).join(' · ')+' lb · '+esc(fmtDate(old.date)):'First session — choose a controlled working weight.'}</div><div class="table-head"><span>Set</span><span>Weight (lb)</span><span>Reps</span><span>Done</span></div>${sets.map((s,j)=>`<div class="set-row ${s.done?'done':''}" data-set="${j}"><span class="set-number">${j+1}</span><input type="number" inputmode="decimal" min="0" max="2000" step="any" placeholder="0" aria-label="${esc(e[0])} set ${j+1} weight" data-field="w" value="${esc(s.w)}"><input type="number" inputmode="numeric" min="1" max="200" step="1" placeholder="${esc(e[2])}" aria-label="${esc(e[0])} set ${j+1} reps" data-field="r" value="${esc(s.r)}"><button class="check" data-check aria-label="Mark ${esc(e[0])} set ${j+1} complete" aria-pressed="${s.done}">✓</button></div>`).join('')}<div class="ex-actions"><button class="ghost" data-copy="${i}">Use first weight for all</button><button class="ghost" data-rest="${e[3]}">Rest ${e[3]}s</button></div></article>`}).join('');lb4Decorate();updateHeader()}
function choose(d,i){date=d;day=i;state.lastView={date,day,programId:selectedProgram};save();draft=getSession();renderWorkout()}
$('dayTabs').addEventListener('click',e=>{let b=e.target.closest('[data-day]');if(b)choose(date,+b.dataset.day)});$('sessionDate').addEventListener('change',e=>{if(e.target.value){date=e.target.value;choose(date,scheduled())}});
function validSet(s){return s.w!==''&&s.r!==''&&Number.isFinite(+s.w)&&+s.w>=0&&+s.w<=2000&&Number.isInteger(+s.r)&&+s.r>=1&&+s.r<=200}function rowState(row,s){row.classList.toggle('done',s.done);row.querySelector('[data-check]').setAttribute('aria-pressed',String(s.done));let ex=row.closest('[data-ex]');ex.classList.toggle('all-done',draft.sets[+ex.dataset.ex].every(x=>x.done));updateHeader()}
$('exercises').addEventListener('input',e=>{if(!e.target.dataset.field)return;let ex=e.target.closest('[data-ex]'),row=e.target.closest('[data-set]'),s=draft.sets[+ex.dataset.ex][+row.dataset.set];s[e.target.dataset.field]=e.target.value;e.target.classList.remove('invalid');if(s.done&&!validSet(s)){s.done=false;draft.finished=false}persistDraft();rowState(row,s)});
$('exercises').addEventListener('click',e=>{let b=e.target.closest('button');if(!b)return;let ex=b.closest('[data-ex]'),i=+ex.dataset.ex;if(b.hasAttribute('data-check')){let row=b.closest('[data-set]'),j=+row.dataset.set,s=draft.sets[i][j];if(!s.done&&!validSet(s)){let field=s.w===''||+s.w<0||+s.w>2000?'w':'r';let inp=row.querySelector(`[data-field="${field}"]`);inp.classList.add('invalid');inp.focus();toast('Enter a valid weight and reps. Use 0 for bodyweight.');return}s.done=!s.done;if(!s.done)draft.finished=false;persistDraft();rowState(row,s);let p=sessionPlan(draft).ex[i],partner=p[4]?sessionPlan(draft).ex.findIndex((x,k)=>k!==i&&x[4]===p[4]):-1;if(s.done&&state.prefs.autoTimer&&(partner<0||!draft.sets[partner][j]||draft.sets[partner][j].done))startTimer(p[3]);}else if(b.hasAttribute('data-copy')){let w=draft.sets[i][0].w;if(w===''){toast('Enter your first set weight first.');return}draft.sets[i].forEach((s,j)=>{if(j>0&&!s.done)s.w=w});persistDraft();renderWorkout();toast('Weight copied to unfinished sets');}else if(b.hasAttribute('data-rest'))startTimer(+b.dataset.rest)});
$('finish').addEventListener('click',()=>{if(draft.finished){draft.finished=false;persistDraft();updateHeader();toast('Workout reopened');return}if(count(draft)<total(draft)&&!confirm('Finish with '+(total(draft)-count(draft))+' unlogged sets? You can reopen it later.'))return;draft.finished=true;persistDraft();updateHeader();stopTimer();toast('Workout finished. Great work!')});
function startTimer(sec){timerEnd=Date.now()+sec*1000;$('timer').classList.add('visible');clearInterval(timerHandle);tick();timerHandle=setInterval(tick,250)}function tick(){let s=Math.max(0,Math.ceil((timerEnd-Date.now())/1000));$('timerText').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');if(!s){clearInterval(timerHandle);$('timerText').textContent='Ready!';if(navigator.vibrate)navigator.vibrate(150)}}function stopTimer(){clearInterval(timerHandle);timerEnd=0;$('timer').classList.remove('visible')}$('timerStop').onclick=stopTimer;$('timerAdd').onclick=()=>startTimer(Math.max(0,Math.ceil((timerEnd-Date.now())/1000))+30);
function stat(label,value,sub=''){return `<div class="panel stat"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div>${sub?`<div class="sub">${esc(sub)}</div>`:''}</div>`}function bodyRows(){return [...state.body].sort((a,b)=>a.date.localeCompare(b.date))}function latest(k){return bodyRows().filter(x=>x[k]!==null&&x[k]!==undefined).at(-1)?.[k]}function delta(v,base){return v==null||base==null?'':(v-base>=0?'+':'')+number(v-base)+' lb vs start'}function renderProgress(){let w=latest('weight'),m=latest('muscle'),f=latest('fat');$('stats').innerHTML=stat('Body weight',w==null?'—':number(w)+' lb',delta(w,bodyRows().find(x=>x.weight!=null)?.weight))+stat('Muscle mass',m==null?'Not measured':number(m)+' lb',m==null?'Add a scan when available':delta(m,bodyRows().find(x=>x.muscle!=null)?.muscle))+stat('Body fat',f==null?'Not measured':number(f)+'%',f==null?'Add a measurement when available':'');let g=state.prefs.goal,base=bodyRows().find(x=>x.muscle!=null)?.muscle;$('goalBar').style.width=(g!=null&&m!=null&&base!=null?Math.max(0,Math.min(100,g<=base?(m>=g?100:0):(m-base)/(g-base)*100)):0)+'%';$('goalText').textContent=g==null?'Set your muscle goal in More.':m==null?'Goal: '+number(g)+' lb · log your first check-in':number(m)+' / '+number(g)+' lb muscle mass · '+number(Math.max(0,g-m))+' lb to goal';$('bodyHistory').innerHTML=bodyRows().reverse().map(b=>`<div class="listitem"><div><strong>${esc(fmtDate(b.date))}</strong>${b.baseline?' <span class="pill">Baseline</span>':''}<div class="small muted">${[['weight',' lb body'],['muscle',' lb muscle'],['fat','% fat']].filter(([k])=>b[k]!=null).map(([k,u])=>number(b[k])+u).join(' · ')}</div></div><button class="ghost" data-body-edit="${esc(b.date)}">Edit</button>${b.baseline?'':`<button class="ghost danger" data-body-delete="${esc(b.date)}" aria-label="Delete check-in">×</button>`}</div>`).join('')||'<div class="empty">No check-ins yet.</div>';renderBodyChart();refreshLiftOptions();renderLiftChart();renderRecords()}
function chart(el,pts,unit){if(!pts.length){el.innerHTML='<div class="empty">Log a measurement to see your trend.</div>';return}let W=600,H=210,L=48,R=16,T=18,B=32,vals=pts.map(p=>p.v),low=Math.min(...vals),high=Math.max(...vals),pad=Math.max((high-low)*.18,unit==='%'?.5:1);low=Math.max(0,low-pad);high+=pad;let times=pts.map(p=>new Date(p.date+'T12:00:00').getTime()),minT=Math.min(...times),maxT=Math.max(...times);let x=i=>minT===maxT?(L+W-R)/2:L+(times[i]-minT)/(maxT-minT)*(W-L-R),y=v=>T+(high-v)/(high-low)*(H-T-B);let grid=[0,1,2,3].map(i=>{let v=low+(high-low)*i/3,yy=y(v);return `<line x1="${L}" y1="${yy}" x2="${W-R}" y2="${yy}" stroke="#344238" stroke-dasharray="3 4"/><text x="${L-6}" y="${yy+4}" text-anchor="end">${number(v)}</text>`}).join('');let line=pts.map((p,i)=>`${x(i)},${y(p.v)}`).join(' ');let dots=pts.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p.v)}" r="${i===pts.length-1?5:3}" fill="#bbf77c"><title>${esc(fmtDate(p.date))}: ${esc(number(p.v)+unit)}</title></circle>`).join('');el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend of ${pts.length} measurements"><g>${grid}</g>${pts.length>1?`<polyline points="${line}" fill="none" stroke="#bbf77c" stroke-width="2.5" stroke-linejoin="round"/>`:''}${dots}<text x="${L}" y="${H-8}">${esc(fmtDate(pts[0].date))}</text>${pts.length>1?`<text x="${W-R}" y="${H-8}" text-anchor="end">${esc(fmtDate(pts.at(-1).date))}</text>`:''}</svg><div class="small muted" style="text-align:center">Latest: <strong style="color:var(--accent)">${number(pts.at(-1).v)}${esc(unit)}</strong> · ${pts.length} ${pts.length===1?'entry':'entries'}</div>`}
function renderBodyChart(){let k=$('bodyMetric').value;chart($('bodyChart'),bodyRows().filter(x=>x[k]!=null).map(x=>({date:x.date,v:x[k]})),k==='fat'?'%':' lb')}
let lifts=[...new Set(PLAN.flatMap(p=>p.ex.map(e=>e[0])))];$('liftSelect').innerHTML=lifts.map(n=>`<option>${esc(n)}</option>`).join('');function renderLiftChart(){let name=$('liftSelect').value,map={};for(let s of Object.values(state.sessions)){let i=sessionPlan(s)?.ex.findIndex(e=>e[0]===name);if(i==null||i<0)continue;let valid=s.sets[i].filter(x=>x.done&&validSet(x));if(valid.length)map[s.date]=Math.max(map[s.date]??0,...valid.map(x=>+x.w))}chart($('liftChart'),Object.entries(map).sort((a,b)=>a[0].localeCompare(b[0])).map(([date,v])=>({date,v})),' lb')}$('bodyMetric').onchange=renderBodyChart;$('liftSelect').onchange=renderLiftChart;
$('bodyDate').value=today();$('bodyForm').addEventListener('submit',e=>{e.preventDefault();let d=$('bodyDate').value,vals={weight:$('bodyWeight').value,muscle:$('bodyMuscle').value,fat:$('bodyFat').value};if(!Object.values(vals).some(v=>v!=='')){toast('Enter at least one measurement');return}let old=state.body.find(x=>x.date===d),entry=old?{...old}:{date:d,weight:null,muscle:null,fat:null};for(let [k,v] of Object.entries(vals))if(v!=='')entry[k]=+v;if(entry.weight!=null&&entry.muscle!=null&&entry.muscle>entry.weight){toast('Muscle mass cannot exceed body weight');return}if(old)state.body[state.body.indexOf(old)]=entry;else state.body.push(entry);save();['bodyWeight','bodyMuscle','bodyFat'].forEach(id=>$(id).value='');renderProgress();toast('Check-in saved')});$('bodyHistory').onclick=e=>{let edit=e.target.closest('[data-body-edit]'),del=e.target.closest('[data-body-delete]');if(edit){let x=state.body.find(b=>b.date===edit.dataset.bodyEdit);$('bodyDate').value=x.date;$('bodyWeight').value=x.weight??'';$('bodyMuscle').value=x.muscle??'';$('bodyFat').value=x.fat??'';$('bodyForm').scrollIntoView({behavior:'smooth',block:'center'})}if(del&&confirm('Delete this check-in?')){state.body=state.body.filter(b=>b.date!==del.dataset.bodyDelete);save();renderProgress()}};
function renderHistory(){let rows=Object.values(state.sessions).filter(anyLogged).sort((a,b)=>b.date.localeCompare(a.date)||b.day-a.day),finished=rows.filter(s=>s.finished),in2027=finished.filter(s=>s.date.startsWith('2027')),sets=rows.reduce((n,s)=>n+count(s),0);$('historyStats').innerHTML=stat('Finished this year',finished.filter(s=>s.date.startsWith(String(new Date().getFullYear()))).length)+stat('Logged sets',sets)+stat('All sessions',rows.length);$('sessionHistory').innerHTML=rows.map(s=>`<div class="listitem"><div><strong>${esc(sessionPlan(s).name)} <span class="pill">${s.finished?'Finished':'In progress'}</span></strong><div class="small muted">${esc(fmtDate(s.date))} · ${count(s)}/${total(s)} sets</div></div><button data-open="${esc(keyFor(s))}">Open</button><button class="ghost danger" data-delete="${esc(keyFor(s))}" aria-label="Delete workout">×</button></div>`).join('')||'<div class="empty">Your first logged workout will appear here.</div>'}$('sessionHistory').onclick=e=>{let b=e.target.closest('[data-open]'),d=e.target.closest('[data-delete]');if(b){let s=state.sessions[b.dataset.open];selectedProgram=s.programId||'starter';choose(s.date,s.day);switchView('workout')}if(d&&confirm('Delete this workout and all its sets?')){delete state.sessions[d.dataset.delete];save();draft=getSession();renderHistory()}};
function switchView(v){if(!state.onboardingComplete){v='plan';$('appNav').hidden=true;}else if(state.trainingDeferred&&['workout','history'].includes(v)){v='progress';toast('Complete the readiness assessment before training.');}if(view==='photos'&&v!=='photos')releasePhotoUrls();view=v;document.body.classList.toggle('onboarding',!state.onboardingComplete);if(v==='home')lb42Home();if(v==='calendar')lb42Calendar();if(v==='library')lb41Library();if(v==='milestones')lb41Milestones();document.querySelectorAll('.view').forEach(el=>el.classList.toggle('active',el.id===v));document.querySelectorAll('.nav button').forEach(el=>{el.classList.toggle('active',el.dataset.view===v);el.setAttribute('aria-current',el.dataset.view===v?'page':'false')});if(v==='progress')renderProgress();if(v==='plan'){renderPlanHome();if(!state.onboardingComplete&&$('quizPanel').hidden)openQuiz();}if(v==='wellness')renderWellness();if(v==='photos')renderPhotos();if(v==='coach')renderCoach();if(v==='history')renderHistory();if(v==='workout')renderWorkout();if(v==='settings'){ $('goalInput').value=state.prefs.goal??'';$('autoTimer').value=state.prefs.autoTimer?'yes':'no';$('storageNote').textContent=mode==='cloud'?'Your log syncs to your account. Keep this page open until it says Saved to cloud.':'Local preview only: no account or cloud sync.';}window.scrollTo(0,0)}document.querySelector('.nav').onclick=e=>{let b=e.target.closest('[data-view]');if(b)switchView(b.dataset.view)};
$('savePrefs').onclick=()=>{let raw=$('goalInput').value,g=raw===''?null:+raw;if(g!==null&&(!Number.isFinite(g)||g<1||g>1000)){toast('Enter a goal between 1 and 1000 lb');return}state.prefs={goal:g,autoTimer:$('autoTimer').value==='yes'};save();toast('Preferences saved')};function download(name,text,type){let blob=new Blob([text],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}$('export').onclick=exportBackup;$('exportCSV').onclick=()=>{let lines=[['Date','Workout','Exercise','Set','Weight_lb','Reps','Finished']];for(let s of Object.values(state.sessions).sort((a,b)=>a.date.localeCompare(b.date)))s.sets.forEach((a,i)=>a.forEach((x,j)=>{if(x.done)lines.push([s.date,sessionPlan(s).name,sessionPlan(s).ex[i][0],j+1,x.w,x.r,s.finished])}));download('lean-bulks-workouts-'+today()+'.csv',lines.map(a=>a.map(x=>'"'+String(x).replace(/^[=+@-]/,m=>"'"+m).replace(/"/g,'""')+'"').join(',')).join('\r\n'),'text/csv')};$('import').onclick=()=>$('importFile').click();function validateBackup(x){if(x?.personalGoals!=null&&!lb41ValidGoals(x.personalGoals))return false;if(!x||x.version!==1||!x.sessions||typeof x.sessions!=='object'||!Array.isArray(x.body)||!x.prefs||typeof x.prefs.autoTimer!=='boolean'||(x.prefs.goal!==null&&(!Number.isFinite(x.prefs.goal)||x.prefs.goal<1||x.prefs.goal>1000)))return false;let isDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d));if(!Object.entries(x.sessions).every(([key,s])=>s&&isDate(s.date)&&Number.isInteger(s.day)&&validDay(s.plan||PLAN[s.day])&&key===sessionKey(s.date,s.day,s.programId||'starter')&&(!s.programId||s.programId==='starter'||x.programs?.[s.programId]?.days?.[s.day])&&typeof s.finished==='boolean'&&Array.isArray(s.sets)&&s.sets.length===(s.plan||PLAN[s.day]).ex.length&&s.sets.every((a,i)=>Array.isArray(a)&&a.length===(s.plan||PLAN[s.day]).ex[i][1]&&a.every(t=>t&&typeof t.done==='boolean'&&['string','number'].includes(typeof t.w)&&['string','number'].includes(typeof t.r)&&(!t.done||validSet(t))))))return false;if(x.programs&&(!Object.entries(x.programs).every(([id,p])=>/^[a-zA-Z0-9_-]{1,80}$/.test(id)&&p&&typeof p.name==='string'&&Array.isArray(p.days)&&p.days.length>=1&&p.days.length<=6&&p.days.every(validDay))||x.activeProgram&&x.activeProgram!=='starter'&&!x.programs[x.activeProgram]))return false;return x.body.every(b=>b&&isDate(b.date)&&['weight','muscle','fat'].every(k=>b[k]===null||typeof b[k]==='number'&&Number.isFinite(b[k])&&b[k]>=0))}$('importFile').onchange=async e=>{let file=e.target.files[0];if(!file)return;const epoch=authEpoch,previous=state;try{let obj=JSON.parse(await file.text());if(authEpoch!==epoch||state!==previous)return;if(!validateBackup(obj)||photoItems(obj).some(photo=>photo.object))throw Error('Invalid backup');if(confirm('Replace your current log with this backup?')){const removed=photoItems();if(mode==='cloud'&&!obj.onboardingComplete){obj.onboardingComplete=true;obj.trainingDeferred=state.trainingDeferred===true}state=obj;$('appNav').hidden=!state.onboardingComplete;$('quizPanel').hidden=true;selectedProgram=state.activeProgram||'starter';day=scheduled();save();draft=getSession();switchView('workout');toast('Backup restored');await removeUnlinkedPhotos(removed,epoch)}}catch(err){toast('Could not restore this backup.')}finally{e.target.value=''}};$('reset').onclick=async()=>{if(confirm('Permanently erase all workouts, check-ins and gallery photos in this log? Export a backup first.')){const epoch=authEpoch,removed=photoItems();state=fresh();$('appNav').hidden=true;$('quizPanel').hidden=true;selectedProgram='starter';day=scheduled();save();draft=getSession();switchView('plan');toast('Log reset');await removeUnlinkedPhotos(removed,epoch)}};
function showGate(message=''){saveJob=null;clearTimeout(saveDelay);stopTimer();mode='locked';account=null;revision=0;dirty=false;conflict=false;state=fresh();selectedProgram='starter';day=0;draft=getSession();if(typeof clearExtraUI==='function')clearExtraUI();$('appShell').hidden=true;$('appNav').hidden=true;$('authGate').hidden=false;$('authMessage').textContent=message;$('authPassword').value='';$('authEmail').value='';$('bodyWeight').value='';$('bodyMuscle').value='';$('bodyFat').value='';$('exercises').innerHTML='';$('memberHome').innerHTML='';$('calendarContent').innerHTML='';$('homeDate').textContent='';lb4Session='';lb4Selected=0;lb4Focus=true;lb4QuizStep=-1;lb41Clear();document.body.classList.remove('onboarding');$('bodyHistory').innerHTML='';$('sessionHistory').innerHTML='';$('stats').innerHTML='';$('historyStats').innerHTML='';$('bodyChart').innerHTML='';$('liftChart').innerHTML='';$('accountEmail').textContent='';setAuthMode('login')}
function openApp(kind){mode=kind;selectedProgram=state.activeProgram||'starter';date=today();day=Number.isInteger(state.lastView?.day)&&state.lastView.date===date&&(state.lastView.programId||'starter')===selectedProgram&&currentPlan()[state.lastView.day]?state.lastView.day:scheduled();draft=getSession();$('bodyDate').value=today();$('authGate').hidden=true;$('appShell').hidden=false;$('appNav').hidden=!state.onboardingComplete;$('accountEmail').textContent=kind==='cloud'?account.email:'Local preview · no online account';$('retrySync').hidden=kind!=='cloud';reloadBtn.hidden=kind!=='cloud';$('signOut').textContent=kind==='cloud'?'Log out':'Exit preview';switchView(state.onboardingComplete?'home':'plan');status(kind==='cloud'?(conflict?'Conflict — export backup':dirty?'Pending cloud save':'Saved to cloud'):'Local preview')}
function setAuthMode(m){authMode=m;$('loginTab').classList.toggle('active',m==='login');$('signupTab').classList.toggle('active',m==='signup');$('authTabs').hidden=m==='reset'||m==='recovery';$('emailField').hidden=m==='recovery';$('authEmail').required=m!=='recovery';$('passwordField').hidden=m==='reset';$('authPassword').required=m!=='reset';$('authPassword').autocomplete=m==='login'?'current-password':'new-password';$('authSubmit').textContent={login:'Log in',signup:'Create account',reset:'Send reset link',recovery:'Set new password'}[m];$('authTitle').textContent={login:'Built for growth.',signup:'Start your own log.',reset:'Reset your password.',recovery:'Choose a new password.'}[m];$('forgotPassword').textContent=m==='reset'?'Back to login':'Forgot password?';$('forgotPassword').hidden=m==='recovery'}
function authBusy(b) {
  for (const id of ['authSubmit', 'loginTab', 'signupTab', 'forgotPassword', 'authEmail', 'authPassword']) {
    $(id).disabled = b;
  }
}
async function loadAccount(session){if(!session?.user||recovering)return;let uid=session.user.id;if((mode==='cloud'&&account?.id===uid)||loadingUid===uid)return;loadingUid=uid;let epoch=++authEpoch;showGate('Loading your private log…');authBusy(true);try{let res=await client.from('training_logs').select('data,revision').eq('user_id',uid).maybeSingle();if(res.error)throw res.error;if(!res.data){let ins=await client.from('training_logs').insert({user_id:uid,data:fresh(),revision:0}).select('data,revision').single();if(ins.error){res=await client.from('training_logs').select('data,revision').eq('user_id',uid).single();if(res.error)throw ins.error}else res=ins}if(epoch!==authEpoch)return;if(!validateBackup(res.data.data))throw Error('Your cloud log format is not supported.');account=session.user;revision=res.data.revision;state=res.data.data;try{let p=JSON.parse(localStorage.getItem(pendingKey(uid))||'null');if(p&&validateBackup(p.state)){state=p.state;dirty=true;conflict=p.revision!==revision}}catch(e){}openApp('cloud');if(dirty&&!conflict)flush();if(conflict)toast('Unsaved backup conflicts with newer cloud data. Export it before reloading.')}catch(e){if(epoch===authEpoch){showGate('Could not load your account: '+(e.message||'Check the connection and database setup.'));}}finally{if(loadingUid===uid)loadingUid=null;if(epoch===authEpoch)authBusy(false)}}
$('loginTab').onclick=()=>setAuthMode('login');$('signupTab').onclick=()=>{if(allowSignup)setAuthMode('signup')};$('forgotPassword').onclick=()=>setAuthMode(authMode==='reset'?'login':'reset');$('authForm').onsubmit=async e=>{e.preventDefault();if(!client){$('authMessage').textContent='Cloud accounts are not configured yet.';return}authBusy(true);$('authMessage').textContent='Working…';let email=$('authEmail').value.trim(),password=$('authPassword').value;try{let result;if(authMode==='signup'){if(!allowSignup)return;result=await client.auth.signUp({email,password,options:{emailRedirectTo:new URL('./',location.href).href}});if(result.error)throw result.error;if(!result.data.session){setAuthMode('login');$('authMessage').textContent='Check your email for the confirmation link, then log in.'}else await loadAccount(result.data.session)}else if(authMode==='reset'){result=await client.auth.resetPasswordForEmail(email,{redirectTo:new URL('./',location.href).href});if(result.error)throw result.error;$('authMessage').textContent='If the account exists, a reset email has been requested.'}else if(authMode==='recovery'){result=await client.auth.updateUser({password});if(result.error)throw result.error;recovering=false;await client.auth.signOut();showGate('Password updated. Log in with your new password.')}else{result=await client.auth.signInWithPassword({email,password});if(result.error)throw result.error;await loadAccount(result.data.session)}}catch(err){$('authMessage').textContent=err.message||'Something went wrong. Try again.'}finally{$('authPassword').value='';authBusy(false)}};
$('signOut').onclick=async()=>{if(mode==='preview'){showGate('Local preview closed.');return}if(dirty||saveJob){if(!await flush()){toast('Save failed. Export a backup before leaving.');return}}let uid=account?.id;let {error}=await client.auth.signOut();if(error){toast(error.message);return}if(uid)clearPending(uid)};$('retrySync').onclick=()=>{if(conflict){toast('Export your local backup first. Then use Reload cloud log.');return}flush()};let reloadBtn=document.createElement('button');reloadBtn.textContent='Reload cloud log';reloadBtn.className='ghost';reloadBtn.onclick=async()=>{if(mode!=='cloud')return;if((dirty||conflict)&&!confirm('Discard unsynced edits and reload cloud data? Export your backup first.'))return;if(saveJob)await saveJob;clearPending(account.id);mode='locked';let {data}=await client.auth.getSession();await loadAccount(data.session)};$('retrySync').after(reloadBtn);$('previewButton').onclick=()=>{state=fresh();try{let p=JSON.parse(localStorage.getItem(KEY)||'null');if(validateBackup(p))state=p}catch(e){}openApp('preview');reloadBtn.hidden=true};window.addEventListener('online',()=>{if(mode==='cloud'&&dirty&&!conflict)flush()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&mode==='cloud'&&dirty&&!conflict)flush()});window.addEventListener('beforeunload',e=>{if(mode==='cloud'&&(dirty||saveJob)){e.preventDefault();e.returnValue=''}});
// Lean Bulks v2: programs, assessment, wellness, gallery and consent-based coaching.
const LIB=[
['Incline dumbbell press','Chest','dumbbell','push','Set a moderate incline; lower under control.'],['Flat machine chest press','Chest','gym','push','Adjust seat so handles align with mid-chest.'],['Dumbbell bench press','Chest','dumbbell','push','Keep feet planted and shoulders supported.'],['Push-up','Chest','bodyweight','push','Keep a straight torso; elevate hands if needed.'],['Cable chest fly','Chest','gym','chest','Use a comfortable arc; avoid excessive stretch.'],['Dumbbell floor press','Chest','dumbbell','push','Pause gently as upper arms touch floor.'],['Chest-supported row','Back','gym','row','Keep chest against pad and pull elbows back.'],['One-arm dumbbell row','Back','dumbbell','row','Brace torso; avoid twisting.'],['Lat pulldown','Back','gym','pull','Pull elbows down; avoid swinging.'],['Neutral-grip lat pulldown','Back','gym','pull','Keep rib cage controlled.'],['Seated cable row','Back','gym','row','Pull toward torso without rocking.'],['Band row','Back','band','row','Secure band to a rated anchor; pull smoothly.'],['Band pulldown','Back','band','pull','Use a secure overhead anchor.'],['Prone W raise','Back','bodyweight','row','Lift arms gently without forcing neck or lower back.'],['Dumbbell pullover','Back','dumbbell','pull','Use comfortable shoulder range; brace ribs.'],['Dumbbell lateral raise','Shoulders','dumbbell','side','Raise arms with soft elbows; avoid shrugging.'],['Cable lateral raise','Shoulders','gym','side','Lift to a comfortable height.'],['Machine shoulder press','Shoulders','gym','overhead','Adjust seat and press in a pain-free range.'],['Dumbbell shoulder press','Shoulders','dumbbell','overhead','Keep ribs stacked over pelvis.'],['Reverse pec deck','Shoulders','gym','rear','Lead with elbows, not momentum.'],['Dumbbell rear delt fly','Shoulders','dumbbell','rear','Use light weight and controlled movement.'],['Wall slide','Shoulders','bodyweight','side','Move slowly within comfortable range.'],['Prone T raise','Shoulders','bodyweight','rear','Use small controlled lifts.'],['Band lateral raise','Shoulders','band','side','Use a light band and controlled range.'],['Hack squat','Quads','gym','squat','Keep feet planted and use a comfortable depth.'],['Leg press','Quads','gym','squat','Avoid rounding pelvis at bottom.'],['Goblet squat','Quads','dumbbell','squat','Sit between hips with chest supported by brace.'],['Bodyweight squat','Quads','bodyweight','squat','Use a chair for support or depth if needed.'],['Bulgarian split squat','Quads','dumbbell','single','Use support for balance if needed.'],['Reverse lunge','Quads','bodyweight','single','Step back gently and keep control.'],['Leg extension','Quads','gym','quad','Control both directions; use tolerable range.'],['Seated leg curl','Hamstrings','gym','curlleg','Adjust pad and keep hips against seat.'],['Lying leg curl','Hamstrings','gym','curlleg','Keep hips stable.'],['Slider leg curl','Hamstrings','bodyweight','curlleg','Use a smooth floor and sliders or towels; shorten range if needed.'],['Weighted 45° back extension','Glutes','gym','hinge','Hinge at hips; stop when torso aligns with legs.'],['Dumbbell Romanian deadlift','Hamstrings','dumbbell','hinge','Hinge at hips with soft knees and neutral spine.'],['Hip thrust','Glutes','gym','glute','Finish with glutes, not lumbar extension.'],['Dumbbell glute bridge','Glutes','dumbbell','glute','Drive through feet and squeeze glutes.'],['Glute bridge','Glutes','bodyweight','glute','Keep ribs down and avoid excessive arching.'],['Standing calf raise','Calves','bodyweight','calf','Use support and pause at top.'],['Seated calf raise','Calves','gym','calf','Lower slowly and press through forefoot.'],['Weighted cable crunch','Abs','gym','core','Flex torso with control instead of pulling with arms.'],['Hanging leg raise','Abs','gym','core2','Avoid swinging; curl pelvis gently.'],['Dead bug','Abs','bodyweight','core','Move opposite arm and leg without arching back.'],['Reverse crunch','Abs','bodyweight','core2','Curl pelvis upward slowly.'],['Dumbbell curl','Biceps','dumbbell','biceps','Keep upper arms steady.'],['Incline dumbbell curl','Biceps','dumbbell','biceps','Keep shoulder position steady.'],['Preacher curl','Biceps','gym','biceps','Avoid bouncing at bottom.'],['Band curl','Biceps','band','biceps','Stand securely on band.'],['Triceps pushdown','Triceps','gym','triceps','Keep elbows beside torso.'],['Overhead cable triceps extension','Triceps','gym','triceps','Use controlled elbow movement.'],['Dumbbell triceps extension','Triceps','dumbbell','triceps','Use comfortable shoulder and elbow range.'],['Close-grip wall push-up','Triceps','bodyweight','triceps','Keep elbows close and adjust body angle.'],['Band triceps extension','Triceps','band','triceps','Secure band safely.'],['Band chest press','Chest','band','push','Use a rated anchor; press smoothly.'],['Band squat','Quads','band','squat','Stand securely on band and squat under control.'],['Band glute bridge','Glutes','band','glute','Keep hips and knees controlled.'],['Band pull-apart','Shoulders','band','rear','Pull gently with straight arms.']];
const clone=x=>JSON.parse(JSON.stringify(x));const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);const safeText=(x,n=100)=>typeof x==='string'&&x.length>0&&x.length<=n;function validDay(d){return !!(d&&safeText(d.name,80)&&safeText(d.focus,150)&&['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].includes(d.day)&&Array.isArray(d.ex)&&d.ex.length>=1&&d.ex.length<=12&&d.ex.every(e=>Array.isArray(e)&&safeText(e[0],100)&&Number.isInteger(e[1])&&e[1]>=1&&e[1]<=6&&typeof e[2]==='string'&&/^\d{1,3}(?:[–-]\d{1,3})?$/.test(e[2])&&Number.isInteger(e[3])&&e[3]>=30&&e[3]<=300&&(!e[4]||/^[A-Z]$/.test(e[4]))))}
const labels={muscle:'Build muscle',strength:'Get stronger',fitness:'General fitness & energy',fat:'Body composition',endurance:'Improve endurance',mobility:'Move better & build consistency'};
const defaults={goal:'muscle',secondary:'fitness',experience:'beginner',days:'3',minutes:'45',equipment:'gym',priority:['Chest','Back'],avoid:[],recovery:'normal',activity:'some',cardio:'walk',screen:'',adult:'',consent:false};
let q=clone(defaults),qStep=0,proposal=null,builder=null,allPR=false,photoA='',photoB='',coachEpoch=0;
const weekdays={1:['Mon'],2:['Mon','Thu'],3:['Mon','Wed','Fri'],4:['Mon','Tue','Thu','Fri'],5:['Mon','Tue','Wed','Fri','Sat'],6:['Mon','Tue','Wed','Thu','Fri','Sat']};
function field(label,key,opts){return `<label>${esc(label)}<select data-q="${key}">${opts.map(([v,t])=>`<option value="${esc(v)}" ${q[key]===v?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`}function checks(label,key,opts){return `<div><p class="small muted">${esc(label)}</p><div class="choice-grid">${opts.map(v=>`<label><input type="checkbox" data-q-list="${key}" value="${esc(v)}" ${q[key].includes(v)?'checked':''}>${esc(v)}</label>`).join('')}</div></div>`}
function renderPlanHome(){if(!state.onboardingComplete){$('planHome').innerHTML=`<div class="eyebrow">Required onboarding</div><h2>Let's build your starting point.</h2><p class="notice">Complete this assessment to unlock your dashboard and get a program matched to your goals. Your measurements are private to your account.</p><button class="ghost small-button" data-plan-action="exit">Sign out / exit</button>`;return}if(state.trainingDeferred){$('planHome').innerHTML=`<div class="warning">Automated training is paused pending readiness guidance.</div><p class="notice">You can track measurements and recovery. Retake the assessment after obtaining appropriate guidance.</p><button class="primary full" data-plan-action="quiz">Retake assessment</button>`;return}let p=state.activeProgram||'starter',d=programById(p);$('planHome').innerHTML=`<div class="eyebrow">Active program</div><h2 style="margin:6px 0">${esc(state.programs?.[p]?.name||'Original four-day split')}</h2><p class="notice">${d.length} training days · ${d.reduce((a,b)=>a+b.ex.reduce((n,e)=>n+e[1],0),0)} weekly working sets. ${state.assessment?'Personal assessment saved.':'Start with the assessment to personalize your routine.'}</p><div class="extra-grid" style="margin-top:14px"><button class="primary" data-plan-action="quiz">${state.assessment?'Retake assessment':'Find my program'}<br><span class="small">Personalized needs analysis</span></button><button data-plan-action="edit">Edit my plan<br><span class="small muted">Customize exercises & sets</span></button><button data-plan-action="new">Build from scratch<br><span class="small muted">Create your own split</span></button><button data-plan-action="starter">Use original split<br><span class="small muted">Ethan's four-day plan</span></button></div><div style="margin-top:12px">${Object.entries(state.programs||{}).map(([id,p])=>`<div class="listitem"><span>${esc(p.name)} <span class="small muted">${p.days.length} days</span></span><button data-activate="${esc(id)}" ${id===state.activeProgram?'disabled':''}>${id===state.activeProgram?'Active':'Use'}</button></div>`).join('')}</div><div class="section"><h3>Training recommendations</h3><div id="smartTips"></div><button id="aiTips" ${window.LEAN_BULKS_CONFIG?.aiEnabled===true?'':'hidden'} class="ghost full" style="margin-top:9px">Ask AI for training tips</button><p class="notice" id="aiResult">Optional cloud AI requires configuration and sends only a limited training summary, with your permission.</p></div>`;renderTips();}
function openQuiz(){q={...clone(defaults),...clone(state.assessment||{}),weight:latest('weight')??'',muscle:latest('muscle')??'',fat:latest('fat')??'',muscleUnknown:false,fatUnknown:false};qStep=0;proposal=null;$('builderPanel').hidden=true;$('quizPanel').hidden=false;renderQuiz();$('quizPanel').scrollIntoView({behavior:'smooth',block:'start'})}
function renderQuiz(){let titles=['Readiness & safety','Your goals','Your schedule','Training preferences','Recovery & lifestyle','Starting measurements','Your recommendation'];let h='';if(qStep===0)h=field('Are you 18 or older?','adult',[['','Choose'],['yes','Yes'],['no','No']])+field('Any warning symptoms (chest discomfort, fainting, unusual breathlessness), injury/pain that limits activity, medical restriction, pregnancy/postpartum concern, or uncertainty about exercise safety?','screen',[['','Choose'],['no','No known concerns'],['yes','Yes / unsure']])+`<p class="notice">This is a basic readiness check, not medical clearance or a validated medical questionnaire. If symptoms are happening now, especially chest pain or severe breathing difficulty, seek urgent medical care. A clinician or qualified professional can help with exercise restrictions.</p>`;
if(qStep===1)h=field('Primary goal','goal',Object.entries(labels))+field('Secondary goal','secondary',Object.entries(labels))+checks('Muscle groups to prioritize (optional)','priority',['Chest','Back','Shoulders','Quads','Hamstrings','Glutes','Abs','Calves','Biceps','Triceps']);
if(qStep===2)h=field('Lifting experience','experience',[['beginner','New / returning to training'],['intermediate','1–3 years'],['advanced','3+ years']])+field('Days available each week','days',Array.from({length:6},(_,i)=>[String(i+1),String(i+1)+' days']))+field('Minutes per session','minutes',[['20','20 min'],['30','30 min'],['45','45 min'],['60','60 min'],['90','90 min']])+field('Equipment','equipment',[['gym','Full gym'],['dumbbell','Dumbbells + bodyweight'],['band','Resistance bands + bodyweight'],['bodyweight','Bodyweight only']]);
if(qStep===3)h=checks('Movements you prefer to avoid (not medical limitations)','avoid',['Squats','Lunges','Deadlifts / RDLs','Back extensions','Overhead pressing','Bench pressing','Pulling overhead','Hanging exercises'])+field('Preferred cardio','cardio',[['walk','Walking'],['cycle','Cycling'],['swim','Swimming'],['other','Other low-impact cardio'],['none','Not currently']]);
if(qStep===4)h=field('Current activity level','activity',[['low','Mostly sedentary'],['some','Some regular activity'],['high','Very active']])+field('Typical recovery capacity','recovery',[['low','Limited sleep / high stress'],['normal','Average'],['high','Well rested / low stress']])+`<label style="display:flex;align-items:center"><input data-q-consent type="checkbox" ${q.consent?'checked':''}> Save my preferences to my account. This is optional; only the plan is saved if unchecked. Safety answers are never saved.</label>`;
if(qStep===5)h=`<p class="notice">Enter your current measurements in pounds and percent. Use the same type of skeletal muscle measurement each time. These are saved to your private Progress dashboard. If you haven't measured muscle mass or body fat, mark that metric as unknown rather than guessing.</p><label>Body weight (lb)<input data-q="weight" type="number" inputmode="decimal" min="1" max="1000" step="0.1" value="${esc(q.weight)}" placeholder="e.g. 140" required></label><label>Skeletal muscle mass (lb)<input data-q="muscle" type="number" inputmode="decimal" min="1" max="1000" step="0.1" value="${esc(q.muscle)}" ${q.muscleUnknown?'disabled':''} placeholder="e.g. 60"></label><label class="row"><input type="checkbox" data-q-unknown="muscleUnknown" ${q.muscleUnknown?'checked':''}> Not measured yet</label><label>Body fat (%)<input data-q="fat" type="number" inputmode="decimal" min="0.1" max="80" step="0.1" value="${esc(q.fat)}" ${q.fatUnknown?'disabled':''} placeholder="e.g. 20"></label><label class="row"><input type="checkbox" data-q-unknown="fatUnknown" ${q.fatUnknown?'checked':''}> Not measured yet</label>`;
if(qStep===6){if(!proposal)proposal=generate(q);h=proposal.blocked?`<div class="warning">${esc(proposal.reason)}</div><p class="notice">No workout is automatically prescribed. If exercise readiness is uncertain, you can still track your measurements and return after obtaining appropriate guidance. Otherwise, adjust your training preferences and try again.</p>`:`<h2>${esc(proposal.name)}</h2><p class="notice">${esc(proposal.reason)}</p><p class="notice">${esc(proposal.cardio)}</p><p class="notice">${esc(proposal.progression)}</p>${proposal.days.map(d=>`<div class="program-day"><h3>${esc(d.day)} · ${esc(d.name)}</h3>${d.ex.map(e=>`<div class="metric-line small"><span>${esc(e[0])}</span><span>${e[1]} × ${esc(e[2])}</span></div>`).join('')}</div>`).join('')}`;}
$('quizPanel').innerHTML=`<div class="row"><span class="stepmark">STEP ${qStep+1} OF 7</span>${state.onboardingComplete?'<button class="ghost small-button" data-quiz="close">Close</button>':''}</div><div class="bar"><span style="width:${(qStep+1)*100/7}%"></span></div><h2 style="margin:15px 0" tabindex="-1">${titles[qStep]}</h2><div class="stack">${h}</div><div class="quiz-actions">${qStep?'<button class="ghost" data-quiz="back">Back</button>':''}${qStep<6?'<button class="primary" data-quiz="next">Continue</button>':proposal?.blocked?(q.adult==='yes'&&q.screen==='yes'?'<button class="primary" data-quiz="defer">Save & view progress</button>':''):'<button class="primary" data-quiz="apply">Save program & view progress</button>'}</div>`;if(lb4QuizStep!==qStep){lb4QuizStep=qStep;const heading=$('quizPanel').querySelector('h2');if(heading&&document.activeElement?.closest('#quizPanel'))heading.focus({preventScroll:true});if(heading&&qStep>0)$('quizPanel').scrollIntoView({block:'start',behavior:'auto'});}}
function generate(a){if(a.adult!=='yes'||a.screen!=='no')return {blocked:true,reason:'A personalized adult training plan is not appropriate until the readiness concerns have been resolved with a qualified professional.'};let n=Math.min(6,Math.max(1,+a.days||3)),mins=+a.minutes||45;let avail=LIB.filter(e=>e[2]==='bodyweight'||(a.equipment==='gym'?e[2]!=='band':e[2]===a.equipment));let excluded={Squats:['squat'],Lunges:['single'],'Deadlifts / RDLs':[],'Back extensions':[],'Overhead pressing':['overhead'],'Bench pressing':['push'],'Pulling overhead':['pull'],'Hanging exercises':[]};avail=avail.filter(e=>!a.avoid.some(v=>excluded[v]?.includes(e[3])||(v==='Deadlifts / RDLs'&&/deadlift/i.test(e[0]))||(v==='Back extensions'&&/back extension/i.test(e[0]))||(v==='Hanging exercises'&&/hanging/i.test(e[0]))));let base=a.experience==='beginner'||a.recovery==='low'?2:3;if(mins<=30||a.activity==='low'||a.secondary==='mobility'&&a.experience==='beginner')base=2;let maxEx=mins<=20?3:mins<=30?4:mins<=45?5:mins<=60?6:8;let upper=['push','row','pull','side','rear','biceps','triceps'],lower=['squat','curlleg','glute','single','calf','core'],full=['squat','push','row','curlleg','core','side','glute','pull'];let strength=a.goal==='strength',rep=a.goal==='endurance'?'12–15':a.goal==='mobility'?'8–12':strength?'5–8':'8–12';let split=n<=3?'Full body':n===4?'Upper / lower':n===5?'Upper / lower + full body':'Push / pull / legs';let structures=n<=3?Array.from({length:n},(_,i)=>['Full body '+String.fromCharCode(65+i),full]):n===4?[['Upper A',upper],['Lower A',lower],['Upper B',['row','push','pull','side','rear','triceps','biceps']],['Lower B',['single','hinge','curlleg','glute','core2','calf','squat']]]:n===5?[['Upper A',upper],['Lower A',lower],['Upper B',['row','push','pull','rear','side','biceps','triceps']],['Lower B',['single','hinge','curlleg','core2','calf','glute']],['Full body',full]]:[['Push A',['push','overhead','side','chest','triceps']],['Pull A',['row','pull','rear','biceps','core']],['Legs A',lower],['Push B',['push','side','overhead','chest','triceps']],['Pull B',['pull','row','rear','biceps','core2']],['Legs B',['single','hinge','curlleg','glute','core2','calf']]];
// Short sessions retain core movement patterns; priorities rank accessories, not essential patterns.
let days=structures.map(([name,groups],i)=>{let entries=[],seen=new Set();let primary=groups.slice(0,n<=3?3:2),rest=groups.slice(primary.length);rest.sort((x,y)=>Number(avail.some(e=>e[3]===y&&a.priority.includes(e[1])))-Number(avail.some(e=>e[3]===x&&a.priority.includes(e[1]))));for(let g of [...primary,...rest]){let pool=avail.filter(e=>e[3]===g&&!seen.has(e[0]));if(!pool.length)continue;pool.sort((x,y)=>Number(a.priority.includes(y[1]))-Number(a.priority.includes(x[1])));let e=pool[i%pool.length];if(a.avoid.includes('Deadlifts / RDLs')&&g==='hinge')e=pool.find(x=>/back extension/i.test(x[0]))||e;seen.add(e[0]);let main=['push','row','pull','squat','single','hinge','overhead','glute'].includes(g);entries.push([e[0],main?base:Math.min(base,2),main?rep:'10–15',main?(strength?180:120):75]);if(entries.length>=maxEx)break;}if(!entries.length)return null;return {name,focus:a.goal==='muscle'?'Muscle development':labels[a.goal],day:weekdays[n][i],ex:entries}});if(days.some(d=>!d))return {blocked:true,reason:'Your selected equipment and exclusions leave too few suitable movements. Try adjusting your preferences or work with a qualified trainer.'};let cardio=a.cardio==='none'?'Optional: gradually add comfortable walking or other enjoyable movement as tolerated.':`Include ${a.cardio==='other'?'comfortable low-impact cardio':a.cardio==='walk'?'walking':a.cardio==='cycle'?'cycling':'swimming'} on easier days; start with 10–20 minutes and build gradually.`;return {name:`${split} · ${labels[a.goal]}`,days,reason:`${n} days × ${mins} minutes. ${a.experience==='beginner'?'Conservative beginner volume.':'Volume matched to training experience.'} ${a.recovery==='low'?'Lower volume for limited recovery.':''} ${a.priority.length?'Priority muscles: '+a.priority.join(', ')+'.':''} Secondary goal: ${labels[a.secondary]||'General fitness'}. ${a.activity==='low'?'Start gradually from your current activity level.':''} Equipment and avoided movements are respected. Session times are estimates; stop before rushing technique.`,cardio,progression:'Start with 2–3 reps in reserve. Add reps first, then a small weight increase when all sets reach the upper rep target with good form. Rest longer if needed; stop any movement that causes pain.'}}
function validBaseline(){let w=+q.weight,m=+q.muscle,f=+q.fat;return q.weight!==''&&Number.isFinite(w)&&w>=1&&w<=1000&&(q.muscleUnknown||(q.muscle!==''&&Number.isFinite(m)&&m>=1&&m<=w))&&(q.fatUnknown||(q.fat!==''&&Number.isFinite(f)&&f>=0.1&&f<=80))&& (q.muscleUnknown||q.fatUnknown||m<=w*(1-f/100)+0.1)}
function finishOnboarding(deferred){if(!validBaseline()){toast('Check your starting measurements');qStep=5;renderQuiz();return}if(!deferred&&(!proposal||proposal.blocked||!proposal.days.every(validDay)))return;let d=today(),old=state.body.find(x=>x.date===d),isFirst=!state.body.length;let entry={date:d,weight:+q.weight,muscle:q.muscleUnknown?(old?.muscle??null):+q.muscle,fat:q.fatUnknown?(old?.fat??null):+q.fat,baseline:!state.onboardingComplete||isFirst||!!old?.baseline};state.body=state.body.filter(x=>x.date!==d);state.body.push(entry);if(q.consent){let {screen,adult,consent,weight,muscle,fat,muscleUnknown,fatUnknown,...rest}=q;state.assessment={...rest,consent:true}}else delete state.assessment;state.onboardingComplete=true;state.onboardingBaselineDate=d;state.trainingDeferred=deferred;$('appNav').hidden=false;$('quizPanel').hidden=true;if(!deferred){installProgram(proposal.name,proposal.days)}else save();switchView('progress');toast(deferred?'Measurements saved; training paused':'Your program and starting measurements are ready')}
$('quizPanel').oninput=e=>{let t=e.target;if(t.dataset.q)q[t.dataset.q]=t.value};$('quizPanel').onchange=e=>{let t=e.target;if(t.dataset.q)q[t.dataset.q]=t.value;if(t.dataset.qUnknown){q[t.dataset.qUnknown]=t.checked;renderQuiz()}if(t.dataset.qList){let k=t.dataset.qList;q[k]=t.checked?[...q[k],t.value]:q[k].filter(x=>x!==t.value)}if(t.hasAttribute('data-q-consent'))q.consent=t.checked};$('quizPanel').onclick=e=>{let a=e.target.closest('[data-quiz]')?.dataset.quiz;if(!a)return;if(a==='close'){if(state.onboardingComplete)$('quizPanel').hidden=true;return}if(a==='back'){qStep--;proposal=null;renderQuiz();return}if(a==='next'){if(qStep===0&&(!q.adult||!q.screen)){toast('Please answer both readiness questions');return}if(qStep===0&&q.adult!=='yes'){toast('This app is for adults 18 and older. Please exit.');return}if(qStep===5&&!validBaseline()){toast('Enter valid measurements or mark muscle mass and body fat as not measured. Muscle mass must fit within lean body weight.');return}qStep++;renderQuiz();$('quizPanel').scrollIntoView({block:'start'});return}if(a==='apply'&&proposal&&!proposal.blocked)finishOnboarding(false);if(a==='defer'&&proposal?.blocked&&q.adult==='yes'&&q.screen==='yes')finishOnboarding(true)};
function installProgram(name,days){if(!safeText(name,100)||!Array.isArray(days)||days.length<1||days.length>6||!days.every(validDay)){toast('Check program details and rep ranges');return false}let id=uid();state.programs??={};state.programs[id]={name,days:clone(days)};activate(id);return true}function activate(id){if(!state.onboardingComplete||state.trainingDeferred)return;if(id!=='starter'&&!state.programs?.[id])return;state.activeProgram=id;selectedProgram=id;date=today();day=scheduled();state.lastView={date,day,programId:id};draft=getSession();save();switchView('workout');}
$('planHome').onclick=e=>{let b=e.target.closest('button');if(!b)return;let a=b.dataset.planAction;if(a==='exit'){$('signOut').click();return}if(!state.onboardingComplete||state.trainingDeferred){if(a==='quiz')openQuiz();return}if(b.dataset.activate)activate(b.dataset.activate);else if(a==='quiz')openQuiz();else if(a==='edit')openBuilder(false);else if(a==='new')openBuilder(true);else if(a==='starter')activate('starter');else if(b.id==='aiTips'&&window.LEAN_BULKS_CONFIG?.aiEnabled)requestAI()};$('workoutPlanButton').onclick=()=>{if(selectedProgram!==(state.activeProgram||'starter')){selectedProgram=state.activeProgram||'starter';day=scheduled();draft=getSession();renderWorkout()}else switchView('plan')};
function openBuilder(empty){let id=state.activeProgram||'starter';builder={name:empty?'My custom program':(state.programs?.[id]?.name||'Original split')+' (custom)',days:empty?[{name:'Day 1',focus:'Full body',day:'Mon',ex:[['Bodyweight squat',2,'8–12',90]]}]:clone(programById(id))};$('quizPanel').hidden=true;$('builderPanel').hidden=false;renderBuilder();$('builderPanel').scrollIntoView({behavior:'smooth',block:'start'})}
function renderBuilder(){$('builderPanel').innerHTML=`<div class="row"><h2>Program builder</h2><button class="ghost small-button" data-build="close">Close</button></div><p class="notice">Changes create a new version. Existing workouts stay attached to their original program.</p><div class="stack" style="margin-top:12px"><label>Program name<input data-build-name maxlength="100" value="${esc(builder.name)}"></label>${builder.days.map((d,i)=>`<div class="program-day" data-bday="${i}"><div class="builder-day-head"><input data-day-field="name" maxlength="80" value="${esc(d.name)}" aria-label="Day name"><select data-day-field="day">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>`<option ${d.day===x?'selected':''}>${x}</option>`).join('')}</select><button class="ghost danger" data-build="removeDay" aria-label="Remove day">×</button></div><label style="margin-top:8px">Focus<input data-day-field="focus" maxlength="150" value="${esc(d.focus)}"></label><div class="builder-row small muted"><span>Exercise</span><span>Sets</span><span>Reps</span><span>Rest s</span><span></span></div>${d.ex.map((x,j)=>`<div class="builder-row" data-bex="${j}"><input data-ex-field="0" maxlength="100" value="${esc(x[0])}" aria-label="Exercise name"><input type="number" min="1" max="6" data-ex-field="1" value="${x[1]}" aria-label="Sets"><input data-ex-field="2" value="${esc(x[2])}" aria-label="Reps"><input type="number" min="30" max="300" step="15" data-ex-field="3" value="${x[3]}" aria-label="Rest seconds"><button class="ghost danger" data-build="removeEx" aria-label="Remove exercise">×</button></div>`).join('')}<button data-build="addEx" class="ghost full" style="margin-top:8px">+ Exercise</button></div>`).join('')}<button data-build="addDay" class="ghost">+ Training day</button><button data-build="save" class="primary">Save and activate program</button></div>`}
$('builderPanel').oninput=e=>{let t=e.target;if(t.hasAttribute('data-build-name'))builder.name=t.value;let i=t.closest('[data-bday]')?.dataset.bday;if(i==null)return;if(t.dataset.dayField)builder.days[i][t.dataset.dayField]=t.value;if(t.dataset.exField!=null){let j=t.closest('[data-bex]').dataset.bex,k=+t.dataset.exField;builder.days[i].ex[j][k]=k===1||k===3?+t.value:t.value;delete builder.days[i].ex[j][4]}};$('builderPanel').onchange=$('builderPanel').oninput;$('builderPanel').onclick=e=>{let b=e.target.closest('[data-build]');if(!b)return;let a=b.dataset.build,i=+b.closest('[data-bday]')?.dataset.bday,j=+b.closest('[data-bex]')?.dataset.bex;if(a==='close'){$('builderPanel').hidden=true;return}if(a==='save'){if(installProgram(builder.name.trim(),builder.days)){$('builderPanel').hidden=true;toast('New program saved')}return}if(a==='addDay'&&builder.days.length<6)builder.days.push({name:'Day '+(builder.days.length+1),day:weekdays[6].find(x=>!builder.days.some(d=>d.day===x))||'Sun',focus:'Custom training',ex:[['Bodyweight squat',2,'8–12',90]]});if(a==='removeDay'&&builder.days.length>1)builder.days.splice(i,1);if(a==='addEx'&&builder.days[i].ex.length<12)builder.days[i].ex.push(['Dumbbell curl',2,'10–15',75]);if(a==='removeEx'&&builder.days[i].ex.length>1)builder.days[i].ex.splice(j,1);renderBuilder()};

function completedLifts(){let out=Object.create(null);for(let s of Object.values(state.sessions)){let d=sessionPlan(s);s.sets.forEach((sets,i)=>sets.filter(x=>x.done&&validSet(x)).forEach(x=>{let name=d.ex[i][0],old=out[name],w=+x.w,r=+x.r;if(!old||w>old.weight||(w===old.weight&&r>old.reps))out[name]={name,weight:w,reps:r,date:s.date}}))}return Object.values(out).sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name))}function renderRecords(){let rows=completedLifts();$('records').innerHTML=(allPR?rows:rows.slice(0,5)).map(r=>`<div class="metric-line"><span>${esc(r.name)}<br><span class="small muted">${esc(fmtDate(r.date))}</span></span><strong>${number(r.weight)} lb × ${r.reps}</strong></div>`).join('')||'<p class="notice">Complete sets to unlock your personal records.</p>';$('prToggle').textContent=allPR?'Show recent':'All records'}$('prToggle').onclick=()=>{allPR=!allPR;renderRecords()};function refreshLiftOptions(){let old=$('liftSelect').value,options=[...new Set([...programById(state.activeProgram||'starter').flatMap(d=>d.ex.map(e=>e[0])),...Object.values(state.sessions).flatMap(s=>sessionPlan(s).ex.map(e=>e[0]))])];$('liftSelect').innerHTML=options.map(n=>`<option>${esc(n)}</option>`).join('');if(options.includes(old))$('liftSelect').value=old}
function summary(){let ss=Object.values(state.sessions).filter(s=>s.finished),start=new Date();start.setDate(start.getDate()-27);let cutoff=start.toISOString().slice(0,10);return {program:state.programs?.[state.activeProgram]?.name||'Original split',sessions28:ss.filter(s=>s.date>=cutoff).length,days:programById(state.activeProgram||'starter').length,records:completedLifts().slice(0,8).map(({name,weight,reps})=>({name,weight,reps}))}}
function renderTips(){let x=summary(),tips=[x.sessions28===0?'Start with manageable weights and 2–3 reps in reserve.':x.sessions28<x.days*3?'Build consistency before increasing volume.':'Keep your current routine if you are progressing and recovering well.','When all sets reach the upper rep target with good technique, increase weight by the smallest available increment.','If performance declines over several sessions or fatigue accumulates, reduce volume or take an easier week.'];$('smartTips').innerHTML=tips.map(t=>`<p class="notice">${esc(t)}</p>`).join('')}
async function requestAI(){if(mode!=='cloud'||!client){toast('Cloud AI is not configured in local preview');return}if(!confirm('Send a limited training summary (program, session count and recent lift records) to the configured AI service? No photos, nutrition, health answers or identity are sent in the prompt.'))return;let el=$('aiResult');el.textContent='Requesting training tips…';try{let {data,error}=await client.functions.invoke('training-tips',{body:summary()});if(error)throw error;el.textContent=data?.text||'No recommendation returned.'}catch(e){el.textContent='AI is unavailable. The built-in recommendations above still work. Deploy and configure the training-tips function first.'}}
let wellnessDate='';function renderWellness(){wellnessDate=wellnessDate||today();let w=state.wellness?.[wellnessDate]||{};$('wellnessContent').innerHTML=`<div class="panel section"><div class="row"><h2>Daily recovery</h2><input type="date" id="wellnessDate" class="date" value="${esc(wellnessDate)}"></div></div><div class="panel section"><h2>Recovery check-in</h2><form id="recoveryForm" class="stack"><div class="formgrid" style="grid-template-columns:repeat(2,1fr)">${[['sleep','Sleep (hours)',24],['steps','Steps',100000],['energy','Energy (1–5)',5],['stress','Stress (1–5)',5],['cardio','Cardio (minutes)',600]].map(([k,l,m])=>`<label>${l}<input name="${k}" type="number" min="${['energy','stress'].includes(k)?1:0}" max="${m}" step="${k==='sleep'?.5:1}" value="${esc(w[k]??'')}"></label>`).join('')}</div><button class="primary">Save check-in</button></form><p class="notice">Sleep, stress and energy can help you decide whether to keep training volume steady or take an easier day.</p><div>${Object.entries(state.wellness||{}).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,7).map(([d,x])=>`<div class="listitem"><span>${esc(fmtDate(d))}</span><span class="small muted">${esc(Object.entries(x).map(([k,v])=>k+': '+v).join(' · '))}</span></div>`).join('')}</div></div><div class="panel section"><h2>Apple Health</h2><p class="notice">Import body weight and body-fat records from an Apple Health export. On iPhone, open Health, tap your profile picture, then Export All Health Data. Unzip the export and choose export.xml. The file is processed in this browser; only supported measurements are added. No live HealthKit sync in this web app.</p><input id="healthXML" type="file" accept=".xml,text/xml,application/xml" class="full" aria-label="Apple Health export XML"><p class="notice" id="healthResult"></p></div>`}
$('wellnessContent').onchange=e=>{if(e.target.id==='wellnessDate'&&e.target.value){wellnessDate=e.target.value;renderWellness()}if(e.target.id==='healthXML')importHealth(e.target.files[0])};$('wellnessContent').onsubmit=e=>{e.preventDefault();let f=e.target,vals=Object.fromEntries(new FormData(f));if(f.id!=='recoveryForm')return;state.wellness??={};state.wellness[wellnessDate]=Object.fromEntries(Object.entries(vals).filter(([,v])=>v!=='').map(([k,v])=>[k,+v]));save();renderWellness();toast('Saved')};
async function importHealth(file){if(!file)return;let result=$('healthResult'),owner=account?.id,atMode=mode,atState=state;if(file.size>40*1024*1024){result.textContent='This export exceeds 40 MB. Use a smaller XML export or enter measurements manually.';return}try{let text=await file.text();if(state!==atState||account?.id!==owner||mode!==atMode)return;let doc=new DOMParser().parseFromString(text,'application/xml');if(doc.querySelector('parsererror')||doc.documentElement.nodeName!=='HealthData')throw Error('Invalid Apple Health XML');let found={};for(let r of doc.getElementsByTagName('Record')){let type=r.getAttribute('type'),k=type==='HKQuantityTypeIdentifierBodyMass'?'weight':type==='HKQuantityTypeIdentifierBodyFatPercentage'?'fat':null;if(!k)continue;let ts=r.getAttribute('startDate')||'',d=ts.slice(0,10),val=+r.getAttribute('value'),unit=r.getAttribute('unit');if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(val)||val<=0)continue;if(k==='weight'){if(unit==='kg')val*=2.2046226218;else if(unit!=='lb')continue;if(val>1500)continue}else{if(unit!=='%'||val>100)continue}found[d]??={};if(!found[d][k]||ts>found[d][k].ts)found[d][k]={ts,val:Math.round(val*10)/10}}let count=0;for(let [d,vals] of Object.entries(found)){let old=state.body.find(x=>x.date===d);if(!old){old={date:d,weight:null,muscle:null,fat:null};state.body.push(old)}for(let [k,{val}] of Object.entries(vals))if(old[k]==null&&!(k==='weight'&&old.muscle!=null&&val<old.muscle)){old[k]=val;count++}}save();result.textContent=`Imported ${count} measurements. Existing check-ins were preserved.`}catch(e){result.textContent='Could not import this XML. Use the unzipped Apple Health export.xml file.'}}
const PHOTO_BUCKET = 'lean-bulks-progress';
const jpegDataUrl = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const photoObjectName = /^[0-9a-f-]{36}\.jpg$/;
const photoUrls = new Map();
let photoRenderEpoch = 0;
let photoMutation = false;

function photoItems(log = state) {
  return Array.isArray(log.photos) ? log.photos.filter(photo =>
    photo && typeof photo.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(photo.date) &&
    (jpegDataUrl.test(photo.image) || photoObjectName.test(photo.object))) : [];
}

function releasePhotoUrls() {
  ++photoRenderEpoch;
  for (const url of photoUrls.values()) URL.revokeObjectURL(url);
  photoUrls.clear();
}

function jpegAsBlob(image) {
  const encoded = image.slice(image.indexOf(',') + 1);
  const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  return new Blob([bytes], {type: 'image/jpeg'});
}

function photoStorage() {
  return client.storage.from(PHOTO_BUCKET);
}

async function downloadPhoto(photo, userId) {
  const {data, error} = await photoStorage().download(userId + '/' + photo.object);
  if (error || !data) throw error || Error('Photo missing');
  return data;
}

function renderPhotos() {
  releasePhotoUrls();
  const epoch = photoRenderEpoch;
  const items = photoItems().sort((a, b) => a.date.localeCompare(b.date));
  if (!items.some(photo => photo.id === photoA)) photoA = items[0]?.id || '';
  if (!items.some(photo => photo.id === photoB)) photoB = items.at(-1)?.id || '';

  const selection = (id, current) => '<select id="' + id + '" aria-label="' +
    (id === 'photoA' ? 'First photo' : 'Second photo') + '" class="full">' +
    items.map(photo => '<option value="' + esc(photo.id) + '"' + (photo.id === current ? ' selected' : '') +
      '>' + esc(fmtDate(photo.date)) + ' · ' + esc(photo.label) + '</option>').join('') + '</select>';
  const image = photo => photo
    ? '<img ' + (photo.image ? 'src="' + esc(photo.image) + '"' : 'hidden data-photo-object="' + esc(photo.object) + '"') +
        ' alt="Progress photo on ' + esc(photo.date) + '"><p class="small muted">' + esc(fmtDate(photo.date)) + '</p>'
    : '<div class="empty">No photo yet</div>';
  const blocked = photoMutation || items.length >= 12 ? ' disabled' : '';
  $('photoContent').innerHTML =
    '<div class="panel section"><h2>New progress photo</h2>' +
    '<p class="notice">' + (mode === 'cloud'
      ? 'New photos are stored in your private cloud gallery. Your project administrator can access cloud files.'
      : 'Photos are stored on this device in local preview.') + ' Add up to 12 photos.</p>' +
    '<form id="photoForm" class="stack" style="margin-top:12px"><label>Date<input name="date" type="date" required value="' + today() + '"></label>' +
    '<label>View<select name="label"><option>Front</option><option>Side</option><option>Back</option><option>Other</option></select></label>' +
    '<label>Choose photo<input name="image" type="file" accept="image/*" required></label>' +
    '<button class="primary"' + blocked + '>Save photo</button></form></div>' +
    '<div class="panel section"><h2>Compare dates</h2><div class="photo-grid" style="margin-top:12px">' +
    '<div>' + selection('photoA', photoA) + image(items.find(photo => photo.id === photoA)) + '</div>' +
    '<div>' + selection('photoB', photoB) + image(items.find(photo => photo.id === photoB)) + '</div></div></div>' +
    '<div class="panel section"><h2>Gallery · ' + items.length + '/12</h2><div class="photo-grid" style="margin-top:12px">' +
    items.map(photo => '<div class="panel">' + image(photo) + '<p class="small muted">' + esc(photo.label) + '</p>' +
      '<button class="ghost danger full small-button" data-photo-delete="' + esc(photo.id) + '"' +
      (photoMutation ? ' disabled' : '') + '>Delete</button></div>').join('') + '</div></div>';

  if (mode !== 'cloud' || !account) return;
  const userId = account.id;
  const elements = [...$('photoContent').querySelectorAll('[data-photo-object]')];
  for (const object of new Set(elements.map(el => el.dataset.photoObject))) {
    const targets = elements.filter(el => el.dataset.photoObject === object);
    downloadPhoto({object}, userId).then(blob => {
      if (epoch !== photoRenderEpoch) return;
      const url = URL.createObjectURL(blob);
      photoUrls.set(object, url);
      for (const el of targets) {
        el.src = url;
        el.hidden = false;
      }
    }).catch(() => {
      if (epoch !== photoRenderEpoch) return;
      for (const el of targets) {
        const message = document.createElement('p');
        message.className = 'notice';
        message.textContent = 'Photo unavailable. Check your connection.';
        el.replaceWith(message);
      }
    });
  }
}

async function uploadImage(file) {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = sourceUrl;
    await image.decode();
    const scale = Math.min(1, 720 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    let result = canvas.toDataURL('image/jpeg', .65);
    if (result.length > 180000) result = canvas.toDataURL('image/jpeg', .45);
    if (!jpegDataUrl.test(result) || result.length > 340000) throw Error('Unsupported image');
    return result;
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

async function removeUnlinkedPhotos(photos, epoch) {
  const removed = photos.filter(photo => photo.object);
  if (!removed.length || mode !== 'cloud' || authEpoch !== epoch) return;
  if (!await flush() || authEpoch !== epoch) return;
  const keep = new Set(photoItems().map(photo => photo.object));
  const paths = removed.filter(photo => !keep.has(photo.object)).map(photo => account.id + '/' + photo.object);
  if (!paths.length) return;
  const {error} = await photoStorage().remove(paths);
  if (error && authEpoch === epoch) toast('The gallery was saved. Cloud file cleanup needs a retry by the project owner.');
}

$('photoContent').onchange = event => {
  if (event.target.id === 'photoA') photoA = event.target.value;
  else if (event.target.id === 'photoB') photoB = event.target.value;
  else return;
  renderPhotos();
};

$('photoContent').onclick = async event => {
  const button = event.target.closest('[data-photo-delete]');
  const photo = photoItems().find(item => item.id === button?.dataset.photoDelete);
  if (!photo || photoMutation || !confirm('Delete this photo from your gallery?')) return;
  const epoch = authEpoch;
  state.photos = photoItems().filter(item => item !== photo);
  save();
  renderPhotos();
  await removeUnlinkedPhotos([photo], epoch);
};

$('photoContent').onsubmit = async event => {
  event.preventDefault();
  const values = new FormData(event.target);
  const file = values.get('image');
  if (!file?.size || photoMutation || photoItems().length >= 12) return;
  if (file.size > 20 * 1024 * 1024) {
    toast('Choose a photo under 20 MB.');
    return;
  }

  const currentLog = state;
  const epoch = authEpoch;
  const userId = account?.id;
  photoMutation = true;
  event.submitter.disabled = true;
  try {
    const image = await uploadImage(file);
    if (state !== currentLog || authEpoch !== epoch) return;
    const photo = {id: uid(), date: values.get('date'), label: values.get('label')};
    if (userId) {
      if (!await flush() || state !== currentLog || authEpoch !== epoch) return;
      const blob = jpegAsBlob(image);
      if (state !== currentLog || authEpoch !== epoch) return;
      photo.object = photo.id + '.jpg';
      const {error} = await photoStorage().upload(userId + '/' + photo.object, blob, {
        contentType: 'image/jpeg', cacheControl: '0', upsert: false
      });
      if (error) throw error;
      if (state !== currentLog || authEpoch !== epoch) return;
    } else {
      photo.image = image;
    }
    state.photos ??= [];
    state.photos.push(photo);
    save();
    if ((!userId || await flush()) && authEpoch === epoch) toast('Photo saved.');
  } catch {
    if (authEpoch === epoch) toast('Could not save the photo. Check your connection or try a JPEG or PNG.');
  } finally {
    if (authEpoch === epoch) {
      photoMutation = false;
      if (view === 'photos') renderPhotos();
    }
  }
};

function blobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function exportBackup() {
  const backup = clone(state);
  const userId = account?.id;
  const epoch = authEpoch;
  const photos = photoItems(backup);
  if (userId && photos.some(photo => photo.object)) {
    const localPhotos = await Promise.allSettled(photos.map(async photo => {
      if (!photo.object) return photo;
      const img = await downloadPhoto(photo, userId);
      const image = await blobAsDataUrl(img);
      if (!jpegDataUrl.test(image)) throw Error('Photo is not JPEG');
      return {id: photo.id, date: photo.date, label: photo.label, image};
    }));
    if (authEpoch !== epoch) return;
    if (localPhotos.some(result => result.status === 'rejected') &&
        !confirm('Some cloud photos could not be loaded. Export the log with the available photos?')) return;
    backup.photos = localPhotos.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  }
  download('lean-bulks-backup-' + today() + '.json', JSON.stringify(backup, null, 2), 'application/json');
}

function renderCoach(){let el=$('coachContent'),epoch=++coachEpoch;el.innerHTML=`<div class="panel section"><h2>Your coach code</h2><p class="notice">Give your code to clients who want to share a training summary with you. Both people must have real accounts.</p><input class="full" readonly value="${esc(account?.id||'Available after cloud login')}" id="coachCode"><button id="copyCoachCode" class="ghost full" ${mode!=='cloud'?'disabled':''} style="margin-top:8px">Copy my code</button></div><div class="panel section"><h2>Share with a coach</h2><p class="notice">Share your program name, recent completed-session count and up to eight lift records. This is a snapshot, not continuous monitoring. It never includes photos, body measurements, nutrition, email or screening answers. Update or revoke sharing anytime.</p><form id="shareForm" class="stack"><label>Coach's account code<input name="coach" required placeholder="Paste the coach's code"></label><label>Your display name (optional)<input name="display" maxlength="60" placeholder="Nickname"></label><button class="primary" ${mode!=='cloud'?'disabled':''}>Share current summary</button></form><div id="sharedWith"></div></div><div class="panel section"><h2>Client dashboard</h2><div id="clientList">${mode==='cloud'?'Loading shared summaries…':'<p class="notice">Cloud setup required for live coach sharing.</p>'}</div></div>`;if(mode==='cloud')loadCoach(epoch)}
async function loadCoach(epoch){let id=account?.id;if(!id)return;try{let [out,inc]=await Promise.all([client.from('coach_shares').select('coach_id,updated_at').eq('client_id',id),client.from('coach_shares').select('client_id,display_name,summary,updated_at').eq('coach_id',id)]);if(epoch!==coachEpoch||account?.id!==id)return;if(out.error||inc.error)throw out.error||inc.error;$('sharedWith').innerHTML=(out.data||[]).map(x=>`<div class="listitem"><div><span class="small">${esc(x.coach_id)}</span><div class="small muted">Shared ${esc(x.updated_at.slice(0,10))}</div></div><button class="ghost danger" data-revoke="${esc(x.coach_id)}">Revoke</button></div>`).join('');$('clientList').innerHTML=(inc.data||[]).map(x=>`<div class="program-day"><h3>${esc(x.display_name||'Client')}</h3><p class="notice">${esc(x.summary?.program||'Program')} · ${esc(x.summary?.sessions28??0)} finished in past 28 days · shared ${esc(x.updated_at.slice(0,10))}</p>${(Array.isArray(x.summary?.records)?x.summary.records:[]).slice(0,8).map(r=>`<div class="metric-line small"><span>${esc(r.name)}</span><strong>${esc(r.weight)} lb × ${esc(r.reps)}</strong></div>`).join('')}</div>`).join('')||'<p class="notice">No clients have shared a summary yet.</p>'}catch(e){if(epoch===coachEpoch&&account?.id===id)$('clientList').textContent='Coach sharing unavailable. Run the v2 database migration first.'}}
$('coachContent').onclick=async e=>{let b=e.target.closest('button');if(!b||mode!=='cloud')return;if(b.id==='copyCoachCode'){try{await navigator.clipboard.writeText(account.id);toast('Code copied')}catch{toast('Select and copy the code manually')}return}if(b.dataset.revoke&&confirm('Revoke this coach’s access to the shared summary?')){let {error}=await client.from('coach_shares').delete().eq('client_id',account.id).eq('coach_id',b.dataset.revoke);if(error)toast('Could not revoke access');else{toast('Access revoked');renderCoach()}}};$('coachContent').onsubmit=async e=>{e.preventDefault();if(mode!=='cloud')return;let vals=Object.fromEntries(new FormData(e.target)),coach=vals.coach.trim();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(coach)||coach===account.id){toast('Enter another user’s valid coach code');return}if(!confirm('Share the selected training summary with this account? Verify their code first.'))return;let {error}=await client.from('coach_shares').upsert({client_id:account.id,coach_id:coach,display_name:vals.display.trim(),summary:summary(),updated_at:new Date().toISOString()},{onConflict:'client_id,coach_id'});if(error)toast('Could not share. Check the code and database setup.');else{toast('Training summary shared');renderCoach()}};
document.addEventListener('click',e=>{let b=e.target.closest('[data-extra]');if(b)switchView(b.dataset.extra)});function clearExtraUI(){releasePhotoUrls();photoMutation=false;coachEpoch++;q=clone(defaults);qStep=0;proposal=null;builder=null;wellnessDate='';photoA='';photoB='';allPR=false;for(let id of ['planHome','quizPanel','builderPanel','wellnessContent','photoContent','coachContent','records'])$(id).innerHTML='';$('quizPanel').hidden=true;$('builderPanel').hidden=true;}


// BEGIN LB4 PURE
function lb4Week(sessions, dateString, target) {
  const d=new Date(dateString+'T12:00:00');
  if(!Number.isFinite(d.getTime())) throw new Error('Invalid date');
  d.setDate(d.getDate()-(d.getDay()+6)%7);
  const days=Array.from({length:7},(_,i)=>{
    const x=new Date(d);x.setDate(d.getDate()+i);
    return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');
  });
  const done=new Set(sessions.filter(s=>s.finished&&days.includes(s.date)&&s.date<=dateString).map(s=>s.date));
  const count=done.size;
  return {days,done:[...done],count,target:Math.max(1,Math.min(7,Number(target)||1))};
}
function lb4Next(sets) {
  return sets.findIndex(row=>row.some(s=>!s.done));
}
// END LB4 PURE
var lb4Focus=true,lb4Selected=0,lb4Session='',lb4QuizStep=-1;
function renderMemberHome(){
  if(!state.onboardingComplete)return;
  const root=$('memberHome'), now=today(), sessions=Object.values(state.sessions);
  const plan=programById(state.activeProgram||'starter'), week=lb4Week(sessions,now,lb41Goals().days||plan.length);
  const same=sessions.filter(s=>s.date===now&&(s.programId||'starter')===(state.activeProgram||'starter'));
  const finished=same.some(s=>s.finished), hasDraft=same.some(s=>!s.finished&&anyLogged(s));
  const deferred=state.trainingDeferred, upcoming=plan[Math.min(day,plan.length-1)]||plan[0];
  const heading=deferred?'Training on hold':finished?'Nice work today.':hasDraft?'Continue your workout':upcoming.name;
  const sub=deferred?'Your progress and recovery are available while you resolve readiness concerns.':finished?'You have a completed workout today. Rest or review your session.':upcoming.focus+' · '+upcoming.ex.length+' exercises';
  const action=deferred?'Review readiness':finished?'View workout history':hasDraft?'Resume workout':'Start workout';
  const dest=deferred?'plan':finished?'history':'workout';
  const metrics=[['Body weight','weight',' lb'],['Muscle mass','muscle',' lb'],['Body fat','fat','%']];
  $('homeDate').textContent=new Date(now+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'});
  root.innerHTML='<article class="panel start-card"><div class="start-ring" aria-hidden="true"></div><div class="eyebrow">TODAY’S NEXT STEP</div><h2>'+esc(heading)+'</h2><p class="start-meta">'+esc(sub)+'</p><button type="button" data-home-view="'+dest+'">'+action+' →</button></article>'+
    '<article class="panel"><div class="week-head"><h2>This week</h2><div class="week-score">'+week.count+'<small> / '+week.target+' days</small></div></div><div class="week-cells">'+week.days.map((d,i)=>'<div class="week-cell '+(week.done.includes(d)?'completed ':'')+(d===now?'current':'')+'"><span>'+['M','T','W','T','F','S','S'][i]+'</span><span class="week-dot" aria-label="'+esc(d+(week.done.includes(d)?' completed':' not completed'))+'">'+(week.done.includes(d)?'✓':'·')+'</span></div>').join('')+'</div><div class="bar"><span style="width:'+Math.min(100,100*week.count/week.target)+'%"></span></div><p class="notice">'+(week.count>=week.target?'Weekly goal reached. Make room for recovery.':'Every training day counts. Keep your weekly goal realistic.')+'</p></article>'+
    '<article class="panel wide"><div class="row"><h2>Progress snapshot</h2><button class="ghost home-link" data-home-view="progress">View trends</button></div><div class="member-metrics">'+metrics.map(([name,key,unit])=>{let v=latest(key);return '<div class="member-metric"><span>'+name+'</span><strong>'+(v==null?'—':esc(number(v)+unit))+'</strong><small>'+(v==null?'Not measured':'Last check-in')+'</small></div>'}).join('')+'</div><div class="home-actions"><button data-home-view="progress" data-home-checkin="true">Log a check-in<span>Update measurements</span></button><button data-home-view="history">Workout history<span>Review completed sessions</span></button></div></article>'+
    '<article class="panel"><div class="eyebrow">YOUR ROUTINE</div><h2 style="margin:8px 0">'+esc(deferred?'Readiness review':state.programs?.[state.activeProgram]?.name||'Your training plan')+'</h2><p class="notice">'+(deferred?'No automated training until readiness is reviewed.':plan.length+' sessions per week · adjustable to your schedule')+'</p><button class="ghost full" style="margin-top:14px" data-home-view="plan">View your plan</button></article>'+
    '<article class="panel"><div class="eyebrow">LEARN & RECOVER</div><h2 style="margin:8px 0">Small steps, stronger habits.</h2><p class="notice">Learn why your training works and check in with your recovery.</p><div class="home-actions"><button data-home-view="learn">Academy<span>Training fundamentals</span></button><button data-home-view="library">Movement studio<span>Find an exercise</span></button><button data-home-view="milestones">My goals<span>Celebrate progress</span></button><button data-home-view="wellness">Recovery<span>Daily check-in</span></button></div></article>';
  if(deferred)root.querySelectorAll('[data-home-view="history"]').forEach(b=>b.hidden=true);
}
$('memberHome').addEventListener('click',e=>{
  const b=e.target.closest('[data-home-view]');if(!b)return;
  if(b.dataset.homeView==='workout'){
    selectedProgram=state.activeProgram||'starter';date=today();
    const active=Object.values(state.sessions).find(s=>s.date===date&&(s.programId||'starter')===selectedProgram&&!s.finished&&anyLogged(s));
    day=active?active.day:scheduled();draft=getSession();
  }
  switchView(b.dataset.homeView);
  if(b.dataset.homeCheckin)$('bodyForm').scrollIntoView({block:'start'});
});
function lb4Tip(name){
  if(/press|push.up/i.test(name))return 'Control the lowering phase, keep wrists aligned, and use a comfortable range. Avoid bouncing or forcing painful positions.';
  if(/row|pulldown|pull.up/i.test(name))return 'Use a controlled pull without jerking your torso. Let your shoulders move naturally and stop short of painful ranges.';
  if(/squat|leg press|lunge|split squat/i.test(name))return 'Keep your feet stable and descend only as far as you can control comfortably. Choose a load that allows consistent reps.';
  if(/deadlift|back extension|hip thrust|hinge/i.test(name))return 'Move through the hips with a controlled trunk position. Do not force your lower back past a comfortable range.';
  return 'Choose a manageable weight, keep the movement controlled, and stop if you experience sharp pain. Ask a trainer if you are unsure about setup.';
}
function lb4Decorate(){
  const key=keyFor(draft);
  if(lb4Session!==key){lb4Session=key;lb4Selected=Math.max(0,lb4Next(draft.sets));}
  const els=[...$('exercises').querySelectorAll('.exercise')];
  els.forEach((el,i)=>{
    const b=document.createElement('button');b.type='button';b.className='ghost ex-focus';b.dataset.focus=String(i);b.setAttribute('aria-label','Show '+sessionPlan(draft).ex[i][0]);el.querySelector('.ex-head').append(b);const swap=document.createElement('button');swap.type='button';swap.className='ghost ex-swap';swap.dataset.swapIndex=String(i);swap.textContent='Swap';swap.setAttribute('aria-label','Swap '+sessionPlan(draft).ex[i][0]);swap.disabled=!lb41CanSwap(draft,i)||!LIB.some(e=>e[0]===sessionPlan(draft).ex[i][0]);el.querySelector('.ex-actions').prepend(swap);
    const details=document.createElement('details');details.className='form-tip';
    const title=document.createElement('summary');title.textContent='Technique tip';const p=document.createElement('p');p.textContent=lb4Tip(sessionPlan(draft).ex[i][0]);details.append(title,p);el.append(details);const advice=document.createElement('p');advice.className='last form-tip';const ex=sessionPlan(draft).ex[i],old=previous(ex[0]);advice.textContent=lb41Advice(old?.sets,ex[2],state.wellness?.[today()],state.trainingDeferred,ex[1]);el.append(advice);
  });
  lb4Update();
}
function lb4Update(){
  if(!$('focusToggle')||!draft)return;
  $('exercises').classList.toggle('focus-log',lb4Focus);
  $('focusToggle').textContent=lb4Focus?'Show all':'Focus mode';
  $('focusToggle').setAttribute('aria-pressed',String(lb4Focus));
  const next=lb4Next(draft.sets);$('nextExercise').disabled=next<0;
  $('nextExercise').textContent=next<0?'All sets done':'Next unfinished';
  $('focusLabel').textContent=lb4Focus?'Exercise '+(lb4Selected+1)+' of '+draft.sets.length:'All exercises expanded';
  $('exercises').querySelectorAll('.exercise').forEach((el,i)=>{
    el.classList.toggle('focus-current',i===lb4Selected);const swap=el.querySelector('[data-swap-index]');if(swap)swap.disabled=!lb41CanSwap(draft,i)||!LIB.some(e=>e[0]===sessionPlan(draft).ex[i][0]);
    const b=el.querySelector('[data-focus]');if(!b)return;
    b.hidden=!lb4Focus;b.textContent=i===lb4Selected?'Open':draft.sets[i].every(s=>s.done)?'Done · view':'View';
    b.setAttribute('aria-expanded',String(i===lb4Selected||!lb4Focus));
  });
}
function lb4Open(i,scroll){lb4Selected=i;lb4Focus=true;lb4Update();if(scroll)$('exercises').querySelector('[data-ex="'+i+'"]')?.scrollIntoView({block:'start',behavior:'auto'});}
$('focusToggle').onclick=()=>{lb4Focus=!lb4Focus;lb4Update()};
$('nextExercise').onclick=()=>{const i=lb4Next(draft.sets);if(i>=0)lb4Open(i,true)};
$('exercises').addEventListener('click',e=>{const b=e.target.closest('[data-focus]');if(!b)return;e.stopImmediatePropagation();lb4Open(+b.dataset.focus,false)},true);


// BEGIN LB41 PURE
function lb41Alternatives(lib,name,equipment,excluded,used){
 const source=lib.find(e=>e[0]===name);if(!source)return [];
 return lib.filter(e=>e[0]!==name&&e[1]===source[1]&&e[3]===source[3]&&(!equipment||e[2]===equipment||e[2]==='bodyweight')&&!used.includes(e[0])&&!excluded.some(v=>(v==='Squats'&&e[3]==='squat')||(v==='Lunges'&&e[3]==='single')||(v==='Deadlifts / RDLs'&&/deadlift/i.test(e[0]))||(v==='Back extensions'&&/back extension/i.test(e[0]))||(v==='Overhead pressing'&&e[3]==='overhead')||(v==='Bench pressing'&&e[3]==='push')||(v==='Pulling overhead'&&e[3]==='pull')||(v==='Hanging exercises'&&/hanging/i.test(e[0]))));
}
function lb41CanSwap(s,i){return !s.finished&&Array.isArray(s.sets[i])&&s.sets[i].every(x=>!x.done&&(x.r===''||x.r==null))}
function lb41Rank(sessions,now){const n=new Set(sessions.filter(s=>s.finished&&s.date<=now).map(s=>s.date)).size;const tiers=[[0,'Starting out'],[1,'First step'],[5,'Building momentum'],[15,'Consistent'],[40,'Established'],[100,'Long-term habit']];return {count:n,title:tiers.filter(t=>t[0]<=n).pop()[1],next:tiers.find(t=>t[0]>n)?.[0]??null}}
function lb41Advice(sets,range,recovery,deferred,expected){
 if(deferred)return 'Training is paused. Resolve readiness concerns first.';
 if(recovery&&(Number(recovery.energy)>0&&Number(recovery.energy)<=2||Number(recovery.stress)>=4||recovery.sleep!=null&&recovery.sleep!==''&&Number(recovery.sleep)<6))return 'Your recovery check-in suggests an easier day. Consider lighter weights, fewer sets, or rest. Do not push through symptoms.';
 const top=Number(String(range).split(/[–-]/).pop());
 if(Array.isArray(sets)&&sets.length>=expected&&expected>0&&Number.isFinite(top)&&sets.every(s=>s.done&&Number(s.r)>=top&&Number(s.w)>0))return 'You reached the upper rep target last time. If technique and effort were comfortable, consider the smallest available increase; otherwise repeat the load.';
 return sets?.length?'Use your previous session as a guide. Keep reps controlled and stop with a few reps in reserve.':'Start with a manageable load and learn the movement before increasing difficulty.';
}
function lb41StrengthHit(sessions,target,planFor,now){return !!target&&sessions.some(s=>s.date<=now&&planFor(s).ex.some((e,i)=>e[0]===target.exercise&&s.sets[i]?.some(x=>x.done&&Number(x.w)>=target.weight&&Number(x.r)>=target.reps)))}
function lb41ValidGoals(g){return !!g&&Number.isInteger(g.days)&&g.days>=0&&g.days<=7&&Number.isInteger(g.cardio)&&g.cardio>=0&&g.cardio<=600&&(g.strength===null||!!g.strength&&typeof g.strength.exercise==='string'&&g.strength.exercise.length>0&&g.strength.exercise.length<=100&&Number.isFinite(g.strength.weight)&&g.strength.weight>=0&&g.strength.weight<=2000&&Number.isInteger(g.strength.reps)&&g.strength.reps>=1&&g.strength.reps<=30)}
// END LB41 PURE


const lb41Equipment={gym:'Gym equipment',dumbbell:'Dumbbells',band:'Resistance band',bodyweight:'Bodyweight'};
let lb41Muscle='',lb41Swap=-1;
function lb41Theme(v){const val=['system','light','dark'].includes(v)?v:'system';document.documentElement.dataset.theme=val==='system'?(window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):val;$('appearance').value=val;try{localStorage.setItem('lb41-theme',val)}catch{}}
let lb41StoredTheme='dark';try{lb41StoredTheme=localStorage.getItem('lb41-theme')||'dark'}catch{}
lb41Theme(lb41StoredTheme);$('appearance').onchange=e=>lb41Theme(e.target.value);window.matchMedia('(prefers-color-scheme: light)').addEventListener?.('change',()=>{if($('appearance').value==='system')lb41Theme('system')});
function lb41Library(){const filters=['',...new Set(LIB.map(e=>e[1]))];$('muscleFilters').innerHTML=filters.map(m=>'<button type="button" data-lib-muscle="'+esc(m)+'" aria-pressed="'+(lb41Muscle===m)+'">'+esc(m||'All')+'</button>').join('');document.querySelectorAll('.map-region').forEach(el=>el.classList.toggle('selected',el.dataset.muscle===lb41Muscle));const query=$('librarySearch').value.trim().toLowerCase(),eq=$('libraryEquipment').value;const rows=LIB.filter(e=>(!lb41Muscle||e[1]===lb41Muscle)&&(!eq||e[2]===eq)&&(!query||e.join(' ').toLowerCase().includes(query)));$('libraryCount').textContent=rows.length+' movements';$('libraryList').innerHTML=rows.map(e=>'<details class="library-card"><summary><strong>'+esc(e[0])+'</strong><span class="library-meta">'+esc(e[1]+' · '+lb41Equipment[e[2]])+'</span></summary><p>'+esc(e[4])+'</p><p>'+esc(lb4Tip(e[0]))+'</p></details>').join('')||'<p class="empty">No matching movements. Try another filter.</p>'}
$('library').addEventListener('click',e=>{const b=e.target.closest('[data-lib-muscle], [data-muscle]');if(!b)return;lb41Muscle=b.dataset.libMuscle??b.dataset.muscle;lb41Library();if(b.hasAttribute('data-lib-muscle'))[...$('muscleFilters').querySelectorAll('button')].find(x=>x.dataset.libMuscle===lb41Muscle)?.focus()});
$('librarySearch').oninput=lb41Library;$('libraryEquipment').onchange=lb41Library;
function lb41Choices(){if(lb41Swap<0)return [];const p=sessionPlan(draft);return lb41Alternatives(LIB,p.ex[lb41Swap][0],$('swapEquipment').value,Array.isArray(state.assessment?.avoid)?state.assessment.avoid:[],p.ex.map(e=>e[0]))}
function lb41SwapChoices(){if(lb41Swap<0)return;$('swapDescription').textContent='Replace '+sessionPlan(draft).ex[lb41Swap][0]+' for this session only. Start with a fresh load. Your saved plan and past workouts stay unchanged.';$('swapList').innerHTML=lb41Choices().map(e=>'<button class="swap-option ghost" type="button" data-swap-name="'+esc(e[0])+'">'+esc(e[0])+'<small>'+esc(lb41Equipment[e[2]]+' · '+e[4])+'</small></button>').join('')||'<p class="notice">No matching substitute. Try another equipment filter or skip this movement rather than forcing an unsuitable substitute.</p>'}
function lb41OpenSwap(i){if(state.trainingDeferred||!lb41CanSwap(draft,i)){toast('Swap before logging reps or completing a set.');return}lb41Swap=i;$('swapEquipment').value='';lb41SwapChoices();if(!$('swapDialog').open)$('swapDialog').showModal()}
$('closeSwap').onclick=()=>{$('swapDialog').close();lb41Swap=-1};$('swapDialog').addEventListener('close',()=>{lb41Swap=-1});$('swapEquipment').onchange=lb41SwapChoices;
$('swapList').onclick=e=>{const b=e.target.closest('[data-swap-name]'),i=lb41Swap;if(!b||i<0||state.trainingDeferred||!lb41CanSwap(draft,i))return;const item=lb41Choices().find(x=>x[0]===b.dataset.swapName);if(!item)return;const next=clone(sessionPlan(draft));next.ex[i]=[item[0],...next.ex[i].slice(1)];draft.plan=next;draft.sets[i]=draft.sets[i].map(()=>({w:'',r:'',done:false}));persistDraft();$('swapDialog').close();lb4Selected=i;renderWorkout();toast('Exercise swapped for this session')};
$('exercises').addEventListener('click',e=>{const b=e.target.closest('[data-swap-index]');if(!b)return;e.stopImmediatePropagation();lb41OpenSwap(+b.dataset.swapIndex)},true);
function lb41Goals(){return lb41ValidGoals(state.personalGoals)?state.personalGoals:{days:0,cardio:0,strength:null}}
function lb41Milestones(){const g=lb41Goals(),now=today(),sessions=Object.values(state.sessions),rank=lb41Rank(sessions,now),week=lb4Week(sessions,now,g.days||programById(state.activeProgram||'starter').length),cardio=week.days.filter(d=>d<=now).reduce((n,d)=>n+Math.max(0,Number(state.wellness?.[d]?.cardio)||0),0),hit=lb41StrengthHit(sessions,g.strength,sessionPlan,now);$('rankContent').innerHTML='<article class="panel"><div class="rank-label">Personal consistency level</div><div class="rank-value">'+rank.title+'</div><p>'+rank.count+' distinct completed training days. '+(rank.next===null?'Highest milestone reached.':(rank.next-rank.count)+' to the next milestone.')+'</p><p class="notice">No comparison with others; no reset for missed days.</p></article><article class="panel section"><h2>This week</h2><div class="rank-value">'+week.count+' / '+week.target+' days</div><div class="bar"><span style="width:'+Math.min(100,100*week.count/week.target)+'%"></span></div><p class="notice">Cardio logged: '+number(cardio)+' min'+(g.cardio?' / '+g.cardio+' min goal':'')+'.</p><div class="milestone-grid">'+[[rank.count>=1,'First session','1 training day'],[rank.count>=5,'Momentum','5 training days'],[week.count>=week.target,'Weekly rhythm','Your training goal'],[g.cardio>0&&cardio>=g.cardio,'Cardio habit',g.cardio?'Your cardio goal':'Optional goal'],[hit,'Strength target',g.strength?esc(g.strength.exercise)+' · '+number(g.strength.weight)+' lb × '+g.strength.reps:'Optional goal'],[rank.count>=40,'Established','40 training days']].map(([ok,title,sub])=>'<div class="milestone"><strong>'+title+'</strong><span>'+(ok?'Reached · ':'')+sub+'</span></div>').join('')+'</div></article>';$('weeklyGoal').value=String(g.days);$('cardioGoal').value=g.cardio||'';const names=[...new Set([...LIB.map(e=>e[0]),...programById(state.activeProgram||'starter').flatMap(d=>d.ex.map(e=>e[0])),...sessions.flatMap(s=>sessionPlan(s).ex.map(e=>e[0])),...(g.strength?[g.strength.exercise]:[])])].sort();$('strengthExercise').innerHTML='<option value="">No strength goal</option>'+names.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('');$('strengthExercise').value=g.strength?.exercise||'';$('strengthWeight').value=g.strength?.weight??'';$('strengthReps').value=g.strength?.reps??''}
$('personalGoals').onsubmit=e=>{e.preventDefault();const exercise=$('strengthExercise').value,w=$('strengthWeight').value,rep=$('strengthReps').value,g={days:Number($('weeklyGoal').value),cardio:Number($('cardioGoal').value),strength:exercise?{exercise,weight:+w,reps:+rep}:null};if(exercise&&(w===''||rep==='')||!lb41ValidGoals(g)){toast('Check your goal values.');return}state.personalGoals=g;save();lb41Milestones();toast('Personal goals saved')};
function lb41Clear(){if($('swapDialog').open)$('swapDialog').close();lb41Swap=-1;lb41Muscle='';$('librarySearch').value='';$('libraryEquipment').value='';$('libraryList').innerHTML='';$('rankContent').innerHTML='';$('strengthExercise').innerHTML='';$('strengthWeight').value='';$('strengthReps').value='';$('cardioGoal').value='';$('weeklyGoal').value='0'}


// BEGIN LB42 PURE
function lb42Percent(value,target){return Number.isFinite(value)&&Number.isFinite(target)&&target>0?Math.max(0,Math.min(100,Math.round(value/target*100))):0}
function lb42Schedule(days,plan,sessions,now){
 const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
 return days.map(d=>{const day=weekdays[new Date(d+'T12:00:00').getDay()];const scheduled=plan.map((p,i)=>({p,i})).filter(x=>x.p.day===day);const completed=sessions.filter(s=>s.date===d&&d<=now&&s.finished);return {date:d,day,scheduled,completed:completed.length}});
}
// END LB42 PURE
function lb42Ring(value,target,label){const pct=lb42Percent(value,target);return '<div class="dash-ring" style="--pct:'+pct+'%" role="img" aria-label="'+esc(label+': '+pct+' percent')+'"><span>'+pct+'%</span></div>'}
function lb42WeekHTML(rows,now){return '<div class="week-planner">'+rows.map(r=>'<div class="planner-day '+(r.date===now?'current ':'')+(r.completed?'done':'')+'"><span class="day-name">'+esc(r.day)+'</span><span class="day-no">'+Number(r.date.slice(-2))+'</span><span class="day-task '+(!r.scheduled.length?'rest':'')+'">'+esc(r.scheduled.map(x=>x.p.name).join(' / ')||'Rest / flexible')+'</span>'+(r.completed?'<span class="done-mark">✓ Done</span>':'')+'</div>').join('')+'</div>'}
function lb42Calendar(){
 const now=today(),plan=programById(state.activeProgram||'starter'),sessions=Object.values(state.sessions),week=lb4Week(sessions,now,plan.length);
 const rows=lb42Schedule(week.days,state.trainingDeferred?[]:plan,sessions,now);
 $('calendarContent').innerHTML='<div class="row"><h2>'+esc(fmtDate(week.days[0])+' – '+fmtDate(week.days[6]))+'</h2><span class="pill">This week</span></div>'+lb42WeekHTML(rows,now)+'<div class="planner-detail">'+rows.map(r=>'<div class="row"><div><strong>'+esc(r.day+' · '+fmtDate(r.date))+'</strong><div class="small muted">'+esc(r.scheduled.map(x=>x.p.name).join(' / ')||'Rest / flexible')+'</div></div><span class="small muted">'+(r.completed?r.completed+' completed':'')+'</span></div>').join('')+'</div>';
}
function lb42Home(){
 if(!state.onboardingComplete)return;
 const root=$('memberHome'),now=today(),sessions=Object.values(state.sessions),plan=programById(state.activeProgram||'starter'),g=lb41Goals(),week=lb4Week(sessions,now,g.days||plan.length),rows=lb42Schedule(week.days,state.trainingDeferred?[]:plan,sessions,now);
 const same=sessions.filter(s=>s.date===now&&(s.programId||'starter')===(state.activeProgram||'starter')),active=same.find(s=>!s.finished&&anyLogged(s)),finished=same.some(s=>s.finished),deferred=state.trainingDeferred,scheduledToday=rows.find(x=>x.date===now)?.scheduled[0],upcoming=active?sessionPlan(active):scheduledToday?.p;
 const action=deferred?'Review readiness':active?'Resume workout':finished?'View workout history':upcoming?'Start workout':'View training plan',dest=deferred?'plan':active?'workout':finished?'history':upcoming?'workout':'plan';
 const heading=deferred?'Training on hold':active?'Continue your workout':finished?'Nice work today.':upcoming?.name||'A day to recharge.';
 const sub=deferred?'Resolve readiness concerns before training.':active||upcoming&&!finished?upcoming.focus+' · '+upcoming.ex.length+' exercises':finished?'You completed a session today. Give yourself time to recover.':'No training session is scheduled today. Rest, move gently or review your plan.';
 const rec=state.wellness?.[now]||{},sleep=rec.sleep==null||rec.sleep===''?null:Number(rec.sleep),energy=rec.energy==null||rec.energy===''?null:Number(rec.energy),cardio=week.days.filter(d=>d<=now).reduce((n,d)=>n+Math.max(0,Number(state.wellness?.[d]?.cardio)||0),0),rank=lb41Rank(sessions,now),metrics=[['Body weight','weight',' lb'],['Muscle mass','muscle',' lb'],['Body fat','fat','%']];
 const hour=new Date().getHours();$('home').querySelector('h1').textContent=hour<12?'Good morning.':hour<18?'Good afternoon.':'Good evening.';
 $('homeDate').textContent=new Date(now+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'});
 root.innerHTML='<article class="panel start-card dash-card dash-feature"><div class="start-ring" aria-hidden="true"></div><div class="eyebrow">YOUR NEXT STEP</div><h2>'+esc(heading)+'</h2><p class="start-meta">'+esc(sub)+'</p><button type="button" data-home-view="'+dest+'">'+action+' →</button><p class="dash-note">Progress is personal. Make today work for you.</p></article>'+
 '<article class="panel dash-card dash-week"><div class="dash-kicker">Weekly rhythm</div><div class="ring-wrap"><div><div class="dash-number">'+week.count+'<small> / '+week.target+' days</small></div><p class="dash-note">Training days</p></div>'+lb42Ring(week.count,week.target,'Weekly training goal')+'</div><button class="ghost dash-action" data-home-view="milestones">My goals →</button></article>'+
 '<article class="panel dash-card dash-recovery"><div class="dash-kicker">Recovery today</div><div class="dash-number">'+(sleep===null?'—':esc(number(sleep))+'<small> hr</small>')+'</div><p class="dash-note">'+(energy===null?'No energy check-in':'Energy '+esc(number(energy))+' / 5')+'</p><button class="ghost dash-action" data-home-view="wellness">Check in →</button></article>'+
 '<article class="panel dash-card dash-progress"><div class="row"><h2>Body composition</h2><button class="ghost home-link" data-home-view="progress">Trends →</button></div><div class="dash-metric-row">'+metrics.map(([n,k,u])=>{const v=latest(k);return '<div class="member-metric"><span>'+n+'</span><strong>'+(v==null?'—':esc(number(v)+u))+'</strong><small>'+(v==null?'Not measured':'Latest check-in')+'</small></div>'}).join('')+'</div><button class="ghost dash-action" data-home-view="progress" data-home-checkin="true">Log measurements</button></article>'+
 '<article class="panel dash-card dash-calendar"><div class="row"><h2>This week</h2><button class="ghost home-link" data-home-view="calendar">Calendar →</button></div>'+lb42WeekHTML(rows,now)+'</article>'+
 '<article class="panel dash-card dash-goals"><div class="dash-kicker">Personal milestones</div><div class="ring-wrap"><div><h2>'+esc(rank.title)+'</h2><p class="dash-note">'+rank.count+' completed training days</p></div>'+lb42Ring(rank.count,rank.next??rank.count,'Next consistency milestone')+'</div><p class="dash-note">Cardio: '+esc(number(cardio))+' min'+(g.cardio?' / '+g.cardio+' min goal':' this week')+'</p><button class="ghost dash-action" data-home-view="milestones">Explore achievements →</button></article>'+
 '<article class="panel dash-card dash-tools"><h2>Explore & learn</h2><div class="dash-actions"><button data-home-view="library">Movement studio<small>Find exercises</small></button><button data-home-view="learn">Academy<small>Build knowledge</small></button><button data-home-view="wellness">Recovery<small>Daily check-in</small></button><button data-home-view="progress">Progress<small>Review your trends</small></button></div></article>'+
 '<article class="panel dash-card dash-plan"><div class="dash-kicker">Your routine</div><h2>'+esc(deferred?'Readiness review':state.programs?.[state.activeProgram]?.name||'Your training plan')+'</h2><p class="dash-note">'+(deferred?'Automated training is paused.':plan.length+' planned training days per week')+'</p><div class="dash-actions"><button data-home-view="plan">View plan</button>'+(deferred?'':'<button data-home-view="history">Workout history</button>')+'</div></article>';
}

const allowSignup = window.LEAN_BULKS_CONFIG?.allowSignup === true;

function loadSupabase() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'vendor/supabase.js';
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

(async () => {
  const cfg = window.LEAN_BULKS_CONFIG || {};
  $('signupTab').hidden = !allowSignup;
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(cfg.url || '') ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(cfg.key || '')) {
    showGate('Cloud setup required. You can try the local preview.');
    $('authSubmit').disabled = true;
    $('forgotPassword').disabled = true;
    $('previewButton').hidden = false;
    return;
  }

  authBusy(true);
  try {
    await loadSupabase();
    client = window.supabase.createClient(cfg.url, cfg.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce'
      },
      global: {fetch: (input, options) => fetch(input, {...options, cache: 'no-store'})}
    });

    client.auth.onAuthStateChange((event, session) => {
      setTimeout(() => {
        if (event === 'PASSWORD_RECOVERY') {
          ++authEpoch;
          recovering = true;
          showGate('Enter a new password.');
          setAuthMode('recovery');
          authBusy(false);
        } else if (event === 'SIGNED_OUT') {
          ++authEpoch;
          recovering = false;
          showGate('Logged out.');
          authBusy(false);
        } else if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session && !recovering) {
          loadAccount(session);
        } else if (event === 'INITIAL_SESSION' && !session) {
          const returnedFromEmail = new URLSearchParams(location.search).has('code');
          showGate(returnedFromEmail
            ? 'Open the email link in the browser where you requested it, or request a new link.'
            : allowSignup ? 'Log in or create an account.' : 'Log in with your beta account.');
          authBusy(false);
        }
      }, 0);
    });
  } catch {
    showGate('Could not start secure sign-in. Reload the page to retry.');
  }
})();
