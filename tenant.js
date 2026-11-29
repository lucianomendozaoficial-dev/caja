/* ================================================================
   ZUMA · TENANT HELPER
   ----------------------------------------------------------------
   - El registro de súpers vive en el proyecto Supabase "zuma".
   - Cada súper tiene su propio proyecto Supabase.
   - No usa GitHub.
   ================================================================ */
(function () {
  const DEFAULT_SUPER_ID = 'S001';
  const LS = {
    registry: 'zuma_global_registry_v2',
    registryAt: 'zuma_global_registry_at_v2',
    tenant: 'zuma_tenant_id',
  };

  let registryCache = null;
  let client = null;
  let current = null;

  function normalizeRegistry(list) {
    return { version: 1, supers: Array.isArray(list) ? list : [] };
  }

  async function loadRegistry(force) {
    const at = Number(localStorage.getItem(LS.registryAt) || 0);
    if (!force && registryCache && registryCache.supers && registryCache.supers.length && Date.now() - at < 60000) {
      return registryCache;
    }
    if (!force) {
      try {
        const raw = localStorage.getItem(LS.registry);
        if (raw) {
          const cached = normalizeRegistry(JSON.parse(raw));
          if (cached.supers.length) registryCache = cached;
        }
      } catch (e) {}
    }
    try {
      const list = await window.ZumaGlobal.supersList();
      registryCache = normalizeRegistry(list);
      try {
        localStorage.setItem(LS.registry, JSON.stringify(registryCache));
        localStorage.setItem(LS.registryAt, String(Date.now()));
      } catch (e) {}
      return registryCache;
    } catch (e) {
      if (registryCache && registryCache.supers && registryCache.supers.length) return registryCache;
      throw new Error('No pudimos cargar la lista de súpers. Revisá la conexión.');
    }
  }

  function cachedRegistry() {
    try {
      const raw = localStorage.getItem(LS.registry);
      return raw ? normalizeRegistry(JSON.parse(raw)) : null;
    } catch (e) { return null; }
  }

  function storedTenantId() {
    try { return localStorage.getItem(LS.tenant) || ''; } catch (e) { return ''; }
  }

  function tenantIdFromUrl() {
    try { return new URLSearchParams(location.search).get('super') || ''; } catch (e) { return ''; }
  }

  function defaultTenantId() {
    return tenantIdFromUrl() || storedTenantId() || DEFAULT_SUPER_ID;
  }

  function setTenantId(id) {
    try { localStorage.setItem(LS.tenant, id || ''); } catch (e) {}
  }

  function getById(reg, id) {
    return (reg.supers || []).find(s => String(s.id).toUpperCase() === String(id).toUpperCase()) || null;
  }

  function assertActive(tenant) {
    if (!tenant) throw new Error('No encontramos ese súper.');
    if (String(tenant.estado || 'activo').toLowerCase() !== 'activo') {
      throw new Error('El súper está suspendido. Contactá a Zuma.');
    }
    if (!tenant.supabaseUrl || !tenant.supabaseAnonKey) {
      throw new Error('El súper no tiene Supabase configurado.');
    }
  }

  async function resolve(id) {
    const reg = await loadRegistry(false);
    let tenant = getById(reg, id);
    if (!tenant && window.ZumaGlobal) {
      tenant = await window.ZumaGlobal.superGet(id);
    }
    assertActive(tenant);
    return tenant;
  }

  function initClient(tenant) {
    if (client && current && current.id === tenant.id) return client;
    if (!window.supabase || !window.supabase.createClient) {
      throw new Error('No cargó el cliente de Supabase. Revisá la conexión.');
    }
    client = window.supabase.createClient(tenant.supabaseUrl, tenant.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    current = tenant;
    return client;
  }

  async function connect(id) {
    const tenant = await resolve(id);
    setTenantId(tenant.id);
    initClient(tenant);
    return tenant;
  }

  async function rpc(name, params) {
    if (!client) throw new Error('La base del súper no está conectada.');
    const { data, error } = await client.rpc(name, params || {});
    if (error) {
      const err = new Error(error.message || error.details || 'Error de Supabase');
      err.code = error.code;
      err.details = error.details;
      throw err;
    }
    return data;
  }

  async function docGet(key, token) {
    return rpc('zuma_doc_get', { p_key: key, p_token: token || null });
  }
  async function docSet(key, data, token) {
    return rpc('zuma_doc_set', { p_key: key, p_data: data, p_token: token });
  }
  async function docAppend(key, item, token) {
    return rpc('zuma_doc_append', { p_key: key, p_item: item, p_token: token });
  }

  window.ZumaTenant = {
    LS,
    DEFAULT_SUPER_ID,
    loadRegistry,
    cachedRegistry,
    getById,
    resolve,
    connect,
    initClient,
    rpc,
    docGet,
    docSet,
    docAppend,
    setTenantId,
    storedTenantId,
    tenantIdFromUrl,
    defaultTenantId,
    current: () => current,
    client: () => client,
  };
})();
