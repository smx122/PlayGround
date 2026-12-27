(() => {
  'use strict';
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const W = 13, H = 9;
  const map = [
    '#############',
    '#...........#',
    '#.#.###.#.#.#',
    '#.#.....#...#',
    '#...#...#.#.#',
    '###.#.#...#.#',
    '#...#.#.###.#',
    '#.....#.....#',
    '#############'
  ];
  const dirs = { up:[0,-1], right:[1,0], down:[0,1], left:[-1,0] };
  const dirNames = ['up','right','down','left'];
  const cameraDefinitions = [
    {x:5,y:1,cycle:['down','right','down','left','down','down']},
    {x:3,y:4,cycle:['left','up','left','down','left','left']}
  ];
  const guardDefinitions = [
    {route:[[6,1],[7,1],[8,1],[9,1],[9,2],[8,2],[7,2],[6,2]],at:0,dir:'right'},
    {route:[[11,3],[11,4],[11,5],[11,6],[11,5],[11,4]],at:0,dir:'down'}
  ];
  let state, cell, boardRect, soundOn = false, audioContext, toastTimer;

  function resetGame() {
    state = {
      mode:'ready', player:{x:1,y:7}, terminal:false, turns:0, trace:0,
      cameras:cameraDefinitions.map((c,i)=>({...c,dir:c.cycle[0],index:0,id:i})),
      guards:guardDefinitions.map((g,i)=>({route:g.route.map(p=>p.slice()),at:g.at,dir:g.dir,x:g.route[0][0],y:g.route[0][1],id:i,investigate:0})),
      decoy:null, charges:2, armed:false, feed:[], toast:''
    };
    $('startOverlay').classList.remove('hidden');
    $('endOverlay').classList.add('hidden');
    $('objectiveData').className='objective active';
    $('objectiveExit').className='objective';
    $('objectiveData').querySelector('.objective-check').textContent='01';
    $('objectiveExit').querySelector('.objective-check').textContent='02';
    $('turnCount').textContent='00';
    $('traceCount').textContent='00%';
    $('traceCount').className='trace-safe';
    $('chargeCount').textContent='02';
    $('exposureBar').style.width='0%';
    $('exposureLabel').textContent='LOW';
    $('exposureLabel').style.color='var(--cyan)';
    $('sensorStatus').textContent='SCANNING';
    $('sensorStatus').style.color='var(--cyan)';
    $('decoyBtn').disabled=true;
    $('decoyBtn').classList.remove('armed');
    $('intel-hint') && ($('intel-hint').textContent='Select an open tile on the map after arming.');
    $('feed').innerHTML='<div class="feed-line"><i>02:14:08</i><span>Encrypted link secured.</span></div><div class="feed-line"><i>02:14:09</i><span>Archive perimeter mapped.</span></div>';
    draw();
  }
  function openTile(x,y) { return x>=0&&y>=0&&x<W&&y<H&&map[y][x]!== '#'; }
  function say(message, kind='') {
    const el=$('boardToast'); el.textContent=message; el.className='board-toast show'+(kind?' '+kind:'');
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'),1800);
  }
  function stamp() { return `02:14:${String(10 + state.turns).padStart(2,'0')}`; }
  function log(message, type='') {
    const row=document.createElement('div'); row.className='feed-line'+(type?' '+type:'');
    row.innerHTML=`<i>${stamp()}</i><span></span>`; row.querySelector('span').textContent=message;
    $('feed').prepend(row); while($('feed').children.length>5) $('feed').lastElementChild.remove();
  }
  function beep(freq=520,duration=.055,type='sine') {
    if(!soundOn) return;
    try { audioContext ||= new (window.AudioContext||window.webkitAudioContext)(); const osc=audioContext.createOscillator(), gain=audioContext.createGain(); osc.type=type; osc.frequency.value=freq; gain.gain.setValueAtTime(.035,audioContext.currentTime); gain.gain.exponentialRampToValueAtTime(.001,audioContext.currentTime+duration); osc.connect(gain); gain.connect(audioContext.destination); osc.start(); osc.stop(audioContext.currentTime+duration); } catch(_) {}
  }
  function begin() { if(state.mode!=='ready') return; state.mode='playing'; $('startOverlay').classList.add('hidden'); log('Echo-7 entered the annex.'); say('OPERATION LIVE'); beep(620,.09); draw(); }
  function same(a,b) { return a[0]===b[0]&&a[1]===b[1]; }
  function rayCells(x,y,dir,range) {
    const [dx,dy]=dirs[dir], cells=[];
    for(let n=1;n<=range;n++) { const nx=x+dx*n,ny=y+dy*n; if(!openTile(nx,ny)) break; cells.push([nx,ny]); }
    return cells;
  }
  function visibleFrom(source, target, dir, range) {
    const dx=target.x-source.x, dy=target.y-source.y;
    if(dir==='up' && dx===0 && dy<0 && -dy<=range) return !rayCells(source.x,source.y,'up',range).some(([x,y])=>x===target.x&&y>target.y);
    if(dir==='down' && dx===0 && dy>0 && dy<=range) return !rayCells(source.x,source.y,'down',range).some(([x,y])=>x===target.x&&y<target.y);
    if(dir==='left' && dy===0 && dx<0 && -dx<=range) return !rayCells(source.x,source.y,'left',range).some(([x,y])=>y===target.y&&x>target.x);
    if(dir==='right' && dy===0 && dx>0 && dx<=range) return !rayCells(source.x,source.y,'right',range).some(([x,y])=>y===target.y&&x<target.x);
    return false;
  }
  function caught() {
    if(state.guards.some(g=>visibleFrom(g,state.player,g.dir,4))) return 'A WARDEN HAS A CLEAN SHOT.';
    if(state.cameras.some(c=>visibleFrom(c,state.player,c.dir,6))) return 'OPTIC ARRAY CONFIRMED YOUR SIGNAL.';
    if(state.guards.some(g=>g.x===state.player.x&&g.y===state.player.y)) return 'YOU WALKED INTO A WARDEN.';
    return '';
  }
  function patrolMove(g) {
    if(state.decoy && Math.abs(g.x-state.decoy.x)+Math.abs(g.y-state.decoy.y)<=7) {
      const target=state.decoy;
      if(g.x===target.x&&g.y===target.y) return;
      const options=[[g.x+1,g.y,'right'],[g.x-1,g.y,'left'],[g.x,g.y+1,'down'],[g.x,g.y-1,'up']]
        .filter(([x,y])=>openTile(x,y))
        .sort((a,b)=>(Math.abs(a[0]-target.x)+Math.abs(a[1]-target.y))-(Math.abs(b[0]-target.x)+Math.abs(b[1]-target.y)));
      if(options.length) { g.x=options[0][0]; g.y=options[0][1]; g.dir=options[0][2]; }
      return;
    }
    const next=(g.at+1)%g.route.length, [nx,ny]=g.route[next];
    g.dir=nx>g.x?'right':nx<g.x?'left':ny>g.y?'down':ny<g.y?'up':g.dir;
    g.x=nx; g.y=ny; g.at=next;
  }
  function updateHUD() {
    $('turnCount').textContent=String(state.turns).padStart(2,'0');
    $('traceCount').textContent=String(state.trace).padStart(2,'0')+'%';
    $('traceCount').className=state.trace>70?'trace-danger':state.trace>40?'trace-warn':'trace-safe';
    $('exposureBar').style.width=state.trace+'%';
    $('exposureBar').style.background=state.trace>70?'var(--red)':state.trace>40?'var(--orange)':'var(--cyan)';
    $('exposureLabel').textContent=state.trace>70?'HIGH':state.trace>40?'WATCH':'LOW';
    $('exposureLabel').style.color=state.trace>70?'var(--red)':state.trace>40?'var(--orange)':'var(--cyan)';
    $('chargeCount').textContent=String(state.charges).padStart(2,'0');
    $('decoyBtn').disabled=state.mode!=='playing'||state.charges===0;
    $('decoyBtn').classList.toggle('armed',state.armed);
  }
  function step(dx,dy) {
    if(state.mode==='ready') { begin(); }
    if(state.mode!=='playing'||state.armed) return;
    const nx=state.player.x+dx, ny=state.player.y+dy;
    if(!openTile(nx,ny)) { beep(170,.04,'square'); return; }
    if(state.guards.some(g=>g.x===nx&&g.y===ny)) { finish(false,'A WARDEN BLOCKED YOUR ROUTE.'); return; }
    state.player={x:nx,y:ny}; advanceTurn();
  }
  function waitTurn() { if(state.mode==='ready') begin(); if(state.mode==='playing'&&!state.armed) advanceTurn(); }
  function advanceTurn() {
    state.turns++;
    state.trace=Math.min(100,state.trace+3);
    if(state.decoy) {
      state.decoy.turns--;
      if(state.decoy.turns<=0) { state.decoy=null; log('False signal dissipated.'); }
    }
    state.guards.forEach(patrolMove);
    state.cameras.forEach(c=>{ c.index=(c.index+1)%c.cycle.length; c.dir=c.cycle[c.index]; });
    if(state.decoy) state.trace=Math.max(0,state.trace-7);
    if(state.player.x===10&&state.player.y===1&&!state.terminal) {
      state.terminal=true; state.trace=Math.max(0,state.trace-14);
      $('objectiveData').className='objective complete'; $('objectiveData').querySelector('.objective-check').textContent='✓';
      $('objectiveExit').className='objective active';
      log('Ledger copied. Extraction route unlocked.'); say('LEDGER COPIED // GET TO THE LIFT'); beep(790,.13);
    }
    if(state.player.x===11&&state.player.y===7&&state.terminal) { updateHUD(); finish(true); return; }
    const danger=caught();
    if(danger) { updateHUD(); draw(); finish(false,danger); return; }
    if(state.trace>=100) { updateHUD(); finish(false,'THE AUDIT LOCKED THE ANNEX.'); return; }
    updateHUD(); draw(); beep(420,.045);
  }
  function armDecoy() {
    if(state.mode!=='playing'||state.charges<=0) return;
    state.armed=!state.armed;
    $('decoyBtn').disabled=false;
    $('decoyBtn').setAttribute('aria-pressed',String(state.armed));
    const hint=$('.intel-hint');
    hint.textContent=state.armed?'Choose a floor tile within 4 steps. Esc to cancel.':'Select an open tile on the map after arming.';
    say(state.armed?'SELECT A TILE FOR THE FALSE SIGNAL':'SPOOF CANCELLED');
    draw();
  }
  function deployAt(x,y) {
    if(!state.armed||state.mode!=='playing') return false;
    const distance=Math.abs(x-state.player.x)+Math.abs(y-state.player.y);
    if(!openTile(x,y)||distance<1||distance>4||state.guards.some(g=>g.x===x&&g.y===y)) { say('OUT OF RANGE // CHOOSE AN OPEN TILE','warning'); return true; }
    state.armed=false; state.charges--; state.decoy={x,y,turns:4};
    const hint=$('.intel-hint'); hint.textContent='False signature active for 4 turns.';
    log('Proxy signature deployed. Wardens diverted.','alert'); say('FALSE ECHO DEPLOYED'); beep(880,.11,'triangle');
    advanceTurn(); return true;
  }
  function finish(win,message='') {
    state.mode=win?'won':'lost'; state.armed=false;
    $('endOverlay').classList.remove('hidden');
    $('endTitle').innerHTML=win?'LEDGER<br><em>SECURED.</em>':'SIGNAL<br><em>LOST.</em>';
    $('endKicker').innerHTML=win?'<span class="pulse-dot"></span> OPERATION COMPLETE':'<span class="pulse-dot"></span> OPERATIVE COMPROMISED';
    $('endMessage').textContent=win?`Ledger extracted in ${state.turns} turns. The Republic will never know who copied it.`:message+' Echo-7 is burned. Reset and find another route.';
    $('sensorStatus').textContent=win?'CLEARED':'LOCKDOWN'; $('sensorStatus').style.color=win?'var(--cyan)':'var(--red)';
    if(win) { $('objectiveExit').className='objective complete'; $('objectiveExit').querySelector('.objective-check').textContent='✓'; log('Echo-7 extracted. Operation complete.'); beep(960,.22,'triangle'); }
    else { log(message,'danger'); beep(130,.3,'sawtooth'); }
    updateHUD();
  }
  function fitCanvas() {
    const rect=canvas.getBoundingClientRect(), dpr=Math.min(window.devicePixelRatio||1,2);
    if(!rect.width||!rect.height) return;
    canvas.width=Math.round(rect.width*dpr); canvas.height=Math.round(rect.height*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const size=Math.min(rect.width/W,rect.height/H);
    cell=size; boardRect={x:(rect.width-size*W)/2,y:(rect.height-size*H)/2,size};
    draw();
  }
  function roundRect(x,y,w,h,r,fill,stroke) {
    ctx.beginPath(); ctx.roundRect(x,y,w,h,r); if(fill){ctx.fillStyle=fill;ctx.fill()} if(stroke){ctx.strokeStyle=stroke;ctx.stroke()}
  }
  function drawVision(source,dir,range,color,alpha) {
    const cells=rayCells(source.x,source.y,dir,range); if(!cells.length) return;
    const d=dirs[dir], s=boardRect.size;
    ctx.save(); ctx.fillStyle=color; ctx.globalAlpha=alpha;
    cells.forEach(([x,y],i)=>{ctx.fillRect(boardRect.x+x*s+1,boardRect.y+y*s+1,s-2,s-2);});
    ctx.globalAlpha=Math.min(alpha*2,1); ctx.strokeStyle=color; ctx.lineWidth=1.5;
    ctx.beginPath(); ctx.moveTo(boardRect.x+(source.x+.5)*s,boardRect.y+(source.y+.5)*s);
    ctx.lineTo(boardRect.x+(source.x+.5+d[0]*(cells.length+.5))*s,boardRect.y+(source.y+.5+d[1]*(cells.length+.5))*s); ctx.stroke(); ctx.restore();
  }
  function draw() {
    if(!ctx||!cell||!boardRect) return;
    const rect=canvas.getBoundingClientRect(); if(!rect.width||!rect.height) return;
    const dpr=canvas.width/rect.width; ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,rect.width,rect.height);
    const s=cell, ox=boardRect.x, oy=boardRect.y;
    ctx.fillStyle='#09121a'; ctx.fillRect(0,0,rect.width,rect.height);
    // Soft map glow and coordinate rails.
    const glow=ctx.createRadialGradient(ox+s*6,oy+s*4,10,ox+s*6,oy+s*4,s*7);
    glow.addColorStop(0,'#16313a55'); glow.addColorStop(1,'#09121a00'); ctx.fillStyle=glow;ctx.fillRect(ox,oy,s*W,s*H);
    ctx.font=`${Math.max(7,s*.17)}px "DM Mono",monospace`; ctx.textAlign='center'; ctx.textBaseline='middle';
    for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
      const px=ox+x*s,py=oy+y*s, wall=map[y][x]==='#';
      if(wall) {
        ctx.fillStyle='#182630'; ctx.fillRect(px,py,s,s);
        ctx.fillStyle='#1d2b35'; ctx.fillRect(px+2,py+2,s-4,s-4);
        ctx.strokeStyle='#2b3b45';ctx.lineWidth=1;ctx.strokeRect(px+2.5,py+2.5,s-5,s-5);
        ctx.fillStyle='#34444d';ctx.fillRect(px+5,py+5,Math.max(2,s*.15),2);
        ctx.fillStyle='#111d25';ctx.fillRect(px+3,py+s-5,s-6,2);
      } else {
        const shade=((x*11+y*7)%5)*1.3;
        ctx.fillStyle=`rgb(${15+shade},${27+shade},${36+shade})`;ctx.fillRect(px,py,s,s);
        ctx.strokeStyle='#20303a';ctx.lineWidth=1;ctx.strokeRect(px+.5,py+.5,s-1,s-1);
        ctx.fillStyle='#91a4aa0b';ctx.fillRect(px+4,py+4,s-8,1);
      }
      if(y===0&&!wall) {ctx.fillStyle='#637780';ctx.fillText(String.fromCharCode(65+x),px+s/2,oy-5);}
    }
    // Camera and warden sightlines.
    state.cameras.forEach(c=>drawVision(c,c.dir,6,'#ffbb70',.16));
    state.guards.forEach(g=>drawVision(g,g.dir,4,'#ff6c69',.13));
    // Objective terminal and extraction lift.
    if(!state.terminal) {
      let x=10,y=1,px=ox+x*s,py=oy+y*s;
      ctx.fillStyle='#71e4dc12';ctx.fillRect(px+3,py+3,s-6,s-6);
      ctx.strokeStyle='#71e4dc';ctx.lineWidth=1.4;ctx.strokeRect(px+s*.27,py+s*.25,s*.46,s*.5);
      ctx.fillStyle='#71e4dc';ctx.fillRect(px+s*.34,py+s*.34,s*.32,s*.07);ctx.fillRect(px+s*.34,py+s*.48,s*.24,s*.06);
      ctx.fillStyle='#b6fff6';ctx.font=`bold ${s*.15}px "DM Mono",monospace`;ctx.fillText('DATA',px+s/2,py+s*.72);
    }
    { const x=11,y=7,px=ox+x*s,py=oy+y*s; ctx.strokeStyle=state.terminal?'#71e4dc':'#6a8790';ctx.lineWidth=1.4;ctx.setLineDash([3,2]);ctx.strokeRect(px+s*.22,py+s*.2,s*.56,s*.6);ctx.setLineDash([]);ctx.fillStyle=state.terminal?'#71e4dc':'#6a8790';ctx.font=`${s*.23}px sans-serif`;ctx.fillText('⇧',px+s/2,py+s*.5); }
    // Cameras.
    state.cameras.forEach(c=>{
      const cx=ox+(c.x+.5)*s,cy=oy+(c.y+.5)*s;
      ctx.fillStyle='#0b141b';ctx.strokeStyle='#ffbd77';ctx.lineWidth=1.3;ctx.beginPath();ctx.arc(cx,cy,s*.19,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.fillStyle='#ffc27d';ctx.beginPath();ctx.arc(cx,cy,s*.07,0,Math.PI*2);ctx.fill();
      const d=dirs[c.dir];ctx.strokeStyle='#ffc27d';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+d[0]*s*.25,cy+d[1]*s*.25);ctx.stroke();
    });
    // Guards.
    state.guards.forEach(g=>{
      const cx=ox+(g.x+.5)*s,cy=oy+(g.y+.5)*s;
      ctx.shadowColor='#ff6c69';ctx.shadowBlur=8;ctx.fillStyle='#ff706d';ctx.beginPath();ctx.moveTo(cx,cy-s*.22);ctx.lineTo(cx+s*.2,cy);ctx.lineTo(cx,cy+s*.22);ctx.lineTo(cx-s*.2,cy);ctx.closePath();ctx.fill();ctx.shadowBlur=0;
      ctx.fillStyle='#401e25';ctx.beginPath();ctx.arc(cx,cy,s*.075,0,Math.PI*2);ctx.fill();
    });
    // Proxy signature.
    if(state.decoy) {
      const cx=ox+(state.decoy.x+.5)*s,cy=oy+(state.decoy.y+.5)*s,pulse=.33+Math.sin(Date.now()/150)*.08;
      ctx.strokeStyle=`rgba(113,228,220,${pulse})`;ctx.lineWidth=2;ctx.beginPath();ctx.arc(cx,cy,s*(.24+Math.sin(Date.now()/200)*.04),0,Math.PI*2);ctx.stroke();
      ctx.fillStyle='#71e4dc';ctx.font=`${s*.28}px sans-serif`;ctx.fillText('⌁',cx,cy);
    }
    // Operative.
    const px=ox+(state.player.x+.5)*s,py=oy+(state.player.y+.5)*s;
    ctx.shadowColor='#71e4dc';ctx.shadowBlur=12;ctx.fillStyle='#b5fff5';ctx.beginPath();ctx.arc(px,py,s*.2,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
    ctx.strokeStyle='#132b2d';ctx.lineWidth=2;ctx.beginPath();ctx.arc(px,py,s*.105,0,Math.PI*2);ctx.stroke();
    if(state.armed) {
      ctx.strokeStyle='#71e4dc';ctx.lineWidth=1;ctx.setLineDash([3,3]);ctx.beginPath();ctx.arc(px,py,s*4,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
      ctx.fillStyle='#71e4dc';ctx.font=`${Math.max(8,s*.19)}px "DM Mono",monospace`;ctx.fillText('SPOOF RANGE',px,py-s*4-7);
    }
    // subtle border around board
    ctx.strokeStyle='#31434d';ctx.lineWidth=1;ctx.strokeRect(ox+.5,oy+.5,s*W-1,s*H-1);
  }
  function onCanvasClick(event) {
    if(state.mode!=='playing'||!state.armed) return;
    const r=canvas.getBoundingClientRect(), x=Math.floor((event.clientX-r.left-boardRect.x)/cell), y=Math.floor((event.clientY-r.top-boardRect.y)/cell);
    if(x>=0&&y>=0&&x<W&&y<H) deployAt(x,y);
  }
  function keydown(e) {
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
    if(e.key==='Escape'&&state.armed) { state.armed=false; updateHUD(); $('.intel-hint').textContent='Select an open tile on the map after arming.';draw();return; }
    if(e.key.toLowerCase()==='q') { armDecoy(); return; }
    if(e.key===' '){waitTurn();return;}
    const mapKeys={ArrowUp:[0,-1],w:[0,-1],W:[0,-1],ArrowDown:[0,1],s:[0,1],S:[0,1],ArrowLeft:[-1,0],a:[-1,0],A:[-1,0],ArrowRight:[1,0],d:[1,0],D:[1,0]};
    if(mapKeys[e.key]) { const [dx,dy]=mapKeys[e.key];step(dx,dy); }
  }
  $('startBtn').addEventListener('click',begin);
  $('restartBtn').addEventListener('click',()=>{resetGame();begin();});
  $('decoyBtn').addEventListener('click',armDecoy);
  $('soundBtn').addEventListener('click',()=>{soundOn=!soundOn;$('soundBtn').style.color=soundOn?'var(--cyan)':'#82909b';$('soundBtn').setAttribute('aria-pressed',String(soundOn));if(soundOn)beep(660,.07);});
  $('waitBtn').addEventListener('click',waitTurn);
  document.querySelectorAll('[data-move]').forEach(btn=>btn.addEventListener('click',()=>{const [dx,dy]=dirs[btn.dataset.move];step(dx,dy);}));
  canvas.addEventListener('click',onCanvasClick);
  window.addEventListener('keydown',keydown);
  window.addEventListener('resize',fitCanvas);
  if('ResizeObserver' in window) new ResizeObserver(fitCanvas).observe(canvas);
  resetGame(); requestAnimationFrame(function animate(){if(state.decoy&&state.mode==='playing')draw();requestAnimationFrame(animate)});
})();
