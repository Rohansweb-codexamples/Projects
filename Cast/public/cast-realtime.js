/* Supabase Realtime compatibility bridge for the existing Cast browser pages.
   This replaces Socket.IO transport for Vercel static hosting.
   Requires public.cast_events and public.cast_state from the Cast SQL setup. */
(() => {
  const URL = "https://cmjgqrvxpctzoxrfawpq.supabase.co";
  const KEY = "sb_publishable_6DLFLqIYrWT9zbxUWL36mg_36L3BLnx";
  if (!window.supabase?.createClient) {
    console.error("Cast: Supabase JS library was not loaded.");
    return;
  }
  const db = window.supabase.createClient(URL, KEY);
  const listeners = new Map();
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random();
  let role = "viewer";
  let channel;
  let connected = false;

  function dispatch(name, payload) {
    (listeners.get(name) || []).forEach(fn => {
      try { fn(payload); } catch (err) { console.error("Cast listener error:", err); }
    });
  }
  function on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, []);
    listeners.get(name).push(fn);
    return socket;
  }
  async function publish(name, payload) {
    if (name === "identify") {
      role = String(payload || "viewer");
      try {
        const { data, error } = await db.from("cast_state").select("state").eq("id", "main").maybeSingle();
        if (error) throw error;
        const state = data?.state || {};
        dispatch(role === "controller" ? "controller-initial-state" : "initial-state", state);
        if (role === "viewer") dispatch("tv-lock-state", { locked: !!state.tvLocked });
      } catch (e) { console.warn("Cast state could not be loaded:", e.message); }
      return;
    }
    if (name === "display-settings") {
      const { error } = await db.from("cast_state").upsert({
        id: "main", state: payload || {}, updated_at: new Date().toISOString()
      });
      if (error) console.error("Cast state save failed:", error.message);
    }
    const { error } = await db.from("cast_events").insert({
      event_name: name,
      payload: payload ?? {},
      sender_id: id,
      sender_role: role
    });
    if (error) console.error("Cast event send failed:", error.message);
  }
  const socket = {
    on,
    emit: publish,
    disconnect() { if (channel) db.removeChannel(channel); connected = false; },
    connect() { start(); }
  };
  async function start() {
    if (channel) return;
    channel = db.channel("cast-realtime-bridge")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cast_events" }, ({ new: row }) => {
        if (!row || row.sender_id === id) return;
        if (row.event_name === "tv-lock") {
          dispatch("tv-lock-state", { locked: !!row.payload?.locked });
          return;
        }
        dispatch(row.event_name, row.payload);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cast_state", filter: "id=eq.main" }, ({ new: row }) => {
        if (role === "viewer") dispatch("display-settings", row.state || {});
      })
      .subscribe(status => {
        if (status === "SUBSCRIBED") {
          connected = true;
          dispatch("connect");
          dispatch("connection-status", { viewers: 1 });
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          connected = false;
          dispatch("disconnect");
        }
      });
  }
  window.CastSupabase = { client: db, socket, sendEvent: publish, listenEvents: cb => on("*", cb), getState: async () => {
    const { data, error } = await db.from("cast_state").select("state").eq("id", "main").single();
    if (error) throw error; return data.state;
  }};
  window.io = () => socket;
  start();
})();