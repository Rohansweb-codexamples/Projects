/* Cast realtime transport for static Vercel hosting.
   Provides the small Socket.IO-compatible API used by the legacy Cast pages. */
(() => {
  const URL = "https://cmjgqrvxpctzoxrfawpq.supabase.co";
  const KEY = "sb_publishable_6DLFLqIYrWT9zbxUWL36mg_36L3BLnx";
  if (!window.supabase?.createClient) {
    console.error("Cast: Supabase JS was not loaded before cast-realtime.js");
    return;
  }
  const db = window.supabase.createClient(URL, KEY);
  const listeners = new Map();
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random();
  let role = "viewer", channel = null, state = {}, starting = false, statePoll = null;

  const dispatch = (name, payload) => {
    (listeners.get(name) || []).forEach(fn => {
      try { fn(payload); } catch (e) { console.error("Cast event handler:", name, e); }
    });
    (listeners.get("*") || []).forEach(fn => {
      try { fn({ event: name, payload }); } catch (e) { console.error(e); }
    });
  };
  const on = (name, fn) => {
    if (!listeners.has(name)) listeners.set(name, []);
    listeners.get(name).push(fn);
    return socket;
  };
  const send = async (name, payload = {}) => {
    const { error } = await db.from("cast_events").insert({
      event_name: name, payload, sender_id: id, sender_role: role
    });
    if (error) console.error("Cast event send failed:", error.message);
  };
  const savePatch = async patch => {
    state = { ...state, ...(patch || {}) };
    const { error } = await db.from("cast_state").upsert({
      id: "main", state, updated_at: new Date().toISOString()
    });
    if (error) console.error("Cast state save failed:", error.message);
  };
  const emit = async (name, payload) => {
    if (name === "identify") {
      role = String(payload || "viewer");
      try {
        const { data, error } = await db.from("cast_state").select("state").eq("id", "main").maybeSingle();
        if (error) throw error;
        state = data?.state || {};
        dispatch("bingo-state", state);
        dispatch(role === "controller" ? "controller-initial-state" : "initial-state", state);
        if (role === "viewer") dispatch("tv-lock-state", { locked: !!state.tvLocked });
        if (role === "music-controller") {
          const { data: songs, error: songError } = await db.from("cast_christmas_songs")
            .select("id,title,artist,options,correct_index,category,audio_path,public_url,file_path,filename")
            .eq("active", true).order("sort_order").order("title");
          if (!songError) dispatch("music-library", (songs || []).map(x => ({
            ...x, correctIndex: x.correct_index, url: x.public_url || x.audio_path || x.file_path
          })));
        }
      } catch (e) { console.error("Cast initial state failed:", e.message); }
      return;
    }
    if (name === "display-settings") {
      await savePatch(payload || {});
      dispatch("display-settings", state);
      await send(name, state);
      return;
    }
    if (name === "bingo-admin-winner" && role === "controller") {
      const winner = String(payload?.name || "A player").trim().slice(0, 32);
      const type = String(payload?.type || "BINGO").slice(0, 32);
      state = { ...state, bingoWinner: winner, bingoWinnerType: type };
      await savePatch({ bingoWinner: winner, bingoWinnerType: type });
      await send("bingo-winner", { name: winner, type, round: state.bingoRound || 1 });
      await send("display-settings", state);
      return;
    }
    if (name === "bingo-claim" && role === "player") {
      await send(name, { ...(payload || {}), __sender: id });
      return;
    }
    if (name === "reset-display" && role === "controller") {
      state = {};
      await savePatch(state);
      await send(name, {});
      return;
    }
    await send(name, payload);
  };

  const socket = {
    on, emit,
    disconnect() { if (channel) db.removeChannel(channel); channel = null; if (statePoll) clearInterval(statePoll); statePoll = null; },
    connect() { start(); }
  };

  async function processBingoClaim(payload) {
    if (role !== "controller" || state.bingoWinner) return;
    const card = payload?.card, marked = new Set((payload?.marked || []).map(String));
    const called = new Set((state.bingoCalled || []).map(Number));
    const reject = () => send("bingo-claim-rejected", { recipient: payload?.__sender, message: "Your card does not yet have the winning pattern for this round." });
    if (!Array.isArray(card) || card.length !== 5 || card.some(c => !Array.isArray(c) || c.length !== 5)) return reject();
    const markedAndCalled = n => n === "FREE" || (marked.has(String(n)) && called.has(Number(n)));
    let valid = false;
    const round = Number(state.bingoRound) || 1;
    const type = round === 2 ? "One Row" : "Full House";
    if (round === 2) {
      for (let row = 0; row < 5; row++) if (card.every(col => markedAndCalled(col[row]))) valid = true;
    } else valid = card.every(col => col.every(markedAndCalled));
    if (!valid) return reject();
    const name = String(payload?.name || "A player").trim().slice(0, 32) || "A player";
    state = { ...state, bingoWinner: name, bingoWinnerType: type };
    await savePatch({ bingoWinner: name, bingoWinnerType: type });
    await send("bingo-winner", { name, type, round });
    await send("display-settings", state);
  }

  async function pollSharedState() {
    if (role === "controller") return;
    const { data, error } = await db.from("cast_state").select("state").eq("id", "main").maybeSingle();
    if (error) { console.warn("Cast state refresh failed:", error.message); return; }
    const next = data?.state || {};
    if (JSON.stringify(next) !== JSON.stringify(state)) {
      state = next;
      dispatch("display-settings", state);
      dispatch("bingo-state", state);
    }
  }

  async function start() {
    if (channel || starting) return;
    starting = true;
    if (statePoll) clearInterval(statePoll);
    statePoll = setInterval(pollSharedState, 1500);
    channel = db.channel("cast-realtime-events")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cast_events" }, async ({ new: row }) => {
        if (!row || row.sender_id === id) return;
        const p = row.payload || {};
        if (row.event_name === "bingo-claim" && role === "controller") {
          await processBingoClaim(p);
          return;
        }
        if (row.event_name === "bingo-claim-rejected" && p.recipient && p.recipient !== id) return;
        if (row.event_name === "display-settings") state = { ...state, ...p };
        if (row.event_name === "bingo-winner") {
          dispatch("bingo-winner", p);
          dispatch("display-settings", state);
          return;
        }
        if (row.event_name === "tv-lock") {
          dispatch("tv-lock-state", { locked: !!p.locked });
          return;
        }
        dispatch(row.event_name, p);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cast_state", filter: "id=eq.main" }, ({ new: row }) => {
        if (row?.state) {
          state = row.state;
          if (role !== "controller") dispatch("display-settings", state);
        }
      })
      .subscribe(status => {
        if (status === "SUBSCRIBED") {
          starting = false;
          dispatch("connect");
          dispatch("connection-status", { viewers: 1, controllers: 1 });
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          starting = false;
          dispatch("disconnect");
        }
      });
  }

  window.CastSupabase = { client: db, socket, sendEvent: send, getState: async () => {
    const { data, error } = await db.from("cast_state").select("state").eq("id", "main").single();
    if (error) throw error;
    return data.state;
  }};
  window.io = () => socket;
  start();
})();