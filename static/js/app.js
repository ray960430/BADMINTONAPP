(() => {
  'use strict';
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const byId = id => document.getElementById(id);
  const safeText = (id, value) => { const el=byId(id); if(el) el.textContent=value; };
  const safeToggle = (id, name, value) => { const el=byId(id); if(el) el.classList.toggle(name,value); };
  const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const state = { districts:[], categories:[], venues:[], user:null, favoriteIds:new Set(), format:null, game:null, chart:null, reportCharts:[], history:[], timer:null, coinTimer:null, elapsed:0, running:false, serve:null, locked:false, historyCharts:new Map() };
  const api = async (url, options={}) => {
    const r = await fetch(url, {headers:{'Content-Type':'application/json'}, ...options});
    const contentType = r.headers.get('content-type') || '';
    let d;
    if (contentType.includes('application/json')) {
      try { d = await r.json(); }
      catch { throw Error(`伺服器回傳的 JSON 格式無法讀取（HTTP ${r.status}）。請稍後重試。`); }
    } else {
      const body = await r.text();
      if (!r.ok) throw Error(`伺服器發生錯誤（HTTP ${r.status}），未收到 JSON 回應。請確認 Render 部署狀態後重試。`);
      console.error('Expected JSON API response:', url, body.slice(0, 300));
      throw Error('伺服器回傳非 JSON 資料，請重新整理頁面；若持續發生，請確認 Render 部署版本。');
    }
    if(!r.ok) { const error = Error(d?.error || `服務暫時無法使用（HTTP ${r.status}）`); error.status = r.status; throw error; }
    return d;
  };
  const fmt = n => `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;

  function switchTab(name){ $$('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===name)); $$('.panel').forEach(p=>p.classList.toggle('active',p.id===`panel-${name}`)); if(name==='account')renderAccount(); const tabs=$('.tabs'); if(tabs)window.scrollTo({top:tabs.offsetTop-12,behavior:'smooth'}); }
  $$('.tab').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
  $$('[data-go]').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.go)));
  const debounce=(fn,ms)=>{let t;return()=>{clearTimeout(t);t=setTimeout(fn,ms)}};

  async function init(){
    const d=await api('/api/venues');
    state.districts=[...d.districts];
    const districtChips=byId('districtChips'), categoryChips=byId('categoryChips');
    if(districtChips)districtChips.innerHTML=d.districts.map(x=>`<button class="chip selected" data-district="${esc(x)}">${esc(x)}</button>`).join('');
    if(categoryChips)categoryChips.innerHTML=d.categories.map(x=>`<button class="chip selected" data-category="${esc(x)}">${esc(x)}</button>`).join('');
    $$('.chip[data-district]').forEach(b=>b.onclick=()=>{b.classList.toggle('selected');state.districts=$$('.chip[data-district].selected').map(x=>x.dataset.district);loadVenues()});
    $$('.chip[data-category]').forEach(b=>b.onclick=()=>{b.classList.toggle('selected');state.categories=$$('.chip[data-category].selected').map(x=>x.dataset.category);loadVenues()});
    const all=byId('districtAll'),clear=byId('districtClear'),keyword=byId('keyword'),openOnly=byId('openOnly');
    if(all)all.onclick=()=>{$$('.chip[data-district]').forEach(x=>x.classList.add('selected'));state.districts=$$('.chip[data-district]').map(x=>x.dataset.district);loadVenues()};
    if(clear)clear.onclick=()=>{$$('.chip[data-district]').forEach(x=>x.classList.remove('selected'));state.districts=[];loadVenues()};
    if(keyword)keyword.oninput=debounce(loadVenues,160); if(openOnly)openOnly.onchange=loadVenues;
    await loadVenues();
    const sess=await api('/api/session');state.user=sess.username||null;await renderHeader();
    const ruleset=byId('ruleset'),target=byId('target'),deuce=byId('deuce');
    if(ruleset)ruleset.onchange=()=>safeToggle('customOptions','hidden',ruleset.value!=='custom');
    if(target)target.onchange=updateCaps;
    if(deuce)deuce.onchange=()=>safeToggle('capWrap','hidden',!deuce.checked);
    const matchType=byId('matchType');if(matchType)matchType.onchange=()=>{updateSetupPlayerInputs();clearTimeout(state.coinTimer);const coin=byId('coin');if(coin)coin.classList.remove('flipping');state.locked=false;state.serve=null;const start=byId('startMatch');if(start)start.disabled=true;safeToggle('lockServe','hidden',true);safeText('coinResult','賽事形式已更新，請決定先發方。')};
    updateCaps();bindSetup();bindScore();bindAuth();
    updateSetupPlayerInputs();
  }
  async function loadVenues(){
    const p=new URLSearchParams();state.districts.forEach(x=>p.append('districts',x));state.categories.forEach(x=>p.append('categories',x));
    const keyword=byId('keyword'),openOnly=byId('openOnly');if(keyword&&keyword.value)p.set('keyword',keyword.value);if(openOnly&&openOnly.checked)p.set('open_only','true');
    const d=await api('/api/venues?'+p);state.venues=d.venues;
    safeText('venueCount',d.count);safeToggle('venueEmpty','hidden',d.count>0);
    const grid=byId('venueGrid');if(!grid)return;
    grid.innerHTML=d.venues.map(v=>`<article class="venue-card"><div class="venue-card-top"><span class="badge">${esc(v['類別'])}</span><button class="heart ${state.favoriteIds.has(v['編號'])?'liked':''}" data-favorite="${esc(v['編號'])}" title="收藏">${state.favoriteIds.has(v['編號'])?'♥':'♡'}</button></div><h3>${esc(v['名稱'])}</h3><p class="venue-location">⌖ ${esc(v['鄉鎮市區'])}　${esc(v['完整地址'])}</p><div class="venue-info"><b>零打／服務</b><p>${esc(v['零打資訊或服務項目'])}</p><b>開放／租借</b><p>${esc(v['租借資訊或常態開放時間'])}</p><b>場地特色</b><p>${esc(v['場地與營業特色'])}</p></div><div class="card-links"><a class="btn btn-map" href="${esc(v.google_maps_url)}" target="_blank" rel="noopener">⌖ 開啟 Google 地圖</a><a class="source-link" href="${esc(v['資料來源網址'])}" target="_blank" rel="noopener">資料來源 ↗</a></div></article>`).join('');
    $$('[data-favorite]').forEach(b=>b.onclick=()=>favorite(b.dataset.favorite));
  }
  async function favorite(id){if(!state.user){const dlg=byId('authDialog');if(dlg)dlg.showModal();return}try{const r=await api('/api/favorites',{method:'POST',body:JSON.stringify({venue_id:id})});r.saved?state.favoriteIds.add(id):state.favoriteIds.delete(id);await loadVenues()}catch(e){alert(e.message)}}

  function bindSetup(){
    const requireNames=()=>{if(setupNamesComplete())return true;alert('請先填寫雙方隊名與目前賽事形式所需的球員暱稱。');return false};
    const coin=byId('coin');if(coin)coin.onclick=()=>{if(!requireNames())return;clearTimeout(state.coinTimer);const names=[byId('teamA')?.value||'A 方',byId('teamB')?.value||'B 方'],winner=Math.random()<.5?0:1;state.serve=null;state.locked=false;const start=byId('startMatch');if(start)start.disabled=true;safeToggle('lockServe','hidden',true);safeText('coinResult','硬幣翻轉中…');coin.classList.add('flipping');state.coinTimer=setTimeout(()=>{coin.classList.remove('flipping');state.serve=winner?'B':'A';safeText('coinResult',`${names[winner]} 獲得先發選擇`);safeText('lockServe',`確定由 ${names[winner]} 先發球`);safeToggle('lockServe','hidden',false)},850)};
    ['A','B'].forEach(side=>{const btn=byId(`serve${side}`);if(btn)btn.onclick=()=>{if(!requireNames())return;clearTimeout(state.coinTimer);const coin=byId('coin');if(coin)coin.classList.remove('flipping');state.serve=side;state.locked=false;const start=byId('startMatch');if(start)start.disabled=true;const team=byId(side==='A'?'teamA':'teamB');safeText('coinResult',`${team?.value||side+' 方'} 確定先發`);safeText('lockServe','確定由此方先發球');safeToggle('lockServe','hidden',false)}});
    const lock=byId('lockServe');if(lock)lock.onclick=()=>{if(!requireNames()||!state.serve)return;state.locked=true;const start=byId('startMatch');if(start)start.disabled=false;safeText('coinResult',`${byId('coinResult')?.textContent||''} ✓ 已確認`)};
    ['teamA','teamB','playerA1','playerA2','playerB1','playerB2'].forEach(id=>{const input=byId(id);if(input)input.addEventListener('input',()=>{state.locked=false;const start=byId('startMatch');if(start)start.disabled=true;state.serve=null;clearTimeout(state.coinTimer);const coin=byId('coin');if(coin)coin.classList.remove('flipping');safeToggle('lockServe','hidden',true);safeText('coinResult','名稱已更新，請重新決定先發方。')})});
    const start=byId('startMatch');if(start)start.onclick=startMatch;
  }
  function setupNamesComplete(){const mode=byId('matchType')?.value||'單打';const required=['teamA','teamB',...(mode==='雙打'?['playerA1','playerA2','playerB1','playerB2']:['playerA2','playerB2'])];return required.every(id=>Boolean(byId(id)?.value?.trim()))}
  function updateSetupPlayerInputs(){const doubles=byId('matchType')?.value==='雙打';$$('.setup-player-slot.doubles-slot').forEach(el=>el.classList.toggle('hidden',!doubles));const court=$('.setup-court');if(court){court.classList.toggle('doubles',doubles);court.classList.toggle('singles',!doubles)}}
  function updateCaps(){const target=byId('target'),cap=byId('cap');if(!target||!cap)return;const t=Number(target.value);cap.innerHTML=Array.from({length:Math.max(0,30-t)},(_,i)=>{const m=t+1+i;return `<option value="${m}">${m} 分 (${m}:${m-1})</option>`}).join('');cap.value=String(Math.min(30,t+7));}
  function startMatch(){
    if(!state.locked||!state.serve)return;
    if(!setupNamesComplete()){alert('請先填妥隊名與站位球員暱稱，再決定先發方。');state.locked=false;const start=byId('startMatch');if(start)start.disabled=true;return}
    const bwf=byId('ruleset')?.value==='bwf',customBest=Number(byId('bestOf')?.value||3);
    state.format={name:bwf?'2027 國際賽標準制｜BWF 3×15':'彈性計分模式',target:bwf?15:Number(byId('target')?.value||21),targetScore:bwf?15:Number(byId('target')?.value||21),cap:bwf?21:Number(byId('cap')?.value||30),deuce:bwf?true:Boolean(byId('deuce')?.checked),bestOf:bwf?3:customBest,totalSets:bwf?3:customBest,enableMidSetSwitch:bwf?true:Boolean(byId('midSetSwitch')?.checked),matchType:byId('matchType')?.value||'單打'};
    const teamA=byId('teamA')?.value||'A 方',teamB=byId('teamB')?.value||'B 方';
    const singles=state.format.matchType==='單打';
    state.game={scoreA:0,scoreB:0,setsA:0,setsB:0,gameNo:1,serving:state.serve,completedSets:[],trajectory:[{a:0,b:0}],undoStack:[],setLocked:false,matchOver:false,matchWinner:null,isSidesSwapped:false,hasSwitchedMidSet:false,midSwitchPending:false,playerPositions:{A:{left:singles?'':(byId('playerA1')?.value||`${teamA} 隊員 1`),right:byId('playerA2')?.value||(singles?teamA:`${teamA} 隊員 2`)},B:{left:singles?'':(byId('playerB1')?.value||`${teamB} 隊員 1`),right:byId('playerB2')?.value||(singles?teamB:`${teamB} 隊員 2`)}}};
    state.elapsed=0;state.running=false;clearInterval(state.timer);safeText('timer','00:00');safeText('timerToggle','開始計時');
    safeToggle('setup','hidden',true);safeToggle('game','hidden',false);safeText('gameBadge',state.format.name);safeText('labelA',byId('teamA')?.value||'A 方');safeText('labelB',byId('teamB')?.value||'B 方');
    const chartGame=byId('chartGame');if(chartGame)chartGame.innerHTML=Array.from({length:state.format.bestOf},(_,i)=>`<option value="${i+1}">第 ${i+1} 局</option>`).join('');
    drawCourt();renderScore();redrawGraph();
  }
  function checkSetWinner(scoreA,scoreB,rules){
    const high=Math.max(scoreA,scoreB),low=Math.min(scoreA,scoreB);
    if(rules.deuce===false)return high>=rules.target;
    if(rules.mode==='bwf')return high>=21||(high>=15&&high-low>=2);
    return (high>=rules.target&&high-low>=2)||(high>=rules.cap&&low===rules.cap-1);
  }
  function getPointLabel(team){
    const g=state.game;if(!g||g.matchOver||g.setLocked||!['A','B'].includes(team))return null;
    const rules={...state.format,mode:state.format.name.startsWith('2027')?'bwf':'custom'};
    const simA=g.scoreA+(team==='A'?1:0),simB=g.scoreB+(team==='B'?1:0);
    if(!checkSetWinner(simA,simB,rules))return null;
    const setsToWin=Math.floor(state.format.bestOf/2)+1;
    const currentSetsWon=team==='A'?g.setsA:g.setsB;
    return currentSetsWon+1>=setsToWin?'Match point':'Game point';
  }
  function takeSnapshot(){const g=state.game;return {scoreA:g.scoreA,scoreB:g.scoreB,setsA:g.setsA,setsB:g.setsB,gameNo:g.gameNo,serving:g.serving,completedSets:JSON.parse(JSON.stringify(g.completedSets)),trajectory:JSON.parse(JSON.stringify(g.trajectory)),playerPositions:JSON.parse(JSON.stringify(g.playerPositions)),setLocked:g.setLocked,matchOver:g.matchOver,matchWinner:g.matchWinner,isSidesSwapped:g.isSidesSwapped,hasSwitchedMidSet:g.hasSwitchedMidSet,midSwitchPending:g.midSwitchPending,elapsed:state.elapsed};}
  function restoreSnapshot(s){if(!state.game)return;const g=state.game;Object.assign(g,{scoreA:s.scoreA,scoreB:s.scoreB,setsA:s.setsA,setsB:s.setsB,gameNo:s.gameNo,serving:s.serving,completedSets:s.completedSets,trajectory:s.trajectory,playerPositions:s.playerPositions,setLocked:s.setLocked,matchOver:s.matchOver,matchWinner:s.matchWinner,isSidesSwapped:s.isSidesSwapped,hasSwitchedMidSet:s.hasSwitchedMidSet,midSwitchPending:s.midSwitchPending});state.elapsed=s.elapsed;safeText('timer',fmt(state.elapsed));safeText('matchMessage','');safeToggle('nextSetWrap','hidden',!g.setLocked||g.matchOver);safeToggle('winnerBanner','hidden',!g.matchOver);drawCourt();renderScore();redrawGraph();}
  // Rally transaction order: mutate score + trajectory + Undo, paint score and chart, then adjudicate.
  function addScore(team){
    const g=state.game;if(!g||g.matchOver||g.setLocked||g.midSwitchPending||!['A','B'].includes(team))return;
    g.undoStack.push(takeSnapshot());
    const wasServing=g.serving;if(team==='A')g.scoreA+=1;else g.scoreB+=1;
    if(state.format.matchType==='雙打'&&team===wasServing){const p=g.playerPositions[team];[p.left,p.right]=[p.right,p.left]}
    if(team!==wasServing)g.serving=team;
    const point={a:g.scoreA,b:g.scoreB};g.trajectory.push(point);
    renderScore();redrawGraph();
    const rules={...state.format,mode:state.format.name.startsWith('2027')?'bwf':'custom'};
    if(!checkSetWinner(g.scoreA,g.scoreB,rules)){
      const isDecidingSet=g.gameNo===state.format.totalSets;
      const switchScore=Math.floor(state.format.targetScore/2)+1;
      if(isDecidingSet&&state.format.enableMidSetSwitch&&!g.hasSwitchedMidSet&&Math.max(g.scoreA,g.scoreB)===switchScore){
        g.midSwitchPending=true;
        renderScore();
        safeText('midSetSwitchMessage',`決勝局已有隊伍先取得 ${switchScore} 分！請雙方交換場地後繼續下半場比賽。`);
        const modal=byId('midSetSwitchDialog');if(modal)modal.showModal();
      }
      return;
    }
    const setWinner=g.scoreA>g.scoreB?'A':'B';
    g.completedSets.push({a:g.scoreA,b:g.scoreB,winner:setWinner,trajectory:JSON.parse(JSON.stringify(g.trajectory))});
    if(setWinner==='A')g.setsA+=1;else g.setsB+=1;
    g.setLocked=true;
    const needed=Math.floor(state.format.bestOf/2)+1;
    if(g.setsA>=needed||g.setsB>=needed){
      g.matchOver=true;g.matchWinner=g.setsA>g.setsB?'A':'B';state.running=false;clearInterval(state.timer);
      const timerToggle=byId('timerToggle');if(timerToggle)timerToggle.textContent='計時已停止';
      safeToggle('winnerBanner','hidden',false);safeText('winnerBanner',`整場比賽結束！恭喜 ${g.matchWinner==='A'?byId('labelA')?.textContent:byId('labelB')?.textContent} 獲勝 🏆`);
      safeToggle('nextSetWrap','hidden',true);safeText('matchMessage',`本局 ${g.scoreA}:${g.scoreB}，${g.matchWinner==='A'?'A 方':'B 方'}拿下整場勝利。`);
    }else{
      safeToggle('nextSetWrap','hidden',false);safeText('nextSetBtn',`第 ${g.gameNo} 局結束（${g.scoreA} : ${g.scoreB}），點擊進入第 ${g.gameNo+1} 局`);
      safeText('matchMessage',`第 ${g.gameNo} 局結束（${g.scoreA} : ${g.scoreB}）。`);
    }
    renderScore();redrawGraph();
  }
  function beginNextSet(){const g=state.game;if(!g||!g.setLocked||g.matchOver)return;g.gameNo++;g.scoreA=0;g.scoreB=0;g.trajectory=[{a:0,b:0}];g.setLocked=false;g.isSidesSwapped=!g.isSidesSwapped;g.hasSwitchedMidSet=false;g.midSwitchPending=false;g.serving=g.completedSets.at(-1)?.winner||g.serving;const select=byId('chartGame');if(select)select.value=String(g.gameNo);safeToggle('nextSetWrap','hidden',true);safeText('matchMessage',`第 ${g.gameNo} 局開始！已交換場地。`);drawCourt();renderScore();redrawGraph();}

  function drawCourt(){const g=state.game;if(!g)return;const map=$('#game .court-map'),teams=$('.teams-score');const leftTeam=g.isSidesSwapped?'B':'A',rightTeam=g.isSidesSwapped?'A':'B';safeText('courtLabelLeft',`${leftTeam} 方面向球網`);safeText('courtLabelRight',`${rightTeam} 方面向球網`);if(map){map.classList.toggle('switched',g.isSidesSwapped);map.classList.toggle('singles',state.format?.matchType==='單打');map.classList.toggle('doubles',state.format?.matchType==='雙打')}if(teams)teams.classList.toggle('switched',g.isSidesSwapped);}
  function setRoleLabel(box,title,name){
    let label=$('.role-label',box);if(!label){label=document.createElement('span');label.className='role-label';box.append(label)}
    if(label.children.length!==2){const titleLine=document.createElement('span'),nameLine=document.createElement('span');titleLine.className='role-title';nameLine.className='role-name';label.replaceChildren(titleLine,nameLine)}
    label.children[0].textContent=title;label.children[1].textContent=name;
  }
  function setCourtHighlight(map, selector, half, zone, mode){
    const rect=map?.querySelector(selector);if(!rect)return;
    const single=mode==='單打',left=half==='left';
    const x=left?(single?20:38):383;
    const width=left?(single?197:179):(single?197:179);
    const top=left?zone==='odd':zone==='even';
    rect.setAttribute('x',String(x));rect.setAttribute('y',String(single?(top?52:140):(top?36:140)));
    rect.setAttribute('width',String(width));rect.setAttribute('height',String(single?88:104));
  }
  function paintCourtHighlights(map, serverHalf, zone, mode){
    const receiveHalf=serverHalf==='left'?'right':'left';
    setCourtHighlight(map,'.court-serve-highlight',serverHalf,zone,mode);
    setCourtHighlight(map,'.court-receive-highlight',receiveHalf,zone,mode);
  }
  function renderScore(){
    const g=state.game;if(!g)return;
    drawCourt();
    safeText('scoreA',g.scoreA);safeText('scoreB',g.scoreB);safeText('setsA',`${g.setsA} 局`);safeText('setsB',`${g.setsB} 局`);safeText('gameNumber',`第 ${g.gameNo} 局`);
    const a=byId('pointA'),b=byId('pointB'),undo=byId('undo');if(a)a.disabled=g.setLocked||g.matchOver||g.midSwitchPending;if(b)b.disabled=g.setLocked||g.matchOver||g.midSwitchPending;if(undo)undo.disabled=!g.undoStack.length||g.midSwitchPending;
    const leftTeam=g.isSidesSwapped?'B':'A',rightTeam=g.isSidesSwapped?'A':'B';
    const serverScore=g.serving==='A'?g.scoreA:g.scoreB,serviceZone=serverScore%2===0?'even':'odd';
    const physicalHalves=[{id:'courtLeft',team:leftTeam},{id:'courtRight',team:rightTeam}];
    for(const halfInfo of physicalHalves){
      const half=byId(halfInfo.id);if(!half)continue;
      const team=halfInfo.team,zone=serviceZone,zoneLabel=zone==='even'?'右位':'左位';
      const singles=state.format?.matchType==='單打';
      const isServer=team===g.serving,role=isServer?'serve-active':'receive-active';
      half.classList.toggle('serving',isServer);
      const teamName=byId(team==='A'?'labelA':'labelB')?.textContent||`${team} 方`;
      $$('.service-box',half).forEach(box=>{
        const active=box.dataset.zone===zone;box.classList.toggle('serve-active',active&&isServer);box.classList.toggle('receive-active',active&&!isServer);
        const boxSide=box.dataset.zone==='even'?'right':'left',boxPlayer=singles?(box.dataset.zone==='even'?(g.playerPositions?.[team]?.right||teamName):''):(g.playerPositions?.[team]?.[boxSide]||`${teamName} 隊員 ${boxSide==='left'?1:2}`);
        let playerName=$('.court-player-name',box),roleLabel=$('.role-label',box);
        if(active){
          if(playerName)playerName.remove();
          const player=singles?(g.playerPositions?.[team]?.right||teamName):(g.playerPositions?.[team]?.[boxSide]||`${teamName} 隊員 ${boxSide==='left'?1:2}`);
          const title=singles?(isServer?'🏸 發球方':'🛡️ 接發球方'):(isServer?`🏸 ${zoneLabel}發球`:`🛡️ ${zoneLabel}接發球`);
          setRoleLabel(box,title,player);
        }else{
          if(roleLabel)roleLabel.remove();
          if(boxPlayer&&!singles){if(!playerName){playerName=document.createElement('span');playerName.className='court-player-name';box.append(playerName)}playerName.textContent=boxPlayer}
          else if(playerName)playerName.remove();
        }
      });
    }
    const map=$('#game .court-map');if(map)paintCourtHighlights(map,g.serving===leftTeam?'left':'right',serviceZone,state.format?.matchType||'單打');
    ['A','B'].forEach(side=>{const badge=byId(`pointBadge${side}`),label=getPointLabel(side);if(badge){badge.textContent=label||'';badge.classList.toggle('hidden',!label);badge.classList.toggle('match-point',label==='Match point');badge.classList.toggle('game-point',label==='Game point')}});
    updateReport();
  }
  function bindScore(){
    const pa=byId('pointA'),pb=byId('pointB'),undo=byId('undo'),next=byId('nextSetBtn');
    if(pa)pa.onclick=()=>addScore('A');if(pb)pb.onclick=()=>addScore('B');if(next)next.onclick=beginNextSet;
    if(undo)undo.onclick=()=>{const g=state.game,s=g?.undoStack.pop();if(s)restoreSnapshot(s)};
    const timerToggle=byId('timerToggle');if(timerToggle)timerToggle.onclick=()=>{if(!state.game||state.game.matchOver)return;state.running=!state.running;timerToggle.textContent=state.running?'暫停':'開始計時';if(state.running)state.timer=setInterval(()=>{state.elapsed++;safeText('timer',fmt(state.elapsed));updateReport()},1000);else clearInterval(state.timer)};
    const reset=byId('timerReset');if(reset)reset.onclick=()=>{state.elapsed=0;safeText('timer','00:00');updateReport()};
    const fresh=byId('newMatch');if(fresh)fresh.onclick=()=>{clearInterval(state.timer);clearTimeout(state.coinTimer);state.running=false;const coin=byId('coin');if(coin)coin.classList.remove('flipping');safeToggle('game','hidden',true);safeToggle('setup','hidden',false);state.locked=false;state.serve=null;const start=byId('startMatch');if(start)start.disabled=true;safeToggle('lockServe','hidden',true);safeText('coinResult','請確認隊名與球員位置後，重新決定先發方。')};
    const chartGame=byId('chartGame');if(chartGame)chartGame.onchange=redrawGraph;
    const confirmSwitch=byId('confirmMidSetSwitch'),switchDialog=byId('midSetSwitchDialog');if(switchDialog)switchDialog.addEventListener('cancel',e=>e.preventDefault());if(confirmSwitch)confirmSwitch.onclick=()=>{const g=state.game,modal=byId('midSetSwitchDialog');if(!g||!g.midSwitchPending)return;g.isSidesSwapped=!g.isSidesSwapped;g.hasSwitchedMidSet=true;g.midSwitchPending=false;if(modal)modal.close();safeText('matchMessage','決勝局已交換場地，請繼續下半場比賽。');drawCourt();renderScore();redrawGraph()};
    const save=byId('saveMatch');if(save)save.onclick=saveMatch;
    const download=byId('downloadReport');if(download)download.onclick=downloadReport;
  }

  function setTrajectories(){const g=state.game;if(!g)return[];const rows=g.completedSets.map((s,i)=>({number:i+1,trajectory:s.trajectory,final:{a:s.a,b:s.b}}));if(!g.matchOver&&!g.setLocked)rows.push({number:g.gameNo,trajectory:g.trajectory,final:{a:g.scoreA,b:g.scoreB}});return rows;}
  function chartOptions(){return {responsive:true,maintainAspectRatio:true,plugins:{legend:{labels:{color:'#475569'}}},scales:{x:{title:{display:true,text:'回合數',color:'#475569'},ticks:{color:'#64748b'},grid:{color:'#e2ece7'}},y:{beginAtZero:true,ticks:{color:'#64748b'},grid:{color:'#e2ece7'}}}}}
  function chartData(row,nameA=byId('labelA')?.textContent||'A 方',nameB=byId('labelB')?.textContent||'B 方'){const t=row?.trajectory||[{a:0,b:0}];return {labels:t.map((_,i)=>i),datasets:[{label:nameA,data:t.map(p=>p.a),borderColor:'#10B981',backgroundColor:'#10B98122',tension:.25,pointRadius:1},{label:nameB,data:t.map(p=>p.b),borderColor:'#3b82f6',backgroundColor:'#3b82f622',tension:.25,pointRadius:1}]}}
  function redrawGraph(){const canvas=byId('scoreChart');if(!state.game||!canvas||!window.Chart)return;const rows=setTrajectories(),select=byId('chartGame');let n=Number(select?.value||state.game.gameNo);if(select&&rows.length&&!$(`option[value="${n}"]`,select)){select.insertAdjacentHTML('beforeend',`<option value="${n}">第 ${n} 局</option>`)}const row=rows.find(x=>x.number===n)||rows.at(-1);try{if(state.chart)state.chart.destroy();state.chart=new Chart(canvas,{type:'line',data:chartData(row),options:chartOptions()});renderReportChart()}catch(err){console.error('圖表更新失敗',err)}}
  function reportSummaryHtml({nameA,nameB,setsA,setsB,ruleset,matchType,scores,duration,date,winner}){const scoreText=scores.map((s,i)=>`第${i+1}局 ${s.a}:${s.b}`).join('｜')||'比賽進行中';return `<p class="eyebrow">羽你約苗栗</p><h2>・賽後戰報</h2><h3 class="report-final-score">${esc(nameA)} <b>${setsA} : ${setsB}</b> ${esc(nameB)}${winner?`<span class="report-winner">🏆 ${esc(winner)} 獲勝</span>`:''}</h3><p class="report-rules">${esc(ruleset)}・${esc(matchType)}</p><p class="report-set-scores">${scoreText}</p><p class="report-meta">總耗時 ${fmt(duration)}　｜　${esc(date)}</p>`;}
  function updateReport(){const g=state.game;if(!g)return;const report=byId('reportContent');if(!report)return;const scores=g.completedSets.map(s=>({a:s.a,b:s.b}));if(!g.matchOver&&!g.setLocked)scores.push({a:g.scoreA,b:g.scoreB});report.innerHTML=reportSummaryHtml({nameA:byId('labelA')?.textContent||'A 方',nameB:byId('labelB')?.textContent||'B 方',setsA:g.setsA,setsB:g.setsB,ruleset:state.format?.name==='2027 國際賽標準制｜BWF 3×15'?'2027 國際賽標準制 | BWF 3×15':state.format?.name,matchType:state.format?.matchType,scores,duration:state.elapsed,date:new Date().toLocaleString('zh-TW'),winner:g.matchOver?(g.matchWinner==='A'?byId('labelA')?.textContent:byId('labelB')?.textContent):''});}
  function renderReportCharts(rows,nameA=byId('labelA')?.textContent||'A 方',nameB=byId('labelB')?.textContent||'B 方'){
    const wrap=byId('reportGraphs');if(!wrap)return;state.reportCharts.forEach(chart=>chart.destroy());state.reportCharts=[];
    wrap.innerHTML=(rows||[]).map((row,i)=>`<section class="report-graph-card"><h3>第 ${row.number||i+1} 局分數走向（${row.final?.a??row.trajectory?.at(-1)?.a??0}:${row.final?.b??row.trajectory?.at(-1)?.b??0}）</h3><div class="report-graph-canvas"><canvas id="report-set-chart-${i+1}"></canvas></div></section>`).join('');
    if(!window.Chart)return;
    (rows||[]).forEach((row,i)=>{const canvas=byId(`report-set-chart-${i+1}`);if(!canvas)return;try{state.reportCharts.push(new Chart(canvas,{type:'line',data:chartData(row,nameA,nameB),options:{...chartOptions(),animation:false,maintainAspectRatio:false}}))}catch(err){console.error('戰報單局圖表繪製失敗',err)}});
  }
  function renderReportChart(){renderReportCharts(setTrajectories())}
  function refreshReport(){updateReport();renderReportChart()}

  function bindAuth(){
    const account=byId('accountBtn');if(account)account.onclick=()=>state.user?switchTab('account'):byId('authDialog')?.showModal();
    $$('.auth-switch button').forEach(b=>b.onclick=()=>{$$('.auth-switch button').forEach(x=>x.classList.toggle('active',x===b));const reg=b.dataset.mode==='register';safeText('authTitle',reg?'建立會員帳號':'登入會員');safeText('authSubmit',reg?'註冊並登入':'登入');const pass=byId('authPass');if(pass)pass.autocomplete=reg?'new-password':'current-password';safeText('authError','')});
    const form=byId('authForm');if(form)form.onsubmit=async e=>{e.preventDefault();const reg=$('.auth-switch button.active')?.dataset.mode==='register';try{const d=await api(`/api/${reg?'register':'login'}`,{method:'POST',body:JSON.stringify({username:byId('authUser')?.value,password:byId('authPass')?.value})});state.user=d.username;byId('authDialog')?.close();await renderHeader();await renderAccount()}catch(err){safeText('authError',err.message)}};
  }
  async function renderHeader(){const account=byId('accountBtn');if(account)account.textContent=state.user?`${state.user}　我的中心`:'登入 / 註冊';if(state.user)await loadFavorites()}
  async function loadFavorites(){try{const d=await api('/api/favorites');state.favoriteIds=new Set(d.favorites.map(v=>v['編號']))}catch{}await loadVenues()}
  async function renderAccount(){
    const root=byId('accountView');if(!root)return;
    if(!state.user){root.innerHTML='<div class="empty-card"><h3>登入後管理個人收藏與戰績</h3><p>只需自訂帳號與密碼，就能保存你的羽球足跡。</p><button class="btn btn-primary" id="accountLogin">登入 / 註冊</button></div>';const login=byId('accountLogin');if(login)login.onclick=()=>byId('authDialog')?.showModal();return}
    root.innerHTML=`<div class="account-top"><h3>嗨，${esc(state.user)}</h3><button id="logout" class="btn btn-outline small">登出</button></div><details class="password-panel"><summary>變更密碼</summary><form id="changePasswordForm"><label>目前密碼<input id="currentPassword" type="password" autocomplete="current-password" required></label><label>新密碼（8–128 字元）<input id="newPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><label>確認新密碼<input id="confirmPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><button class="btn btn-primary small" type="submit">更新密碼</button><p id="passwordMessage" class="muted" aria-live="polite"></p></form></details><div class="account-columns"><div><h3>我的收藏</h3><div id="myFavorites" class="account-list">載入中…</div></div><div><h3>歷史戰績</h3><div id="myMatches" class="account-list">載入中…</div></div></div>`;
    const logout=byId('logout');if(logout)logout.onclick=async()=>{await api('/api/logout',{method:'POST'});state.user=null;state.favoriteIds.clear();await renderHeader();renderAccount()};
    const passwordForm=byId('changePasswordForm');if(passwordForm)passwordForm.onsubmit=async e=>{e.preventDefault();const current=byId('currentPassword')?.value||'',next=byId('newPassword')?.value||'',confirm=byId('confirmPassword')?.value||'';if(next!==confirm){safeText('passwordMessage','兩次輸入的新密碼不一致。');return}try{await api('/api/change-password',{method:'POST',body:JSON.stringify({current_password:current,new_password:next})});passwordForm.reset();safeText('passwordMessage','密碼已更新，請改用新密碼登入其他裝置。')}catch(err){safeText('passwordMessage',err.message)}};
    const [f,m]=await Promise.all([api('/api/favorites'),api('/api/matches')]);state.history=m.matches;
    const fav=byId('myFavorites');if(fav)fav.innerHTML=f.favorites.length?f.favorites.map(v=>`<div class="mini-row"><b>${esc(v['名稱'])}</b><span>${esc(v['鄉鎮市區'])}</span><a href="${esc(v.google_maps_url)}" target="_blank" rel="noopener">地圖 ↗</a></div>`).join(''):'<p class="muted">尚未收藏場館。</p>';
    const matches=byId('myMatches');if(matches)matches.innerHTML=m.matches.length?m.matches.map(x=>`<details class="match-row"><summary><b>${esc(x.team_a)} ${x.scores.map(s=>`${s.a}:${s.b}`).join('、')} ${esc(x.team_b)}</b><span>${new Date(x.created_at).toLocaleString('zh-TW')}</span></summary><p>${esc(x.ruleset)} · ${fmt(x.duration_seconds)} · ${esc(x.match_type)}</p><button class="text-btn" data-record="${x.id}">查看分數走向</button> <button class="text-btn" data-record-report="${x.id}">重新下載戰報 PNG</button><div class="history-charts" id="hist-${x.id}"></div></details>`).join(''):'<p class="muted">尚無儲存戰績。</p>';
    $$('[data-record]').forEach(b=>b.onclick=()=>drawHistory(b.dataset.record));$$('[data-record-report]').forEach(b=>b.onclick=()=>downloadHistory(b.dataset.record));
  }
  function drawHistory(id){const r=state.history.find(x=>String(x.id)===String(id)),container=byId(`hist-${id}`);if(!r||!container||!window.Chart)return;container.innerHTML='';(r.points||[]).forEach((trajectory,i)=>{const canvas=document.createElement('canvas');canvas.className='history-chart';container.append(canvas);const old=state.historyCharts.get(`${id}-${i}`);if(old)old.destroy();const data={labels:trajectory.map((_,n)=>n),datasets:[{label:r.team_a,data:trajectory.map(p=>p.a),borderColor:'#10B981',tension:.25},{label:r.team_b,data:trajectory.map(p=>p.b),borderColor:'#3b82f6',tension:.25}]};state.historyCharts.set(`${id}-${i}`,new Chart(canvas,{type:'line',data,options:chartOptions()}))})}
  async function saveMatch(){if(!state.user){byId('authDialog')?.showModal();return}const g=state.game;if(!g)return;const scores=g.completedSets.map(s=>({a:s.a,b:s.b}));if(!g.matchOver&&!g.setLocked)scores.push({a:g.scoreA,b:g.scoreB});const points=g.completedSets.map(s=>s.trajectory);if(!g.matchOver&&!g.setLocked)points.push(g.trajectory);try{await api('/api/matches',{method:'POST',body:JSON.stringify({ruleset:`${state.format.name} · BO${state.format.bestOf}${g.matchOver?' · 比賽結束':''}`,match_type:state.format.matchType,team_a:byId('labelA')?.textContent,team_b:byId('labelB')?.textContent,scores,duration_seconds:state.elapsed,points})});alert('戰績已保存到你的歷史紀錄。')}catch(e){if(e.status===401){state.user=null;state.favoriteIds.clear();await renderHeader();alert('登入狀態已失效，請重新登入後再儲存。');byId('authDialog')?.showModal();return}alert(e.message)}}
  async function downloadReport(){const card=byId('battle-report-card');if(!card||!window.html2canvas){alert('戰報圖卡元件尚未載入');return}refreshReport();await new Promise(resolve=>setTimeout(resolve,80));const canvas=await html2canvas(card,{backgroundColor:'#FFFFFF',scale:2});const a=document.createElement('a');a.download='羽你約苗栗-羽球戰報.png';a.href=canvas.toDataURL('image/png');a.click()}
  async function downloadHistory(id){const r=state.history.find(x=>String(x.id)===String(id));if(!r)return;const card=byId('battle-report-card'),content=byId('reportContent');if(!card||!content||!window.html2canvas)return;const scores=r.scores||[],winsA=scores.filter(s=>s.a>s.b).length,winsB=scores.filter(s=>s.b>s.a).length,complete=r.ruleset.includes('比賽結束'),champ=complete?(winsA>winsB?r.team_a:r.team_b):'';content.innerHTML=reportSummaryHtml({nameA:r.team_a,nameB:r.team_b,setsA:winsA,setsB:winsB,ruleset:r.ruleset.replace(' · 比賽結束',''),matchType:r.match_type,scores,duration:r.duration_seconds,date:new Date(r.created_at).toLocaleString('zh-TW'),winner:champ});const rows=(r.points||[]).map((trajectory,i)=>({number:i+1,trajectory,final:scores[i]}));renderReportCharts(rows,r.team_a,r.team_b);try{await new Promise(resolve=>setTimeout(resolve,80));const image=await html2canvas(card,{backgroundColor:'#FFFFFF',scale:2});const a=document.createElement('a');a.download='羽你約苗栗-歷史戰報.png';a.href=image.toDataURL('image/png');a.click()}finally{refreshReport()}}

  window.checkSetWinner=checkSetWinner;
  window.getPointLabel=getPointLabel;
  window.addScore=addScore;
  init().catch(err=>{console.error(err);const grid=byId('venueGrid');if(grid)grid.innerHTML='<p class="error-text">資料載入失敗，請重新整理頁面。</p>'});
})();
