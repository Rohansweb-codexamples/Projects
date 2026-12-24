/* Cast Supabase connection
 * Uses the public publishable key. Never put a service_role/secret key in browser code.
 */
(() => {
  const SUPABASE_URL = "https://cmjgqrvxpctzoxrfawpq.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_6DLFLqIYrWT9zbxUWL36mg_36L3BLnx";

  if (!window.supabase?.createClient) {
    console.error("Cast: load @supabase/supabase-js before supabase-config.js");
    return;
  }

  const client = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
  );

  async function sendEvent(eventName, payload = {}) {
    const { data, error } = await client
      .from("cast_events")
      .insert({ event_name: eventName, payload })
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  function listenEvents(callback) {
    return client
      .channel("cast-live-events")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "cast_events" },
        ({ new: event }) => callback(event)
      )
      .subscribe();
  }

  async function getState(id = "main") {
    const { data, error } = await client
      .from("cast_state")
      .select("state")
      .eq("id", id)
      .single();

    if (error) throw error;
    return data.state;
  }

  async function saveState(state, id = "main") {
    const { data, error } = await client
      .from("cast_state")
      .upsert({ id, state, updated_at: new Date().toISOString() })
      .select()
      .single();

    if (error) throw error;
    return data.state;
  }

  window.CastSupabase = {
    client,
    sendEvent,
    listenEvents,
    getState,
    saveState
  };
})();