/**
 * NETTO POS — Modul Kalkulasi Bisnis Resmi (Murni Logika, Tanpa Manipulasi DOM)
 * Mengacu pada PRD Bagian 7.4, 7.5, 7.6, 7.8, Bagian 9, serta agent.md Bagian 4.
 *
 * Seluruh fungsi bersifat pure function dan dapat digunakan di Browser (window.NettoCalculator)
 * maupun Node.js (CommonJS module.exports) untuk pengujian.
 */
  (function (root, factory) {
    if (typeof module === "object" && module.exports) {
      module.exports = factory();
    } else {
      root.NettoCalculator = factory();
    }
  })(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    // ===========================================================================
    // KONSTANTA RESMI PRD & PAJAK UMKM
    // ===========================================================================
    const UMKM_TAX_FREE_QUOTA = 500000000; // Rp500.000.000 / tahun pajak (WP OP PP 55/2022)
    const UMKM_PPH_FINAL_RATE = 0.005; // 0,5%
    const DEFAULT_ONLINE_COMMISSION_PERCENT = 25; // 25%
    const DEFAULT_PBJT_PERCENT = 10; // 10%

    const UNIT_CONVERSION_MAP = {
      gram: { baseUnit: "gram", multiplier: 1 },
      g: { baseUnit: "gram", multiplier: 1 },
      kilogram: { baseUnit: "gram", multiplier: 1000 },
      kg: { baseUnit: "gram", multiplier: 1000 },
      mililiter: { baseUnit: "ml", multiplier: 1 },
      ml: { baseUnit: "ml", multiplier: 1 },
      liter: { baseUnit: "ml", multiplier: 1000 },
      l: { baseUnit: "ml", multiplier: 1000 },
      pcs: { baseUnit: "pcs", multiplier: 1 },
      buah: { baseUnit: "pcs", multiplier: 1 },
    };

    function toNumber(value, fallback = 0) {
      const num = Number(value);
      return Number.isFinite(num) ? num : fallback;
    }

    /**
     * Mengonversi jumlah & satuan beli bahan baku ke satuan dasar pemakaian (gram, ml, atau pcs).
     *
     * @param {number} qty - Jumlah beli
     * @param {string} unit - Satuan beli ('gram', 'kilogram', 'mililiter', 'liter', 'pcs', dll.)
     * @returns {{ baseQty: number, baseUnit: string, multiplier: number }}
     */
    function convertToBaseUnit(qty, unit) {
      const normalizedUnit = String(unit || "gram").trim().toLowerCase();
      const mapping = UNIT_CONVERSION_MAP[normalizedUnit] || {
        baseUnit: normalizedUnit || "pcs",
        multiplier: 1,
      };
      const safeQty = Math.max(0, toNumber(qty, 0));
      return {
        baseQty: safeQty * mapping.multiplier,
        baseUnit: mapping.baseUnit,
        multiplier: mapping.multiplier,
      };
    }

    // ===========================================================================
    // 1. HARGA BERSIH BAHAN BAKU (YIELD COST CALCULATOR — PRD 7.4 & 9)
    // ===========================================================================

    /**
     * Menghitung harga bersih per satuan pakai bahan baku dengan memperhitungkan yield (%).
     * Rumus PRD 9: Harga beli ÷ (jumlah beli dalam satuan dasar × yield desimal)
     * Contoh PRD: Rp120.000 ÷ (1.000 gram × 0,95) = Rp126,3158 per gram (dibulatkan 2 desimal: Rp126,32)
     *
     * @param {Object} params
     * @param {number} params.purchasePrice - Harga beli total (Rp)
     * @param {number} params.purchaseQty - Jumlah beli
     * @param {string} [params.purchaseUnit="gram"] - Satuan beli
     * @param {number} [params.yieldPercent=100] - Persentase yield (1–100)
     * @returns {{
     *   valid: boolean,
     *   error: string|null,
     *   purchasePrice: number,
     *   baseQty: number,
     *   baseUnit: string,
     *   yieldPercent: number,
     *   usableQty: number,
     *   netUnitCost: number,
     *   netUnitCostRounded: number
     * }}
     */
    function calculateIngredientNetCost({
      purchasePrice,
      purchaseQty,
      purchaseUnit = "gram",
      yieldPercent = 100,
    }) {
      const price = toNumber(purchasePrice, 0);
      const qty = toNumber(purchaseQty, 0);
      const yieldPct = toNumber(yieldPercent, 0);

      if (price <= 0) {
        return {
          valid: false,
          error: "Harga beli harus lebih besar dari 0.",
          purchasePrice: price,
          baseQty: 0,
          baseUnit: convertToBaseUnit(0, purchaseUnit).baseUnit,
          yieldPercent: yieldPct,
          usableQty: 0,
          netUnitCost: 0,
          netUnitCostRounded: 0,
        };
      }

      if (qty <= 0) {
        return {
          valid: false,
          error: "Jumlah beli harus lebih besar dari 0.",
          purchasePrice: price,
          baseQty: 0,
          baseUnit: convertToBaseUnit(0, purchaseUnit).baseUnit,
          yieldPercent: yieldPct,
          usableQty: 0,
          netUnitCost: 0,
          netUnitCostRounded: 0,
        };
      }

      if (yieldPct < 1 || yieldPct > 100) {
        return {
          valid: false,
          error: "Yield wajib berada di rentang 1% sampai 100%.",
          purchasePrice: price,
          baseQty: 0,
          baseUnit: convertToBaseUnit(0, purchaseUnit).baseUnit,
          yieldPercent: yieldPct,
          usableQty: 0,
          netUnitCost: 0,
          netUnitCostRounded: 0,
        };
      }

      const { baseQty, baseUnit } = convertToBaseUnit(qty, purchaseUnit);
      const usableQty = baseQty * (yieldPct / 100);
      const netUnitCost = usableQty > 0 ? price / usableQty : 0;

      return {
        valid: true,
        error: null,
        purchasePrice: price,
        baseQty,
        baseUnit,
        yieldPercent: yieldPct,
        usableQty,
        netUnitCost,
        netUnitCostRounded: Math.round(netUnitCost * 100) / 100,
      };
    }

    // ===========================================================================
    // 2. KALKULATOR HPP RESEP PRODUK / BOM (PRD 7.5 & 9)
    // ===========================================================================

    /**
     * Menghitung total HPP resep produk (Recipe Builder / BOM) dan HPP per porsi.
     * Rumus PRD 9: Σ(takaran × harga bersih) ÷ batch yield + kemasan + overhead
     *
     * @param {Object} params
     * @param {Array<{ name?: string, dosageQty: number, netUnitCost: number }>} [params.items=[]]
     * @param {number} [params.batchYield=1] - Jumlah porsi yang dihasilkan per 1 resep (minimal 1)
     * @param {number} [params.packagingCost=0] - Biaya kemasan per porsi (Rp)
     * @param {number} [params.overheadCost=0] - Biaya overhead (Rp)
     * @param {"per_portion"|"per_batch"} [params.overheadType="per_portion"] - Skema overhead
     * @returns {{
     *   valid: boolean,
     *   error: string|null,
     *   itemDetails: Array<{ name: string, dosageQty: number, netUnitCost: number, subtotalCost: number }>,
     *   totalIngredientsCost: number,
     *   ingredientsCostPerPortion: number,
     *   packagingCostPerPortion: number,
     *   overheadCostPerPortion: number,
     *   batchYield: number,
     *   totalBatchHpp: number,
     *   hppPerPortion: number,
     *   hppPerPortionRounded: number
     * }}
     */
    function calculateRecipeHpp({
      items = [],
      batchYield = 1,
      packagingCost = 0,
      overheadCost = 0,
      overheadType = "per_portion",
    }) {
      const safeBatchYield = toNumber(batchYield, 1);
      if (safeBatchYield <= 0) {
        return {
          valid: false,
          error: "Batch yield minimal harus lebih besar dari 0.",
          itemDetails: [],
          totalIngredientsCost: 0,
          ingredientsCostPerPortion: 0,
          packagingCostPerPortion: 0,
          overheadCostPerPortion: 0,
          batchYield: safeBatchYield,
          totalBatchHpp: 0,
          hppPerPortion: 0,
          hppPerPortionRounded: 0,
        };
      }

      const safePackaging = Math.max(0, toNumber(packagingCost, 0));
      const safeOverhead = Math.max(0, toNumber(overheadCost, 0));

      const itemDetails = (Array.isArray(items) ? items : []).map((item) => {
        const dosageQty = Math.max(0, toNumber(item?.dosageQty, 0));
        const netUnitCost = Math.max(0, toNumber(item?.netUnitCost, 0));
        const subtotalCost = dosageQty * netUnitCost;
        return {
          name: String(item?.name || "Bahan"),
          dosageQty,
          netUnitCost,
          subtotalCost,
        };
      });

      const totalIngredientsCost = itemDetails.reduce((sum, item) => sum + item.subtotalCost, 0);
      const ingredientsCostPerPortion = totalIngredientsCost / safeBatchYield;
      const overheadCostPerPortion =
        overheadType === "per_batch" ? safeOverhead / safeBatchYield : safeOverhead;

      const hppPerPortion = ingredientsCostPerPortion + safePackaging + overheadCostPerPortion;
      const totalBatchHpp = hppPerPortion * safeBatchYield;

      return {
        valid: true,
        error: null,
        itemDetails,
        totalIngredientsCost,
        ingredientsCostPerPortion,
        packagingCostPerPortion: safePackaging,
        overheadCostPerPortion,
        batchYield: safeBatchYield,
        totalBatchHpp,
        hppPerPortion,
        hppPerPortionRounded: Math.round(hppPerPortion),
      };
    }

    // ===========================================================================
    // 3. SIMULASI HARGA OFFLINE VS ONLINE, LABA BERSIH & MARGIN (PRD 7.5, 9 & agent.md)
    // ===========================================================================

    /**
     * Menentukan status kesehatan margin berdasarkan aturan resmi agent.md Bagian 4.2:
     * - Sehat  : >= 30%
     * - Tipis  : 15% – 29,99%
     * - Kritis : < 15% (dan >= 0%)
     * - Rugi   : < 0%
     *
     * @param {number} marginPercent
     * @returns {{ label: "Sehat"|"Tipis"|"Kritis"|"Rugi", tone: "green"|"amber"|"red" }}
     */
    function getMarginStatus(marginPercent) {
      const pct = toNumber(marginPercent, 0);
      if (pct < 0) return { label: "Rugi", tone: "red" };
      if (pct < 15) return { label: "Kritis", tone: "red" };
      if (pct < 30) return { label: "Tipis", tone: "amber" };
      return { label: "Sehat", tone: "green" };
    }

    /**
     * Menghitung persentase margin kotor/kontribusi terhadap harga jual.
     * Rumus PRD 9: (Harga jual − HPP) ÷ harga jual × 100%
     *
     * @param {number} sellingPrice
     * @param {number} hpp
     * @returns {{ profit: number, marginPercent: number, marginPercentRounded: number, status: { label: string, tone: string } }}
     */
    function calculateMargin(sellingPrice, hpp) {
      const price = Math.max(0, toNumber(sellingPrice, 0));
      const cost = Math.max(0, toNumber(hpp, 0));
      const profit = price - cost;
      const marginPercent = price > 0 ? (profit / price) * 100 : 0;
      const marginPercentRounded = Math.round(marginPercent * 10) / 10;
      return {
        profit,
        marginPercent,
        marginPercentRounded,
        status: getMarginStatus(marginPercent),
      };
    }

    /**
     * Simulasi harga jual Offline vs Online (memperhitungkan komisi platform pesan-antar),
     * potongan komisi, laba bersih per porsi, dan persentase margin.
     * Rumus PRD 9:
     * - Harga online rekomendasi = Harga offline ÷ (1 − komisi desimal)
     * - Laba bersih online = Harga online − potongan komisi − HPP
     *
     * @param {Object} params
     * @param {number} params.hppPerPortion - HPP per porsi (Rp)
     * @param {number} params.offlinePrice - Harga jual offline (Rp)
     * @param {number} [params.onlineCommissionPercent=25] - Komisi platform (%)
     * @param {number|null} [params.customOnlinePrice=null] - Harga jual online aktual jika diubah manual
     * @param {number} [params.roundOnlineStep=1] - Pembulatan harga online rekomendasi (mis. 100 untuk kelipatan Rp100, 1 untuk tanpa pembulatan)
     * @returns {{
     *   valid: boolean,
     *   error: string|null,
     *   hppPerPortion: number,
     *   offline: {
     *     sellingPrice: number,
     *     netProfit: number,
     *     marginPercent: number,
     *     marginPercentRounded: number,
     *     status: { label: string, tone: string }
     *   },
     *   online: {
     *     commissionPercent: number,
     *     recommendedPriceExact: number,
     *     recommendedPrice: number,
     *     sellingPrice: number,
     *     commissionAmount: number,
     *     netRevenue: number,
     *     netProfit: number,
     *     marginPercentOnSelling: number,
     *     marginPercentOnSellingRounded: number,
     *     marginPercentOnNet: number,
     *     marginPercentOnNetRounded: number,
     *     status: { label: string, tone: string }
     *   }
     * }}
     */
    function calculateChannelPricing({
      hppPerPortion,
      offlinePrice,
      onlineCommissionPercent = DEFAULT_ONLINE_COMMISSION_PERCENT,
      customOnlinePrice = null,
      roundOnlineStep = 1,
    }) {
      const hpp = Math.max(0, toNumber(hppPerPortion, 0));
      const offPrice = Math.max(0, toNumber(offlinePrice, 0));
      const commPct = toNumber(onlineCommissionPercent, DEFAULT_ONLINE_COMMISSION_PERCENT);

      if (commPct < 0 || commPct >= 100) {
        return {
          valid: false,
          error: "Komisi online harus di antara 0% dan kurang dari 100%.",
          hppPerPortion: hpp,
          offline: {
            sellingPrice: offPrice,
            netProfit: offPrice - hpp,
            marginPercent: 0,
            marginPercentRounded: 0,
            status: getMarginStatus(0),
          },
          online: {
            commissionPercent: commPct,
            recommendedPriceExact: 0,
            recommendedPrice: 0,
            sellingPrice: 0,
            commissionAmount: 0,
            netRevenue: 0,
            netProfit: 0,
            marginPercentOnSelling: 0,
            marginPercentOnSellingRounded: 0,
            marginPercentOnNet: 0,
            marginPercentOnNetRounded: 0,
            status: getMarginStatus(0),
          },
        };
      }

      const offEval = calculateMargin(offPrice, hpp);
      const commDecimal = commPct / 100;
      const recommendedPriceExact = commDecimal < 1 ? offPrice / (1 - commDecimal) : 0;
      const step = Math.max(1, toNumber(roundOnlineStep, 1));
      const recommendedPrice =
        step > 1 ? Math.ceil(recommendedPriceExact / step) * step : Math.round(recommendedPriceExact);

      const activeOnlinePrice =
        customOnlinePrice !== null && customOnlinePrice !== undefined && Number.isFinite(Number(customOnlinePrice))
          ? Math.max(0, Number(customOnlinePrice))
          : recommendedPrice;

      const commissionAmount = Math.round(activeOnlinePrice * commDecimal);
      const netRevenue = activeOnlinePrice - commissionAmount;
      const netProfitOnline = netRevenue - hpp;
      const marginPercentOnSelling = activeOnlinePrice > 0 ? (netProfitOnline / activeOnlinePrice) * 100 : 0;
      const marginPercentOnNet = netRevenue > 0 ? (netProfitOnline / netRevenue) * 100 : 0;

      return {
        valid: true,
        error: null,
        hppPerPortion: hpp,
        offline: {
          sellingPrice: offPrice,
          netProfit: offEval.profit,
          marginPercent: offEval.marginPercent,
          marginPercentRounded: offEval.marginPercentRounded,
          status: offEval.status,
        },
        online: {
          commissionPercent: commPct,
          recommendedPriceExact,
          recommendedPrice,
          sellingPrice: activeOnlinePrice,
          commissionAmount,
          netRevenue,
          netProfit: netProfitOnline,
          marginPercentOnSelling,
          marginPercentOnSellingRounded: Math.round(marginPercentOnSelling * 10) / 10,
          marginPercentOnNet,
          marginPercentOnNetRounded: Math.round(marginPercentOnNet * 10) / 10,
          status: getMarginStatus(marginPercentOnSelling),
        },
      };
    }

    /**
     * Menghitung laba bersih transaksi (PRD 9):
     * Laba transaksi = Penjualan bersih − HPP historis − komisi − biaya variabel lain
     *
     * @param {Object} params
     * @param {number} params.netSales
     * @param {number} params.historicalHpp
     * @param {number} [params.commissionAmount=0]
     * @param {number} [params.otherVariableCosts=0]
     * @returns {number}
     */
    function calculateTransactionProfit({
      netSales,
      historicalHpp,
      commissionAmount = 0,
      otherVariableCosts = 0,
    }) {
      return (
        toNumber(netSales, 0) -
        toNumber(historicalHpp, 0) -
        toNumber(commissionAmount, 0) -
        toNumber(otherVariableCosts, 0)
      );
    }

    /**
     * Menghitung ringkasan keranjang POS / Kasir beserta diskon dan PBJT opsional (PRD 7.6).
     *
     * @param {Object} params
     * @param {Array<{ price: number, qty: number }>} [params.items=[]]
     * @param {number} [params.discountAmount=0]
     * @param {boolean} [params.pbjtEnabled=true]
     * @param {number} [params.pbjtRatePercent=10]
     * @returns {{
     *   totalQty: number,
     *   subtotal: number,
     *   discount: number,
     *   netAfterDiscount: number,
     *   pbjtRatePercent: number,
     *   pbjtAmount: number,
     *   grandTotal: number
     * }}
     */
    function calculatePosTotals({
      items = [],
      discountAmount = 0,
      pbjtEnabled = true,
      pbjtRatePercent = DEFAULT_PBJT_PERCENT,
    }) {
      const safeItems = Array.isArray(items) ? items : [];
      const totalQty = safeItems.reduce((sum, item) => sum + Math.max(0, toNumber(item?.qty, 0)), 0);
      const subtotal = safeItems.reduce(
        (sum, item) => sum + Math.max(0, toNumber(item?.price, 0)) * Math.max(0, toNumber(item?.qty, 0)),
        0
      );
      const discount = Math.min(subtotal, Math.max(0, toNumber(discountAmount, 0)));
      const netAfterDiscount = Math.max(0, subtotal - discount);
      const effectiveRate = pbjtEnabled ? Math.max(0, toNumber(pbjtRatePercent, 0)) : 0;
      const pbjtAmount = Math.round(netAfterDiscount * (effectiveRate / 100));
      const grandTotal = netAfterDiscount + pbjtAmount;

      return {
        totalQty,
        subtotal,
        discount,
        netAfterDiscount,
        pbjtRatePercent: effectiveRate,
        pbjtAmount,
        grandTotal,
      };
    }

    // ===========================================================================
    // 4. TAX RADAR — AKUMULASI OMZET KUOTA BEBAS PAJAK PPH FINAL 0,5% UMKM (PRD 7.3 & 7.8)
    // ===========================================================================

    /**
     * Menghitung akumulasi omzet terhadap kuota bebas pajak PPh Final 0,5% UMKM (Rp500.000.000)
     * untuk Wajib Pajak Orang Pribadi yang memenuhi syarat fasilitas PP 55/2022.
     *
     * @param {Object} params
     * @param {number} [params.previousTurnover=0] - Akumulasi omzet tahun berjalan sebelum transaksi/periode ini (Rp)
     * @param {number} [params.additionalTurnover=0] - Tambahan omzet baru (Rp)
     * @param {boolean} [params.isIndividualTaxpayerEligible=true] - Apakah WP Orang Pribadi memenuhi fasilitas bebas Rp500 jt
     * @param {number} [params.quotaLimit=500000000] - Ambang batas bebas pajak UMKM (default Rp500.000.000)
     * @param {number} [params.taxRate=0.005] - Tarif PPh Final UMKM (default 0,5% = 0.005)
     * @returns {{
     *   previousTurnover: number,
     *   additionalTurnover: number,
     *   cumulativeTurnover: number,
     *   quotaLimit: number,
     *   remainingQuota: number,
     *   progressPercent: number,
     *   progressPercentRounded: number,
     *   isExceedingQuota: boolean,
     *   taxableTurnover: number,
     *   estimatedPphFinal: number,
     *   status: "Aman"|"Mendekati Batas"|"Melebihi Ambang"
     * }}
     */
    function calculateUmkmTaxRadar({
      previousTurnover = 0,
      additionalTurnover = 0,
      isIndividualTaxpayerEligible = true,
      quotaLimit = UMKM_TAX_FREE_QUOTA,
      taxRate = UMKM_PPH_FINAL_RATE,
    } = {}) {
      const prev = Math.max(0, toNumber(previousTurnover, 0));
      const add = Math.max(0, toNumber(additionalTurnover, 0));
      const cumulativeTurnover = prev + add;
      const limit = Math.max(1, toNumber(quotaLimit, UMKM_TAX_FREE_QUOTA));
      const rate = Math.max(0, toNumber(taxRate, UMKM_PPH_FINAL_RATE));

      const remainingQuota = Math.max(0, limit - cumulativeTurnover);
      const progressPercent = Math.min(100, (cumulativeTurnover / limit) * 100);
      const isExceedingQuota = cumulativeTurnover > limit;

      const taxableTurnover = isIndividualTaxpayerEligible
        ? Math.max(0, cumulativeTurnover - limit)
        : cumulativeTurnover;
      const estimatedPphFinal = Math.round(taxableTurnover * rate);

      let status = "Aman";
      if (isExceedingQuota) status = "Melebihi Ambang";
      else if (progressPercent >= 80) status = "Mendekati Batas";

      return {
        previousTurnover: prev,
        additionalTurnover: add,
        cumulativeTurnover,
        quotaLimit: limit,
        remainingQuota,
        progressPercent,
        progressPercentRounded: Math.round(progressPercent * 10) / 10,
        isExceedingQuota,
        taxableTurnover,
        estimatedPphFinal,
        status,
      };
    }

    /**
     * Merangkum transaksi lunas (paymentStatus === 'paid') agar Open Bill (unpaid)
     * tidak ikut terhitung sebagai omzet, laba, maupun kuota pajak Rp500 juta.
     *
     * @param {Array<{ paymentStatus?: string, grandTotal?: number, totalHpp?: number, subtotal?: number, discount?: number }>} transactions
     */
    function summarizePaidTransactions(transactions = []) {
      const paidList = (Array.isArray(transactions) ? transactions : []).filter(
        (t) => (t?.paymentStatus || "paid") === "paid"
      );
      const totalRevenue = paidList.reduce((s, t) => s + toNumber(t?.grandTotal, 0), 0);
      const netSales = paidList.reduce(
        (s, t) => s + (toNumber(t?.subtotal, toNumber(t?.grandTotal, 0)) - toNumber(t?.discount, 0)),
        0
      );
      const totalHpp = paidList.reduce((s, t) => s + toNumber(t?.totalHpp, 0), 0);
      const profitAfterHpp = netSales - totalHpp;
      const avgTransaction = paidList.length > 0 ? Math.round(totalRevenue / paidList.length) : 0;

      return {
        paidTransactions: paidList,
        count: paidList.length,
        totalRevenue,
        netSales,
        totalHpp,
        profitAfterHpp,
        avgTransaction,
      };
    }

    return {
      UMKM_TAX_FREE_QUOTA,
      UMKM_PPH_FINAL_RATE,
      DEFAULT_ONLINE_COMMISSION_PERCENT,
      DEFAULT_PBJT_PERCENT,
      convertToBaseUnit,
      calculateIngredientNetCost,
      calculateRecipeHpp,
      getMarginStatus,
      calculateMargin,
      calculateChannelPricing,
      calculateTransactionProfit,
      calculatePosTotals,
      calculateUmkmTaxRadar,
      summarizePaidTransactions,
    };
  });
