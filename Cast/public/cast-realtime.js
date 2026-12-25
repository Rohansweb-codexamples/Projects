/* Cast realtime transport — Google Apps Script backend.
   Supabase is retained only as a temporary read-only source for the Guess the Song catalogue. */
(() => {
  const API = "https://script.google.com/macros/s/AKfycbwjeWJ2fW9Qf23p8HGcpukCySVXZWiea1RqzawGkCwYSQZixSNCkOlbt2M7ZiAwyDKC/exec";
  const listeners = new Map();
  const id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random();
  let role="viewer",state={},connected=false,starting=false,lastEventId=0,eventPoll=null,statePoll=null;
  const seenEvents=new Set();
  let musicSession=null,musicQuestion=null,musicQuestionTimer=null;
  let christmasSession=null,christmasQuestion=null;
  const songDb = window.supabase?.createClient
    ? window.supabase.createClient("https://cmjgqrvxpctzoxrfawpq.supabase.co","sb_publishable_6DLFLqIYrWT9zbxUWL36mg_36L3BLnx")
    : null;
  const dispatch=(name,payload)=>{(listeners.get(name)||[]).forEach(fn=>{try{fn(payload)}catch(e){console.error("Cast handler",name,e)}});(listeners.get("*")||[]).forEach(fn=>{try{fn({event:name,payload})}catch(e){console.error(e)}})};
  const markConnected=()=>{if(!connected){connected=true;dispatch("connect")}};
  const markDisconnected=()=>{if(connected){connected=false;dispatch("disconnect")}};
  function jsonp(params){
    return new Promise((resolve,reject)=>{
      const cb="__cast_cb_"+Math.random().toString(36).slice(2);
      const script=document.createElement("script");
      const timer=setTimeout(()=>finish(new Error("Cast backend timed out. Check the Apps Script deployment access.")),12000);
      function finish(err,data){clearTimeout(timer);delete window[cb];script.remove();err?reject(err):resolve(data)}
      window[cb]=data=>finish(null,data);
      script.onerror=()=>finish(new Error("Could not reach the Cast Apps Script backend."));
      script.src=API+"?"+new URLSearchParams({...params,callback:cb}).toString();
      document.head.appendChild(script);
    });
  }
  async function post(body){
    await fetch(API,{method:"POST",mode:"no-cors",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(body)});
    return true;
  }
  async function send(name,payload={}){
    try{await post({action:"event",eventName:name,payload,senderId:id,senderRole:role});return true}
    catch(e){console.error("Cast event send failed",name,e);dispatch("connection-error",{message:"Could not send "+name+": "+e.message});return false}
  }
  async function savePatch(patch){
    state={...state,...(patch||{})};
    await post({action:"state",state});
    return true;
  }
  const publicMusicState=()=>({active:!!musicSession,code:musicSession?.code||"",players:musicSession?[...musicSession.players.values()].map(p=>({id:p.id,name:p.name,score:p.score,answered:p.answered})):[]});
  const emitMusicState=async()=>{const s=publicMusicState();await send("music-game-state",s);dispatch("music-game-state",s)};
  const finishMusicQuestion=async()=>{
    if(!musicQuestion||!musicSession)return;
    if(musicQuestionTimer)clearTimeout(musicQuestionTimer);musicQuestionTimer=null;
    const q=musicQuestion;musicQuestion=null;
    await send("music-game-reveal",{correctAnswer:q.options[q.correctIndex],correctIndex:q.correctIndex});
    await emitMusicState();
  };
  async function on(name,fn){
    if(!listeners.has(name))listeners.set(name,[]);
    listeners.get(name).push(fn);
    if(name==="connect"&&connected)queueMicrotask(()=>{try{fn()}catch(e){console.error(e)}});
    if(name==="connection-status"&&connected)queueMicrotask(()=>{try{fn({viewers:0,controllers:0})}catch(e){}});
    return socket;
  }
  async function identify(nextRole){
    role=String(nextRole||"viewer");
    try{
      const result=await jsonp({action:"state"});
      if(!result.ok)throw new Error(result.error||"Could not load Cast state.");
      state=result.state||{};
      dispatch("bingo-state",state);
      dispatch(role==="controller"?"controller-initial-state":"initial-state",state);
      if(role==="viewer")dispatch("tv-lock-state",{locked:!!state.tvLocked});
      if(["controller","music-controller"].includes(role)&&songDb){
        const {data,error}=await songDb.from("cast_christmas_songs").select("id,title,artist,options,correct_index,category,audio_path,public_url,file_path,filename").eq("active",true).order("sort_order").order("title");
        if(error)throw error;
        dispatch("music-library",(data||[]).map(x=>({...x,correctIndex:x.correct_index,url:x.public_url||x.audio_path||x.file_path})));
      }
      markConnected();
    }catch(e){console.error("Cast identify failed",e);dispatch("connection-error",{message:e.message});markDisconnected()}
  }
  async function emit(name,payload={}){
    if(name==="identify"){await identify(payload);return}
    if(name==="display-settings"){
      try{await savePatch(payload||{});dispatch("display-settings",state);await send(name,state)}catch(e){dispatch("connection-error",{message:"Could not save display settings: "+e.message})}
      return;
    }
    if(name==="bingo-admin-winner"&&role==="controller"){
      const winner=String(payload?.name||"A player").trim().slice(0,32),type=String(payload?.type||"BINGO").slice(0,32);
      await savePatch({bingoWinner:winner,bingoWinnerType:type});
      await send("bingo-winner",{name:winner,type,round:state.bingoRound||1});await send("display-settings",state);return;
    }
    if(name==="bingo-claim"&&role==="player"){await send(name,{...(payload||{}),__sender:id});return}
    if(name==="music-game-start"&&["controller","music-controller"].includes(role)){
      if(musicQuestionTimer)clearTimeout(musicQuestionTimer);musicQuestion=null;
      musicSession={code:String(Math.floor(100000+Math.random()*900000)),players:new Map()};
      const s={active:true,code:musicSession.code};await send("music-game-session",s);dispatch("music-game-session",s);await emitMusicState();return;
    }
    if(name==="music-game-end"&&["controller","music-controller"].includes(role)){
      if(musicQuestionTimer)clearTimeout(musicQuestionTimer);musicQuestionTimer=null;musicQuestion=null;musicSession=null;
      await send("music-game-ended",{});dispatch("music-game-ended",{});await emitMusicState();return;
    }
    if(name==="music-game-question"&&["controller","music-controller"].includes(role)&&musicSession){
      if(!songDb){dispatch("music-game-error",{message:"Song catalogue is not available."});return}
      const {data,error}=await songDb.from("cast_christmas_songs").select("id,title,options,correct_index,public_url,audio_path,file_path").eq("id",String(payload?.songId||"")).maybeSingle();
      if(error||!data){dispatch("music-game-error",{message:error?.message||"Song not found in the shared song library."});return}
      if(musicQuestionTimer)clearTimeout(musicQuestionTimer);
      const duration=Math.max(5,Math.min(90,Number(payload?.duration)||15));
      musicQuestion={title:data.title,url:data.public_url||data.audio_path||data.file_path,options:data.options,correctIndex:Number(data.correct_index),duration,startedAt:Date.now()};
      musicSession.players.forEach(p=>p.answered=false);
      await send("music-game-question",{title:musicQuestion.title,url:musicQuestion.url,options:musicQuestion.options,duration,startedAt:musicQuestion.startedAt});
      musicQuestionTimer=setTimeout(finishMusicQuestion,duration*1000);await emitMusicState();return;
    }
    if(name==="music-game-skip"&&["controller","music-controller"].includes(role)){await finishMusicQuestion();return}
    if(name==="christmas-player-start"&&role==="controller"){
      christmasSession={code:String(Math.floor(100000+Math.random()*900000)),players:new Map()};
      const info={active:true,code:christmasSession.code,players:[]};
      await send("christmas-player-session",info);dispatch("christmas-player-session",info);return;
    }
    if(name==="christmas-player-end"&&role==="controller"){
      if(christmasSession){await send("christmas-player-ended",{});dispatch("christmas-player-ended",{});}
      christmasSession=null;christmasQuestion=null;return;
    }
    if(name==="christmas-quiz-question"&&role==="controller"){
      christmasQuestion={...payload,startedAt:Date.now()};
      await send("christmas-quiz-question",payload);
      if(christmasSession){
        const q={number:payload.number,total:payload.total,question:payload.question,options:payload.options,duration:payload.duration,startedAt:christmasQuestion.startedAt};
        for(const player of christmasSession.players.values()){player.answered=false;await send("christmas-player-question",{...q,recipient:player.id});}
      }
      return;
    }
    if(name==="christmas-quiz-reveal"&&role==="controller"){
      await send(name,payload||{});
      if(christmasSession)await send("christmas-player-reveal",payload||{});
      return;
    }
    if(name==="christmas-quiz-end"&&role==="controller"){
      await send(name,payload||{});
      if(christmasSession){await send("christmas-player-ended",{});dispatch("christmas-player-ended",{});}
      christmasSession=null;christmasQuestion=null;return;
    }
    if(name==="reset-display"&&role==="controller"){state={};await savePatch({});await send(name,{});return}
    await send(name,payload||{});
  }
  const socket={on,emit,get connected(){return connected},disconnect(){clearInterval(eventPoll);clearInterval(statePoll);markDisconnected()},connect(){start()}};
  async function processBingoClaim(p){
    if(role!=="controller"||state.bingoWinner)return;
    const card=p?.card,marked=new Set((p?.marked||[]).map(String)),called=new Set((state.bingoCalled||[]).map(Number));
    const reject=()=>send("bingo-claim-rejected",{recipient:p?.__sender,message:"Your card does not yet have the winning pattern for this round."});
    if(!Array.isArray(card)||card.length!==5||card.some(c=>!Array.isArray(c)||c.length!==5))return reject();
    const check=n=>n==="FREE"||(marked.has(String(n))&&called.has(Number(n)));
    const round=Number(state.bingoRound)||1;let valid=false;
    if(round===2){for(let row=0;row<5;row++)if(card.every(col=>check(col[row])))valid=true}
    else valid=card.every(col=>col.every(check));
    if(!valid)return reject();
    const name=String(p?.name||"A player").trim().slice(0,32)||"A player";
    await savePatch({bingoWinner:name,bingoWinnerType:round===2?"One Row":"Full House"});
    await send("bingo-winner",{name,type:round===2?"One Row":"Full House",round});await send("display-settings",state);
  }
  async function handleRow(row){
    if(!row||!row.id||seenEvents.has(String(row.id)))return;
    seenEvents.add(String(row.id));if(seenEvents.size>2000){const keep=[...seenEvents].slice(-1000);seenEvents.clear();keep.forEach(x=>seenEvents.add(x));}
    const p=row.payload||{};
    if(row.sender_id===id)return;
    if(p.recipient&&p.recipient!==id)return;
    if(row.event_name==="bingo-claim"&&role==="controller"){await processBingoClaim(p);return}
    if(row.event_name==="music-game-join"&&["controller","music-controller"].includes(role)){
      if(!musicSession||String(p.code||"")!==musicSession.code){await send("music-game-join-error",{recipient:row.sender_id,message:"That game code is not active. Scan the TV QR code again."});return}
      const playerId=row.sender_id||p.__sender;if(!playerId)return;
      const name=String(p.name||"Player").trim().slice(0,22)||"Player";
      musicSession.players.set(playerId,{id:playerId,name,score:0,answered:false});
      await send("music-game-joined",{recipient:playerId,name,code:musicSession.code});
      await send("music-game-player-joined",{name});await emitMusicState();
      if(musicQuestion)await send("music-game-question",{recipient:playerId,title:musicQuestion.title,url:musicQuestion.url,options:musicQuestion.options,duration:musicQuestion.duration,startedAt:musicQuestion.startedAt});
      return;
    }
    if(row.event_name==="music-game-answer"&&["controller","music-controller"].includes(role)){
      const player=musicSession?.players.get(row.sender_id);if(!player||!musicQuestion||player.answered)return;
      const answer=Number(p.answerIndex);if(!Number.isInteger(answer)||answer<0||answer>3)return;
      player.answered=true;const elapsed=Math.max(0,Date.now()-musicQuestion.startedAt),correct=answer===musicQuestion.correctIndex;
      const points=correct?Math.max(100,Math.round(1000*(1-elapsed/(musicQuestion.duration*1000)))):0;player.score+=points;
      await send("music-game-answer-received",{recipient:player.id,correct,points});
      await send("music-game-score-update",publicMusicState().players);await emitMusicState();return;
    }
    if(row.event_name==="christmas-player-join"&&role==="controller"){
      if(!christmasSession||String(p.code||"")!==christmasSession.code){await send("christmas-player-join-error",{recipient:row.sender_id,message:"That quiz is not accepting players. Scan the TV QR code again."});return}
      const playerId=row.sender_id;if(!playerId)return;
      const name=String(p.name||"Player").trim().slice(0,22)||"Player";
      christmasSession.players.set(playerId,{id:playerId,name,score:0,answered:false});
      await send("christmas-player-joined",{recipient:playerId,name,code:christmasSession.code});
      const list=[...christmasSession.players.values()].map(x=>({name:x.name,score:x.score}));
      await send("christmas-player-roster",{players:list});dispatch("christmas-player-roster",{players:list});
      if(christmasQuestion)await send("christmas-player-question",{recipient:playerId,number:christmasQuestion.number,total:christmasQuestion.total,question:christmasQuestion.question,options:christmasQuestion.options,duration:christmasQuestion.duration,startedAt:christmasQuestion.startedAt});
      return;
    }
    if(row.event_name==="christmas-player-answer"&&role==="controller"){
      const player=christmasSession?.players.get(row.sender_id);if(!player||!christmasQuestion||player.answered)return;
      const answer=Number(p.answerIndex);if(!Number.isInteger(answer)||answer<0||answer>3)return;
      player.answered=true;
      const elapsed=Math.max(0,Date.now()-christmasQuestion.startedAt);
      const correct=answer===Number(christmasQuestion.correctIndex);
      const points=correct?Math.max(100,Math.round(1000*(1-elapsed/(Math.max(1,Number(christmasQuestion.duration)||15)*1000)))):0;
      player.score+=points;
      await send("christmas-player-answer-received",{recipient:player.id,correct,points,score:player.score});
      const players=[...christmasSession.players.values()].map(x=>({name:x.name,score:x.score,answered:x.answered})).sort((a,b)=>b.score-a.score);
      await send("christmas-player-roster",{players});dispatch("christmas-player-roster",{players});
      return;
    }
    if(row.event_name==="display-settings"){state={...state,...p};dispatch("display-settings",state);dispatch("bingo-state",state);return}
    if(row.event_name==="music-game-state"&&["controller","music-controller"].includes(role)){dispatch(row.event_name,p);return}
    if(row.event_name==="bingo-winner"){dispatch("bingo-winner",p);return}
    if(row.event_name==="tv-lock"){dispatch("tv-lock-state",{locked:!!p.locked});return}
    dispatch(row.event_name,p);
  }
  async function pollEvents(){
    try{
      const result=await jsonp({action:"poll",since:String(lastEventId),limit:"150"});
      if(!result.ok)throw new Error(result.error||"Event polling failed.");
      for(const row of result.events||[]){const idNum=Number(row.id)||0;if(idNum>lastEventId){lastEventId=idNum;await handleRow({...row,_polled:true})}}
      markConnected();
    }catch(e){console.warn("Cast Apps Script polling failed",e);dispatch("connection-error",{message:e.message});markDisconnected()}
  }
  async function pollState(){
    try{
      const result=await jsonp({action:"state"});if(!result.ok)throw new Error(result.error||"State refresh failed.");
      const next=result.state||{};
      if(JSON.stringify(next)!==JSON.stringify(state)){state=next;if(role!=="controller"){dispatch("display-settings",state);dispatch("bingo-state",state)}}
      markConnected();
    }catch(e){console.warn("Cast state refresh failed",e);dispatch("connection-error",{message:e.message})}
  }
  async function start(){
    if(starting)return;starting=true;
    try{
      const result=await jsonp({action:"latest"});if(!result.ok)throw new Error(result.error||"Could not initialise Cast event stream.");
      lastEventId=Number(result.latestId)||0;
      await pollState();clearInterval(eventPoll);clearInterval(statePoll);
      eventPoll=setInterval(pollEvents,850);statePoll=setInterval(pollState,1300);markConnected();
    }catch(e){console.error("Cast Apps Script connection failed",e);dispatch("connection-error",{message:e.message});markDisconnected();eventPoll=setInterval(pollEvents,1600);statePoll=setInterval(pollState,2000)}
    finally{starting=false}
  }
  window.CastSupabase={client:songDb};
  window.CastAppsScript={url:API,socket,sendEvent:send,getState:async()=>{const r=await jsonp({action:"state"});if(!r.ok)throw Error(r.error);return r.state}};
  window.io=()=>socket;
  start();
})();