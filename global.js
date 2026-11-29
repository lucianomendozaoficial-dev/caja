/* ================================================================
   ZUMA GLOBAL · proyecto Supabase central
   ----------------------------------------------------------------
   Acá viven los clientes (registro único) y el registro de súpers.
   La clave publishable es pública: no hay ninguna clave secreta acá.
   ================================================================ */
(function () {
  const CONFIG = {
    url: 'https://dxbwmfrcuecszuipvhdu.supabase.co',
    anonKey: 'sb_publishable_wSZZaYPsAwQak6Kh0fVheQ_2Am81cXZ',
  };

  let client = null;

  function init() {
    if (client) return client;
    if (!window.supabase || !window.supabase.createClient) {
      throw new Error('No cargó el cliente de Supabase. Revisá la conexión.');
    }
    client = window.supabase.createClient(CONFIG.url, CONFIG.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return client;
  }

  async function rpc(name, params) {
    const sb = init();
    const { data, error } = await sb.rpc(name, params || {});
    if (error) {
      const err = new Error(error.message || error.details || 'Error de Supabase');
      err.code = error.code;
      err.details = error.details;
      throw err;
    }
    return data;
  }

  async function supersList() {
    return rpc('zuma_global_supers_list');
  }
  async function superGet(id) {
    return rpc('zuma_global_super_get', { p_id: id });
  }
  async function centralList() {
    return rpc('zuma_central_list');
  }
  async function centralUpsert(data) {
    return rpc('zuma_central_upsert', { p_data: data });
  }
  async function centralSetEstado(id, estado) {
    return rpc('zuma_central_set_estado', { p_id: id, p_estado: estado });
  }
  async function centralDelete(id) {
    return rpc('zuma_central_delete', { p_id: id });
  }

  window.ZumaGlobal = {
    CONFIG,
    init,
    rpc,
    supersList,
    superGet,
    centralList,
    centralUpsert,
    centralSetEstado,
    centralDelete,
  };
})();
