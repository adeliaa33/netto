/**
 * NETTO POS — Supabase Client Bootstrapper
 * Membaca konfigurasi dari window.ENV (js/config.local.js).
 * Jika config.local.js belum diisi atau SDK belum termuat, fallback otomatis ke localStorage.
 */
(function (root) {
  "use strict";

  const env = root.ENV || {};
  const rawUrl = String(env.SUPABASE_URL || "").trim();
  const anonKey = String(env.SUPABASE_ANON_KEY || "").trim();

  // Normalisasi root project URL jika user mengisi endpoint /rest/v1/
  const projectUrl = rawUrl.replace(/\/rest\/v1\/?$/i, "");
  const isConfigured = Boolean(projectUrl && anonKey);

  let client = null;
  if (isConfigured && root.supabase && typeof root.supabase.createClient === "function") {
    try {
      client = root.supabase.createClient(projectUrl, anonKey);
    } catch (err) {
      console.warn("Gagal menginisialisasi Supabase client, menggunakan fallback localStorage:", err);
      client = null;
    }
  } else if (!isConfigured) {
    console.info("NETTO POS: window.ENV Supabase belum diisi — menggunakan fallback localStorage.");
  }

  root.supabaseClient = client;
  root.NettoSupabase = {
    url: projectUrl,
    restUrl: rawUrl,
    anonKeyConfigured: Boolean(anonKey),
    client,
    mode: client ? "supabase" : "localStorage",
    isReady: function () {
      return Boolean(client);
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
