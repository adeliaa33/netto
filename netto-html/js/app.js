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

      // 1. Muat karyawan (jika owner)
      if (role === "owner") {
        const { data: empData, error: empErr } = await db
          .from("profiles")
          .select("id, business_id, name, email, role, is_active, created_at")
          .eq("business_id", biz.id)
          .neq("role", "owner")
          .order("created_at", { ascending: false });
        if (empErr) throw empErr;
        runtime.employees = (empData || []).map((e) => ({ ...e, role: normalizeRole(e.role) }));
      } else {
        runtime.employees = [];
      }

      // 2. Muat bahan baku (owner & finance)
      if (role !== "cashier") {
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
            purchasePrice: Number(row.purchase_price) || 0,
            purchaseQty: stockQty,
            purchaseUnit: row.purchase_unit || "gram",
            conversionFactor: conv,
            baseQty: stockQty * conv,
            baseUnit: row.usage_unit || "gram",
            yieldPercent: Number(row.yield_percent) || 100,
            netUnitCost: Number(row.net_unit_cost) || 0,
            updatedAt: row.created_at ? new Date(row.created_at).toLocaleDateString("id-ID") : "-",
          };
        });
      } else {
        runtime.ingredients = [];
      }

      // 3. Muat produk & resep BOM
      const { data: prodData, error: prodErr } = await db
        .from("products")
        .select("*")
        .eq("business_id", biz.id)
        .order("created_at", { ascending: false });
      if (prodErr) throw prodErr;

      let recipes = [];
      if (role !== "cashier") {
        const { data: recData, error: recErr } = await db
          .from("product_recipes")
          .select("*")
          .eq("business_id", biz.id);
        if (recErr) throw recErr;
        recipes = recData || [];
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
              netUnitCost: ing ? ing.netUnitCost : 0,
            };
          });
        const computedHpp = bom.length
          ? C.calculateRecipeHpp({ items: bom, batchYield: 1 }).hppPerPortionRounded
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
          batchYield: 1,
          packagingCost: 0,
          overheadCost: 0,
          overheadType: "per_portion",
          offlinePrice: Number(p.offline_price) || 0,
          onlineCommissionPercent: Number(p.platform_fee_percent) || 25,
          bom,
          hppPerPortion: role === "cashier" ? 0 : computedHpp,
          isActive: p.is_active !== false,
        };
      });

      // 4. Muat transaksi (sales & sale_items)
      let salesQuery = db
        .from("sales")
        .select("*")
        .eq("business_id", biz.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (role === "cashier") {
        salesQuery = salesQuery.eq("cashier_id", user.id);
      }
      const { data: salesData, error: salesErr } = await salesQuery;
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

      runtime.transactions = (salesData || []).map((s) => {
        const totalRev = Number(s.total_revenue) || 0;
        return {
          id: s.id,
          businessId: s.business_id,
          invoiceNo: s.invoice_number,
          cashierId: s.cashier_id,
          cashierName: user.name,
          channel: s.channel || "offline",
          paymentMethod: s.payment_method || "QRIS",
          items: itemsBySale.get(s.id) || [],
          subtotal: totalRev,
          discount: 0,
          pbjtRate: 0,
          pbjtAmount: 0,
          grandTotal: totalRev,
          totalHpp: role === "cashier" ? 0 : Number(s.total_hpp) || 0,
          profit: role === "cashier" ? 0 : Number(s.net_profit) || 0,
          cashReceived: Number(s.cash_received) || totalRev,
          cashChange: Number(s.change_amount) || 0,
          note: "",
          createdAt: s.created_at,
        };
      });

      // Bangun aktivitas terbaru & alert margin/pajak
      runtime.activities = runtime.transactions.slice(0, 10).map((t) => ({
        title: `Transaksi ${t.invoiceNo}`,
        detail: `${formatRpCompact(t.grandTotal)} (${t.paymentMethod})`,
        time: new Date(t.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
        tone: "amber",
      }));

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
    const prodSummaryGrid = document.querySelector("#view-produk .grid.grid-cols-2");
    if (prodAvgBox) prodAvgBox.classList.toggle("hidden", isCashier);
    if (prodBtnAdd) prodBtnAdd.classList.toggle("hidden", isCashier);
    if (prodSummaryGrid) prodSummaryGrid.classList.toggle("hidden", isCashier);

    const teamCard = document.getElementById("teamManagementCard");
    const editBtn = document.getElementById("btnToggleEditProfil");
    const roNotice = document.getElementById("profEmployeeReadOnlyNotice");
    if (teamCard) teamCard.classList.toggle("hidden", !isOwner);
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

    if (viewId === "view-dashboard") renderDashboard();
    if (viewId === "view-dashboard-kasir") renderKasirDashboard();
    if (viewId === "view-bahan") renderIngredientsList();
    if (viewId === "view-tambah-produk") populateBomIngredientSelect();
    if (viewId === "view-produk") renderProductsList();
    if (viewId === "view-kasir") {
      renderKasirCatalog();
      renderCart();
      renderKasirHistory();
    }
    if (viewId === "view-laporan") updateLaporanFilters();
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
    const errBox = document.getElementById("authFormError");
    const errText = document.getElementById("authFormErrorText");
    if (errText) errText.textContent = msg;
    if (errBox) errBox.classList.remove("hidden");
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
      navigateTo(getDefaultViewForRole(profile.role));
    } catch (err) {
      console.error("Auth error:", err);
      showAuthError(err.message || "Terjadi kendala saat menghubungi server Supabase.");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  function logoutUser() {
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
    menu.style.top = `${Math.min(window.innerHeight - 280, rect.bottom + 8)}px`;
    menu.style.right = `${Math.max(12, window.innerWidth - rect.right)}px`;
    menu.classList.remove("hidden");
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
      .map(
        (ing) => `
        <div class="ingredient-card netto-card p-4">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h3 class="text-[15px] font-bold text-[#142B50] leading-snug truncate">${escapeHtml(ing.name)}</h3>
              <p class="text-xs text-[#64748B] mt-0.5">${escapeHtml(ing.category)} &bull; Beli: ${ing.purchaseQty} ${escapeHtml(ing.purchaseUnit)}</p>
              <span class="inline-flex items-center gap-1 mt-2 px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#16A36A] text-[11px] font-bold">
                <i data-lucide="check-circle-2" class="w-3 h-3"></i>
                <span>Harga Bersih: ${formatRpDecimal(ing.netUnitCost)} / ${escapeHtml(ing.baseUnit)}</span>
              </span>
            </div>
            <div class="text-right shrink-0 flex flex-col items-end gap-1.5">
              <p class="text-[15px] font-extrabold text-[#142B50] tabular-nums">${formatRpCompact(ing.purchasePrice)}</p>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="openRestockModal('${ing.id}')" title="Tambah Stok Bahan"
                  class="px-2.5 py-1 rounded-lg bg-[#FEF3C7] text-[11px] font-bold text-[#B45309] hover:bg-[#FDE68A]">+ Stok</button>
                <button type="button" onclick="editIngredient('${ing.id}')" title="Edit Bahan"
                  class="px-2.5 py-1 rounded-lg bg-[#F4F6FA] text-[11px] font-bold text-[#142B50] hover:bg-[#E6EAF1]">Edit</button>
                <button type="button" onclick="deleteIngredient('${ing.id}')" title="Hapus Bahan"
                  class="px-2 py-1 rounded-lg bg-[#FEE2E2] text-[11px] font-bold text-[#DC2626] hover:bg-[#FECACA]">Hapus</button>
              </div>
            </div>
          </div>
          <div class="border-t border-[#E6EAF1] mt-3 pt-2.5 grid grid-cols-3 gap-2 text-xs">
            <div>
              <p class="text-[10.5px] text-[#94A3B8]">Satuan Pakai</p>
              <p class="font-bold text-[#0F172A] tabular-nums mt-0.5">${ing.baseQty.toLocaleString("id-ID")} ${escapeHtml(ing.baseUnit)}</p>
            </div>
            <div>
              <p class="text-[10.5px] text-[#94A3B8]">Yield</p>
              <p class="font-bold text-[#0F172A] tabular-nums mt-0.5">${ing.yieldPercent}%</p>
            </div>
            <div>
              <p class="text-[10.5px] text-[#94A3B8]">Update</p>
              <p class="font-bold text-[#0F172A] mt-0.5">${escapeHtml(ing.updatedAt)}</p>
            </div>
          </div>
        </div>`
      )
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
    const isCashier = user ? normalizeRole(user.role) === "cashier" : false;
    const all = getBizProducts().filter((p) => (isCashier ? p.isActive !== false : true));
    const query = (document.getElementById("productSearch")?.value || document.getElementById("prodSearch")?.value || "").trim().toLowerCase();

    const filtered = all.filter((p) => {
      const catOk = activeProdCategory === "Semua" || p.category === activeProdCategory;
      const qOk = !query || p.name.toLowerCase().includes(query);
      return catOk && qOk;
    });

    const countEl = document.getElementById("prodTotalCount");
    const avgEl = document.getElementById("prodAvgMargin");
    if (countEl) countEl.textContent = `${all.length} Produk`;
    if (avgEl && !isCashier) {
      if (all.length === 0) avgEl.textContent = "0%";
      else {
        const avg = all.reduce((s, p) => s + C.calculateMargin(p.offlinePrice, p.hppPerPortion).marginPercent, 0) / all.length;
        avgEl.textContent = `${avg.toFixed(1)}%`;
      }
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
                    <p class="text-[10.5px] text-[#64748B] tabular-nums">Online: ${formatRp(pricing.online.recommendedPrice)}</p>
                  </div>
                  <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${badgeCls}">
                    ${pricing.offline.marginPercentRounded}% &bull; ${pricing.offline.status.label}
                  </span>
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
                  class="flex-1 py-2 rounded-xl bg-[#F4F6FA] text-[#142B50] font-bold hover:bg-[#E6EAF1]">Lihat Resep</button>
                <button type="button" onclick="openEditProductForm('${p.id}')"
                  class="flex-1 py-2 rounded-xl bg-[#142B50] text-white font-bold hover:bg-[#0F2240]">Edit Produk</button>
              </div>
            </div>
          </div>`;
      })
      .join("");
    if (window.lucide) window.lucide.createIcons();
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
    setTxt("resepProdSku", `${prod.sku} • ${prod.category}`);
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
  function restoreRecipeVersion(ver) {
    alert(`Versi resep ${ver} dipulihkan.`);
    navigateTo("view-resep");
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

  function getKasirTotals() {
    const discountInput = parseFloat(document.getElementById("kasirDiscountInput")?.value || "0");
    const pbjtEnabled = Boolean(document.getElementById("pbjtEnabled")?.checked);
    const pbjtRatePercent = parseFloat(document.getElementById("pbjtRateInput")?.value || "0");
    return C.calculatePosTotals({
      items: cart,
      discountAmount: discountInput,
      pbjtEnabled,
      pbjtRatePercent,
    });
  }

  function goToKasirStep(step) {
    if (step === "method") {
      if (cart.length === 0) {
        const err = document.getElementById("kasirCartError");
        if (err) {
          err.textContent = "Keranjang masih kosong. Tambahkan produk terlebih dahulu.";
          err.classList.remove("hidden");
        }
        return;
      }
      document.getElementById("kasirCartError")?.classList.add("hidden");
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

  function proceedToPayDetail() {
    const { grandTotal } = getKasirTotals();
    const totalEl = document.getElementById("kasirDetailTotal");
    const titleEl = document.getElementById("kasirDetailHeaderTitle");
    if (totalEl) totalEl.textContent = formatRpCompact(grandTotal);
    if (titleEl) titleEl.textContent = `Pembayaran ${kasirPayment}`;
    document.getElementById("kasirCheckoutError")?.classList.add("hidden");

    ["payDetailQris", "payDetailBank", "payDetailCash"].forEach((id) => {
      document.getElementById(id)?.classList.add("hidden");
    });
    if (kasirPayment === "QRIS") document.getElementById("payDetailQris")?.classList.remove("hidden");
    else if (kasirPayment === "Transfer Bank") document.getElementById("payDetailBank")?.classList.remove("hidden");
    else {
      document.getElementById("payDetailCash")?.classList.remove("hidden");
      const cashInp = document.getElementById("kasirCashReceived");
      if (cashInp && (!cashInp.value || Number(cashInp.value) === 0)) cashInp.value = grandTotal;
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
    const received = parseFloat(document.getElementById("kasirCashReceived")?.value || "0");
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

  async function completeCheckout() {
    const user = getCurrentUser();
    const biz = getCurrentBusiness();
    if (!user || !biz) return;

    const errBox = document.getElementById("kasirCheckoutError");
    const totals = getKasirTotals();

    if (cart.length === 0) {
      if (errBox) {
        errBox.textContent = "Keranjang masih kosong. Tambahkan produk terlebih dahulu.";
        errBox.classList.remove("hidden");
      }
      return;
    }

    let cashReceived = totals.grandTotal;
    let cashChange = 0;
    if (kasirPayment === "Tunai") {
      cashReceived = parseFloat(document.getElementById("kasirCashReceived")?.value || "0");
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

    const seq = getBizTransactions().length + 1;
    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    const invoiceNo = `INV-${ymd}-${String(seq).padStart(4, "0")}`;
    const note = (document.getElementById("kasirOrderNote")?.value || "").trim();

    try {
      const db = getDb();
      // Ambil HPP produk terbaru dari tabel products agar locked_unit_hpp akurat meski kasir tidak melihatnya
      const prodIds = cart.map((i) => i.productId);
      const { data: prodHppRows, error: hppErr } = await db
        .from("products")
        .select("id, total_hpp")
        .in("id", prodIds);
      if (hppErr) throw hppErr;

      const hppMap = new Map((prodHppRows || []).map((r) => [r.id, Number(r.total_hpp) || 0]));
      const lockedItems = cart.map((i) => {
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

      const totalHpp = lockedItems.reduce((s, i) => s + i.subtotalHpp, 0);
      const netProfit = C.calculateTransactionProfit({
        netSales: totals.netAfterDiscount,
        historicalHpp: totalHpp,
        commissionAmount: 0,
        otherVariableCosts: 0,
      });

      const { data: saleRow, error: saleErr } = await db
        .from("sales")
        .insert([
          {
            business_id: biz.id,
            cashier_id: user.id,
            invoice_number: invoiceNo,
            channel: "offline",
            payment_method: kasirPayment,
            total_revenue: totals.grandTotal,
            total_hpp: totalHpp,
            net_profit: netProfit,
            cash_received: cashReceived,
            change_amount: cashChange,
          },
        ])
        .select()
        .single();
      if (saleErr) throw saleErr;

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

      const trxObj = {
        id: saleRow.id,
        businessId: biz.id,
        invoiceNo,
        cashierId: user.id,
        cashierName: user.name,
        channel: "Offline",
        paymentMethod: kasirPayment,
        items: lockedItems,
        subtotal: totals.subtotal,
        discount: totals.discount,
        pbjtRate: totals.pbjtRatePercent,
        pbjtAmount: totals.pbjtAmount,
        grandTotal: totals.grandTotal,
        cashReceived,
        cashChange,
        note,
        createdAt: saleRow.created_at || now.toISOString(),
      };

      lastCompletedTransaction = trxObj;
      populateReceiptFromTransaction(trxObj);
      document.getElementById("kasirSuccessInvoice").textContent = invoiceNo;

      await syncBusinessDataFromSupabase();
      renderKasirHistory();
      renderDashboard();
      renderKasirDashboard();
      goToKasirStep("success");
    } catch (err) {
      console.error("Checkout gagal:", err);
      if (errBox) {
        errBox.textContent = `Gagal menyimpan transaksi ke Supabase: ${err.message || err}`;
        errBox.classList.remove("hidden");
      }
    }
  }

  function populateReceiptFromTransaction(trx) {
    if (!trx) return;
    const biz = getCurrentBusiness();
    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setTxt("receiptInvoiceNo", trx.invoiceNo);
    const d = new Date(trx.createdAt);
    setTxt("receiptTime", d.toLocaleDateString("id-ID") + " " + d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }));
    setTxt("receiptCashier", trx.cashierName);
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
    if (cashBlock) {
      if (trx.paymentMethod === "Tunai") {
        cashBlock.classList.remove("hidden");
        setTxt("receiptCashReceived", `Rp ${trx.cashReceived.toLocaleString("id-ID")}`);
        setTxt("receiptCashChange", `Rp ${trx.cashChange.toLocaleString("id-ID")}`);
      } else {
        cashBlock.classList.add("hidden");
      }
    }

    const noteRow = document.getElementById("receiptNoteRow");
    if (noteRow) {
      noteRow.classList.toggle("hidden", !trx.note);
      setTxt("receiptNote", trx.note || "—");
    }

    const rBizName = document.getElementById("receiptBizName");
    if (rBizName && biz) rBizName.textContent = biz.name.toUpperCase();
  }

  function copyReceiptText() {
    const trx = lastCompletedTransaction;
    if (!trx) {
      alert("Belum ada struk transaksi.");
      return;
    }
    const biz = getCurrentBusiness();
    const d = new Date(trx.createdAt);
    const tgl = d.toLocaleDateString("id-ID") + " " + d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    const itemsTxt = trx.items
      .map((i) => `${i.name} (${i.qty}x)\n  ${i.qty} x ${i.unitPrice.toLocaleString("id-ID")}  ->  ${i.subtotalPrice.toLocaleString("id-ID")}`)
      .join("\n");
    const cashTxt =
      trx.paymentMethod === "Tunai"
        ? `--------------------------------\nTUNAI DITERIMA : Rp ${trx.cashReceived.toLocaleString("id-ID")}\nKEMBALIAN      : Rp ${trx.cashChange.toLocaleString("id-ID")}\n`
        : "";
    const text =
      `================================\n` +
      `  ${(biz ? biz.name : "NETTO POS").toUpperCase()}\n` +
      `================================\n` +
      `No. Struk : ${trx.invoiceNo}\n` +
      `Tanggal   : ${tgl}\n` +
      `Kasir     : ${trx.cashierName}\n` +
      `Metode    : ${trx.paymentMethod}\n` +
      `--------------------------------\n` +
      `${itemsTxt}\n` +
      `--------------------------------\n` +
      `Subtotal  : ${trx.subtotal.toLocaleString("id-ID")}\n` +
      `Diskon    : ${trx.discount > 0 ? "-" + trx.discount.toLocaleString("id-ID") : "0"}\n` +
      (trx.pbjtAmount > 0 ? `PBJT (${trx.pbjtRate}%) : ${trx.pbjtAmount.toLocaleString("id-ID")}\n` : "") +
      `--------------------------------\n` +
      `TOTAL TAGIHAN : Rp ${trx.grandTotal.toLocaleString("id-ID")}\n` +
      cashTxt +
      `--------------------------------\n` +
      `  Terima Kasih Atas Kunjungan\n` +
      `  Barang yang sudah dibeli\n` +
      `  tidak dapat ditukar/kembali\n` +
      `================================`;
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(() => {});
    alert(`Struk ${trx.invoiceNo} berhasil disalin:\n\n${text}`);
  }

  function startNewKasirTransaction() {
    cart = [];
    const disc = document.getElementById("kasirDiscountInput");
    if (disc) disc.value = 0;
    const note = document.getElementById("kasirOrderNote");
    if (note) note.value = "";
    renderCart();
    goToKasirStep("cart");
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
      .map(
        (t) => `
        <div class="py-2 flex items-center justify-between gap-2">
          <div>
            <p class="font-bold text-[#142B50] tabular-nums">${escapeHtml(t.invoiceNo)}</p>
            <p class="text-[10.5px] text-[#64748B]">Offline &bull; ${escapeHtml(t.paymentMethod)} &bull; ${escapeHtml(t.cashierName)}</p>
          </div>
          <span class="font-extrabold text-[#142B50] tabular-nums">${formatRpCompact(t.grandTotal)}</span>
        </div>`
      )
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
    const trxs = getBizTransactions();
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
    const trxs = getBizTransactions();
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
    const trxs = getBizTransactions();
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
    const trxs = getBizTransactions();
    const omzet = trxs.reduce((s, t) => s + (t.subtotal - t.discount), 0);
    const hpp = trxs.reduce((s, t) => s + t.totalHpp, 0);
    const marginRes = C.calculateMargin(omzet, hpp);
    const grossProfit = marginRes.profit;
    const taxInfo = C.calculateUmkmTaxRadar({ previousTurnover: omzet });
    const netProfitAfterTax = grossProfit - taxInfo.estimatedPphFinal;
    const hppPct = omzet > 0 ? ((hpp / omzet) * 100).toFixed(1) : "0.0";
    const profitPct = marginRes.marginPercentRounded.toFixed(1);
    const netPct = omzet > 0 ? ((netProfitAfterTax / omzet) * 100).toFixed(1) : "0.0";
    const todayStr = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
    const bizName = biz ? biz.name : "NETTO POS";
    const bizAddr = biz?.address || "Indonesia";
    const bizPhone = biz?.phone || "-";
    const signerName = user ? user.name : "Pemilik Usaha";

    const reportHtml = `
      <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; color: #0F172A; padding: 28px 34px; background: #FFFFFF; font-size: 12px; line-height: 1.55;">
        <div style="text-align: center; border-bottom: 3px double #142B50; padding-bottom: 12px; margin-bottom: 18px;">
          <h1 style="margin: 0; font-size: 18px; font-weight: 800; color: #142B50;">${escapeHtml(bizName.toUpperCase())}</h1>
          <p style="margin: 3px 0 0; font-size: 11px; color: #475569;">${escapeHtml(bizAddr)} &bull; Telp: ${escapeHtml(bizPhone)}</p>
        </div>
        <div style="text-align: center; margin-bottom: 20px;">
          <h2 style="margin: 0; font-size: 14px; font-weight: 800; color: #142B50; text-transform: uppercase;">LAPORAN LABA RUGI &amp; REKAPITULASI PAJAK USAHA</h2>
          <p style="margin: 4px 0 0; font-size: 11.5px; font-weight: 600; color: #334155;">Periode: ${escapeHtml(period)}</p>
          <p style="margin: 2px 0 0; font-size: 10.5px; color: #64748B;">Disajikan dalam Rupiah (IDR) &bull; Tanggal Cetak: ${todayStr}</p>
        </div>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 11.5px;">
          <thead>
            <tr style="background-color: #142B50; color: #FFFFFF;">
              <th style="text-align: left; padding: 8px 10px; border: 1px solid #142B50;">Keterangan Akun</th>
              <th style="text-align: right; padding: 8px 10px; border: 1px solid #142B50; width: 90px;">Persentase</th>
              <th style="text-align: right; padding: 8px 10px; border: 1px solid #142B50; width: 150px;">Jumlah (Rp)</th>
            </tr>
          </thead>
          <tbody>
            <tr style="background-color: #F8FAFC;"><td colspan="3" style="padding: 7px 10px; font-weight: 800; color: #142B50; border: 1px solid #CBD5E1;">I. PENDAPATAN USAHA (REVENUE)</td></tr>
            <tr><td style="padding: 7px 10px 7px 22px; border: 1px solid #CBD5E1;">Penjualan Outlet (${trxs.length} Transaksi)</td><td style="padding: 7px 10px; text-align: right; border: 1px solid #CBD5E1;">100,0%</td><td style="padding: 7px 10px; text-align: right; border: 1px solid #CBD5E1;">${formatRp(omzet)}</td></tr>
            <tr style="background-color: #F8FAFC;"><td colspan="3" style="padding: 7px 10px; font-weight: 800; color: #142B50; border: 1px solid #CBD5E1;">II. BEBAN POKOK PENJUALAN (HPP / COGS)</td></tr>
            <tr><td style="padding: 7px 10px 7px 22px; border: 1px solid #CBD5E1;">Harga Pokok Penjualan (Historis Terkunci)</td><td style="padding: 7px 10px; text-align: right; border: 1px solid #CBD5E1;">${hppPct}%</td><td style="padding: 7px 10px; text-align: right; border: 1px solid #CBD5E1; color: #DC2626;">(${formatRp(hpp)})</td></tr>
            <tr style="background-color: #ECFDF5;"><td style="padding: 8px 10px; font-weight: 800; color: #142B50; border: 1px solid #CBD5E1;">LABA SETELAH HPP</td><td style="padding: 8px 10px; text-align: right; font-weight: 800; color: #16A36A; border: 1px solid #CBD5E1;">${profitPct}%</td><td style="padding: 8px 10px; text-align: right; font-weight: 800; color: #16A36A; border: 1px solid #CBD5E1;">${formatRp(grossProfit)}</td></tr>
            <tr style="background-color: #F8FAFC;"><td colspan="3" style="padding: 7px 10px; font-weight: 800; color: #142B50; border: 1px solid #CBD5E1;">III. ESTIMASI PPH FINAL UMKM (0,5%)</td></tr>
            <tr><td style="padding: 7px 10px 7px 22px; border: 1px solid #CBD5E1;">Estimasi PPh Final (Kuota Bebas Rp500 Juta)</td><td style="padding: 7px 10px; text-align: right; border: 1px solid #CBD5E1;">0,5%</td><td style="padding: 7px 10px; text-align: right; border: 1px solid #CBD5E1; color: #DC2626;">(${formatRp(taxInfo.estimatedPphFinal)})</td></tr>
            <tr style="background-color: #EFF6FF;"><td style="padding: 9px 10px; font-weight: 800; color: #142B50; border: 1px solid #CBD5E1;">LABA BERSIH SETELAH ESTIMASI PAJAK</td><td style="padding: 9px 10px; text-align: right; font-weight: 800; border: 1px solid #CBD5E1;">${netPct}%</td><td style="padding: 9px 10px; text-align: right; font-weight: 800; border: 1px solid #CBD5E1; border-bottom: 3px double #142B50;">${formatRp(netProfitAfterTax)}</td></tr>
          </tbody>
        </table>
        <table style="width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 11px;">
          <tr>
            <td style="width: 50%; text-align: center; padding: 8px;"><p>Disusun Oleh,</p><p style="font-weight: 700; color: #142B50;">Keuangan / Kasir</p><div style="height: 60px;"></div><p style="font-weight: 700; text-decoration: underline;">( ${escapeHtml(signerName)} )</p></td>
            <td style="width: 50%; text-align: center; padding: 8px;"><p>${escapeHtml(bizAddr)}, ${todayStr}</p><p style="font-weight: 700; color: #142B50;">Mengetahui / Menyetujui,</p><div style="height: 60px;"></div><p style="font-weight: 700; text-decoration: underline;">( ${escapeHtml(signerName)} )</p></td>
          </tr>
        </table>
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
          margin: 10,
          filename: `${docTitle}.pdf`,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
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
    openProductRecipe,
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
    clearCart,
    goToKasirStep,
    selectPayCard,
    proceedToPayDetail,
    renderCart,
    updateCashChange,
    completeCheckout,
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
    if (switcher) switcher.classList.toggle("hidden", !isDesktop);
    updateAllSlidingPills();
  }

  window.addEventListener("resize", syncResponsiveMode);

  document.addEventListener("DOMContentLoaded", async () => {
    syncResponsiveMode();
    const session = loadSession();
    if (session && session.user && session.business) {
      runtime.user = { ...session.user, role: normalizeRole(session.user.role) };
      runtime.business = session.business;
      applyRolePermissions();
      await syncBusinessDataFromSupabase();
      navigateTo(getDefaultViewForRole(runtime.user.role));
    } else {
      applyRolePermissions();
      navigateTo("view-login");
    }
    if (window.lucide) window.lucide.createIcons();
  });
})();
