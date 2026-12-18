/**
 * NETTO POS — Aplikasi Utama (Terhubung ke Supabase via window.supabaseClient)
 * localStorage hanya digunakan untuk menyimpan sesi login aktif (`netto_session`).
 * Seluruh rumus bisnis resmi memanggil window.NettoCalculator (js/calculator.js).
 */
(function () {
  "use strict";

  const C = window.NettoCalculator;
  const SESSION_KEY = "netto_session";

  // ===========================================================================
  // 1. SESSION (localStorage) & RUNTIME CACHE DARI SUPABASE
  // ===========================================================================
  const runtime = {
    user: null, // { id, business_id, name, email, role }
    business: null, // { id, business_code, name, address, phone }
    employees: [],
    ingredients: [],
    products: [],
    transactions: [],
    activities: [],
    notifications: [],
    recipeHistory: [],
  };

  function getDb() {
    if (!window.supabaseClient) {
      throw new Error("Koneksi Supabase belum siap. Periksa js/config.local.js dan koneksi internet Anda.");
    }
    return window.supabaseClient;
  }

  function normalizeRole(role) {
    const r = String(role || "").trim().toLowerCase();
    if (r === "pemilik" || r === "owner") return "owner";
    if (r === "kasir" || r === "cashier") return "cashier";
    if (r === "keuangan" || r === "finance") return "finance";
    return r || "owner";
  }

  function getRoleDisplayLabel(role) {
    const norm = normalizeRole(role);
    if (norm === "owner") return "Pemilik";
    if (norm === "cashier") return "Kasir";
    if (norm === "finance") return "Keuangan";
    return role;
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.user || !parsed.business) return null;
      return parsed;
    } catch (err) {
      console.warn("Gagal membaca netto_session:", err);
      return null;
    }
  }

  function saveSession(user, business) {
    runtime.user = user ? { ...user, role: normalizeRole(user.role) } : null;
    runtime.business = business || null;
    try {
      if (runtime.user && runtime.business) {
        localStorage.setItem(SESSION_KEY, JSON.stringify({ user: runtime.user, business: runtime.business }));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch (err) {
      console.error("Gagal menyimpan netto_session:", err);
    }
  }

  function clearRuntimeData() {
    runtime.employees = [];
    runtime.ingredients = [];
    runtime.products = [];
    runtime.transactions = [];
    runtime.activities = [];
    runtime.notifications = [];
    runtime.recipeHistory = [];
  }

  function getCurrentUser() {
    return runtime.user;
  }

  function getCurrentBusiness() {
    return runtime.business;
  }

  function getBizIngredients() {
    return runtime.ingredients;
  }

  function getBizProducts() {
    return runtime.products;
  }

  function getBizTransactions() {
    return runtime.transactions;
  }

  function getPaidBizTransactions() {
    return C.summarizePaidTransactions(runtime.transactions).paidTransactions;
  }

  function getBizEmployees() {
    return runtime.employees;
  }

  function generateBusinessCode() {
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `NTO-${rand}`;
  }

  // ===========================================================================
  // 2. FORMATTER & RUNTIME UI STATE
  // ===========================================================================
  function formatRp(num) {
    const n = Math.round(Number(num) || 0);
    return (n < 0 ? "-Rp " : "Rp ") + Math.abs(n).toLocaleString("id-ID");
  }

  function formatRpCompact(num) {
    const n = Math.round(Number(num) || 0);
    return (n < 0 ? "-Rp" : "Rp") + Math.abs(n).toLocaleString("id-ID");
  }

  function formatRpDecimal(num) {
    const n = Number(num) || 0;
    return "Rp" + n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function parseIdNumber(val) {
    const digits = String(val ?? "").replace(/[^\d]/g, "");
    return digits ? parseInt(digits, 10) : 0;
  }

  function formatIdInput(el) {
    if (!el) return;
    const rawDigits = String(el.value || "").replace(/[^\d]/g, "");
    el.value = rawDigits ? Number(rawDigits).toLocaleString("id-ID") : "";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let authMode = "masuk";
  let activeIngCategory = "Semua";
  let activeProdCategory = "Semua";
  let activeKasirCategory = "Semua";
  let editingIngredientId = null;
  let editingProductId = null;
  let activeRecipeProductId = null;
  let formBomItems = [];
  let cart = [];
  let kasirPayment = "QRIS";
  let lastCompletedTransaction = null;
  let dashChartInstance = null;
  let lapChartInstance = null;
  let realtimeChannel = null;
  let realtimeRefreshTimer = null;
  let lastSyncTimestamp = 0;

  function unsubscribeRealtimeBusinessSync() {
    if (realtimeRefreshTimer) {
      clearTimeout(realtimeRefreshTimer);
      realtimeRefreshTimer = null;
    }
    if (realtimeChannel && window.supabaseClient?.removeChannel) {
      try {
        window.supabaseClient.removeChannel(realtimeChannel);
      } catch (e) {
        console.warn("Gagal melepas channel realtime:", e);
      }
      realtimeChannel = null;
    }
  }

  function scheduleRealtimeRefresh() {
    if (realtimeRefreshTimer) clearTimeout(realtimeRefreshTimer);
    realtimeRefreshTimer = setTimeout(async () => {
      if (!getCurrentUser() || !getCurrentBusiness()) return;
      await syncBusinessDataFromSupabase();
      if (typeof renderAll === "function") renderAll();
      if (typeof renderActiveTablesPanel === "function") renderActiveTablesPanel();
    }, 350);
  }

  function subscribeRealtimeBusinessSync(businessId) {
    if (!businessId || !window.supabaseClient?.channel) return;
    unsubscribeRealtimeBusinessSync();
    const filter = `business_id=eq.${businessId}`;
    const ch = window.supabaseClient
      .channel(`netto-sync-${businessId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ingredients", filter }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "products", filter }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "product_recipes", filter }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales", filter }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "sale_items", filter }, scheduleRealtimeRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "recipe_versions", filter }, scheduleRealtimeRefresh)
      .subscribe();
    realtimeChannel = ch;
  }

  // ===========================================================================
  // 3. SINKRONISASI DATA DARI SUPABASE PER business_id
  // ===========================================================================
  async function syncBusinessDataFromSupabase() {
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz) return;

    try {
      const db = getDb();
      const role = normalizeRole(user.role);

      // 1. Muat peta profil toko (nama kasir akurat lintas akun) & daftar karyawan (jika owner)
      const { data: profList, error: profListErr } = await db
        .from("profiles")
        .select("id, business_id, name, email, role, is_active, created_at")
        .eq("business_id", biz.id)
        .order("created_at", { ascending: false });
      if (profListErr) throw profListErr;
      const profileNameMap = new Map((profList || []).map((p) => [p.id, p.name]));
      if (role === "owner") {
        runtime.employees = (profList || [])
          .filter((e) => normalizeRole(e.role) !== "owner")
          .map((e) => ({ ...e, role: normalizeRole(e.role) }));
      } else {
        runtime.employees = [];
      }

      // 2. Muat bahan baku (semua role butuh stok aktual untuk alarm & pemotongan stok;
      //    role kasir hanya menerima kuantitas/satuan, harga dinolkan demi RBAC)
      const { data: ingData, error: ingErr } = await db
        .from("ingredients")
        .select("*")
        .eq("business_id", biz.id)
        .order("created_at", { ascending: false });
      if (ingErr) throw ingErr;
      runtime.ingredients = (ingData || []).map((row) => {
        const stockQty = Number(row.stock_qty) || 0;
        const conv = Number(row.conversion_factor) || 1;
        return {
          id: row.id,
          businessId: row.business_id,
          name: row.name,
          category: "Bahan Baku",
          purchasePrice: role === "cashier" ? 0 : Number(row.purchase_price) || 0,
          purchaseQty: stockQty,
          purchaseUnit: row.purchase_unit || "gram",
          conversionFactor: conv,
          baseQty: stockQty * conv,
          baseUnit: row.usage_unit || "gram",
          yieldPercent: Number(row.yield_percent) || 100,
          netUnitCost: role === "cashier" ? 0 : Number(row.net_unit_cost) || 0,
          updatedAt: row.created_at ? new Date(row.created_at).toLocaleDateString("id-ID") : "-",
        };
      });

      // 3. Muat produk & resep BOM
      const { data: prodData, error: prodErr } = await db
        .from("products")
        .select("*")
        .eq("business_id", biz.id)
        .order("created_at", { ascending: false });
      if (prodErr) throw prodErr;

      const { data: recData, error: recErr } = await db
        .from("product_recipes")
        .select("*")
        .eq("business_id", biz.id);
      if (recErr) throw recErr;
      const recipes = recData || [];

      if (role !== "cashier") {
        try {
          const { data: verData, error: verErr } = await db
            .from("recipe_versions")
            .select("*")
            .eq("business_id", biz.id)
            .order("version_number", { ascending: false });
          if (!verErr && verData) {
            runtime.recipeHistory = verData;
          }
        } catch (e) {
          console.warn("Tabel recipe_versions belum tersedia:", e?.message || e);
        }
      } else {
        runtime.recipeHistory = [];
      }

      const ingMap = new Map(runtime.ingredients.map((i) => [i.id, i]));
      runtime.products = (prodData || []).map((p, idx) => {
        const bom = recipes
          .filter((r) => r.product_id === p.id)
          .map((r) => {
            const ing = ingMap.get(r.ingredient_id);
            return {
              ingredientId: r.ingredient_id,
              name: ing ? ing.name : "Bahan",
              dosageQty: Number(r.qty_used) || 0,
              unit: ing ? ing.baseUnit : "gram",
              netUnitCost: role === "cashier" ? 0 : ing ? ing.netUnitCost : 0,
            };
          });
        const overheadCost = Number(p.overhead_cost) || 0;
        const batchYield = Math.max(1, Number(p.batch_yield) || 1);
        const computedHpp = bom.length
          ? C.calculateRecipeHpp({ items: bom, overheadCost, batchYield }).hppPerPortionRounded
          : Number(p.total_hpp) || 0;
        return {
          id: p.id,
          businessId: p.business_id,
          sku: `PRD-${String(idx + 1).padStart(3, "0")}`,
          name: p.name,
          category: p.category || "Coffee",
          photoUrl:
            p.image_url ||
            "https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=300&q=80",
          batchYield,
          packagingCost: 0,
          overheadCost,
          overheadType: "per_portion",
          activeRecipeVersion: Number(p.active_recipe_version) || 1,
          offlinePrice: Number(p.offline_price) || 0,
          onlineCommissionPercent: Number(p.platform_fee_percent) || 25,
          bom,
          hppPerPortion: role === "cashier" ? 0 : computedHpp,
          isActive: p.is_active !== false,
        };
      });

      // 4. Muat transaksi (sales & sale_items)
      const { data: salesData, error: salesErr } = await db
        .from("sales")
        .select("*")
        .eq("business_id", biz.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (salesErr) throw salesErr;

      const { data: itemsData, error: itemsErr } = await db
        .from("sale_items")
        .select("*")
        .eq("business_id", biz.id);
      if (itemsErr) throw itemsErr;

      const itemsBySale = new Map();
      (itemsData || []).forEach((it) => {
        if (!itemsBySale.has(it.sale_id)) itemsBySale.set(it.sale_id, []);
        itemsBySale.get(it.sale_id).push({
          productId: it.product_id,
          name: it.product_name,
          qty: Number(it.qty) || 0,
          unitPrice: Number(it.unit_price) || 0,
          unitHpp: role === "cashier" ? 0 : Number(it.locked_unit_hpp) || 0,
          subtotalPrice: Number(it.subtotal_revenue) || 0,
          subtotalHpp: role === "cashier" ? 0 : (Number(it.locked_unit_hpp) || 0) * (Number(it.qty) || 0),
        });
      });

      const salesMeta = getSalesMetaMap(biz.id);
      runtime.transactions = (salesData || []).map((s) => {
        const totalRev = Number(s.total_revenue) || 0;
        const m = salesMeta[s.id] || {};
        const useMetaFirst = Boolean(m._fallback);
        const items = itemsBySale.get(s.id) || [];
        const itemsSum = items.reduce((acc, it) => acc + (Number(it.subtotalPrice) || 0), 0);
        const subtotal = m.subtotal !== undefined ? Number(m.subtotal) : itemsSum > 0 ? itemsSum : totalRev;
        const discount = Number(m.discount) || 0;
        const pbjtAmount = m.pbjt_amount !== undefined ? Number(m.pbjt_amount) : Math.max(0, totalRev - (subtotal - discount));
        const pbjtRate =
          m.pbjt_rate !== undefined
            ? Number(m.pbjt_rate)
            : subtotal > 0 && pbjtAmount > 0
              ? Math.round((pbjtAmount / Math.max(1, subtotal - discount)) * 100)
              : 0;
        return {
          id: s.id,
          businessId: s.business_id,
          invoiceNo: s.invoice_number,
          cashierId: s.cashier_id,
          cashierName: profileNameMap.get(s.cashier_id) || m.cashier_name || user.name,
          channel: s.channel || "offline",
          tableNumber: (useMetaFirst ? m.table_number : s.table_number) || m.table_number || s.table_number || "Takeaway",
          paymentStatus: (useMetaFirst ? m.payment_status : s.payment_status) || m.payment_status || s.payment_status || "paid",
          orderStatus: (useMetaFirst ? m.order_status : s.order_status) || m.order_status || s.order_status || "served",
          paymentMethod: s.payment_method || "QRIS",
          paymentRef: s.payment_ref || m.payment_ref || "",
          senderBank: m.sender_bank || "",
          items,
          subtotal,
          discount,
          pbjtRate,
          pbjtAmount,
          grandTotal: totalRev,
          totalHpp: role === "cashier" ? 0 : Number(s.total_hpp) || 0,
          profit: role === "cashier" ? 0 : Number(s.net_profit) || 0,
          cashReceived: Number(s.cash_received) || totalRev,
          cashChange: Number(s.change_amount) || 0,
          note: s.note ?? m.note ?? "",
          createdAt: s.created_at,
        };
      });

      // Bangun aktivitas terbaru dari transaksi lunas (paid) saja
      runtime.activities = getPaidBizTransactions()
        .slice(0, 10)
        .map((t) => ({
          title: `Transaksi ${t.invoiceNo} (${t.tableNumber})`,
          detail: `${formatRpCompact(t.grandTotal)} (${t.paymentMethod})`,
          time: new Date(t.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
          tone: "amber",
        }));

      lastSyncTimestamp = Date.now();
      syncAlertsNotifications();
    } catch (err) {
      console.error("Gagal menyinkronkan data dari Supabase:", err);
      alert(`Gagal memuat data dari Supabase: ${err.message || err}`);
    }
  }

  // ===========================================================================
  // 4. ROLE-BASED ACCESS CONTROL (RBAC) & NAVIGATION
  // ===========================================================================
  const ROLE_ALLOWED_VIEWS = {
    owner: [
      "view-dashboard",
      "view-dashboard-kasir",
      "view-bahan",
      "view-tambah-bahan",
      "view-produk",
      "view-tambah-produk",
      "view-resep",
      "view-riwayat-resep",
      "view-konfirmasi-resep",
      "view-kasir",
      "view-laporan",
      "view-profil",
    ],
    finance: [
      "view-dashboard",
      "view-bahan",
      "view-tambah-bahan",
      "view-produk",
      "view-tambah-produk",
      "view-resep",
      "view-riwayat-resep",
      "view-konfirmasi-resep",
      "view-laporan",
      "view-profil",
    ],
    cashier: ["view-dashboard", "view-dashboard-kasir", "view-produk", "view-kasir", "view-profil"],
  };

  function getDefaultViewForRole() {
    return "view-dashboard";
  }

  function isViewAllowed(role, viewId) {
    if (viewId === "view-login") return true;
    const allowed = ROLE_ALLOWED_VIEWS[normalizeRole(role)] || [];
    return allowed.includes(viewId);
  }

  function applyRolePermissions() {
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    const role = user ? normalizeRole(user.role) : null;
    const isOwner = role === "owner";
    const isCashier = role === "cashier";

    document.querySelectorAll("#sidebarNavOwner .sidebar-link").forEach((btn) => {
      const target = btn.getAttribute("data-nav");
      btn.classList.toggle("hidden", Boolean(role && !isViewAllowed(role, target)));
    });

    const bNavOwner = document.getElementById("bottomNavOwner");
    const bNavKasir = document.getElementById("bottomNavKasir");
    if (isCashier) {
      if (bNavOwner) bNavOwner.classList.add("hidden");
      if (bNavKasir) bNavKasir.classList.remove("hidden");
    } else {
      if (bNavKasir) bNavKasir.classList.add("hidden");
      if (bNavOwner) {
        bNavOwner.classList.remove("hidden");
        bNavOwner.querySelectorAll("[data-bnav]").forEach((btn) => {
          const target = btn.getAttribute("data-bnav");
          btn.classList.toggle("hidden", role ? !isViewAllowed(role, target) : false);
        });
      }
    }

    const dashRevCard = document.querySelector("#view-dashboard .netto-kpi-card");
    const dashBanner = document.querySelector("#view-dashboard .netto-banner-amber");
    const dashIngCard = document.getElementById("dashIngredientsList")?.closest(".netto-card");
    const dashActLink = document.getElementById("dashActivityList")?.previousElementSibling?.querySelector("button");
    if (dashRevCard) dashRevCard.classList.remove("hidden");
    if (dashBanner) dashBanner.classList.toggle("hidden", isCashier);
    if (dashIngCard) dashIngCard.classList.toggle("hidden", isCashier);
    if (dashActLink) dashActLink.classList.toggle("hidden", isCashier);

    const prodAvgBox = document.getElementById("prodAvgMargin")?.closest(".rounded-xl");
    const prodBtnAdd = document.querySelector('#view-produk button[onclick="openAddProductForm()"]');
    const prodSummaryGrid = document.getElementById("prodBomSummaryCount")?.closest(".grid");
    if (prodAvgBox) prodAvgBox.classList.toggle("hidden", isCashier);
    if (prodBtnAdd) prodBtnAdd.classList.toggle("hidden", isCashier);
    if (prodSummaryGrid) prodSummaryGrid.classList.toggle("hidden", isCashier);

    const teamCard = document.getElementById("teamManagementCard");
    const qrisCard = document.getElementById("ownerQrisCard");
    const bankCard = document.getElementById("ownerBankCard");
    const editBtn = document.getElementById("btnToggleEditProfil");
    const roNotice = document.getElementById("profEmployeeReadOnlyNotice");
    if (teamCard) teamCard.classList.toggle("hidden", !isOwner);
    if (qrisCard) qrisCard.classList.toggle("hidden", !isOwner);
    if (bankCard) bankCard.classList.toggle("hidden", !isOwner);
    if (editBtn) editBtn.classList.toggle("hidden", !isOwner);
    if (roNotice) roNotice.classList.toggle("hidden", isOwner);

    const bizName = biz ? biz.name : "Outlet Belum Terdaftar";
    const userName = user ? user.name : "Pengguna";
    const userEmail = user ? user.email : "-";
    const roleLabel = user ? getRoleDisplayLabel(role) : "Tamu";

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt("sidebarBusinessName", bizName);
    setTxt("desktopBusinessName", bizName);
    setTxt("desktopUserName", userName);
    setTxt("desktopUserRole", roleLabel);
    setTxt("dropdownUserName", userName);
    setTxt("dropdownUserRole", roleLabel.toUpperCase());
    setTxt("dropdownUserEmail", userEmail);

    const kasirSub = document.getElementById("dashKasirBizSub");
    if (kasirSub) kasirSub.textContent = `${bizName}, tampilan operasional (${userName})`;
  }

  function setViewportMode(mode) {
    const isMobile = mode === "mobile";
    document.body.classList.toggle("preview-mobile-frame", isMobile);
    if (isMobile) closeDesktopDrawer();
    const btnDesk = document.getElementById("btnModeDesktop");
    const btnMob = document.getElementById("btnModeMobile");
    if (btnDesk && btnMob) {
      btnDesk.className = !isMobile
        ? "px-3 py-1.5 rounded-full bg-[#142B50] text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-sm netto-transition"
        : "px-3 py-1.5 rounded-full text-[#64748B] hover:text-[#142B50] text-[11px] font-semibold inline-flex items-center gap-1.5 netto-transition";
      btnMob.className = isMobile
        ? "px-3 py-1.5 rounded-full bg-[#F0A522] text-[#142B50] text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-sm netto-transition"
        : "px-3 py-1.5 rounded-full text-[#64748B] hover:text-[#142B50] text-[11px] font-semibold inline-flex items-center gap-1.5 netto-transition";
    }
    if (window.lucide) window.lucide.createIcons();
    updateAllSlidingPills();
  }

  function updateSlidingPill(navEl) {
    if (!navEl || navEl.classList.contains("hidden")) return;
    const pill = navEl.querySelector(".netto-sliding-pill");
    const activeBtn = navEl.querySelector(".netto-nav-item.active:not(.hidden)");
    if (!pill) return;
    if (!activeBtn) {
      pill.style.opacity = "0";
      return;
    }
    requestAnimationFrame(() => {
      if (activeBtn.offsetWidth > 0) {
        pill.style.width = `${activeBtn.offsetWidth}px`;
        pill.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
        pill.style.opacity = "1";
      }
    });
  }

  function updateAllSlidingPills() {
    updateSlidingPill(document.getElementById("bottomNavOwner"));
    updateSlidingPill(document.getElementById("bottomNavKasir"));
  }

  function toggleDesktopDrawer(forceState) {
    const isDesktop = window.innerWidth >= 1024 && !document.body.classList.contains("preview-mobile-frame");
    if (isDesktop) {
      const nextCollapsed =
        typeof forceState === "boolean" ? !forceState : !document.body.classList.contains("sidebar-collapsed");
      document.body.classList.toggle("sidebar-collapsed", nextCollapsed);
      const icon = document.getElementById("sidebarCollapseIcon");
      if (icon) icon.setAttribute("data-lucide", nextCollapsed ? "panel-left-open" : "panel-left-close");
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    const drawer = document.getElementById("desktopSidebar");
    const backdrop = document.getElementById("desktopDrawerBackdrop");
    if (!drawer) return;
    const isOpen = typeof forceState === "boolean" ? forceState : !drawer.classList.contains("is-open");
    drawer.classList.toggle("is-open", isOpen);
    if (backdrop) backdrop.classList.toggle("hidden", !isOpen);
    if (window.lucide) window.lucide.createIcons();
  }

  function closeDesktopDrawer() {
    const isDesktop = window.innerWidth >= 1024 && !document.body.classList.contains("preview-mobile-frame");
    if (isDesktop) return;
    const drawer = document.getElementById("desktopSidebar");
    const backdrop = document.getElementById("desktopDrawerBackdrop");
    if (drawer) drawer.classList.remove("is-open");
    if (backdrop) backdrop.classList.add("hidden");
  }

  const PAGE_TITLES = {
    "view-login": "Masuk / Daftar",
    "view-dashboard": "Dashboard",
    "view-dashboard-kasir": "Dashboard Kasir",
    "view-bahan": "Bahan Baku",
    "view-tambah-bahan": "Tambah Bahan Baku",
    "view-produk": "Produk & Resep (BOM)",
    "view-tambah-produk": "Tambah Produk & Kalkulator HPP",
    "view-resep": "Detail Resep (BOM)",
    "view-riwayat-resep": "Riwayat Resep",
    "view-konfirmasi-resep": "Konfirmasi Perubahan Resep",
    "view-kasir": "POS / Kasir",
    "view-laporan": "Laporan Usaha",
    "view-profil": "Profil & Akun",
  };

  function navigateTo(viewId) {
    closeDesktopDrawer();
    const user = getCurrentUser();
    if (!user && viewId !== "view-login") {
      viewId = "view-login";
    } else if (user && viewId !== "view-login" && !isViewAllowed(user.role, viewId)) {
      alert(`Akses dibatasi: Role ${getRoleDisplayLabel(user.role)} tidak memiliki izin membuka halaman ini.`);
      viewId = getDefaultViewForRole(user.role);
    }

    document.querySelectorAll(".view-section").forEach((el) => el.classList.remove("active"));
    const target = document.getElementById(viewId);
    if (target) target.classList.add("active");

    const shell = document.getElementById("appShell");
    const isLogin = viewId === "view-login";
    if (shell) shell.classList.toggle("has-sidebar", !isLogin);

    const bNavOwner = document.getElementById("bottomNavOwner");
    const bNavKasir = document.getElementById("bottomNavKasir");
    if (isLogin) {
      bNavOwner?.classList.add("hidden");
      bNavKasir?.classList.add("hidden");
    } else {
      applyRolePermissions();
    }

    const titleEl = document.getElementById("desktopPageTitle");
    if (titleEl) titleEl.textContent = PAGE_TITLES[viewId] || "NETTO POS";

    document.querySelectorAll(".sidebar-link").forEach((link) => {
      const nav = link.getAttribute("data-nav");
      const active =
        nav === viewId ||
        (nav === "view-bahan" && viewId === "view-tambah-bahan") ||
        (nav === "view-produk" &&
          ["view-tambah-produk", "view-resep", "view-riwayat-resep", "view-konfirmasi-resep"].includes(viewId));
      if (active) {
        link.classList.add("bg-white/15", "text-white", "font-semibold");
        link.classList.remove("text-white/75", "font-medium");
      } else {
        link.classList.remove("bg-white/15", "text-white", "font-semibold");
        link.classList.add("text-white/75", "font-medium");
      }
    });

    document.querySelectorAll("#bottomNavOwner [data-bnav], #bottomNavKasir [data-bnav]").forEach((btn) => {
      const nav = btn.getAttribute("data-bnav");
      const active =
        nav === viewId ||
        (nav === "view-bahan" && viewId === "view-tambah-bahan") ||
        (nav === "view-produk" &&
          ["view-tambah-produk", "view-resep", "view-riwayat-resep", "view-konfirmasi-resep"].includes(viewId));
      btn.classList.toggle("active", active);
    });
    updateAllSlidingPills();

    if (viewId !== "view-login" && user && getCurrentBusiness()) {
      const now = Date.now();
      if (now - lastSyncTimestamp > 2500) {
        syncBusinessDataFromSupabase().then(() => {
          if (typeof renderAll === "function") renderAll();
          if (viewId === "view-kasir" && typeof renderActiveTablesPanel === "function") renderActiveTablesPanel();
        });
      }
    }

    if (viewId === "view-dashboard") renderDashboard();
    if (viewId === "view-dashboard-kasir") renderKasirDashboard();
    if (viewId === "view-bahan") renderIngredientsList();
    if (viewId === "view-tambah-produk") populateBomIngredientSelect();
    if (viewId === "view-produk") renderProductsList();
    if (viewId === "view-kasir") {
      renderKasirCatalog();
      renderCart();
      renderKasirHistory();
      renderActiveTablesAndKitchen();
    }
    if (viewId === "view-laporan") updateLaporanFilters();
    if (viewId === "view-riwayat-resep") renderRecipeHistoryView();
    if (viewId === "view-profil") renderProfilPage();

    window.scrollTo({ top: 0, behavior: "smooth" });
    if (window.lucide) window.lucide.createIcons();
  }

  // ===========================================================================
  // 5. AUTH: DAFTAR PEMILIK & MASUK MULTI-ROLE (SUPABASE businesses & profiles)
  // ===========================================================================
  function toggleAuthTab(tab) {
    authMode = tab;
    const btnMasuk = document.getElementById("tabMasuk");
    const btnDaftar = document.getElementById("tabDaftar");
    const regFields = document.getElementById("registerFields");
    const regConfirm = document.getElementById("registerConfirmField");
    const submitLabel = document.getElementById("authSubmitLabel");
    const errBox = document.getElementById("authFormError");
    if (errBox) errBox.classList.add("hidden");

    if (tab === "daftar") {
      btnDaftar.className = "py-2 rounded-lg text-xs font-bold bg-[#142B50] text-white shadow-sm netto-transition";
      btnMasuk.className = "py-2 rounded-lg text-xs font-semibold text-[#64748B] hover:text-[#142B50] netto-transition";
      regFields?.classList.remove("hidden");
      regConfirm?.classList.remove("hidden");
      if (submitLabel) submitLabel.textContent = "Daftar Pemilik Usaha";
    } else {
      btnMasuk.className = "py-2 rounded-lg text-xs font-bold bg-[#142B50] text-white shadow-sm netto-transition";
      btnDaftar.className = "py-2 rounded-lg text-xs font-semibold text-[#64748B] hover:text-[#142B50] netto-transition";
      regFields?.classList.add("hidden");
      regConfirm?.classList.add("hidden");
      if (submitLabel) submitLabel.textContent = "Masuk ke NETTO";
    }
  }

  function togglePasswordVisibility() {
    const input = document.getElementById("loginPassword");
    const icon = document.getElementById("eyeIcon");
    if (!input) return;
    if (input.type === "password") {
      input.type = "text";
      if (icon) icon.setAttribute("data-lucide", "eye-off");
    } else {
      input.type = "password";
      if (icon) icon.setAttribute("data-lucide", "eye");
    }
    if (window.lucide) window.lucide.createIcons();
  }

  function showAuthError(msg) {
    document.getElementById("authFormSuccess")?.classList.add("hidden");
    const errBox = document.getElementById("authFormError");
    const errText = document.getElementById("authFormErrorText");
    if (errText) errText.textContent = msg;
    if (errBox) errBox.classList.remove("hidden");
  }

  function showAuthSuccess(msg) {
    document.getElementById("authFormError")?.classList.add("hidden");
    const okBox = document.getElementById("authFormSuccess");
    const okText = document.getElementById("authFormSuccessText");
    if (okText) okText.textContent = msg;
    if (okBox) okBox.classList.remove("hidden");
  }

  async function requestPasswordReset() {
    const email = (document.getElementById("loginEmail")?.value || "").trim().toLowerCase();
    if (!email) {
      showAuthError("Masukkan alamat email Anda terlebih dahulu sebelum meminta link pemulihan password.");
      document.getElementById("loginEmail")?.focus();
      return;
    }

    const linkBtn = document.getElementById("btnForgotPassword");
    const origText = linkBtn ? linkBtn.textContent : "Lupa password?";
    if (linkBtn) linkBtn.textContent = "Mengirim...";

    try {
      const db = getDb();
      const { error } = await db.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      if (error) throw error;
      showAuthSuccess(`Link pemulihan password telah dikirim ke ${email}. Silakan periksa kotak masuk atau folder spam Anda.`);
    } catch (err) {
      console.error("Reset password error:", err);
      showAuthError(err?.message || "Gagal mengirim link pemulihan password.");
    } finally {
      if (linkBtn) linkBtn.textContent = origText;
    }
  }

  function openChangePasswordModal(isRecovery = false) {
    document.getElementById("changePasswordForm")?.reset();
    document.getElementById("changePasswordError")?.classList.add("hidden");
    document.getElementById("changePasswordSuccess")?.classList.add("hidden");
    const titleEl = document.getElementById("changePwModalTitle");
    if (titleEl) {
      titleEl.textContent = isRecovery ? "Pulihkan Password Akun" : "Ubah Password Akun";
    }
    document.getElementById("modalChangePassword")?.classList.remove("hidden");
    if (window.lucide) window.lucide.createIcons();
  }

  function closeChangePasswordModal() {
    document.getElementById("modalChangePassword")?.classList.add("hidden");
  }

  function openDataSecurityModal() {
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    const codeEl = document.getElementById("secBusinessCode");
    const roleEl = document.getElementById("secUserRole");
    const cloudEl = document.getElementById("secCloudStatus");
    const statusBox = document.getElementById("dataSecurityStatus");
    if (codeEl) codeEl.textContent = biz?.business_code || biz?.businessCode || biz?.id || "-";
    if (roleEl) roleEl.textContent = user?.role || "-";
    if (cloudEl) {
      const connected = Boolean(window.supabaseClient);
      cloudEl.textContent = connected ? "Terhubung" : "Mode Lokal";
      cloudEl.className = connected ? "font-bold text-[#16A36A]" : "font-bold text-[#D97706]";
    }
    if (statusBox) statusBox.classList.add("hidden");
    document.getElementById("modalDataSecurity")?.classList.remove("hidden");
    if (window.lucide) window.lucide.createIcons();
  }

  function closeDataSecurityModal() {
    document.getElementById("modalDataSecurity")?.classList.add("hidden");
  }

  function exportBusinessBackupJson() {
    const biz = getCurrentBusiness();
    const user = getCurrentUser();
    const payload = {
      exportedAt: new Date().toISOString(),
      business: biz,
      exportedBy: user ? { name: user.name, email: user.email, role: user.role } : null,
      ingredients: getBizIngredients(),
      products: getBizProducts(),
      transactions: getBizTransactions(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const code = (biz?.businessCode || "netto").toLowerCase();
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `netto-backup-${code}-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    const statusBox = document.getElementById("dataSecurityStatus");
    if (statusBox) {
      statusBox.textContent = `Backup data usaha (${payload.ingredients.length} bahan, ${payload.products.length} produk, ${payload.transactions.length} transaksi) berhasil diunduh.`;
      statusBox.classList.remove("hidden");
    }
  }

  function renderAll() {
    applyRolePermissions();
    renderDashboard();
    renderKasirDashboard();
    renderIngredientsList();
    renderProductsList();
    renderKasirCatalog();
    renderCart();
    renderKasirHistory();
    renderActiveTablesAndKitchen();
    updateLaporanFilters();
    renderNotifications();
  }

  async function resyncBusinessDataFromModal() {
    const statusBox = document.getElementById("dataSecurityStatus");
    try {
      await syncBusinessDataFromSupabase();
      renderAll();
      if (statusBox) {
        statusBox.textContent = "Data usaha berhasil disinkronkan ulang dari cloud.";
        statusBox.className =
          "rounded-xl bg-[#DCFCE7] border border-[#16A36A]/25 p-3 text-xs font-semibold text-[#166534]";
      }
    } catch (err) {
      console.error("Gagal menyinkronkan ulang data:", err);
      if (statusBox) {
        statusBox.textContent = "Gagal menyinkronkan ulang data: " + (err?.message || "Coba lagi.");
        statusBox.className =
          "rounded-xl bg-[#FEE2E2] border border-[#DC2626]/20 p-3 text-xs font-semibold text-[#DC2626]";
      }
    }
  }

  async function submitChangePassword(event) {
    event.preventDefault();
    const newPassword = document.getElementById("newPasswordInput")?.value || "";
    const confirmPassword = document.getElementById("confirmNewPasswordInput")?.value || "";
    const errBox = document.getElementById("changePasswordError");
    const errText = document.getElementById("changePasswordErrorText");
    const okBox = document.getElementById("changePasswordSuccess");
    const okText = document.getElementById("changePasswordSuccessText");

    if (errBox) errBox.classList.add("hidden");
    if (okBox) okBox.classList.add("hidden");

    if (newPassword.length < 6) {
      if (errText) errText.textContent = "Password baru minimal 6 karakter.";
      if (errBox) errBox.classList.remove("hidden");
      return;
    }
    if (newPassword !== confirmPassword) {
      if (errText) errText.textContent = "Konfirmasi password baru tidak cocok.";
      if (errBox) errBox.classList.remove("hidden");
      return;
    }

    const submitBtn = document.getElementById("btnSubmitChangePassword");
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
    }

    try {
      const db = getDb();
      const { data, error } = await db.auth.updateUser({ password: newPassword });
      if (error) throw error;

      // Sinkronkan ke tabel profiles jika user atau email aktif ditemukan
      const targetEmail = data?.user?.email || runtime.user?.email;
      if (targetEmail) {
        await db.from("profiles").update({ password: newPassword }).eq("email", targetEmail);
      }

      if (okText) okText.textContent = "Password berhasil diperbarui melalui Supabase Auth.";
      if (okBox) okBox.classList.remove("hidden");
      document.getElementById("changePasswordForm")?.reset();
      setTimeout(() => closeChangePasswordModal(), 1500);
    } catch (err) {
      console.error("Update password error:", err);
      if (errText) errText.textContent = err?.message || "Gagal memperbarui password.";
      if (errBox) errBox.classList.remove("hidden");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Simpan Password";
      }
    }
  }

  async function submitAuthForm(event) {
    event.preventDefault();
    const email = (document.getElementById("loginEmail")?.value || "").trim().toLowerCase();
    const password = document.getElementById("loginPassword")?.value || "";
    const errBox = document.getElementById("authFormError");
    const submitBtn = document.getElementById("authSubmitBtn");
    if (errBox) errBox.classList.add("hidden");

    if (!email || !password) {
      showAuthError("Email dan password wajib diisi.");
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const db = getDb();

      if (authMode === "daftar") {
        const ownerName = (document.getElementById("regOwnerName")?.value || "").trim();
        const bizName = (document.getElementById("regBusinessName")?.value || "").trim();
        const confirmPw = document.getElementById("regConfirmPassword")?.value || "";

        if (!ownerName || !bizName) {
          showAuthError("Nama Pemilik dan Nama Usaha wajib diisi.");
          return;
        }
        if (password.length < 6) {
          showAuthError("Password minimal 6 karakter.");
          return;
        }
        if (password !== confirmPw) {
          showAuthError("Konfirmasi password tidak cocok.");
          return;
        }

        const { data: existing, error: chkErr } = await db
          .from("profiles")
          .select("id")
          .eq("email", email)
          .limit(1);
        if (chkErr) throw chkErr;
        if (existing && existing.length > 0) {
          showAuthError("Email sudah terdaftar. Silakan masuk melalui tab Masuk.");
          return;
        }

        const bizCode = generateBusinessCode();
        const { data: newBiz, error: bizErr } = await db
          .from("businesses")
          .insert([{ business_code: bizCode, name: bizName, address: "Indonesia", phone: "-" }])
          .select()
          .single();
        if (bizErr) throw bizErr;

        const { data: newProfile, error: profErr } = await db
          .from("profiles")
          .insert([
            {
              business_id: newBiz.id,
              name: ownerName,
              email,
              password,
              role: "owner",
              is_active: true,
            },
          ])
          .select()
          .single();
        if (profErr) throw profErr;

        saveSession(newProfile, newBiz);
        document.getElementById("regOwnerName").value = "";
        document.getElementById("regBusinessName").value = "";
        document.getElementById("regConfirmPassword").value = "";
        toggleAuthTab("masuk");
        applyRolePermissions();
        await syncBusinessDataFromSupabase();
        subscribeRealtimeBusinessSync(newBiz.id);
        navigateTo("view-dashboard");
        return;
      }

      // Tab Masuk: cek email & password pada tabel profiles (is_active = true)
      const { data: profile, error: loginErr } = await db
        .from("profiles")
        .select("*")
        .eq("email", email)
        .eq("password", password)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();
      if (loginErr) throw loginErr;

      if (!profile) {
        showAuthError("Email atau password tidak sesuai, atau akun tidak aktif.");
        return;
      }

      const { data: biz, error: bizErr } = await db
        .from("businesses")
        .select("*")
        .eq("id", profile.business_id)
        .single();
      if (bizErr) throw bizErr;

      saveSession(profile, biz);
      applyRolePermissions();
      await syncBusinessDataFromSupabase();
      subscribeRealtimeBusinessSync(biz.id);
      navigateTo(getDefaultViewForRole(profile.role));
    } catch (err) {
      console.error("Auth error:", err);
      showAuthError(err.message || "Terjadi kendala saat menghubungi server Supabase.");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  function logoutUser() {
    unsubscribeRealtimeBusinessSync();
    saveSession(null, null);
    clearRuntimeData();
    cart = [];
    closeProfileDropdown();
    document.getElementById("logoutConfirmCard")?.classList.add("hidden");
    navigateTo("view-login");
  }

  // ===========================================================================
  // 6. PROFIL SAYA & MANAJEMEN TIM / KARYAWAN (SUPABASE profiles)
  // ===========================================================================
  async function renderProfilPage() {
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz) return;

    const isOwner = normalizeRole(user.role) === "owner";
    const avatarChar = (user.name || "U").charAt(0).toUpperCase();

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };

    setTxt("profilHeaderAvatar", avatarChar);
    setTxt("profilHeaderName", user.name);
    setTxt("profilHeaderEmail", user.email);
    setTxt("profilHeaderRole", getRoleDisplayLabel(user.role).toUpperCase());

    setTxt("profBusinessCode", biz.business_code || "-");
    setVal("profBizName", biz.name || "");
    setVal("profBizAddress", biz.address || "");
    setVal("profOwnerName", user.name || "");
    setVal("profAccountEmail", user.email || "");
    setVal("profPhone", biz.phone || "");

    const editBtn = document.getElementById("btnToggleEditProfil");
    const roNotice = document.getElementById("profEmployeeReadOnlyNotice");
    if (editBtn) editBtn.classList.toggle("hidden", !isOwner);
    if (roNotice) roNotice.classList.toggle("hidden", isOwner);
    toggleEditProfil(false);

    const qrisCard = document.getElementById("ownerQrisCard");
    if (qrisCard) {
      qrisCard.classList.toggle("hidden", !isOwner);
      if (isOwner) renderOwnerQrisSettings();
    }

    const bankCard = document.getElementById("ownerBankCard");
    if (bankCard) {
      bankCard.classList.toggle("hidden", !isOwner);
      if (isOwner) renderOwnerBankSettings();
    }

    const teamCard = document.getElementById("teamManagementCard");
    if (teamCard) {
      teamCard.classList.toggle("hidden", !isOwner);
      if (isOwner) {
        await refreshEmployeesFromSupabase();
        renderTeamMembers();
      }
    }
  }

  async function refreshEmployeesFromSupabase() {
    const biz = getCurrentBusiness();
    if (!biz) return;
    try {
      const db = getDb();
      const { data, error } = await db
        .from("profiles")
        .select("id, business_id, name, email, role, is_active, created_at")
        .eq("business_id", biz.id)
        .neq("role", "owner")
        .order("created_at", { ascending: false });
      if (error) throw error;
      runtime.employees = (data || []).map((e) => ({ ...e, role: normalizeRole(e.role) }));
    } catch (err) {
      console.error("Gagal memuat tim karyawan:", err);
    }
  }

  function toggleEditProfil(forceState) {
    const user = getCurrentUser();
    if (!user || normalizeRole(user.role) !== "owner") forceState = false;
    const inputs = document.querySelectorAll(".prof-editable");
    const actions = document.getElementById("profilSaveActions");
    const isCurrentlyReadOnly = inputs.length ? inputs[0].hasAttribute("readonly") : true;
    const enableEdit = typeof forceState === "boolean" ? forceState : isCurrentlyReadOnly;

    inputs.forEach((inp) => {
      if (enableEdit) {
        inp.removeAttribute("readonly");
        inp.classList.remove("bg-[#F8FAFC]");
        inp.classList.add("bg-white");
      } else {
        inp.setAttribute("readonly", "readonly");
        inp.classList.add("bg-[#F8FAFC]");
        inp.classList.remove("bg-white");
      }
    });
    if (actions) actions.classList.toggle("hidden", !enableEdit);
  }

  async function saveProfilChanges() {
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz || normalizeRole(user.role) !== "owner") return;

    const newBizName = (document.getElementById("profBizName")?.value || "").trim() || biz.name;
    const newBizAddr = (document.getElementById("profBizAddress")?.value || "").trim() || biz.address;
    const newPhone = (document.getElementById("profPhone")?.value || "").trim() || "-";
    const newOwnerName = (document.getElementById("profOwnerName")?.value || "").trim() || user.name;

    try {
      const db = getDb();
      const { error: bizErr } = await db
        .from("businesses")
        .update({ name: newBizName, address: newBizAddr, phone: newPhone })
        .eq("id", biz.id);
      if (bizErr) throw bizErr;

      const { error: profErr } = await db.from("profiles").update({ name: newOwnerName }).eq("id", user.id);
      if (profErr) throw profErr;

      saveSession({ ...user, name: newOwnerName }, { ...biz, name: newBizName, address: newBizAddr, phone: newPhone });
      toggleEditProfil(false);
      applyRolePermissions();
      await renderProfilPage();
      alert("Perubahan profil & informasi usaha berhasil disimpan ke Supabase.");
    } catch (err) {
      console.error("Gagal menyimpan profil:", err);
      alert(`Gagal menyimpan perubahan profil: ${err.message || err}`);
    }
  }

  function toggleAddEmployeeForm() {
    document.getElementById("addEmployeeForm")?.classList.toggle("hidden");
  }

  async function submitAddEmployee(event) {
    event.preventDefault();
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz || normalizeRole(user.role) !== "owner") return;

    const name = (document.getElementById("empName")?.value || "").trim();
    const email = (document.getElementById("empEmail")?.value || "").trim().toLowerCase();
    const password = document.getElementById("empPassword")?.value || "";
    const roleRaw = document.getElementById("empRole")?.value || "cashier";
    const empRole = normalizeRole(roleRaw) === "finance" ? "finance" : "cashier";

    if (!name || !email || password.length < 6) {
      alert("Nama, email valid, dan password minimal 6 karakter wajib diisi.");
      return;
    }

    try {
      const db = getDb();
      const { data: existing, error: chkErr } = await db
        .from("profiles")
        .select("id")
        .eq("email", email)
        .limit(1);
      if (chkErr) throw chkErr;
      if (existing && existing.length > 0) {
        alert("Email karyawan sudah terdaftar.");
        return;
      }

      const { error: insErr } = await db.from("profiles").insert([
        {
          business_id: biz.id,
          name,
          email,
          password,
          role: empRole,
          is_active: true,
        },
      ]);
      if (insErr) throw insErr;

      event.target.reset();
      document.getElementById("addEmployeeForm")?.classList.add("hidden");
      await refreshEmployeesFromSupabase();
      renderTeamMembers();
    } catch (err) {
      console.error("Gagal menambah karyawan:", err);
      alert(`Gagal menambahkan karyawan: ${err.message || err}`);
    }
  }

  async function deleteEmployee(empId) {
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz || normalizeRole(user.role) !== "owner") return;
    if (!confirm("Hapus akun karyawan ini?")) return;

    try {
      const db = getDb();
      const { error } = await db.from("profiles").delete().eq("id", empId).eq("business_id", biz.id);
      if (error) throw error;
      await refreshEmployeesFromSupabase();
      renderTeamMembers();
    } catch (err) {
      console.error("Gagal menghapus karyawan:", err);
      alert(`Gagal menghapus karyawan: ${err.message || err}`);
    }
  }

  function renderTeamMembers() {
    const container = document.getElementById("teamMembersList");
    if (!container) return;
    const employees = getBizEmployees();
    if (employees.length === 0) {
      container.innerHTML = `<p class="text-xs text-[#64748B] text-center py-4 bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1]">Belum ada karyawan terdaftar. Klik <strong>+ Tambah Karyawan</strong> untuk membuat akun Kasir atau Keuangan.</p>`;
      return;
    }

    container.innerHTML = employees
      .map((emp) => {
        const norm = normalizeRole(emp.role);
        const label = getRoleDisplayLabel(norm);
        const badgeCls = norm === "finance" ? "bg-[#E0E7FF] text-[#1D3178]" : "bg-[#FEF3C7] text-[#B45309]";
        return `
          <div class="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E6EAF1] bg-[#F8FAFC]">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <p class="text-xs font-bold text-[#142B50] truncate">${escapeHtml(emp.name)}</p>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeCls}">${escapeHtml(label)}</span>
              </div>
              <p class="text-[11px] text-[#64748B] truncate mt-0.5">${escapeHtml(emp.email)}</p>
            </div>
            <button type="button" onclick="deleteEmployee('${emp.id}')" title="Hapus Karyawan"
              class="w-7 h-7 rounded-lg bg-white border border-[#E6EAF1] text-[#DC2626] hover:bg-[#FEE2E2] flex items-center justify-center shrink-0">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>`;
      })
      .join("");
    if (window.lucide) window.lucide.createIcons();
  }

  // ===========================================================================
  // 7. DROPDOWNS & NOTIFIKASI DINAMIS
  // ===========================================================================
  function toggleProfileDropdown(triggerBtn, event) {
    if (event) event.stopPropagation();
    closeNotificationDropdown();
    const menu = document.getElementById("profileDropdownMenu");
    if (!menu) return;
    const wasHidden = menu.classList.contains("hidden");
    if (!wasHidden) {
      menu.classList.add("hidden");
      return;
    }
    const rect = triggerBtn.getBoundingClientRect();
    menu.style.top = `${Math.min(window.innerHeight - 160, rect.bottom + 8)}px`;
    menu.style.right = `${Math.max(12, window.innerWidth - rect.right)}px`;
    menu.classList.remove("hidden");
    if (window.lucide) window.lucide.createIcons();
  }

  function closeProfileDropdown() {
    document.getElementById("profileDropdownMenu")?.classList.add("hidden");
  }

  function toggleNotificationDropdown(triggerBtn, event) {
    if (event) event.stopPropagation();
    closeProfileDropdown();
    const menu = document.getElementById("notificationDropdownMenu");
    if (!menu) return;
    const wasHidden = menu.classList.contains("hidden");
    if (!wasHidden) {
      menu.classList.add("hidden");
      return;
    }
    renderNotifications();
    const rect = triggerBtn.getBoundingClientRect();
    menu.classList.remove("hidden");
    const menuW = menu.offsetWidth || 260;
    const idealRight = Math.max(12, window.innerWidth - rect.right);
    const maxRight = Math.max(12, window.innerWidth - menuW - 12);
    menu.style.top = `${Math.max(12, Math.min(window.innerHeight - 320, rect.bottom + 8))}px`;
    menu.style.right = `${Math.min(idealRight, maxRight)}px`;
    if (window.lucide) window.lucide.createIcons();
  }

  function closeNotificationDropdown() {
    document.getElementById("notificationDropdownMenu")?.classList.add("hidden");
  }

  function updateNotificationBadges() {
    const user = getCurrentUser();
    const isCashier = user ? normalizeRole(user.role) === "cashier" : false;
    const list = !isCashier ? runtime.notifications : [];
    const unread = list.filter((n) => !n.read).length;

    document.querySelectorAll(".notif-badge").forEach((el) => {
      el.textContent = unread;
      el.classList.toggle("hidden", unread === 0);
    });
    const pill = document.getElementById("notifUnreadPill");
    if (pill) {
      pill.textContent = unread > 0 ? `${unread} baru` : "0 baru";
      pill.classList.toggle("hidden", unread === 0);
    }
  }

  function renderNotifications() {
    const container = document.getElementById("notifItemsContainer");
    if (!container) return;
    const user = getCurrentUser();
    const isCashier = user ? normalizeRole(user.role) === "cashier" : false;
    const list = !isCashier ? runtime.notifications : [];

    if (list.length === 0) {
      container.innerHTML = `<div class="p-5 text-center text-xs text-[#64748B]">${
        isCashier
          ? "Belum ada notifikasi operasional."
          : "Belum ada notifikasi. Peringatan margin &amp; pajak akan muncul otomatis di sini."
      }</div>`;
      return;
    }

    container.innerHTML = list
      .slice(0, 12)
      .map((n) => {
        const iconBg = n.tone === "red" ? "bg-[#FEE2E2] text-[#DC2626]" : "bg-[#FEF3C7] text-[#D97706]";
        const iconName = n.tone === "red" ? "alert-octagon" : "alert-triangle";
        return `
          <button type="button" onclick="closeNotificationDropdown(); navigateTo('${n.targetView || "view-dashboard"}');"
            class="w-full p-3.5 flex items-start gap-3 text-left hover:bg-[#F8FAFC] netto-transition">
            <div class="w-8 h-8 rounded-xl ${iconBg} flex items-center justify-center shrink-0 mt-0.5">
              <i data-lucide="${iconName}" class="w-4 h-4"></i>
            </div>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <p class="text-xs font-bold text-[#142B50] truncate">${escapeHtml(n.title)}</p>
                ${!n.read ? `<span class="notif-dot w-2 h-2 rounded-full bg-[#DC2626] shrink-0"></span>` : ""}
              </div>
              <p class="text-[11px] text-[#64748B] leading-snug mt-0.5">${escapeHtml(n.message)}</p>
              <p class="text-[10px] text-[#94A3B8] mt-1">${escapeHtml(n.time)}</p>
            </div>
          </button>`;
      })
      .join("");
  }

  function markAllNotificationsRead() {
    runtime.notifications.forEach((n) => {
      n.read = true;
    });
    updateNotificationBadges();
    renderNotifications();
  }

  function syncAlertsNotifications() {
    const user = getCurrentUser();
    if (!user || normalizeRole(user.role) === "cashier") {
      runtime.notifications = [];
      updateNotificationBadges();
      return;
    }
    const products = getBizProducts();
    const transactions = getBizTransactions();
    const totalTurnover = transactions.reduce((s, t) => s + t.subtotal - t.discount, 0);
    const taxInfo = C.calculateUmkmTaxRadar({ previousTurnover: totalTurnover });
    const nowStr = new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

    const alerts = [];
    products.forEach((p) => {
      const m = C.calculateMargin(p.offlinePrice, p.hppPerPortion);
      if (m.marginPercent < 30) {
        alerts.push({
          title: `Margin ${m.status.label}: ${p.name}`,
          message: `Margin saat ini ${m.marginPercentRounded}% (HPP ${formatRpCompact(p.hppPerPortion)}). Evaluasi harga jual.`,
          targetView: "view-produk",
          tone: m.marginPercent < 15 ? "red" : "amber",
          read: false,
          time: nowStr,
        });
      }
    });

    if (taxInfo.progressPercent >= 80) {
      alerts.push({
        title: `Tax Radar: ${taxInfo.status}`,
        message: `Omzet kumulatif ${formatRp(taxInfo.cumulativeTurnover)} (${taxInfo.progressPercentRounded}% dari kuota Rp500 jt).`,
        targetView: "view-laporan",
        tone: taxInfo.isExceedingQuota ? "red" : "amber",
        read: false,
        time: nowStr,
      });
    }

    runtime.notifications = alerts;
    updateNotificationBadges();
  }

  document.addEventListener("click", (e) => {
    const pMenu = document.getElementById("profileDropdownMenu");
    const nMenu = document.getElementById("notificationDropdownMenu");
    if (pMenu && !pMenu.classList.contains("hidden") && !pMenu.contains(e.target)) closeProfileDropdown();
    if (nMenu && !nMenu.classList.contains("hidden") && !nMenu.contains(e.target)) closeNotificationDropdown();
  });

  // ===========================================================================
  // 8. BAHAN BAKU -> SUPABASE `ingredients`
  // ===========================================================================
  function selectCategoryChip(btn, cat) {
    activeIngCategory = cat;
    document.querySelectorAll("#ingredientChips .chip-btn").forEach((c) => {
      c.className =
        "chip-btn px-4 py-1.5 rounded-full text-xs font-semibold bg-white border border-[#E6EAF1] text-[#0F172A] shrink-0 netto-transition";
    });
    btn.className = "chip-btn px-4 py-1.5 rounded-full text-xs font-semibold bg-[#142B50] text-white shrink-0 netto-transition";
    renderIngredientsList();
  }

  function filterIngredients() {
    renderIngredientsList();
  }

  function openAddIngredientForm() {
    editingIngredientId = null;
    document.getElementById("ingredientForm")?.reset();
    const yEl = document.getElementById("ingYield");
    if (yEl) yEl.value = 100;
    const title = document.getElementById("ingFormTitle");
    if (title) title.textContent = "Tambah Bahan";
    document.getElementById("ingredientFormError")?.classList.add("hidden");
    updateNetUnitCostPreview();
    navigateTo("view-tambah-bahan");
  }

  function editIngredient(id) {
    const ing = getBizIngredients().find((i) => i.id === id);
    if (!ing) return;
    editingIngredientId = id;
    const setVal = (elId, val) => {
      const el = document.getElementById(elId);
      if (el) el.value = val;
    };
    setVal("ingName", ing.name);
    setVal("ingCategory", ing.category || "Minuman");
    setVal("ingPrice", ing.purchasePrice ? Math.round(Number(ing.purchasePrice)).toLocaleString("id-ID") : "");
    setVal("ingQty", ing.purchaseQty);
    setVal("ingUnit", ing.purchaseUnit);
    setVal("ingYield", ing.yieldPercent);
    const title = document.getElementById("ingFormTitle");
    if (title) title.textContent = "Edit Bahan";
    updateNetUnitCostPreview();
    navigateTo("view-tambah-bahan");
  }

  let isSubmittingIngredient = false;
  let restockIngredientId = null;
  let deletingIngredientId = null;

  function deleteIngredient(id) {
    const ing = getBizIngredients().find((i) => i.id === id);
    if (!ing) return;
    deletingIngredientId = id;
    const nameEl = document.getElementById("deleteIngName");
    if (nameEl) nameEl.textContent = ing.name;
    document.getElementById("deleteIngError")?.classList.add("hidden");
    document.getElementById("modalDeleteIngredient")?.classList.remove("hidden");
    if (window.lucide) window.lucide.createIcons();
  }

  function closeDeleteIngredientModal() {
    deletingIngredientId = null;
    document.getElementById("modalDeleteIngredient")?.classList.add("hidden");
  }

  async function confirmDeleteIngredient() {
    const biz = getCurrentBusiness();
    if (!biz || !deletingIngredientId) return;
    const btn = document.getElementById("btnConfirmDeleteIng");
    const errBox = document.getElementById("deleteIngError");
    const errText = document.getElementById("deleteIngErrorText");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Menghapus...";
    }
    try {
      const db = getDb();
      const { error } = await db.from("ingredients").delete().eq("id", deletingIngredientId).eq("business_id", biz.id);
      if (error) throw error;
      closeDeleteIngredientModal();
      await syncBusinessDataFromSupabase();
      renderIngredientsList();
    } catch (err) {
      console.error("Gagal menghapus bahan baku:", err);
      const isFk = String(err?.code || "") === "23503" || String(err?.message || "").toLowerCase().includes("foreign key");
      if (errText) {
        errText.textContent = isFk
          ? "Bahan ini masih dipakai di resep produk. Hapus bahan dari resep produk terlebih dahulu."
          : `Gagal menghapus bahan baku: ${err.message || err}`;
      }
      if (errBox) errBox.classList.remove("hidden");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Ya, Hapus";
      }
    }
  }

  function openRestockModal(id) {
    const ing = getBizIngredients().find((i) => i.id === id);
    if (!ing) return;
    restockIngredientId = id;
    document.getElementById("restockForm")?.reset();
    document.getElementById("restockError")?.classList.add("hidden");
    const nameEl = document.getElementById("restockIngName");
    const curEl = document.getElementById("restockCurrentInfo");
    const unitEl = document.getElementById("restockUnitLabel");
    if (nameEl) nameEl.textContent = ing.name;
    if (curEl) curEl.textContent = `${ing.purchaseQty.toLocaleString("id-ID")} ${ing.purchaseUnit} (${formatRpCompact(ing.purchasePrice)})`;
    if (unitEl) unitEl.textContent = ing.purchaseUnit;
    document.getElementById("modalRestockIngredient")?.classList.remove("hidden");
    if (window.lucide) window.lucide.createIcons();
  }

  function getRestockStorageKey() {
    const biz = getCurrentBusiness();
    return biz ? `netto_restock_history_${biz.id}` : "netto_restock_history_default";
  }

  function getRestockHistoryMap() {
    try {
      const raw = localStorage.getItem(getRestockStorageKey());
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function getIngredientRestockHistory(ingId) {
    const map = getRestockHistoryMap();
    return Array.isArray(map[ingId]) ? map[ingId] : [];
  }

  function appendIngredientRestockHistory(ingId, entry) {
    const map = getRestockHistoryMap();
    const list = Array.isArray(map[ingId]) ? map[ingId] : [];
    list.unshift(entry);
    map[ingId] = list.slice(0, 30);
    localStorage.setItem(getRestockStorageKey(), JSON.stringify(map));
  }

  function closeRestockModal() {
    restockIngredientId = null;
    document.getElementById("modalRestockIngredient")?.classList.add("hidden");
  }

  async function submitRestockIngredient(event) {
    event.preventDefault();
    const biz = getCurrentBusiness();
    const ing = getBizIngredients().find((i) => i.id === restockIngredientId);
    if (!biz || !ing) return;

    const addedQty = parseFloat(document.getElementById("restockQty")?.value || "0");
    const addedPrice = parseIdNumber(document.getElementById("restockPrice")?.value);
    const errBox = document.getElementById("restockError");
    const errText = document.getElementById("restockErrorText");

    if (addedQty <= 0 || addedPrice <= 0) {
      if (errText) errText.textContent = "Jumlah stok tambahan dan harga beli tambahan harus lebih besar dari 0.";
      if (errBox) errBox.classList.remove("hidden");
      return;
    }
    if (errBox) errBox.classList.add("hidden");

    const newQty = ing.purchaseQty + addedQty;
    const newPrice = ing.purchasePrice + addedPrice;
    const calc = C.calculateIngredientNetCost({
      purchasePrice: newPrice,
      purchaseQty: newQty,
      purchaseUnit: ing.purchaseUnit,
      yieldPercent: ing.yieldPercent,
    });

    const btn = document.getElementById("btnSubmitRestock");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Menyimpan...";
    }
    try {
      const db = getDb();
      const { error } = await db
        .from("ingredients")
        .update({
          stock_qty: newQty,
          purchase_price: newPrice,
          net_unit_cost: calc.valid ? calc.netUnitCost : ing.netUnitCost,
        })
        .eq("id", ing.id)
        .eq("business_id", biz.id);
      if (error) throw error;
      appendIngredientRestockHistory(ing.id, {
        addedQty,
        unit: ing.purchaseUnit,
        addedPrice,
        newTotalQty: newQty,
        createdAt: new Date().toISOString(),
      });
      closeRestockModal();
      await syncBusinessDataFromSupabase();
      renderIngredientsList();
    } catch (err) {
      console.error("Gagal menambah stok bahan:", err);
      if (errText) errText.textContent = `Gagal menambah stok: ${err.message || err}`;
      if (errBox) errBox.classList.remove("hidden");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Simpan Stok";
      }
    }
  }

  function updateNetUnitCostPreview() {
    const name = (document.getElementById("ingName")?.value || "").trim() || "Nama Bahan";
    const price = parseIdNumber(document.getElementById("ingPrice")?.value);
    const qty = parseFloat(document.getElementById("ingQty")?.value || "0");
    const unit = document.getElementById("ingUnit")?.value || "gram";
    const yieldPct = parseFloat(document.getElementById("ingYield")?.value || "0");

    const nameEl = document.getElementById("previewIngName");
    const formulaEl = document.getElementById("previewIngFormula");
    const costEl = document.getElementById("previewNetUnitCost");
    const unitEl = document.getElementById("previewBaseUnit");
    if (!nameEl) return;

    nameEl.textContent = name;
    const res = C.calculateIngredientNetCost({
      purchasePrice: price,
      purchaseQty: qty,
      purchaseUnit: unit,
      yieldPercent: yieldPct,
    });
    unitEl.textContent = `per ${res.baseUnit}`;
    if (res.valid) {
      costEl.textContent = formatRpDecimal(res.netUnitCost);
      formulaEl.textContent = `${formatRpCompact(price)} ÷ (${res.baseQty.toLocaleString("id-ID")} ${res.baseUnit} × ${yieldPct}%)`;
    } else {
      costEl.textContent = "Rp0,00";
      formulaEl.textContent = res.error || "Lengkapi harga, jumlah (> 0), dan yield (1–100%)";
    }
  }

  async function submitIngredientForm(event) {
    event.preventDefault();
    if (isSubmittingIngredient) return;
    const biz = getCurrentBusiness();
    if (!biz) return;

    const name = (document.getElementById("ingName")?.value || "").trim();
    const category = document.getElementById("ingCategory")?.value || "Minuman";
    const price = parseIdNumber(document.getElementById("ingPrice")?.value);
    const qty = parseFloat(document.getElementById("ingQty")?.value || "0");
    const unit = document.getElementById("ingUnit")?.value || "gram";
    const yieldPct = parseFloat(document.getElementById("ingYield")?.value || "0");
    const errBox = document.getElementById("ingredientFormError");
    const errText = document.getElementById("ingredientFormErrorText");

    const calc = C.calculateIngredientNetCost({
      purchasePrice: price,
      purchaseQty: qty,
      purchaseUnit: unit,
      yieldPercent: yieldPct,
    });

    if (!name || !calc.valid) {
      if (errText) errText.textContent = !name ? "Nama bahan wajib diisi." : calc.error;
      if (errBox) errBox.classList.remove("hidden");
      return;
    }

    if (!editingIngredientId) {
      const existingSame = getBizIngredients().find((i) => i.name.trim().toLowerCase() === name.toLowerCase());
      if (existingSame) {
        if (errText) {
          errText.textContent = `Bahan "${existingSame.name}" sudah terdaftar. Gunakan tombol "+ Stok" pada kartu bahan untuk menambah stok, atau klik "Edit" untuk mengubah datanya.`;
        }
        if (errBox) errBox.classList.remove("hidden");
        return;
      }
    }
    if (errBox) errBox.classList.add("hidden");

    const convInfo = C.convertToBaseUnit(qty, unit);
    const payload = {
      business_id: biz.id,
      name,
      purchase_unit: unit,
      usage_unit: convInfo.baseUnit,
      conversion_factor: convInfo.multiplier,
      purchase_price: price,
      yield_percent: yieldPct,
      net_unit_cost: calc.netUnitCost,
      stock_qty: qty,
    };

    const submitBtn = document.querySelector('#ingredientForm button[type="submit"]');
    const originalBtnHtml = submitBtn ? submitBtn.innerHTML : "";
    isSubmittingIngredient = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Menyimpan...";
    }

    try {
      const db = getDb();
      if (editingIngredientId) {
        const { error } = await db
          .from("ingredients")
          .update(payload)
          .eq("id", editingIngredientId)
          .eq("business_id", biz.id);
        if (error) throw error;
      } else {
        const { error } = await db.from("ingredients").insert([payload]);
        if (error) throw error;
      }

      editingIngredientId = null;
      await syncBusinessDataFromSupabase();
      navigateTo("view-bahan");
    } catch (err) {
      console.error("Gagal menyimpan bahan baku:", err);
      if (errText) errText.textContent = `Gagal menyimpan bahan baku: ${err.message || err}`;
      if (errBox) errBox.classList.remove("hidden");
    } finally {
      isSubmittingIngredient = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalBtnHtml;
      }
    }
  }

  function renderIngredientsList() {
    const listEl = document.getElementById("ingredientList");
    if (!listEl) return;
    const all = getBizIngredients();
    const query = (document.getElementById("ingredientSearch")?.value || "").trim().toLowerCase();

    const filtered = all.filter((i) => {
      const catOk = activeIngCategory === "Semua" || i.category === activeIngCategory;
      const qOk = !query || i.name.toLowerCase().includes(query);
      return catOk && qOk;
    });

    const totalCountEl = document.getElementById("ingSummaryCount");
    const totalValEl = document.getElementById("ingSummaryValue");
    const invTotal = all.reduce((s, i) => s + i.purchasePrice, 0);
    if (totalCountEl) totalCountEl.textContent = `${all.length} Bahan`;
    if (totalValEl) totalValEl.textContent = formatRpCompact(invTotal);

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="netto-card p-6 text-center space-y-2">
          <p class="text-sm font-bold text-[#142B50]">Belum ada bahan baku</p>
          <p class="text-xs text-[#64748B]">Tambahkan bahan baku pertama Anda untuk menghitung harga bersih (yield) dan HPP produk.</p>
          <button type="button" onclick="openAddIngredientForm()"
            class="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F0A522] text-[#142B50] text-xs font-bold">
            <i data-lucide="plus" class="w-3.5 h-3.5"></i>
            <span>Tambah Bahan</span>
          </button>
        </div>`;
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    listEl.innerHTML = filtered
      .map((ing) => {
        const history = getIngredientRestockHistory(ing.id);
        const totalAddedQty = history.reduce((s, h) => s + (Number(h.addedQty) || 0), 0);
        const totalAddedPrice = history.reduce((s, h) => s + (Number(h.addedPrice) || 0), 0);
        const latestUpdateDate =
          history.length > 0 ? new Date(history[0].createdAt).toLocaleDateString("id-ID") : ing.updatedAt;
        const historyRowsHtml = history
          .map((h, idx) => {
            const d = new Date(h.createdAt);
            const dtStr = `${d.toLocaleDateString("id-ID")} ${d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
            return `
              <div class="${idx > 0 ? "restock-extra hidden " : ""}flex items-center justify-between gap-2 py-1.5 text-[11px]">
                <div class="min-w-0">
                  <span class="font-bold text-[#16A36A] tabular-nums">+${Number(h.addedQty).toLocaleString("id-ID")} ${escapeHtml(h.unit)}</span>
                  <span class="text-[#64748B]"> &bull; ${formatRpCompact(h.addedPrice)}</span>
                  <span class="text-[#94A3B8]"> (Total: ${Number(h.newTotalQty).toLocaleString("id-ID")} ${escapeHtml(h.unit)})</span>
                </div>
                <span class="text-[#64748B] tabular-nums shrink-0">${dtStr}</span>
              </div>`;
          })
          .join("");

        return `
        <div class="ingredient-card netto-card overflow-hidden p-0 flex flex-col sm:flex-row">
          <!-- Panel Kiri Dark Navy -->
          <div class="bg-[#0D1B34] text-white p-4 sm:p-5 sm:w-56 flex flex-col justify-between gap-3 shrink-0">
            <div class="space-y-2.5">
              <div class="w-8 h-8 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center text-[#F59E0B]">
                <i data-lucide="coffee" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <h3 class="text-[16px] font-extrabold text-white leading-snug truncate">${escapeHtml(ing.name)}</h3>
                <p class="text-[11.5px] text-white/70 mt-0.5">${escapeHtml(ing.category)} &bull; Beli: ${ing.purchaseQty.toLocaleString("id-ID")} ${escapeHtml(ing.purchaseUnit)}</p>
              </div>
            </div>
            <div class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 border border-white/10 text-[#FBBF24] text-xs font-extrabold tabular-nums w-fit">
              <i data-lucide="wallet" class="w-3.5 h-3.5 shrink-0"></i>
              <span>${formatRpCompact(ing.purchasePrice)}</span>
            </div>
          </div>

          <!-- Panel Kanan Putih -->
          <div class="flex-1 p-4 sm:p-5 flex flex-col justify-between gap-3.5 bg-white min-w-0">
            <div class="rounded-xl bg-[#DCFCE7]/85 border border-[#86EFAC] px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534]">
                <i data-lucide="calculator" class="w-3.5 h-3.5 shrink-0"></i>
                <span>Harga Bersih:</span>
              </span>
              <span class="text-sm font-extrabold text-[#166534] tabular-nums">${formatRpDecimal(ing.netUnitCost)} / ${escapeHtml(ing.baseUnit)}</span>
            </div>

            <div class="grid grid-cols-3 divide-x divide-[#E2E8F0] text-xs">
              <div class="pr-2">
                <p class="text-[10.5px] text-[#64748B]">Satuan Pakai</p>
                <p class="font-extrabold text-[#0F172A] tabular-nums mt-0.5">${ing.baseQty.toLocaleString("id-ID")} ${escapeHtml(ing.baseUnit)}</p>
              </div>
              <div class="px-3">
                <p class="text-[10.5px] text-[#64748B]">Yield</p>
                <p class="font-extrabold text-[#16A36A] tabular-nums mt-0.5">${ing.yieldPercent}%</p>
              </div>
              <div class="pl-3">
                <p class="text-[10.5px] text-[#64748B]">Update</p>
                <p class="font-extrabold text-[#0F172A] tabular-nums mt-0.5">${escapeHtml(latestUpdateDate)}</p>
              </div>
            </div>

            <div class="flex items-center justify-end gap-2 flex-wrap">
              <button type="button" onclick="openRestockModal('${ing.id}')" title="Tambah Stok Bahan"
                class="px-3.5 py-1.5 rounded-full bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[11.5px] font-bold text-[#166534] inline-flex items-center gap-1 cursor-pointer netto-transition">+ Stok</button>
              <button type="button" onclick="editIngredient('${ing.id}')" title="Edit Bahan"
                class="px-3.5 py-1.5 rounded-full bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[11.5px] font-bold text-[#1D4ED8] inline-flex items-center gap-1 cursor-pointer netto-transition">
                <i data-lucide="square-pen" class="w-3.5 h-3.5"></i>
                <span>Edit</span>
              </button>
              <button type="button" onclick="deleteIngredient('${ing.id}')" title="Hapus Bahan"
                class="px-3.5 py-1.5 rounded-full bg-[#FEE2E2] hover:bg-[#FECACA] text-[11.5px] font-bold text-[#DC2626] inline-flex items-center gap-1 cursor-pointer netto-transition">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                <span>Hapus</span>
              </button>
            </div>
            ${
              history.length > 0
                ? `<div class="rounded-xl bg-[#F8FAFC] border border-[#E6EAF1] px-3 py-2">
                    <div class="flex flex-wrap items-center justify-between gap-1.5 pb-1 border-b border-[#E6EAF1]">
                      <span class="text-[10.5px] font-extrabold text-[#142B50]">Riwayat Tambah Stok (${history.length}x)</span>
                      <div class="flex items-center gap-2">
                        <span class="text-[10.5px] font-bold text-[#16A36A] tabular-nums">Total: +${totalAddedQty.toLocaleString("id-ID")} ${escapeHtml(ing.purchaseUnit)} (${formatRpCompact(totalAddedPrice)})</span>
                        ${
                          history.length > 1
                            ? `<button type="button" onclick="this.closest('.ingredient-card').querySelectorAll('.restock-extra').forEach(el => el.classList.toggle('hidden')); this.textContent = this.textContent === 'Lihat semua' ? 'Ringkas' : 'Lihat semua';"
                                class="text-[10.5px] font-bold text-[#1D3178] hover:underline cursor-pointer">Lihat semua</button>`
                            : ""
                        }
                      </div>
                    </div>
                    <div class="divide-y divide-[#E6EAF1]">${historyRowsHtml}</div>
                  </div>`
                : ""
            }
          </div>
        </div>`;
      })
      .join("");
    if (window.lucide) window.lucide.createIcons();
  }

  // ===========================================================================
  // 9. PRODUK & RESEP (BOM) -> SUPABASE `products` & `product_recipes`
  // ===========================================================================
  function selectProdChip(btn, cat) {
    activeProdCategory = cat;
    document.querySelectorAll(".prod-chip").forEach((c) => {
      c.className =
        "prod-chip px-4 py-1.5 rounded-full text-xs font-semibold bg-white border border-[#E6EAF1] text-[#334155] shrink-0 netto-transition";
    });
    btn.className = "prod-chip px-4 py-1.5 rounded-full text-xs font-semibold bg-[#0F172A] text-white shrink-0 netto-transition";
    renderProductsList();
  }

  function filterProducts() {
    renderProductsList();
  }

  function toggleProductDetails(btn) {
    const card = btn.closest(".product-card");
    const details = card?.querySelector(".prod-details");
    const icon = btn.querySelector("i");
    if (!details) return;
    details.classList.toggle("hidden");
    if (icon) icon.style.transform = details.classList.contains("hidden") ? "rotate(0deg)" : "rotate(180deg)";
  }

  function openCreateProductForm() {
    editingProductId = null;
    resetProductForm();
    const title = document.getElementById("prodFormTitle");
    if (title) title.textContent = "Tambah Produk & Kalkulator HPP";
    const btnLbl = document.getElementById("prodFormSubmitLabel");
    if (btnLbl) btnLbl.textContent = "Simpan Produk";
    navigateTo("view-tambah-produk");
  }

  function openEditProductForm(prodId) {
    const prod = getBizProducts().find((p) => p.id === prodId);
    if (!prod) return;
    editingProductId = prodId;
    document.getElementById("productFormError")?.classList.add("hidden");
    populateBomIngredientSelect();
    document.getElementById("prodName").value = prod.name;
    document.getElementById("prodCategory").value = prod.category || "Coffee";
    document.getElementById("prodBatchYield").value = prod.batchYield || 1;
    document.getElementById("prodPackagingCost").value = prod.packagingCost
      ? Math.round(Number(prod.packagingCost)).toLocaleString("id-ID")
      : "0";
    document.getElementById("prodOverheadCost").value = prod.overheadCost
      ? Math.round(Number(prod.overheadCost)).toLocaleString("id-ID")
      : "0";
    document.getElementById("prodOverheadType").value = prod.overheadType || "per_portion";
    document.getElementById("prodPriceOffline").value = prod.offlinePrice
      ? Math.round(Number(prod.offlinePrice)).toLocaleString("id-ID")
      : "";
    document.getElementById("prodOnlineComm").value = prod.onlineCommissionPercent ?? 25;
    const imgInput = document.getElementById("prodImageUrl");
    if (imgInput) imgInput.value = prod.imageUrl || "";
    updateProdPhotoStatusText();

    formBomItems = (prod.bom || []).map((b) => ({ ...b }));
    renderFormBomItems();
    recalculateProductHpp();

    const title = document.getElementById("prodFormTitle");
    if (title) title.textContent = `Edit Produk: ${prod.name}`;
    const btnLbl = document.getElementById("prodFormSubmitLabel");
    if (btnLbl) btnLbl.textContent = "Simpan Perubahan";
    navigateTo("view-tambah-produk");
  }

  function populateBomIngredientSelect() {
    const sel = document.getElementById("bomSelectIngredient");
    if (!sel) return;
    const ings = getBizIngredients();
    if (ings.length === 0) {
      sel.innerHTML = `<option value="">-- Belum ada bahan baku --</option>`;
      return;
    }
    sel.innerHTML = ings
      .map((i) => `<option value="${i.id}">${escapeHtml(i.name)} (${formatRpDecimal(i.netUnitCost)}/${escapeHtml(i.baseUnit)})</option>`)
      .join("");
  }

  function resetProductForm() {
    document.getElementById("productForm")?.reset();
    document.getElementById("productFormError")?.classList.add("hidden");
    populateBomIngredientSelect();
    document.getElementById("prodName").value = "";
    document.getElementById("prodBatchYield").value = 1;
    document.getElementById("prodPackagingCost").value = "0";
    document.getElementById("prodOverheadCost").value = "0";
    document.getElementById("prodOnlineComm").value = 25;
    document.getElementById("prodPriceOffline").value = "";
    const imgInput = document.getElementById("prodImageUrl");
    if (imgInput) imgInput.value = "";
    const upEl = document.getElementById("prodPhotoUpload");
    const camEl = document.getElementById("prodPhotoCamera");
    if (upEl) upEl.value = "";
    if (camEl) camEl.value = "";
    updateProdPhotoStatusText();
    formBomItems = [];
    renderFormBomItems();
    recalculateProductHpp();
  }

  function addBomIngredient() {
    const ings = getBizIngredients();
    if (ings.length === 0) {
      alert("Belum ada bahan baku. Tambahkan bahan baku terlebih dahulu di menu Bahan.");
      return;
    }
    const selId = document.getElementById("bomSelectIngredient")?.value || ings[0].id;
    const ing = ings.find((i) => i.id === selId) || ings[0];
    const qty = Math.max(0.1, parseFloat(document.getElementById("bomAddQty")?.value || "10") || 10);

    const existing = formBomItems.find((b) => b.ingredientId === ing.id);
    if (existing) existing.dosageQty += qty;
    else {
      formBomItems.push({
        ingredientId: ing.id,
        name: ing.name,
        dosageQty: qty,
        unit: ing.baseUnit,
        netUnitCost: ing.netUnitCost,
      });
    }
    renderFormBomItems();
    recalculateProductHpp();
  }

  function updateBomItem(idx, field, value) {
    const row = formBomItems[idx];
    if (!row) return;
    if (field === "dosageQty") row.dosageQty = Math.max(0, parseFloat(value) || 0);
    const subEl = document.getElementById(`bomRowSub-${idx}`);
    if (subEl) subEl.textContent = formatRpCompact(Math.round(row.dosageQty * row.netUnitCost));
    recalculateProductHpp();
  }

  function removeBomRow(idx) {
    formBomItems.splice(idx, 1);
    renderFormBomItems();
    recalculateProductHpp();
  }

  function renderFormBomItems() {
    const container = document.getElementById("bomItemsContainer");
    const badge = document.getElementById("bomCountBadge");
    if (badge) badge.textContent = `${formBomItems.length} bahan`;
    if (!container) return;

    if (formBomItems.length === 0) {
      container.innerHTML = `<p class="text-xs text-[#64748B] text-center py-4">Belum ada bahan dalam resep. Pilih bahan di atas lalu klik <strong>+ Tambah Bahan</strong>.</p>`;
      return;
    }

    container.innerHTML = formBomItems
      .map((item, idx) => {
        const sub = item.dosageQty * item.netUnitCost;
        return `
          <div class="py-2.5 flex items-center justify-between gap-2 text-xs">
            <div class="min-w-0 flex-1">
              <p class="font-bold text-[#142B50] truncate">${escapeHtml(item.name)}</p>
              <p class="text-[10.5px] text-[#64748B]">${formatRpDecimal(item.netUnitCost)} / ${escapeHtml(item.unit)}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <input type="number" min="0" step="0.1" value="${item.dosageQty}"
                oninput="updateBomItem(${idx}, 'dosageQty', this.value)"
                class="w-16 px-2 py-1 rounded-lg border border-[#E6EAF1] bg-white text-right font-bold tabular-nums" />
              <span class="text-[#64748B] w-8">${escapeHtml(item.unit)}</span>
            </div>
            <span id="bomRowSub-${idx}" class="w-20 text-right font-extrabold text-[#142B50] tabular-nums">${formatRpCompact(Math.round(sub))}</span>
            <button type="button" onclick="removeBomRow(${idx})" class="text-[#DC2626] p-1 hover:bg-[#FEE2E2] rounded-lg">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>`;
      })
      .join("");
    if (window.lucide) window.lucide.createIcons();
  }

  let prodSimChannel = "online";

  function setProdSimChannel(channel) {
    prodSimChannel = channel === "offline" ? "offline" : "online";
    const btnOff = document.getElementById("btnSimOffline");
    const btnOn = document.getElementById("btnSimOnline");
    const activeCls = "min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#142B50] text-white shadow-xs cursor-pointer netto-transition";
    const inactiveCls = "min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-bold text-[#64748B] hover:text-[#142B50] cursor-pointer netto-transition";
    if (btnOff) {
      btnOff.className = prodSimChannel === "offline" ? activeCls : inactiveCls;
      btnOff.setAttribute("aria-selected", String(prodSimChannel === "offline"));
    }
    if (btnOn) {
      btnOn.className = prodSimChannel === "online" ? activeCls : inactiveCls;
      btnOn.setAttribute("aria-selected", String(prodSimChannel === "online"));
    }
    recalculateProductHpp();
  }

  function recalculateProductHpp() {
    const name = (document.getElementById("prodName")?.value || "").trim() || "Nama Produk";
    const category = document.getElementById("prodCategory")?.value || "Coffee";
    const batchYield = Math.max(1, parseFloat(document.getElementById("prodBatchYield")?.value || "1") || 1);
    const packaging = parseIdNumber(document.getElementById("prodPackagingCost")?.value);
    const overhead = parseIdNumber(document.getElementById("prodOverheadCost")?.value);
    const overheadType = document.getElementById("prodOverheadType")?.value || "per_portion";
    const offlinePrice = parseIdNumber(document.getElementById("prodPriceOffline")?.value);
    const commPct = parseFloat(document.getElementById("prodOnlineComm")?.value || "25") || 0;
    const customImgUrl = (document.getElementById("prodImageUrl")?.value || "").trim();
    const previewImgEl = document.getElementById("prodPreviewImg");
    if (previewImgEl) {
      previewImgEl.src =
        customImgUrl || "https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=500&q=80";
    }

    const hppRes = C.calculateRecipeHpp({
      items: formBomItems,
      batchYield,
      packagingCost: packaging,
      overheadCost: overhead,
      overheadType,
    });

    const pricing = C.calculateChannelPricing({
      hppPerPortion: hppRes.hppPerPortionRounded,
      offlinePrice,
      onlineCommissionPercent: commPct,
      roundOnlineStep: 100,
    });

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setTxt("prodPreviewName", name);
    setTxt("prodPreviewCategory", category);
    setTxt("prodPreviewPrice", formatRpCompact(offlinePrice));
    setTxt("prodPreviewBatchInfo", `Batch: ${batchYield} porsi`);
    setTxt("prodPreviewHpp", formatRpCompact(hppRes.hppPerPortionRounded));
    setTxt("prodPreviewProfit", formatRpCompact(pricing.offline.netProfit));
    setTxt("bomTotalBahanPerPorsi", formatRpCompact(Math.round(hppRes.ingredientsCostPerPortion)));
    setTxt("simEqualProfit", formatRpCompact(pricing.offline.netProfit));

    const overheadHintEl = document.getElementById("prodOverheadHint");
    if (overheadHintEl) {
      overheadHintEl.innerHTML =
        overheadType === "per_batch"
          ? `<strong>Per Batch:</strong> Total biaya overhead (${formatRpCompact(overhead)}) dibagi ${batchYield} porsi hasil = <strong>${formatRpCompact(Math.round(overhead / Math.max(1, batchYield)))}/porsi</strong>.`
          : `<strong>Per Porsi:</strong> Biaya overhead langsung ditambahkan ke setiap 1 porsi produk.`;
    }

    const priceLbl = document.getElementById("simPriceLabel");
    const secLbl = document.getElementById("simSecondLabel");
    const marLbl = document.getElementById("simMarginLabel");
    const secVal = document.getElementById("simCommAmount");
    const formulaNote = document.getElementById("simFormulaNote");

    if (prodSimChannel === "offline") {
      if (priceLbl) priceLbl.textContent = "Harga Jual Offline";
      setTxt("simOnlinePrice", formatRpCompact(offlinePrice));
      if (secLbl) secLbl.textContent = "Laba Bersih / Porsi";
      if (secVal) {
        secVal.className = `text-base font-extrabold tabular-nums mt-1 ${pricing.offline.netProfit >= 0 ? "text-[#16A36A]" : "text-[#DC2626]"}`;
        secVal.textContent = formatRpCompact(pricing.offline.netProfit);
      }
      if (marLbl) marLbl.textContent = "Margin Offline";
      setTxt("simOnlineMargin", `${pricing.offline.marginPercentRounded}%`);
      if (formulaNote) {
        formulaNote.innerHTML = `Tanpa potongan komisi platform. Laba bersih = <code class="bg-[#F4F6FA] px-1.5 py-0.5 rounded text-[#142B50]">Harga Offline &minus; HPP</code>.`;
      }
    } else {
      if (priceLbl) priceLbl.textContent = "Rekomendasi Harga Online";
      setTxt("simOnlinePrice", formatRpCompact(pricing.online.recommendedPrice));
      if (secLbl) secLbl.innerHTML = `Potongan Komisi (<span id="simCommPct">${commPct}%</span>)`;
      if (secVal) {
        secVal.className = "text-base font-extrabold text-[#DC2626] tabular-nums mt-1";
        secVal.textContent = `-${formatRpCompact(pricing.online.commissionAmount)}`;
      }
      if (marLbl) marLbl.textContent = "Margin Online";
      setTxt("simOnlineMargin", `${pricing.online.marginPercentOnSellingRounded}%`);
      if (formulaNote) {
        formulaNote.innerHTML = `Rumus: <code class="bg-[#F4F6FA] px-1.5 py-0.5 rounded text-[#142B50]">Harga Offline &divide; (1 &minus; Komisi)</code>. Laba Rp tetap setara penjualan offline.`;
      }
    }

    const badge = document.getElementById("prodPreviewMarginBadge");
    if (badge) {
      const clsMap = {
        green: "bg-[#DCFCE7] text-[#16A36A]",
        amber: "bg-[#FEF3C7] text-[#B45309]",
        red: "bg-[#FEE2E2] text-[#DC2626]",
      };
      badge.className = `inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${clsMap[pricing.offline.status.tone]}`;
      badge.innerHTML = `<i data-lucide="check-circle-2" class="w-3 h-3"></i><span>${pricing.offline.status.label} (${pricing.offline.marginPercentRounded}%)</span>`;
      if (window.lucide) window.lucide.createIcons();
    }

    return { hppRes, pricing };
  }

  let isSubmittingProduct = false;

  async function submitProductForm(event) {
    event.preventDefault();
    if (isSubmittingProduct) return;
    const biz = getCurrentBusiness();
    if (!biz) return;

    const name = (document.getElementById("prodName")?.value || "").trim();
    const category = document.getElementById("prodCategory")?.value || "Coffee";
    const batchYield = Math.max(1, parseFloat(document.getElementById("prodBatchYield")?.value || "1") || 1);
    const defaultPhotoUrl = "https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=300&q=80";
    const photoUrl = (document.getElementById("prodImageUrl")?.value || "").trim() || defaultPhotoUrl;
    const offlinePrice = parseIdNumber(document.getElementById("prodPriceOffline")?.value);
    const onlineCommissionPercent = parseFloat(document.getElementById("prodOnlineComm")?.value || "25") || 0;
    const errBox = document.getElementById("productFormError");
    const errText = document.getElementById("productFormErrorText");

    if (!name || offlinePrice <= 0) {
      if (errText) errText.textContent = !name ? "Nama produk wajib diisi." : "Harga jual offline harus lebih besar dari 0.";
      if (errBox) {
        errBox.classList.remove("hidden");
        errBox.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    if (!editingProductId) {
      const dupProd = getBizProducts().find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
      if (dupProd) {
        if (errText) errText.textContent = `Produk "${dupProd.name}" sudah terdaftar. Silakan gunakan tombol Edit untuk mengubah produk tersebut.`;
        if (errBox) {
          errBox.classList.remove("hidden");
          errBox.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        return;
      }
    }
    if (errBox) errBox.classList.add("hidden");

    const { hppRes, pricing } = recalculateProductHpp();

    const submitBtn = document.querySelector('#productForm button[type="submit"]');
    const labelEl = document.getElementById("prodFormSubmitLabel");
    const originalLabel = labelEl ? labelEl.textContent : "Simpan Produk";
    isSubmittingProduct = true;
    if (submitBtn) submitBtn.disabled = true;
    if (labelEl) labelEl.textContent = "Menyimpan...";

    try {
      const db = getDb();
      let productId = editingProductId;

      const prodPayload = {
        business_id: biz.id,
        name,
        category,
        image_url: photoUrl,
        total_hpp: hppRes.hppPerPortionRounded,
        offline_price: offlinePrice,
        online_price: pricing.online.recommendedPrice,
        platform_fee_percent: onlineCommissionPercent,
        is_active: true,
      };

      if (editingProductId) {
        const { error: updErr } = await db
          .from("products")
          .update(prodPayload)
          .eq("id", editingProductId)
          .eq("business_id", biz.id);
        if (updErr) throw updErr;

        const { error: delRecErr } = await db
          .from("product_recipes")
          .delete()
          .eq("product_id", editingProductId)
          .eq("business_id", biz.id);
        if (delRecErr) throw delRecErr;
      } else {
        const { data: insProd, error: insErr } = await db
          .from("products")
          .insert([prodPayload])
          .select()
          .single();
        if (insErr) throw insErr;
        productId = insProd.id;
      }

      if (formBomItems.length > 0 && productId) {
        const recipeRows = formBomItems.map((b) => ({
          business_id: biz.id,
          product_id: productId,
          ingredient_id: b.ingredientId,
          qty_used: b.dosageQty,
          subtotal_cost: Math.round(b.dosageQty * b.netUnitCost),
        }));
        const { error: recErr } = await db.from("product_recipes").insert(recipeRows);
        if (recErr) throw recErr;
      }

      editingProductId = null;
      await syncBusinessDataFromSupabase();
      navigateTo("view-produk");
    } catch (err) {
      console.error("Gagal menyimpan produk:", err);
      if (errText) errText.textContent = `Gagal menyimpan produk: ${err.message || err}`;
      if (errBox) {
        errBox.classList.remove("hidden");
        errBox.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    } finally {
      isSubmittingProduct = false;
      if (submitBtn) submitBtn.disabled = false;
      if (labelEl) labelEl.textContent = originalLabel;
    }
  }

  function renderProductsList() {
    const listEl = document.getElementById("productList");
    if (!listEl) return;
    const user = getCurrentUser();
    const role = user ? normalizeRole(user.role) : "";
    const isCashier = role === "cashier";
    const all = getBizProducts().filter((p) => p.isActive !== false);
    const query = (document.getElementById("productSearch")?.value || document.getElementById("prodSearch")?.value || "").trim().toLowerCase();

    const filtered = all.filter((p) => {
      const catOk = activeProdCategory === "Semua" || p.category === activeProdCategory;
      const qOk = !query || p.name.toLowerCase().includes(query);
      return catOk && qOk;
    });

    const countEl = document.getElementById("prodTotalCount");
    const avgEl = document.getElementById("prodAvgMargin");
    const bomCountEl = document.getElementById("prodBomSummaryCount");
    const evalCountEl = document.getElementById("prodEvalSummaryCount");
    const foundCountEl = document.getElementById("productCountText");

    if (countEl) countEl.textContent = `${all.length} Produk`;
    document.querySelectorAll(".prod-total-mirror").forEach((el) => {
      el.textContent = `${all.length} Produk`;
    });
    if (foundCountEl) foundCountEl.textContent = `${filtered.length} produk ditemukan`;

    if (!isCashier) {
      const avgVal =
        all.length === 0
          ? "0%"
          : `${(all.reduce((s, p) => s + C.calculateMargin(p.offlinePrice, p.hppPerPortion).marginPercent, 0) / all.length).toFixed(1)}%`;
      if (avgEl) avgEl.textContent = avgVal;
      document.querySelectorAll(".prod-margin-mirror").forEach((el) => {
        el.textContent = avgVal;
      });
      const bomCount = all.filter((p) => Array.isArray(p.bom) && p.bom.length > 0).length;
      const evalCount = all.filter(
        (p) => C.calculateMargin(p.offlinePrice, p.hppPerPortion).status.tone !== "green"
      ).length;
      if (bomCountEl) bomCountEl.textContent = String(bomCount);
      if (evalCountEl) evalCountEl.textContent = `${evalCount} Produk`;
    }

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="netto-card p-6 text-center space-y-2">
          <p class="text-sm font-bold text-[#142B50]">Belum ada produk terdaftar</p>
          <p class="text-xs text-[#64748B]">${
            isCashier
              ? "Produk aktif yang ditambahkan oleh Pemilik atau Keuangan akan tampil di sini."
              : "Tambahkan produk &amp; susun resep (BOM) untuk menghitung HPP otomatis dan menampilkannya di Kasir POS."
          }</p>
          ${
            isCashier
              ? ""
              : `<button type="button" onclick="openCreateProductForm()"
                  class="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F0A522] text-[#142B50] text-xs font-bold">
                  <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                  <span>Tambah Produk</span>
                </button>`
          }
        </div>`;
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    if (isCashier) {
      listEl.innerHTML = filtered
        .map(
          (p) => `
          <div class="product-card netto-card p-3.5">
            <div class="flex items-center gap-3">
              <img src="${escapeHtml(p.photoUrl)}" alt="${escapeHtml(p.name)}"
                class="w-14 h-14 rounded-xl object-cover shrink-0 border border-[#E6EAF1]" />
              <div class="flex-1 min-w-0">
                <h3 class="text-[14.5px] font-bold text-[#0F172A] truncate">${escapeHtml(p.name)}</h3>
                <p class="text-[11px] text-[#64748B]">${escapeHtml(p.sku)} &bull; ${escapeHtml(p.category)}</p>
                <p class="text-[15px] font-extrabold text-[#142B50] tabular-nums mt-1">${formatRp(p.offlinePrice)}</p>
              </div>
              <span class="px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#16A36A] text-[10.5px] font-bold shrink-0">Aktif</span>
            </div>
          </div>`
        )
        .join("");
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    listEl.innerHTML = filtered
      .map((p) => {
        const pricing = C.calculateChannelPricing({
          hppPerPortion: p.hppPerPortion,
          offlinePrice: p.offlinePrice,
          onlineCommissionPercent: p.onlineCommissionPercent || 25,
          roundOnlineStep: 100,
        });
        const badgeCls =
          pricing.offline.status.tone === "green"
            ? "bg-[#DCFCE7] text-[#16A36A]"
            : pricing.offline.status.tone === "amber"
              ? "bg-[#FEF3C7] text-[#B45309]"
              : "bg-[#FEE2E2] text-[#DC2626]";
        return `
          <div class="product-card netto-card p-3.5">
            <div class="flex items-start gap-3">
              <img src="${escapeHtml(p.photoUrl)}" alt="${escapeHtml(p.name)}"
                class="w-14 h-14 rounded-xl object-cover shrink-0 border border-[#E6EAF1]" />
              <div class="flex-1 min-w-0">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <h3 class="text-[14.5px] font-bold text-[#0F172A] truncate">${escapeHtml(p.name)}</h3>
                    <p class="text-[11px] text-[#64748B]">${escapeHtml(p.sku)} &bull; ${escapeHtml(p.category)}</p>
                  </div>
                  <button type="button" onclick="toggleProductDetails(this)" class="text-[#64748B] hover:text-[#142B50] p-1">
                    <i data-lucide="chevron-down" class="w-4 h-4 netto-transition"></i>
                  </button>
                </div>
                <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p class="text-[15px] font-extrabold text-[#0F172A] tabular-nums">${formatRp(p.offlinePrice)}</p>
                    <p class="text-[10.5px] text-[#64748B] tabular-nums">HPP: ${formatRp(p.hppPerPortion)} &bull; Online: ${formatRp(pricing.online.recommendedPrice)}</p>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <span class="px-2 py-0.5 rounded-full text-[10.5px] font-bold ${p.isActive !== false ? "bg-[#DCFCE7] text-[#16A36A]" : "bg-[#F1F5F9] text-[#64748B]"}">
                      ${p.isActive !== false ? "Aktif" : "Nonaktif"}
                    </span>
                    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${badgeCls}">
                      ${pricing.offline.marginPercentRounded}% &bull; ${pricing.offline.status.label}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div class="prod-details hidden mt-3 pt-3 border-t border-[#E6EAF1] space-y-2.5 text-xs">
              <div class="grid grid-cols-3 gap-2 bg-[#F8FAFC] rounded-xl p-2.5">
                <div>
                  <p class="text-[10px] text-[#64748B]">Harga Offline</p>
                  <p class="font-bold text-[#0F172A] tabular-nums">${formatRp(p.offlinePrice)}</p>
                </div>
                <div>
                  <p class="text-[10px] text-[#64748B]">HPP / Porsi</p>
                  <p class="font-bold text-[#0F172A] tabular-nums">${formatRp(p.hppPerPortion)}</p>
                </div>
                <div>
                  <p class="text-[10px] text-[#64748B]">Laba Offline</p>
                  <p class="font-extrabold text-[#16A36A] tabular-nums">${formatRp(pricing.offline.netProfit)}</p>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" onclick="openProductRecipe('${p.id}')"
                  class="flex-1 py-2 rounded-xl bg-[#F4F6FA] text-[#142B50] font-bold hover:bg-[#E6EAF1] cursor-pointer">Lihat Resep</button>
                <button type="button" onclick="openEditProductForm('${p.id}')"
                  class="flex-1 py-2 rounded-xl bg-[#142B50] text-white font-bold hover:bg-[#0F2240] cursor-pointer">Edit Produk</button>
                <button type="button" onclick="deleteProduct('${p.id}')" title="Hapus Produk"
                  class="px-3.5 py-2 rounded-xl bg-[#FEE2E2] text-[#DC2626] font-bold hover:bg-[#FECACA] inline-flex items-center justify-center gap-1 cursor-pointer">
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  <span>Hapus</span>
                </button>
              </div>
            </div>
          </div>`;
      })
      .join("");
    if (window.lucide) window.lucide.createIcons();
  }

  let deletingProductId = null;

  function deleteProduct(id) {
    const user = getCurrentUser();
    const role = user ? normalizeRole(user.role) : "";
    if (role !== "owner" && role !== "finance") return;
    const prod = getBizProducts().find((p) => p.id === id);
    if (!prod) return;
    deletingProductId = id;
    const nameEl = document.getElementById("deleteProdName");
    if (nameEl) nameEl.textContent = prod.name;
    document.getElementById("deleteProdError")?.classList.add("hidden");
    document.getElementById("modalDeleteProduct")?.classList.remove("hidden");
    if (window.lucide) window.lucide.createIcons();
  }

  function closeDeleteProductModal() {
    deletingProductId = null;
    document.getElementById("modalDeleteProduct")?.classList.add("hidden");
  }

  async function confirmDeleteProduct() {
    const biz = getCurrentBusiness();
    const user = getCurrentUser();
    const role = user ? normalizeRole(user.role) : "";
    if (!biz || !deletingProductId || (role !== "owner" && role !== "finance")) return;
    const btn = document.getElementById("btnConfirmDeleteProd");
    const errBox = document.getElementById("deleteProdError");
    const errText = document.getElementById("deleteProdErrorText");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Menghapus...";
    }
    try {
      const db = getDb();
      const { data: usedRows, error: chkErr } = await db
        .from("sale_items")
        .select("id")
        .eq("product_id", deletingProductId)
        .limit(1);
      if (chkErr) throw chkErr;

      const { error: recDelErr } = await db
        .from("product_recipes")
        .delete()
        .eq("product_id", deletingProductId)
        .eq("business_id", biz.id);
      if (recDelErr) throw recDelErr;

      if (usedRows && usedRows.length > 0) {
        const { error: softErr } = await db
          .from("products")
          .update({ is_active: false })
          .eq("id", deletingProductId)
          .eq("business_id", biz.id);
        if (softErr) throw softErr;
      } else {
        try {
          await db
            .from("recipe_versions")
            .delete()
            .eq("product_id", deletingProductId)
            .eq("business_id", biz.id);
        } catch (_) {}
        const { error: delErr } = await db
          .from("products")
          .delete()
          .eq("id", deletingProductId)
          .eq("business_id", biz.id);
        if (delErr) throw delErr;
      }

      closeDeleteProductModal();
      await syncBusinessDataFromSupabase();
      renderAll();
    } catch (err) {
      console.error("Gagal menghapus produk:", err);
      if (errText) errText.textContent = `Gagal menghapus produk: ${err?.message || err}`;
      if (errBox) errBox.classList.remove("hidden");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Ya, Hapus";
      }
    }
  }

  function openProductRecipe(prodId) {
    const prod = getBizProducts().find((p) => p.id === prodId);
    if (!prod) return;
    activeRecipeProductId = prodId;
    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt("resepProdName", prod.name);
    setTxt("resepProdSku", prod.sku || "-");
    setTxt("resepProdCat", prod.category || "-");
    setTxt("resepProdPriceHero", formatRpCompact(prod.offlinePrice));
    const imgEl = document.getElementById("resepProdImg");
    if (imgEl) imgEl.src = prod.photoUrl;
    setTxt("resepHppValue", formatRpCompact(prod.hppPerPortion));
    setTxt("resepSellValue", formatRpCompact(prod.offlinePrice));
    const m = C.calculateMargin(prod.offlinePrice, prod.hppPerPortion);
    setTxt("resepMarginValue", `${formatRpCompact(m.profit)} (${m.marginPercentRounded}%)`);

    const bomBody = document.getElementById("resepBomRows");
    if (bomBody) {
      bomBody.innerHTML =
        prod.bom && prod.bom.length
          ? prod.bom
              .map(
                (b) => `
              <div class="py-2 flex items-center justify-between text-xs">
                <div>
                  <p class="font-bold text-[#142B50]">${escapeHtml(b.name)}</p>
                  <p class="text-[10.5px] text-[#64748B]">${b.dosageQty} ${escapeHtml(b.unit)} &times; ${formatRpDecimal(b.netUnitCost)}</p>
                </div>
                <span class="font-extrabold text-[#0F172A] tabular-nums">${formatRpCompact(Math.round(b.dosageQty * b.netUnitCost))}</span>
              </div>`
              )
              .join("")
          : `<p class="py-3 text-center text-xs text-[#64748B]">Belum ada komposisi bahan pada resep ini.</p>`;
    }
    navigateTo("view-resep");
  }

  function toggleEditRecipeMode() {
    if (activeRecipeProductId) openEditProductForm(activeRecipeProductId);
  }
  function openKonfirmasiResep() {
    navigateTo("view-konfirmasi-resep");
  }
  function saveResepConfirm() {
    navigateTo("view-resep");
  }
  const DEFAULT_PRODUCT_PHOTO =
    "https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=500&q=80";

  function updateProdPhotoStatusText() {
    const val = (document.getElementById("prodImageUrl")?.value || "").trim();
    const statusEl = document.getElementById("prodPhotoStatusText");
    if (!statusEl) return;
    statusEl.textContent =
      val && val !== DEFAULT_PRODUCT_PHOTO
        ? "Foto produk kustom siap disimpan."
        : "Menggunakan foto default produk.";
  }

  function handleProductPhotoFile(input) {
    const file = input?.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Pilih file gambar (JPG, PNG, atau WebP).");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 400;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
          const urlEl = document.getElementById("prodImageUrl");
          if (urlEl) urlEl.value = dataUrl;
          updateProdPhotoStatusText();
          recalculateProductHpp();
        }
      };
      img.src = String(e.target?.result || "");
    };
    reader.readAsDataURL(file);
  }

  function clearProductPhoto() {
    const urlEl = document.getElementById("prodImageUrl");
    const upEl = document.getElementById("prodPhotoUpload");
    const camEl = document.getElementById("prodPhotoCamera");
    if (urlEl) urlEl.value = "";
    if (upEl) upEl.value = "";
    if (camEl) camEl.value = "";
    updateProdPhotoStatusText();
    recalculateProductHpp();
  }

  function renderRecipeHistoryView() {
    const prod = getBizProducts().find((p) => p.id === activeRecipeProductId) || getBizProducts()[0];
    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    document.getElementById("riwayatRestoreStatus")?.classList.add("hidden");
    if (!prod) return;
    const imgEl = document.getElementById("riwayatProdImg");
    if (imgEl) imgEl.src = prod.photoUrl || DEFAULT_PRODUCT_PHOTO;
    setTxt("riwayatProdName", prod.name);
    setTxt("riwayatProdMeta", `SKU: ${prod.sku || "-"} • ${prod.category || "-"}`);
    setTxt("riwayatActiveHpp", Math.round(prod.hppPerPortion || 0).toLocaleString("id-ID"));
  }

  function restoreRecipeVersion(ver) {
    const prod = getBizProducts().find((p) => p.id === activeRecipeProductId) || getBizProducts()[0];
    const statusBox = document.getElementById("riwayatRestoreStatus");
    const statusText = document.getElementById("riwayatRestoreStatusText");
    const verEl = document.getElementById("riwayatActiveVersion");
    const changeEl = document.getElementById("riwayatChangeCount");
    const currentVer = verEl ? verEl.textContent.trim() : "V3";
    const nextNum = (parseInt(currentVer.replace(/\D/g, ""), 10) || 3) + 1;
    if (verEl) verEl.textContent = `V${nextNum}`;
    if (changeEl) changeEl.textContent = String((parseInt(changeEl.textContent, 10) || 0) + 1);
    if (statusText) {
      statusText.textContent = `Versi ${ver} untuk ${prod ? prod.name : "produk ini"} berhasil dipulihkan menjadi versi aktif V${nextNum} tanpa menghapus riwayat sebelumnya.`;
    }
    if (statusBox) {
      statusBox.classList.remove("hidden");
      statusBox.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
  function setResepChannel(channel) {
    const offBtn = document.getElementById("resepChanOffline");
    const onBtn = document.getElementById("resepChanOnline");
    if (offBtn && onBtn) {
      offBtn.className =
        channel === "offline"
          ? "px-3 py-1 rounded-full bg-white text-[#142B50] text-xs font-bold shadow-sm"
          : "px-3 py-1 rounded-full text-white/80 text-xs font-semibold";
      onBtn.className =
        channel === "online"
          ? "px-3 py-1 rounded-full bg-white text-[#142B50] text-xs font-bold shadow-sm"
          : "px-3 py-1 rounded-full text-white/80 text-xs font-semibold";
    }
    recalcResepSimulator();
  }
  function recalcResepSimulator() {
    const prod = getBizProducts().find((p) => p.id === activeRecipeProductId);
    if (!prod) return;
    const simInput = parseFloat(document.getElementById("resepSimPriceInput")?.value || String(prod.offlinePrice)) || prod.offlinePrice;
    const m = C.calculateMargin(simInput, prod.hppPerPortion);
    const estEl = document.getElementById("resepSimProfitEst");
    if (estEl) estEl.textContent = `${formatRpCompact(m.profit)} (${m.marginPercentRounded}%)`;
  }
  function toggleTimelineDetail(btn) {
    const detail = btn.closest(".netto-card")?.querySelector(".timeline-detail");
    if (detail) detail.classList.toggle("hidden");
  }
  function toggleConfirmRecipeBtn() {
    const cb = document.getElementById("confirmRecipeCheck");
    const btn = document.getElementById("btnConfirmSaveRecipe");
    if (btn && cb) {
      btn.disabled = !cb.checked;
      btn.classList.toggle("opacity-50", !cb.checked);
    }
  }
  function confirmAndSaveRecipeVersion() {
    alert("Perubahan resep & HPP versi terbaru berhasil dikonfirmasi.");
    navigateTo("view-resep");
  }

  // ===========================================================================
  // 10. KASIR POS -> SUPABASE `sales` & `sale_items` (locked_unit_hpp)
  // ===========================================================================
  function selectKasirChip(btn, cat) {
    activeKasirCategory = cat;
    document.querySelectorAll(".kasir-chip").forEach((c) => {
      c.className =
        "kasir-chip px-4 py-1.5 rounded-full text-xs font-semibold bg-white border border-[#E6EAF1] text-[#334155] shrink-0 netto-transition";
    });
    btn.className = "kasir-chip px-4 py-1.5 rounded-full text-xs font-semibold bg-[#0F172A] text-white shrink-0 netto-transition";
    renderKasirCatalog();
  }

  function filterKasirProducts() {
    renderKasirCatalog();
  }

  function renderKasirCatalog() {
    const grid = document.getElementById("kasirCatalogGrid");
    if (!grid) return;
    const all = getBizProducts().filter((p) => p.isActive !== false);
    const q = (document.getElementById("kasirSearch")?.value || "").trim().toLowerCase();

    const filtered = all.filter((p) => {
      const catOk = activeKasirCategory === "Semua" || p.category === activeKasirCategory;
      const qOk = !q || p.name.toLowerCase().includes(q);
      return catOk && qOk;
    });

    const countEl = document.getElementById("kasirProdCount");
    if (countEl) countEl.textContent = `${filtered.length} produk`;

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="col-span-2 netto-card p-6 text-center space-y-1.5">
          <p class="text-sm font-bold text-[#142B50]">Belum ada produk tersedia</p>
          <p class="text-xs text-[#64748B]">Produk yang ditambahkan Pemilik/Keuangan pada menu Produk &amp; HPP akan otomatis tampil di sini.</p>
        </div>`;
      return;
    }

    grid.innerHTML = filtered
      .map(
        (p) => `
        <div class="kasir-prod-card netto-card p-2.5 flex flex-col justify-between">
          <div>
            <img src="${escapeHtml(p.photoUrl)}" alt="${escapeHtml(p.name)}"
              class="w-full h-28 rounded-xl object-cover border border-[#E6EAF1]" />
            <p class="text-[13.5px] font-bold text-[#0F172A] mt-2 truncate">${escapeHtml(p.name)}</p>
            <p class="text-[10.5px] text-[#64748B]">${escapeHtml(p.sku)}</p>
            <p class="kasir-prod-price text-[14.5px] font-extrabold text-[#142B50] tabular-nums mt-1">${formatRpCompact(p.offlinePrice)}</p>
          </div>
          <button type="button" onclick="addKasirItem('${p.id}')"
            class="mt-2.5 w-full py-2 rounded-xl bg-[#F0A522] hover:bg-[#DC9214] text-[#142B50] font-bold text-xs inline-flex items-center justify-center gap-1 netto-transition">
            <i data-lucide="plus" class="w-3.5 h-3.5"></i>
            <span>Tambah</span>
          </button>
        </div>`
      )
      .join("");
    if (window.lucide) window.lucide.createIcons();
  }

  function addKasirItem(productId) {
    const prod = getBizProducts().find((p) => p.id === productId);
    if (!prod) return;
    const existing = cart.find((i) => i.productId === prod.id);
    if (existing) existing.qty += 1;
    else {
      cart.push({
        productId: prod.id,
        name: prod.name,
        price: prod.offlinePrice,
        unitHpp: prod.hppPerPortion || 0,
        qty: 1,
      });
    }
    renderCart();
  }

  function updateCartQty(idx, delta) {
    if (!cart[idx]) return;
    cart[idx].qty += delta;
    if (cart[idx].qty <= 0) cart.splice(idx, 1);
    renderCart();
  }

  function clearCart() {
    cart = [];
    renderCart();
  }

  function onKasirDiscountPercentInput() {
    const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const pct = Math.max(0, Math.min(100, parseFloat(document.getElementById("kasirDiscountPercentInput")?.value || "0") || 0));
    const discRp = Math.round(subtotal * (pct / 100));
    const discEl = document.getElementById("kasirDiscountInput");
    if (discEl) discEl.value = discRp > 0 ? discRp.toLocaleString("id-ID") : "0";
    renderCart();
  }

  function onKasirDiscountRpInput() {
    const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const discRp = parseIdNumber(document.getElementById("kasirDiscountInput")?.value);
    const pctEl = document.getElementById("kasirDiscountPercentInput");
    if (pctEl) {
      const pct = subtotal > 0 ? Math.min(100, Math.round((discRp / subtotal) * 1000) / 10) : 0;
      pctEl.value = String(pct);
    }
    renderCart();
  }

  function getKasirTotals() {
    const discountInput = parseIdNumber(document.getElementById("kasirDiscountInput")?.value);
    const pbjtEnabled = Boolean(document.getElementById("pbjtEnabled")?.checked);
    const pbjtRatePercent = parseFloat(document.getElementById("pbjtRateInput")?.value || "0");
    return C.calculatePosTotals({
      items: cart,
      discountAmount: discountInput,
      pbjtEnabled,
      pbjtRatePercent,
    });
  }

  let activeOpenBillId = null;
  let activeOpenBillMode = null; // 'append' | 'settle' | null
  let kasirWorkspaceTab = "pos";

  function switchKasirWorkspaceTab(tab) {
    kasirWorkspaceTab = tab === "tables" ? "tables" : "pos";
    const posPanel = document.getElementById("kasirPosPanel");
    const tablesPanel = document.getElementById("kasirActiveTablesPanel");
    const btnPos = document.getElementById("btnTabKasirPos");
    const btnTables = document.getElementById("btnTabKasirTables");
    const activeCls = "px-4 py-2 rounded-xl text-xs font-bold bg-[#142B50] text-white shadow-xs cursor-pointer netto-transition inline-flex items-center gap-1.5";
    const inactiveCls = "px-4 py-2 rounded-xl text-xs font-bold text-[#64748B] hover:text-[#142B50] cursor-pointer netto-transition inline-flex items-center gap-1.5";
    if (posPanel) {
      posPanel.classList.toggle("hidden", kasirWorkspaceTab !== "pos");
      posPanel.style.display = kasirWorkspaceTab === "pos" ? "" : "none";
    }
    if (tablesPanel) {
      tablesPanel.classList.toggle("hidden", kasirWorkspaceTab !== "tables");
      tablesPanel.style.display = kasirWorkspaceTab === "tables" ? "" : "none";
    }
    if (btnPos) btnPos.className = kasirWorkspaceTab === "pos" ? activeCls : inactiveCls;
    if (btnTables) btnTables.className = kasirWorkspaceTab === "tables" ? activeCls : inactiveCls;
    if (kasirWorkspaceTab === "tables") renderActiveTablesAndKitchen();
    if (window.lucide) window.lucide.createIcons();
  }

  function updateAppendBanner() {
    const banner = document.getElementById("kasirAppendBanner");
    const textEl = document.getElementById("kasirAppendBannerText");
    if (!banner) return;
    if (activeOpenBillId && activeOpenBillMode === "append") {
      const bill = getBizTransactions().find((t) => t.id === activeOpenBillId);
      if (textEl && bill) {
        textEl.textContent = `Menambah pesanan ke ${bill.tableNumber} (${bill.invoiceNo}) • Tagihan saat ini: ${formatRpCompact(bill.grandTotal)}`;
      }
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  function cancelAppendOpenBill() {
    activeOpenBillId = null;
    activeOpenBillMode = null;
    updateAppendBanner();
  }

  function goToKasirStep(step) {
    if (step === "method") {
      const isSettling = Boolean(activeOpenBillId && activeOpenBillMode === "settle");
      if (!isSettling && cart.length === 0) {
        const err = document.getElementById("kasirCartError");
        if (err) {
          err.textContent = "Keranjang masih kosong. Tambahkan produk terlebih dahulu.";
          err.classList.remove("hidden");
        }
        return;
      }
      if (!isSettling) {
        activeOpenBillId = null;
        activeOpenBillMode = null;
        updateAppendBanner();
      }
      document.getElementById("kasirCartError")?.classList.add("hidden");
    }
    if (step === "cart" && activeOpenBillMode === "settle") {
      activeOpenBillId = null;
      activeOpenBillMode = null;
      updateAppendBanner();
    }

    ["kasirStepCart", "kasirStepMethod", "kasirStepDetail", "kasirStepSuccess", "kasirStepReceipt"].forEach((id) => {
      document.getElementById(id)?.classList.add("hidden");
    });

    const map = {
      cart: "kasirStepCart",
      method: "kasirStepMethod",
      detail: "kasirStepDetail",
      success: "kasirStepSuccess",
      receipt: "kasirStepReceipt",
    };
    document.getElementById(map[step])?.classList.remove("hidden");
  }

  function selectPayCard(labelEl, method) {
    kasirPayment = method;
    document.querySelectorAll("#payMethodCards .pay-method-card").forEach((el) => {
      el.className =
        "pay-method-card flex items-center justify-between p-3.5 rounded-2xl border border-[#E6EAF1] bg-white cursor-pointer hover:border-[#142B50]/30 netto-transition";
    });
    if (labelEl) {
      labelEl.className =
        "pay-method-card flex items-center justify-between p-3.5 rounded-2xl border-2 border-[#F0A522] bg-[#FEF3C7]/20 cursor-pointer netto-transition";
    }
  }

  let qrisTimerInterval = null;
  let pendingOwnerQrisImage = null;

  function getQrisStorageKey() {
    const biz = getCurrentBusiness();
    return biz ? `netto_qris_${biz.id}` : "netto_qris_default";
  }

  function getBizQrisSettings() {
    try {
      const raw = localStorage.getItem(getQrisStorageKey());
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          imageDataUrl: parsed.imageDataUrl || "",
          codeText: parsed.codeText || "",
          timerMinutes: Math.max(1, parseInt(parsed.timerMinutes, 10) || 15),
        };
      }
    } catch (_) {
      // ignore
    }
    return { imageDataUrl: "", codeText: "", timerMinutes: 15 };
  }

  function saveBizQrisSettings(settings) {
    localStorage.setItem(getQrisStorageKey(), JSON.stringify(settings));
  }

  function renderOwnerQrisSettings() {
    const settings = getBizQrisSettings();
    pendingOwnerQrisImage = settings.imageDataUrl;
    const box = document.getElementById("ownerQrisPreviewBox");
    const codeEl = document.getElementById("ownerQrisCodeText");
    const minEl = document.getElementById("ownerQrisMinutes");
    document.getElementById("ownerQrisSavedStatus")?.classList.add("hidden");

    if (box) {
      box.innerHTML = settings.imageDataUrl
        ? `<img src="${settings.imageDataUrl}" alt="QRIS Toko" class="w-full h-full object-contain rounded-lg" />`
        : `<span class="text-[10.5px] text-[#94A3B8]">Belum ada QRIS</span>`;
    }
    if (codeEl) codeEl.value = settings.codeText || "";
    if (minEl) minEl.value = settings.timerMinutes || 15;
  }

  function handleOwnerQrisUpload(input) {
    const user = getCurrentUser();
    if (!user || normalizeRole(user.role) !== "owner") return;
    const file = input?.files?.[0];
    if (!file || !file.type.startsWith("image/")) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 480;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          pendingOwnerQrisImage = canvas.toDataURL("image/png", 0.85);
          const box = document.getElementById("ownerQrisPreviewBox");
          if (box) {
            box.innerHTML = `<img src="${pendingOwnerQrisImage}" alt="QRIS Toko" class="w-full h-full object-contain rounded-lg" />`;
          }
        }
      };
      img.src = String(e.target?.result || "");
    };
    reader.readAsDataURL(file);
  }

  function clearOwnerQris() {
    const user = getCurrentUser();
    if (!user || normalizeRole(user.role) !== "owner") return;
    pendingOwnerQrisImage = "";
    const cur = getBizQrisSettings();
    saveBizQrisSettings({ ...cur, imageDataUrl: "" });
    const fileEl = document.getElementById("ownerQrisFile");
    if (fileEl) fileEl.value = "";
    renderOwnerQrisSettings();
  }

  function saveOwnerQrisSettings() {
    const user = getCurrentUser();
    if (!user || normalizeRole(user.role) !== "owner") return;
    const codeText = (document.getElementById("ownerQrisCodeText")?.value || "").trim();
    const timerMinutes = Math.max(1, Math.min(120, parseInt(document.getElementById("ownerQrisMinutes")?.value || "15", 10) || 15));
    const cur = getBizQrisSettings();
    const imageDataUrl = pendingOwnerQrisImage !== null ? pendingOwnerQrisImage : cur.imageDataUrl;
    saveBizQrisSettings({ imageDataUrl, codeText, timerMinutes });
    const statusEl = document.getElementById("ownerQrisSavedStatus");
    if (statusEl) statusEl.classList.remove("hidden");
  }

  function getBankStorageKey() {
    const biz = getCurrentBusiness();
    return biz ? `netto_bank_${biz.id}` : "netto_bank_default";
  }

  function getBizBankSettings() {
    const biz = getCurrentBusiness();
    try {
      const raw = localStorage.getItem(getBankStorageKey());
      if (raw) {
        const p = JSON.parse(raw);
        return {
          bankName: p.bankName || "Bank BCA",
          accountNumber: p.accountNumber || "",
          accountHolder: p.accountHolder || (biz ? biz.name : "NETTO POS"),
        };
      }
    } catch (_) {
      // ignore
    }
    return { bankName: "Bank BCA", accountNumber: "", accountHolder: biz ? biz.name : "NETTO POS" };
  }

  function renderOwnerBankSettings() {
    const bank = getBizBankSettings();
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v;
    };
    setVal("ownerBankName", bank.bankName);
    setVal("ownerBankAccount", bank.accountNumber);
    setVal("ownerBankHolder", bank.accountHolder);
    document.getElementById("ownerBankSavedStatus")?.classList.add("hidden");
  }

  function saveOwnerBankSettings() {
    const user = getCurrentUser();
    if (!user || normalizeRole(user.role) !== "owner") return;
    const bankName = (document.getElementById("ownerBankName")?.value || "").trim() || "Bank BCA";
    const accountNumber = (document.getElementById("ownerBankAccount")?.value || "").trim();
    const accountHolder = (document.getElementById("ownerBankHolder")?.value || "").trim() || "-";
    localStorage.setItem(getBankStorageKey(), JSON.stringify({ bankName, accountNumber, accountHolder }));
    const st = document.getElementById("ownerBankSavedStatus");
    if (st) st.classList.remove("hidden");
  }

  function renderKasirBankPanel() {
    const bank = getBizBankSettings();
    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    setTxt("kasirBankName", bank.bankName || "Transfer Bank");
    setTxt("kasirBankAccount", bank.accountNumber || "Belum diatur Owner");
    setTxt("kasirBankHolder", bank.accountNumber ? `a.n. ${bank.accountHolder}` : "Minta Pemilik mengisi rekening di Profil");
    document.getElementById("bankCopyFeedback")?.classList.add("hidden");
  }

  function copyKasirBankAccount() {
    const bank = getBizBankSettings();
    const fb = document.getElementById("bankCopyFeedback");
    if (!bank.accountNumber) {
      if (fb) {
        fb.textContent = "Nomor rekening belum diisi oleh Pemilik di menu Profil.";
        fb.className = "text-[11px] font-bold text-[#DC2626]";
      }
      return;
    }
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(bank.accountNumber).catch(() => {});
    if (fb) {
      fb.textContent = `Nomor rekening ${bank.accountNumber} (${bank.bankName}) disalin.`;
      fb.className = "text-[11px] font-bold text-[#16A36A]";
    }
  }

  function stopQrisCountdown() {
    if (qrisTimerInterval) {
      clearInterval(qrisTimerInterval);
      qrisTimerInterval = null;
    }
  }

  function startQrisCountdown(minutes) {
    stopQrisCountdown();
    let remaining = Math.max(1, minutes) * 60;
    const timerEl = document.getElementById("qrisCountdownTimer");
    const renderTick = () => {
      if (!timerEl) return;
      const h = Math.floor(remaining / 3600);
      const m = Math.floor((remaining % 3600) / 60);
      const s = remaining % 60;
      timerEl.textContent = [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
    };
    renderTick();
    qrisTimerInterval = setInterval(() => {
      if (remaining > 0) {
        remaining -= 1;
        renderTick();
      } else {
        stopQrisCountdown();
      }
    }, 1000);
  }

  function renderKasirQrisPanel() {
    const user = getCurrentUser();
    const isOwner = user ? normalizeRole(user.role) === "owner" : false;
    const settings = getBizQrisSettings();
    const box = document.getElementById("kasirQrisDisplay");
    const editBtn = document.getElementById("btnKasirEditQris");
    document.getElementById("qrisCopyFeedback")?.classList.add("hidden");

    if (box) {
      if (settings.imageDataUrl) {
        box.innerHTML = `<img src="${settings.imageDataUrl}" alt="QRIS Pembayaran" class="w-40 h-40 object-contain rounded-xl" />`;
      } else {
        box.innerHTML = `<p class="text-[11px] text-[#64748B] max-w-[155px] leading-relaxed">${
          isOwner
            ? "QRIS belum diunggah. Klik tombol Edit QRIS di bawah untuk mengunggah."
            : "QRIS toko belum diunggah oleh Pemilik."
        }</p>`;
      }
    }
    if (editBtn) editBtn.classList.toggle("hidden", !isOwner);
    startQrisCountdown(settings.timerMinutes);
  }

  function copyKasirQrisCode() {
    const settings = getBizQrisSettings();
    const biz = getCurrentBusiness();
    const textToCopy = settings.codeText || (biz ? biz.business_code : "QRIS-NETTO");
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(textToCopy).catch(() => {});
    }
    const fb = document.getElementById("qrisCopyFeedback");
    if (fb) {
      fb.textContent = settings.codeText
        ? `Kode QR (${settings.codeText}) berhasil disalin.`
        : "Kode QR toko berhasil disalin.";
      fb.classList.remove("hidden");
    }
  }

  function proceedToPayDetail() {
    const activeBill = activeOpenBillId ? getBizTransactions().find((t) => t.id === activeOpenBillId) : null;
    const { grandTotal } = activeBill ? { grandTotal: activeBill.grandTotal } : getKasirTotals();
    const totalEl = document.getElementById("kasirDetailTotal");
    const titleEl = document.getElementById("kasirDetailHeaderTitle");
    if (totalEl) totalEl.textContent = formatRpCompact(grandTotal);
    if (titleEl) titleEl.textContent = `Pembayaran ${kasirPayment}`;
    document.getElementById("kasirCheckoutError")?.classList.add("hidden");
    const refWrap = document.getElementById("kasirPaymentRefWrap");
    if (refWrap) refWrap.classList.toggle("hidden", kasirPayment === "Tunai");
    const bankSenderWrap = document.getElementById("kasirBankSenderWrap");
    if (bankSenderWrap) bankSenderWrap.classList.toggle("hidden", kasirPayment !== "Transfer Bank");
    stopQrisCountdown();

    ["payDetailQris", "payDetailBank", "payDetailCash"].forEach((id) => {
      document.getElementById(id)?.classList.add("hidden");
    });
    if (kasirPayment === "QRIS") {
      document.getElementById("payDetailQris")?.classList.remove("hidden");
      renderKasirQrisPanel();
    } else if (kasirPayment === "Transfer Bank") {
      document.getElementById("payDetailBank")?.classList.remove("hidden");
      renderKasirBankPanel();
    } else {
      document.getElementById("payDetailCash")?.classList.remove("hidden");
      const cashInp = document.getElementById("kasirCashReceived");
      if (cashInp && (!cashInp.value || parseIdNumber(cashInp.value) === 0)) {
        cashInp.value = Math.round(grandTotal).toLocaleString("id-ID");
      }
      updateCashChange();
    }
    goToKasirStep("detail");
  }

  function renderCart() {
    const list = document.getElementById("cartItemsList");
    if (!list) return;

    const totals = getKasirTotals();
    const countEl = document.getElementById("cartItemCount");
    const headerCount = document.getElementById("kasirHeaderCount");
    if (countEl) countEl.textContent = `${totals.totalQty} item`;
    if (headerCount) headerCount.textContent = `${totals.totalQty}`;

    if (cart.length === 0) {
      list.innerHTML = `<p class="py-4 text-center text-xs text-[#64748B]">Keranjang kosong. Pilih produk di katalog.</p>`;
    } else {
      list.innerHTML = cart
        .map(
          (i, idx) => `
          <div class="py-2.5 flex items-center justify-between gap-2">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-bold text-[#142B50] truncate">${escapeHtml(i.name)}</p>
              <p class="text-[11px] font-semibold text-[#64748B] tabular-nums">${formatRpCompact(i.price)} / pcs</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="updateCartQty(${idx}, -1)" class="w-6 h-6 rounded-full border border-[#E6EAF1] text-xs font-bold text-[#142B50] hover:bg-[#F4F6FA]">-</button>
              <span class="w-5 text-center text-xs font-bold tabular-nums">${i.qty}</span>
              <button type="button" onclick="updateCartQty(${idx}, 1)" class="w-6 h-6 rounded-full border border-[#E6EAF1] text-xs font-bold text-[#142B50] hover:bg-[#F4F6FA]">+</button>
              <button type="button" onclick="updateCartQty(${idx}, -${i.qty})" title="Hapus" class="ml-1 text-[#94A3B8] hover:text-[#DC2626]">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
            <span class="w-20 text-right text-xs font-extrabold text-[#142B50] tabular-nums">${formatRpCompact(i.price * i.qty)}</span>
          </div>`
        )
        .join("");
      if (window.lucide) window.lucide.createIcons();
    }

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt("cartSubtotalAmount", formatRpCompact(totals.subtotal));
    const discRow = document.getElementById("cartDiscountRow");
    if (discRow) {
      discRow.classList.toggle("hidden", totals.discount <= 0);
      setTxt("cartDiscountAmount", `-${formatRpCompact(totals.discount)}`);
    }
    setTxt(
      "cartPbjtLabel",
      totals.pbjtRatePercent > 0 ? `Pajak PBJT (${totals.pbjtRatePercent}%)` : "Pajak PBJT (Nonaktif)"
    );
    setTxt("cartTaxAmount", formatRpCompact(totals.pbjtAmount));
    setTxt("cartTotalAmount", formatRpCompact(totals.grandTotal));
  }

  function updateCashChange() {
    const { grandTotal } = getKasirTotals();
    const received = parseIdNumber(document.getElementById("kasirCashReceived")?.value);
    const change = received - grandTotal;
    const el = document.getElementById("kasirCashChange");
    if (!el) return;
    if (change < 0) {
      el.textContent = `Kurang ${formatRpCompact(Math.abs(change))}`;
      el.className = "text-sm font-extrabold text-[#DC2626] tabular-nums";
    } else {
      el.textContent = formatRpCompact(change);
      el.className = "text-sm font-extrabold text-[#16A36A] tabular-nums";
    }
  }

  let isSubmittingCheckout = false;

  function generateNextInvoiceNumber() {
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    const prefix = `INV-${ymd}-`;
    const todayTrx = getBizTransactions().filter((t) => String(t.invoiceNo || "").startsWith(prefix));
    let maxSeq = 0;
    todayTrx.forEach((t) => {
      const part = String(t.invoiceNo || "").slice(prefix.length);
      const n = parseInt(part, 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    });
    return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
  }

  const SALES_EXT_COLS = ["table_number", "payment_status", "order_status", "note", "payment_ref"];

  function getSalesMetaMap(bizId) {
    try {
      const raw = localStorage.getItem(`netto_sales_meta_${bizId}`);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveSaleMeta(bizId, saleId, partialMeta) {
    if (!bizId || !saleId) return;
    const map = getSalesMetaMap(bizId);
    map[saleId] = { ...(map[saleId] || {}), ...partialMeta };
    localStorage.setItem(`netto_sales_meta_${bizId}`, JSON.stringify(map));
  }

  function stripExtSaleCols(payload) {
    const clean = { ...payload };
    SALES_EXT_COLS.forEach((k) => delete clean[k]);
    return clean;
  }

  function isSchemaColError(err) {
    const msg = String(err?.message || "").toLowerCase();
    return err?.code === "PGRST204" || msg.includes("schema cache") || msg.includes("column");
  }

  function extractMissingColumnName(err) {
    const msg = String(err?.message || "");
    const m = msg.match(/'([^']+)'\s+column/i) || msg.match(/column\s+"?([a-z0-9_]+)"?/i);
    return m ? m[1] : null;
  }

  async function insertSaleResilient(db, bizId, payload) {
    let attemptPayload = { ...payload };
    let usedFallback = false;
    for (let i = 0; i <= SALES_EXT_COLS.length; i += 1) {
      const { data, error } = await db.from("sales").insert([attemptPayload]).select().single();
      if (!error) {
        saveSaleMeta(bizId, data.id, { ...payload, _fallback: usedFallback });
        return data;
      }
      if (!isSchemaColError(error)) throw error;
      usedFallback = true;
      const missingCol = extractMissingColumnName(error);
      if (missingCol && Object.prototype.hasOwnProperty.call(attemptPayload, missingCol)) {
        delete attemptPayload[missingCol];
      } else {
        attemptPayload = stripExtSaleCols(attemptPayload);
      }
    }
    const { data: finalData, error: finalErr } = await db
      .from("sales")
      .insert([stripExtSaleCols(payload)])
      .select()
      .single();
    if (finalErr) throw finalErr;
    saveSaleMeta(bizId, finalData.id, { ...payload, _fallback: true });
    return finalData;
  }

  async function updateSaleResilient(db, bizId, saleId, payload) {
    saveSaleMeta(bizId, saleId, payload);
    let attemptPayload = { ...payload };
    for (let i = 0; i <= SALES_EXT_COLS.length; i += 1) {
      if (Object.keys(attemptPayload).length === 0) return;
      const { error } = await db.from("sales").update(attemptPayload).eq("id", saleId).eq("business_id", bizId);
      if (!error) return;
      if (!isSchemaColError(error)) throw error;
      const missingCol = extractMissingColumnName(error);
      if (missingCol && Object.prototype.hasOwnProperty.call(attemptPayload, missingCol)) {
        delete attemptPayload[missingCol];
      } else {
        attemptPayload = stripExtSaleCols(attemptPayload);
      }
    }
  }

  async function lockCartItemsHpp(db, items) {
    const prodIds = items.map((i) => i.productId);
    const { data: prodHppRows, error: hppErr } = await db.from("products").select("id, total_hpp").in("id", prodIds);
    if (hppErr) throw hppErr;
    const hppMap = new Map((prodHppRows || []).map((r) => [r.id, Number(r.total_hpp) || 0]));
    return items.map((i) => {
      const lockedHpp = hppMap.has(i.productId) ? hppMap.get(i.productId) : i.unitHpp || 0;
      return {
        productId: i.productId,
        name: i.name,
        qty: i.qty,
        unitPrice: i.price,
        lockedUnitHpp: lockedHpp,
        subtotalPrice: i.price * i.qty,
        subtotalHpp: lockedHpp * i.qty,
      };
    });
  }

  async function saveOpenBill() {
    if (isSubmittingCheckout) return;
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz) return;

    const errBox = document.getElementById("kasirCartError");
    if (cart.length === 0) {
      if (errBox) {
        errBox.textContent = "Keranjang masih kosong. Pilih menu sebelum menyimpan Open Bill.";
        errBox.classList.remove("hidden");
      }
      return;
    }
    if (errBox) errBox.classList.add("hidden");

    const tableNumber = document.getElementById("kasirTableSelect")?.value || "Takeaway";
    const note = (document.getElementById("kasirOrderNote")?.value || "").trim();
    const totals = getKasirTotals();
    const btn = document.getElementById("btnSaveOpenBill");
    const origBtnHtml = btn ? btn.innerHTML : "";
    isSubmittingCheckout = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Menyimpan...";
    }

    try {
      const db = getDb();
      const lockedItems = await lockCartItemsHpp(db, cart);
      const addedHpp = lockedItems.reduce((s, i) => s + i.subtotalHpp, 0);
      const addedProfit = C.calculateTransactionProfit({
        netSales: totals.netAfterDiscount,
        historicalHpp: addedHpp,
        commissionAmount: 0,
        otherVariableCosts: 0,
      });

      const existingBill =
        (activeOpenBillId && activeOpenBillMode === "append"
          ? getBizTransactions().find((t) => t.id === activeOpenBillId && t.paymentStatus === "unpaid")
          : null) ||
        (tableNumber !== "Takeaway"
          ? getBizTransactions().find((t) => t.tableNumber === tableNumber && t.paymentStatus === "unpaid")
          : null);

      let targetSaleId = existingBill ? existingBill.id : null;
      let savedInvoiceNo = existingBill ? existingBill.invoiceNo : "";
      let savedCreatedAt = existingBill ? existingBill.createdAt : new Date().toISOString();
      if (existingBill) {
        const mergedNote = [existingBill.note, note].filter(Boolean).join(" | ");
        await updateSaleResilient(db, biz.id, existingBill.id, {
          total_revenue: existingBill.grandTotal + totals.grandTotal,
          total_hpp: (existingBill.totalHpp || 0) + addedHpp,
          net_profit: (existingBill.profit || 0) + addedProfit,
          order_status: "preparing",
          note: mergedNote,
        });
        saveSaleMeta(biz.id, existingBill.id, {
          subtotal: (existingBill.subtotal || 0) + totals.subtotal,
          discount: (existingBill.discount || 0) + totals.discount,
          pbjt_rate: totals.pbjtRatePercent || existingBill.pbjtRate || 0,
          pbjt_amount: (existingBill.pbjtAmount || 0) + totals.pbjtAmount,
        });
      } else {
        savedInvoiceNo = generateNextInvoiceNumber();
        const saleRow = await insertSaleResilient(db, biz.id, {
          business_id: biz.id,
          cashier_id: user.id,
          invoice_number: savedInvoiceNo,
          channel: "offline",
          table_number: tableNumber,
          payment_status: "unpaid",
          order_status: "preparing",
          payment_method: "Tunai",
          total_revenue: totals.grandTotal,
          total_hpp: addedHpp,
          net_profit: addedProfit,
          cash_received: 0,
          change_amount: 0,
          note,
        });
        targetSaleId = saleRow.id;
        savedCreatedAt = saleRow.created_at || savedCreatedAt;
        saveSaleMeta(biz.id, saleRow.id, {
          subtotal: totals.subtotal,
          discount: totals.discount,
          pbjt_rate: totals.pbjtRatePercent,
          pbjt_amount: totals.pbjtAmount,
        });
      }

      const saleItemRows = lockedItems.map((i) => ({
        business_id: biz.id,
        sale_id: targetSaleId,
        product_id: i.productId,
        product_name: i.name,
        qty: i.qty,
        unit_price: i.unitPrice,
        locked_unit_hpp: i.lockedUnitHpp,
        subtotal_revenue: i.subtotalPrice,
        subtotal_profit: i.subtotalPrice - i.subtotalHpp,
      }));
      const { error: itemsErr } = await db.from("sale_items").insert(saleItemRows);
      if (itemsErr) throw itemsErr;

      // Update optimistik ke runtime.transactions agar kartu meja langsung tampil seketika
      if (existingBill) {
        existingBill.grandTotal += totals.grandTotal;
        existingBill.subtotal = (existingBill.subtotal || 0) + totals.subtotal;
        existingBill.discount = (existingBill.discount || 0) + totals.discount;
        existingBill.pbjtAmount = (existingBill.pbjtAmount || 0) + totals.pbjtAmount;
        existingBill.orderStatus = "preparing";
        existingBill.note = [existingBill.note, note].filter(Boolean).join(" | ");
        existingBill.items = [...(existingBill.items || []), ...lockedItems];
      } else {
        runtime.transactions.unshift({
          id: targetSaleId,
          businessId: biz.id,
          invoiceNo: savedInvoiceNo,
          cashierId: user.id,
          cashierName: user.name,
          channel: "offline",
          tableNumber,
          paymentStatus: "unpaid",
          orderStatus: "preparing",
          paymentMethod: "Tunai",
          paymentRef: "",
          senderBank: "",
          items: lockedItems,
          subtotal: totals.subtotal,
          discount: totals.discount,
          pbjtRate: totals.pbjtRatePercent,
          pbjtAmount: totals.pbjtAmount,
          grandTotal: totals.grandTotal,
          totalHpp: normalizeRole(user.role) === "cashier" ? 0 : addedHpp,
          profit: normalizeRole(user.role) === "cashier" ? 0 : addedProfit,
          cashReceived: 0,
          cashChange: 0,
          note,
          createdAt: savedCreatedAt,
        });
      }

      cart = [];
      activeOpenBillId = null;
      activeOpenBillMode = null;
      updateAppendBanner();
      const noteEl = document.getElementById("kasirOrderNote");
      if (noteEl) noteEl.value = "";
      const discEl = document.getElementById("kasirDiscountInput");
      if (discEl) discEl.value = "0";
      const discPctEl = document.getElementById("kasirDiscountPercentInput");
      if (discPctEl) discPctEl.value = "0";

      renderCart();
      renderKasirHistory();
      renderActiveTablesAndKitchen();
      switchKasirWorkspaceTab("tables");
      const okBanner = document.getElementById("activeTablesSuccess");
      if (okBanner) {
        okBanner.textContent = `Open Bill untuk ${tableNumber} berhasil disimpan ke Meja Aktif & Dapur.`;
        okBanner.classList.remove("hidden");
      }
      document.getElementById("kasirActiveTablesPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      await syncBusinessDataFromSupabase();
      renderActiveTablesAndKitchen();
      renderKasirHistory();
    } catch (err) {
      console.error("Gagal menyimpan Open Bill:", {
        message: err?.message,
        code: err?.code,
        details: err?.details,
        hint: err?.hint,
        raw: err,
      });
      if (errBox) {
        errBox.textContent = `Gagal menyimpan Open Bill: ${err?.message || err}`;
        errBox.classList.remove("hidden");
        errBox.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    } finally {
      isSubmittingCheckout = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origBtnHtml;
        if (window.lucide) window.lucide.createIcons();
      }
    }
  }

  async function toggleOrderKitchenStatus(saleId, nextStatus) {
    const biz = getCurrentBusiness();
    if (!biz) return;
    const errEl = document.getElementById("activeTablesError");
    if (errEl) errEl.classList.add("hidden");
    try {
      const db = getDb();
      await updateSaleResilient(db, biz.id, saleId, { order_status: nextStatus });
      const targetTrx = runtime.transactions.find((t) => t.id === saleId);
      if (targetTrx) targetTrx.orderStatus = nextStatus;
      renderActiveTablesAndKitchen();
      await syncBusinessDataFromSupabase();
      renderActiveTablesAndKitchen();
    } catch (err) {
      console.error("Gagal mengubah status dapur:", err);
      if (errEl) {
        errEl.textContent = `Gagal memperbarui status dapur: ${err?.message || err}`;
        errEl.classList.remove("hidden");
      }
    }
  }

  function loadOpenBillToCartForAppend(saleId) {
    const bill = getBizTransactions().find((t) => t.id === saleId && t.paymentStatus === "unpaid");
    if (!bill) return;
    activeOpenBillId = saleId;
    activeOpenBillMode = "append";
    const tableSel = document.getElementById("kasirTableSelect");
    if (tableSel) tableSel.value = bill.tableNumber || "Takeaway";
    cart = [];
    renderCart();
    updateAppendBanner();
    switchKasirWorkspaceTab("pos");
    goToKasirStep("cart");
  }

  function openSettleBillModal(saleId) {
    const bill = getBizTransactions().find((t) => t.id === saleId && t.paymentStatus === "unpaid");
    if (!bill) return;
    activeOpenBillId = saleId;
    activeOpenBillMode = "settle";
    const tableSel = document.getElementById("kasirTableSelect");
    if (tableSel) tableSel.value = bill.tableNumber || "Takeaway";
    switchKasirWorkspaceTab("pos");
    goToKasirStep("method");
    document.getElementById("kasirStepMethod")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  let activeTablesFilter = "all";

  function setActiveTablesFilter(filter, btn) {
    activeTablesFilter = filter || "all";
    document.querySelectorAll(".tables-filter-chip").forEach((el) => {
      el.className =
        "tables-filter-chip min-h-[34px] px-3.5 py-1 rounded-full text-xs font-semibold bg-white border border-[#E6EAF1] text-[#334155] shrink-0 cursor-pointer netto-transition";
    });
    if (btn) {
      btn.className =
        "tables-filter-chip min-h-[34px] px-3.5 py-1 rounded-full text-xs font-bold bg-[#142B50] text-white shrink-0 cursor-pointer netto-transition";
    }
    renderActiveTablesAndKitchen();
  }

  function selectTableAndStartOrder(tableName) {
    const sel = document.getElementById("kasirTableSelect");
    if (sel) sel.value = tableName || "Takeaway";
    activeOpenBillId = null;
    activeOpenBillMode = null;
    updateAppendBanner();
    switchKasirWorkspaceTab("pos");
    goToKasirStep("cart");
  }

  async function refreshKasirTablesFromSupabase() {
    await syncBusinessDataFromSupabase();
    renderActiveTablesAndKitchen();
    renderKasirHistory();
  }

  function renderActiveTablesAndKitchen() {
    const listEl = document.getElementById("activeTablesList");
    const badgeEl = document.getElementById("kasirActiveTablesBadge");
    const gridEl = document.getElementById("kasirTableGridMap");
    const allActive = getBizTransactions().filter(
      (t) => t.paymentStatus === "unpaid" || t.orderStatus === "preparing"
    );
    const unpaidBills = allActive.filter((t) => t.paymentStatus === "unpaid");
    const kitchenQueue = allActive.filter((t) => t.orderStatus === "preparing");
    const openBillSum = unpaidBills.reduce((s, t) => s + (Number(t.grandTotal) || 0), 0);

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt("tablesOccupiedCount", `${unpaidBills.length} Meja`);
    setTxt("kitchenQueueCount", `${kitchenQueue.length} Pesanan`);
    setTxt("openBillTotalAmount", formatRpCompact(openBillSum));

    if (badgeEl) {
      badgeEl.textContent = String(allActive.length);
      badgeEl.classList.toggle("hidden", allActive.length === 0);
    }

    if (gridEl) {
      const tableNames = ["Takeaway", ...Array.from({ length: 15 }, (_, idx) => `Meja ${String(idx + 1).padStart(2, "0")}`)];
      gridEl.innerHTML = tableNames
        .map((tbl) => {
          const activeOnTable = allActive.find((t) => t.tableNumber === tbl);
          if (!activeOnTable) {
            return `
              <button type="button" onclick="selectTableAndStartOrder('${tbl}')"
                class="p-2 rounded-xl border border-[#E6EAF1] bg-[#F8FAFC] hover:border-[#142B50] text-left cursor-pointer netto-transition">
                <div class="flex items-center justify-between gap-1">
                  <span class="text-[11px] font-extrabold text-[#142B50] truncate">${escapeHtml(tbl)}</span>
                  <span class="w-2 h-2 rounded-full bg-[#16A36A] shrink-0"></span>
                </div>
                <p class="text-[10px] text-[#64748B] mt-0.5">Kosong</p>
              </button>`;
          }
          const isUnpaid = activeOnTable.paymentStatus === "unpaid";
          const isPrep = activeOnTable.orderStatus === "preparing";
          return `
            <button type="button" onclick="${isUnpaid ? `openSettleBillModal('${activeOnTable.id}')` : `toggleOrderKitchenStatus('${activeOnTable.id}', 'served')`}"
              class="p-2 rounded-xl border-2 ${isUnpaid ? "border-[#DC2626]/40 bg-[#FEF2F2]" : "border-[#F0A522]/50 bg-[#FEF3C7]/40"} text-left cursor-pointer netto-transition">
              <div class="flex items-center justify-between gap-1">
                <span class="text-[11px] font-extrabold text-[#142B50] truncate">${escapeHtml(tbl)}</span>
                <span class="w-2 h-2 rounded-full ${isUnpaid ? "bg-[#DC2626]" : "bg-[#F0A522]"} shrink-0"></span>
              </div>
              <p class="text-[10px] font-bold ${isUnpaid ? "text-[#DC2626]" : "text-[#B45309]"} tabular-nums truncate mt-0.5">
                ${isUnpaid ? formatRpCompact(activeOnTable.grandTotal) : isPrep ? "Diproses" : "Siap"}
              </p>
            </button>`;
        })
        .join("");
    }

    if (!listEl) return;
    const activeOrders = allActive.filter((t) => {
      if (activeTablesFilter === "preparing") return t.orderStatus === "preparing";
      if (activeTablesFilter === "unpaid") return t.paymentStatus === "unpaid";
      return true;
    });

    if (activeOrders.length === 0) {
      listEl.innerHTML = `
        <div class="netto-card p-8 text-center space-y-2">
          <p class="text-sm font-bold text-[#142B50]">Belum ada meja aktif atau antrean dapur</p>
          <p class="text-xs text-[#64748B]">Pesanan dengan tombol <strong>Simpan Open Bill</strong> akan muncul di sini hingga selesai diantar dan dilunasi.</p>
        </div>`;
      return;
    }

    listEl.innerHTML = activeOrders
      .map((t) => {
        const isUnpaid = t.paymentStatus === "unpaid";
        const isPrep = t.orderStatus === "preparing";
        const nextStatus = isPrep ? "served" : "preparing";
        const itemsHtml = (t.items || [])
          .map(
            (i) =>
              `<div class="flex items-center justify-between text-xs py-1">
                <span class="font-semibold text-[#0F172A]">${i.qty}x ${escapeHtml(i.name)}</span>
                <span class="text-[#64748B] tabular-nums">${formatRpCompact(i.subtotalPrice)}</span>
              </div>`
          )
          .join("");
        return `
          <div class="netto-card p-4 space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <span class="px-2.5 py-0.5 rounded-lg bg-[#142B50] text-white text-xs font-extrabold">${escapeHtml(t.tableNumber)}</span>
                  <span class="text-xs font-bold text-[#64748B] tabular-nums">${escapeHtml(t.invoiceNo)}</span>
                </div>
                <p class="text-[11px] text-[#64748B] mt-1">Kasir: ${escapeHtml(t.cashierName)} &bull; ${new Date(t.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</p>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${isPrep ? "bg-[#FEF3C7] text-[#B45309]" : "bg-[#DCFCE7] text-[#16A36A]"}">
                  ${isPrep ? "Diproses Dapur" : "Sudah Diantar"}
                </span>
                <span class="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${isUnpaid ? "bg-[#FEE2E2] text-[#DC2626]" : "bg-[#E0E7FF] text-[#1D3178]"}">
                  ${isUnpaid ? "Belum Bayar" : "Lunas"}
                </span>
              </div>
            </div>

            <div class="rounded-xl bg-[#F8FAFC] border border-[#E6EAF1] p-3 divide-y divide-[#E6EAF1]">
              ${itemsHtml || `<p class="text-xs text-[#64748B]">Tidak ada rincian item.</p>`}
            </div>

            ${
              t.note
                ? `<p class="text-[11px] text-[#92400E] bg-[#FEF3C7]/60 rounded-lg px-2.5 py-1.5"><strong>Catatan:</strong> ${escapeHtml(t.note)}</p>`
                : ""
            }

            <div class="flex items-center justify-between pt-1 border-t border-[#E6EAF1]">
              <span class="text-xs font-semibold text-[#64748B]">Total Tagihan</span>
              <span class="text-base font-extrabold text-[#142B50] tabular-nums">${formatRpCompact(t.grandTotal)}</span>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button type="button" onclick="printKitchenTicketBt('${t.id}')"
                class="py-2 px-3 rounded-xl bg-[#142B50] hover:bg-[#0F2240] text-white text-xs font-bold cursor-pointer netto-transition inline-flex items-center gap-1">
                <i data-lucide="bluetooth" class="w-3.5 h-3.5"></i>
                <span>Cetak Dapur (BT)</span>
              </button>
              <button type="button" onclick="printKitchenTicket('${t.id}')"
                class="py-2 px-3 rounded-xl border border-[#E6EAF1] bg-[#F8FAFC] hover:bg-[#E6EAF1] text-xs font-bold text-[#142B50] cursor-pointer netto-transition inline-flex items-center gap-1">
                <i data-lucide="printer" class="w-3.5 h-3.5"></i>
                <span>Cetak 58mm</span>
              </button>
              <button type="button" onclick="toggleOrderKitchenStatus('${t.id}', '${nextStatus}')"
                class="flex-1 min-w-[130px] py-2 px-3 rounded-xl border border-[#E6EAF1] bg-white hover:bg-[#F8FAFC] text-xs font-bold text-[#142B50] cursor-pointer netto-transition">
                ${isPrep ? "Tandai Sudah Diantar" : "Kembalikan ke Diproses"}
              </button>
              ${
                isUnpaid
                  ? `<button type="button" onclick="loadOpenBillToCartForAppend('${t.id}')"
                      class="py-2 px-3 rounded-xl bg-[#E0E7FF] hover:bg-[#C7D2FE] text-xs font-bold text-[#1D3178] cursor-pointer netto-transition">
                      + Tambah Menu
                    </button>
                    <button type="button" onclick="openSettleBillModal('${t.id}')"
                      class="py-2 px-4 rounded-xl bg-[#F0A522] hover:bg-[#DC9214] text-xs font-extrabold text-[#142B50] cursor-pointer netto-transition">
                      Bayar / Lunasi
                    </button>`
                  : ""
              }
            </div>
          </div>`;
      })
      .join("");
  }

  async function completeCheckout() {
    if (isSubmittingCheckout) return;
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz) return;

    const errBox = document.getElementById("kasirCheckoutError");
    const isSettling = Boolean(activeOpenBillId && activeOpenBillMode === "settle");
    const settlingBill = isSettling ? getBizTransactions().find((t) => t.id === activeOpenBillId) : null;
    const totals = settlingBill
      ? {
          subtotal: settlingBill.subtotal,
          discount: settlingBill.discount || 0,
          pbjtRatePercent: settlingBill.pbjtRate || 0,
          pbjtAmount: settlingBill.pbjtAmount || 0,
          netAfterDiscount: settlingBill.subtotal - (settlingBill.discount || 0),
          grandTotal: settlingBill.grandTotal,
        }
      : getKasirTotals();

    if (!settlingBill && cart.length === 0) {
      if (errBox) {
        errBox.textContent = "Keranjang masih kosong. Tambahkan produk terlebih dahulu.";
        errBox.classList.remove("hidden");
      }
      return;
    }

    let cashReceived = totals.grandTotal;
    let cashChange = 0;
    if (kasirPayment === "Tunai") {
      cashReceived = parseIdNumber(document.getElementById("kasirCashReceived")?.value);
      if (cashReceived < totals.grandTotal) {
        if (errBox) {
          errBox.textContent = "Uang diterima tidak boleh kurang dari total pembayaran.";
          errBox.classList.remove("hidden");
        }
        return;
      }
      cashChange = cashReceived - totals.grandTotal;
    }
    if (errBox) errBox.classList.add("hidden");

    const now = new Date();
    const tableNumber = settlingBill ? settlingBill.tableNumber : document.getElementById("kasirTableSelect")?.value || "Takeaway";
    const paymentRef = (document.getElementById("kasirPaymentRef")?.value || "").trim();
    const senderBank = (document.getElementById("kasirSenderBank")?.value || "").trim();
    const invoiceNo = settlingBill ? settlingBill.invoiceNo : generateNextInvoiceNumber();
    const note = settlingBill ? settlingBill.note : (document.getElementById("kasirOrderNote")?.value || "").trim();

    if (!settlingBill && getBizTransactions().some((t) => t.invoiceNo === invoiceNo)) {
      if (errBox) {
        errBox.textContent = `Nomor transaksi ${invoiceNo} sudah tersimpan. Muat ulang riwayat untuk melanjutkan.`;
        errBox.classList.remove("hidden");
      }
      return;
    }

    const checkoutBtn = document.getElementById("btnCompleteCheckout");
    isSubmittingCheckout = true;
    if (checkoutBtn) {
      checkoutBtn.disabled = true;
      checkoutBtn.textContent = "Memproses...";
    }

    try {
      const db = getDb();
      let finalSaleId = settlingBill ? settlingBill.id : null;
      let finalCreatedAt = settlingBill ? settlingBill.createdAt : now.toISOString();
      let lockedItems = settlingBill ? settlingBill.items : [];

      if (settlingBill) {
        await updateSaleResilient(db, biz.id, settlingBill.id, {
          payment_status: "paid",
          payment_method: kasirPayment,
          cash_received: cashReceived,
          change_amount: cashChange,
          payment_ref: paymentRef,
        });
        saveSaleMeta(biz.id, settlingBill.id, { sender_bank: senderBank });
      } else {
        lockedItems = await lockCartItemsHpp(db, cart);
        const totalHpp = lockedItems.reduce((s, i) => s + i.subtotalHpp, 0);
        const netProfit = C.calculateTransactionProfit({
          netSales: totals.netAfterDiscount,
          historicalHpp: totalHpp,
          commissionAmount: 0,
          otherVariableCosts: 0,
        });

        const saleRow = await insertSaleResilient(db, biz.id, {
          business_id: biz.id,
          cashier_id: user.id,
          invoice_number: invoiceNo,
          channel: "offline",
          table_number: tableNumber,
          payment_status: "paid",
          order_status: "served",
          payment_method: kasirPayment,
          total_revenue: totals.grandTotal,
          total_hpp: totalHpp,
          net_profit: netProfit,
          cash_received: cashReceived,
          change_amount: cashChange,
          note,
          payment_ref: paymentRef,
        });
        finalSaleId = saleRow.id;
        finalCreatedAt = saleRow.created_at || finalCreatedAt;
        saveSaleMeta(biz.id, saleRow.id, {
          subtotal: totals.subtotal,
          discount: totals.discount,
          pbjt_rate: totals.pbjtRatePercent,
          pbjt_amount: totals.pbjtAmount,
          sender_bank: senderBank,
        });

        const saleItemRows = lockedItems.map((i) => ({
          business_id: biz.id,
          sale_id: saleRow.id,
          product_id: i.productId,
          product_name: i.name,
          qty: i.qty,
          unit_price: i.unitPrice,
          locked_unit_hpp: i.lockedUnitHpp,
          subtotal_revenue: i.subtotalPrice,
          subtotal_profit: i.subtotalPrice - i.subtotalHpp,
        }));
        const { error: itemsErr } = await db.from("sale_items").insert(saleItemRows);
        if (itemsErr) throw itemsErr;
      }

      const trxObj = {
        id: finalSaleId,
        businessId: biz.id,
        invoiceNo,
        cashierId: user.id,
        cashierName: user.name,
        channel: "Offline",
        tableNumber,
        paymentStatus: "paid",
        orderStatus: settlingBill ? settlingBill.orderStatus : "served",
        paymentMethod: kasirPayment,
        paymentRef,
        senderBank,
        items: lockedItems,
        subtotal: totals.subtotal,
        discount: totals.discount,
        pbjtRate: totals.pbjtRatePercent,
        pbjtAmount: totals.pbjtAmount,
        grandTotal: totals.grandTotal,
        cashReceived,
        cashChange,
        note,
        createdAt: finalCreatedAt,
      };

      lastCompletedTransaction = trxObj;
      cart = [];
      activeOpenBillId = null;
      activeOpenBillMode = null;
      updateAppendBanner();
      const refInput = document.getElementById("kasirPaymentRef");
      if (refInput) refInput.value = "";
      const bankInput = document.getElementById("kasirSenderBank");
      if (bankInput) bankInput.value = "";
      stopQrisCountdown();
      populateReceiptFromTransaction(trxObj);
      document.getElementById("kasirSuccessInvoice").textContent = invoiceNo;

      await syncBusinessDataFromSupabase();
      renderCart();
      renderKasirHistory();
      renderActiveTablesAndKitchen();
      renderDashboard();
      renderKasirDashboard();
      goToKasirStep("success");
    } catch (err) {
      console.error("Checkout gagal:", err);
      if (errBox) {
        errBox.textContent = `Gagal menyimpan transaksi ke Supabase: ${err.message || err}`;
        errBox.classList.remove("hidden");
      }
    } finally {
      isSubmittingCheckout = false;
      if (checkoutBtn) {
        checkoutBtn.disabled = false;
        checkoutBtn.textContent = "Konfirmasi & Selesaikan";
      }
    }
  }

  function populateReceiptFromTransaction(trx) {
    if (!trx) return;
    const biz = getCurrentBusiness();
    const qrisCfg = getBizQrisSettings();
    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setTxt("receiptBizName", (biz ? biz.name : "NETTO POS").toUpperCase());
    setTxt("receiptBizAddress", biz?.address || "-");
    setTxt("receiptBizPhone", biz?.phone || "-");
    setTxt("receiptInvoiceNo", trx.invoiceNo);
    const d = new Date(trx.createdAt);
    setTxt("receiptTime", d.toLocaleDateString("id-ID") + " " + d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }));
    setTxt("receiptCashier", trx.cashierName);
    setTxt("receiptTableNo", trx.tableNumber || "Takeaway");
    const isUnpaid = trx.paymentStatus === "unpaid";
    const statusEl = document.getElementById("receiptStatusBadge");
    if (statusEl) {
      statusEl.textContent = isUnpaid ? "BELUM BAYAR" : "LUNAS";
      statusEl.className = `font-extrabold uppercase ${isUnpaid ? "text-[#DC2626]" : "text-[#16A36A]"}`;
    }
    setTxt("receiptMethod", trx.paymentMethod === "Tunai" ? "TUNAI (CASH)" : trx.paymentMethod.toUpperCase());

    const itemsEl = document.getElementById("receiptItemsList");
    if (itemsEl) {
      itemsEl.innerHTML = trx.items
        .map(
          (i) => `
          <div>
            <p class="font-semibold text-[#0F172A]">${escapeHtml(i.name)} (${i.qty}x)</p>
            <div class="flex justify-between pl-2 text-[#475569] tabular-nums">
              <span>${i.qty} x ${i.unitPrice.toLocaleString("id-ID")}</span>
              <span class="font-bold text-[#0F172A]">${i.subtotalPrice.toLocaleString("id-ID")}</span>
            </div>
          </div>`
        )
        .join("");
    }

    setTxt("receiptSubtotal", trx.subtotal.toLocaleString("id-ID"));
    setTxt("receiptDiscount", trx.discount > 0 ? `-${trx.discount.toLocaleString("id-ID")}` : "0");

    const taxRow = document.getElementById("receiptTaxRow");
    if (taxRow) {
      if (trx.pbjtRate > 0 && trx.pbjtAmount > 0) {
        taxRow.classList.remove("hidden");
        setTxt("receiptTaxLabel", `PBJT (${trx.pbjtRate}%)`);
        setTxt("receiptTax", trx.pbjtAmount.toLocaleString("id-ID"));
      } else {
        taxRow.classList.add("hidden");
      }
    }

    setTxt("receiptTotal", `Rp ${trx.grandTotal.toLocaleString("id-ID")}`);

    const cashBlock = document.getElementById("receiptCashBlock");
    const digitalBlock = document.getElementById("receiptDigitalBlock");
    if (cashBlock && digitalBlock) {
      if (trx.paymentMethod === "Tunai") {
        cashBlock.classList.remove("hidden");
        digitalBlock.classList.add("hidden");
        setTxt("receiptCashReceived", `Rp ${trx.cashReceived.toLocaleString("id-ID")}`);
        setTxt("receiptCashChange", `Rp ${trx.cashChange.toLocaleString("id-ID")}`);
      } else if (trx.paymentMethod === "QRIS") {
        cashBlock.classList.add("hidden");
        digitalBlock.classList.remove("hidden");
        digitalBlock.innerHTML = `
          <div class="flex justify-between"><span class="text-[#475569]">Issuer</span><span class="font-bold text-[#142B50]">QRIS Nasional</span></div>
          <div class="flex justify-between"><span class="text-[#475569]">NMID</span><span class="font-semibold tabular-nums">${escapeHtml(qrisCfg.codeText || "-")}</span></div>
          <div class="flex justify-between"><span class="text-[#475569]">Ref / RRN</span><span class="font-bold tabular-nums">${escapeHtml(trx.paymentRef || "-")}</span></div>
          <div class="flex justify-between"><span class="text-[#475569]">Verifikasi</span><span class="font-extrabold text-[#16A36A]">TERVERIFIKASI</span></div>`;
      } else {
        const bankCfg = getBizBankSettings();
        cashBlock.classList.add("hidden");
        digitalBlock.classList.remove("hidden");
        digitalBlock.innerHTML = `
          <div class="flex justify-between"><span class="text-[#475569]">Bank Tujuan</span><span class="font-bold text-[#142B50]">${escapeHtml(bankCfg.bankName)} ${escapeHtml(bankCfg.accountNumber || "-")}</span></div>
          <div class="flex justify-between"><span class="text-[#475569]">Bank Asal</span><span class="font-semibold">${escapeHtml(trx.senderBank || "-")}</span></div>
          <div class="flex justify-between"><span class="text-[#475569]">No. Referensi</span><span class="font-bold tabular-nums">${escapeHtml(trx.paymentRef || "-")}</span></div>
          <div class="flex justify-between"><span class="text-[#475569]">Verifikasi</span><span class="font-extrabold text-[#16A36A]">TERVERIFIKASI KASIR</span></div>`;
      }
    }

    const noteRow = document.getElementById("receiptNoteRow");
    if (noteRow) {
      noteRow.classList.toggle("hidden", !trx.note);
      setTxt("receiptNote", trx.note || "—");
    }
  }

  function center32(str, width = 32) {
    const s = String(str || "").slice(0, width);
    const pad = Math.max(0, Math.floor((width - s.length) / 2));
    return " ".repeat(pad) + s;
  }

  function line32(left, right, width = 32) {
    const l = String(left || "");
    const r = String(right || "");
    const spaces = Math.max(1, width - l.length - r.length);
    return (l + " ".repeat(spaces) + r).slice(0, width);
  }

  function buildThermalReceiptText(trx) {
    const biz = getCurrentBusiness();
    const qrisCfg = getBizQrisSettings();
    const d = new Date(trx.createdAt);
    const tgl = `${d.toLocaleDateString("id-ID")} ${d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
    const itemsTxt = (trx.items || [])
      .map((i) => {
        const left = `  ${i.qty}x ${i.unitPrice.toLocaleString("id-ID")}`;
        const right = i.subtotalPrice.toLocaleString("id-ID");
        const base = `${i.name}\n${line32(left, right)}`;
        return i.note ? `${base}\n  Catatan: ${i.note}` : base;
      })
      .join("\n");

    const isUnpaid = trx.paymentStatus === "unpaid";
    const statusLabel = isUnpaid
      ? "BELUM BAYAR"
      : trx.paymentMethod === "Tunai"
        ? "LUNAS (TUNAI)"
        : trx.paymentMethod === "QRIS"
          ? "LUNAS (QRIS)"
          : "LUNAS (TRANSFER)";

    let payFooter = "";
    if (trx.paymentMethod === "Tunai") {
      payFooter =
        `${line32("Tunai", `Rp ${trx.cashReceived.toLocaleString("id-ID")}`)}\n` +
        `${line32("Kembalian", `Rp ${trx.cashChange.toLocaleString("id-ID")}`)}\n`;
    } else if (trx.paymentMethod === "QRIS") {
      payFooter =
        `${line32("Metode", "QRIS")}\n` +
        `${line32("Issuer", "QRIS Nasional")}\n` +
        `${line32("NMID", qrisCfg.codeText || "-")}\n` +
        `${line32("Ref/RRN", trx.paymentRef || "-")}\n`;
    } else {
      const bankCfg = getBizBankSettings();
      payFooter =
        `${line32("Bank Tujuan", `${bankCfg.bankName} ${bankCfg.accountNumber || "-"}`)}\n` +
        `${line32("Bank Asal", trx.senderBank || "-")}\n` +
        `${line32("No. Ref", trx.paymentRef || "-")}\n` +
        `${line32("Verifikasi", "TERVERIFIKASI")}\n`;
    }

    return (
      `${center32("NETTO POS")}\n` +
      `${center32((biz ? biz.name : "TOKO USAHA").toUpperCase())}\n` +
      (biz?.address ? `${center32(biz.address)}\n` : "") +
      (biz?.phone ? `${center32(`Telp: ${biz.phone}`)}\n` : "") +
      `--------------------------------\n` +
      `No. Order : #${trx.invoiceNo}\n` +
      `Meja      : ${trx.tableNumber || "Takeaway"}\n` +
      `Status    : ${statusLabel}\n` +
      `Waktu     : ${tgl}\n` +
      `Kasir     : ${trx.cashierName}\n` +
      `--------------------------------\n` +
      `${line32("MENU", "TOTAL")}\n` +
      `--------------------------------\n` +
      `${itemsTxt}\n` +
      `--------------------------------\n` +
      `${line32("Subtotal", `Rp ${trx.subtotal.toLocaleString("id-ID")}`)}\n` +
      `${line32("Diskon", trx.discount > 0 ? `-Rp ${trx.discount.toLocaleString("id-ID")}` : "Rp 0")}\n` +
      (trx.pbjtAmount > 0 ? `${line32(`PBJT (${trx.pbjtRate}%)`, `Rp ${trx.pbjtAmount.toLocaleString("id-ID")}`)}\n` : "") +
      `--------------------------------\n` +
      `${line32("TOTAL", `Rp ${trx.grandTotal.toLocaleString("id-ID")}`)}\n` +
      payFooter +
      (trx.note ? `--------------------------------\nCatatan: ${trx.note}\n` : "") +
      `================================\n` +
      `${center32("Terima kasih atas kunjungannya")}\n` +
      `${center32("Harga sudah termasuk")}\n` +
      `${center32("PBJT sesuai aturan")}`
    );
  }

  function buildKitchenTicketText(trx) {
    const d = new Date(trx.createdAt);
    const tgl = `${d.toLocaleDateString("id-ID")} ${d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
    const statusText = trx.orderStatus === "preparing" ? "DIPROSES" : "SUDAH DIANTAR";
    const totalQty = (trx.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
    const itemsTxt = (trx.items || [])
      .map((i) => {
        const line = line32(String(i.name || "").slice(0, 26), `${i.qty}x`);
        return i.note ? `${line}\n  Catatan: ${i.note}` : line;
      })
      .join("\n");
    return (
      `================================\n` +
      `${center32("TIKET DAPUR")}\n` +
      `--------------------------------\n` +
      `No. Order : #${trx.invoiceNo}\n` +
      `Meja      : ${trx.tableNumber || "Takeaway"}\n` +
      `Status    : ${statusText}\n` +
      `Waktu     : ${tgl}\n` +
      `Kasir     : ${trx.cashierName}\n` +
      `--------------------------------\n` +
      `${line32("MENU", "QTY")}\n` +
      `--------------------------------\n` +
      `${itemsTxt || "-"}\n` +
      `--------------------------------\n` +
      `Total Item : ${totalQty} pcs\n` +
      `Catatan    : ${trx.note || "-"}\n` +
      `================================\n` +
      `${center32("*** SEGERA PROSES ***")}`
    );
  }

  let btPrinterState = {
    device: null,
    characteristic: null,
    connected: false,
    name: "",
  };

  const BT_PRINTER_SERVICES = [
    "000018f0-0000-1000-8000-00805f9b34fb",
    "0000ff00-0000-1000-8000-00805f9b34fb",
    "49535343-fe7d-4ae5-8fa9-9fafd205e455",
    "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  ];

  function updateBtPrinterStatusUi() {
    const label = btPrinterState.connected
      ? `Printer BT: Terhubung (${btPrinterState.name || "58mm"})`
      : "Printer BT: Terputus";
    document.querySelectorAll(".bt-printer-status-text").forEach((el) => {
      el.textContent = label;
    });
    document.querySelectorAll(".bt-printer-status-pill").forEach((el) => {
      el.className = `bt-printer-status-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold ${
        btPrinterState.connected ? "bg-[#DCFCE7] text-[#16A36A]" : "bg-[#F1F5F9] text-[#64748B]"
      }`;
    });
  }

  async function connectBluetoothPrinter() {
    if (!navigator.bluetooth) {
      alert("Perangkat/browser ini tidak mendukung Web Bluetooth. Sistem akan otomatis memakai cetak browser (58mm).");
      return false;
    }
    try {
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: BT_PRINTER_SERVICES,
      });
      device.addEventListener("gattserverdisconnected", () => {
        btPrinterState.connected = false;
        btPrinterState.characteristic = null;
        updateBtPrinterStatusUi();
      });
      const server = await device.gatt.connect();
      const services = await server.getPrimaryServices();
      let writableChar = null;
      for (const svc of services) {
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties.writeWithoutResponse || ch.properties.write) {
            writableChar = ch;
            break;
          }
        }
        if (writableChar) break;
      }
      if (!writableChar) throw new Error("Karakteristik tulis ESC/POS tidak ditemukan pada printer.");
      btPrinterState = {
        device,
        characteristic: writableChar,
        connected: true,
        name: device.name || "Thermal 58mm",
      };
      updateBtPrinterStatusUi();
      return true;
    } catch (err) {
      console.warn("Koneksi Bluetooth printer gagal/dibatalkan:", err);
      btPrinterState.connected = false;
      updateBtPrinterStatusUi();
      return false;
    }
  }

  function encodeEscPosBytes({ headerTitle, largeHighlight, bodyText }) {
    const encoder = new TextEncoder();
    const parts = [];
    const push = (arr) => parts.push(new Uint8Array(arr));
    const pushText = (txt) => parts.push(encoder.encode(String(txt || "").replace(/[^\x09\x0A\x0D\x20-\x7E]/g, " ")));

    // ESC @ (Init printer)
    push([0x1b, 0x40]);
    if (headerTitle) {
      // Align center + Bold ON + Double size
      push([0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01, 0x1d, 0x21, 0x11]);
      pushText(`${headerTitle}\n`);
      // Reset size & Bold OFF
      push([0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00]);
    }
    if (largeHighlight) {
      push([0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01, 0x1d, 0x21, 0x01]);
      pushText(`${largeHighlight}\n`);
      push([0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00]);
    }
    // Align left + body
    push([0x1b, 0x61, 0x00]);
    pushText(`${bodyText}\n\n\n\n`);
    // Cut paper (if supported)
    push([0x1d, 0x56, 0x00]);

    const totalLen = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.length;
    }
    return out;
  }

  async function writeEscPosChunks(bytes) {
    const ch = btPrinterState.characteristic;
    if (!ch) throw new Error("Printer Bluetooth belum terhubung.");
    const CHUNK = 100;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      const slice = bytes.slice(i, i + CHUNK);
      if (ch.properties.writeWithoutResponse && typeof ch.writeValueWithoutResponse === "function") {
        await ch.writeValueWithoutResponse(slice);
      } else {
        await ch.writeValue(slice);
      }
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  async function printWithBluetoothOrFallback({ headerTitle, largeHighlight, bodyText }, allowAutoPair = false) {
    if (navigator.bluetooth) {
      if (!btPrinterState.connected && allowAutoPair) {
        await connectBluetoothPrinter();
      }
      if (btPrinterState.connected && btPrinterState.characteristic) {
        try {
          const bytes = encodeEscPosBytes({ headerTitle, largeHighlight, bodyText });
          await writeEscPosChunks(bytes);
          return;
        } catch (err) {
          console.warn("Cetak Bluetooth gagal, beralih ke window.print():", err);
          btPrinterState.connected = false;
          updateBtPrinterStatusUi();
        }
      }
    }
    printThermalText(bodyText);
  }

  function printThermalText(text) {
    const area = document.getElementById("receipt-print-area");
    if (!area) return;
    area.classList.remove("hidden");
    area.innerHTML = `<pre>${escapeHtml(text)}</pre>`;
    setTimeout(() => window.print(), 30);
  }

  function printCurrentReceipt() {
    if (!lastCompletedTransaction) {
      alert("Belum ada struk transaksi untuk dicetak.");
      return;
    }
    const text = buildThermalReceiptText(lastCompletedTransaction);
    if (btPrinterState.connected) {
      const biz = getCurrentBusiness();
      printWithBluetoothOrFallback(
        { headerTitle: (biz ? biz.name : "NETTO POS").toUpperCase(), bodyText: text },
        false
      );
      return;
    }
    printThermalText(text);
  }

  function printKitchenTicket(saleId) {
    const trx = getBizTransactions().find((t) => t.id === saleId);
    if (!trx) return;
    printThermalText(buildKitchenTicketText(trx));
  }

  function printKitchenTicketBt(saleId) {
    const trx = getBizTransactions().find((t) => t.id === saleId);
    if (!trx) return;
    printWithBluetoothOrFallback(
      {
        headerTitle: "TIKET DAPUR",
        largeHighlight: `MEJA: ${trx.tableNumber || "Takeaway"}`,
        bodyText: buildKitchenTicketText(trx),
      },
      true
    );
  }

  function copyReceiptText() {
    const trx = lastCompletedTransaction;
    if (!trx) {
      alert("Belum ada struk transaksi.");
      return;
    }
    const text = buildThermalReceiptText(trx);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(() => {});
    alert(`Struk ${trx.invoiceNo} berhasil disalin:\n\n${text}`);
  }

  function startNewKasirTransaction() {
    cart = [];
    const disc = document.getElementById("kasirDiscountInput");
    if (disc) disc.value = "0";
    const discPct = document.getElementById("kasirDiscountPercentInput");
    if (discPct) discPct.value = "0";
    const note = document.getElementById("kasirOrderNote");
    if (note) note.value = "";
    renderCart();
    goToKasirStep("cart");
  }

  const TRX_DELETE_LIMIT_MS = 5 * 60 * 1000;
  let deletingTransactionId = null;

  function canDeleteTransaction(trx) {
    if (!trx || !trx.createdAt) return false;
    const createdMs = new Date(trx.createdAt).getTime();
    if (!Number.isFinite(createdMs)) return false;
    const diff = Date.now() - createdMs;
    return diff >= 0 && diff <= TRX_DELETE_LIMIT_MS;
  }

  function deleteTransaction(id) {
    const trx = getBizTransactions().find((t) => t.id === id);
    if (!trx) return;
    deletingTransactionId = id;
    const invEl = document.getElementById("deleteTrxInvoice");
    if (invEl) invEl.textContent = trx.invoiceNo || "-";
    const errBox = document.getElementById("deleteTrxError");
    const errText = document.getElementById("deleteTrxErrorText");
    if (!canDeleteTransaction(trx)) {
      if (errText) errText.textContent = "Transaksi sudah melewati batas waktu 5 menit dan tidak dapat dihapus.";
      if (errBox) errBox.classList.remove("hidden");
    } else if (errBox) {
      errBox.classList.add("hidden");
    }
    document.getElementById("modalDeleteTransaction")?.classList.remove("hidden");
    if (window.lucide) window.lucide.createIcons();
  }

  function closeDeleteTransactionModal() {
    deletingTransactionId = null;
    document.getElementById("modalDeleteTransaction")?.classList.add("hidden");
  }

  async function confirmDeleteTransaction() {
    const biz = getCurrentBusiness();
    const trx = getBizTransactions().find((t) => t.id === deletingTransactionId);
    if (!biz || !trx) return;
    const errBox = document.getElementById("deleteTrxError");
    const errText = document.getElementById("deleteTrxErrorText");
    if (!canDeleteTransaction(trx)) {
      if (errText) errText.textContent = "Batas waktu 5 menit telah habis. Transaksi ini sudah terkunci dan tidak dapat dihapus.";
      if (errBox) errBox.classList.remove("hidden");
      renderKasirHistory();
      return;
    }

    const btn = document.getElementById("btnConfirmDeleteTrx");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Menghapus...";
    }
    try {
      const db = getDb();
      const { error } = await db.from("sales").delete().eq("id", trx.id).eq("business_id", biz.id);
      if (error) throw error;
      closeDeleteTransactionModal();
      await syncBusinessDataFromSupabase();
      renderKasirHistory();
      renderDashboard();
      renderKasirDashboard();
      updateLaporanFilters();
    } catch (err) {
      console.error("Gagal menghapus transaksi:", err);
      if (errText) errText.textContent = `Gagal menghapus transaksi: ${err.message || err}`;
      if (errBox) errBox.classList.remove("hidden");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Ya, Hapus";
      }
    }
  }

  function renderKasirHistory() {
    const list = document.getElementById("kasirHistoryList");
    const countEl = document.getElementById("kasirHistoryCount");
    if (!list) return;
    const trxs = getBizTransactions();
    if (countEl) countEl.textContent = `${trxs.length} transaksi`;

    if (trxs.length === 0) {
      list.innerHTML = `<p class="py-3 text-center text-xs text-[#64748B]">Belum ada transaksi hari ini.</p>`;
      return;
    }

    list.innerHTML = trxs
      .slice(0, 10)
      .map((t) => {
        const allowDel = canDeleteTransaction(t);
        const timeStr = t.createdAt
          ? new Date(t.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
          : "";
        return `
        <div class="py-2.5 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-[#142B50] tabular-nums">${escapeHtml(t.invoiceNo)} <span class="text-[10px] font-semibold text-[#64748B]">&bull; ${escapeHtml(t.tableNumber || "Takeaway")}</span></p>
            <p class="text-[10.5px] text-[#64748B]">${t.paymentStatus === "unpaid" ? '<span class="text-[#DC2626] font-bold">Open Bill</span>' : escapeHtml(t.paymentMethod)} &bull; ${escapeHtml(t.cashierName)}${timeStr ? ` &bull; ${timeStr}` : ""}</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-extrabold text-[#142B50] tabular-nums">${formatRpCompact(t.grandTotal)}</span>
            ${
              allowDel
                ? `<button type="button" onclick="deleteTransaction('${t.id}')" title="Hapus transaksi (maks. 5 menit)"
                    class="px-2 py-1 rounded-lg bg-[#FEE2E2] hover:bg-[#FECACA] text-[10.5px] font-bold text-[#DC2626] cursor-pointer netto-transition">Hapus</button>`
                : `<span class="text-[10px] font-semibold text-[#94A3B8]">Terkunci</span>`
            }
          </div>
        </div>`;
      })
      .join("");
  }

  // ===========================================================================
  // 11. DASHBOARD OWNER / KASIR & LAPORAN USAHA
  // ===========================================================================
  function renderDashboard() {
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz) return;

    const isCashier = normalizeRole(user.role) === "cashier";
    const trxs = getPaidBizTransactions();
    const ings = getBizIngredients();
    const totalSales = trxs.reduce((s, t) => s + t.grandTotal, 0);
    const netSales = trxs.reduce((s, t) => s + (t.subtotal - t.discount), 0);
    const totalHpp = trxs.reduce((s, t) => s + t.totalHpp, 0);
    const profitAfterHpp = netSales - totalHpp;
    const avgTrx = trxs.length > 0 ? Math.round(totalSales / trxs.length) : 0;

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    const revLabel = document.querySelector("#view-dashboard .netto-kpi-card p:first-child");
    if (revLabel) revLabel.textContent = isCashier ? "TOTAL PENDAPATAN" : "TOTAL BUSINESS REVENUE";

    setTxt("dashGreetingName", `${user.name}!`);
    setTxt("dashRevenueTotal", formatRpCompact(totalSales));
    setTxt(
      "dashRevenueDelta",
      trxs.length > 0
        ? isCashier
          ? `${trxs.length} transaksi tercatat`
          : `Laba setelah HPP: ${formatRpCompact(profitAfterHpp)} (${trxs.length} transaksi)`
        : "Belum ada transaksi tercatat"
    );
    setTxt("dashSalesTotal", formatRpCompact(totalSales));
    setTxt("dashTrxCount", `${trxs.length} Transaksi`);
    setTxt("dashAvgTrx", formatRpCompact(avgTrx));

    const ingContainer = document.getElementById("dashIngredientsList");
    if (ingContainer && !isCashier) {
      if (ings.length === 0) {
        ingContainer.innerHTML = `<p class="text-xs text-[#64748B] py-4 text-center">Belum ada bahan baku. Klik <strong>Lihat Semua</strong> untuk menambahkan.</p>`;
      } else {
        ingContainer.innerHTML = ings
          .slice(0, 3)
          .map(
            (i) => `
            <div class="flex items-center justify-between gap-2 py-1.5 border-b border-[#E6EAF1] last:border-0">
              <div class="min-w-0">
                <p class="text-[13px] font-semibold text-[#0F172A] truncate">${escapeHtml(i.name)}</p>
                <p class="text-[11px] text-[#64748B]">${i.purchaseQty} ${escapeHtml(i.purchaseUnit)} &bull; Yield ${i.yieldPercent}%</p>
              </div>
              <span class="text-xs font-extrabold text-[#142B50] tabular-nums shrink-0">${formatRpDecimal(i.netUnitCost)}/${escapeHtml(i.baseUnit)}</span>
            </div>`
          )
          .join("");
      }
    }

    const actContainer = document.getElementById("dashActivityList");
    if (actContainer) {
      if (isCashier) {
        if (trxs.length === 0) {
          actContainer.innerHTML = `<p class="text-xs text-white/70 py-2">Belum ada riwayat transaksi.</p>`;
        } else {
          actContainer.innerHTML = trxs
            .slice(0, 4)
            .map((t) => {
              const tTime = new Date(t.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
              return `
                <div class="relative">
                  <span class="absolute -left-[20.5px] top-1 w-2.5 h-2.5 rounded-full bg-[#F0A522] ring-2 ring-[#142B50]"></span>
                  <div class="flex items-baseline justify-between gap-2">
                    <div class="text-xs leading-snug">
                      <p class="font-semibold text-white">Transaksi ${escapeHtml(t.invoiceNo)}</p>
                      <p class="text-white/80 tabular-nums mt-0.5">${formatRpCompact(t.grandTotal)} &bull; ${escapeHtml(t.paymentMethod)}</p>
                    </div>
                    <span class="text-[11px] text-white/60 tabular-nums shrink-0">${escapeHtml(tTime)}</span>
                  </div>
                </div>`;
            })
            .join("");
        }
      } else {
        const acts = runtime.activities;
        if (acts.length === 0) {
          actContainer.innerHTML = `<p class="text-xs text-white/70 py-2">Belum ada aktivitas transaksi.</p>`;
        } else {
          actContainer.innerHTML = acts
            .slice(0, 4)
            .map(
              (a) => `
              <div class="relative">
                <span class="absolute -left-[20.5px] top-1 w-2.5 h-2.5 rounded-full bg-[#F0A522] ring-2 ring-[#142B50]"></span>
                <div class="flex items-baseline justify-between gap-2">
                  <div class="text-xs leading-snug">
                    <p class="font-semibold text-white">${escapeHtml(a.title)}</p>
                    <p class="text-white/80 tabular-nums mt-0.5">${escapeHtml(a.detail)}</p>
                  </div>
                  <span class="text-[11px] text-white/60 tabular-nums shrink-0">${escapeHtml(a.time)}</span>
                </div>
              </div>`
            )
            .join("");
        }
      }
    }

    updateDashboardChart(trxs);
  }

  function renderKasirDashboard() {
    const trxs = getPaidBizTransactions();
    const total = trxs.reduce((s, t) => s + t.grandTotal, 0);
    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt("dashKasirTodayTotal", formatRpCompact(total));
    setTxt("dashKasirTodayCount", `${trxs.length} Transaksi`);

    const listEl = document.getElementById("dashKasirHistoryList");
    if (listEl) {
      if (trxs.length === 0) {
        listEl.innerHTML = `<div class="netto-card p-4 text-center text-xs text-[#64748B]">Belum ada transaksi hari ini.</div>`;
      } else {
        listEl.innerHTML = trxs
          .slice(0, 5)
          .map(
            (t) => `
            <div class="netto-card px-4 py-3.5 flex items-center justify-between">
              <div>
                <p class="text-[14px] font-bold text-[#142B50] tabular-nums">${escapeHtml(t.invoiceNo)}</p>
                <p class="text-[12px] text-[#64748B] mt-0.5">${escapeHtml(t.paymentMethod)} &bull; ${escapeHtml(t.cashierName)}</p>
              </div>
              <span class="text-[15px] font-extrabold text-[#142B50] tabular-nums">${formatRpCompact(t.grandTotal)}</span>
            </div>`
          )
          .join("");
      }
    }
  }

  function updateDashboardChart(trxs) {
    const ctx = document.getElementById("businessSummaryChart");
    if (!ctx || typeof Chart === "undefined") return;
    if (dashChartInstance) dashChartInstance.destroy();

    const labels = ["H-6", "H-5", "H-4", "H-3", "H-2", "H-1", "Hari Ini"];
    const todayTotal = trxs.reduce((s, t) => s + t.grandTotal, 0);
    dashChartInstance = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            data: [0, 0, 0, 0, 0, 0, todayTotal],
            borderColor: "#142B50",
            borderWidth: 2.5,
            backgroundColor: "rgba(20, 43, 80, 0.08)",
            fill: true,
            tension: 0.35,
            pointRadius: 3,
            pointBackgroundColor: "#F0A522",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, border: { display: false }, ticks: { color: "#64748B", font: { size: 10 } } },
          y: { display: false, beginAtZero: true },
        },
      },
    });
  }

  function switchLaporanTab(tabKey) {
    document.querySelectorAll(".lap-tab").forEach((btn) => {
      const isSelected = btn.getAttribute("data-laptab") === tabKey;
      btn.className = isSelected
        ? "lap-tab px-3.5 py-2 text-xs font-bold text-[#142B50] border-b-2 border-[#142B50] shrink-0"
        : "lap-tab px-3.5 py-2 text-xs font-semibold text-[#64748B] hover:text-[#142B50] shrink-0";
    });
    document.querySelectorAll(".lap-panel").forEach((p) => p.classList.add("hidden"));
    document.getElementById(`lapPanel-${tabKey}`)?.classList.remove("hidden");
  }

  function updateLaporanFilters() {
    const period = document.getElementById("laporanPeriodSelect")?.value || "30 Hari Terakhir";
    const trxs = getPaidBizTransactions();
    const omzet = trxs.reduce((s, t) => s + (t.subtotal - t.discount), 0);
    const hpp = trxs.reduce((s, t) => s + t.totalHpp, 0);
    const marginRes = C.calculateMargin(omzet, hpp);
    const profit = marginRes.profit;
    const hppPct = omzet > 0 ? ((hpp / omzet) * 100).toFixed(1) : "0.0";
    const profitPct = marginRes.marginPercentRounded.toFixed(1);

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setTxt("lapKpiOmzet", formatRp(omzet));
    setTxt("lapKpiHpp", formatRp(hpp));
    setTxt("lapKpiProfit", formatRp(profit));
    setTxt("lapKpiTrx", `${trxs.length} Transaksi`);
    setTxt("lapKpiMeta", `Periode: ${period} • Penjualan Outlet`);
    setTxt("lapChartTitle", `Tren Penjualan ${period}`);

    setTxt("lapDetOmzet", formatRp(omzet));
    setTxt("lapDetHpp", formatRp(hpp));
    setTxt("lapDetHppPct", `${hppPct}%`);
    setTxt("lapDetProfit", formatRp(profit));
    setTxt("lapDetProfitPct", `${profitPct}%`);

    const taxInfo = C.calculateUmkmTaxRadar({ previousTurnover: omzet });
    setTxt("lapTaxProgressText", `${formatRp(taxInfo.cumulativeTurnover)} dari ambang Rp 500.000.000`);
    setTxt("lapTaxPphEst", formatRp(taxInfo.estimatedPphFinal));

    const ctx = document.getElementById("laporanTrendChart");
    if (ctx && typeof Chart !== "undefined") {
      if (lapChartInstance) lapChartInstance.destroy();
      lapChartInstance = new Chart(ctx, {
        type: "line",
        data: {
          labels: ["H-6", "H-5", "H-4", "H-3", "H-2", "H-1", "Hari Ini"],
          datasets: [
            { label: "Penjualan", data: [0, 0, 0, 0, 0, 0, omzet], borderColor: "#142B50", borderWidth: 2.5, tension: 0.3 },
            { label: "HPP", data: [0, 0, 0, 0, 0, 0, hpp], borderColor: "#F0A522", borderWidth: 2, tension: 0.3 },
            { label: "Laba Setelah HPP", data: [0, 0, 0, 0, 0, 0, profit], borderColor: "#16A36A", borderWidth: 2, tension: 0.3 },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false }, ticks: { color: "#64748B", font: { size: 10 } } },
            y: { beginAtZero: true, ticks: { color: "#64748B", font: { size: 10 } } },
          },
        },
      });
    }
  }

  function exportLaporan() {
    const biz = getCurrentBusiness();
    const user = getCurrentUser();
    const period = document.getElementById("laporanPeriodSelect")?.value || "30 Hari Terakhir";
    const trxs = getPaidBizTransactions();
    const grossSales = trxs.reduce((s, t) => s + (Number(t.subtotal) || 0), 0);
    const totalDiscount = trxs.reduce((s, t) => s + (Number(t.discount) || 0), 0);
    const omzet = trxs.reduce((s, t) => s + (t.subtotal - t.discount), 0);
    const hpp = trxs.reduce((s, t) => s + t.totalHpp, 0);
    const marginRes = C.calculateMargin(omzet, hpp);
    const grossProfit = marginRes.profit;
    const taxInfo = C.calculateUmkmTaxRadar({ previousTurnover: omzet });
    const netProfitAfterTax = grossProfit - taxInfo.estimatedPphFinal;
    const profitPct = marginRes.marginPercentRounded.toFixed(1).replace(".", ",");
    const todayStr = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
    const bizName = biz ? biz.name : "NETTO POS";
    const bizAddr = biz?.address || "-";
    const bizCode = biz?.business_code || "-";
    const signerName = user ? user.name : "Pemilik Usaha";

    const sumByMethod = (method) =>
      trxs.filter((t) => t.paymentMethod === method).reduce((s, t) => s + (t.subtotal - t.discount), 0);
    const tunaiTotal = sumByMethod("Tunai");
    const qrisTotal = sumByMethod("QRIS");
    const bankTotal = sumByMethod("Transfer Bank");
    const pctStr = (val) => (omzet > 0 ? ((val / omzet) * 100).toFixed(1).replace(".", ",") : "0,0") + "%";

    const reportHtml = `
      <div style="width: 720px; max-width: 720px; margin: 0 auto; box-sizing: border-box; font-family: 'Plus Jakarta Sans', Arial, sans-serif; color: #0F172A; padding: 14px 20px; background: #FFFFFF; font-size: 10px; line-height: 1.35;">
        <!-- Top Brand Bar -->
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 2.5px solid #142B50; padding-bottom: 8px; margin-bottom: 10px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <img src="assets/netto-logo.jpg" alt="NETTO" style="width: 32px; height: 32px; border-radius: 8px; object-fit: cover;" />
            <div>
              <div style="font-size: 18px; font-weight: 800; color: #142B50; letter-spacing: -0.5px; line-height: 1;">NETTO<span style="color: #F0A522;">.</span></div>
              <div style="font-size: 8px; font-weight: 700; color: #475569; letter-spacing: 0.7px; margin-top: 2px;">SMART BUSINESS REPORT</div>
            </div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 10px; font-style: italic; font-weight: 700; color: #142B50;">From Net Costing to Net Profit</div>
            <div style="height: 2.5px; width: 110px; background: linear-gradient(90deg, #F0A522, #142B50); margin-left: auto; margin-top: 3px; border-radius: 2px;"></div>
          </div>
        </div>

        <!-- Nama Toko & Judul Laporan -->
        <div style="text-align: center; margin-bottom: 10px;">
          <div style="font-size: 12px; font-weight: 800; color: #F0A522; text-transform: uppercase; letter-spacing: 0.6px;">${escapeHtml(bizName)}</div>
          <h1 style="margin: 1px 0 0; font-size: 18px; font-weight: 800; color: #142B50; letter-spacing: 0.4px;">LAPORAN USAHA</h1>
          <p style="margin: 2px 0 0; font-size: 10px; font-weight: 700; color: #334155;">Periode: ${escapeHtml(period)}</p>
        </div>

        <!-- Informasi Usaha -->
        <div style="border: 1px solid #CBD5E1; border-radius: 6px; overflow: hidden; margin-bottom: 9px; page-break-inside: avoid;">
          <div style="background: #142B50; color: #FFFFFF; padding: 5px 10px; font-size: 10px; font-weight: 800;">Informasi Usaha</div>
          <table style="width: 100%; border-collapse: collapse; font-size: 9.5px;">
            <tr>
              <td style="padding: 4px 10px; color: #475569; width: 16%;">Nama Usaha</td>
              <td style="padding: 4px 4px; color: #0F172A; font-weight: 700; width: 34%;">: ${escapeHtml(bizName)}</td>
              <td style="padding: 4px 10px; color: #475569; width: 16%;">Kode Toko</td>
              <td style="padding: 4px 4px; color: #0F172A; font-weight: 700; width: 34%;">: ${escapeHtml(bizCode)}</td>
            </tr>
            <tr style="border-top: 1px solid #E2E8F0;">
              <td style="padding: 4px 10px; color: #475569;">Periode</td>
              <td style="padding: 4px 4px; color: #0F172A; font-weight: 700;">: ${escapeHtml(period)}</td>
              <td style="padding: 4px 10px; color: #475569;">Dicetak Pada</td>
              <td style="padding: 4px 4px; color: #0F172A; font-weight: 700;">: ${todayStr}</td>
            </tr>
          </table>
        </div>

        <!-- 01. Ringkasan Keuangan -->
        <div style="border: 1px solid #CBD5E1; border-radius: 6px; overflow: hidden; margin-bottom: 9px; page-break-inside: avoid;">
          <div style="background: #142B50; color: #FFFFFF; padding: 5px 10px; font-size: 10px; font-weight: 800;">01. Ringkasan Keuangan</div>
          <div style="padding: 8px 10px;">
            <table style="width: 100%; border-collapse: separate; border-spacing: 6px 0;">
              <tr>
                <td style="width: 25%; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 6px 8px;">
                  <div style="font-size: 8.5px; color: #64748B;">Total Omzet</div>
                  <div style="font-size: 12px; font-weight: 800; color: #142B50; margin-top: 2px;">${formatRpCompact(omzet)}</div>
                </td>
                <td style="width: 25%; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 6px 8px;">
                  <div style="font-size: 8.5px; color: #64748B;">Total Transaksi</div>
                  <div style="font-size: 12px; font-weight: 800; color: #142B50; margin-top: 2px;">${trxs.length}</div>
                </td>
                <td style="width: 25%; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 6px 8px;">
                  <div style="font-size: 8.5px; color: #64748B;">Total HPP</div>
                  <div style="font-size: 12px; font-weight: 800; color: #142B50; margin-top: 2px;">${formatRpCompact(hpp)}</div>
                </td>
                <td style="width: 25%; background: #ECFDF5; border: 1px solid #BBF7D0; border-radius: 6px; padding: 6px 8px;">
                  <div style="font-size: 8.5px; color: #15803D;">Laba Setelah HPP</div>
                  <div style="font-size: 12px; font-weight: 800; color: #16A34A; margin-top: 2px;">${formatRpCompact(grossProfit)}</div>
                </td>
              </tr>
            </table>
            <div style="margin-top: 6px; background: #EFF6FF; border: 1px solid #DBEAFE; border-radius: 5px; padding: 4px 8px; text-align: center; font-size: 10px; font-weight: 700; color: #142B50;">
              Margin Setelah HPP : <span style="color: #16A36A;">${profitPct}%</span>
            </div>
          </div>
        </div>

        <!-- 02. Rincian Penjualan -->
        <div style="border: 1px solid #CBD5E1; border-radius: 6px; overflow: hidden; margin-bottom: 9px; page-break-inside: avoid;">
          <div style="background: #142B50; color: #FFFFFF; padding: 5px 10px; font-size: 10px; font-weight: 800;">02. Rincian Penjualan</div>
          <table style="width: 100%; border-collapse: collapse; font-size: 9.5px;">
            <thead>
              <tr style="background: #F1F5F9; color: #142B50;">
                <th style="text-align: left; padding: 5px 10px; border-bottom: 1px solid #CBD5E1;">Metode Pembayaran</th>
                <th style="text-align: right; padding: 5px 10px; border-bottom: 1px solid #CBD5E1;">Total Penjualan</th>
                <th style="text-align: right; padding: 5px 10px; border-bottom: 1px solid #CBD5E1; width: 80px;">Persentase</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="padding: 4.5px 10px; border-bottom: 1px solid #E2E8F0;">Tunai (Cash)</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0;">${formatRpCompact(tunaiTotal)}</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0;">${pctStr(tunaiTotal)}</td>
              </tr>
              <tr>
                <td style="padding: 4.5px 10px; border-bottom: 1px solid #E2E8F0;">QRIS</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0;">${formatRpCompact(qrisTotal)}</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0;">${pctStr(qrisTotal)}</td>
              </tr>
              <tr>
                <td style="padding: 4.5px 10px; border-bottom: 1px solid #E2E8F0;">Transfer Bank</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0;">${formatRpCompact(bankTotal)}</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0;">${pctStr(bankTotal)}</td>
              </tr>
              <tr style="background: #F8FAFC; font-weight: 800; color: #142B50;">
                <td style="padding: 5px 10px;">Total</td>
                <td style="padding: 5px 10px; text-align: right;">${formatRpCompact(omzet)}</td>
                <td style="padding: 5px 10px; text-align: right;">100%</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 03. Laba dan Biaya -->
        <div style="border: 1px solid #CBD5E1; border-radius: 6px; overflow: hidden; margin-bottom: 10px; page-break-inside: avoid;">
          <div style="background: #142B50; color: #FFFFFF; padding: 5px 10px; font-size: 10px; font-weight: 800;">03. Laba dan Biaya</div>
          <table style="width: 100%; border-collapse: collapse; font-size: 9.5px;">
            <thead>
              <tr style="background: #F1F5F9; color: #142B50;">
                <th style="text-align: left; padding: 5px 10px; border-bottom: 1px solid #CBD5E1;">Keterangan</th>
                <th style="text-align: right; padding: 5px 10px; border-bottom: 1px solid #CBD5E1;">Nilai</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="padding: 4.5px 10px; border-bottom: 1px solid #E2E8F0;">Omzet Penjualan</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0;">${formatRpCompact(grossSales)}</td>
              </tr>
              <tr>
                <td style="padding: 4.5px 10px; border-bottom: 1px solid #E2E8F0;">Diskon Penjual</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0; color: #DC2626;">(${formatRpCompact(totalDiscount)})</td>
              </tr>
              <tr>
                <td style="padding: 4.5px 10px; border-bottom: 1px solid #E2E8F0; font-weight: 700;">Penjualan Bersih</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0; font-weight: 700;">${formatRpCompact(omzet)}</td>
              </tr>
              <tr>
                <td style="padding: 4.5px 10px; border-bottom: 1px solid #E2E8F0;">HPP (Historis Terkunci)</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0; color: #DC2626;">(${formatRpCompact(hpp)})</td>
              </tr>
              <tr style="background: #ECFDF5; font-weight: 800; color: #142B50;">
                <td style="padding: 5px 10px; border-bottom: 1px solid #CBD5E1;">Laba Setelah HPP</td>
                <td style="padding: 5px 10px; text-align: right; border-bottom: 1px solid #CBD5E1; color: #16A36A;">${formatRpCompact(grossProfit)}</td>
              </tr>
              <tr>
                <td style="padding: 4.5px 10px; border-bottom: 1px solid #E2E8F0;">Estimasi PPh Final UMKM (0,5% &bull; Kuota Rp500 Juta)</td>
                <td style="padding: 4.5px 10px; text-align: right; border-bottom: 1px solid #E2E8F0; color: #DC2626;">(${formatRpCompact(taxInfo.estimatedPphFinal)})</td>
              </tr>
              <tr style="background: #EFF6FF; font-weight: 800; color: #142B50;">
                <td style="padding: 5.5px 10px;">Laba Bersih Setelah Estimasi Pajak</td>
                <td style="padding: 5.5px 10px; text-align: right;">${formatRpCompact(netProfitAfterTax)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Tanda Tangan -->
        <table style="width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 10px; page-break-inside: avoid;">
          <tr>
            <td style="width: 50%; vertical-align: top; text-align: center; padding: 6px 14px;">
              <p style="margin: 0; color: #475569;">Disiapkan oleh,</p>
              <p style="margin: 2px 0 0; font-weight: 800; color: #142B50;">Bagian Keuangan</p>
              <div style="height: 92px; border-bottom: 1.5px solid #94A3B8; width: 85%; margin: 0 auto;"></div>
              <p style="margin: 5px 0 0; color: #0F172A; font-weight: 700; min-height: 14px;">${escapeHtml(
                normalizeRole(user?.role) === "finance"
                  ? (user?.name || "").trim()
                  : (getBizEmployees().find((e) => normalizeRole(e.role) === "finance")?.name || "").trim()
              )}</p>
            </td>
            <td style="width: 50%; vertical-align: top; text-align: center; padding: 6px 14px;">
              <p style="margin: 0; color: #475569;">Disetujui oleh,</p>
              <p style="margin: 2px 0 0; font-weight: 800; color: #142B50;">Pemilik Usaha / Penanggung Jawab</p>
              <div style="height: 92px; border-bottom: 1.5px solid #94A3B8; width: 85%; margin: 0 auto;"></div>
              <p style="margin: 5px 0 0; color: #0F172A; font-weight: 700; min-height: 14px;">${escapeHtml(
                normalizeRole(user?.role) === "owner" ? (user?.name || "").trim() : (user?.name || "").trim()
              )}</p>
            </td>
          </tr>
        </table>

        <div style="text-align: center; margin-top: 8px;">
          <span style="display: inline-block; background: #F1F5F9; border: 1px solid #E2E8F0; border-radius: 999px; padding: 3px 12px; font-size: 9px; font-weight: 700; color: #334155;">
            Tanggal cetak: ${todayStr}
          </span>
          <p style="margin: 5px 0 0; font-size: 8.5px; color: #64748B; font-style: italic;">
            Dibuat menggunakan NETTO POS &middot; From Net Costing to Net Profit &middot; ${escapeHtml(bizAddr)}
          </p>
        </div>
      </div>`;

    const safeBiz = bizName.trim().replace(/[\\/:*?"<>|]/g, "");
    const safePeriod = period.trim().replace(/[\\/:*?"<>|]/g, "");
    const docTitle = `Laporan Usaha_${safeBiz}_${safePeriod}`;

    if (typeof window.html2pdf === "function") {
      const container = document.createElement("div");
      container.innerHTML = reportHtml;
      window
        .html2pdf()
        .set({
          margin: [6, 6, 6, 6],
          filename: `${docTitle}.pdf`,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, scrollY: 0 },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: { mode: ["avoid-all", "css", "legacy"] },
        })
        .from(container)
        .save();
    } else {
      const w = window.open("", "_blank", "width=850,height=950");
      if (w) {
        w.document.write(`<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><title>${docTitle}</title></head><body>${reportHtml}</body></html>`);
        w.document.close();
        w.focus();
        w.print();
      }
    }
  }

  // ===========================================================================
  // 12. EXPOSE GLOBAL HANDLERS & INIT
  // ===========================================================================
  Object.assign(window, {
    navigateTo,
    applyRolePermissions,
    setViewportMode,
    toggleDesktopDrawer,
    closeDesktopDrawer,
    toggleAuthTab,
    togglePasswordVisibility,
    submitAuthForm,
    requestPasswordReset,
    openChangePasswordModal,
    closeChangePasswordModal,
    submitChangePassword,
    openDataSecurityModal,
    closeDataSecurityModal,
    exportBusinessBackupJson,
    resyncBusinessDataFromModal,
    logoutUser,
    toggleEditProfil,
    saveProfilChanges,
    toggleAddEmployeeForm,
    submitAddEmployee,
    deleteEmployee,
    toggleProfileDropdown,
    closeProfileDropdown,
    toggleNotificationDropdown,
    closeNotificationDropdown,
    markAllNotificationsRead,
    selectCategoryChip,
    filterIngredients,
    openAddIngredientForm,
    editIngredient,
    deleteIngredient,
    closeDeleteIngredientModal,
    confirmDeleteIngredient,
    openRestockModal,
    closeRestockModal,
    submitRestockIngredient,
    updateNetUnitCostPreview,
    formatIdInput,
    submitIngredientForm,
    selectProdChip,
    selectProductChip: selectProdChip,
    filterProducts,
    toggleProductDetails,
    toggleProductAccordion: toggleProductDetails,
    openCreateProductForm,
    openAddProductForm: openCreateProductForm,
    openEditProductForm,
    deleteProduct,
    closeDeleteProductModal,
    confirmDeleteProduct,
    openProductRecipe,
    renderAll,
    addBomIngredient,
    updateBomItem,
    removeBomRow,
    recalculateProductHpp,
    setProdSimChannel,
    submitProductForm,
    resetProductForm,
    toggleEditRecipeMode,
    openKonfirmasiResep,
    saveResepConfirm,
    handleProductPhotoFile,
    clearProductPhoto,
    renderRecipeHistoryView,
    restoreRecipeVersion,
    setResepChannel,
    recalcResepSimulator,
    toggleTimelineDetail,
    toggleConfirmRecipeBtn,
    confirmAndSaveRecipeVersion,
    selectKasirChip,
    filterKasirProducts,
    addKasirItem,
    updateCartQty,
    onKasirDiscountPercentInput,
    onKasirDiscountRpInput,
    clearCart,
    goToKasirStep,
    selectPayCard,
    handleOwnerQrisUpload,
    clearOwnerQris,
    saveOwnerQrisSettings,
    saveOwnerBankSettings,
    copyKasirBankAccount,
    copyKasirQrisCode,
    proceedToPayDetail,
    switchKasirWorkspaceTab,
    setActiveTablesFilter,
    selectTableAndStartOrder,
    refreshKasirTablesFromSupabase,
    cancelAppendOpenBill,
    saveOpenBill,
    toggleOrderKitchenStatus,
    loadOpenBillToCartForAppend,
    openSettleBillModal,
    renderCart,
    updateCashChange,
    deleteTransaction,
    closeDeleteTransactionModal,
    confirmDeleteTransaction,
    completeCheckout,
    connectBluetoothPrinter,
    printCurrentReceipt,
    printKitchenTicket,
    printKitchenTicketBt,
    copyReceiptText,
    startNewKasirTransaction,
    switchLaporanTab,
    updateLaporanFilters,
    exportLaporan,
  });

  function syncResponsiveMode() {
    const isDesktop = window.innerWidth >= 1024;
    if (!isDesktop) {
      document.body.classList.remove("preview-mobile-frame");
      closeDesktopDrawer();
    }
    const switcher = document.getElementById("viewportModeSwitcher");
    if (switcher) switcher.classList.add("hidden");
    updateAllSlidingPills();
  }

  window.addEventListener("resize", syncResponsiveMode);

  document.addEventListener("DOMContentLoaded", async () => {
    syncResponsiveMode();
    if (window.supabaseClient?.auth?.onAuthStateChange) {
      window.supabaseClient.auth.onAuthStateChange((event) => {
        if (event === "PASSWORD_RECOVERY") {
          openChangePasswordModal(true);
        }
      });
    }
    const session = loadSession();
    if (session && session.user && session.business) {
      runtime.user = { ...session.user, role: normalizeRole(session.user.role) };
      runtime.business = session.business;
      applyRolePermissions();
      await syncBusinessDataFromSupabase();
      subscribeRealtimeBusinessSync(session.business.id);
      navigateTo(getDefaultViewForRole(runtime.user.role));
    } else {
      applyRolePermissions();
      navigateTo("view-login");
    }
    if (window.lucide) window.lucide.createIcons();
  });
})();
