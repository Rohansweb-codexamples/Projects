/* Cast realtime transport for static Vercel hosting.
   Supabase database polling is the reliable transport; Realtime is an optional fast path. */
(() => {
  const URL = "https://cmjgqrvxpctzoxrfawpq.supabase.co";
  const KEY = "sb_publishable_6DLFLqIYrWT9zbxUWL36mg_36L3BLnx";
  if (!window.supabase?.createClient) {
    console.error("Cast: Supabase JS was not loaded before cast-realtime.js");
    return;
  }
  const db = window.supabase.createClient(URL, KEY);
  const listeners = new Map();
  const id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random();
  let role = "viewer", channel = null, state = {}, starting = false;
  let statePoll = null, eventPoll = null, lastEventId = 0, seen = new Set(), connected = false;
  let musicSession = null, musicQuestion = null, musicQuestionTimer = null;
  const publicMusicState = () => ({active:!!musicSession,code:musicSession?.code||"",players:musicSession?[...musicSession.players.values()].map(p=>({id:p.id,name:p.name,score:p.score,answered:p.answered})):[]});
  const emitMusicState = async () => { const s=publicMusicState(); await send("music-game-state",s); dispatch("music-game-state",s); }; 
  const finishMusicQuestion = async () => {
    if(!musicQuestion||!musicSession)return;
    if(musicQuestionTimer)clearTimeout(musicQuestionTimer); musicQuestionTimer=null;
    const q=musicQuestion; musicQuestion=null;
    await send("music-game-reveal",{correctAnswer:q.options[q.correctIndex],correctIndex:q.correctIndex});
    await emitMusicState();
  };

  const dispatch = (name, payload) => {
    (listeners.get(name) || []).forEach(fn => { try { fn(payload); } catch (e) { console.error("Cast event handler:", name, e); } });
    (listeners.get("*") || []).forEach(fn => { try { fn({ event: name, payload }); } catch (e) { console.error(e); } });
  };
  const on = (name, fn) => {
    if (!listeners.has(name)) listeners.set(name, []);
    listeners.get(name).push(fn);
    // The Supabase connection can finish before the page registers its handlers.
    // Replay connection state so legacy pages always identify their role.
    if (name === "connect" && connected) queueMicrotask(() => { try { fn(); } catch (e) { console.error(e); } });
    if (name === "connection-status" && connected) queueMicrotask(() => {
      const all = channel?.presenceState?.() || {};
      let viewers = 0, controllers = 0;
      Object.values(all).flat().forEach(p => { if (p.role === "viewer") viewers++; if (p.role === "controller") controllers++; });
      try { fn({viewers,controllers}); } catch (e) { console.error(e); }
    });
    return socket;
  };
  const markConnected = () => { if (!connected) { connected = true; dispatch("connect"); } };
  const markDisconnected = () => { if (connected) { connected = false; dispatch("disconnect"); } };
  const send = async (name, payload = {}) => {
    const { error } = await db.from("cast_events").insert({event_name:name,payload,sender_id:id,sender_role:role});
    if (error) {
      console.error("Cast event send failed:", error.message);
      dispatch("connection-error",{message:"Could not save "+name+": "+error.message});
      return false;
    }
    return true;
  };
  const savePatch = async patch => {
    state = { ...state, ...(patch || {}) };
    const { error } = await db.from("cast_state").upsert({id:"main",state,updated_at:new Date().toISOString()});
    if (error) { console.error("Cast state save failed:", error.message); dispatch("connection-error",{message:"Could not save Cast state: "+error.message}); throw error; }
    return true;
  };
  const emit = async (name, payload) => {
    if (name === "identify") {
      role = String(payload || "viewer");
      if(channel&&connected){try{await channel.track({id,role});}catch(e){}}
      try {
        const {data,error}=await db.from("cast_state").select("state").eq("id","main").maybeSingle();
        if(error) throw error;
        state=data?.state||{};
        dispatch("bingo-state",state);
        dispatch(role==="controller"?"controller-initial-state":"initial-state",state);
        if(role==="viewer") dispatch("tv-lock-state",{locked:!!state.tvLocked});
        if(role==="music-controller") {
          const {data:songs,error:songError}=await db.from("cast_christmas_songs").select("id,title,artist,options,correct_index,category,audio_path,public_url,file_path,filename").eq("active",true).order("sort_order").order("title");
          if(!songError) dispatch("music-library",(songs||[]).map(x=>({...x,correctIndex:x.correct_index,url:x.public_url||x.audio_path||x.file_path})));
        }
        markConnected();
      } catch(e) { console.error("Cast initial state failed:",e.message); dispatch("connection-error",{message:e.message}); }
      return;
    }
    if(name==="display-settings") {
      try { await savePatch(payload||{}); dispatch("display-settings",state); await send(name,state); } catch(e) {}
      return;
    }
    if(name==="bingo-admin-winner" && role==="controller") {
      const winner=String(payload?.name||"A player").trim().slice(0,32), type=String(payload?.type||"BINGO").slice(0,32);
      try { await savePatch({bingoWinner:winner,bingoWinnerType:type}); await send("bingo-winner",{name:winner,type,round:state.bingoRound||1}); await send("display-settings",state); } catch(e) {}
      return;
    }
    if(name==="bingo-claim" && role==="player") { await send(name,{...(payload||{}),__sender:id}); return; }
    if(name==="music-game-start" && role==="music-controller") {
      if(musicQuestionTimer)clearTimeout(musicQuestionTimer);
      musicQuestion=null; musicSession={code:String(Math.floor(100000+Math.random()*900000)),players:new Map()};
      await send("music-game-session",{active:true,code:musicSession.code}); dispatch("music-game-session",{active:true,code:musicSession.code}); await emitMusicState(); return;
    }
    if(name==="music-game-end" && role==="music-controller") {
      if(musicQuestionTimer)clearTimeout(musicQuestionTimer);
      musicQuestionTimer=null;musicQuestion=null;musicSession=null;
      await send("music-game-ended",{});dispatch("music-game-ended",{});await emitMusicState();return;
    }
    if(name==="music-game-question" && role==="music-controller" && musicSession) {
      const {data,error}=await db.from("cast_christmas_songs").select("id,title,options,correct_index,public_url,audio_path,file_path").eq("id",String(payload?.songId||"")).maybeSingle();
      if(error||!data){dispatch("music-game-error",{message:error?.message||"Song not found in the shared song library."});return;}
      if(musicQuestionTimer)clearTimeout(musicQuestionTimer);
      const duration=Math.max(5,Math.min(90,Number(payload?.duration)||15));
      musicQuestion={title:data.title,url:data.public_url||data.audio_path||data.file_path,options:data.options,correctIndex:Number(data.correct_index),duration,startedAt:Date.now()};
      musicSession.players.forEach(p=>p.answered=false);
      await send("music-game-question",{title:musicQuestion.title,url:musicQuestion.url,options:musicQuestion.options,duration,startedAt:musicQuestion.startedAt});
      musicQuestionTimer=setTimeout(finishMusicQuestion,duration*1000);await emitMusicState();return;
    }
    if(name==="music-game-skip" && role==="music-controller"){await finishMusicQuestion();return;}
    if(name==="reset-display" && role==="controller") { state={}; try{await savePatch({});await send(name,{});}catch(e){} return; }
    await send(name,payload||{});
  };
  const socket = {
    on, emit,
    get connected(){ return connected; },
    disconnect(){ if(channel)db.removeChannel(channel);channel=null;clearInterval(statePoll);clearInterval(eventPoll);statePoll=eventPoll=null;markDisconnected(); },
    connect(){ start(); }
  };

  async function processBingoClaim(payload) {
    if(role!=="controller"||state.bingoWinner) return;
    const card=payload?.card, marked=new Set((payload?.marked||[]).map(String)), called=new Set((state.bingoCalled||[]).map(Number));
    const reject=()=>send("bingo-claim-rejected",{recipient:payload?.__sender,message:"Your card does not yet have the winning pattern for this round."});
    if(!Array.isArray(card)||card.length!==5||card.some(c=>!Array.isArray(c)||c.length!==5)) return reject();
    const check=n=>n==="FREE"||(marked.has(String(n))&&called.has(Number(n)));
    const round=Number(state.bingoRound)||1; let valid=false;
    if(round===2){for(let row=0;row<5;row++)if(card.every(col=>check(col[row])))valid=true;}
    else valid=card.every(col=>col.every(check));
    if(!valid)return reject();
    const name=String(payload?.name||"A player").trim().slice(0,32)||"A player";
    try{await savePatch({bingoWinner:name,bingoWinnerType:round===2?"One Row":"Full House"});await send("bingo-winner",{name,type:round===2?"One Row":"Full House",round});await send("display-settings",state);}catch(e){}
  }
  async function handleRow(row) {
    if(!row||!row.id||seen.has(row.id)||row.sender_id===id)return;
    seen.add(row.id); if(seen.size>1500)seen=new Set(Array.from(seen).slice(-750));
    const p=row.payload||{};
    if(p.recipient&&p.recipient!==id)return;
    if(row.event_name==="bingo-claim"&&role==="controller"){await processBingoClaim(p);return;}
    if(row.event_name==="music-game-join"&&role==="music-controller"){
      if(!musicSession||String(p.code||"")!==musicSession.code){await send("music-game-join-error",{recipient:row.sender_id,message:"That game code is not active. Scan the TV QR code again."});return;}
      const playerId=row.sender_id||p.__sender;if(!playerId)return;
      const name=String(p.name||"Player").trim().slice(0,22)||"Player";
      musicSession.players.set(playerId,{id:playerId,name,score:0,answered:false});
      await send("music-game-joined",{recipient:playerId,name,code:musicSession.code});
      await send("music-game-player-joined",{name});await emitMusicState();
      if(musicQuestion)await send("music-game-question",{recipient:playerId,title:musicQuestion.title,url:musicQuestion.url,options:musicQuestion.options,duration:musicQuestion.duration,startedAt:musicQuestion.startedAt});
      return;
    }
    if(row.event_name==="music-game-answer"&&role==="music-controller"){
      const player=musicSession?.players.get(row.sender_id);if(!player||!musicQuestion||player.answered)return;
      const answer=Number(p.answerIndex);if(!Number.isInteger(answer)||answer<0||answer>3)return;
      player.answered=true;
      const elapsed=Math.max(0,Date.now()-musicQuestion.startedAt),correct=answer===musicQuestion.correctIndex;
      const points=correct?Math.max(100,Math.round(1000*(1-elapsed/(musicQuestion.duration*1000)))):0;
      player.score+=points;
      await send("music-game-answer-received",{recipient:player.id,correct,points});
      await send("music-game-score-update",publicMusicState().players);await emitMusicState();return;
    }
    if(row.event_name==="bingo-claim-rejected"&&p.recipient&&p.recipient!==id)return;
    if(row.event_name==="display-settings"){state={...state,...p};dispatch("display-settings",state);dispatch("bingo-state",state);return;}
    if(row.event_name==="music-game-state"&&role==="music-controller") { dispatch(row.event_name,p); return; }
    if(row.event_name==="bingo-winner"){dispatch("bingo-winner",p);return;}
    if(row.event_name==="tv-lock"){dispatch("tv-lock-state",{locked:!!p.locked});return;}
    dispatch(row.event_name,p);
  }
  async function pollEvents() {
    try {
      const {data,error}=await db.from("cast_events").select("id,event_name,payload,sender_id,sender_role").gt("id",lastEventId).order("id",{ascending:true}).limit(100);
      if(error)throw error;
      for(const row of data||[]){lastEventId=Math.max(lastEventId,Number(row.id)||0);await handleRow(row);}
      markConnected();
    } catch(e){console.warn("Cast event polling failed:",e.message);dispatch("connection-error",{message:e.message});}
  }
  async function pollSharedState() {
    try {
      const {data,error}=await db.from("cast_state").select("state").eq("id","main").maybeSingle();
      if(error)throw error;
      const next=data?.state||{};
      if(JSON.stringify(next)!==JSON.stringify(state)){
        state=next;
        if(role!=="controller"){dispatch("display-settings",state);dispatch("bingo-state",state);}
      }
      markConnected();
    } catch(e){console.warn("Cast state refresh failed:",e.message);}
  }
  async function start() {
    if(starting)return; starting=true;
    try {
      const {data,error}=await db.from("cast_events").select("id").order("id",{ascending:false}).limit(1);
      if(error)throw error;
      lastEventId=Number(data?.[0]?.id)||0;
      await pollSharedState();
      await pollEvents();
      clearInterval(statePoll);clearInterval(eventPoll);
      statePoll=setInterval(pollSharedState,1100);
      eventPoll=setInterval(pollEvents,700);
      channel=db.channel("cast-realtime-events",{config:{presence:{key:id}}})
        .on("presence",{event:"sync"},()=>{const all=channel.presenceState();let viewers=0,controllers=0;Object.values(all).flat().forEach(p=>{if(p.role==="viewer")viewers++;if(p.role==="controller")controllers++;});dispatch("connection-status",{viewers,controllers});})
        .on("postgres_changes",{event:"INSERT",schema:"public",table:"cast_events"},({new:row})=>handleRow(row))
        .on("postgres_changes",{event:"UPDATE",schema:"public",table:"cast_state",filter:"id=eq.main"},({new:row})=>{
          if(row?.state){state=row.state;if(role!=="controller"){dispatch("display-settings",state);dispatch("bingo-state",state);}}
        })
        .subscribe(async status=>{if(status==="SUBSCRIBED"){markConnected();try{await channel.track({id,role});}catch(e){console.warn("Cast presence unavailable:",e.message);}}});
      markConnected();
    } catch(e) {
      console.error("Cast transport failed to start:",e.message);
      dispatch("connection-error",{message:e.message});
      markDisconnected();
      clearInterval(statePoll);clearInterval(eventPoll);
      statePoll=setInterval(pollSharedState,1500);
      eventPoll=setInterval(pollEvents,1000);
    } finally {starting=false;}
  }
  window.CastSupabase={client:db,socket,sendEvent:send,getState:async()=>{const {data,error}=await db.from("cast_state").select("state").eq("id","main").single();if(error)throw error;return data.state;}};
  window.io=()=>socket;
  start();
})();
