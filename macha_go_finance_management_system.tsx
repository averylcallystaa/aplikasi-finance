import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  LayoutDashboard, ShoppingBag, Coffee, Calculator, Package, Truck,
  Receipt, Landmark, BarChart3, Settings, Plus, Search, Calendar,
  AlertTriangle, CheckCircle2, Info, ArrowUpRight, ArrowDownRight,
  Download, Upload, Trash2, Edit3, Copy, RefreshCw, Sparkles,
  Wallet, CreditCard, TrendingUp, TrendingDown, Layers, FileText,
  ArrowLeftRight, Award, Target, BookOpen, PieChart, FileSpreadsheet,
  ScanLine, Bot, Send, Paperclip, FileImage, FileCheck, FileWarning,
  MessageSquare, Wand2, EyeOff, ExternalLink, ListChecks, History,
  HelpCircle, X, Menu, ShieldAlert
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import {
  getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged
} from 'firebase/auth';
import {
  getFirestore, doc, setDoc, onSnapshot
} from 'firebase/firestore';

// ============================================================================
// 1. FIREBASE INITIALIZATION & PERSISTENCE LAYER
// ============================================================================
let db = null;
let auth = null;
let appId = 'machago-finance-default';

try {
  if (typeof __firebase_config !== 'undefined' && __firebase_config) {
    const firebaseConfig = JSON.parse(__firebase_config);
    const fbApp = initializeApp(firebaseConfig);
    auth = getAuth(fbApp);
    db = getFirestore(fbApp);
    appId = typeof __app_id !== 'undefined' ? __app_id : 'machago-finance-default';
  }
} catch (err) {
  console.warn('Firebase init fallback active:', err);
}

// ============================================================================
// 2. FORMATTING, DATE & FINANCIAL UTILITIES (IDR, DD/MM/YYYY, Asia/Jakarta)
// ============================================================================
const GEMINI_API_KEY = ""; // Runtime-injected Gemini API key

const callGeminiWithRetry = async (payload, maxRetries = 3) => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${GEMINI_API_KEY}`;
  let delay = 1000;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
          await new Promise(r => setTimeout(r, delay));
          delay *= 2;
          continue;
        }
        const errText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errText.slice(0, 160)}`);
      }
      return await response.json();
    } catch (err) {
      if (attempt === maxRetries) throw err;
      await new Promise(r => setTimeout(r, delay));
      delay *= 2;
    }
  }
};

const computeDocumentFingerprint = (str) => {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return `DOC-${(hash >>> 0).toString(16).toUpperCase()}`;
};

const fuzzyMatchScore = (a = '', b = '') => {
  const s1 = a.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const s2 = b.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.includes(s2) || s2.includes(s1)) return 0.85;
  const w1 = new Set(s1.split(/\s+/));
  const w2 = new Set(s2.split(/\s+/));
  let overlap = 0;
  w1.forEach(w => { if (w.length > 2 && w2.has(w)) overlap++; });
  return overlap / Math.max(w1.size, w2.size, 1);
};

const formatIDR = (amount, showDecimals = false) => {
  const num = Number(amount) || 0;
  const absFormatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(Math.abs(Math.round(showDecimals ? num * 100 : num) / (showDecimals ? 100 : 1)));
  return `${num < 0 ? '-' : ''}Rp ${absFormatted}`;
};

const formatNumber = (num, decimals = 1) => {
  const val = Number(num) || 0;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(val);
};

const getJakartaTodayISO = () => {
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return formatter.format(now); // YYYY-MM-DD
  } catch {
    return new Date().toISOString().split('T')[0];
  }
};

const getJakartaNowTime = () => {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date());
  } catch {
    return '12:00';
  }
};

const formatDateID = (isoDate) => {
  if (!isoDate) return '-';
  const parts = String(isoDate).split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const generateId = (prefix = 'ID') =>
  `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

// Unit Conversion Matrix to Base Unit (gram, ml, pcs)
const UNIT_CONVERSIONS = {
  kg: { base: 'gram', factor: 1000, label: 'Kilogram (kg) → gram' },
  gram: { base: 'gram', factor: 1, label: 'Gram (g)' },
  liter: { base: 'ml', factor: 1000, label: 'Liter (L) → ml' },
  ml: { base: 'ml', factor: 1, label: 'Mililiter (ml)' },
  pack: { base: 'pcs', factor: 1, label: 'Pack / Bungkus (pcs)' },
  box: { base: 'pcs', factor: 1, label: 'Box / Dus (pcs)' },
  pcs: { base: 'pcs', factor: 1, label: 'Pcs / Buah' },
  tin: { base: 'gram', factor: 1, label: 'Kaleng / Tin (gram)' },
};

// Chart of Accounts (UMKM FnB Double-Entry Standard)
const CHART_OF_ACCOUNTS = [
  { code: '1101', name: 'Kas Tunai (Cash)', type: 'Asset' },
  { code: '1102', name: 'Rekening Bank (BCA/Mandiri)', type: 'Asset' },
  { code: '1103', name: 'E-Wallet & QRIS Settlement', type: 'Asset' },
  { code: '1201', name: 'Piutang Usaha / Platform', type: 'Asset' },
  { code: '1301', name: 'Persediaan Bahan Baku (Inventory)', type: 'Asset' },
  { code: '1501', name: 'Peralatan & Aset Usaha', type: 'Asset' },
  { code: '2101', name: 'Utang Usaha / Supplier', type: 'Liability' },
  { code: '3101', name: 'Modal Awal Owner', type: 'Equity' },
  { code: '3102', name: 'Tambahan Modal Disetor', type: 'Equity' },
  { code: '3201', name: 'Prive / Pengambilan Owner', type: 'Equity' },
  { code: '3301', name: 'Laba Ditahan (Retained Earnings)', type: 'Equity' },
  { code: '4101', name: 'Pendapatan Penjualan Kotor', type: 'Revenue' },
  { code: '4102', name: 'Diskon & Potongan Penjualan', type: 'Revenue' },
  { code: '5101', name: 'Harga Pokok Penjualan (HPP / COGS)', type: 'COGS' },
  { code: '6101', name: 'Beban Operasional Usaha', type: 'Expense' },
  { code: '6201', name: 'Beban Komisi Platform & Payment Fee', type: 'Expense' },
  { code: '7101', name: 'Beban Pajak UMKM', type: 'Expense' },
];

// ============================================================================
// 3. DEFAULT INITIAL STATE & DEMO SEED GENERATOR
// ============================================================================
const createEmptyBusinessState = () => ({
  isInitialized: false,
  isDemoMode: false,
  lastUpdated: new Date().toISOString(),
  settings: {
    businessName: 'macha.go',
    tagline: 'Specialty Matcha Bar & Ceremonial Powder — Surabaya',
    businessType: 'Food & Beverage — Specialty Matcha',
    city: 'Surabaya, Jawa Timur',
    currency: 'IDR',
    timezone: 'Asia/Jakarta',
    taxRatePercent: 0.5, // PPh Final UMKM 0.5% (editable)
    taxEnabled: false,
    channels: [
      { id: 'offline', name: 'Offline / Walk-in', feePercent: 0, paymentAccount: '1101' },
      { id: 'whatsapp', name: 'WhatsApp / Direct Order', feePercent: 0, paymentAccount: '1102' },
      { id: 'grabfood', name: 'GrabFood', feePercent: 20, paymentAccount: '1103' },
      { id: 'gofood', name: 'GoFood', feePercent: 20, paymentAccount: '1103' },
      { id: 'shopeefood', name: 'ShopeeFood', feePercent: 20, paymentAccount: '1103' },
      { id: 'other', name: 'Event / Pop-up / Lainnya', feePercent: 0, paymentAccount: '1101' },
    ],
    paymentMethods: [
      { id: 'cash', name: 'Tunai / Cash', accountCode: '1101' },
      { id: 'qris', name: 'QRIS', accountCode: '1103' },
      { id: 'transfer', name: 'Transfer Bank', accountCode: '1102' },
      { id: 'ewallet', name: 'E-Wallet (GoPay/OVO/Dana)', accountCode: '1103' },
      { id: 'credit', name: 'Piutang / Tempo', accountCode: '1201' },
    ],
    targets: {
      monthlyRevenue: 30000000,
      monthlyProfit: 9000000,
      foodCostMaxPercent: 32,
      opexBudget: 8500000,
      marketingBudget: 1500000,
      inventoryBudget: 9000000,
      targetGrossMargin: 65,
    },
    openingBalances: {
      cash: 0,       // 1101
      bank: 0,       // 1102
      ewallet: 0,    // 1103
      equipment: 0,  // 1501
      initialCapital: 0, // 3101
    }
  },
  suppliers: [],
  ingredients: [],
  ingredientPriceHistory: [],
  products: [],
  sales: [],
  purchases: [],
  expenses: [],
  stockMovements: [],
  journalEntries: [],
  uploadedDocs: [],
  competitorPrices: [],
});

const createDemoBusinessState = () => {
  const today = getJakartaTodayISO();
  const dMinus = (days) => {
    const dt = new Date();
    dt.setDate(dt.getDate() - days);
    return dt.toISOString().split('T')[0];
  };

  const suppliers = [
    { id: 'SUP-01', name: 'Uji Matcha Direct Import', contact: '0812-3456-7890', category: 'Matcha Powder', notes: 'Supplier utama Ceremonial & Premium Matcha Jepang' },
    { id: 'SUP-02', name: 'PT Dairy Fresh Surabaya', contact: '0811-9988-7766', category: 'Dairy & Susu', notes: 'Pengiriman susu segar tiap Selasa & Jumat' },
    { id: 'SUP-03', name: 'Mitra Kemasan Surabaya', contact: '0857-2233-4455', category: 'Packaging', notes: 'Cup 14oz custom logo macha.go, lid, straw, tin' },
    { id: 'SUP-04', name: 'Sari Kelapa Nusantara', contact: '0813-5544-3322', category: 'Bahan Tambahan', notes: 'Air kelapa murni & sirup gula aren' },
  ];

  // Ingredients calibrated with realistic macha.go recipes (e.g., Premium Matcha Rp 985.000 / 1000g = Rp 985/g)
  const ingredients = [
    {
      id: 'ING-01', name: 'Premium Matcha Powder', category: 'Bahan Baku Utama',
      purchasePrice: 985000, purchaseQty: 1000, purchaseUnit: 'gram', baseUnit: 'gram', conversionFactor: 1,
      costPerBaseUnit: 985, currentStock: 1450, minStock: 500, supplierId: 'SUP-01',
      lastPurchaseDate: dMinus(12), expiryDate: dMinus(-150)
    },
    {
      id: 'ING-02', name: 'Japan Ceremonial Uji Matcha', category: 'Bahan Baku Utama',
      purchasePrice: 1650000, purchaseQty: 1000, purchaseUnit: 'gram', baseUnit: 'gram', conversionFactor: 1,
      costPerBaseUnit: 1650, currentStock: 820, minStock: 300, supplierId: 'SUP-01',
      lastPurchaseDate: dMinus(15), expiryDate: dMinus(-180)
    },
    {
      id: 'ING-03', name: 'China Ceremonial Matcha', category: 'Bahan Baku Utama',
      purchasePrice: 720000, purchaseQty: 1000, purchaseUnit: 'gram', baseUnit: 'gram', conversionFactor: 1,
      costPerBaseUnit: 720, currentStock: 950, minStock: 350, supplierId: 'SUP-01',
      lastPurchaseDate: dMinus(10), expiryDate: dMinus(-160)
    },
    {
      id: 'ING-04', name: 'Fresh Full Cream Milk', category: 'Dairy / Susu',
      purchasePrice: 22000, purchaseQty: 1, purchaseUnit: 'liter', baseUnit: 'ml', conversionFactor: 1000,
      costPerBaseUnit: 22, currentStock: 18500, minStock: 6000, supplierId: 'SUP-02',
      lastPurchaseDate: dMinus(2), expiryDate: dMinus(-12)
    },
    {
      id: 'ING-05', name: 'Cold Whisk Cream Base', category: 'Dairy / Susu',
      purchasePrice: 45000, purchaseQty: 1, purchaseUnit: 'liter', baseUnit: 'ml', conversionFactor: 1000,
      costPerBaseUnit: 45, currentStock: 4200, minStock: 2000, supplierId: 'SUP-02',
      lastPurchaseDate: dMinus(4), expiryDate: dMinus(-18)
    },
    {
      id: 'ING-06', name: 'Pure Coconut Water', category: 'Bahan Tambahan',
      purchasePrice: 18000, purchaseQty: 1, purchaseUnit: 'liter', baseUnit: 'ml', conversionFactor: 1000,
      costPerBaseUnit: 18, currentStock: 3100, minStock: 3500, supplierId: 'SUP-04', // Low stock alert demo!
      lastPurchaseDate: dMinus(6), expiryDate: dMinus(-9)
    },
    {
      id: 'ING-07', name: 'Belgian Dark Chocolate Ganache', category: 'Bahan Tambahan',
      purchasePrice: 135000, purchaseQty: 1, purchaseUnit: 'kg', baseUnit: 'gram', conversionFactor: 1000,
      costPerBaseUnit: 135, currentStock: 2400, minStock: 800, supplierId: 'SUP-04',
      lastPurchaseDate: dMinus(8), expiryDate: dMinus(-90)
    },
    {
      id: 'ING-08', name: 'Cup PET 14oz Logo macha.go', category: 'Packaging',
      purchasePrice: 65000, purchaseQty: 100, purchaseUnit: 'pack', baseUnit: 'pcs', conversionFactor: 1,
      costPerBaseUnit: 650, currentStock: 420, minStock: 150, supplierId: 'SUP-03',
      lastPurchaseDate: dMinus(14), expiryDate: ''
    },
    {
      id: 'ING-09', name: 'Flat Lid 14oz', category: 'Packaging',
      purchasePrice: 25000, purchaseQty: 100, purchaseUnit: 'pack', baseUnit: 'pcs', conversionFactor: 1,
      costPerBaseUnit: 250, currentStock: 430, minStock: 150, supplierId: 'SUP-03',
      lastPurchaseDate: dMinus(14), expiryDate: ''
    },
    {
      id: 'ING-10', name: 'Eco Paper Straw', category: 'Packaging',
      purchasePrice: 15000, purchaseQty: 100, purchaseUnit: 'pack', baseUnit: 'pcs', conversionFactor: 1,
      costPerBaseUnit: 150, currentStock: 480, minStock: 150, supplierId: 'SUP-03',
      lastPurchaseDate: dMinus(14), expiryDate: ''
    },
    {
      id: 'ING-11', name: 'Aluminum Tin Canister 50g', category: 'Packaging',
      purchasePrice: 120000, purchaseQty: 20, purchaseUnit: 'box', baseUnit: 'pcs', conversionFactor: 1,
      costPerBaseUnit: 6000, currentStock: 45, minStock: 15, supplierId: 'SUP-03',
      lastPurchaseDate: dMinus(15), expiryDate: ''
    },
  ];

  const products = [
    {
      id: 'PRD-01', name: 'Signature Matcha Latte 14oz', sku: 'MG-BEV-001',
      category: 'Beverage', unitLabel: 'Cup', status: 'Active',
      description: 'Premium Uji matcha cold-whisked dengan susu segar full cream.',
      otherVariableCost: 300, // Es batu & napkin
      competitorPrice: 32000,
      prices: { offline: 28000, whatsapp: 28000, grabfood: 35000, gofood: 35000, shopeefood: 34000, other: 28000 },
      recipe: [
        { ingredientId: 'ING-01', qty: 5, costType: 'raw' },    // 5g * 985 = 4.925
        { ingredientId: 'ING-04', qty: 80, costType: 'raw' },   // 80ml * 22 = 1.760
        { ingredientId: 'ING-05', qty: 40, costType: 'additional' }, // 40ml * 45 = 1.800
        { ingredientId: 'ING-08', qty: 1, costType: 'packaging' }, // 650
        { ingredientId: 'ING-09', qty: 1, costType: 'packaging' }, // 250
        { ingredientId: 'ING-10', qty: 1, costType: 'packaging' }, // 150
      ] // Total HPP = 4925 + 1760 + 1800 + 650 + 250 + 150 + 300 = Rp 9.835
    },
    {
      id: 'PRD-02', name: 'Cloud Coconut Matcha', sku: 'MG-BEV-002',
      category: 'Beverage', unitLabel: 'Cup', status: 'Active',
      description: 'Air kelapa murni segar dengan topping foam matcha ceremonial.',
      otherVariableCost: 300,
      competitorPrice: 34000,
      prices: { offline: 30000, whatsapp: 30000, grabfood: 37000, gofood: 37000, shopeefood: 36000, other: 30000 },
      recipe: [
        { ingredientId: 'ING-01', qty: 5, costType: 'raw' },
        { ingredientId: 'ING-06', qty: 120, costType: 'raw' },
        { ingredientId: 'ING-05', qty: 35, costType: 'additional' },
        { ingredientId: 'ING-08', qty: 1, costType: 'packaging' },
        { ingredientId: 'ING-09', qty: 1, costType: 'packaging' },
        { ingredientId: 'ING-10', qty: 1, costType: 'packaging' },
      ]
    },
    {
      id: 'PRD-03', name: 'Belgian Chocolate Matcha', sku: 'MG-BEV-003',
      category: 'Beverage', unitLabel: 'Cup', status: 'Active',
      description: 'Perpaduan dark chocolate Belgia dan premium matcha latte.',
      otherVariableCost: 300,
      competitorPrice: 35000,
      prices: { offline: 32000, whatsapp: 32000, grabfood: 39000, gofood: 39000, shopeefood: 38000, other: 32000 },
      recipe: [
        { ingredientId: 'ING-01', qty: 4.5, costType: 'raw' },
        { ingredientId: 'ING-04', qty: 90, costType: 'raw' },
        { ingredientId: 'ING-07', qty: 20, costType: 'additional' },
        { ingredientId: 'ING-08', qty: 1, costType: 'packaging' },
        { ingredientId: 'ING-09', qty: 1, costType: 'packaging' },
        { ingredientId: 'ING-10', qty: 1, costType: 'packaging' },
      ]
    },
    {
      id: 'PRD-04', name: 'Japan Ceremonial Tin (50g)', sku: 'MG-PWD-001',
      category: 'Matcha Powder', unitLabel: 'Tin (50g)', status: 'Active',
      description: 'First-harvest Uji Ceremonial grade dalam kemasan kaleng kedap udara 50 gram.',
      otherVariableCost: 500,
      competitorPrice: 165000,
      prices: { offline: 155000, whatsapp: 155000, grabfood: 185000, gofood: 185000, shopeefood: 180000, other: 155000 },
      recipe: [
        { ingredientId: 'ING-02', qty: 50, costType: 'raw' },
        { ingredientId: 'ING-11', qty: 1, costType: 'packaging' },
      ]
    },
    {
      id: 'PRD-05', name: 'Premium Matcha Refill (Per Gram)', sku: 'MG-PWD-002',
      category: 'Matcha Powder', unitLabel: 'Gram', status: 'Active',
      description: 'Penjualan curah / refill bubuk Premium Matcha dihitung per gram.',
      otherVariableCost: 25,
      competitorPrice: 1800,
      prices: { offline: 1750, whatsapp: 1750, grabfood: 2100, gofood: 2100, shopeefood: 2050, other: 1750 },
      recipe: [
        { ingredientId: 'ING-01', qty: 1, costType: 'raw' },
      ]
    },
    {
      id: 'PRD-06', name: 'China Ceremonial Tin (50g)', sku: 'MG-PWD-003',
      category: 'Matcha Powder', unitLabel: 'Tin (50g)', status: 'Active',
      description: 'Ceremonial grade untuk daily usucha & latte rumahan, kemasan 50g.',
      otherVariableCost: 500,
      competitorPrice: 95000,
      prices: { offline: 89000, whatsapp: 89000, grabfood: 108000, gofood: 108000, shopeefood: 105000, other: 89000 },
      recipe: [
        { ingredientId: 'ING-03', qty: 50, costType: 'raw' },
        { ingredientId: 'ING-11', qty: 1, costType: 'packaging' },
      ]
    },
  ];

  // Helper to compute HPP for seed sales
  const calcProductHPP = (prod) => {
    let sum = Number(prod.otherVariableCost) || 0;
    prod.recipe.forEach(item => {
      const ing = ingredients.find(i => i.id === item.ingredientId);
      if (ing) sum += item.qty * ing.costPerBaseUnit;
    });
    return sum;
  };

  const sampleSalesRaw = [
    { id: 'SLS-1001', date: dMinus(6), time: '10:15', productId: 'PRD-01', qty: 14, channel: 'offline', price: 28000, discount: 0, paymentMethod: 'qris', feeRate: 0, notes: 'Morning rush bar Surabaya' },
    { id: 'SLS-1002', date: dMinus(5), time: '13:40', productId: 'PRD-02', qty: 11, channel: 'grabfood', price: 37000, discount: 15000, paymentMethod: 'ewallet', feeRate: 20, notes: 'Promo siang GrabFood' },
    { id: 'SLS-1003', date: dMinus(4), time: '15:20', productId: 'PRD-04', qty: 4, channel: 'whatsapp', price: 155000, discount: 0, paymentMethod: 'transfer', feeRate: 0, notes: 'Repeat customer home brewer' },
    { id: 'SLS-1004', date: dMinus(3), time: '11:05', productId: 'PRD-03', qty: 12, channel: 'gofood', price: 39000, discount: 0, paymentMethod: 'ewallet', feeRate: 20, notes: 'Order kantor area Gubeng' },
    { id: 'SLS-1005', date: dMinus(2), time: '16:10', productId: 'PRD-01', qty: 18, channel: 'offline', price: 28000, discount: 10000, paymentMethod: 'cash', feeRate: 0, notes: 'Pelanggan member' },
    { id: 'SLS-1006', date: dMinus(2), time: '14:30', productId: 'PRD-05', qty: 250, channel: 'whatsapp', price: 1750, discount: 0, paymentMethod: 'transfer', feeRate: 0, notes: 'Refill 250 gram cafe partner' },
    { id: 'SLS-1007', date: dMinus(1), time: '12:45', productId: 'PRD-01', qty: 16, channel: 'shopeefood', price: 34000, discount: 0, paymentMethod: 'ewallet', feeRate: 20, notes: 'Lunch crowd' },
    { id: 'SLS-1008', date: dMinus(1), time: '17:20', productId: 'PRD-06', qty: 3, channel: 'offline', price: 89000, discount: 0, paymentMethod: 'qris', feeRate: 0, notes: 'Walk-in retail tin' },
    { id: 'SLS-1009', date: today, time: '09:50', productId: 'PRD-01', qty: 12, channel: 'offline', price: 28000, discount: 0, paymentMethod: 'qris', feeRate: 0, notes: 'Opening shift' },
    { id: 'SLS-1010', date: today, time: '13:15', productId: 'PRD-02', qty: 9, channel: 'grabfood', price: 37000, discount: 0, paymentMethod: 'ewallet', feeRate: 20, notes: 'Siang panas Surabaya' },
  ];

  const sales = sampleSalesRaw.map(s => {
    const prod = products.find(p => p.id === s.productId);
    const grossRevenue = s.qty * s.price;
    const netRevenue = grossRevenue - s.discount;
    const platformFee = Math.round(netRevenue * (s.feeRate / 100));
    const unitHpp = calcProductHPP(prod);
    const totalHpp = unitHpp * s.qty;
    return {
      ...s,
      productName: prod.name,
      unitLabel: prod.unitLabel,
      grossRevenue,
      netRevenue,
      platformFee,
      unitHpp,
      totalHpp,
      grossProfit: netRevenue - totalHpp,
      netContribution: netRevenue - totalHpp - platformFee,
      status: 'Completed',
      voidReason: ''
    };
  });

  const purchases = [
    {
      id: 'PUR-001', date: dMinus(12), supplierId: 'SUP-01', supplierName: 'Uji Matcha Direct Import',
      ingredientId: 'ING-01', ingredientName: 'Premium Matcha Powder', qty: 1000, unit: 'gram',
      baseQtyAdded: 1000, purchasePrice: 960000, discount: 0, shippingCost: 25000, additionalCost: 0,
      totalPurchase: 985000, unitCost: 985, paymentStatus: 'Paid', paidAmount: 985000,
      paymentMethod: 'transfer', dueDate: dMinus(12), notes: 'Batch Uji Autumn Harvest'
    },
    {
      id: 'PUR-002', date: dMinus(2), supplierId: 'SUP-02', supplierName: 'PT Dairy Fresh Surabaya',
      ingredientId: 'ING-04', ingredientName: 'Fresh Full Cream Milk', qty: 20, unit: 'liter',
      baseQtyAdded: 20000, purchasePrice: 440000, discount: 0, shippingCost: 0, additionalCost: 0,
      totalPurchase: 440000, unitCost: 22, paymentStatus: 'Unpaid', paidAmount: 0,
      paymentMethod: 'credit', dueDate: dMinus(-5), notes: 'Tempo 7 hari supplier susu'
    }
  ];

  const expenses = [
    { id: 'EXP-001', date: dMinus(10), category: 'Rent', expenseGroup: 'Fixed Expenses', txType: 'Operating Expense', description: 'Sewa Booth & Bar macha.go Bulan Ini', amount: 3500000, paymentMethod: 'transfer', notes: 'Transfer bulanan' },
    { id: 'EXP-002', date: dMinus(5), category: 'Salary', expenseGroup: 'Fixed Expenses', txType: 'Operating Expense', description: 'Gaji Barista Part-time (2 Minggu)', amount: 2200000, paymentMethod: 'transfer', notes: 'Shift pagi & sore' },
    { id: 'EXP-003', date: dMinus(4), category: 'Electricity', expenseGroup: 'Variable Expenses', txType: 'Operating Expense', description: 'Token Listrik Chiller & Mesin Es', amount: 450000, paymentMethod: 'ewallet', notes: '' },
    { id: 'EXP-004', date: dMinus(3), category: 'Marketing', expenseGroup: 'Variable Expenses', txType: 'Operating Expense', description: 'Instagram & TikTok Local Ads Surabaya', amount: 350000, paymentMethod: 'qris', notes: 'Kampanye Cloud Coconut Matcha' },
    { id: 'EXP-005', date: dMinus(2), category: 'Owner Withdrawal', expenseGroup: 'Non-Operating', txType: 'Owner Withdrawal', description: 'Prive / Pengambilan Pribadi Owner', amount: 1000000, paymentMethod: 'transfer', notes: 'Bukan biaya operasional' },
    { id: 'EXP-006', date: dMinus(8), category: 'Equipment', expenseGroup: 'Non-Operating', txType: 'Asset Purchase', description: 'Electric Chasen Whisk & Digital Scale 0.1g', amount: 1250000, paymentMethod: 'transfer', notes: 'Aset peralatan bar' },
  ];

  const ingredientPriceHistory = [
    { id: 'IPH-01', date: dMinus(30), ingredientId: 'ING-01', ingredientName: 'Premium Matcha Powder', oldPrice: 950, newPrice: 985, reason: 'Penyesuaian kurs JPY & ongkir impor' },
  ];

  const stockMovements = [
    { id: 'STK-01', date: dMinus(12), ingredientId: 'ING-01', ingredientName: 'Premium Matcha Powder', type: 'Purchase In', qtyChange: 1000, unit: 'gram', reason: 'Pembelian PUR-001', refId: 'PUR-001' },
    { id: 'STK-02', date: dMinus(2), ingredientId: 'ING-04', ingredientName: 'Fresh Full Cream Milk', type: 'Purchase In', qtyChange: 20000, unit: 'ml', reason: 'Pembelian PUR-002', refId: 'PUR-002' },
    { id: 'STK-03', date: today, ingredientId: 'ING-01', ingredientName: 'Premium Matcha Powder', type: 'Sales Usage', qtyChange: -60, unit: 'gram', reason: 'Penjualan SLS-1009 (12 Cup Matcha Latte)', refId: 'SLS-1009' },
  ];

  const journalEntries = [
    {
      id: 'JRN-001', date: dMinus(15), refType: 'Opening', refId: 'INIT',
      description: 'Saldo Awal Modal & Kas macha.go',
      lines: [
        { accountCode: '1101', accountName: 'Kas Tunai (Cash)', debit: 2500000, credit: 0 },
        { accountCode: '1102', accountName: 'Rekening Bank (BCA/Mandiri)', debit: 14500000, credit: 0 },
        { accountCode: '1103', accountName: 'E-Wallet & QRIS Settlement', debit: 1800000, credit: 0 },
        { accountCode: '1501', accountName: 'Peralatan & Aset Usaha', debit: 6200000, credit: 0 },
        { accountCode: '3101', accountName: 'Modal Awal Owner', debit: 0, credit: 25000000 },
      ]
    }
  ];

  return {
    isInitialized: true,
    isDemoMode: true,
    lastUpdated: new Date().toISOString(),
    settings: {
      ...createEmptyBusinessState().settings,
      openingBalances: {
        cash: 2500000,
        bank: 14500000,
        ewallet: 1800000,
        equipment: 6200000,
        initialCapital: 25000000,
      }
    },
    suppliers,
    ingredients,
    ingredientPriceHistory,
    products,
    sales,
    purchases,
    expenses,
    stockMovements,
    journalEntries,
    uploadedDocs: [],
    competitorPrices: [
      { id: 'CMP-01', competitorName: 'Kafe Matcha Tetangga', productName: 'Signature Matcha Latte', price: 32000, date: today, notes: 'Ukuran 14oz' }
    ],
  };
};

// ============================================================================
// 4. REUSABLE UI COMPONENTS (macha.go Design System)
// ============================================================================
const InfoTooltip = ({ title, text }) => {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center ml-1.5">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        className="text-[#7A1F33]/60 hover:text-[#5E1928] focus:outline-none p-0.5 rounded-full transition-colors"
        aria-label={`Penjelasan ${title}`}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div className="absolute z-50 bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 p-3 rounded-xl bg-[#231F20] text-white text-xs shadow-xl pointer-events-none leading-relaxed">
          <div className="font-semibold text-[#F8C8DC] mb-1">{title}</div>
          <div className="text-gray-200">{text}</div>
        </div>
      )}
    </span>
  );
};

const Modal = ({ isOpen, onClose, title, subtitle, children, maxWidth = 'max-w-2xl' }) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#231F20]/50 backdrop-blur-xs overflow-y-auto">
      <div className={`bg-white w-full ${maxWidth} rounded-2xl shadow-2xl border border-[#F8C8DC]/60 overflow-hidden my-auto max-h-[92vh] flex flex-col`}>
        <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#F1EFEA] flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[#5E1928]">{title}</h3>
            {subtitle && <p className="text-xs text-[#6B6466] mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-[#6B6466] hover:text-[#5E1928] hover:bg-[#F8C8DC]/30 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {children}
        </div>
      </div>
    </div>
  );
};

const Badge = ({ children, variant = 'neutral' }) => {
  const styles = {
    neutral: 'bg-[#F1EFEA] text-[#231F20]',
    pink: 'bg-[#FADADD] text-[#5E1928] border border-[#E89EB8]/40',
    burgundy: 'bg-[#5E1928] text-white',
    success: 'bg-[#E6F2EC] text-[#2D543F] border border-[#3D6B52]/20',
    warning: 'bg-[#FEF3DC] text-[#8F5C0A] border border-[#B87A14]/25',
    danger: 'bg-[#FDE8E8] text-[#9B1C1C] border border-[#A62B2B]/25',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${styles[variant] || styles.neutral}`}>
      {children}
    </span>
  );
};

// ============================================================================
// 5. MAIN APPLICATION COMPONENT
// ============================================================================
export default function App() {
  const [user, setUser] = useState(null);
  const [syncStatus, setSyncStatus] = useState('Memuat...');
  const [data, setData] = useState(() => createEmptyBusinessState());
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Global Date Filter & Global Search
  const [dateFilter, setDateFilter] = useState('this_month'); // today, yesterday, this_week, this_month, last_month, all, custom
  const [customStartDate, setCustomStartDate] = useState(getJakartaTodayISO());
  const [customEndDate, setCustomEndDate] = useState(getJakartaTodayISO());
  const [globalSearch, setGlobalSearch] = useState('');

  // Notification Toast Banner (replaces browser alert)
  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast(prev => (prev && Date.now() - prev.id >= 3800 ? null : prev));
    }, 4000);
  }, []);

  // Quick Action Modals Trigger State
  const [quickModal, setQuickModal] = useState(null); // 'sale' | 'expense' | 'purchase' | 'stock' | 'product' | 'wizard'
  const [aiChatOpen, setAiChatOpen] = useState(false);

  // --------------------------------------------------------------------------
  // FIREBASE AUTH & FIRESTORE REAL-TIME SYNC
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!auth) {
      setSyncStatus('Mode Lokal (Offline Ready)');
      return;
    }
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (e) {
        console.warn('Auth fallback:', e);
        setSyncStatus('Mode Lokal');
      }
    };
    initAuth();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!db || !user) return;
    const stateDocRef = doc(db, 'artifacts', appId, 'users', user.uid, 'machago_system', 'main_state');
    const unsub = onSnapshot(
      stateDocRef,
      (snap) => {
        if (snap.exists()) {
          const remote = snap.data();
          setData(prev => ({ ...createEmptyBusinessState(), ...remote }));
          setSyncStatus('Tersinkronisasi Cloud');
        } else {
          setSyncStatus('Siap Digunakan');
        }
      },
      (err) => {
        console.warn('Firestore snapshot error:', err);
        setSyncStatus('Mode Lokal');
      }
    );
    return () => unsub();
  }, [user]);

  const persistState = useCallback(async (updater) => {
    setData((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      const stamped = { ...next, lastUpdated: new Date().toISOString() };
      if (db && user) {
        const stateDocRef = doc(db, 'artifacts', appId, 'users', user.uid, 'machago_system', 'main_state');
        setDoc(stateDocRef, stamped).catch((err) => console.warn('Cloud save retry:', err));
      }
      return stamped;
    });
  }, [user]);

  // --------------------------------------------------------------------------
  // DATE RANGE HELPER
  // --------------------------------------------------------------------------
  const dateRange = useMemo(() => {
    const todayStr = getJakartaTodayISO();
    const [y, m, d] = todayStr.split('-').map(Number);
    const todayObj = new Date(y, m - 1, d);

    const toISO = (dt) => {
      const yy = dt.getFullYear();
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const dd = String(dt.getDate()).padStart(2, '0');
      return `${yy}-${mm}-${dd}`;
    };

    if (dateFilter === 'today') return { start: todayStr, end: todayStr, label: 'Hari Ini' };
    if (dateFilter === 'yesterday') {
      const yest = new Date(todayObj);
      yest.setDate(yest.getDate() - 1);
      const s = toISO(yest);
      return { start: s, end: s, label: 'Kemarin' };
    }
    if (dateFilter === 'this_week') {
      const startW = new Date(todayObj);
      const dayOfWeek = startW.getDay() === 0 ? 6 : startW.getDay() - 1;
      startW.setDate(startW.getDate() - dayOfWeek);
      return { start: toISO(startW), end: todayStr, label: 'Minggu Ini' };
    }
    if (dateFilter === 'this_month') {
      const startM = new Date(y, m - 1, 1);
      return { start: toISO(startM), end: todayStr, label: 'Bulan Ini' };
    }
    if (dateFilter === 'last_month') {
      const startLM = new Date(y, m - 2, 1);
      const endLM = new Date(y, m - 1, 0);
      return { start: toISO(startLM), end: toISO(endLM), label: 'Bulan Lalu' };
    }
    if (dateFilter === 'custom') {
      return { start: customStartDate, end: customEndDate, label: `${formatDateID(customStartDate)} - ${formatDateID(customEndDate)}` };
    }
    return { start: '2000-01-01', end: '2099-12-31', label: 'Semua Waktu' };
  }, [dateFilter, customStartDate, customEndDate]);

  const isInDateRange = useCallback((isoDate) => {
    if (!isoDate) return false;
    const d = isoDate.split('T')[0];
    return d >= dateRange.start && d <= dateRange.end;
  }, [dateRange]);

  // --------------------------------------------------------------------------
  // CORE FINANCIAL & HPP CALCULATION ENGINE
  // --------------------------------------------------------------------------
  const ingredientMap = useMemo(() => {
    const map = {};
    data.ingredients.forEach(ing => { map[ing.id] = ing; });
    return map;
  }, [data.ingredients]);

  const computeProductCostBreakdown = useCallback((product) => {
    let rawCost = 0;
    let packagingCost = 0;
    let additionalCost = 0;
    const otherVariableCost = Number(product.otherVariableCost) || 0;

    (product.recipe || []).forEach(line => {
      const ing = ingredientMap[line.ingredientId];
      if (!ing) return;
      const lineCost = (Number(line.qty) || 0) * (Number(ing.costPerBaseUnit) || 0);
      if (line.costType === 'packaging') packagingCost += lineCost;
      else if (line.costType === 'additional') additionalCost += lineCost;
      else rawCost += lineCost;
    });

    const totalHPP = rawCost + packagingCost + additionalCost + otherVariableCost;
    const offlinePrice = Number(product.prices?.offline) || 0;
    const grossProfit = offlinePrice - totalHPP;
    const grossMargin = offlinePrice > 0 ? (grossProfit / offlinePrice) * 100 : 0;
    const markup = totalHPP > 0 ? (grossProfit / totalHPP) * 100 : 0;
    const foodCostPct = offlinePrice > 0 ? (totalHPP / offlinePrice) * 100 : 0;

    return {
      rawCost,
      packagingCost,
      additionalCost,
      otherVariableCost,
      totalHPP,
      offlinePrice,
      grossProfit,
      grossMargin,
      markup,
      foodCostPct
    };
  }, [ingredientMap]);

  // Filtered Transactions & Real-Time Accounting Aggregations
  const filteredSales = useMemo(() => {
    return data.sales.filter(s => s.status !== 'Voided' && isInDateRange(s.date));
  }, [data.sales, isInDateRange]);

  const filteredExpenses = useMemo(() => {
    return data.expenses.filter(e => isInDateRange(e.date));
  }, [data.expenses, isInDateRange]);

  const filteredPurchases = useMemo(() => {
    return data.purchases.filter(p => isInDateRange(p.date));
  }, [data.purchases, isInDateRange]);

  // Account Balances (All-Time Real Cash, Bank, E-Wallet, Inventory, Payables, Equity)
  const accountBalances = useMemo(() => {
    const ob = data.settings.openingBalances || { cash: 0, bank: 0, ewallet: 0, equipment: 0, initialCapital: 0 };
    let cash = Number(ob.cash) || 0;
    let bank = Number(ob.bank) || 0;
    let ewallet = Number(ob.ewallet) || 0;
    let receivable = 0;
    let equipment = Number(ob.equipment) || 0;
    let payable = 0;
    let initialCapital = Number(ob.initialCapital) || 0;
    let ownerWithdrawal = 0;

    const getBucket = (pm) => {
      if (pm === 'cash') return 'cash';
      if (pm === 'transfer') return 'bank';
      if (pm === 'qris' || pm === 'ewallet') return 'ewallet';
      return 'receivable';
    };

    // Sales cash inflows (Net Revenue minus Platform Fee settled to account)
    data.sales.filter(s => s.status !== 'Voided').forEach(s => {
      const settled = (Number(s.netRevenue) || 0) - (Number(s.platformFee) || 0);
      const b = getBucket(s.paymentMethod);
      if (b === 'cash') cash += settled;
      else if (b === 'bank') bank += settled;
      else if (b === 'ewallet') ewallet += settled;
      else receivable += settled;
    });

    // Purchases cash outflows & accounts payable
    data.purchases.forEach(p => {
      const total = Number(p.totalPurchase) || 0;
      const paid = p.paymentStatus === 'Paid' ? total : (Number(p.paidAmount) || 0);
      const unpaid = Math.max(0, total - paid);
      payable += unpaid;
      if (paid > 0) {
        const b = getBucket(p.paymentMethod);
        if (b === 'cash') cash -= paid;
        else if (b === 'bank') bank -= paid;
        else if (b === 'ewallet') ewallet -= paid;
      }
    });

    // Expenses cash outflows (distinguishing OpEx, Equipment Asset, Owner Prive, Debt Payment)
    data.expenses.forEach(e => {
      const amt = Number(e.amount) || 0;
      const b = getBucket(e.paymentMethod);
      if (b === 'cash') cash -= amt;
      else if (b === 'bank') bank -= amt;
      else if (b === 'ewallet') ewallet -= amt;

      if (e.txType === 'Asset Purchase') equipment += amt;
      else if (e.txType === 'Owner Withdrawal') ownerWithdrawal += amt;
      else if (e.txType === 'Debt Payment') payable = Math.max(0, payable - amt);
    });

    // Manual transfers between accounts
    (data.journalEntries || []).filter(j => j.refType === 'Transfer').forEach(j => {
      j.lines.forEach(l => {
        if (l.accountCode === '1101') cash += (l.debit - l.credit);
        if (l.accountCode === '1102') bank += (l.debit - l.credit);
        if (l.accountCode === '1103') ewallet += (l.debit - l.credit);
      });
    });

    const inventoryValue = data.ingredients.reduce(
      (sum, ing) => sum + (Math.max(0, Number(ing.currentStock) || 0) * (Number(ing.costPerBaseUnit) || 0)),
      0
    );

    const totalCash = cash + bank + ewallet;
    const totalAssets = totalCash + receivable + inventoryValue + equipment;

    // All-time retained earnings = All-time Net Profit
    const allSales = data.sales.filter(s => s.status !== 'Voided');
    const allNetRev = allSales.reduce((s, x) => s + (Number(x.netRevenue) || 0), 0);
    const allCOGS = allSales.reduce((s, x) => s + (Number(x.totalHpp) || 0), 0);
    const allFees = allSales.reduce((s, x) => s + (Number(x.platformFee) || 0), 0);
    const allOpex = data.expenses
      .filter(e => e.txType === 'Operating Expense')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const retainedEarnings = allNetRev - allCOGS - allFees - allOpex;
    const totalEquity = initialCapital + retainedEarnings - ownerWithdrawal;

    return {
      cash, bank, ewallet, totalCash, receivable, inventoryValue, equipment,
      totalAssets, payable, initialCapital, ownerWithdrawal, retainedEarnings, totalEquity
    };
  }, [data]);

  // Period Financial Summary (Based on Global Date Filter)
  const periodSummary = useMemo(() => {
    const grossRevenue = filteredSales.reduce((s, x) => s + (Number(x.grossRevenue) || 0), 0);
    const totalDiscount = filteredSales.reduce((s, x) => s + (Number(x.discount) || 0), 0);
    const netRevenue = filteredSales.reduce((s, x) => s + (Number(x.netRevenue) || 0), 0);
    const totalCOGS = filteredSales.reduce((s, x) => s + (Number(x.totalHpp) || 0), 0);
    const platformFees = filteredSales.reduce((s, x) => s + (Number(x.platformFee) || 0), 0);
    const grossProfit = netRevenue - totalCOGS;

    const operatingExpenses = filteredExpenses
      .filter(e => e.txType === 'Operating Expense')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0);

    const fixedExpenses = filteredExpenses
      .filter(e => e.txType === 'Operating Expense' && e.expenseGroup === 'Fixed Expenses')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0);

    const variableExpenses = filteredExpenses
      .filter(e => e.txType === 'Operating Expense' && e.expenseGroup === 'Variable Expenses')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0);

    const laborCost = filteredExpenses
      .filter(e => e.txType === 'Operating Expense' && e.category === 'Salary')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0);

    const ownerWithdrawals = filteredExpenses
      .filter(e => e.txType === 'Owner Withdrawal')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0);

    const assetPurchases = filteredExpenses
      .filter(e => e.txType === 'Asset Purchase')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0);

    const operatingProfit = grossProfit - operatingExpenses - platformFees;
    const taxAmount = data.settings.taxEnabled && operatingProfit > 0
      ? Math.round(netRevenue * ((Number(data.settings.taxRatePercent) || 0) / 100))
      : 0;
    const netProfit = operatingProfit - taxAmount;

    const txCount = filteredSales.length;
    const totalUnits = filteredSales.reduce((s, x) => s + (Number(x.qty) || 0), 0);
    const aov = txCount > 0 ? netRevenue / txCount : 0;

    return {
      grossRevenue, totalDiscount, netRevenue, totalCOGS, platformFees,
      grossProfit, operatingExpenses, fixedExpenses, variableExpenses,
      laborCost, ownerWithdrawals, assetPurchases, operatingProfit,
      taxAmount, netProfit, txCount, totalUnits, aov
    };
  }, [filteredSales, filteredExpenses, data.settings]);

  // Inventory Alerts
  const inventoryAlerts = useMemo(() => {
    const todayStr = getJakartaTodayISO();
    const soonDate = new Date();
    soonDate.setDate(soonDate.getDate() + 14);
    const soonStr = soonDate.toISOString().split('T')[0];

    const alerts = [];
    data.ingredients.forEach(ing => {
      if (ing.currentStock < 0) {
        alerts.push({ type: 'danger', title: 'Stok Negatif', msg: `${ing.name} minus (${formatNumber(ing.currentStock)} ${ing.baseUnit})` });
      } else if (ing.currentStock === 0) {
        alerts.push({ type: 'danger', title: 'Stok Habis', msg: `${ing.name} habis (0 ${ing.baseUnit})` });
      } else if (ing.currentStock <= ing.minStock) {
        alerts.push({ type: 'warning', title: 'Stok Menipis', msg: `${ing.name} tersisa ${formatNumber(ing.currentStock)} ${ing.baseUnit} (min: ${ing.minStock})` });
      }
      if (ing.expiryDate && ing.expiryDate <= soonStr) {
        const isExpired = ing.expiryDate < todayStr;
        alerts.push({
          type: isExpired ? 'danger' : 'warning',
          title: isExpired ? 'Kadaluarsa' : 'Mendekati Kadaluarsa',
          msg: `${ing.name} (${formatDateID(ing.expiryDate)})`
        });
      }
    });
    return alerts;
  }, [data.ingredients]);

  // Setup Completeness Score
  const setupProgress = useMemo(() => {
    const checks = [
      { label: 'Profil Bisnis & Modal', done: (data.settings.openingBalances?.initialCapital || 0) > 0 || data.isInitialized },
      { label: 'Bahan Baku & Stok', done: data.ingredients.length > 0 },
      { label: 'Produk & Resep HPP', done: data.products.length > 0 },
      { label: 'Transaksi Penjualan', done: data.sales.length > 0 },
      { label: 'Catatan Pengeluaran', done: data.expenses.length > 0 },
    ];
    const completed = checks.filter(c => c.done).length;
    return { checks, completed, total: checks.length, percent: Math.round((completed / checks.length) * 100) };
  }, [data]);

  // --------------------------------------------------------------------------
  // CORE INTEGRATED TRANSACTION HANDLERS (CRUD + STOCK + DOUBLE-ENTRY)
  // --------------------------------------------------------------------------
  const handleRecordSale = (salePayload) => {
    const prod = data.products.find(p => p.id === salePayload.productId);
    if (!prod) return;
    const costInfo = computeProductCostBreakdown(prod);
    const qty = Number(salePayload.qty) || 0;
    const unitPrice = Number(salePayload.price) || 0;
    const discount = Number(salePayload.discount) || 0;
    const grossRevenue = qty * unitPrice;
    const netRevenue = Math.max(0, grossRevenue - discount);
    const feeRate = Number(salePayload.feeRate) || 0;
    const platformFee = Math.round(netRevenue * (feeRate / 100));
    const unitHpp = costInfo.totalHPP;
    const totalHpp = unitHpp * qty;

    const saleId = generateId('SLS');
    const newSale = {
      id: saleId,
      date: salePayload.date,
      time: salePayload.time || getJakartaNowTime(),
      productId: prod.id,
      productName: prod.name,
      unitLabel: prod.unitLabel,
      qty,
      channel: salePayload.channel,
      price: unitPrice,
      discount,
      grossRevenue,
      netRevenue,
      paymentMethod: salePayload.paymentMethod,
      feeRate,
      platformFee,
      unitHpp,
      totalHpp,
      grossProfit: netRevenue - totalHpp,
      netContribution: netRevenue - totalHpp - platformFee,
      notes: salePayload.notes || '',
      status: 'Completed',
      voidReason: ''
    };

    // Automatic Stock Deduction per Recipe
    const newStockMovements = [];
    const updatedIngredients = data.ingredients.map(ing => {
      const recipeLine = (prod.recipe || []).find(r => r.ingredientId === ing.id);
      if (!recipeLine) return ing;
      const deducted = (Number(recipeLine.qty) || 0) * qty;
      newStockMovements.push({
        id: generateId('STK'),
        date: salePayload.date,
        ingredientId: ing.id,
        ingredientName: ing.name,
        type: 'Sales Usage',
        qtyChange: -deducted,
        unit: ing.baseUnit,
        reason: `Penjualan ${saleId} (${qty} ${prod.unitLabel} ${prod.name})`,
        refId: saleId
      });
      return {
        ...ing,
        currentStock: Number(((Number(ing.currentStock) || 0) - deducted).toFixed(4))
      };
    });

    // Double-Entry Journal Posting
    const pmObj = data.settings.paymentMethods.find(m => m.id === salePayload.paymentMethod);
    const debitAccCode = pmObj?.accountCode || '1101';
    const debitAccName = CHART_OF_ACCOUNTS.find(a => a.code === debitAccCode)?.name || 'Kas Tunai';
    const settledCash = netRevenue - platformFee;

    const journalLines = [
      { accountCode: debitAccCode, accountName: debitAccName, debit: settledCash, credit: 0 },
      ...(discount > 0 ? [{ accountCode: '4102', accountName: 'Diskon & Potongan Penjualan', debit: discount, credit: 0 }] : []),
      ...(platformFee > 0 ? [{ accountCode: '6201', accountName: 'Beban Komisi Platform & Payment Fee', debit: platformFee, credit: 0 }] : []),
      { accountCode: '4101', accountName: 'Pendapatan Penjualan Kotor', debit: 0, credit: grossRevenue },
      ...(totalHpp > 0 ? [
        { accountCode: '5101', accountName: 'Harga Pokok Penjualan (HPP / COGS)', debit: totalHpp, credit: 0 },
        { accountCode: '1301', accountName: 'Persediaan Bahan Baku (Inventory)', debit: 0, credit: totalHpp }
      ] : [])
    ];

    const newJournal = {
      id: generateId('JRN'),
      date: salePayload.date,
      refType: 'Sale',
      refId: saleId,
      description: `Penjualan ${prod.name} (${qty} ${prod.unitLabel}) - ${salePayload.channel}`,
      lines: journalLines
    };

    persistState(prev => ({
      ...prev,
      isInitialized: true,
      sales: [newSale, ...prev.sales],
      ingredients: updatedIngredients,
      stockMovements: [...newStockMovements, ...prev.stockMovements],
      journalEntries: [newJournal, ...prev.journalEntries]
    }));

    showToast(`Penjualan ${prod.name} (${formatIDR(netRevenue)}) tercatat & stok terpotong otomatis!`);
  };

  const handleVoidSale = (saleId, reason) => {
    const target = data.sales.find(s => s.id === saleId);
    if (!target || target.status === 'Voided') return;
    const prod = data.products.find(p => p.id === target.productId);

    // Restore stock
    const restoreMovements = [];
    const updatedIngredients = data.ingredients.map(ing => {
      const recipeLine = (prod?.recipe || []).find(r => r.ingredientId === ing.id);
      if (!recipeLine) return ing;
      const restored = (Number(recipeLine.qty) || 0) * target.qty;
      restoreMovements.push({
        id: generateId('STK'),
        date: getJakartaTodayISO(),
        ingredientId: ing.id,
        ingredientName: ing.name,
        type: 'Void Reversal',
        qtyChange: restored,
        unit: ing.baseUnit,
        reason: `Pembatalan ${saleId}: ${reason}`,
        refId: saleId
      });
      return {
        ...ing,
        currentStock: Number(((Number(ing.currentStock) || 0) + restored).toFixed(4))
      };
    });

    const reversalJournal = {
      id: generateId('JRN'),
      date: getJakartaTodayISO(),
      refType: 'Void',
      refId: saleId,
      description: `Reversal / Pembatalan ${saleId} (${reason})`,
      lines: [
        { accountCode: '4101', accountName: 'Pendapatan Penjualan Kotor', debit: target.netRevenue, credit: 0 },
        { accountCode: '1101', accountName: 'Kas / Rekening Terkait', debit: 0, credit: target.netRevenue },
      ]
    };

    persistState(prev => ({
      ...prev,
      sales: prev.sales.map(s => s.id === saleId ? { ...s, status: 'Voided', voidReason: reason } : s),
      ingredients: updatedIngredients,
      stockMovements: [...restoreMovements, ...prev.stockMovements],
      journalEntries: [reversalJournal, ...prev.journalEntries]
    }));

    showToast(`Transaksi ${saleId} dibatalkan (Void) & stok dikembalikan.`, 'warning');
  };

  const handleRecordPurchase = (purPayload) => {
    const ing = data.ingredients.find(i => i.id === purPayload.ingredientId);
    const sup = data.suppliers.find(s => s.id === purPayload.supplierId);
    if (!ing) return;

    const qty = Number(purPayload.qty) || 0;
    const factor = UNIT_CONVERSIONS[purPayload.unit]?.factor || 1;
    const baseQtyAdded = qty * factor;
    const purchasePrice = Number(purPayload.purchasePrice) || 0;
    const discount = Number(purPayload.discount) || 0;
    const shipping = Number(purPayload.shippingCost) || 0;
    const additional = Number(purPayload.additionalCost) || 0;
    const totalPurchase = Math.max(0, purchasePrice - discount + shipping + additional);
    const newUnitCost = baseQtyAdded > 0 ? totalPurchase / baseQtyAdded : ing.costPerBaseUnit;

    // Moving average cost calculation
    const oldStock = Math.max(0, Number(ing.currentStock) || 0);
    const oldVal = oldStock * (Number(ing.costPerBaseUnit) || 0);
    const newTotalStock = oldStock + baseQtyAdded;
    const movingAvgCost = newTotalStock > 0 ? (oldVal + totalPurchase) / newTotalStock : newUnitCost;

    const purId = generateId('PUR');
    const newPurchase = {
      id: purId,
      date: purPayload.date,
      supplierId: purPayload.supplierId || '',
      supplierName: sup?.name || purPayload.supplierName || 'Supplier Umum',
      ingredientId: ing.id,
      ingredientName: ing.name,
      qty,
      unit: purPayload.unit,
      baseQtyAdded,
      purchasePrice,
      discount,
      shippingCost: shipping,
      additionalCost: additional,
      totalPurchase,
      unitCost: Number(newUnitCost.toFixed(4)),
      paymentStatus: purPayload.paymentStatus,
      paidAmount: purPayload.paymentStatus === 'Paid' ? totalPurchase : (Number(purPayload.paidAmount) || 0),
      paymentMethod: purPayload.paymentMethod,
      dueDate: purPayload.dueDate || purPayload.date,
      notes: purPayload.notes || ''
    };

    const priceChanged = Math.abs(movingAvgCost - ing.costPerBaseUnit) > 0.01;
    const newPriceLog = priceChanged ? [{
      id: generateId('IPH'),
      date: purPayload.date,
      ingredientId: ing.id,
      ingredientName: ing.name,
      oldPrice: Number(ing.costPerBaseUnit.toFixed(2)),
      newPrice: Number(movingAvgCost.toFixed(2)),
      reason: `Pembelian ${purId} (${sup?.name || 'Supplier'})`
    }] : [];

    const newStockMove = {
      id: generateId('STK'),
      date: purPayload.date,
      ingredientId: ing.id,
      ingredientName: ing.name,
      type: 'Purchase In',
      qtyChange: baseQtyAdded,
      unit: ing.baseUnit,
      reason: `Pembelian ${purId} dari ${newPurchase.supplierName}`,
      refId: purId
    };

    const paidNow = newPurchase.paidAmount;
    const unpaidNow = totalPurchase - paidNow;
    const pmAcc = data.settings.paymentMethods.find(m => m.id === purPayload.paymentMethod)?.accountCode || '1102';
    const pmName = CHART_OF_ACCOUNTS.find(a => a.code === pmAcc)?.name || 'Bank';

    const journalLines = [
      { accountCode: '1301', accountName: 'Persediaan Bahan Baku (Inventory)', debit: totalPurchase, credit: 0 },
      ...(paidNow > 0 ? [{ accountCode: pmAcc, accountName: pmName, debit: 0, credit: paidNow }] : []),
      ...(unpaidNow > 0 ? [{ accountCode: '2101', accountName: 'Utang Usaha / Supplier', debit: 0, credit: unpaidNow }] : []),
    ];

    const newJournal = {
      id: generateId('JRN'),
      date: purPayload.date,
      refType: 'Purchase',
      refId: purId,
      description: `Pembelian ${ing.name} (${qty} ${purPayload.unit}) — Masuk Persediaan`,
      lines: journalLines
    };

    persistState(prev => ({
      ...prev,
      isInitialized: true,
      purchases: [newPurchase, ...prev.purchases],
      ingredients: prev.ingredients.map(item => item.id === ing.id ? {
        ...item,
        currentStock: Number(((Number(item.currentStock) || 0) + baseQtyAdded).toFixed(4)),
        costPerBaseUnit: Number(movingAvgCost.toFixed(4)),
        purchasePrice: totalPurchase,
        purchaseQty: qty,
        purchaseUnit: purPayload.unit,
        lastPurchaseDate: purPayload.date,
        supplierId: purPayload.supplierId || item.supplierId
      } : item),
      ingredientPriceHistory: [...newPriceLog, ...prev.ingredientPriceHistory],
      stockMovements: [newStockMove, ...prev.stockMovements],
      journalEntries: [newJournal, ...prev.journalEntries]
    }));

    showToast(`Pembelian ${ing.name} masuk ke Persediaan (bukan langsung HPP).`);
  };

  const handleRecordExpense = (expPayload) => {
    const expId = generateId('EXP');
    const amount = Number(expPayload.amount) || 0;
    const newExp = {
      id: expId,
      date: expPayload.date,
      category: expPayload.category,
      expenseGroup: expPayload.expenseGroup || 'Variable Expenses',
      txType: expPayload.txType || 'Operating Expense',
      description: expPayload.description,
      amount,
      paymentMethod: expPayload.paymentMethod,
      notes: expPayload.notes || ''
    };

    let debitCode = '6101';
    let debitName = 'Beban Operasional Usaha';
    if (newExp.txType === 'Asset Purchase') {
      debitCode = '1501';
      debitName = 'Peralatan & Aset Usaha';
    } else if (newExp.txType === 'Owner Withdrawal') {
      debitCode = '3201';
      debitName = 'Prive / Pengambilan Owner';
    } else if (newExp.txType === 'Debt Payment') {
      debitCode = '2101';
      debitName = 'Utang Usaha / Supplier';
    }

    const creditCode = data.settings.paymentMethods.find(m => m.id === expPayload.paymentMethod)?.accountCode || '1101';
    const creditName = CHART_OF_ACCOUNTS.find(a => a.code === creditCode)?.name || 'Kas Tunai';

    const newJournal = {
      id: generateId('JRN'),
      date: expPayload.date,
      refType: 'Expense',
      refId: expId,
      description: `${newExp.txType}: ${newExp.description}`,
      lines: [
        { accountCode: debitCode, accountName: debitName, debit: amount, credit: 0 },
        { accountCode: creditCode, accountName: creditName, debit: 0, credit: amount }
      ]
    };

    persistState(prev => ({
      ...prev,
      isInitialized: true,
      expenses: [newExp, ...prev.expenses],
      journalEntries: [newJournal, ...prev.journalEntries]
    }));

    showToast(`${newExp.txType} sebesar ${formatIDR(amount)} berhasil dicatat.`);
  };

  // --------------------------------------------------------------------------
  // NAVIGATION MENU CONFIGURATION
  // --------------------------------------------------------------------------
  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, badge: null },
    { id: 'smart_upload', label: 'Smart Upload & AI', icon: ScanLine, badge: (data.uploadedDocs || []).filter(d => d.status === 'Perlu diperiksa').length || null, isAI: true },
    { id: 'sales', label: 'Penjualan (Sales)', icon: ShoppingBag, badge: null },
    { id: 'products', label: 'Produk & Menu', icon: Coffee, badge: null },
    { id: 'costing', label: 'HPP & Kalkulator', icon: Calculator, badge: null },
    { id: 'inventory', label: 'Persediaan Bahan', icon: Package, badge: inventoryAlerts.length || null },
    { id: 'purchasing', label: 'Pembelian & Supplier', icon: Truck, badge: null },
    { id: 'expenses', label: 'Pengeluaran', icon: Receipt, badge: null },
    { id: 'accounting', label: 'Keuangan & Akuntansi', icon: Landmark, badge: null },
    { id: 'analytics', label: 'Laporan & Analisis', icon: BarChart3, badge: null },
    { id: 'settings', label: 'Pengaturan', icon: Settings, badge: null },
  ];

  // --------------------------------------------------------------------------
  // RENDER MODULES
  // --------------------------------------------------------------------------
  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#231F20] font-sans flex flex-col lg:flex-row selection:bg-[#F8C8DC] selection:text-[#5E1928]">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-4 right-4 z-[60] max-w-sm animate-fade-in">
          <div className={`px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-3 text-sm font-medium ${
            toast.type === 'warning'
              ? 'bg-[#FEF3DC] text-[#8F5C0A] border-[#B87A14]/30'
              : toast.type === 'danger'
              ? 'bg-[#FDE8E8] text-[#9B1C1C] border-[#A62B2B]/30'
              : 'bg-[#5E1928] text-white border-[#F8C8DC]/30'
          }`}>
            <CheckCircle2 className="w-5 h-5 shrink-0 text-[#F8C8DC]" />
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* DESKTOP SIDEBAR */}
      <aside className="hidden lg:flex lg:flex-col lg:w-72 lg:fixed lg:inset-y-0 bg-white border-r border-[#F1EFEA] z-30">
        {/* Brand Header */}
        <div className="p-5 border-b border-[#F1EFEA] bg-gradient-to-br from-[#FDFBF7] to-[#FADADD]/30">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#5E1928] flex items-center justify-center text-[#F8C8DC] font-extrabold text-xl shadow-md">
              m.
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-lg tracking-tight text-[#5E1928]">
                  {data.settings.businessName}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#FADADD] text-[#5E1928]">
                  Finance
                </span>
              </div>
              <p className="text-xs text-[#6B6466] truncate max-w-[180px]">{data.settings.city}</p>
            </div>
          </div>

          {/* Demo Mode Pill */}
          {data.isDemoMode && (
            <div className="mt-3 px-3 py-1.5 rounded-xl bg-[#FEF3DC] border border-[#B87A14]/30 flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#8F5C0A] flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" /> DATA DEMO AKTIF
              </span>
              <button
                onClick={() => {
                  persistState(createEmptyBusinessState());
                  showToast('Data demo dihapus. Siap memasukkan data asli macha.go!');
                }}
                className="text-[11px] font-bold text-[#5E1928] underline hover:no-underline"
              >
                Reset Asli
              </button>
            </div>
          )}

          {/* Setup Completeness Bar */}
          <button
            onClick={() => setQuickModal('wizard')}
            className="mt-3 w-full text-left p-2.5 rounded-xl bg-white border border-[#F1EFEA] hover:border-[#E89EB8] transition-all"
          >
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-semibold text-[#5E1928]">Kelengkapan Setup</span>
              <span className="font-bold text-[#7A1F33]">{setupProgress.percent}%</span>
            </div>
            <div className="w-full h-1.5 bg-[#F1EFEA] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#5E1928] rounded-full transition-all duration-500"
                style={{ width: `${setupProgress.percent}%` }}
              />
            </div>
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-[#5E1928] text-white shadow-sm'
                    : 'text-[#231F20] hover:bg-[#FADADD]/40 hover:text-[#5E1928]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`w-4 h-4 ${active ? 'text-[#F8C8DC]' : 'text-[#7A1F33]'}`} />
                  {item.label}
                </span>
                {item.badge ? (
                  <span className={`px-2 py-0.5 text-[11px] font-bold rounded-full ${
                    active ? 'bg-[#F8C8DC] text-[#5E1928]' : 'bg-[#A62B2B] text-white'
                  }`}>
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Sync Status Footer */}
        <div className="p-4 border-t border-[#F1EFEA] bg-[#FDFBF7] text-xs text-[#6B6466] flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#3D6B52]" />
            {syncStatus}
          </span>
          <span>WIB (IDR)</span>
        </div>
      </aside>

      {/* MOBILE TOP BAR */}
      <header className="lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#F1EFEA] px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#5E1928] flex items-center justify-center text-[#F8C8DC] font-extrabold text-base">
            m.
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-[#5E1928] text-sm">{data.settings.businessName} Finance</span>
              {data.isDemoMode && <Badge variant="warning">DEMO</Badge>}
            </div>
            <p className="text-[11px] text-[#6B6466]">{NAV_ITEMS.find(n => n.id === activeTab)?.label}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setQuickModal('sale')}
            className="px-3 py-2 rounded-xl bg-[#5E1928] text-white text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Jual
          </button>
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 rounded-xl bg-[#FAF7F2] text-[#5E1928] border border-[#F1EFEA]"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* MOBILE DRAWER MENU */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-[#231F20]/50" onClick={() => setMobileMenuOpen(false)}>
          <div className="bg-white w-72 h-full p-4 flex flex-col justify-between" onClick={e => e.stopPropagation()}>
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-[#F1EFEA]">
                <span className="font-extrabold text-[#5E1928]">Menu macha.go</span>
                <button onClick={() => setMobileMenuOpen(false)} className="p-1.5 rounded-lg bg-[#FAF7F2]">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-3 space-y-1">
                {NAV_ITEMS.map(item => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => { setActiveTab(item.id); setMobileMenuOpen(false); }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium ${
                        activeTab === item.id ? 'bg-[#5E1928] text-white' : 'text-[#231F20]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5"><Icon className="w-4 h-4" /> {item.label}</span>
                      {item.badge ? <Badge variant="danger">{item.badge}</Badge> : null}
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              onClick={() => { setMobileMenuOpen(false); setQuickModal('wizard'); }}
              className="w-full py-2.5 rounded-xl bg-[#FADADD] text-[#5E1928] text-xs font-bold"
            >
              Setup Wizard ({setupProgress.percent}%)
            </button>
          </div>
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 lg:pl-72 pb-24 lg:pb-10">
        {/* Global Top Filter & Search Bar */}
        <div className="sticky top-[57px] lg:top-0 z-20 bg-[#FAF7F2]/95 backdrop-blur-md border-b border-[#F1EFEA] px-4 sm:px-6 py-3">
          <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Search Box */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#6B6466] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Cari produk, bahan baku, transaksi, supplier..."
                className="w-full pl-10 pr-4 py-2 rounded-xl bg-white border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#5E1928]"
              />
              {globalSearch && (
                <button
                  onClick={() => setGlobalSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B6466] hover:text-[#5E1928]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Global Date Filter */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-[#E5E0D8]">
                <Calendar className="w-4 h-4 text-[#5E1928]" />
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="text-xs sm:text-sm font-semibold text-[#5E1928] bg-transparent focus:outline-none"
                >
                  <option value="today">Hari Ini ({formatDateID(getJakartaTodayISO())})</option>
                  <option value="yesterday">Kemarin</option>
                  <option value="this_week">Minggu Ini</option>
                  <option value="this_month">Bulan Ini</option>
                  <option value="last_month">Bulan Lalu</option>
                  <option value="all">Semua Waktu</option>
                  <option value="custom">Custom Date Range</option>
                </select>
              </div>
              {dateFilter === 'custom' && (
                <div className="flex items-center gap-1.5 text-xs">
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={e => setCustomStartDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl bg-white border border-[#E5E0D8]"
                  />
                  <span>s/d</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={e => setCustomEndDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl bg-white border border-[#E5E0D8]"
                  />
                </div>
              )}
              <button
                onClick={() => setActiveTab('smart_upload')}
                className="px-3.5 py-1.5 rounded-xl bg-[#5E1928] hover:bg-[#4A121E] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all"
              >
                <ScanLine className="w-3.5 h-3.5 text-[#F8C8DC]" /> + Upload & Scan Document
              </button>
              <button
                onClick={() => setAiChatOpen(true)}
                className="px-3.5 py-1.5 rounded-xl bg-[#FADADD] hover:bg-[#F8C8DC] text-[#5E1928] border border-[#E89EB8]/50 text-xs font-bold flex items-center gap-1.5 transition-all"
              >
                <Bot className="w-3.5 h-3.5" /> Ask macha.go AI
              </button>
              {!data.isInitialized && (
                <button
                  onClick={() => {
                    persistState(createDemoBusinessState());
                    showToast('Data DEMO macha.go dimuat! Semua angka berlabel DATA DEMO.');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#FADADD] hover:bg-[#F8C8DC] text-[#5E1928] text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Muat Data DEMO
                </button>
              )}
            </div>
          </div>
        </div>

        {/* PAGE ROUTER */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-6">
          {activeTab === 'smart_upload' && (
            <SmartUploadModule
              data={data}
              periodSummary={periodSummary}
              accountBalances={accountBalances}
              computeProductCostBreakdown={computeProductCostBreakdown}
              onRecordSale={handleRecordSale}
              onRecordPurchase={handleRecordPurchase}
              onRecordExpense={handleRecordExpense}
              persistState={persistState}
              showToast={showToast}
              onOpenAiChat={() => setAiChatOpen(true)}
            />
          )}

          {activeTab === 'dashboard' && (
            <DashboardModule
              data={data}
              periodSummary={periodSummary}
              accountBalances={accountBalances}
              filteredSales={filteredSales}
              filteredExpenses={filteredExpenses}
              inventoryAlerts={inventoryAlerts}
              dateRange={dateRange}
              computeProductCostBreakdown={computeProductCostBreakdown}
              onOpenModal={setQuickModal}
              onNavigate={setActiveTab}
              onLoadDemo={() => {
                persistState(createDemoBusinessState());
                showToast('Data DEMO macha.go berhasil dimuat!');
              }}
            />
          )}

          {activeTab === 'sales' && (
            <SalesModule
              data={data}
              filteredSales={filteredSales}
              globalSearch={globalSearch}
              dateRange={dateRange}
              computeProductCostBreakdown={computeProductCostBreakdown}
              onRecordSale={handleRecordSale}
              onVoidSale={handleVoidSale}
              showToast={showToast}
            />
          )}

          {activeTab === 'products' && (
            <ProductsModule
              data={data}
              globalSearch={globalSearch}
              computeProductCostBreakdown={computeProductCostBreakdown}
              persistState={persistState}
              showToast={showToast}
            />
          )}

          {activeTab === 'costing' && (
            <CostingAndPricingModule
              data={data}
              computeProductCostBreakdown={computeProductCostBreakdown}
              persistState={persistState}
              showToast={showToast}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryModule
              data={data}
              globalSearch={globalSearch}
              inventoryAlerts={inventoryAlerts}
              persistState={persistState}
              showToast={showToast}
            />
          )}

          {activeTab === 'purchasing' && (
            <PurchasingModule
              data={data}
              filteredPurchases={filteredPurchases}
              globalSearch={globalSearch}
              onRecordPurchase={handleRecordPurchase}
              persistState={persistState}
              showToast={showToast}
            />
          )}

          {activeTab === 'expenses' && (
            <ExpensesModule
              data={data}
              filteredExpenses={filteredExpenses}
              globalSearch={globalSearch}
              dateRange={dateRange}
              onRecordExpense={handleRecordExpense}
              persistState={persistState}
              showToast={showToast}
            />
          )}

          {activeTab === 'accounting' && (
            <AccountingModule
              data={data}
              periodSummary={periodSummary}
              accountBalances={accountBalances}
              filteredSales={filteredSales}
              filteredExpenses={filteredExpenses}
              dateRange={dateRange}
              persistState={persistState}
              showToast={showToast}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsAndReportsModule
              data={data}
              periodSummary={periodSummary}
              accountBalances={accountBalances}
              filteredSales={filteredSales}
              filteredExpenses={filteredExpenses}
              filteredPurchases={filteredPurchases}
              dateRange={dateRange}
              computeProductCostBreakdown={computeProductCostBreakdown}
              persistState={persistState}
              showToast={showToast}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsModule
              data={data}
              persistState={persistState}
              showToast={showToast}
              onLoadDemo={() => {
                persistState(createDemoBusinessState());
                showToast('Data DEMO macha.go dimuat!');
              }}
              onResetAll={() => {
                persistState(createEmptyBusinessState());
                showToast('Semua data direset ke kondisi kosong.', 'warning');
              }}
            />
          )}
        </div>
      </main>

      {/* MOBILE BOTTOM NAVIGATION */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#F1EFEA] px-2 py-1.5 flex justify-around">
        {[
          { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
          { id: 'smart_upload', label: 'AI Scan', icon: ScanLine },
          { id: 'sales', label: 'Jual', icon: ShoppingBag },
          { id: 'costing', label: 'HPP', icon: Calculator },
          { id: 'inventory', label: 'Stok', icon: Package },
        ].map(tab => {
          const Icon = tab.icon;
          const isAct = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center py-1 px-3 rounded-xl text-[11px] font-semibold ${
                isAct ? 'text-[#5E1928] bg-[#FADADD]/50' : 'text-[#6B6466]'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* QUICK ACTION MODALS */}
      <QuickActionModals
        quickModal={quickModal}
        onClose={() => setQuickModal(null)}
        data={data}
        computeProductCostBreakdown={computeProductCostBreakdown}
        onRecordSale={handleRecordSale}
        onRecordExpense={handleRecordExpense}
        onRecordPurchase={handleRecordPurchase}
        persistState={persistState}
        showToast={showToast}
        onLoadDemo={() => {
          persistState(createDemoBusinessState());
          setQuickModal(null);
          showToast('Data DEMO macha.go siap dieksplorasi!');
        }}
      />

      {/* ASK MACHA.GO AI SLIDE-OVER FINANCIAL ASSISTANT */}
      <AskMachaAiDrawer
        isOpen={aiChatOpen}
        onClose={() => setAiChatOpen(false)}
        data={data}
        periodSummary={periodSummary}
        accountBalances={accountBalances}
        filteredSales={filteredSales}
        filteredExpenses={filteredExpenses}
        inventoryAlerts={inventoryAlerts}
        dateRange={dateRange}
        computeProductCostBreakdown={computeProductCostBreakdown}
      />
    </div>
  );
}

// ============================================================================
// MODULE 1: DASHBOARD — BUSINESS OVERVIEW
// ============================================================================
function DashboardModule({
  data, periodSummary, accountBalances, filteredSales, filteredExpenses,
  inventoryAlerts, dateRange, computeProductCostBreakdown, onOpenModal, onNavigate, onLoadDemo
}) {
  // Generate Rule-Based Automatic Business Insights ONLY from actual recorded data
  const insights = useMemo(() => {
    const list = [];
    if (data.sales.length === 0 && data.ingredients.length === 0) {
      return list;
    }

    // 1. Low Margin Product Check
    data.products.filter(p => p.status === 'Active').forEach(p => {
      const c = computeProductCostBreakdown(p);
      if (c.offlinePrice > 0 && c.grossMargin < 50) {
        list.push({
          type: 'warning',
          title: `Margin Produk Rendah: ${p.name}`,
          detail: `Gross Margin saat ini ${formatNumber(c.grossMargin)}% (Food Cost ${formatNumber(c.foodCostPct)}%). Pertimbangkan penyesuaian harga jual atau takaran resep.`
        });
      }
    });

    // 2. Inventory Alerts
    if (inventoryAlerts.length > 0) {
      list.push({
        type: 'danger',
        title: `${inventoryAlerts.length} Peringatan Persediaan Bahan`,
        detail: inventoryAlerts.slice(0, 2).map(a => `${a.title}: ${a.msg}`).join(' • ')
      });
    }

    // 3. Highest Profit Product in period
    if (filteredSales.length > 0) {
      const profitByProd = {};
      filteredSales.forEach(s => {
        profitByProd[s.productName] = (profitByProd[s.productName] || 0) + (Number(s.grossProfit) || 0);
      });
      const sorted = Object.entries(profitByProd).sort((a, b) => b[1] - a[1]);
      if (sorted[0]) {
        list.push({
          type: 'success',
          title: `Produk Paling Menguntungkan: ${sorted[0][0]}`,
          detail: `Menyumbang Laba Kotor sebesar ${formatIDR(sorted[0][1])} pada periode ${dateRange.label}.`
        });
      }
    }

    // 4. OpEx vs Budget Check
    const opexBudget = Number(data.settings.targets?.opexBudget) || 0;
    if (opexBudget > 0 && periodSummary.operatingExpenses > opexBudget) {
      list.push({
        type: 'danger',
        title: 'Pengeluaran Operasional Melebihi Budget',
        detail: `Biaya operasional (${formatIDR(periodSummary.operatingExpenses)}) sudah melampaui target anggaran (${formatIDR(opexBudget)}).`
      });
    }

    return list;
  }, [data, filteredSales, periodSummary, inventoryAlerts, dateRange, computeProductCostBreakdown]);

  // Daily Sales Trend Chart Data (Last 7 days in range or available dates)
  const dailyChartData = useMemo(() => {
    const map = {};
    filteredSales.forEach(s => {
      const d = s.date;
      if (!map[d]) map[d] = { date: d, rev: 0, profit: 0, exp: 0 };
      map[d].rev += Number(s.netRevenue) || 0;
      map[d].profit += Number(s.grossProfit) || 0;
    });
    filteredExpenses.filter(e => e.txType === 'Operating Expense').forEach(e => {
      const d = e.date;
      if (!map[d]) map[d] = { date: d, rev: 0, profit: 0, exp: 0 };
      map[d].exp += Number(e.amount) || 0;
    });
    return Object.values(map).sort((a, b) => a.date.localeCompare(b.date)).slice(-10);
  }, [filteredSales, filteredExpenses]);

  const maxChartVal = Math.max(1, ...dailyChartData.map(d => Math.max(d.rev, d.exp)));

  // Channel Breakdown
  const channelBreakdown = useMemo(() => {
    const map = {};
    filteredSales.forEach(s => {
      const ch = s.channel || 'offline';
      map[ch] = (map[ch] || 0) + (Number(s.netRevenue) || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [filteredSales]);

  const kpiCards = [
    {
      label: 'Total Revenue (Pendapatan Bersih)',
      value: formatIDR(periodSummary.netRevenue),
      sub: `Kotor: ${formatIDR(periodSummary.grossRevenue)} • Diskon: ${formatIDR(periodSummary.totalDiscount)}`,
      tooltipTitle: 'Net Revenue (Pendapatan Bersih)',
      tooltipText: 'Total nilai penjualan setelah dikurangi diskon penjualan. Revenue bukan profit karena belum dikurangi HPP & biaya operasional.',
      accent: 'border-l-4 border-l-[#5E1928]'
    },
    {
      label: 'Total COGS / HPP Aktual',
      value: formatIDR(periodSummary.totalCOGS),
      sub: periodSummary.netRevenue > 0 ? `Food Cost: ${formatNumber((periodSummary.totalCOGS / periodSummary.netRevenue) * 100)}%` : 'Belum ada penjualan',
      tooltipTitle: 'COGS / Harga Pokok Penjualan',
      tooltipText: 'Total biaya bahan baku & kemasan dari produk yang benar-benar terjual berdasarkan resep. Pembelian stok yang belum terjual tidak masuk di sini.',
      accent: 'border-l-4 border-l-[#E89EB8]'
    },
    {
      label: 'Gross Profit (Laba Kotor)',
      value: formatIDR(periodSummary.grossProfit),
      sub: periodSummary.netRevenue > 0 ? `Gross Margin: ${formatNumber((periodSummary.grossProfit / periodSummary.netRevenue) * 100)}%` : 'Margin: 0%',
      tooltipTitle: 'Gross Profit (Laba Kotor)',
      tooltipText: 'Rumus: Net Revenue dikurangi Total HPP. Menunjukkan keuntungan murni dari produk sebelum biaya sewa, gaji, dan listrik.',
      accent: 'border-l-4 border-l-[#3D6B52]'
    },
    {
      label: 'Operating Expenses (Biaya Ops)',
      value: formatIDR(periodSummary.operatingExpenses),
      sub: `Komisi Platform: ${formatIDR(periodSummary.platformFees)}`,
      tooltipTitle: 'Operating Expenses (Biaya Operasional)',
      tooltipText: 'Biaya menjalankan bisnis (sewa, gaji, listrik, marketing). Pengambilan pribadi owner (prive) dan pembelian aset tidak dihitung sebagai biaya operasional.',
      accent: 'border-l-4 border-l-[#B87A14]'
    },
    {
      label: 'Net Profit (Laba Bersih)',
      value: formatIDR(periodSummary.netProfit),
      sub: periodSummary.netRevenue > 0 ? `Net Margin: ${formatNumber((periodSummary.netProfit / periodSummary.netRevenue) * 100)}%` : 'Net Margin: 0%',
      tooltipTitle: 'Net Profit (Laba Bersih)',
      tooltipText: 'Rumus: Gross Profit - Operating Expenses - Komisi Platform - Pajak. Ini adalah keuntungan bersih usaha yang sesungguhnya.',
      accent: periodSummary.netProfit >= 0 ? 'border-l-4 border-l-[#3D6B52]' : 'border-l-4 border-l-[#A62B2B]'
    },
    {
      label: 'Cash Balance (Saldo Kas & Bank)',
      value: formatIDR(accountBalances.totalCash),
      sub: `Tunai: ${formatIDR(accountBalances.cash)} • Bank/QRIS: ${formatIDR(accountBalances.bank + accountBalances.ewallet)}`,
      tooltipTitle: 'Cash Balance (Total Saldo Likuid)',
      tooltipText: 'Total uang fisik di kasir, rekening bank, dan saldo QRIS/E-Wallet saat ini. Penting: Saldo kas BUKAN berarti laba bersih karena mencakup modal awal & utang.',
      accent: 'border-l-4 border-l-[#7A1F33]'
    },
    {
      label: 'Total Transaksi Penjualan',
      value: `${formatNumber(periodSummary.txCount, 0)} Transaksi`,
      sub: `Total ${formatNumber(periodSummary.totalUnits, 0)} unit terjual`,
      tooltipTitle: 'Total Sales Transactions',
      tooltipText: 'Jumlah struk/order penjualan berstatus selesai pada periode tanggal terpilih.',
      accent: 'border-l-4 border-l-[#F8C8DC]'
    },
    {
      label: 'Average Order Value (AOV)',
      value: formatIDR(periodSummary.aov),
      sub: 'Rata-rata belanja per transaksi',
      tooltipTitle: 'Average Order Value (AOV)',
      tooltipText: 'Rumus: Total Net Revenue dibagi Jumlah Transaksi. Berguna untuk mengukur efektivitas bundling & upselling.',
      accent: 'border-l-4 border-l-[#5E1928]'
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Onboarding Prompt if Empty */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold text-[#5E1928] tracking-tight">Ringkasan Bisnis</h1>
            <Badge variant="pink">{dateRange.label}</Badge>
          </div>
          <p className="text-sm text-[#6B6466] mt-0.5">
            Pantau kesehatan keuangan, HPP otomatis, dan arus kas {data.settings.businessName} secara real-time.
          </p>
        </div>

        {/* Quick Actions Bar */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onOpenModal('sale')}
            className="px-3.5 py-2 rounded-xl bg-[#5E1928] hover:bg-[#4A121E] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
          >
            <Plus className="w-4 h-4 text-[#F8C8DC]" /> Catat Penjualan
          </button>
          <button
            onClick={() => onOpenModal('expense')}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-[#FADADD]/40 text-[#5E1928] border border-[#E5E0D8] text-xs font-semibold flex items-center gap-1.5 transition-all"
          >
            <Plus className="w-4 h-4" /> Pengeluaran
          </button>
          <button
            onClick={() => onOpenModal('purchase')}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-[#FADADD]/40 text-[#5E1928] border border-[#E5E0D8] text-xs font-semibold flex items-center gap-1.5 transition-all"
          >
            <Plus className="w-4 h-4" /> Pembelian Bahan
          </button>
          <button
            onClick={() => onOpenModal('product')}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-[#FADADD]/40 text-[#5E1928] border border-[#E5E0D8] text-xs font-semibold flex items-center gap-1.5 transition-all"
          >
            <Plus className="w-4 h-4" /> Produk Baru
          </button>
          <button
            onClick={() => onNavigate('analytics')}
            className="px-3.5 py-2 rounded-xl bg-[#FADADD] hover:bg-[#F8C8DC] text-[#5E1928] text-xs font-semibold flex items-center gap-1.5 transition-all"
          >
            <FileText className="w-4 h-4" /> Laporan
          </button>
        </div>
      </div>

      {/* Empty State Onboarding Banner */}
      {!data.isInitialized && data.sales.length === 0 && (
        <div className="p-6 rounded-2xl bg-gradient-to-r from-[#5E1928] to-[#7A1F33] text-white shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F8C8DC] text-[#5E1928] text-xs font-bold">
              Selamat Datang di macha.go Finance
            </span>
            <h2 className="text-xl font-bold">Mulai Kelola Keuangan Bisnis Matcha Anda Tanpa Rumit</h2>
            <p className="text-xs sm:text-sm text-[#FADADD]">
              Aplikasi tidak mengarang angka bisnis Anda. Silakan isi data awal melalui Setup Wizard, atau muat simulasi Data DEMO berlabel untuk mencoba seluruh fitur terlebih dahulu.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              onClick={() => onOpenModal('wizard')}
              className="px-4 py-2.5 rounded-xl bg-white text-[#5E1928] text-xs font-bold hover:bg-[#FAF7F2] transition-all"
            >
              Mulai Setup Bisnis
            </button>
            <button
              onClick={onLoadDemo}
              className="px-4 py-2.5 rounded-xl bg-[#F8C8DC] text-[#5E1928] text-xs font-bold hover:opacity-95 transition-all flex items-center gap-1.5"
            >
              <Sparkles className="w-4 h-4" /> Muat Data DEMO
            </button>
          </div>
        </div>
      )}

      {/* 8 Financial Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card, idx) => (
          <div
            key={idx}
            className={`bg-white p-4 rounded-2xl border border-[#F1EFEA] shadow-xs hover:shadow-md transition-shadow ${card.accent}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#6B6466] flex items-center">
                {card.label}
                <InfoTooltip title={card.tooltipTitle} text={card.tooltipText} />
              </span>
            </div>
            <div className="mt-2 text-xl font-extrabold text-[#231F20] tracking-tight">
              {card.value}
            </div>
            <div className="mt-1 text-[11px] text-[#6B6466]">
              {card.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Charts & Automatic Business Insights Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Revenue vs Expense Trend Chart */}
        <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-[#F1EFEA] shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#5E1928]">Tren Pendapatan, Laba Kotor & Biaya Operasional</h2>
              <p className="text-xs text-[#6B6466]">Perbandingan harian berdasarkan transaksi aktual pada periode {dateRange.label}</p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#5E1928]" /> Revenue</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#3D6B52]" /> Gross Profit</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#E89EB8]" /> OpEx</span>
            </div>
          </div>

          {dailyChartData.length === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-center bg-[#FAF7F2] rounded-xl p-4">
              <BarChart3 className="w-8 h-8 text-[#7A1F33]/40 mb-2" />
              <p className="text-sm font-semibold text-[#5E1928]">Belum ada data transaksi pada periode ini</p>
              <p className="text-xs text-[#6B6466] mt-1">Catat penjualan atau ubah filter tanggal di atas untuk melihat grafik tren.</p>
            </div>
          ) : (
            <div className="h-60 flex items-end gap-3 pt-6 pb-2 px-2 overflow-x-auto">
              {dailyChartData.map((d) => {
                const revH = Math.max(4, Math.round((d.rev / maxChartVal) * 165));
                const profH = Math.max(2, Math.round((Math.max(0, d.profit) / maxChartVal) * 165));
                const expH = Math.max(2, Math.round((d.exp / maxChartVal) * 165));
                return (
                  <div key={d.date} className="flex-1 min-w-[54px] flex flex-col items-center group">
                    <div className="w-full flex items-end justify-center gap-1 h-44">
                      <div
                        title={`Revenue: ${formatIDR(d.rev)}`}
                        style={{ height: `${revH}px` }}
                        className="w-3 bg-[#5E1928] rounded-t-md transition-all group-hover:opacity-85"
                      />
                      <div
                        title={`Gross Profit: ${formatIDR(d.profit)}`}
                        style={{ height: `${profH}px` }}
                        className="w-3 bg-[#3D6B52] rounded-t-md transition-all group-hover:opacity-85"
                      />
                      <div
                        title={`OpEx: ${formatIDR(d.exp)}`}
                        style={{ height: `${expH}px` }}
                        className="w-3 bg-[#E89EB8] rounded-t-md transition-all group-hover:opacity-85"
                      />
                    </div>
                    <span className="mt-2 text-[10px] font-medium text-[#6B6466]">
                      {formatDateID(d.date).slice(0, 5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Automatic Business Insights Panel */}
        <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-[#5E1928] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#7A1F33]" /> Insight Keuangan Otomatis
              </h2>
            </div>

            {insights.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#FAF7F2] text-center space-y-1.5">
                <p className="text-xs font-semibold text-[#5E1928]">Data belum cukup untuk rekomendasi</p>
                <p className="text-xs text-[#6B6466]">
                  Sistem hanya memberikan rekomendasi berdasarkan data aktual penjualan, resep HPP, dan stok yang tercatat.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {insights.map((ins, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-xl border text-xs ${
                      ins.type === 'danger'
                        ? 'bg-[#FDE8E8]/60 border-[#A62B2B]/25 text-[#9B1C1C]'
                        : ins.type === 'warning'
                        ? 'bg-[#FEF3DC]/70 border-[#B87A14]/25 text-[#8F5C0A]'
                        : 'bg-[#E6F2EC]/70 border-[#3D6B52]/25 text-[#2D543F]'
                    }`}
                  >
                    <div className="font-bold mb-0.5">{ins.title}</div>
                    <div className="opacity-90 leading-relaxed">{ins.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sales by Channel Mini Summary */}
          <div className="mt-5 pt-4 border-t border-[#F1EFEA]">
            <h3 className="text-xs font-bold text-[#5E1928] uppercase tracking-wider mb-2.5">
              Kontribusi Per Channel ({dateRange.label})
            </h3>
            {channelBreakdown.length === 0 ? (
              <p className="text-xs text-[#6B6466]">Belum ada penjualan per channel.</p>
            ) : (
              <div className="space-y-2">
                {channelBreakdown.map(([chId, val]) => {
                  const chObj = data.settings.channels.find(c => c.id === chId);
                  const pct = periodSummary.netRevenue > 0 ? Math.round((val / periodSummary.netRevenue) * 100) : 0;
                  return (
                    <div key={chId} className="text-xs">
                      <div className="flex justify-between font-medium mb-1">
                        <span>{chObj?.name || chId}</span>
                        <span>{formatIDR(val)} ({pct}%)</span>
                      </div>
                      <div className="w-full h-1.5 bg-[#F1EFEA] rounded-full overflow-hidden">
                        <div className="h-full bg-[#5E1928] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MODULE 2: PRODUCTS & MENU MANAGEMENT
// ============================================================================
function ProductsModule({ data, globalSearch, computeProductCostBreakdown, persistState, showToast }) {
  const [catFilter, setCatFilter] = useState('ALL');
  const [editingProduct, setEditingProduct] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  const openNewProduct = () => {
    setEditingProduct({
      id: '',
      name: '',
      sku: `MG-${String(data.products.length + 1).padStart(3, '0')}`,
      category: 'Beverage',
      unitLabel: 'Cup',
      status: 'Active',
      description: '',
      otherVariableCost: 0,
      competitorPrice: 0,
      prices: { offline: 28000, whatsapp: 28000, grabfood: 35000, gofood: 35000, shopeefood: 34000, other: 28000 },
      recipe: []
    });
    setIsFormOpen(true);
  };

  const openEditProduct = (prod) => {
    setEditingProduct(JSON.parse(JSON.stringify(prod)));
    setIsFormOpen(true);
  };

  const handleDuplicate = (prod) => {
    const copy = {
      ...JSON.parse(JSON.stringify(prod)),
      id: generateId('PRD'),
      name: `${prod.name} (Copy)`,
      sku: `${prod.sku}-COPY`
    };
    persistState(prev => ({ ...prev, products: [copy, ...prev.products] }));
    showToast(`Produk "${prod.name}" berhasil diduplikasi.`);
  };

  const handleToggleStatus = (prodId) => {
    persistState(prev => ({
      ...prev,
      products: prev.products.map(p =>
        p.id === prodId ? { ...p, status: p.status === 'Active' ? 'Inactive' : 'Active' } : p
      )
    }));
    showToast('Status produk diperbarui.');
  };

  const handleDeleteProduct = (prodId) => {
    persistState(prev => ({
      ...prev,
      products: prev.products.filter(p => p.id !== prodId)
    }));
    showToast('Produk dihapus dari daftar menu.', 'warning');
  };

  const handleSaveProduct = (e) => {
    e.preventDefault();
    if (!editingProduct.name.trim()) return;
    const isNew = !editingProduct.id;
    const saved = {
      ...editingProduct,
      id: isNew ? generateId('PRD') : editingProduct.id,
      otherVariableCost: Number(editingProduct.otherVariableCost) || 0,
      competitorPrice: Number(editingProduct.competitorPrice) || 0,
    };

    persistState(prev => ({
      ...prev,
      isInitialized: true,
      products: isNew
        ? [saved, ...prev.products]
        : prev.products.map(p => p.id === saved.id ? saved : p)
    }));
    setIsFormOpen(false);
    showToast(`Produk "${saved.name}" berhasil disimpan!`);
  };

  const filteredProducts = data.products.filter(p => {
    const matchCat = catFilter === 'ALL' || p.category === catFilter;
    const q = globalSearch.toLowerCase();
    const matchSearch = !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#5E1928]">Produk & Menu macha.go</h1>
          <p className="text-sm text-[#6B6466]">
            Kelola menu Beverage (Cup) dan Matcha Powder (Gram / Tin), resep HPP otomatis, serta harga jual multi-channel.
          </p>
        </div>
        <button
          onClick={openNewProduct}
          className="px-4 py-2.5 rounded-xl bg-[#5E1928] text-white text-xs font-bold flex items-center gap-2 shadow-sm hover:bg-[#4A121E]"
        >
          <Plus className="w-4 h-4 text-[#F8C8DC]" /> Tambah Produk Baru
        </button>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {['ALL', 'Beverage', 'Matcha Powder'].map(cat => (
          <button
            key={cat}
            onClick={() => setCatFilter(cat)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              catFilter === cat
                ? 'bg-[#5E1928] text-white'
                : 'bg-white text-[#5E1928] border border-[#E5E0D8] hover:bg-[#FADADD]/40'
            }`}
          >
            {cat === 'ALL' ? `Semua Produk (${data.products.length})` : cat}
          </button>
        ))}
      </div>

      {/* Products Grid */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-[#F1EFEA] text-center space-y-2">
          <Coffee className="w-10 h-10 text-[#7A1F33]/40 mx-auto" />
          <h3 className="font-bold text-[#5E1928]">Belum ada produk ditemukan</h3>
          <p className="text-xs text-[#6B6466]">Tambahkan menu minuman atau bubuk matcha dengan resep bahan baku untuk menghitung HPP otomatis.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredProducts.map(prod => {
            const c = computeProductCostBreakdown(prod);
            const soldUnits = data.sales
              .filter(s => s.status !== 'Voided' && s.productId === prod.id)
              .reduce((sum, s) => sum + (Number(s.qty) || 0), 0);

            return (
              <div key={prod.id} className="bg-white rounded-2xl border border-[#F1EFEA] shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden">
                <div className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant={prod.category === 'Beverage' ? 'pink' : 'burgundy'}>{prod.category}</Badge>
                        <span className="text-[11px] font-mono text-[#6B6466]">{prod.sku}</span>
                      </div>
                      <h3 className="text-base font-extrabold text-[#231F20] mt-1.5">{prod.name}</h3>
                    </div>
                    <Badge variant={prod.status === 'Active' ? 'success' : 'neutral'}>
                      {prod.status === 'Active' ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </div>

                  {prod.description && (
                    <p className="text-xs text-[#6B6466] line-clamp-2">{prod.description}</p>
                  )}

                  {/* Pricing & HPP Metrics Box */}
                  <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#F1EFEA] grid grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <span className="text-[#6B6466] block">Harga Offline ({prod.unitLabel})</span>
                      <span className="font-extrabold text-sm text-[#5E1928]">{formatIDR(c.offlinePrice)}</span>
                    </div>
                    <div>
                      <span className="text-[#6B6466] block">HPP Aktual Resep</span>
                      <span className="font-bold text-sm text-[#231F20]">{formatIDR(c.totalHPP, prod.unitLabel === 'Gram')}</span>
                    </div>
                    <div>
                      <span className="text-[#6B6466] block">Gross Profit / {prod.unitLabel}</span>
                      <span className={`font-bold ${c.grossProfit >= 0 ? 'text-[#3D6B52]' : 'text-[#A62B2B]'}`}>
                        {formatIDR(c.grossProfit, prod.unitLabel === 'Gram')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B6466] block">Margin / Food Cost</span>
                      <span className="font-bold text-[#231F20]">
                        {formatNumber(c.grossMargin)}% / <span className="text-[#7A1F33]">{formatNumber(c.foodCostPct)}%</span>
                      </span>
                    </div>
                  </div>

                  {/* Multi-Channel Prices */}
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-[#F1EFEA]">Grab: {formatIDR(prod.prices?.grabfood)}</span>
                    <span className="px-2 py-0.5 rounded-md bg-[#F1EFEA]">GoFood: {formatIDR(prod.prices?.gofood)}</span>
                    <span className="px-2 py-0.5 rounded-md bg-[#F1EFEA]">Shopee: {formatIDR(prod.prices?.shopeefood)}</span>
                  </div>

                  {/* Recipe Summary */}
                  <div className="text-xs text-[#6B6466] flex items-center justify-between pt-1">
                    <span>Komposisi: <strong>{prod.recipe?.length || 0} bahan</strong></span>
                    <span>Terjual: <strong>{formatNumber(soldUnits, 0)} {prod.unitLabel}</strong></span>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="px-4 py-3 bg-[#FDFBF7] border-t border-[#F1EFEA] flex items-center justify-between gap-2">
                  <button
                    onClick={() => openEditProduct(prod)}
                    className="px-3 py-1.5 rounded-lg bg-[#5E1928] text-white text-xs font-semibold flex items-center gap-1 hover:bg-[#4A121E]"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit & Resep
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleDuplicate(prod)}
                      title="Duplikasi Produk"
                      className="p-1.5 rounded-lg text-[#6B6466] hover:text-[#5E1928] hover:bg-[#FADADD]/40"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleToggleStatus(prod.id)}
                      title="Aktifkan / Nonaktifkan"
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold border border-[#E5E0D8] hover:bg-[#F1EFEA]"
                    >
                      {prod.status === 'Active' ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button
                      onClick={() => handleDeleteProduct(prod.id)}
                      title="Hapus Produk"
                      className="p-1.5 rounded-lg text-[#A62B2B] hover:bg-[#FDE8E8]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Product & Recipe Builder Modal */}
      <Modal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editingProduct?.id ? `Edit Produk: ${editingProduct.name}` : 'Tambah Produk & Resep HPP Baru'}
        subtitle="Hubungkan bahan baku ke dalam resep agar HPP dan pengurangan stok berjalan otomatis."
        maxWidth="max-w-3xl"
      >
        {editingProduct && (
          <form onSubmit={handleSaveProduct} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Nama Produk *</label>
                <input
                  required
                  type="text"
                  value={editingProduct.name}
                  onChange={e => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  placeholder="Contoh: Signature Matcha Latte 14oz"
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-[#5E1928] mb-1">SKU / Kode</label>
                  <input
                    type="text"
                    value={editingProduct.sku}
                    onChange={e => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5E1928] mb-1">Kategori</label>
                  <select
                    value={editingProduct.category}
                    onChange={e => setEditingProduct({
                      ...editingProduct,
                      category: e.target.value,
                      unitLabel: e.target.value === 'Beverage' ? 'Cup' : 'Tin (50g)'
                    })}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                  >
                    <option value="Beverage">Beverage</option>
                    <option value="Matcha Powder">Matcha Powder</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Satuan Jual (Cup / Gram / Tin)</label>
                <input
                  type="text"
                  value={editingProduct.unitLabel}
                  onChange={e => setEditingProduct({ ...editingProduct, unitLabel: e.target.value })}
                  placeholder="Cup / Gram / Tin (50g)"
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Biaya Variabel Lain (Es Batu/Napkin/dll Rp)</label>
                <input
                  type="number"
                  min="0"
                  value={editingProduct.otherVariableCost}
                  onChange={e => setEditingProduct({ ...editingProduct, otherVariableCost: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                />
              </div>
            </div>

            {/* Multi-channel prices */}
            <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#F1EFEA] space-y-3">
              <h4 className="text-xs font-bold text-[#5E1928] uppercase">Harga Jual Per Channel (Rp)</h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {data.settings.channels.map(ch => (
                  <div key={ch.id}>
                    <label className="block text-[11px] font-semibold text-[#6B6466] mb-1">{ch.name}</label>
                    <input
                      type="number"
                      min="0"
                      value={editingProduct.prices?.[ch.id] ?? 0}
                      onChange={e => setEditingProduct({
                        ...editingProduct,
                        prices: { ...editingProduct.prices, [ch.id]: Number(e.target.value) }
                      })}
                      className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E5E0D8] text-sm font-semibold"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Recipe Builder */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#5E1928] uppercase">Resep / Bill of Materials (HPP Otomatis)</h4>
                <button
                  type="button"
                  onClick={() => {
                    const firstIng = data.ingredients[0];
                    if (!firstIng) {
                      showToast('Tambahkan bahan baku dulu di menu HPP & Kalkulator atau Persediaan!', 'warning');
                      return;
                    }
                    setEditingProduct({
                      ...editingProduct,
                      recipe: [...(editingProduct.recipe || []), { ingredientId: firstIng.id, qty: 1, costType: 'raw' }]
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#FADADD] text-[#5E1928] text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah Bahan Resep
                </button>
              </div>

              {(editingProduct.recipe || []).length === 0 ? (
                <p className="text-xs text-[#6B6466] p-3 rounded-xl bg-[#FAF7F2]">Belum ada bahan dalam resep ini.</p>
              ) : (
                <div className="space-y-2">
                  {editingProduct.recipe.map((line, idx) => {
                    const ing = data.ingredients.find(i => i.id === line.ingredientId);
                    const lineCost = ing ? line.qty * ing.costPerBaseUnit : 0;
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-[#FAF7F2] p-2.5 rounded-xl border border-[#F1EFEA]">
                        <div className="col-span-5">
                          <select
                            value={line.ingredientId}
                            onChange={e => {
                              const next = [...editingProduct.recipe];
                              next[idx].ingredientId = e.target.value;
                              setEditingProduct({ ...editingProduct, recipe: next });
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E0D8] text-xs"
                          >
                            {data.ingredients.map(i => (
                              <option key={i.id} value={i.id}>{i.name} ({formatIDR(i.costPerBaseUnit, true)}/{i.baseUnit})</option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={line.qty}
                            onChange={e => {
                              const next = [...editingProduct.recipe];
                              next[idx].qty = Number(e.target.value);
                              setEditingProduct({ ...editingProduct, recipe: next });
                            }}
                            className="w-full px-2 py-1.5 rounded-lg bg-white border border-[#E5E0D8] text-xs"
                          />
                        </div>
                        <div className="col-span-2">
                          <select
                            value={line.costType}
                            onChange={e => {
                              const next = [...editingProduct.recipe];
                              next[idx].costType = e.target.value;
                              setEditingProduct({ ...editingProduct, recipe: next });
                            }}
                            className="w-full px-2 py-1.5 rounded-lg bg-white border border-[#E5E0D8] text-xs"
                          >
                            <option value="raw">Bahan Baku</option>
                            <option value="packaging">Packaging</option>
                            <option value="additional">Tambahan</option>
                          </select>
                        </div>
                        <div className="col-span-2 text-right text-xs font-bold text-[#5E1928]">
                          {formatIDR(lineCost, true)}
                        </div>
                        <div className="col-span-1 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              const next = editingProduct.recipe.filter((_, i) => i !== idx);
                              setEditingProduct({ ...editingProduct, recipe: next });
                            }}
                            className="p-1 text-[#A62B2B]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Live HPP Preview inside Modal */}
              {(() => {
                const live = computeProductCostBreakdown(editingProduct);
                return (
                  <div className="p-3.5 rounded-xl bg-[#5E1928] text-white flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="text-[#F8C8DC] block">Total HPP Per {editingProduct.unitLabel}</span>
                      <span className="text-lg font-extrabold">{formatIDR(live.totalHPP, true)}</span>
                    </div>
                    <div>
                      <span className="text-[#F8C8DC] block">Gross Profit (Offline)</span>
                      <span className="text-base font-bold">{formatIDR(live.grossProfit)} ({formatNumber(live.grossMargin)}%)</span>
                    </div>
                    <div>
                      <span className="text-[#F8C8DC] block">Food Cost %</span>
                      <span className="text-base font-bold">{formatNumber(live.foodCostPct)}%</span>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#F1EFEA]">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#5E1928] text-white text-xs font-bold"
              >
                Simpan Produk & Resep
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ============================================================================
// MODULE 3: HPP, INGREDIENT COSTING & PRICING STRATEGY SIMULATOR
// ============================================================================
function CostingAndPricingModule({ data, computeProductCostBreakdown, persistState, showToast }) {
  const [subTab, setSubTab] = useState('ingredients'); // 'ingredients' | 'breakdown' | 'pricing' | 'promo'
  const [selectedProdId, setSelectedProdId] = useState(data.products[0]?.id || '');

  // Ingredient Modal State
  const [ingModalOpen, setIngModalOpen] = useState(false);
  const [ingForm, setIngForm] = useState({
    id: '', name: '', category: 'Bahan Baku Utama', purchasePrice: 985000,
    purchaseQty: 1000, purchaseUnit: 'gram', currentStock: 0, minStock: 200,
    supplierId: '', expiryDate: ''
  });

  // Pricing Calculator State
  const [targetMargin, setTargetMargin] = useState(65);
  const [extraVarCost, setExtraVarCost] = useState(0);
  const [paymentFeePct, setPaymentFeePct] = useState(0.7); // QRIS MDR 0.7%
  const [promoBudgetPerUnit, setPromoBudgetPerUnit] = useState(0);

  // Promo Simulator State
  const [promoType, setPromoType] = useState('percent'); // percent | fixed | bogo | bundle
  const [promoValue, setPromoValue] = useState(15);
  const [platformSubsidy, setPlatformSubsidy] = useState(0);
  const [simChannel, setSimChannel] = useState('grabfood');

  const selectedProduct = data.products.find(p => p.id === selectedProdId) || data.products[0];

  const handleSaveIngredient = (e) => {
    e.preventDefault();
    const conv = UNIT_CONVERSIONS[ingForm.purchaseUnit] || { base: 'pcs', factor: 1 };
    const totalBaseQty = (Number(ingForm.purchaseQty) || 1) * conv.factor;
    const costPerBaseUnit = totalBaseQty > 0 ? (Number(ingForm.purchasePrice) || 0) / totalBaseQty : 0;

    const isNew = !ingForm.id;
    const existing = !isNew ? data.ingredients.find(i => i.id === ingForm.id) : null;

    const savedIng = {
      ...ingForm,
      id: isNew ? generateId('ING') : ingForm.id,
      baseUnit: conv.base,
      conversionFactor: conv.factor,
      costPerBaseUnit: Number(costPerBaseUnit.toFixed(4)),
      purchasePrice: Number(ingForm.purchasePrice) || 0,
      purchaseQty: Number(ingForm.purchaseQty) || 1,
      currentStock: Number(ingForm.currentStock) || 0,
      minStock: Number(ingForm.minStock) || 0,
      lastPurchaseDate: getJakartaTodayISO()
    };

    // Audit trail if price changed (past sales remain untouched!)
    const priceLogs = [];
    if (existing && Math.abs(existing.costPerBaseUnit - savedIng.costPerBaseUnit) > 0.01) {
      priceLogs.push({
        id: generateId('IPH'),
        date: getJakartaTodayISO(),
        ingredientId: savedIng.id,
        ingredientName: savedIng.name,
        oldPrice: Number(existing.costPerBaseUnit.toFixed(2)),
        newPrice: Number(savedIng.costPerBaseUnit.toFixed(2)),
        reason: 'Update harga bahan di Kalkulator HPP'
      });
    }

    persistState(prev => ({
      ...prev,
      isInitialized: true,
      ingredients: isNew
        ? [savedIng, ...prev.ingredients]
        : prev.ingredients.map(i => i.id === savedIng.id ? savedIng : i),
      ingredientPriceHistory: [...priceLogs, ...prev.ingredientPriceHistory]
    }));

    setIngModalOpen(false);
    showToast(`Bahan baku "${savedIng.name}" disimpan (${formatIDR(savedIng.costPerBaseUnit, true)}/${savedIng.baseUnit}).`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#5E1928]">HPP, Food Cost & Strategi Harga Jual</h1>
          <p className="text-sm text-[#6B6466]">
            Hitung HPP aktual berbasis resep, konversi satuan otomatis, dan simulasi margin per channel tanpa double-counting.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'ingredients', label: '1. Bahan Baku & Konversi' },
            { id: 'breakdown', label: '2. Rincian HPP Produk' },
            { id: 'pricing', label: '3. Kalkulator Harga Channel' },
            { id: 'promo', label: '4. Simulasi Promo' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                subTab === t.id
                  ? 'bg-[#5E1928] text-white'
                  : 'bg-white text-[#5E1928] border border-[#E5E0D8] hover:bg-[#FADADD]/40'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUBTAB 1: INGREDIENT COSTING & UNIT CONVERSION */}
      {subTab === 'ingredients' && (
        <div className="space-y-5">
          <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-[#5E1928]">Daftar Bahan Baku & Konversi Unit Otomatis</h2>
                <p className="text-xs text-[#6B6466]">
                  Contoh: Beli 1.000 gram Matcha seharga Rp 985.000 → Otomatis Rp 985 / gram. Perubahan harga tercatat di histori tanpa mengubah transaksi lama.
                </p>
              </div>
              <button
                onClick={() => {
                  setIngForm({
                    id: '', name: '', category: 'Bahan Baku Utama', purchasePrice: 100000,
                    purchaseQty: 1, purchaseUnit: 'kg', currentStock: 1000, minStock: 200,
                    supplierId: data.suppliers[0]?.id || '', expiryDate: ''
                  });
                  setIngModalOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-[#5E1928] text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4 text-[#F8C8DC]" /> Tambah Bahan Baku
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                    <th className="py-3 px-3">Nama Bahan</th>
                    <th className="py-3 px-3">Kategori</th>
                    <th className="py-3 px-3">Harga Beli Terakhir</th>
                    <th className="py-3 px-3">Konversi Unit</th>
                    <th className="py-3 px-3">Cost / Satuan Dasar</th>
                    <th className="py-3 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1EFEA]">
                  {data.ingredients.map(ing => (
                    <tr key={ing.id} className="hover:bg-[#FAF7F2]">
                      <td className="py-3 px-3 font-bold text-[#231F20]">{ing.name}</td>
                      <td className="py-3 px-3"><Badge>{ing.category}</Badge></td>
                      <td className="py-3 px-3">{formatIDR(ing.purchasePrice)} / {ing.purchaseQty} {ing.purchaseUnit}</td>
                      <td className="py-3 px-3 text-[#6B6466]">
                        {formatNumber(ing.purchaseQty * (ing.conversionFactor || 1), 0)} {ing.baseUnit}
                      </td>
                      <td className="py-3 px-3 font-extrabold text-[#5E1928]">
                        {formatIDR(ing.costPerBaseUnit, true)} / {ing.baseUnit}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => {
                            setIngForm({ ...ing });
                            setIngModalOpen(true);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#FADADD]/60 text-[#5E1928] font-semibold hover:bg-[#F8C8DC]"
                        >
                          Edit Harga
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ingredient Price Change Audit Trail */}
          {data.ingredientPriceHistory.length > 0 && (
            <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA]">
              <h3 className="text-sm font-bold text-[#5E1928] mb-3">Histori Perubahan Harga Bahan Baku (Audit Trail)</h3>
              <div className="space-y-2 text-xs">
                {data.ingredientPriceHistory.slice(0, 8).map(h => (
                  <div key={h.id} className="flex flex-wrap items-center justify-between p-2.5 rounded-xl bg-[#FAF7F2]">
                    <div>
                      <span className="font-bold">{h.ingredientName}</span>
                      <span className="text-[#6B6466] ml-2">({formatDateID(h.date)}) — {h.reason}</span>
                    </div>
                    <div className="font-semibold">
                      <span className="text-[#6B6466] line-through mr-2">{formatIDR(h.oldPrice, true)}</span>
                      <span className="text-[#5E1928] font-bold">{formatIDR(h.newPrice, true)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: COST BREAKDOWN PER PRODUCT */}
      {subTab === 'breakdown' && (
        <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#5E1928]">Rincian Komponen HPP Produksi</h2>
              <p className="text-xs text-[#6B6466]">
                Memisahkan Bahan Baku Utama, Kemasan, Bahan Tambahan, dan Biaya Variabel Lain (tidak mencampur biaya sewa/gaji tetap).
              </p>
            </div>
            <select
              value={selectedProduct?.id || ''}
              onChange={e => setSelectedProdId(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-[#E5E0D8] text-xs font-bold text-[#5E1928]"
            >
              {data.products.map(p => (
                <option key={p.id} value={p.id}>{p.name} ({p.unitLabel})</option>
              ))}
            </select>
          </div>

          {selectedProduct ? (() => {
            const b = computeProductCostBreakdown(selectedProduct);
            return (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 space-y-2">
                  <div className="text-xs font-bold text-[#5E1928] uppercase mb-2">Komposisi Takaran Resep</div>
                  {(selectedProduct.recipe || []).map((line, i) => {
                    const ing = data.ingredients.find(x => x.id === line.ingredientId);
                    const cost = ing ? line.qty * ing.costPerBaseUnit : 0;
                    return (
                      <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-[#FAF7F2] text-xs">
                        <div>
                          <span className="font-bold text-[#231F20]">{ing?.name || 'Bahan Dihapus'}</span>
                          <span className="text-[#6B6466] ml-2">
                            ({line.qty} {ing?.baseUnit} × {formatIDR(ing?.costPerBaseUnit || 0, true)})
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <Badge>{line.costType === 'packaging' ? 'Packaging' : line.costType === 'additional' ? 'Tambahan' : 'Bahan Baku'}</Badge>
                          <span className="font-bold text-[#5E1928]">{formatIDR(cost, true)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#F1EFEA] space-y-3 text-xs">
                  <h4 className="font-bold text-sm text-[#5E1928]">Ringkasan Struktur HPP</h4>
                  <div className="flex justify-between"><span>Raw Material Cost:</span><strong>{formatIDR(b.rawCost, true)}</strong></div>
                  <div className="flex justify-between"><span>Packaging Cost:</span><strong>{formatIDR(b.packagingCost, true)}</strong></div>
                  <div className="flex justify-between"><span>Additional Ingredient:</span><strong>{formatIDR(b.additionalCost, true)}</strong></div>
                  <div className="flex justify-between"><span>Other Variable Cost:</span><strong>{formatIDR(b.otherVariableCost, true)}</strong></div>
                  <div className="pt-2 border-t border-[#E5E0D8] flex justify-between text-sm font-extrabold text-[#5E1928]">
                    <span>Total HPP / {selectedProduct.unitLabel}:</span>
                    <span>{formatIDR(b.totalHPP, true)}</span>
                  </div>
                  <div className="pt-2 border-t border-[#E5E0D8] space-y-1">
                    <div className="flex justify-between"><span>Harga Jual Offline:</span><strong>{formatIDR(b.offlinePrice)}</strong></div>
                    <div className="flex justify-between"><span>Food Cost %:</span><strong className="text-[#7A1F33]">{formatNumber(b.foodCostPct)}%</strong></div>
                    <div className="flex justify-between"><span>Gross Profit:</span><strong className="text-[#3D6B52]">{formatIDR(b.grossProfit)}</strong></div>
                    <div className="flex justify-between"><span>Gross Margin:</span><strong className="text-[#3D6B52]">{formatNumber(b.grossMargin)}%</strong></div>
                    <div className="flex justify-between"><span>Markup %:</span><strong>{formatNumber(b.markup)}%</strong></div>
                  </div>
                </div>
              </div>
            );
          })() : <p className="text-xs text-[#6B6466]">Pilih atau tambahkan produk terlebih dahulu.</p>}
        </div>
      )}

      {/* SUBTAB 3: PRICING STRATEGY CALCULATOR & CHANNEL COMPARISON */}
      {subTab === 'pricing' && selectedProduct && (() => {
        const b = computeProductCostBreakdown(selectedProduct);
        const baseCost = b.totalHPP + (Number(extraVarCost) || 0) + (Number(promoBudgetPerUnit) || 0);
        const marginDec = (Number(targetMargin) || 0) / 100;
        const payFeeDec = (Number(paymentFeePct) || 0) / 100;

        // Formula: Selling Price = Total Cost / (1 - Target Margin - Fee Rate)
        const denomOffline = Math.max(0.05, 1 - marginDec - payFeeDec);
        const recOfflinePrice = Math.ceil(baseCost / denomOffline / 500) * 500;

        return (
          <div className="space-y-5">
            <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#5E1928]">Kalkulator Harga Jual Berbasis Target Margin</h2>
                  <p className="text-xs text-[#6B6466]">
                    Rumus: Harga Jual = (HPP + Variabel Tambahan) / (1 - Target Margin % - Komisi Channel %).
                  </p>
                </div>
                <select
                  value={selectedProduct.id}
                  onChange={e => setSelectedProdId(e.target.value)}
                  className="px-3.5 py-2 rounded-xl border border-[#E5E0D8] text-xs font-bold text-[#5E1928]"
                >
                  {data.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#5E1928] mb-1">Target Gross Margin (%)</label>
                  <input
                    type="number" min="5" max="90" value={targetMargin}
                    onChange={e => setTargetMargin(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5E1928] mb-1">Biaya Variabel Tambahan (Rp)</label>
                  <input
                    type="number" min="0" value={extraVarCost}
                    onChange={e => setExtraVarCost(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5E1928] mb-1">Payment Fee / MDR (%)</label>
                  <input
                    type="number" step="0.1" min="0" max="20" value={paymentFeePct}
                    onChange={e => setPaymentFeePct(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5E1928] mb-1">Alokasi Promo / Unit (Rp)</label>
                  <input
                    type="number" min="0" value={promoBudgetPerUnit}
                    onChange={e => setPromoBudgetPerUnit(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                  />
                </div>
              </div>

              {/* Channel Price Comparison Table */}
              <div className="overflow-x-auto pt-2">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                      <th className="py-2.5 px-3">Channel Penjualan</th>
                      <th className="py-2.5 px-3">Komisi Channel</th>
                      <th className="py-2.5 px-3">Harga Saat Ini</th>
                      <th className="py-2.5 px-3">Rekomendasi Harga ({targetMargin}% Margin)</th>
                      <th className="py-2.5 px-3">Net Revenue</th>
                      <th className="py-2.5 px-3">Profit / Unit</th>
                      <th className="py-2.5 px-3">Net Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1EFEA]">
                    {data.settings.channels.map(ch => {
                      const curPrice = Number(selectedProduct.prices?.[ch.id]) || 0;
                      const feeRate = (Number(ch.feePercent) || 0) / 100;
                      const feeRp = Math.round(curPrice * feeRate);
                      const netRev = curPrice - feeRp;
                      const profit = netRev - b.totalHPP;
                      const netMargin = curPrice > 0 ? (profit / curPrice) * 100 : 0;

                      const denomCh = Math.max(0.05, 1 - marginDec - feeRate - payFeeDec);
                      const recChPrice = Math.ceil(baseCost / denomCh / 500) * 500;

                      return (
                        <tr key={ch.id} className="hover:bg-[#FAF7F2]">
                          <td className="py-3 px-3 font-bold text-[#231F20]">{ch.name}</td>
                          <td className="py-3 px-3">{ch.feePercent}%</td>
                          <td className="py-3 px-3 font-semibold">{formatIDR(curPrice)}</td>
                          <td className="py-3 px-3 font-extrabold text-[#5E1928]">{formatIDR(recChPrice)}</td>
                          <td className="py-3 px-3">{formatIDR(netRev)}</td>
                          <td className={`py-3 px-3 font-bold ${profit >= 0 ? 'text-[#3D6B52]' : 'text-[#A62B2B]'}`}>
                            {formatIDR(profit)}
                          </td>
                          <td className="py-3 px-3">
                            <Badge variant={netMargin >= targetMargin ? 'success' : netMargin >= 30 ? 'warning' : 'danger'}>
                              {formatNumber(netMargin)}%
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Competitor Positioning */}
              <div className="p-3.5 rounded-xl bg-[#FAF7F2] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-[#5E1928]">Perbandingan Harga Kompetitor:</span>
                  <span className="ml-2 text-[#6B6466]">
                    macha.go Offline: <strong>{formatIDR(b.offlinePrice)}</strong> vs Kompetitor: <strong>{formatIDR(selectedProduct.competitorPrice || 0)}</strong>
                  </span>
                </div>
                {selectedProduct.competitorPrice > 0 && (
                  <Badge variant={b.offlinePrice <= selectedProduct.competitorPrice ? 'success' : 'pink'}>
                    {b.offlinePrice < selectedProduct.competitorPrice
                      ? `Lebih Terjangkau (${formatIDR(selectedProduct.competitorPrice - b.offlinePrice)})`
                      : b.offlinePrice === selectedProduct.competitorPrice
                      ? 'Setara Pasar'
                      : `Premium Positioning (+${formatIDR(b.offlinePrice - selectedProduct.competitorPrice)})`}
                  </Badge>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* SUBTAB 4: PROMOTION SIMULATOR */}
      {subTab === 'promo' && selectedProduct && (() => {
        const b = computeProductCostBreakdown(selectedProduct);
        const chObj = data.settings.channels.find(c => c.id === simChannel) || data.settings.channels[0];
        const basePrice = Number(selectedProduct.prices?.[chObj.id]) || b.offlinePrice;
        const feeRate = (Number(chObj.feePercent) || 0) / 100;

        let effectiveRev = basePrice;
        let effectiveHpp = b.totalHPP;
        let unitsSoldPerPromo = 1;

        if (promoType === 'percent') {
          effectiveRev = basePrice * (1 - promoValue / 100);
        } else if (promoType === 'fixed') {
          effectiveRev = Math.max(0, basePrice - promoValue);
        } else if (promoType === 'bogo') {
          effectiveRev = basePrice;
          effectiveHpp = b.totalHPP * 2;
          unitsSoldPerPromo = 2;
        } else if (promoType === 'bundle') {
          effectiveRev = (basePrice * 2) * (1 - promoValue / 100);
          effectiveHpp = b.totalHPP * 2;
          unitsSoldPerPromo = 2;
        }

        const platformFee = Math.round(effectiveRev * feeRate);
        const netAfterFeeAndSubsidy = effectiveRev - platformFee + (Number(platformSubsidy) || 0);
        const promoProfit = netAfterFeeAndSubsidy - effectiveHpp;
        const promoMargin = netAfterFeeAndSubsidy > 0 ? (promoProfit / netAfterFeeAndSubsidy) * 100 : -100;

        return (
          <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-5">
            <div>
              <h2 className="text-base font-bold text-[#5E1928]">Simulator Dampak Promo & Diskon</h2>
              <p className="text-xs text-[#6B6466]">
                Uji skema diskon sebelum diluncurkan agar tidak terjadi "bakar uang" atau rugi per transaksi.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Produk</label>
                <select
                  value={selectedProduct.id}
                  onChange={e => setSelectedProdId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
                >
                  {data.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Channel</label>
                <select
                  value={simChannel}
                  onChange={e => setSimChannel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
                >
                  {data.settings.channels.map(c => <option key={c.id} value={c.id}>{c.name} ({c.feePercent}%)</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Jenis Promo</label>
                <select
                  value={promoType}
                  onChange={e => setPromoType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
                >
                  <option value="percent">Diskon Persentase (%)</option>
                  <option value="fixed">Potongan Nominal (Rp)</option>
                  <option value="bogo">Buy 1 Get 1 Free</option>
                  <option value="bundle">Bundling 2 Cup (Diskon %)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">
                  {promoType === 'fixed' ? 'Potongan (Rp)' : promoType === 'bogo' ? 'Qty Gratis (1)' : 'Nilai Diskon (%)'}
                </label>
                <input
                  type="number" min="0"
                  disabled={promoType === 'bogo'}
                  value={promoType === 'bogo' ? 1 : promoValue}
                  onChange={e => setPromoValue(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Subsidi Platform (Rp)</label>
                <input
                  type="number" min="0" value={platformSubsidy}
                  onChange={e => setPlatformSubsidy(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
                />
              </div>
            </div>

            {promoProfit < 0 && (
              <div className="p-4 rounded-xl bg-[#FDE8E8] border border-[#A62B2B] text-[#9B1C1C] flex items-center gap-3 text-xs font-bold">
                <ShieldAlert className="w-6 h-6 shrink-0" />
                <div>
                  PERINGATAN KERUGIAN: Skema promo ini membuat macha.go RUGI {formatIDR(Math.abs(promoProfit))} setiap paket transaksi! Kurangi diskon atau naikkan harga dasar channel.
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-2xl bg-[#FAF7F2] border border-[#F1EFEA] text-xs">
              <div>
                <span className="text-[#6B6466] block">Harga Bayar Customer</span>
                <span className="text-base font-extrabold text-[#231F20]">{formatIDR(effectiveRev)}</span>
              </div>
              <div>
                <span className="text-[#6B6466] block">HPP Total ({unitsSoldPerPromo} unit)</span>
                <span className="text-base font-bold text-[#231F20]">{formatIDR(effectiveHpp)}</span>
              </div>
              <div>
                <span className="text-[#6B6466] block">Potongan Komisi Channel</span>
                <span className="text-base font-bold text-[#7A1F33]">-{formatIDR(platformFee)}</span>
              </div>
              <div>
                <span className="text-[#6B6466] block">Net Profit Per Paket</span>
                <span className={`text-base font-extrabold ${promoProfit >= 0 ? 'text-[#3D6B52]' : 'text-[#A62B2B]'}`}>
                  {formatIDR(promoProfit)} ({formatNumber(promoMargin)}%)
                </span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Ingredient Edit Modal */}
      <Modal
        isOpen={ingModalOpen}
        onClose={() => setIngModalOpen(false)}
        title={ingForm.id ? 'Edit Harga & Detail Bahan Baku' : 'Tambah Bahan Baku Baru'}
        subtitle="Konversi satuan (kg→gram, liter→ml) dihitung otomatis."
      >
        <form onSubmit={handleSaveIngredient} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Nama Bahan Baku *</label>
              <input
                required type="text" value={ingForm.name}
                onChange={e => setIngForm({ ...ingForm, name: e.target.value })}
                placeholder="Contoh: Premium Matcha Powder"
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Kategori</label>
              <select
                value={ingForm.category}
                onChange={e => setIngForm({ ...ingForm, category: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
              >
                <option value="Bahan Baku Utama">Bahan Baku Utama</option>
                <option value="Dairy / Susu">Dairy / Susu</option>
                <option value="Bahan Tambahan">Bahan Tambahan</option>
                <option value="Packaging">Packaging</option>
                <option value="Lainnya">Lainnya</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Harga Pembelian (Rp) *</label>
              <input
                required type="number" min="0" value={ingForm.purchasePrice}
                onChange={e => setIngForm({ ...ingForm, purchasePrice: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm font-bold"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Qty Beli *</label>
                <input
                  required type="number" step="any" min="0.01" value={ingForm.purchaseQty}
                  onChange={e => setIngForm({ ...ingForm, purchaseQty: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Satuan Beli</label>
                <select
                  value={ingForm.purchaseUnit}
                  onChange={e => setIngForm({ ...ingForm, purchaseUnit: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
                >
                  {Object.entries(UNIT_CONVERSIONS).map(([k, v]) => (
                    <option key={k} value={k}>{k} ({v.base})</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Stok Saat Ini (Satuan Dasar)</label>
              <input
                type="number" step="any" value={ingForm.currentStock}
                onChange={e => setIngForm({ ...ingForm, currentStock: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Minimum Stok Alert</label>
              <input
                type="number" step="any" value={ingForm.minStock}
                onChange={e => setIngForm({ ...ingForm, minStock: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-[#F1EFEA]">
            <button type="button" onClick={() => setIngModalOpen(false)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Batal</button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-[#5E1928] text-white text-xs font-bold">Simpan Bahan Baku</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ============================================================================
// MODULE 4: INVENTORY MANAGEMENT & STOCK OPNAME
// ============================================================================
function InventoryModule({ data, globalSearch, inventoryAlerts, persistState, showToast }) {
  const [subTab, setSubTab] = useState('list'); // 'list' | 'movements' | 'opname'
  const [opnameForm, setOpnameForm] = useState({
    ingredientId: data.ingredients[0]?.id || '',
    physicalStock: 0,
    reason: 'Stock Opname Rutin Mingguan'
  });
  const [wasteForm, setWasteForm] = useState({
    ingredientId: data.ingredients[0]?.id || '',
    qty: 0,
    type: 'Waste / Spoilage',
    reason: ''
  });

  const totalStockValue = data.ingredients.reduce(
    (s, i) => s + Math.max(0, Number(i.currentStock) || 0) * (Number(i.costPerBaseUnit) || 0),
    0
  );

  const handlePostOpname = (e) => {
    e.preventDefault();
    const ing = data.ingredients.find(i => i.id === opnameForm.ingredientId);
    if (!ing) return;
    const phys = Number(opnameForm.physicalStock) || 0;
    const diff = phys - (Number(ing.currentStock) || 0);
    if (diff === 0) {
      showToast('Stok fisik sama dengan stok sistem. Tidak ada selisih.');
      return;
    }
    const diffValue = diff * ing.costPerBaseUnit;
    const move = {
      id: generateId('STK'),
      date: getJakartaTodayISO(),
      ingredientId: ing.id,
      ingredientName: ing.name,
      type: 'Stock Opname',
      qtyChange: Number(diff.toFixed(4)),
      unit: ing.baseUnit,
      reason: `${opnameForm.reason} (Selisih nilai: ${formatIDR(diffValue)})`,
      refId: 'OPNAME'
    };

    persistState(prev => ({
      ...prev,
      ingredients: prev.ingredients.map(i => i.id === ing.id ? { ...i, currentStock: phys } : i),
      stockMovements: [move, ...prev.stockMovements]
    }));

    showToast(`Stock Opname ${ing.name} dicatat (Selisih: ${diff > 0 ? '+' : ''}${formatNumber(diff)} ${ing.baseUnit}).`);
  };

  const handlePostWasteOrAdjust = (e) => {
    e.preventDefault();
    const ing = data.ingredients.find(i => i.id === wasteForm.ingredientId);
    if (!ing || !wasteForm.qty) return;
    const qtyDelta = wasteForm.type === 'Waste / Spoilage' ? -Math.abs(Number(wasteForm.qty)) : Number(wasteForm.qty);

    const move = {
      id: generateId('STK'),
      date: getJakartaTodayISO(),
      ingredientId: ing.id,
      ingredientName: ing.name,
      type: wasteForm.type,
      qtyChange: qtyDelta,
      unit: ing.baseUnit,
      reason: wasteForm.reason || wasteForm.type,
      refId: 'ADJ'
    };

    persistState(prev => ({
      ...prev,
      ingredients: prev.ingredients.map(i => i.id === ing.id ? { ...i, currentStock: Number(((Number(i.currentStock) || 0) + qtyDelta).toFixed(4)) } : i),
      stockMovements: [move, ...prev.stockMovements]
    }));

    setWasteForm({ ...wasteForm, qty: 0, reason: '' });
    showToast(`Pergerakan stok (${wasteForm.type}) berhasil dicatat.`);
  };

  const filteredIngs = data.ingredients.filter(i =>
    !globalSearch || i.name.toLowerCase().includes(globalSearch.toLowerCase()) || i.category.toLowerCase().includes(globalSearch.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#5E1928]">Persediaan Bahan Baku (Inventory)</h1>
          <p className="text-sm text-[#6B6466]">
            Nilai Aset Persediaan Saat Ini: <strong className="text-[#5E1928]">{formatIDR(totalStockValue)}</strong> • Terpotong otomatis saat penjualan terjadi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'list', label: 'Daftar Stok Bahan' },
            { id: 'movements', label: 'Kartu Stok / Mutasi' },
            { id: 'opname', label: 'Stock Opname & Waste' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                subTab === t.id ? 'bg-[#5E1928] text-white' : 'bg-white text-[#5E1928] border border-[#E5E0D8]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Stock Alert Strip */}
      {inventoryAlerts.length > 0 && (
        <div className="p-4 rounded-2xl bg-[#FEF3DC] border border-[#B87A14]/30 flex flex-wrap items-center gap-3 text-xs text-[#8F5C0A]">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <div className="font-bold">Perhatian Stok ({inventoryAlerts.length}):</div>
          <div className="flex flex-wrap gap-2">
            {inventoryAlerts.map((a, i) => (
              <span key={i} className="px-2.5 py-1 rounded-lg bg-white/80 font-medium">{a.title}: {a.msg}</span>
            ))}
          </div>
        </div>
      )}

      {subTab === 'list' && (
        <div className="bg-white rounded-2xl border border-[#F1EFEA] overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                  <th className="py-3 px-4">Bahan Baku</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Stok Aktual</th>
                  <th className="py-3 px-4">Min. Stok</th>
                  <th className="py-3 px-4">Avg Cost</th>
                  <th className="py-3 px-4">Nilai Persediaan</th>
                  <th className="py-3 px-4">Kadaluarsa</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EFEA]">
                {filteredIngs.map(ing => {
                  const val = Math.max(0, ing.currentStock) * ing.costPerBaseUnit;
                  const isNeg = ing.currentStock < 0;
                  const isOut = ing.currentStock === 0;
                  const isLow = ing.currentStock > 0 && ing.currentStock <= ing.minStock;
                  return (
                    <tr key={ing.id} className="hover:bg-[#FAF7F2]">
                      <td className="py-3 px-4 font-bold text-[#231F20]">{ing.name}</td>
                      <td className="py-3 px-4">{ing.category}</td>
                      <td className="py-3 px-4 font-extrabold text-[#5E1928]">
                        {formatNumber(ing.currentStock)} {ing.baseUnit}
                      </td>
                      <td className="py-3 px-4 text-[#6B6466]">{formatNumber(ing.minStock)} {ing.baseUnit}</td>
                      <td className="py-3 px-4">{formatIDR(ing.costPerBaseUnit, true)}/{ing.baseUnit}</td>
                      <td className="py-3 px-4 font-bold">{formatIDR(val)}</td>
                      <td className="py-3 px-4 text-[#6B6466]">{ing.expiryDate ? formatDateID(ing.expiryDate) : '-'}</td>
                      <td className="py-3 px-4">
                        {isNeg ? <Badge variant="danger">Stok Negatif</Badge>
                          : isOut ? <Badge variant="danger">Habis</Badge>
                          : isLow ? <Badge variant="warning">Stok Menipis</Badge>
                          : <Badge variant="success">Aman</Badge>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'movements' && (
        <div className="bg-white rounded-2xl border border-[#F1EFEA] overflow-hidden shadow-xs">
          <div className="p-4 border-b border-[#F1EFEA] text-xs font-bold text-[#5E1928]">
            Log Pergerakan Stok (Purchase In, Sales Usage, Opname, Waste)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Bahan Baku</th>
                  <th className="py-3 px-4">Tipe Mutasi</th>
                  <th className="py-3 px-4">Perubahan Qty</th>
                  <th className="py-3 px-4">Keterangan & Referensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EFEA]">
                {data.stockMovements.map(m => (
                  <tr key={m.id} className="hover:bg-[#FAF7F2]">
                    <td className="py-3 px-4">{formatDateID(m.date)}</td>
                    <td className="py-3 px-4 font-bold">{m.ingredientName}</td>
                    <td className="py-3 px-4"><Badge variant={m.qtyChange >= 0 ? 'success' : 'pink'}>{m.type}</Badge></td>
                    <td className={`py-3 px-4 font-extrabold ${m.qtyChange >= 0 ? 'text-[#3D6B52]' : 'text-[#A62B2B]'}`}>
                      {m.qtyChange > 0 ? '+' : ''}{formatNumber(m.qtyChange)} {m.unit}
                    </td>
                    <td className="py-3 px-4 text-[#6B6466]">{m.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'opname' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Stock Opname Form */}
          <form onSubmit={handlePostOpname} className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
            <h3 className="text-base font-bold text-[#5E1928]">Stock Opname Fisik</h3>
            <p className="text-xs text-[#6B6466]">Bandingkan stok fisik hasil hitung aktual di bar/gudang dengan catatan sistem.</p>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Pilih Bahan Baku</label>
              <select
                value={opnameForm.ingredientId}
                onChange={e => {
                  const found = data.ingredients.find(i => i.id === e.target.value);
                  setOpnameForm({ ...opnameForm, ingredientId: e.target.value, physicalStock: found?.currentStock || 0 });
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
              >
                {data.ingredients.map(i => (
                  <option key={i.id} value={i.id}>{i.name} (Sistem: {formatNumber(i.currentStock)} {i.baseUnit})</option>
                ))}
              </select>
            </div>
            {(() => {
              const ing = data.ingredients.find(i => i.id === opnameForm.ingredientId);
              const diff = ing ? (Number(opnameForm.physicalStock) - ing.currentStock) : 0;
              return ing ? (
                <div className="p-3 rounded-xl bg-[#FAF7F2] text-xs flex justify-between">
                  <span>Stok Sistem: <strong>{formatNumber(ing.currentStock)} {ing.baseUnit}</strong></span>
                  <span>Selisih: <strong className={diff < 0 ? 'text-[#A62B2B]' : 'text-[#3D6B52]'}>{diff > 0 ? '+' : ''}{formatNumber(diff)} {ing.baseUnit} ({formatIDR(diff * ing.costPerBaseUnit)})</strong></span>
                </div>
              ) : null;
            })()}
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Stok Fisik Hasil Hitung</label>
              <input
                type="number" step="any" required
                value={opnameForm.physicalStock}
                onChange={e => setOpnameForm({ ...opnameForm, physicalStock: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Alasan Penyesuaian</label>
              <input
                type="text" value={opnameForm.reason}
                onChange={e => setOpnameForm({ ...opnameForm, reason: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5E1928] text-white text-xs font-bold">
              Simpan Hasil Stock Opname
            </button>
          </form>

          {/* Waste / Spoilage Form */}
          <form onSubmit={handlePostWasteOrAdjust} className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
            <h3 className="text-base font-bold text-[#5E1928]">Catat Waste / Spoilage / Penyesuaian</h3>
            <p className="text-xs text-[#6B6466]">Catat bahan tumpah, susu basi, atau tester R&D agar stok tetap akurat.</p>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Jenis Pencatatan</label>
              <select
                value={wasteForm.type}
                onChange={e => setWasteForm({ ...wasteForm, type: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
              >
                <option value="Waste / Spoilage">Waste / Spoilage (Bahan Rusak/Terbuang)</option>
                <option value="Stock Adjustment">Penyesuaian Stok Manual (+/-)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Bahan Baku</label>
              <select
                value={wasteForm.ingredientId}
                onChange={e => setWasteForm({ ...wasteForm, ingredientId: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
              >
                {data.ingredients.map(i => (
                  <option key={i.id} value={i.id}>{i.name} ({i.baseUnit})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Kuantitas (Satuan Dasar)</label>
              <input
                type="number" step="any" required
                value={wasteForm.qty}
                onChange={e => setWasteForm({ ...wasteForm, qty: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Keterangan / Alasan</label>
              <input
                type="text" required placeholder="Contoh: Susu expired / Kalibrasi matcha baru"
                value={wasteForm.reason}
                onChange={e => setWasteForm({ ...wasteForm, reason: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#7A1F33] text-white text-xs font-bold">
              Catat Pergerakan Stok
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MODULE 5: PURCHASING & SUPPLIER MANAGEMENT
// ============================================================================
function PurchasingModule({ data, filteredPurchases, globalSearch, onRecordPurchase, persistState, showToast }) {
  const [subTab, setSubTab] = useState('purchases'); // 'purchases' | 'suppliers' | 'payables'
  const [purForm, setPurForm] = useState({
    date: getJakartaTodayISO(),
    supplierId: data.suppliers[0]?.id || '',
    ingredientId: data.ingredients[0]?.id || '',
    qty: 1,
    unit: 'kg',
    purchasePrice: 0,
    discount: 0,
    shippingCost: 0,
    additionalCost: 0,
    paymentStatus: 'Paid',
    paidAmount: 0,
    paymentMethod: 'transfer',
    dueDate: getJakartaTodayISO(),
    notes: ''
  });

  const [supForm, setSupForm] = useState({ name: '', contact: '', category: 'Matcha Powder', notes: '' });

  const totalPurchasePreview = Math.max(
    0,
    (Number(purForm.purchasePrice) || 0) - (Number(purForm.discount) || 0) + (Number(purForm.shippingCost) || 0) + (Number(purForm.additionalCost) || 0)
  );

  const handleCreatePurchase = (e) => {
    e.preventDefault();
    if (!purForm.ingredientId || purForm.qty <= 0) return;
    onRecordPurchase(purForm);
    setPurForm({ ...purForm, qty: 1, purchasePrice: 0, discount: 0, shippingCost: 0, additionalCost: 0, notes: '' });
  };

  const handleAddSupplier = (e) => {
    e.preventDefault();
    if (!supForm.name.trim()) return;
    const newSup = { id: generateId('SUP'), ...supForm };
    persistState(prev => ({ ...prev, suppliers: [newSup, ...prev.suppliers] }));
    setSupForm({ name: '', contact: '', category: 'Matcha Powder', notes: '' });
    showToast(`Supplier "${newSup.name}" ditambahkan.`);
  };

  const handleSettlePayable = (purId) => {
    const target = data.purchases.find(p => p.id === purId);
    if (!target) return;
    const remaining = target.totalPurchase - (target.paidAmount || 0);
    if (remaining <= 0) return;

    const jrn = {
      id: generateId('JRN'),
      date: getJakartaTodayISO(),
      refType: 'PayablePayment',
      refId: purId,
      description: `Pelunasan Utang Supplier ${target.supplierName} (${purId})`,
      lines: [
        { accountCode: '2101', accountName: 'Utang Usaha / Supplier', debit: remaining, credit: 0 },
        { accountCode: '1102', accountName: 'Rekening Bank (BCA/Mandiri)', debit: 0, credit: remaining }
      ]
    };

    persistState(prev => ({
      ...prev,
      purchases: prev.purchases.map(p => p.id === purId ? { ...p, paymentStatus: 'Paid', paidAmount: p.totalPurchase } : p),
      journalEntries: [jrn, ...prev.journalEntries]
    }));
    showToast(`Utang pembelian ${purId} sebesar ${formatIDR(remaining)} lunas!`);
  };

  const unpaidPurchases = data.purchases.filter(p => p.paymentStatus !== 'Paid' && (p.totalPurchase - (p.paidAmount || 0)) > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#5E1928]">Pembelian Bahan & Supplier</h1>
          <p className="text-sm text-[#6B6466]">
            Pembelian bahan masuk ke <strong>Aset Persediaan</strong> (bukan langsung HPP) dan memperbarui harga rata-rata bahan.
          </p>
        </div>
        <div className="flex gap-2">
          {[
            { id: 'purchases', label: 'Catat & Riwayat Pembelian' },
            { id: 'payables', label: `Utang Supplier (${unpaidPurchases.length})` },
            { id: 'suppliers', label: 'Direktori Supplier' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                subTab === t.id ? 'bg-[#5E1928] text-white' : 'bg-white text-[#5E1928] border border-[#E5E0D8]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'purchases' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Purchase Entry Form */}
          <form onSubmit={handleCreatePurchase} className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-3.5">
            <h3 className="text-base font-bold text-[#5E1928]">Input Pembelian Bahan Baku</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Tanggal</label>
                <input
                  type="date" required value={purForm.date}
                  onChange={e => setPurForm({ ...purForm, date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Supplier</label>
                <select
                  value={purForm.supplierId}
                  onChange={e => setPurForm({ ...purForm, supplierId: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
                >
                  <option value="">-- Supplier Umum --</option>
                  {data.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Bahan Baku *</label>
              <select
                required value={purForm.ingredientId}
                onChange={e => {
                  const ing = data.ingredients.find(i => i.id === e.target.value);
                  setPurForm({ ...purForm, ingredientId: e.target.value, unit: ing?.purchaseUnit || 'gram' });
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
              >
                {data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Kuantitas *</label>
                <input
                  type="number" step="any" min="0.01" required value={purForm.qty}
                  onChange={e => setPurForm({ ...purForm, qty: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Satuan</label>
                <select
                  value={purForm.unit}
                  onChange={e => setPurForm({ ...purForm, unit: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
                >
                  {Object.keys(UNIT_CONVERSIONS).map(u => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Harga Barang (Rp) *</label>
                <input
                  type="number" min="0" required value={purForm.purchasePrice}
                  onChange={e => setPurForm({ ...purForm, purchasePrice: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Ongkir & Biaya Lain (Rp)</label>
                <input
                  type="number" min="0" value={purForm.shippingCost}
                  onChange={e => setPurForm({ ...purForm, shippingCost: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Status Pembayaran</label>
                <select
                  value={purForm.paymentStatus}
                  onChange={e => setPurForm({ ...purForm, paymentStatus: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
                >
                  <option value="Paid">Lunas (Paid)</option>
                  <option value="Unpaid">Utang / Tempo (Unpaid)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Metode Bayar</label>
                <select
                  value={purForm.paymentMethod}
                  onChange={e => setPurForm({ ...purForm, paymentMethod: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
                >
                  <option value="transfer">Transfer Bank</option>
                  <option value="cash">Kas Tunai</option>
                  <option value="ewallet">E-Wallet</option>
                </select>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#FAF7F2] flex justify-between items-center text-xs">
              <span className="font-semibold text-[#6B6466]">Total Pembelian:</span>
              <span className="text-base font-extrabold text-[#5E1928]">{formatIDR(totalPurchasePreview)}</span>
            </div>

            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5E1928] text-white text-xs font-bold">
              Simpan Pembelian & Tambah Stok
            </button>
          </form>

          {/* Purchase History Table */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-[#F1EFEA] overflow-hidden shadow-xs">
            <div className="p-4 border-b border-[#F1EFEA] font-bold text-sm text-[#5E1928]">
              Riwayat Pembelian Bahan Baku
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF7F2] border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Bahan & Supplier</th>
                    <th className="py-3 px-4">Qty</th>
                    <th className="py-3 px-4">Total Beli</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1EFEA]">
                  {data.purchases
                    .filter(p => !globalSearch || p.ingredientName.toLowerCase().includes(globalSearch.toLowerCase()) || p.supplierName.toLowerCase().includes(globalSearch.toLowerCase()))
                    .map(p => (
                    <tr key={p.id} className="hover:bg-[#FAF7F2]">
                      <td className="py-3 px-4">{formatDateID(p.date)}</td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#231F20]">{p.ingredientName}</div>
                        <div className="text-[#6B6466]">{p.supplierName}</div>
                      </td>
                      <td className="py-3 px-4">{p.qty} {p.unit}</td>
                      <td className="py-3 px-4 font-bold text-[#5E1928]">{formatIDR(p.totalPurchase)}</td>
                      <td className="py-3 px-4">
                        <Badge variant={p.paymentStatus === 'Paid' ? 'success' : 'warning'}>
                          {p.paymentStatus === 'Paid' ? 'Lunas' : 'Utang Tempo'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'payables' && (
        <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
          <h3 className="text-base font-bold text-[#5E1928]">Daftar Utang Supplier (Accounts Payable)</h3>
          {unpaidPurchases.length === 0 ? (
            <p className="text-xs text-[#6B6466]">Tidak ada utang supplier yang belum lunas.</p>
          ) : (
            <div className="space-y-3">
              {unpaidPurchases.map(p => (
                <div key={p.id} className="p-4 rounded-xl bg-[#FAF7F2] border border-[#F1EFEA] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-sm text-[#231F20]">{p.supplierName} — {p.ingredientName}</div>
                    <div className="text-[#6B6466]">Tgl Beli: {formatDateID(p.date)} • Jatuh Tempo: {formatDateID(p.dueDate)}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-base font-extrabold text-[#A62B2B]">{formatIDR(p.totalPurchase - (p.paidAmount || 0))}</span>
                    <button
                      onClick={() => handleSettlePayable(p.id)}
                      className="px-3.5 py-2 rounded-xl bg-[#3D6B52] text-white font-bold"
                    >
                      Tandai Lunas
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleAddSupplier} className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-3">
            <h3 className="text-base font-bold text-[#5E1928]">Tambah Supplier Baru</h3>
            <input
              required placeholder="Nama Supplier *" value={supForm.name}
              onChange={e => setSupForm({ ...supForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
            />
            <input
              placeholder="No. WhatsApp / Kontak" value={supForm.contact}
              onChange={e => setSupForm({ ...supForm, contact: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
            />
            <input
              placeholder="Kategori (Matcha / Susu / Kemasan)" value={supForm.category}
              onChange={e => setSupForm({ ...supForm, category: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
            />
            <textarea
              placeholder="Catatan supplier..." value={supForm.notes}
              onChange={e => setSupForm({ ...supForm, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5E1928] text-white text-xs font-bold">
              Simpan Supplier
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {data.suppliers.map(s => (
              <div key={s.id} className="bg-white p-4 rounded-2xl border border-[#F1EFEA] space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <Badge variant="pink">{s.category}</Badge>
                  <span className="text-[#6B6466]">{s.contact}</span>
                </div>
                <h4 className="text-sm font-bold text-[#231F20]">{s.name}</h4>
                <p className="text-[#6B6466]">{s.notes}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MODULE 6: SALES MANAGEMENT & ANALYTICS
// ============================================================================
function SalesModule({ data, filteredSales, globalSearch, dateRange, computeProductCostBreakdown, onRecordSale, onVoidSale, showToast }) {
  const activeProducts = data.products.filter(p => p.status === 'Active');
  const [saleForm, setSaleForm] = useState({
    date: getJakartaTodayISO(),
    time: getJakartaNowTime(),
    productId: activeProducts[0]?.id || '',
    qty: 1,
    channel: 'offline',
    price: activeProducts[0]?.prices?.offline || 0,
    discount: 0,
    paymentMethod: 'qris',
    feeRate: 0,
    notes: ''
  });

  const [voidModalSale, setVoidModalSale] = useState(null);
  const [voidReason, setVoidReason] = useState('');

  const selectedProd = data.products.find(p => p.id === saleForm.productId);
  const selectedProdCost = selectedProd ? computeProductCostBreakdown(selectedProd) : null;

  const handleProductOrChannelChange = (prodId, channelId) => {
    const prod = data.products.find(p => p.id === prodId);
    const ch = data.settings.channels.find(c => c.id === channelId);
    setSaleForm(prev => ({
      ...prev,
      productId: prodId,
      channel: channelId,
      price: prod?.prices?.[channelId] ?? prod?.prices?.offline ?? 0,
      feeRate: ch?.feePercent ?? 0,
      paymentMethod: channelId === 'grabfood' || channelId === 'gofood' || channelId === 'shopeefood' ? 'ewallet' : prev.paymentMethod
    }));
  };

  const handleSubmitSale = (e) => {
    e.preventDefault();
    if (!saleForm.productId || saleForm.qty <= 0) return;
    onRecordSale(saleForm);
    setSaleForm(prev => ({ ...prev, qty: 1, discount: 0, notes: '' }));
  };

  // Sales Analytics
  const analytics = useMemo(() => {
    const byProd = {};
    filteredSales.forEach(s => {
      if (!byProd[s.productName]) byProd[s.productName] = { units: 0, rev: 0, profit: 0 };
      byProd[s.productName].units += s.qty;
      byProd[s.productName].rev += s.netRevenue;
      byProd[s.productName].profit += s.grossProfit;
    });
    const arr = Object.entries(byProd);
    const bestSeller = [...arr].sort((a, b) => b[1].units - a[1].units)[0];
    const highestProfit = [...arr].sort((a, b) => b[1].profit - a[1].profit)[0];
    return { bestSeller, highestProfit };
  }, [filteredSales]);

  const displaySales = data.sales.filter(s => {
    const q = globalSearch.toLowerCase();
    return !q || s.productName.toLowerCase().includes(q) || s.channel.toLowerCase().includes(q) || s.id.toLowerCase().includes(q);
  });

  const isSellingBelowHpp = selectedProdCost && saleForm.price < selectedProdCost.totalHPP;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#5E1928]">Transaksi Penjualan (Sales)</h1>
          <p className="text-sm text-[#6B6466]">
            Setiap transaksi otomatis memotong stok bahan baku sesuai resep dan mencatat jurnal pendapatan + HPP.
          </p>
        </div>
        {analytics.bestSeller && (
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="pink">Terlaris: {analytics.bestSeller[0]} ({analytics.bestSeller[1].units})</Badge>
            {analytics.highestProfit && (
              <Badge variant="success">Profit Tertinggi: {analytics.highestProfit[0]} ({formatIDR(analytics.highestProfit[1].profit)})</Badge>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Add Sale Form */}
        <form onSubmit={handleSubmitSale} className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-3.5 h-fit">
          <h3 className="text-base font-bold text-[#5E1928]">Catat Penjualan Baru</h3>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Tanggal</label>
              <input
                type="date" required value={saleForm.date}
                onChange={e => setSaleForm({ ...saleForm, date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Channel Penjualan</label>
              <select
                value={saleForm.channel}
                onChange={e => handleProductOrChannelChange(saleForm.productId, e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
              >
                {data.settings.channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#5E1928] mb-1">Produk / Menu *</label>
            <select
              required value={saleForm.productId}
              onChange={e => handleProductOrChannelChange(e.target.value, saleForm.channel)}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-bold"
            >
              {activeProducts.map(p => (
                <option key={p.id} value={p.id}>{p.name} (per {p.unitLabel})</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">
                Qty ({selectedProd?.unitLabel || 'Unit'}) *
              </label>
              <input
                type="number" step="any" min="0.1" required value={saleForm.qty}
                onChange={e => setSaleForm({ ...saleForm, qty: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Harga Satuan (Rp)</label>
              <input
                type="number" min="0" required value={saleForm.price}
                onChange={e => setSaleForm({ ...saleForm, price: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm font-bold"
              />
            </div>
          </div>

          {isSellingBelowHpp && (
            <div className="p-2.5 rounded-xl bg-[#FDE8E8] text-[#9B1C1C] text-[11px] font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Harga jual di bawah HPP ({formatIDR(selectedProdCost.totalHPP)})!
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Diskon Total (Rp)</label>
              <input
                type="number" min="0" value={saleForm.discount}
                onChange={e => setSaleForm({ ...saleForm, discount: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Komisi Channel (%)</label>
              <input
                type="number" step="0.1" min="0" max="50" value={saleForm.feeRate}
                onChange={e => setSaleForm({ ...saleForm, feeRate: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#5E1928] mb-1">Metode Pembayaran</label>
            <select
              value={saleForm.paymentMethod}
              onChange={e => setSaleForm({ ...saleForm, paymentMethod: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-semibold"
            >
              {data.settings.paymentMethods.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>

          <input
            type="text" placeholder="Catatan order (opsional)..." value={saleForm.notes}
            onChange={e => setSaleForm({ ...saleForm, notes: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
          />

          <div className="p-3 rounded-xl bg-[#FAF7F2] text-xs space-y-1">
            <div className="flex justify-between">
              <span>Net Revenue:</span>
              <strong className="text-[#5E1928]">{formatIDR(Math.max(0, saleForm.qty * saleForm.price - saleForm.discount))}</strong>
            </div>
            {selectedProdCost && (
              <div className="flex justify-between text-[#6B6466]">
                <span>Estimasi HPP Resep:</span>
                <span>{formatIDR(selectedProdCost.totalHPP * saleForm.qty)}</span>
              </div>
            )}
          </div>

          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5E1928] text-white text-xs font-bold hover:bg-[#4A121E]">
            Simpan Transaksi Penjualan
          </button>
        </form>

        {/* Sales History Ledger */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#F1EFEA] overflow-hidden shadow-xs">
          <div className="p-4 border-b border-[#F1EFEA] flex items-center justify-between">
            <h3 className="font-bold text-sm text-[#5E1928]">Riwayat Transaksi Penjualan ({displaySales.length})</h3>
            <span className="text-xs text-[#6B6466]">Audit trail aktif: pembatalan tercatat sebagai Void</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                  <th className="py-3 px-3">Tanggal</th>
                  <th className="py-3 px-3">Produk & Channel</th>
                  <th className="py-3 px-3">Qty</th>
                  <th className="py-3 px-3">Net Revenue</th>
                  <th className="py-3 px-3">HPP</th>
                  <th className="py-3 px-3">Profit Bersih</th>
                  <th className="py-3 px-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EFEA]">
                {displaySales.map(s => (
                  <tr key={s.id} className={s.status === 'Voided' ? 'opacity-50 bg-[#FDE8E8]/20' : 'hover:bg-[#FAF7F2]'}>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-semibold">{formatDateID(s.date)}</div>
                      <div className="text-[10px] text-[#6B6466]">{s.id}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-[#231F20]">{s.productName}</div>
                      <div className="text-[11px] text-[#6B6466] capitalize">{s.channel} • {s.paymentMethod}</div>
                    </td>
                    <td className="py-3 px-3 font-semibold">{s.qty} {s.unitLabel}</td>
                    <td className="py-3 px-3 font-bold text-[#5E1928]">{formatIDR(s.netRevenue)}</td>
                    <td className="py-3 px-3 text-[#6B6466]">{formatIDR(s.totalHpp)}</td>
                    <td className="py-3 px-3 font-bold text-[#3D6B52]">
                      {formatIDR(s.netRevenue - s.totalHpp - s.platformFee)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {s.status === 'Voided' ? (
                        <Badge variant="danger">Voided</Badge>
                      ) : (
                        <button
                          onClick={() => { setVoidModalSale(s); setVoidReason(''); }}
                          className="px-2 py-1 rounded-lg border border-[#E5E0D8] text-[11px] text-[#A62B2B] hover:bg-[#FDE8E8]"
                        >
                          Void
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Void Confirmation Modal */}
      <Modal
        isOpen={!!voidModalSale}
        onClose={() => setVoidModalSale(null)}
        title={`Batalkan / Void Transaksi ${voidModalSale?.id}`}
        subtitle="Transaksi tidak dihapus permanen demi audit trail. Stok bahan baku akan dikembalikan otomatis."
      >
        <div className="space-y-4">
          <label className="block text-xs font-bold text-[#5E1928]">Alasan Pembatalan Wajib Diisi *</label>
          <input
            type="text" required value={voidReason}
            onChange={e => setVoidReason(e.target.value)}
            placeholder="Contoh: Salah input jumlah cup / Order dibatalkan customer"
            className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm"
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setVoidModalSale(null)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Tutup</button>
            <button
              onClick={() => {
                if (!voidReason.trim()) {
                  showToast('Isi alasan pembatalan terlebih dahulu.', 'warning');
                  return;
                }
                onVoidSale(voidModalSale.id, voidReason);
                setVoidModalSale(null);
              }}
              className="px-4 py-2 rounded-xl bg-[#A62B2B] text-white text-xs font-bold"
            >
              Konfirmasi Void & Kembalikan Stok
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ============================================================================
// MODULE 7: EXPENSE MANAGEMENT
// ============================================================================
function ExpensesModule({ data, filteredExpenses, globalSearch, dateRange, onRecordExpense }) {
  const [expForm, setExpForm] = useState({
    date: getJakartaTodayISO(),
    txType: 'Operating Expense', // Operating Expense | Asset Purchase | Owner Withdrawal | Debt Payment
    expenseGroup: 'Variable Expenses',
    category: 'Electricity',
    description: '',
    amount: 0,
    paymentMethod: 'transfer',
    notes: ''
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!expForm.description.trim() || expForm.amount <= 0) return;
    onRecordExpense(expForm);
    setExpForm({ ...expForm, description: '', amount: 0, notes: '' });
  };

  const displayExpenses = data.expenses.filter(e =>
    !globalSearch || e.description.toLowerCase().includes(globalSearch.toLowerCase()) || e.category.toLowerCase().includes(globalSearch.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#5E1928]">Pengeluaran & Arus Keluar (Expenses)</h1>
        <p className="text-sm text-[#6B6466]">
          Memisahkan secara tegas antara <strong>Biaya Operasional</strong>, <strong>Pembelian Aset/Equipment</strong>, dan <strong>Prive Owner</strong> agar laba rugi akurat.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={handleSubmit} className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-3.5 h-fit">
          <h3 className="text-base font-bold text-[#5E1928]">Catat Pengeluaran Baru</h3>

          <div>
            <label className="block text-xs font-bold text-[#5E1928] mb-1">Jenis Transaksi Keuangan *</label>
            <select
              value={expForm.txType}
              onChange={e => setExpForm({
                ...expForm,
                txType: e.target.value,
                expenseGroup: e.target.value === 'Operating Expense' ? 'Variable Expenses' : 'Non-Operating',
                category: e.target.value === 'Owner Withdrawal' ? 'Owner Withdrawal' : e.target.value === 'Asset Purchase' ? 'Equipment' : 'Electricity'
              })}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs font-bold text-[#5E1928]"
            >
              <option value="Operating Expense">Beban Operasional (Masuk Laba Rugi)</option>
              <option value="Asset Purchase">Pembelian Aset / Equipment (Masuk Neraca)</option>
              <option value="Owner Withdrawal">Prive / Pengambilan Owner (Bukan Biaya)</option>
              <option value="Debt Payment">Pembayaran Utang</option>
            </select>
          </div>

          {expForm.txType === 'Operating Expense' && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Kelompok Biaya</label>
                <select
                  value={expForm.expenseGroup}
                  onChange={e => setExpForm({ ...expForm, expenseGroup: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
                >
                  <option value="Fixed Expenses">Fixed Expenses (Tetap)</option>
                  <option value="Variable Expenses">Variable Expenses</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Kategori</label>
                <select
                  value={expForm.category}
                  onChange={e => setExpForm({ ...expForm, category: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
                >
                  <option value="Rent">Sewa Tempat (Rent)</option>
                  <option value="Salary">Gaji Barista/Tim (Salary)</option>
                  <option value="Internet">Internet & POS</option>
                  <option value="Electricity">Listrik (Electricity)</option>
                  <option value="Water">Air & Gas</option>
                  <option value="Packaging">Packaging Non-Resep</option>
                  <option value="Marketing">Marketing & Iklan</option>
                  <option value="Maintenance">Maintenance & Kebersihan</option>
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Tanggal</label>
              <input
                type="date" required value={expForm.date}
                onChange={e => setExpForm({ ...expForm, date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Nominal (Rp) *</label>
              <input
                type="number" min="1" required value={expForm.amount}
                onChange={e => setExpForm({ ...expForm, amount: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-sm font-bold"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#5E1928] mb-1">Deskripsi Pengeluaran *</label>
            <input
              type="text" required placeholder="Contoh: Bayar listrik bar bulan ini"
              value={expForm.description}
              onChange={e => setExpForm({ ...expForm, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#5E1928] mb-1">Sumber Dana / Metode</label>
            <select
              value={expForm.paymentMethod}
              onChange={e => setExpForm({ ...expForm, paymentMethod: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E5E0D8] text-xs"
            >
              <option value="transfer">Transfer Bank</option>
              <option value="cash">Kas Tunai</option>
              <option value="qris">QRIS</option>
              <option value="ewallet">E-Wallet</option>
            </select>
          </div>

          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5E1928] text-white text-xs font-bold">
            Simpan Pengeluaran
          </button>
        </form>

        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#F1EFEA] overflow-hidden shadow-xs">
          <div className="p-4 border-b border-[#F1EFEA] font-bold text-sm text-[#5E1928]">
            Riwayat Pengeluaran & Non-Operasional
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Deskripsi</th>
                  <th className="py-3 px-4">Klasifikasi</th>
                  <th className="py-3 px-4">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EFEA]">
                {displayExpenses.map(e => (
                  <tr key={e.id} className="hover:bg-[#FAF7F2]">
                    <td className="py-3 px-4 whitespace-nowrap">{formatDateID(e.date)}</td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-[#231F20]">{e.description}</div>
                      <div className="text-[11px] text-[#6B6466]">{e.category} • {e.paymentMethod}</div>
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant={e.txType === 'Operating Expense' ? 'pink' : e.txType === 'Owner Withdrawal' ? 'warning' : 'neutral'}>
                        {e.txType}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 font-extrabold text-[#5E1928]">{formatIDR(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MODULE 8: FINANCE & ACCOUNTING (CASH BOOK, P&L, CASH FLOW, BALANCE SHEET, JOURNAL)
// ============================================================================
function AccountingModule({ data, periodSummary, accountBalances, filteredSales, dateRange, persistState, showToast }) {
  const [subTab, setSubTab] = useState('pnl'); // 'pnl' | 'cashbook' | 'cashflow' | 'balance' | 'journal'
  const [channelFilter, setChannelFilter] = useState('ALL');
  const [transferForm, setTransferForm] = useState({ from: '1103', to: '1102', amount: 0, notes: 'Settlement QRIS ke Rekening Bank' });

  const handleAccountTransfer = (e) => {
    e.preventDefault();
    const amt = Number(transferForm.amount) || 0;
    if (amt <= 0 || transferForm.from === transferForm.to) return;
    const fromName = CHART_OF_ACCOUNTS.find(a => a.code === transferForm.from)?.name || transferForm.from;
    const toName = CHART_OF_ACCOUNTS.find(a => a.code === transferForm.to)?.name || transferForm.to;

    const jrn = {
      id: generateId('JRN'),
      date: getJakartaTodayISO(),
      refType: 'Transfer',
      refId: 'TRF',
      description: `${transferForm.notes} (${fromName} → ${toName})`,
      lines: [
        { accountCode: transferForm.to, accountName: toName, debit: amt, credit: 0 },
        { accountCode: transferForm.from, accountName: fromName, debit: 0, credit: amt }
      ]
    };

    persistState(prev => ({ ...prev, journalEntries: [jrn, ...prev.journalEntries] }));
    setTransferForm({ ...transferForm, amount: 0 });
    showToast(`Transfer antar akun sebesar ${formatIDR(amt)} berhasil dicatat.`);
  };

  // Channel-filtered P&L
  const pnlData = useMemo(() => {
    const salesSub = channelFilter === 'ALL' ? filteredSales : filteredSales.filter(s => s.channel === channelFilter);
    const grossRev = salesSub.reduce((s, x) => s + x.grossRevenue, 0);
    const disc = salesSub.reduce((s, x) => s + x.discount, 0);
    const netRev = salesSub.reduce((s, x) => s + x.netRevenue, 0);
    const cogs = salesSub.reduce((s, x) => s + x.totalHpp, 0);
    const fees = salesSub.reduce((s, x) => s + x.platformFee, 0);
    const gp = netRev - cogs;
    const opex = channelFilter === 'ALL' ? periodSummary.operatingExpenses : 0;
    const opProfit = gp - opex - fees;
    const tax = channelFilter === 'ALL' ? periodSummary.taxAmount : 0;
    const netProf = opProfit - tax;
    return { grossRev, disc, netRev, cogs, fees, gp, opex, opProfit, tax, netProf };
  }, [filteredSales, channelFilter, periodSummary]);

  const balanceDiff = Math.abs(accountBalances.totalAssets - (accountBalances.payable + accountBalances.totalEquity));

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#5E1928]">Keuangan & Akuntansi UMKM</h1>
          <p className="text-sm text-[#6B6466]">
            Laporan Laba Rugi, Buku Kas & Bank, Arus Kas, Neraca Seimbang, dan Jurnal Double-Entry otomatis.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'pnl', label: 'Laba Rugi (P&L)' },
            { id: 'cashbook', label: 'Buku Kas & Bank' },
            { id: 'cashflow', label: 'Arus Kas (Cash Flow)' },
            { id: 'balance', label: 'Neraca & Modal' },
            { id: 'journal', label: 'Jurnal Umum' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                subTab === t.id ? 'bg-[#5E1928] text-white' : 'bg-white text-[#5E1928] border border-[#E5E0D8]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* P&L STATEMENT */}
      {subTab === 'pnl' && (
        <div className="bg-white p-6 rounded-2xl border border-[#F1EFEA] max-w-3xl space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1EFEA] pb-4">
            <div>
              <h2 className="text-lg font-extrabold text-[#5E1928]">Laporan Laba Rugi (Profit & Loss)</h2>
              <p className="text-xs text-[#6B6466]">Periode: {dateRange.label}</p>
            </div>
            <select
              value={channelFilter}
              onChange={e => setChannelFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-[#E5E0D8] text-xs font-bold text-[#5E1928]"
            >
              <option value="ALL">Semua Channel</option>
              {data.settings.channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between"><span>Pendapatan Penjualan Kotor (Gross Revenue)</span><span className="font-semibold">{formatIDR(pnlData.grossRev)}</span></div>
            <div className="flex justify-between text-[#A62B2B]"><span>(-) Diskon & Potongan Penjualan</span><span>-{formatIDR(pnlData.disc)}</span></div>
            <div className="flex justify-between font-bold pt-2 border-t border-[#F1EFEA]"><span>Pendapatan Bersih (Net Revenue)</span><span>{formatIDR(pnlData.netRev)}</span></div>
            <div className="flex justify-between text-[#7A1F33]"><span>(-) Harga Pokok Penjualan (HPP / COGS)</span><span>-{formatIDR(pnlData.cogs)}</span></div>
            <div className="flex justify-between font-extrabold text-[#3D6B52] p-3 rounded-xl bg-[#E6F2EC]/60">
              <span>Laba Kotor (Gross Profit)</span>
              <span>{formatIDR(pnlData.gp)}</span>
            </div>
            <div className="flex justify-between text-[#6B6466]"><span>(-) Beban Komisi Platform (Grab/GoFood/Shopee)</span><span>-{formatIDR(pnlData.fees)}</span></div>
            {channelFilter === 'ALL' && (
              <div className="flex justify-between text-[#6B6466]"><span>(-) Beban Operasional (Sewa, Gaji, Listrik, dll)</span><span>-{formatIDR(pnlData.opex)}</span></div>
            )}
            <div className="flex justify-between font-bold pt-2 border-t border-[#F1EFEA]"><span>Laba Operasional (Operating Profit)</span><span>{formatIDR(pnlData.opProfit)}</span></div>
            {pnlData.tax > 0 && (
              <div className="flex justify-between text-[#6B6466]"><span>(-) Estimasi Pajak UMKM ({data.settings.taxRatePercent}%)</span><span>-{formatIDR(pnlData.tax)}</span></div>
            )}
            <div className={`flex justify-between text-base font-extrabold p-3.5 rounded-xl ${pnlData.netProf >= 0 ? 'bg-[#5E1928] text-white' : 'bg-[#A62B2B] text-white'}`}>
              <span>Laba Bersih (Net Profit)</span>
              <span>{formatIDR(pnlData.netProf)}</span>
            </div>
          </div>
        </div>
      )}

      {/* CASH BOOK */}
      {subTab === 'cashbook' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA]">
              <span className="text-xs font-bold text-[#6B6466]">1101 • Kas Tunai (Cash Drawer)</span>
              <div className="text-2xl font-extrabold text-[#5E1928] mt-1">{formatIDR(accountBalances.cash)}</div>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA]">
              <span className="text-xs font-bold text-[#6B6466]">1102 • Rekening Bank Usaha</span>
              <div className="text-2xl font-extrabold text-[#5E1928] mt-1">{formatIDR(accountBalances.bank)}</div>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA]">
              <span className="text-xs font-bold text-[#6B6466]">1103 • QRIS & E-Wallet Settlement</span>
              <div className="text-2xl font-extrabold text-[#5E1928] mt-1">{formatIDR(accountBalances.ewallet)}</div>
            </div>
          </div>

          <form onSubmit={handleAccountTransfer} className="bg-white p-5 rounded-2xl border border-[#F1EFEA] flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Dari Akun</label>
              <select value={transferForm.from} onChange={e => setTransferForm({ ...transferForm, from: e.target.value })} className="px-3 py-2 rounded-xl border text-xs">
                <option value="1103">1103 • QRIS & E-Wallet</option>
                <option value="1101">1101 • Kas Tunai</option>
                <option value="1102">1102 • Rekening Bank</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Ke Akun</label>
              <select value={transferForm.to} onChange={e => setTransferForm({ ...transferForm, to: e.target.value })} className="px-3 py-2 rounded-xl border text-xs">
                <option value="1102">1102 • Rekening Bank</option>
                <option value="1101">1101 • Kas Tunai</option>
                <option value="1103">1103 • QRIS & E-Wallet</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Nominal (Rp)</label>
              <input type="number" min="1" required value={transferForm.amount} onChange={e => setTransferForm({ ...transferForm, amount: Number(e.target.value) })} className="px-3 py-2 rounded-xl border text-xs font-bold" />
            </div>
            <div className="flex-1 min-w-[180px]">
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Keterangan</label>
              <input type="text" value={transferForm.notes} onChange={e => setTransferForm({ ...transferForm, notes: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-xs" />
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#5E1928] text-white text-xs font-bold">
              Transfer / Settlement
            </button>
          </form>
        </div>
      )}

      {/* CASH FLOW STATEMENT */}
      {subTab === 'cashflow' && (() => {
        const opCashIn = periodSummary.netRevenue - periodSummary.platformFees;
        const opCashOut = periodSummary.operatingExpenses + data.purchases.reduce((s, p) => s + (p.paidAmount || 0), 0);
        const operatingCF = opCashIn - opCashOut;
        const investingCF = -periodSummary.assetPurchases;
        const financingCF = -periodSummary.ownerWithdrawals;
        const netCF = operatingCF + investingCF + financingCF;

        return (
          <div className="bg-white p-6 rounded-2xl border border-[#F1EFEA] max-w-3xl space-y-4">
            <h2 className="text-lg font-extrabold text-[#5E1928]">Laporan Arus Kas (Cash Flow Statement)</h2>
            <div className="space-y-3 text-sm">
              <div className="p-3.5 rounded-xl bg-[#FAF7F2] space-y-1.5">
                <div className="font-bold text-[#5E1928]">1. Arus Kas Aktivitas Operasi (Operating Cash Flow)</div>
                <div className="flex justify-between text-xs"><span>Penerimaan Kas Penjualan Bersih:</span><span>{formatIDR(opCashIn)}</span></div>
                <div className="flex justify-between text-xs"><span>Pengeluaran Kas Operasional & Belanja Bahan:</span><span>-{formatIDR(opCashOut)}</span></div>
                <div className="flex justify-between font-bold pt-1 border-t"><span>Net Operating Cash Flow:</span><span>{formatIDR(operatingCF)}</span></div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF7F2] flex justify-between font-bold">
                <span>2. Arus Kas Investasi (Pembelian Peralatan/Aset):</span>
                <span>{formatIDR(investingCF)}</span>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF7F2] flex justify-between font-bold">
                <span>3. Arus Kas Pendanaan (Modal / Prive Owner):</span>
                <span>{formatIDR(financingCF)}</span>
              </div>
              <div className="p-4 rounded-xl bg-[#5E1928] text-white flex justify-between font-extrabold">
                <span>Saldo Kas & Bank Akhir Saat Ini:</span>
                <span>{formatIDR(accountBalances.totalCash)}</span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* BALANCE SHEET & OWNER EQUITY */}
      {subTab === 'balance' && (
        <div className="space-y-5">
          <div className="p-4 rounded-2xl bg-[#FADADD]/50 border border-[#E89EB8] text-xs text-[#5E1928] flex items-center gap-3">
            <Info className="w-5 h-5 shrink-0" />
            <div>
              <strong>Prinsip Penting UMKM:</strong> Total Saldo Kas ({formatIDR(accountBalances.totalCash)}) BUKAN seluruhnya keuntungan yang boleh diambil owner, karena di dalamnya terdapat Modal Awal ({formatIDR(accountBalances.initialCapital)}) dan cadangan Utang Supplier ({formatIDR(accountBalances.payable)}).
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Assets */}
            <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-3 text-sm">
              <h3 className="text-base font-extrabold text-[#5E1928] border-b pb-2">ASET (ASSETS)</h3>
              <div className="flex justify-between"><span>Kas Tunai, Bank & QRIS:</span><strong>{formatIDR(accountBalances.totalCash)}</strong></div>
              <div className="flex justify-between"><span>Piutang Usaha:</span><strong>{formatIDR(accountBalances.receivable)}</strong></div>
              <div className="flex justify-between"><span>Persediaan Bahan Baku (Inventory):</span><strong>{formatIDR(accountBalances.inventoryValue)}</strong></div>
              <div className="flex justify-between"><span>Peralatan & Aset Usaha:</span><strong>{formatIDR(accountBalances.equipment)}</strong></div>
              <div className="pt-3 border-t flex justify-between font-extrabold text-[#5E1928]">
                <span>TOTAL ASET:</span>
                <span>{formatIDR(accountBalances.totalAssets)}</span>
              </div>
            </div>

            {/* Liabilities + Equity */}
            <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-3 text-sm">
              <h3 className="text-base font-extrabold text-[#5E1928] border-b pb-2">LIABILITAS & EKUITAS (MODAL)</h3>
              <div className="flex justify-between text-[#A62B2B]"><span>Utang Supplier (Accounts Payable):</span><strong>{formatIDR(accountBalances.payable)}</strong></div>
              <div className="flex justify-between"><span>Modal Awal Disetor:</span><strong>{formatIDR(accountBalances.initialCapital)}</strong></div>
              <div className="flex justify-between text-[#3D6B52]"><span>Laba Ditahan (Retained Earnings):</span><strong>{formatIDR(accountBalances.retainedEarnings)}</strong></div>
              <div className="flex justify-between text-[#B87A14]"><span>(-) Prive / Pengambilan Owner:</span><strong>-{formatIDR(accountBalances.ownerWithdrawal)}</strong></div>
              <div className="pt-3 border-t flex justify-between font-extrabold text-[#5E1928]">
                <span>TOTAL LIABILITAS + EKUITAS:</span>
                <span>{formatIDR(accountBalances.payable + accountBalances.totalEquity)}</span>
              </div>
              <div className="text-right">
                <Badge variant={balanceDiff < 5 ? 'success' : 'warning'}>
                  {balanceDiff < 5 ? 'Neraca Seimbang (Assets = Liabilities + Equity)' : `Selisih Pembulatan: ${formatIDR(balanceDiff)}`}
                </Badge>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DOUBLE-ENTRY GENERAL JOURNAL */}
      {subTab === 'journal' && (
        <div className="bg-white rounded-2xl border border-[#F1EFEA] overflow-hidden">
          <div className="p-4 border-b border-[#F1EFEA] font-bold text-sm text-[#5E1928]">
            Buku Jurnal Umum (Double-Entry Bookkeeping)
          </div>
          <div className="divide-y divide-[#F1EFEA]">
            {data.journalEntries.map(j => (
              <div key={j.id} className="p-4 text-xs space-y-2 hover:bg-[#FAF7F2]">
                <div className="flex flex-wrap justify-between font-bold text-[#5E1928]">
                  <span>{formatDateID(j.date)} • {j.description}</span>
                  <span className="font-mono text-[#6B6466]">{j.id} ({j.refId})</span>
                </div>
                <div className="pl-3 border-l-2 border-[#F8C8DC] space-y-1">
                  {j.lines.map((l, idx) => (
                    <div key={idx} className="grid grid-cols-12 text-[#231F20]">
                      <span className="col-span-6">{l.accountCode} - {l.accountName}</span>
                      <span className="col-span-3 text-right font-semibold">{l.debit > 0 ? `Dr ${formatIDR(l.debit)}` : ''}</span>
                      <span className="col-span-3 text-right font-semibold text-[#6B6466]">{l.credit > 0 ? `Cr ${formatIDR(l.credit)}` : ''}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MODULE 9: FINANCIAL HEALTH ANALYTICS, BEP, MENU ENGINEERING, BUDGET & EXPORT
// ============================================================================
function AnalyticsAndReportsModule({
  data, periodSummary, accountBalances, filteredSales, filteredExpenses, filteredPurchases,
  dateRange, computeProductCostBreakdown, persistState, showToast
}) {
  const [subTab, setSubTab] = useState('ratios'); // 'ratios' | 'bep' | 'menu_eng' | 'budget' | 'export'
  const [scenario, setScenario] = useState('normal'); // optimistic | normal | pessimistic

  // 12 Key FnB Financial Metrics
  const ratios = useMemo(() => {
    const rev = periodSummary.netRevenue;
    const bevSales = filteredSales.filter(s => data.products.find(p => p.id === s.productId)?.category === 'Beverage');
    const bevRev = bevSales.reduce((s, x) => s + x.netRevenue, 0);
    const bevCogs = bevSales.reduce((s, x) => s + x.totalHpp, 0);

    const foodCostPct = rev > 0 ? (periodSummary.totalCOGS / rev) * 100 : 0;
    const bevCostPct = bevRev > 0 ? (bevCogs / bevRev) * 100 : 0;
    const laborCostPct = rev > 0 ? (periodSummary.laborCost / rev) * 100 : 0;
    const primeCost = periodSummary.totalCOGS + periodSummary.laborCost;
    const primeCostPct = rev > 0 ? (primeCost / rev) * 100 : 0;
    const grossMarginPct = rev > 0 ? (periodSummary.grossProfit / rev) * 100 : 0;
    const netMarginPct = rev > 0 ? (periodSummary.netProfit / rev) * 100 : 0;
    const opexRatioPct = rev > 0 ? (periodSummary.operatingExpenses / rev) * 100 : 0;
    const contribMargin = rev - periodSummary.totalCOGS - periodSummary.platformFees - periodSummary.variableExpenses;
    const invTurnover = accountBalances.inventoryValue > 0 ? periodSummary.totalCOGS / accountBalances.inventoryValue : 0;
    const currentAssets = accountBalances.totalCash + accountBalances.receivable + accountBalances.inventoryValue;
    const workingCapital = currentAssets - accountBalances.payable;
    const currentRatio = accountBalances.payable > 0 ? currentAssets / accountBalances.payable : (currentAssets > 0 ? 99 : 0);
    const monthlyBurn = periodSummary.operatingExpenses;
    const cashRunway = monthlyBurn > 0 ? accountBalances.totalCash / monthlyBurn : 0;

    return [
      { name: 'Food Cost Percentage', val: `${formatNumber(foodCostPct)}%`, desc: 'HPP dibagi Net Revenue. Target ideal FnB umumnya 25%–35%.' },
      { name: 'Beverage Cost Percentage', val: `${formatNumber(bevCostPct)}%`, desc: 'HPP kategori minuman dibagi pendapatan minuman.' },
      { name: 'Labor Cost Percentage', val: `${formatNumber(laborCostPct)}%`, desc: 'Biaya gaji tim/barista dibagi Net Revenue.' },
      { name: 'Prime Cost', val: `${formatIDR(primeCost)} (${formatNumber(primeCostPct)}%)`, desc: 'Gabungan HPP + Gaji. Komponen biaya terbesar bisnis FnB (ideal < 60%).' },
      { name: 'Gross Profit Margin', val: `${formatNumber(grossMarginPct)}%`, desc: 'Persentase laba kotor setelah HPP bahan & kemasan.' },
      { name: 'Net Profit Margin', val: `${formatNumber(netMarginPct)}%`, desc: 'Persentase keuntungan bersih akhir setelah seluruh biaya.' },
      { name: 'Operating Expense Ratio', val: `${formatNumber(opexRatioPct)}%`, desc: 'Rasio beban operasional terhadap omzet penjualan.' },
      { name: 'Contribution Margin', val: formatIDR(contribMargin), desc: 'Dana tersisa untuk menutup biaya tetap (sewa/gaji) dan menghasilkan laba.' },
      { name: 'Inventory Turnover', val: `${formatNumber(invTurnover, 2)}x`, desc: 'Kecepatan perputaran stok bahan baku dalam periode terpilih.' },
      { name: 'Working Capital (Modal Kerja)', val: formatIDR(workingCapital), desc: 'Aset Lancar (Kas + Piutang + Stok) dikurangi Utang Jangka Pendek.' },
      { name: 'Current Ratio', val: currentRatio >= 99 ? 'Sangat Sehat (Tanpa Utang)' : `${formatNumber(currentRatio, 2)}x`, desc: 'Kemampuan kas & aset lancar membayar utang jatuh tempo.' },
      { name: 'Cash Runway', val: monthlyBurn > 0 ? `${formatNumber(cashRunway, 1)} Bulan` : 'N/A', desc: 'Estimasi berapa bulan kas bertahan untuk menutup biaya operasional.' },
    ];
  }, [periodSummary, filteredSales, data.products, accountBalances]);

  // Break-Even Point (BEP)
  const bep = useMemo(() => {
    const fixed = periodSummary.fixedExpenses || 5700000;
    const rev = periodSummary.netRevenue;
    const varTotal = periodSummary.totalCOGS + periodSummary.platformFees + periodSummary.variableExpenses;
    const cmRatio = rev > 0 ? Math.max(0.1, (rev - varTotal) / rev) : 0.6;
    const bepRevenue = fixed / cmRatio;
    const avgUnitPrice = periodSummary.totalUnits > 0 ? rev / periodSummary.totalUnits : 28000;
    const bepUnits = avgUnitPrice > 0 ? Math.ceil(bepRevenue / avgUnitPrice) : 0;
    return { fixed, cmRatio, bepRevenue, bepUnits };
  }, [periodSummary]);

  // Menu Engineering Matrix
  const menuEngineering = useMemo(() => {
    if (filteredSales.length === 0) return [];
    const stats = data.products.filter(p => p.status === 'Active').map(p => {
      const pSales = filteredSales.filter(s => s.productId === p.id);
      const qtySold = pSales.reduce((s, x) => s + x.qty, 0);
      const totalProfit = pSales.reduce((s, x) => s + x.grossProfit, 0);
      const c = computeProductCostBreakdown(p);
      return { product: p, qtySold, unitProfit: c.grossProfit, totalProfit };
    });

    const avgQty = stats.reduce((s, x) => s + x.qtySold, 0) / Math.max(1, stats.length);
    const avgProfit = stats.reduce((s, x) => s + x.unitProfit, 0) / Math.max(1, stats.length);

    return stats.map(st => {
      const highPop = st.qtySold >= avgQty;
      const highProf = st.unitProfit >= avgProfit;
      let quad = 'Dogs';
      let rec = 'Evaluasi ulang resep, jadikan menu musiman, atau ganti dengan varian baru.';
      if (highPop && highProf) {
        quad = 'Stars';
        rec = 'Menu unggulan! Pertahankan kualitas resep dan tonjolkan di posisi teratas buku menu.';
      } else if (highPop && !highProf) {
        quad = 'Plowhorses';
        rec = 'Sangat laku namun margin tipis. Naikkan harga perlahan atau buat paket bundling minuman.';
      } else if (!highPop && highProf) {
        quad = 'Puzzles';
        rec = 'Margin tinggi namun kurang dikenal. Dorong lewat rekomendasi kasir & promo foto.';
      }
      return { ...st, quad, rec };
    });
  }, [data.products, filteredSales, computeProductCostBreakdown]);

  // Financial Health Score (only when adequate data exists)
  const healthScore = useMemo(() => {
    if (filteredSales.length < 2) return null;
    const rev = periodSummary.netRevenue;
    const netMargin = rev > 0 ? (periodSummary.netProfit / rev) * 100 : 0;
    const foodCost = rev > 0 ? (periodSummary.totalCOGS / rev) * 100 : 100;

    let score = 50;
    const reasons = [];
    if (netMargin >= 20) { score += 20; reasons.push('Profitabilitas bersih sangat kuat (>20%).'); }
    else if (netMargin > 0) { score += 10; reasons.push('Bisnis mencetak laba bersih positif.'); }
    else { score -= 15; reasons.push('Laba bersih masih negatif pada periode ini.'); }

    if (foodCost <= 32) { score += 15; reasons.push('Food cost terkendali di bawah 32%.'); }
    else { score -= 5; reasons.push('Food cost di atas target 32%.'); }

    if (accountBalances.totalCash > periodSummary.operatingExpenses) {
      score += 15;
      reasons.push('Likuiditas kas aman menutup biaya operasional bulanan.');
    }
    return { score: Math.min(100, Math.max(10, score)), reasons };
  }, [filteredSales, periodSummary, accountBalances]);

  // 14 Exportable Reports Builder (.CSV & .XLS SpreadsheetML)
  const REPORT_TYPES = [
    { id: 'daily_sales', name: '1. Daily Sales Report (Laporan Penjualan Harian)' },
    { id: 'monthly_sales', name: '2. Monthly Sales Report (Rekap Penjualan Bulanan)' },
    { id: 'product_perf', name: '3. Product Performance Report (Performa Produk)' },
    { id: 'hpp_report', name: '4. HPP & Recipe Cost Report (Laporan HPP Produk)' },
    { id: 'food_cost', name: '5. Food Cost Analysis Report' },
    { id: 'inventory', name: '6. Inventory Valuation Report (Persediaan Bahan)' },
    { id: 'stock_move', name: '7. Stock Movement Report (Kartu Mutasi Stok)' },
    { id: 'purchase', name: '8. Purchase Report (Laporan Pembelian)' },
    { id: 'expense', name: '9. Expense Report (Laporan Pengeluaran)' },
    { id: 'pnl', name: '10. Profit & Loss Statement (Laporan Laba Rugi)' },
    { id: 'cash_flow', name: '11. Cash Flow Statement (Laporan Arus Kas)' },
    { id: 'balance_sheet', name: '12. Balance Sheet (Neraca Keuangan)' },
    { id: 'payables', name: '13. Accounts Payable Report (Utang Supplier)' },
    { id: 'fin_perf', name: '14. Financial Performance & Ratios Report' },
  ];

  const getReportRows = (repId) => {
    if (repId === 'daily_sales' || repId === 'monthly_sales') {
      return [
        ['ID Transaksi', 'Tanggal', 'Produk', 'Channel', 'Qty', 'Harga Satuan (IDR)', 'Diskon (IDR)', 'Net Revenue (IDR)', 'HPP Total (IDR)', 'Komisi Platform (IDR)', 'Status'],
        ...filteredSales.map(s => [s.id, formatDateID(s.date), s.productName, s.channel, s.qty, s.price, s.discount, s.netRevenue, s.totalHpp, s.platformFee, s.status])
      ];
    }
    if (repId === 'hpp_report' || repId === 'product_perf' || repId === 'food_cost') {
      return [
        ['SKU', 'Nama Produk', 'Kategori', 'Satuan', 'Harga Offline (IDR)', 'HPP Aktual (IDR)', 'Gross Profit (IDR)', 'Gross Margin (%)', 'Food Cost (%)'],
        ...data.products.map(p => {
          const c = computeProductCostBreakdown(p);
          return [p.sku, p.name, p.category, p.unitLabel, c.offlinePrice, c.totalHPP, c.grossProfit, c.grossMargin.toFixed(1), c.foodCostPct.toFixed(1)];
        })
      ];
    }
    if (repId === 'inventory') {
      return [
        ['Bahan Baku', 'Kategori', 'Stok Aktual', 'Satuan', 'Min Stok', 'Avg Cost (IDR)', 'Total Nilai Stok (IDR)'],
        ...data.ingredients.map(i => [i.name, i.category, i.currentStock, i.baseUnit, i.minStock, i.costPerBaseUnit, Math.round(Math.max(0, i.currentStock) * i.costPerBaseUnit)])
      ];
    }
    if (repId === 'stock_move') {
      return [
        ['Tanggal', 'Bahan Baku', 'Tipe Mutasi', 'Perubahan Qty', 'Satuan', 'Keterangan'],
        ...data.stockMovements.map(m => [formatDateID(m.date), m.ingredientName, m.type, m.qtyChange, m.unit, m.reason])
      ];
    }
    if (repId === 'purchase') {
      return [
        ['ID', 'Tanggal', 'Supplier', 'Bahan Baku', 'Qty', 'Satuan', 'Total Beli (IDR)', 'Status Bayar'],
        ...filteredPurchases.map(p => [p.id, formatDateID(p.date), p.supplierName, p.ingredientName, p.qty, p.unit, p.totalPurchase, p.paymentStatus])
      ];
    }
    if (repId === 'expense') {
      return [
        ['ID', 'Tanggal', 'Klasifikasi', 'Kategori', 'Deskripsi', 'Nominal (IDR)', 'Metode Bayar'],
        ...filteredExpenses.map(e => [e.id, formatDateID(e.date), e.txType, e.category, e.description, e.amount, e.paymentMethod])
      ];
    }
    if (repId === 'pnl') {
      return [
        ['Komponen Laba Rugi', 'Nilai (IDR)'],
        ['Gross Revenue', periodSummary.grossRevenue],
        ['Sales Discount', -periodSummary.totalDiscount],
        ['Net Revenue', periodSummary.netRevenue],
        ['Cost of Goods Sold (HPP)', -periodSummary.totalCOGS],
        ['Gross Profit', periodSummary.grossProfit],
        ['Platform Fees', -periodSummary.platformFees],
        ['Operating Expenses', -periodSummary.operatingExpenses],
        ['Net Profit', periodSummary.netProfit],
      ];
    }
    if (repId === 'balance_sheet') {
      return [
        ['Pos Neraca', 'Nilai (IDR)'],
        ['Kas & Bank Total', accountBalances.totalCash],
        ['Persediaan Bahan Baku', accountBalances.inventoryValue],
        ['Peralatan & Aset', accountBalances.equipment],
        ['Total Assets', accountBalances.totalAssets],
        ['Utang Supplier', accountBalances.payable],
        ['Modal Awal', accountBalances.initialCapital],
        ['Laba Ditahan', accountBalances.retainedEarnings],
        ['Prive Owner', -accountBalances.ownerWithdrawal],
        ['Total Liabilities + Equity', accountBalances.payable + accountBalances.totalEquity],
      ];
    }
    if (repId === 'payables') {
      return [
        ['ID Pembelian', 'Tanggal', 'Supplier', 'Bahan', 'Total Tagihan (IDR)', 'Sudah Dibayar (IDR)', 'Sisa Utang (IDR)'],
        ...data.purchases.filter(p => p.paymentStatus !== 'Paid').map(p => [p.id, formatDateID(p.date), p.supplierName, p.ingredientName, p.totalPurchase, p.paidAmount || 0, p.totalPurchase - (p.paidAmount || 0)])
      ];
    }
    return [
      ['Metrik Keuangan', 'Nilai'],
      ...ratios.map(r => [r.name, r.val])
    ];
  };

  const downloadReportFile = (rep, format) => {
    const rows = getReportRows(rep.id);
    const metaHeader = [
      [`macha.go Finance — ${rep.name}`],
      [`Periode: ${dateRange.label} | Dibuat: ${formatDateID(getJakartaTodayISO())} ${getJakartaNowTime()} WIB | Mata Uang: IDR`],
      []
    ];
    const allRows = [...metaHeader, ...rows];

    if (format === 'csv') {
      const csvContent = '\uFEFF' + allRows.map(r => r.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `machago_${rep.id}_${getJakartaTodayISO()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`File CSV "${rep.name}" berhasil diunduh!`);
    } else if (format === 'xlsx') {
      // Valid SpreadsheetML XML (.xls/.xlsx compatible with Microsoft Excel & LibreOffice)
      const xmlRows = allRows.map(row =>
        `<Row>${row.map(cell => {
          const isNum = typeof cell === 'number' && !isNaN(cell);
          return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${String(cell ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</Data></Cell>`;
        }).join('')}</Row>`
      ).join('');
      const xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
        <Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
          <Worksheet ss:Name="macha.go Report"><Table>${xmlRows}</Table></Worksheet>
        </Workbook>`;
      const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `machago_${rep.id}_${getJakartaTodayISO()}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`File Excel (.xlsx) "${rep.name}" berhasil diunduh!`);
    } else if (format === 'pdf') {
      const win = window.open('', '_blank');
      if (!win) {
        showToast('Izinkan pop-up browser untuk mencetak / simpan sebagai PDF.', 'warning');
        return;
      }
      const tableHtml = `
        <html><head><title>${rep.name}</title>
        <style>
          body { font-family: sans-serif; padding: 24px; color: #231F20; }
          h1 { color: #5E1928; font-size: 18px; margin-bottom: 4px; }
          p { color: #6B6466; font-size: 12px; margin-bottom: 16px; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #ddd; padding: 6px 8px; text-align: left; }
          th { background: #FAF7F2; color: #5E1928; }
        </style></head><body>
        <h1>macha.go Finance — ${rep.name}</h1>
        <p>Periode: ${dateRange.label} • Dicetak: ${formatDateID(getJakartaTodayISO())} ${getJakartaNowTime()} WIB</p>
        <table>
          <thead><tr>${rows[0].map(h => `<th>${h}</th>`).join('')}</tr></thead>
          <tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${typeof c === 'number' ? formatIDR(c) : c}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
        <script>window.print();</script>
        </body></html>`;
      win.document.write(tableHtml);
      win.document.close();
    }
  };

  // Forecasting Scenarios
  const forecastMultiplier = scenario === 'optimistic' ? 1.25 : scenario === 'pessimistic' ? 0.8 : 1.0;
  const baseMonthlyRev = periodSummary.netRevenue > 0 ? periodSummary.netRevenue : (data.settings.targets?.monthlyRevenue || 25000000);
  const estRev = Math.round(baseMonthlyRev * forecastMultiplier);
  const estCogs = Math.round(estRev * 0.30);
  const estOpex = periodSummary.operatingExpenses > 0 ? periodSummary.operatingExpenses : (data.settings.targets?.opexBudget || 8000000);
  const estProfit = estRev - estCogs - estOpex;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#5E1928]">Analisis Kesehatan Bisnis & Pusat Laporan</h1>
          <p className="text-sm text-[#6B6466]">
            12 Rasio Keuangan FnB, Break-Even Point (BEP), Menu Engineering, Budgeting, dan Ekspor 14 Laporan.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'ratios', label: '12 Rasio & Health Score' },
            { id: 'bep', label: 'Break Even Point (BEP)' },
            { id: 'menu_eng', label: 'Menu Engineering' },
            { id: 'budget', label: 'Budget & Proyeksi' },
            { id: 'export', label: 'Ekspor 14 Laporan' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                subTab === t.id ? 'bg-[#5E1928] text-white' : 'bg-white text-[#5E1928] border border-[#E5E0D8]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 12 RATIOS & HEALTH SCORE */}
      {subTab === 'ratios' && (
        <div className="space-y-6">
          <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-extrabold text-[#5E1928]">Financial Health Score macha.go</h3>
              {!healthScore ? (
                <p className="text-xs text-[#6B6466] mt-1">
                  Data transaksi belum memadai untuk memberikan skor kesehatan bisnis. Catat minimal 2 transaksi penjualan untuk mengaktifkan penilaian.
                </p>
              ) : (
                <div className="mt-2 space-y-1 text-xs text-[#231F20]">
                  {healthScore.reasons.map((r, i) => <div key={i}>• {r}</div>)}
                </div>
              )}
            </div>
            {healthScore && (
              <div className="px-6 py-4 rounded-2xl bg-[#5E1928] text-white text-center shrink-0">
                <div className="text-[11px] uppercase tracking-wider text-[#F8C8DC]">Skor Kesehatan</div>
                <div className="text-3xl font-extrabold">{healthScore.score}<span className="text-base font-normal">/100</span></div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {ratios.map((r, i) => (
              <div key={i} className="bg-white p-4 rounded-2xl border border-[#F1EFEA] space-y-1.5">
                <div className="text-xs font-bold text-[#6B6466]">{r.name}</div>
                <div className="text-lg font-extrabold text-[#5E1928]">{r.val}</div>
                <p className="text-[11px] text-[#6B6466] leading-relaxed">{r.desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BREAK EVEN POINT (BEP) */}
      {subTab === 'bep' && (
        <div className="bg-white p-6 rounded-2xl border border-[#F1EFEA] max-w-3xl space-y-5">
          <div>
            <h3 className="text-lg font-extrabold text-[#5E1928]">Analisis Titik Impas / Break-Even Point (BEP)</h3>
            <p className="text-xs text-[#6B6466]">
              Menghitung berapa omzet dan berapa cup/pack yang wajib terjual agar macha.go tidak rugi (balik modal operasional).
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-[#FAF7F2]">
              <span className="text-xs text-[#6B6466]">Biaya Tetap (Fixed Cost)</span>
              <div className="text-xl font-extrabold text-[#231F20] mt-1">{formatIDR(bep.fixed)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#FADADD]/50">
              <span className="text-xs text-[#5E1928]">BEP Omzet (Revenue Impas)</span>
              <div className="text-xl font-extrabold text-[#5E1928] mt-1">{formatIDR(bep.bepRevenue)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#5E1928] text-white">
              <span className="text-xs text-[#F8C8DC]">Target Minimal Terjual</span>
              <div className="text-xl font-extrabold mt-1">{formatNumber(bep.bepUnits, 0)} Unit / Bulan</div>
              <div className="text-[11px] text-[#FADADD]">(~{Math.ceil(bep.bepUnits / 30)} unit / hari)</div>
            </div>
          </div>
        </div>
      )}

      {/* MENU ENGINEERING MATRIX */}
      {subTab === 'menu_eng' && (
        <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
          <div>
            <h3 className="text-base font-extrabold text-[#5E1928]">Menu Engineering Matrix (Stars, Plowhorses, Puzzles, Dogs)</h3>
            <p className="text-xs text-[#6B6466]">Klasifikasi produk berdasarkan popularitas penjualan dan keuntungan per porsi.</p>
          </div>
          {menuEngineering.length === 0 ? (
            <p className="text-xs text-[#6B6466]">Belum ada data penjualan pada periode ini untuk memetakan Menu Engineering.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {menuEngineering.map(m => (
                <div key={m.product.id} className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#F1EFEA] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-[#231F20]">{m.product.name}</span>
                    <Badge variant={m.quad === 'Stars' ? 'success' : m.quad === 'Plowhorses' ? 'pink' : m.quad === 'Puzzles' ? 'warning' : 'danger'}>
                      {m.quad}
                    </Badge>
                  </div>
                  <div className="text-xs text-[#6B6466]">
                    Terjual: <strong>{m.qtySold} {m.product.unitLabel}</strong> • Profit/Unit: <strong>{formatIDR(m.unitProfit)}</strong>
                  </div>
                  <p className="text-xs text-[#5E1928] bg-white p-2.5 rounded-xl border border-[#F1EFEA]">
                    Rekomendasi: {m.rec}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BUDGETING & 3-SCENARIO FORECASTING */}
      {subTab === 'budget' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
            <h3 className="text-base font-extrabold text-[#5E1928]">Budget vs Actual ({dateRange.label})</h3>
            {[
              { label: 'Target Revenue Bulanan', actual: periodSummary.netRevenue, target: data.settings.targets?.monthlyRevenue || 30000000 },
              { label: 'Target Net Profit Bulanan', actual: periodSummary.netProfit, target: data.settings.targets?.monthlyProfit || 9000000 },
              { label: 'Batas Biaya Operasional (OpEx)', actual: periodSummary.operatingExpenses, target: data.settings.targets?.opexBudget || 8500000 },
            ].map((b, i) => {
              const pct = b.target > 0 ? Math.min(100, Math.round((Math.max(0, b.actual) / b.target) * 100)) : 0;
              return (
                <div key={i} className="space-y-1 text-xs">
                  <div className="flex justify-between font-bold">
                    <span>{b.label}</span>
                    <span>{formatIDR(b.actual)} / {formatIDR(b.target)} ({pct}%)</span>
                  </div>
                  <div className="w-full h-2 bg-[#F1EFEA] rounded-full overflow-hidden">
                    <div className="h-full bg-[#5E1928] rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-[#5E1928]">Proyeksi Keuangan (Sales Forecasting)</h3>
                <span className="text-[11px] font-bold text-[#8F5C0A] bg-[#FEF3DC] px-2 py-0.5 rounded-md">
                  LABEL: ESTIMASI / PROYEKSI (BUKAN AKTUAL)
                </span>
              </div>
              <select value={scenario} onChange={e => setScenario(e.target.value)} className="px-3 py-1.5 rounded-xl border text-xs font-bold">
                <option value="optimistic">Skenario Optimis (+25%)</option>
                <option value="normal">Skenario Normal (100%)</option>
                <option value="pessimistic">Skenario Pesimis (-20%)</option>
              </select>
            </div>
            <div className="space-y-2 text-xs p-4 rounded-xl bg-[#FAF7F2]">
              <div className="flex justify-between"><span>Estimasi Revenue Bulanan:</span><strong>{formatIDR(estRev)}</strong></div>
              <div className="flex justify-between"><span>Estimasi HPP (30%):</span><strong>-{formatIDR(estCogs)}</strong></div>
              <div className="flex justify-between"><span>Estimasi Biaya Operasional:</span><strong>-{formatIDR(estOpex)}</strong></div>
              <div className="flex justify-between pt-2 border-t font-extrabold text-sm text-[#5E1928]">
                <span>Proyeksi Net Profit:</span>
                <span>{formatIDR(estProfit)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EXPORT CENTER (ALL 14 REPORTS) */}
      {subTab === 'export' && (
        <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
          <div>
            <h3 className="text-base font-extrabold text-[#5E1928]">Pusat Unduh & Ekspor Laporan Keuangan (14 Jenis Laporan)</h3>
            <p className="text-xs text-[#6B6466]">
              Semua laporan dilengkapi periode ({dateRange.label}), stempel waktu WIB, dan satuan Rupiah (IDR).
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {REPORT_TYPES.map(rep => (
              <div key={rep.id} className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#F1EFEA] flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#231F20]">{rep.name}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => downloadReportFile(rep, 'xlsx')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#3D6B52] text-white text-[11px] font-bold hover:opacity-90"
                  >
                    Excel
                  </button>
                  <button
                    onClick={() => downloadReportFile(rep, 'csv')}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E0D8] text-[#5E1928] text-[11px] font-bold hover:bg-[#FADADD]/40"
                  >
                    CSV
                  </button>
                  <button
                    onClick={() => downloadReportFile(rep, 'pdf')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#5E1928] text-white text-[11px] font-bold hover:bg-[#4A121E]"
                  >
                    PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MODULE 10: SETTINGS & BUSINESS CONFIGURATION
// ============================================================================
function SettingsModule({ data, persistState, showToast, onLoadDemo, onResetAll }) {
  const [form, setForm] = useState(JSON.parse(JSON.stringify(data.settings)));
  const [confirmReset, setConfirmReset] = useState(false);

  const handleSaveSettings = (e) => {
    e.preventDefault();
    persistState(prev => ({
      ...prev,
      isInitialized: true,
      settings: form
    }));
    showToast('Konfigurasi bisnis macha.go berhasil disimpan!');
  };

  const handleBackupJSON = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `machago_backup_${getJakartaTodayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('File Backup JSON berhasil diunduh.');
  };

  const handleRestoreJSON = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (parsed && parsed.settings) {
          persistState({ ...createEmptyBusinessState(), ...parsed });
          setForm(parsed.settings);
          showToast('Data backup berhasil dipulihkan!');
        }
      } catch {
        showToast('Format file JSON tidak valid.', 'danger');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#5E1928]">Pengaturan Bisnis & Konfigurasi</h1>
        <p className="text-sm text-[#6B6466]">
          Semua tarif komisi platform, pajak UMKM, modal awal, dan target finansial dapat disesuaikan kapan saja.
        </p>
      </div>

      <form onSubmit={handleSaveSettings} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Business Profile & Opening Balances */}
        <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
          <h3 className="text-base font-extrabold text-[#5E1928]">Profil Usaha & Saldo Awal</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Nama Bisnis</label>
              <input type="text" value={form.businessName} onChange={e => setForm({ ...form, businessName: e.target.value })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Kota / Lokasi</label>
              <input type="text" value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Modal Awal Owner (Rp)</label>
              <input
                type="number" value={form.openingBalances?.initialCapital || 0}
                onChange={e => setForm({ ...form, openingBalances: { ...form.openingBalances, initialCapital: Number(e.target.value) } })}
                className="w-full px-3 py-2 rounded-xl border font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Saldo Awal Kas Tunai (Rp)</label>
              <input
                type="number" value={form.openingBalances?.cash || 0}
                onChange={e => setForm({ ...form, openingBalances: { ...form.openingBalances, cash: Number(e.target.value) } })}
                className="w-full px-3 py-2 rounded-xl border"
              />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Saldo Awal Rekening Bank (Rp)</label>
              <input
                type="number" value={form.openingBalances?.bank || 0}
                onChange={e => setForm({ ...form, openingBalances: { ...form.openingBalances, bank: Number(e.target.value) } })}
                className="w-full px-3 py-2 rounded-xl border"
              />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Nilai Awal Peralatan/Aset (Rp)</label>
              <input
                type="number" value={form.openingBalances?.equipment || 0}
                onChange={e => setForm({ ...form, openingBalances: { ...form.openingBalances, equipment: Number(e.target.value) } })}
                className="w-full px-3 py-2 rounded-xl border"
              />
            </div>
          </div>

          <div className="pt-3 border-t flex items-center justify-between text-xs">
            <div>
              <span className="font-bold text-[#5E1928] block">Hitung Pajak UMKM Otomatis (PPh Final / PB1)</span>
              <span className="text-[#6B6466]">Tarif dapat diedit sesuai kebijakan perpajakan usaha.</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number" step="0.1" value={form.taxRatePercent}
                onChange={e => setForm({ ...form, taxRatePercent: Number(e.target.value) })}
                className="w-16 px-2 py-1 rounded-lg border text-right font-bold"
              />
              <span>%</span>
              <input
                type="checkbox" checked={form.taxEnabled}
                onChange={e => setForm({ ...form, taxEnabled: e.target.checked })}
                className="w-4 h-4 accent-[#5E1928]"
              />
            </div>
          </div>
        </div>

        {/* Editable Sales Channels & Commission Rates */}
        <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
          <h3 className="text-base font-extrabold text-[#5E1928]">Tarif Komisi Sales Channel (Editable)</h3>
          <div className="space-y-2.5 text-xs">
            {form.channels.map((ch, idx) => (
              <div key={ch.id} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#FAF7F2]">
                <input
                  type="text" value={ch.name}
                  onChange={e => {
                    const next = [...form.channels];
                    next[idx].name = e.target.value;
                    setForm({ ...form, channels: next });
                  }}
                  className="bg-white px-2.5 py-1.5 rounded-lg border font-semibold flex-1"
                />
                <div className="flex items-center gap-1.5">
                  <span className="text-[#6B6466]">Fee:</span>
                  <input
                    type="number" step="0.1" min="0" max="60" value={ch.feePercent}
                    onChange={e => {
                      const next = [...form.channels];
                      next[idx].feePercent = Number(e.target.value);
                      setForm({ ...form, channels: next });
                    }}
                    className="w-16 bg-white px-2 py-1.5 rounded-lg border text-right font-bold"
                  />
                  <span>%</span>
                </div>
              </div>
            ))}
          </div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5E1928] text-white text-xs font-bold">
            Simpan Semua Pengaturan
          </button>
        </div>
      </form>

      {/* Data Backup, Restore & Demo Controls */}
      <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-extrabold text-[#5E1928]">Backup, Restore & Mode Simulasi</h3>
          <p className="text-xs text-[#6B6466]">Unduh cadangan data JSON penuh atau muat data simulasi untuk pelatihan tim.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleBackupJSON} className="px-4 py-2 rounded-xl bg-[#FAF7F2] border border-[#E5E0D8] text-xs font-bold text-[#5E1928]">
            Backup JSON
          </button>
          <label className="px-4 py-2 rounded-xl bg-[#FAF7F2] border border-[#E5E0D8] text-xs font-bold text-[#5E1928] cursor-pointer">
            Restore JSON
            <input type="file" accept=".json" onChange={handleRestoreJSON} className="hidden" />
          </label>
          <button onClick={onLoadDemo} className="px-4 py-2 rounded-xl bg-[#FADADD] text-[#5E1928] text-xs font-bold">
            Muat Data DEMO
          </button>
          {!confirmReset ? (
            <button onClick={() => setConfirmReset(true)} className="px-4 py-2 rounded-xl bg-[#FDE8E8] text-[#9B1C1C] text-xs font-bold">
              Reset Semua Data
            </button>
          ) : (
            <button
              onClick={() => { onResetAll(); setConfirmReset(false); }}
              className="px-4 py-2 rounded-xl bg-[#A62B2B] text-white text-xs font-bold"
            >
              Klik Lagi Untuk Konfirmasi Hapus
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// QUICK ACTION & ONBOARDING SETUP WIZARD MODALS
// ============================================================================
function QuickActionModals({
  quickModal, onClose, data, computeProductCostBreakdown,
  onRecordSale, onRecordExpense, onRecordPurchase, persistState, showToast, onLoadDemo
}) {
  // Quick Sale State
  const activeProds = data.products.filter(p => p.status === 'Active');
  const [qSale, setQSale] = useState({
    date: getJakartaTodayISO(),
    productId: activeProds[0]?.id || '',
    qty: 1,
    channel: 'offline',
    price: activeProds[0]?.prices?.offline || 0,
    discount: 0,
    paymentMethod: 'qris',
    feeRate: 0,
    notes: ''
  });

  // Quick Expense State
  const [qExp, setQExp] = useState({
    date: getJakartaTodayISO(),
    txType: 'Operating Expense',
    expenseGroup: 'Variable Expenses',
    category: 'Electricity',
    description: '',
    amount: 0,
    paymentMethod: 'transfer'
  });

  // Wizard State
  const [wiz, setWiz] = useState({
    businessName: data.settings.businessName || 'macha.go',
    city: data.settings.city || 'Surabaya, Jawa Timur',
    initialCapital: data.settings.openingBalances?.initialCapital || 0,
    cash: data.settings.openingBalances?.cash || 0,
    bank: data.settings.openingBalances?.bank || 0,
    ewallet: data.settings.openingBalances?.ewallet || 0,
    equipment: data.settings.openingBalances?.equipment || 0,
    monthlyRevenueTarget: data.settings.targets?.monthlyRevenue || 30000000,
    monthlyProfitTarget: data.settings.targets?.monthlyProfit || 9000000,
  });

  useEffect(() => {
    if (activeProds.length > 0 && !qSale.productId) {
      setQSale(prev => ({
        ...prev,
        productId: activeProds[0].id,
        price: activeProds[0].prices?.offline || 0
      }));
    }
  }, [activeProds, qSale.productId]);

  if (!quickModal) return null;

  return (
    <>
      {/* Quick Sale Modal */}
      <Modal
        isOpen={quickModal === 'sale'}
        onClose={onClose}
        title="Catat Penjualan Cepat"
        subtitle="Otomatis memotong stok bahan baku sesuai resep dan mencatat jurnal."
      >
        {activeProds.length === 0 ? (
          <div className="text-center py-6 space-y-3">
            <p className="text-sm font-bold text-[#5E1928]">Belum ada produk aktif</p>
            <p className="text-xs text-[#6B6466]">Tambahkan produk di menu Produk & Menu atau muat Data DEMO untuk mencoba.</p>
            <button onClick={onLoadDemo} className="px-4 py-2 rounded-xl bg-[#5E1928] text-white text-xs font-bold">
              Muat Data DEMO
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRecordSale(qSale);
              onClose();
            }}
            className="space-y-3.5"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Produk</label>
                <select
                  value={qSale.productId}
                  onChange={e => {
                    const p = data.products.find(x => x.id === e.target.value);
                    setQSale({ ...qSale, productId: e.target.value, price: p?.prices?.[qSale.channel] || 0 });
                  }}
                  className="w-full px-3 py-2 rounded-xl border text-xs font-bold"
                >
                  {activeProds.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Channel</label>
                <select
                  value={qSale.channel}
                  onChange={e => {
                    const ch = data.settings.channels.find(c => c.id === e.target.value);
                    const p = data.products.find(x => x.id === qSale.productId);
                    setQSale({ ...qSale, channel: e.target.value, feeRate: ch?.feePercent || 0, price: p?.prices?.[e.target.value] || qSale.price });
                  }}
                  className="w-full px-3 py-2 rounded-xl border text-xs font-semibold"
                >
                  {data.settings.channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Qty</label>
                <input type="number" step="any" min="0.1" required value={qSale.qty} onChange={e => setQSale({ ...qSale, qty: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border text-sm font-bold" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5E1928] mb-1">Harga Satuan (Rp)</label>
                <input type="number" min="0" required value={qSale.price} onChange={e => setQSale({ ...qSale, price: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border text-sm font-bold" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-xs font-semibold">Batal</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#5E1928] text-white text-xs font-bold">Simpan Penjualan</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Quick Expense Modal */}
      <Modal
        isOpen={quickModal === 'expense'}
        onClose={onClose}
        title="Catat Pengeluaran Cepat"
        subtitle="Pilih klasifikasi yang tepat agar laporan laba rugi akurat."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRecordExpense(qExp);
            onClose();
          }}
          className="space-y-3.5"
        >
          <div>
            <label className="block text-xs font-bold text-[#5E1928] mb-1">Jenis Pengeluaran</label>
            <select
              value={qExp.txType}
              onChange={e => setQExp({ ...qExp, txType: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border text-xs font-bold"
            >
              <option value="Operating Expense">Beban Operasional</option>
              <option value="Asset Purchase">Pembelian Aset / Equipment</option>
              <option value="Owner Withdrawal">Prive / Pengambilan Owner</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-[#5E1928] mb-1">Deskripsi *</label>
            <input type="text" required value={qExp.description} onChange={e => setQExp({ ...qExp, description: e.target.value })} placeholder="Contoh: Beli es batu kristal / Bayar listrik" className="w-full px-3 py-2 rounded-xl border text-xs" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Nominal (Rp) *</label>
              <input type="number" min="1" required value={qExp.amount} onChange={e => setQExp({ ...qExp, amount: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border text-sm font-bold" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#5E1928] mb-1">Metode Pembayaran</label>
              <select value={qExp.paymentMethod} onChange={e => setQExp({ ...qExp, paymentMethod: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-xs">
                <option value="cash">Kas Tunai</option>
                <option value="transfer">Transfer Bank</option>
                <option value="qris">QRIS / E-Wallet</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-xs font-semibold">Batal</button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-[#5E1928] text-white text-xs font-bold">Simpan Pengeluaran</button>
          </div>
        </form>
      </Modal>

      {/* Setup Wizard Modal */}
      <Modal
        isOpen={quickModal === 'wizard'}
        onClose={onClose}
        title="Setup Awal Bisnis macha.go"
        subtitle="Isi data awal usaha Anda secara nyata (tanpa angka asumsi), atau muat simulasi Data DEMO."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            persistState(prev => ({
              ...prev,
              isInitialized: true,
              settings: {
                ...prev.settings,
                businessName: wiz.businessName,
                city: wiz.city,
                openingBalances: {
                  initialCapital: Number(wiz.initialCapital) || 0,
                  cash: Number(wiz.cash) || 0,
                  bank: Number(wiz.bank) || 0,
                  ewallet: Number(wiz.ewallet) || 0,
                  equipment: Number(wiz.equipment) || 0,
                },
                targets: {
                  ...prev.settings.targets,
                  monthlyRevenue: Number(wiz.monthlyRevenueTarget) || 30000000,
                  monthlyProfit: Number(wiz.monthlyProfitTarget) || 9000000,
                }
              }
            }));
            onClose();
            showToast('Setup awal bisnis berhasil disimpan!');
          }}
          className="space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Nama Brand</label>
              <input type="text" value={wiz.businessName} onChange={e => setWiz({ ...wiz, businessName: e.target.value })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Lokasi Operasional</label>
              <input type="text" value={wiz.city} onChange={e => setWiz({ ...wiz, city: e.target.value })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Modal Awal Owner (Rp)</label>
              <input type="number" min="0" value={wiz.initialCapital} onChange={e => setWiz({ ...wiz, initialCapital: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border font-bold" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Saldo Kas Tunai Awal (Rp)</label>
              <input type="number" min="0" value={wiz.cash} onChange={e => setWiz({ ...wiz, cash: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Saldo Bank Awal (Rp)</label>
              <input type="number" min="0" value={wiz.bank} onChange={e => setWiz({ ...wiz, bank: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Nilai Awal Peralatan Bar (Rp)</label>
              <input type="number" min="0" value={wiz.equipment} onChange={e => setWiz({ ...wiz, equipment: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Target Omzet Bulanan (Rp)</label>
              <input type="number" min="0" value={wiz.monthlyRevenueTarget} onChange={e => setWiz({ ...wiz, monthlyRevenueTarget: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
            <div>
              <label className="block font-bold text-[#5E1928] mb-1">Target Laba Bersih Bulanan (Rp)</label>
              <input type="number" min="0" value={wiz.monthlyProfitTarget} onChange={e => setWiz({ ...wiz, monthlyProfitTarget: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border" />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t">
            <button type="button" onClick={onLoadDemo} className="px-3.5 py-2 rounded-xl bg-[#FADADD] text-[#5E1928] font-bold">
              Atau Muat Data DEMO
            </button>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border font-semibold">Tutup</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#5E1928] text-white font-bold">Simpan Setup</button>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}

// ============================================================================
// NEW MODULE A: SMART UPLOAD CENTER & AI DOCUMENT SCANNER (7-STEP PIPELINE)
// ============================================================================
const DOC_CATEGORIES = [
  'Sales Report',
  'Purchase Receipt',
  'Supplier Invoice',
  'Product Menu',
  'Price List',
  'Inventory / Stock Report',
  'Expense Receipt',
  'Bank / Payment Statement',
  'Other Business Documents',
];

function SmartUploadModule({
  data, periodSummary, accountBalances, computeProductCostBreakdown,
  onRecordSale, onRecordPurchase, onRecordExpense, persistState, showToast, onOpenAiChat
}) {
  const [subTab, setSubTab] = useState('upload'); // 'upload' | 'review' | 'history' | 'competitors'
  const [hintCategory, setHintCategory] = useState('AUTO');
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgressText, setScanProgressText] = useState('');
  const [dragActive, setDragActive] = useState(false);

  // Active Document in Review Pipeline
  const [activeDoc, setActiveDoc] = useState(null);
  const [overrideDuplicate, setOverrideDuplicate] = useState(false);

  // Match helper against Products & Ingredients
  const enrichWithDatabaseMatching = useCallback((docObj) => {
    const type = docObj.documentType;
    const rows = (docObj.items || []).map((item, idx) => {
      if (type === 'Sales Report' || type === 'Product Menu' || type === 'Price List') {
        let bestProd = null;
        let bestScore = 0;
        data.products.forEach(p => {
          const score = fuzzyMatchScore(item.name || item.productName, p.name);
          if (score > bestScore) { bestScore = score; bestProd = p; }
        });
        return {
          ...item,
          rowId: item.rowId || `ROW-${idx}-${Date.now()}`,
          matchedProductId: bestScore >= 0.45 ? bestProd?.id : '',
          matchedProductName: bestScore >= 0.45 ? bestProd?.name : '',
          matchScore: Math.round(bestScore * 100),
          qty: Number(item.qty) || 1,
          unitPrice: Number(item.unitPrice) || 0,
          discount: Number(item.discount) || 0,
          platformCommission: Number(item.platformCommission) || 0,
          platformSubsidy: Number(item.platformSubsidy) || 0,
          otherFees: Number(item.otherFees) || 0,
          channel: item.channel || docObj.detectedChannel || 'offline',
          confidence: Number(item.confidence) || docObj.confidence || 90,
        };
      }
      if (type === 'Purchase Receipt' || type === 'Supplier Invoice' || type === 'Inventory / Stock Report') {
        let bestIng = null;
        let bestScore = 0;
        data.ingredients.forEach(ing => {
          const score = fuzzyMatchScore(item.name || item.ingredientName, ing.name);
          if (score > bestScore) { bestScore = score; bestIng = ing; }
        });
        return {
          ...item,
          rowId: item.rowId || `ROW-${idx}-${Date.now()}`,
          matchedIngredientId: bestScore >= 0.45 ? bestIng?.id : '',
          matchedIngredientName: bestScore >= 0.45 ? bestIng?.name : '',
          matchScore: Math.round(bestScore * 100),
          newIngredientCategory: item.newIngredientCategory || 'Bahan Baku Utama',
          qty: Number(item.qty) || 0,
          unit: item.unit || bestIng?.purchaseUnit || 'gram',
          unitPrice: Number(item.unitPrice) || 0,
          subtotal: Number(item.subtotal) || ((Number(item.qty) || 0) * (Number(item.unitPrice) || 0)),
          confidence: Number(item.confidence) || docObj.confidence || 90,
        };
      }
      return {
        ...item,
        rowId: item.rowId || `ROW-${idx}-${Date.now()}`,
        amount: Number(item.amount) || Number(item.subtotal) || 0,
        expenseCategory: item.expenseCategory || 'Cleaning Supplies',
        txType: item.txType || 'Operating Expense',
        confidence: Number(item.confidence) || docObj.confidence || 90,
      };
    });

    // Duplicate Detection Engine (Document Fingerprint, Invoice/Ref ID, Date, Amount, Product/Supplier)
    const dupReasons = [];
    const existingDocs = data.uploadedDocs || [];
    if (existingDocs.some(d => d.fingerprint === docObj.fingerprint && d.id !== docObj.id && d.status === 'Berhasil disimpan')) {
      dupReasons.push('File/gambar yang sama persis sudah pernah disimpan sebelumnya.');
    }
    if (docObj.referenceNumber && existingDocs.some(d => d.referenceNumber && d.referenceNumber === docObj.referenceNumber && d.id !== docObj.id)) {
      dupReasons.push(`Nomor Invoice/Referensi "${docObj.referenceNumber}" sudah tercatat di histori dokumen.`);
    }
    if (type === 'Sales Report' && rows.length > 0) {
      const sameDaySales = data.sales.filter(s => s.status !== 'Voided' && s.date === docObj.transactionDate);
      rows.forEach(r => {
        if (r.matchedProductId && sameDaySales.some(s => s.productId === r.matchedProductId && s.qty === r.qty && s.channel === r.channel)) {
          dupReasons.push(`Transaksi ${r.matchedProductName || r.name} (${r.qty} unit, ${r.channel}) pada tanggal ${formatDateID(docObj.transactionDate)} sudah ada di buku penjualan.`);
        }
      });
    }
    if ((type === 'Purchase Receipt' || type === 'Supplier Invoice') && docObj.totalAmount > 0) {
      if (data.purchases.some(p => p.date === docObj.transactionDate && Math.abs(p.totalPurchase - docObj.totalAmount) < 100)) {
        dupReasons.push(`Pembelian senilai ${formatIDR(docObj.totalAmount)} pada tanggal ${formatDateID(docObj.transactionDate)} sudah ada di riwayat pembelian.`);
      }
    }

    const minRowConf = rows.reduce((m, r) => Math.min(m, r.confidence || 100), docObj.confidence || 100);
    const validationStatus = dupReasons.length > 0
      ? 'Duplikat terdeteksi'
      : minRowConf < 80
      ? 'Perlu diperiksa'
      : 'Siap dikonfirmasi';

    return {
      ...docObj,
      items: rows,
      duplicateReasons: dupReasons,
      validationStatus,
    };
  }, [data]);

  // Real Gemini Multimodal Vision Document Extraction
  const processFilesWithGemini = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setIsScanning(true);
    setOverrideDuplicate(false);

    try {
      const parts = [];
      let combinedFingerprints = '';
      let previewDataUrl = '';

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setScanProgressText(`Membaca file ${i + 1} dari ${files.length}: ${file.name}...`);
        const base64Full = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        if (i === 0 && file.type.startsWith('image/')) previewDataUrl = base64Full;
        const base64Data = String(base64Full).split(',')[1];
        combinedFingerprints += `${file.name}_${file.size}_${base64Data.slice(0, 200)}`;
        parts.push({
          inlineData: {
            mimeType: file.type || 'image/png',
            data: base64Data
          }
        });
      }

      const fingerprint = computeDocumentFingerprint(combinedFingerprints);
      const todayISO = getJakartaTodayISO();

      const systemPrompt = `Anda adalah AI Financial Document Scanner spesialis bisnis FnB UMKM "macha.go".
Analisis gambar/dokumen yang diunggah owner dan ekstrak data keuangan secara AKURAT dalam format JSON.
ATURAN KETAT:
1. Jangan pernah mengarang angka! Jika teks buram/terpotong/tidak terbaca, isi angka dengan 0 dan beri confidence < 70 serta catatan di field "notes".
2. Untuk foto fisik bahan baku tanpa tulisan berat/jumlah, JANGAN menebak berat; set qty: 0 dan confidence: 50.
3. Klasifikasikan dokumen ke salah satu dari 9 kategori persis:
   "Sales Report", "Purchase Receipt", "Supplier Invoice", "Product Menu", "Price List", "Inventory / Stock Report", "Expense Receipt", "Bank / Payment Statement", "Other Business Documents".
4. Jika hint kategori diberikan (${hintCategory}), pertimbangkan namun tetap gunakan bukti visual dokumen.
5. Gunakan format tanggal YYYY-MM-DD (default hari ini ${todayISO} jika tahun/tanggal tidak tercantum).
6. Untuk channel penjualan gunakan: "offline", "grabfood", "gofood", "shopeefood", "whatsapp", atau "other".
7. Untuk metode pembayaran gunakan: "cash", "qris", "transfer", "ewallet", atau "credit".
8. Untuk pembelian bahan, deteksi status pengiriman/penerimaan: "Received" (sudah diterima/selesai) atau "Processing" (masih diproses/belum dikirim).`;

      const userPrompt = `Ekstrak seluruh informasi transaksi/item dari ${files.length} dokumen ini ke JSON terstruktur sesuai schema.`;

      setScanProgressText('AI Vision sedang menganalisis teks, angka & item transaksi...');
      const apiRes = await callGeminiWithRetry({
        contents: [{ role: 'user', parts: [{ text: userPrompt }, ...parts] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              documentType: { type: 'STRING' },
              menuOwnerType: { type: 'STRING', description: 'internal atau competitor jika dokumen adalah Product Menu / Price List' },
              referenceNumber: { type: 'STRING' },
              transactionDate: { type: 'STRING' },
              merchantOrSupplier: { type: 'STRING' },
              detectedChannel: { type: 'STRING' },
              paymentMethod: { type: 'STRING' },
              deliveryOrOrderStatus: { type: 'STRING', description: 'Received atau Processing' },
              confidence: { type: 'NUMBER' },
              subtotalAmount: { type: 'NUMBER' },
              discountAmount: { type: 'NUMBER' },
              shippingCost: { type: 'NUMBER' },
              platformCommissionTotal: { type: 'NUMBER' },
              platformSubsidyTotal: { type: 'NUMBER' },
              otherFeesTotal: { type: 'NUMBER' },
              totalAmount: { type: 'NUMBER' },
              summaryNote: { type: 'STRING' },
              items: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    name: { type: 'STRING' },
                    variant: { type: 'STRING' },
                    qty: { type: 'NUMBER' },
                    unit: { type: 'STRING' },
                    unitPrice: { type: 'NUMBER' },
                    discount: { type: 'NUMBER' },
                    platformCommission: { type: 'NUMBER' },
                    platformSubsidy: { type: 'NUMBER' },
                    otherFees: { type: 'NUMBER' },
                    subtotal: { type: 'NUMBER' },
                    amount: { type: 'NUMBER' },
                    expenseCategory: { type: 'STRING' },
                    txType: { type: 'STRING' },
                    confidence: { type: 'NUMBER' }
                  }
                }
              }
            },
            required: ['documentType', 'confidence', 'items']
          }
        }
      });

      const rawText = apiRes?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) throw new Error('Respons AI kosong. Pastikan gambar jelas dan coba lagi.');
      const parsed = JSON.parse(rawText);

      const docRecord = enrichWithDatabaseMatching({
        id: generateId('UPL'),
        uploadedAt: `${getJakartaTodayISO()} ${getJakartaNowTime()}`,
        fileNames: files.map(f => f.name).join(', '),
        fileCount: files.length,
        previewImage: previewDataUrl,
        fingerprint,
        isDemoScan: false,
        status: 'Berhasil dibaca',
        ...parsed,
        transactionDate: parsed.transactionDate || todayISO,
      });

      setActiveDoc(docRecord);
      setSubTab('review');
      persistState(prev => ({
        ...prev,
        uploadedDocs: [docRecord, ...(prev.uploadedDocs || [])]
      }));

      if (docRecord.duplicateReasons.length > 0) {
        showToast('Dokumen kemungkinan duplikat! Harap periksa peringatan sebelum menyimpan.', 'warning');
      } else if (docRecord.validationStatus === 'Perlu diperiksa') {
        showToast('Ada data yang perlu diperiksa (confidence rendah). Silakan koreksi di tabel.', 'warning');
      } else {
        showToast(`Berhasil dibaca: ${docRecord.documentType} (${docRecord.items.length} baris item).`);
      }
    } catch (err) {
      const failDoc = {
        id: generateId('UPL'),
        uploadedAt: `${getJakartaTodayISO()} ${getJakartaNowTime()}`,
        fileNames: files.map(f => f.name).join(', '),
        documentType: 'Other Business Documents',
        confidence: 0,
        status: 'Gagal diproses',
        validationStatus: 'Gagal diproses',
        summaryNote: err.message || 'Gagal membaca dokumen.',
        items: []
      };
      persistState(prev => ({
        ...prev,
        uploadedDocs: [failDoc, ...(prev.uploadedDocs || [])]
      }));
      showToast(`Gagal diproses: ${err.message}`, 'danger');
    } finally {
      setIsScanning(false);
      setScanProgressText('');
    }
  };

  // Built-in Labeled DEMO Sample Scans for instant testing
  const loadDemoSampleScan = (sampleKind) => {
    setOverrideDuplicate(false);
    const todayISO = getJakartaTodayISO();
    let sample = null;

    if (sampleKind === 'sales') {
      sample = {
        id: generateId('UPL'),
        uploadedAt: `${todayISO} ${getJakartaNowTime()}`,
        fileNames: 'DEMO_ShopeeFood_Merchant_Report.png',
        fileCount: 1,
        fingerprint: `DEMO-SALES-${Date.now()}`,
        isDemoScan: true,
        status: 'Berhasil dibaca',
        documentType: 'Sales Report',
        referenceNumber: `SF-${Math.floor(100000 + Math.random() * 900000)}`,
        transactionDate: todayISO,
        merchantOrSupplier: 'ShopeeFood Merchant Portal',
        detectedChannel: 'shopeefood',
        paymentMethod: 'ewallet',
        confidence: 96,
        shippingCost: 0,
        summaryNote: '[DATA DEMO] Ekstraksi ringkasan pesanan ShopeeFood harian.',
        items: [
          { name: 'Signature Matcha Latte 14oz', qty: 8, unit: 'Cup', unitPrice: 34000, discount: 12000, platformCommission: 52000, platformSubsidy: 6000, otherFees: 0, confidence: 98 },
          { name: 'Cloud Coconut Matcha', qty: 5, unit: 'Cup', unitPrice: 36000, discount: 0, platformCommission: 36000, platformSubsidy: 0, otherFees: 0, confidence: 95 },
          { name: 'Belgian Chocolate Matcha', qty: 4, unit: 'Cup', unitPrice: 38000, discount: 8000, platformCommission: 28800, platformSubsidy: 4000, otherFees: 0, confidence: 94 },
        ]
      };
    } else if (sampleKind === 'purchase') {
      sample = {
        id: generateId('UPL'),
        uploadedAt: `${todayISO} ${getJakartaNowTime()}`,
        fileNames: 'DEMO_Invoice_Uji_Matcha_Import.png',
        fileCount: 1,
        fingerprint: `DEMO-PUR-${Date.now()}`,
        isDemoScan: true,
        status: 'Berhasil dibaca',
        documentType: 'Supplier Invoice',
        referenceNumber: `INV-UJI-${Math.floor(1000 + Math.random() * 9000)}`,
        transactionDate: todayISO,
        merchantOrSupplier: 'Uji Matcha Direct Import',
        paymentMethod: 'transfer',
        deliveryOrOrderStatus: 'Received',
        confidence: 97,
        discountAmount: 0,
        shippingCost: 25000,
        otherFeesTotal: 0,
        totalAmount: 1050000,
        summaryNote: '[DATA DEMO] Invoice pembelian Premium Matcha 1 kg (kenaikan harga dari Rp985.000 menjadi Rp1.050.000).',
        items: [
          { name: 'Premium Matcha Powder', qty: 1000, unit: 'gram', unitPrice: 1025, subtotal: 1025000, confidence: 98 },
        ]
      };
    } else if (sampleKind === 'menu') {
      sample = {
        id: generateId('UPL'),
        uploadedAt: `${todayISO} ${getJakartaNowTime()}`,
        fileNames: 'DEMO_Foto_Menu_macha_go.png',
        fileCount: 1,
        fingerprint: `DEMO-MENU-${Date.now()}`,
        isDemoScan: true,
        status: 'Berhasil dibaca',
        documentType: 'Product Menu',
        menuOwnerType: 'internal',
        transactionDate: todayISO,
        merchantOrSupplier: 'macha.go Menu Board',
        confidence: 95,
        summaryNote: '[DATA DEMO] Pemindaian daftar harga menu minuman & evaluasi margin terhadap HPP aktual.',
        items: [
          { name: 'Signature Matcha Latte 14oz', qty: 1, unit: 'Cup', unitPrice: 22000, confidence: 97 },
          { name: 'Cloud Coconut Matcha', qty: 1, unit: 'Cup', unitPrice: 30000, confidence: 96 },
          { name: 'Hojicha Roasted Latte (Menu Baru)', qty: 1, unit: 'Cup', unitPrice: 29000, confidence: 91 },
        ]
      };
    } else if (sampleKind === 'expense') {
      sample = {
        id: generateId('UPL'),
        uploadedAt: `${todayISO} ${getJakartaNowTime()}`,
        fileNames: 'DEMO_Struk_Perlengkapan_Bar.png',
        fileCount: 1,
        fingerprint: `DEMO-EXP-${Date.now()}`,
        isDemoScan: true,
        status: 'Berhasil dibaca',
        documentType: 'Expense Receipt',
        referenceNumber: `STRUK-${Math.floor(1000 + Math.random() * 9000)}`,
        transactionDate: todayISO,
        merchantOrSupplier: 'Superindo Surabaya',
        paymentMethod: 'qris',
        confidence: 94,
        totalAmount: 185000,
        summaryNote: '[DATA DEMO] Struk pembelian tisu bar, sabun food-grade, dan sarung tangan.',
        items: [
          { name: 'Perlengkapan Kebersihan & Tisu Bar', amount: 185000, expenseCategory: 'Cleaning Supplies', txType: 'Operating Expense', confidence: 95 }
        ]
      };
    }

    const enriched = enrichWithDatabaseMatching(sample);
    setActiveDoc(enriched);
    setSubTab('review');
    persistState(prev => ({
      ...prev,
      uploadedDocs: [enriched, ...(prev.uploadedDocs || [])]
    }));
    showToast(`Contoh scan (${enriched.documentType}) siap direview & dikonfirmasi!`);
  };

  // Owner Approval Handler -> Commits validated data to Sales / Purchasing / Inventory / Menu / Expenses
  const handleApproveAndCommit = () => {
    if (!activeDoc) return;
    if (activeDoc.duplicateReasons?.length > 0 && !overrideDuplicate) {
      showToast('Centang konfirmasi "Tetap simpan meski terdeteksi duplikat" terlebih dahulu.', 'warning');
      return;
    }

    const docType = activeDoc.documentType;
    const txDate = activeDoc.transactionDate || getJakartaTodayISO();

    if (docType === 'Sales Report') {
      let recordedCount = 0;
      activeDoc.items.forEach(row => {
        if (!row.matchedProductId || (Number(row.qty) || 0) <= 0) return;
        const gross = (Number(row.qty) || 0) * (Number(row.unitPrice) || 0);
        const netBeforeFee = Math.max(0, gross - (Number(row.discount) || 0) + (Number(row.platformSubsidy) || 0));
        const totalFee = (Number(row.platformCommission) || 0) + (Number(row.otherFees) || 0);
        const effectiveFeeRate = netBeforeFee > 0 ? (totalFee / netBeforeFee) * 100 : 0;

        onRecordSale({
          date: txDate,
          productId: row.matchedProductId,
          qty: Number(row.qty),
          channel: row.channel || activeDoc.detectedChannel || 'offline',
          price: Number(row.unitPrice),
          discount: Math.max(0, (Number(row.discount) || 0) - (Number(row.platformSubsidy) || 0)),
          paymentMethod: activeDoc.paymentMethod || 'ewallet',
          feeRate: Number(effectiveFeeRate.toFixed(2)),
          notes: `AI Scan (${activeDoc.fileNames}) ${activeDoc.referenceNumber ? '#' + activeDoc.referenceNumber : ''}`
        });
        recordedCount++;
      });
      if (recordedCount === 0) {
        showToast('Pastikan setiap baris memiliki Produk yang cocok dan Qty > 0.', 'warning');
        return;
      }
    } else if (docType === 'Purchase Receipt' || docType === 'Supplier Invoice') {
      const isReceived = (activeDoc.deliveryOrOrderStatus || 'Received') === 'Received';
      let createdNewIngs = [];

      activeDoc.items.forEach((row, idx) => {
        let targetIngId = row.matchedIngredientId;
        const qty = Number(row.qty) || 0;
        const unit = row.unit || 'gram';
        const lineSubtotal = Number(row.subtotal) || (qty * (Number(row.unitPrice) || 0));
        const shippingShare = idx === 0 ? (Number(activeDoc.shippingCost) || 0) : 0;

        // Create new ingredient if owner chose "Buat Bahan Baru"
        if (!targetIngId && row.name) {
          const newId = generateId('ING');
          const conv = UNIT_CONVERSIONS[unit] || { base: 'pcs', factor: 1 };
          const totalBase = Math.max(1, qty * conv.factor);
          const unitCost = (lineSubtotal + shippingShare) / totalBase;
          createdNewIngs.push({
            id: newId,
            name: row.name,
            category: row.newIngredientCategory || 'Bahan Baku Utama',
            purchasePrice: lineSubtotal + shippingShare,
            purchaseQty: qty || 1,
            purchaseUnit: unit,
            baseUnit: conv.base,
            conversionFactor: conv.factor,
            costPerBaseUnit: Number(unitCost.toFixed(4)),
            currentStock: 0,
            minStock: 100,
            supplierId: '',
            lastPurchaseDate: txDate,
            expiryDate: ''
          });
          targetIngId = newId;
        }

        if (targetIngId && qty > 0) {
          if (isReceived) {
            onRecordPurchase({
              date: txDate,
              supplierName: activeDoc.merchantOrSupplier || 'Supplier Scan AI',
              ingredientId: targetIngId,
              qty,
              unit,
              purchasePrice: lineSubtotal,
              discount: idx === 0 ? (Number(activeDoc.discountAmount) || 0) : 0,
              shippingCost: shippingShare,
              additionalCost: idx === 0 ? (Number(activeDoc.otherFeesTotal) || 0) : 0,
              paymentStatus: activeDoc.paymentMethod === 'credit' ? 'Unpaid' : 'Paid',
              paymentMethod: activeDoc.paymentMethod || 'transfer',
              notes: `AI Scan Invoice ${activeDoc.referenceNumber || activeDoc.fileNames}`
            });
          } else {
            // Order still processing -> log purchase as Unpaid/Processing WITHOUT adding stock
            const purId = generateId('PUR');
            persistState(prev => ({
              ...prev,
              purchases: [{
                id: purId,
                date: txDate,
                supplierName: activeDoc.merchantOrSupplier || 'Supplier Scan AI',
                ingredientId: targetIngId,
                ingredientName: row.matchedIngredientName || row.name,
                qty,
                unit,
                baseQtyAdded: 0,
                purchasePrice: lineSubtotal,
                discount: 0,
                shippingCost: shippingShare,
                additionalCost: 0,
                totalPurchase: lineSubtotal + shippingShare,
                unitCost: 0,
                paymentStatus: 'Processing (Belum Diterima)',
                paidAmount: 0,
                paymentMethod: activeDoc.paymentMethod || 'transfer',
                notes: 'Pesanan masih diproses — stok belum ditambahkan.'
              }, ...prev.purchases]
            }));
          }
        }
      });

      if (createdNewIngs.length > 0) {
        persistState(prev => ({ ...prev, ingredients: [...createdNewIngs, ...prev.ingredients] }));
      }
      if (!isReceived) {
        showToast('Pembelian dicatat berstatus "Diproses" — stok belum ditambahkan sampai barang diterima.', 'warning');
      }
    } else if (docType === 'Product Menu' || docType === 'Price List') {
      if (activeDoc.menuOwnerType === 'competitor') {
        const compItems = activeDoc.items.map(r => ({
          id: generateId('CMP'),
          competitorName: activeDoc.merchantOrSupplier || 'Kompetitor',
          productName: r.name,
          price: Number(r.unitPrice) || 0,
          date: txDate,
          notes: `Hasil Scan ${activeDoc.fileNames}`
        }));
        persistState(prev => ({
          ...prev,
          competitorPrices: [...compItems, ...(prev.competitorPrices || [])]
        }));
        showToast(`${compItems.length} harga kompetitor disimpan terpisah (tidak dicampur ke produk internal).`);
      } else {
        // Internal macha.go Menu: update price or add new product
        persistState(prev => {
          let updatedProds = [...prev.products];
          activeDoc.items.forEach(r => {
            if (r.matchedProductId) {
              updatedProds = updatedProds.map(p => p.id === r.matchedProductId ? {
                ...p,
                prices: { ...p.prices, offline: Number(r.unitPrice) || p.prices.offline }
              } : p);
            } else if (r.name) {
              updatedProds.unshift({
                id: generateId('PRD'),
                name: r.name,
                sku: `MG-AI-${String(updatedProds.length + 1).padStart(3, '0')}`,
                category: 'Beverage',
                unitLabel: r.unit || 'Cup',
                status: 'Active',
                description: 'Ditambahkan otomatis dari AI Menu Scanner (lengkapi resep HPP).',
                otherVariableCost: 300,
                competitorPrice: 0,
                prices: { offline: Number(r.unitPrice) || 0, whatsapp: Number(r.unitPrice) || 0, grabfood: Math.round((Number(r.unitPrice) || 0) * 1.25), gofood: Math.round((Number(r.unitPrice) || 0) * 1.25), shopeefood: Math.round((Number(r.unitPrice) || 0) * 1.2), other: Number(r.unitPrice) || 0 },
                recipe: []
              });
            }
          });
          return { ...prev, isInitialized: true, products: updatedProds };
        });
        showToast('Harga & menu macha.go berhasil diperbarui dari hasil scan!');
      }
    } else if (docType === 'Inventory / Stock Report') {
      const moves = [];
      persistState(prev => {
        const nextIngs = prev.ingredients.map(ing => {
          const row = activeDoc.items.find(r => r.matchedIngredientId === ing.id);
          if (!row) return ing;
          const phys = Number(row.qty) || 0;
          const diff = phys - (Number(ing.currentStock) || 0);
          if (diff !== 0) {
            moves.push({
              id: generateId('STK'),
              date: txDate,
              ingredientId: ing.id,
              ingredientName: ing.name,
              type: 'AI Stock Opname',
              qtyChange: Number(diff.toFixed(4)),
              unit: ing.baseUnit,
              reason: `AI Scan Stock Opname (${activeDoc.fileNames})`,
              refId: activeDoc.id
            });
          }
          return { ...ing, currentStock: phys };
        });
        return { ...prev, ingredients: nextIngs, stockMovements: [...moves, ...prev.stockMovements] };
      });
      showToast('Stok fisik hasil scan opname berhasil disinkronkan ke Inventory!');
    } else {
      // Expense Receipt / Bank Statement / Other
      activeDoc.items.forEach(row => {
        const amt = Number(row.amount) || Number(row.subtotal) || Number(activeDoc.totalAmount) || 0;
        if (amt <= 0) return;
        onRecordExpense({
          date: txDate,
          txType: row.txType || 'Operating Expense',
          expenseGroup: 'Variable Expenses',
          category: row.expenseCategory || 'Other',
          description: `${row.name || activeDoc.merchantOrSupplier || 'Pengeluaran Scan AI'}`,
          amount: amt,
          paymentMethod: activeDoc.paymentMethod || 'qris',
          notes: `AI Scan (${activeDoc.fileNames})`
        });
      });
    }

    // Mark document as Approved / Saved in Audit History
    const savedDoc = { ...activeDoc, status: 'Berhasil disimpan', validationStatus: 'Terkonfirmasi Owner' };
    setActiveDoc(savedDoc);
    persistState(prev => ({
      ...prev,
      uploadedDocs: (prev.uploadedDocs || []).map(d => d.id === savedDoc.id ? savedDoc : d)
    }));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold text-[#5E1928]">Smart Upload & AI Document Scanner</h1>
            <Badge variant="pink">macha.go AI Vision</Badge>
          </div>
          <p className="text-sm text-[#6B6466] mt-0.5">
            Cukup foto atau unggah screenshot penjualan, nota pembelian, daftar menu, atau struk pengeluaran. AI membaca, mencocokkan database, dan menyiapkan pembukuan otomatis.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'upload', label: '1. Upload & Scan' },
            { id: 'review', label: `2. Preview & Validasi ${activeDoc ? '(1)' : ''}` },
            { id: 'history', label: `3. Riwayat Dokumen (${(data.uploadedDocs || []).length})` },
            { id: 'competitors', label: `Harga Kompetitor (${(data.competitorPrices || []).length})` },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                subTab === t.id ? 'bg-[#5E1928] text-white' : 'bg-white text-[#5E1928] border border-[#E5E0D8] hover:bg-[#FADADD]/40'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: UPLOAD & SHORTCUTS */}
      {subTab === 'upload' && (
        <div className="space-y-6">
          {/* Quick-Scan Category Shortcuts */}
          <div className="bg-white p-4 rounded-2xl border border-[#F1EFEA] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#5E1928] mr-1">Mode Deteksi:</span>
              {[
                { id: 'AUTO', label: 'Otomatis (AI Detect)' },
                { id: 'Sales Report', label: 'Scan Sales' },
                { id: 'Purchase Receipt', label: 'Scan Purchase' },
                { id: 'Product Menu', label: 'Scan Menu' },
                { id: 'Expense Receipt', label: 'Scan Expense' },
                { id: 'Inventory / Stock Report', label: 'Scan Inventory' },
              ].map(sc => (
                <button
                  key={sc.id}
                  onClick={() => setHintCategory(sc.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    hintCategory === sc.id
                      ? 'bg-[#5E1928] text-white'
                      : 'bg-[#FAF7F2] text-[#5E1928] hover:bg-[#FADADD]/50'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#3D6B52] bg-[#E6F2EC] px-3 py-1 rounded-full">
              <span className="w-2 h-2 rounded-full bg-[#3D6B52]" /> Gemini Vision AI Siap
            </div>
          </div>

          {/* Drag & Drop Upload Zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              processFilesWithGemini(e.dataTransfer.files);
            }}
            className={`p-8 sm:p-12 rounded-3xl border-2 border-dashed text-center transition-all ${
              dragActive
                ? 'border-[#5E1928] bg-[#FADADD]/40'
                : 'border-[#E89EB8] bg-white hover:bg-[#FAF7F2]/60'
            }`}
          >
            {isScanning ? (
              <div className="py-6 space-y-3">
                <RefreshCw className="w-10 h-10 text-[#5E1928] animate-spin mx-auto" />
                <h3 className="text-base font-extrabold text-[#5E1928]">{scanProgressText || 'Memproses dokumen...'}</h3>
                <p className="text-xs text-[#6B6466]">AI sedang mengenali jenis dokumen, mengekstrak angka, dan mencocokkan database macha.go.</p>
              </div>
            ) : (
              <div className="space-y-4 max-w-xl mx-auto">
                <div className="w-14 h-14 rounded-2xl bg-[#FADADD] text-[#5E1928] flex items-center justify-center mx-auto shadow-xs">
                  <Upload className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-[#5E1928]">
                    Tarik & Lepas Foto / Screenshot / PDF di Sini
                  </h3>
                  <p className="text-xs text-[#6B6466] mt-1">
                    Mendukung multi-upload sekaligus: JPG, JPEG, PNG, WEBP, PDF (ShopeeFood, GrabFood, GoFood, WhatsApp Order, Nota Supplier, Foto Menu, Struk Belanja).
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-3">
                  <label className="px-5 py-2.5 rounded-xl bg-[#5E1928] hover:bg-[#4A121E] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-2 shadow-sm">
                    <Paperclip className="w-4 h-4 text-[#F8C8DC]" /> Pilih File dari Perangkat
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) => processFilesWithGemini(e.target.files)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* One-Click Labeled DEMO Sample Scans for Owner Testing */}
          <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-extrabold text-[#5E1928] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#7A1F33]" /> Simulasi Contoh Dokumen (Label: DATA DEMO)
                </h4>
                <p className="text-xs text-[#6B6466]">
                  Uji alur ekstraksi AI → pencocokan HPP/stok → konfirmasi owner dengan 1 klik sebelum mengunggah foto asli Anda.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <button
                onClick={() => loadDemoSampleScan('sales')}
                className="p-3.5 rounded-xl bg-[#FAF7F2] hover:bg-[#FADADD]/40 border border-[#E5E0D8] text-left space-y-1 transition-all"
              >
                <Badge variant="pink">DEMO • Sales Report</Badge>
                <div className="font-bold text-[#231F20] pt-1">Contoh Laporan ShopeeFood</div>
                <div className="text-[11px] text-[#6B6466]">3 menu matcha, komisi platform & potongan stok otomatis</div>
              </button>
              <button
                onClick={() => loadDemoSampleScan('purchase')}
                className="p-3.5 rounded-xl bg-[#FAF7F2] hover:bg-[#FADADD]/40 border border-[#E5E0D8] text-left space-y-1 transition-all"
              >
                <Badge variant="burgundy">DEMO • Supplier Invoice</Badge>
                <div className="font-bold text-[#231F20] pt-1">Contoh Invoice Matcha 1 kg</div>
                <div className="text-[11px] text-[#6B6466]">Deteksi kenaikan harga bahan +6,6% & update HPP</div>
              </button>
              <button
                onClick={() => loadDemoSampleScan('menu')}
                className="p-3.5 rounded-xl bg-[#FAF7F2] hover:bg-[#FADADD]/40 border border-[#E5E0D8] text-left space-y-1 transition-all"
              >
                <Badge variant="warning">DEMO • Menu & Pricing</Badge>
                <div className="font-bold text-[#231F20] pt-1">Contoh Foto Daftar Menu</div>
                <div className="text-[11px] text-[#6B6466]">Evaluasi harga jual vs HPP aktual & margin kesehatan</div>
              </button>
              <button
                onClick={() => loadDemoSampleScan('expense')}
                className="p-3.5 rounded-xl bg-[#FAF7F2] hover:bg-[#FADADD]/40 border border-[#E5E0D8] text-left space-y-1 transition-all"
              >
                <Badge variant="neutral">DEMO • Expense Receipt</Badge>
                <div className="font-bold text-[#231F20] pt-1">Contoh Nota Pengeluaran</div>
                <div className="text-[11px] text-[#6B6466]">Deteksi kategori Cleaning Supplies & jurnal kas</div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: EDITABLE PREVIEW, VALIDATION & OWNER APPROVAL */}
      {subTab === 'review' && (
        <div className="space-y-5">
          {!activeDoc ? (
            <div className="bg-white p-10 rounded-2xl border border-[#F1EFEA] text-center space-y-2">
              <ScanLine className="w-10 h-10 text-[#7A1F33]/40 mx-auto" />
              <h3 className="font-bold text-[#5E1928]">Belum ada dokumen yang sedang direview</h3>
              <p className="text-xs text-[#6B6466]">Unggah dokumen pada tab "1. Upload & Scan" atau pilih salah satu contoh scan.</p>
            </div>
          ) : (
            <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-5 shadow-xs">
              {/* Top Document Metadata & Confidence Banner */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#F1EFEA]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="burgundy">{activeDoc.documentType}</Badge>
                    {activeDoc.isDemoScan && <Badge variant="warning">DATA DEMO</Badge>}
                    <Badge variant={activeDoc.confidence >= 85 ? 'success' : 'warning'}>
                      Keyakinan AI: {activeDoc.confidence}%
                    </Badge>
                    <Badge variant={
                      activeDoc.validationStatus === 'Terkonfirmasi Owner' ? 'success'
                        : activeDoc.validationStatus === 'Duplikat terdeteksi' ? 'danger'
                        : activeDoc.validationStatus === 'Perlu diperiksa' ? 'warning'
                        : 'pink'
                    }>
                      {activeDoc.validationStatus}
                    </Badge>
                  </div>
                  <h2 className="text-base font-extrabold text-[#231F20]">
                    File: {activeDoc.fileNames} {activeDoc.referenceNumber ? `• Ref: ${activeDoc.referenceNumber}` : ''}
                  </h2>
                  {activeDoc.summaryNote && (
                    <p className="text-xs text-[#6B6466]">{activeDoc.summaryNote}</p>
                  )}
                </div>

                {/* Editable Header Fields */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-[#6B6466]">Kategori Dokumen</label>
                    <select
                      value={activeDoc.documentType}
                      onChange={e => setActiveDoc(enrichWithDatabaseMatching({ ...activeDoc, documentType: e.target.value }))}
                      className="px-2.5 py-1.5 rounded-xl border border-[#E5E0D8] font-bold text-[#5E1928]"
                    >
                      {DOC_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-[#6B6466]">Tanggal Transaksi</label>
                    <input
                      type="date"
                      value={activeDoc.transactionDate || getJakartaTodayISO()}
                      onChange={e => setActiveDoc({ ...activeDoc, transactionDate: e.target.value })}
                      className="px-2.5 py-1.5 rounded-xl border border-[#E5E0D8]"
                    />
                  </div>
                  {(activeDoc.documentType === 'Purchase Receipt' || activeDoc.documentType === 'Supplier Invoice') && (
                    <div>
                      <label className="block text-[10px] font-bold text-[#6B6466]">Status Barang</label>
                      <select
                        value={activeDoc.deliveryOrOrderStatus || 'Received'}
                        onChange={e => setActiveDoc({ ...activeDoc, deliveryOrOrderStatus: e.target.value })}
                        className="px-2.5 py-1.5 rounded-xl border border-[#E5E0D8] font-bold"
                      >
                        <option value="Received">Diterima (Tambah Stok)</option>
                        <option value="Processing">Diproses (Belum Tambah Stok)</option>
                      </select>
                    </div>
                  )}
                  {(activeDoc.documentType === 'Product Menu' || activeDoc.documentType === 'Price List') && (
                    <div>
                      <label className="block text-[10px] font-bold text-[#6B6466]">Milik Menu</label>
                      <select
                        value={activeDoc.menuOwnerType || 'internal'}
                        onChange={e => setActiveDoc({ ...activeDoc, menuOwnerType: e.target.value })}
                        className="px-2.5 py-1.5 rounded-xl border border-[#E5E0D8] font-bold"
                      >
                        <option value="internal">Menu Internal macha.go</option>
                        <option value="competitor">Menu Kompetitor (Bandingkan)</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Duplicate Warning Banner */}
              {activeDoc.duplicateReasons?.length > 0 && (
                <div className="p-4 rounded-2xl bg-[#FDE8E8] border border-[#A62B2B] text-xs text-[#9B1C1C] space-y-2">
                  <div className="font-extrabold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> PERINGATAN: DOKUMEN KEMUNGKINAN DUPLIKAT
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {activeDoc.duplicateReasons.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                  <label className="inline-flex items-center gap-2 font-bold pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overrideDuplicate}
                      onChange={e => setOverrideDuplicate(e.target.checked)}
                      className="accent-[#A62B2B]"
                    />
                    Saya sadar dan tetap ingin menyimpan transaksi ini
                  </label>
                </div>
              )}

              {/* Price Hike Alert for Supplier Invoice */}
              {(activeDoc.documentType === 'Purchase Receipt' || activeDoc.documentType === 'Supplier Invoice') && (
                <div className="space-y-2">
                  {activeDoc.items.map((row, idx) => {
                    const ing = data.ingredients.find(i => i.id === row.matchedIngredientId);
                    if (!ing) return null;
                    const factor = UNIT_CONVERSIONS[row.unit]?.factor || 1;
                    const newUnitCost = ((Number(row.subtotal) || 0) / Math.max(1, (Number(row.qty) || 1) * factor));
                    const diff = newUnitCost - ing.costPerBaseUnit;
                    const pct = ing.costPerBaseUnit > 0 ? (diff / ing.costPerBaseUnit) * 100 : 0;
                    if (Math.abs(pct) < 0.5) return null;
                    return (
                      <div key={idx} className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                        diff > 0 ? 'bg-[#FEF3DC] text-[#8F5C0A]' : 'bg-[#E6F2EC] text-[#2D543F]'
                      }`}>
                        <TrendingUp className="w-4 h-4 shrink-0" />
                        <span>
                          Harga <strong>{ing.name}</strong> mengalami {diff > 0 ? 'kenaikan' : 'penurunan'} {formatIDR(Math.abs(diff), true)}/{ing.baseUnit} ({diff > 0 ? '+' : ''}{formatNumber(pct, 1)}%) dibandingkan pembelian sebelumnya ({formatIDR(ing.costPerBaseUnit, true)}/{ing.baseUnit}).
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Interactive Editable Extraction Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FAF7F2] border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                      <th className="py-2.5 px-3">Item Terbaca AI</th>
                      <th className="py-2.5 px-3">Cocokkan Database</th>
                      {activeDoc.documentType === 'Sales Report' && (
                        <>
                          <th className="py-2.5 px-3">Channel</th>
                          <th className="py-2.5 px-3">Qty</th>
                          <th className="py-2.5 px-3">Harga</th>
                          <th className="py-2.5 px-3">Diskon / Subsidi</th>
                          <th className="py-2.5 px-3">Komisi</th>
                          <th className="py-2.5 px-3">Net Settlement</th>
                        </>
                      )}
                      {(activeDoc.documentType === 'Purchase Receipt' || activeDoc.documentType === 'Supplier Invoice') && (
                        <>
                          <th className="py-2.5 px-3">Qty</th>
                          <th className="py-2.5 px-3">Satuan</th>
                          <th className="py-2.5 px-3">Subtotal (Rp)</th>
                          <th className="py-2.5 px-3">Cost / Satuan Dasar</th>
                        </>
                      )}
                      {(activeDoc.documentType === 'Product Menu' || activeDoc.documentType === 'Price List') && (
                        <>
                          <th className="py-2.5 px-3">Harga Menu</th>
                          <th className="py-2.5 px-3">HPP Aktual</th>
                          <th className="py-2.5 px-3">Gross Margin</th>
                          <th className="py-2.5 px-3">Evaluasi & Rekomendasi AI</th>
                        </>
                      )}
                      {(activeDoc.documentType === 'Inventory / Stock Report') && (
                        <>
                          <th className="py-2.5 px-3">Stok Sistem</th>
                          <th className="py-2.5 px-3">Stok Fisik Scan</th>
                          <th className="py-2.5 px-3">Selisih</th>
                        </>
                      )}
                      {['Expense Receipt', 'Bank / Payment Statement', 'Other Business Documents'].includes(activeDoc.documentType) && (
                        <>
                          <th className="py-2.5 px-3">Klasifikasi</th>
                          <th className="py-2.5 px-3">Kategori</th>
                          <th className="py-2.5 px-3">Nominal (Rp)</th>
                        </>
                      )}
                      <th className="py-2.5 px-2">Conf.</th>
                      <th className="py-2.5 px-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1EFEA]">
                    {activeDoc.items.map((row, idx) => {
                      const updateRow = (patch) => {
                        const nextItems = activeDoc.items.map((item, i) => i === idx ? { ...item, ...patch } : item);
                        setActiveDoc({ ...activeDoc, items: nextItems });
                      };

                      return (
                        <tr key={row.rowId || idx} className={row.confidence < 80 ? 'bg-[#FEF3DC]/40' : ''}>
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={row.name || ''}
                              onChange={e => updateRow({ name: e.target.value })}
                              className="w-40 px-2 py-1 rounded-lg border border-[#E5E0D8] font-semibold"
                            />
                          </td>

                          {/* Database Matching Column */}
                          <td className="py-2.5 px-3">
                            {(activeDoc.documentType === 'Sales Report' || activeDoc.documentType === 'Product Menu' || activeDoc.documentType === 'Price List') ? (
                              <select
                                value={row.matchedProductId || ''}
                                onChange={e => updateRow({ matchedProductId: e.target.value })}
                                className="w-44 px-2 py-1 rounded-lg border border-[#E5E0D8] text-xs"
                              >
                                <option value="">+ Buat Produk Baru</option>
                                {data.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                              </select>
                            ) : (activeDoc.documentType === 'Purchase Receipt' || activeDoc.documentType === 'Supplier Invoice' || activeDoc.documentType === 'Inventory / Stock Report') ? (
                              <select
                                value={row.matchedIngredientId || ''}
                                onChange={e => updateRow({ matchedIngredientId: e.target.value })}
                                className="w-44 px-2 py-1 rounded-lg border border-[#E5E0D8] text-xs"
                              >
                                <option value="">+ Buat Bahan Baru</option>
                                {data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                              </select>
                            ) : (
                              <span className="text-[#6B6466]">{activeDoc.merchantOrSupplier || 'Umum'}</span>
                            )}
                          </td>

                          {/* Sales Columns */}
                          {activeDoc.documentType === 'Sales Report' && (() => {
                            const gross = (Number(row.qty) || 0) * (Number(row.unitPrice) || 0);
                            const netSettle = gross - (Number(row.discount) || 0) + (Number(row.platformSubsidy) || 0) - (Number(row.platformCommission) || 0) - (Number(row.otherFees) || 0);
                            return (
                              <>
                                <td className="py-2.5 px-3">
                                  <select value={row.channel} onChange={e => updateRow({ channel: e.target.value })} className="px-2 py-1 rounded-lg border">
                                    {data.settings.channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                  </select>
                                </td>
                                <td className="py-2.5 px-3">
                                  <input type="number" step="any" value={row.qty} onChange={e => updateRow({ qty: Number(e.target.value) })} className="w-16 px-2 py-1 rounded-lg border font-bold" />
                                </td>
                                <td className="py-2.5 px-3">
                                  <input type="number" value={row.unitPrice} onChange={e => updateRow({ unitPrice: Number(e.target.value) })} className="w-24 px-2 py-1 rounded-lg border" />
                                </td>
                                <td className="py-2.5 px-3">
                                  <input type="number" value={row.discount} onChange={e => updateRow({ discount: Number(e.target.value) })} className="w-20 px-2 py-1 rounded-lg border" />
                                </td>
                                <td className="py-2.5 px-3">
                                  <input type="number" value={row.platformCommission} onChange={e => updateRow({ platformCommission: Number(e.target.value) })} className="w-20 px-2 py-1 rounded-lg border" />
                                </td>
                                <td className="py-2.5 px-3 font-extrabold text-[#5E1928]">{formatIDR(netSettle)}</td>
                              </>
                            );
                          })()}

                          {/* Purchase Columns */}
                          {(activeDoc.documentType === 'Purchase Receipt' || activeDoc.documentType === 'Supplier Invoice') && (() => {
                            const factor = UNIT_CONVERSIONS[row.unit]?.factor || 1;
                            const baseUnit = UNIT_CONVERSIONS[row.unit]?.base || 'pcs';
                            const unitCost = (Number(row.subtotal) || 0) / Math.max(1, (Number(row.qty) || 1) * factor);
                            return (
                              <>
                                <td className="py-2.5 px-3">
                                  <input type="number" step="any" value={row.qty} onChange={e => updateRow({ qty: Number(e.target.value) })} className="w-20 px-2 py-1 rounded-lg border font-bold" />
                                </td>
                                <td className="py-2.5 px-3">
                                  <select value={row.unit} onChange={e => updateRow({ unit: e.target.value })} className="px-2 py-1 rounded-lg border">
                                    {Object.keys(UNIT_CONVERSIONS).map(u => <option key={u} value={u}>{u}</option>)}
                                  </select>
                                </td>
                                <td className="py-2.5 px-3">
                                  <input type="number" value={row.subtotal} onChange={e => updateRow({ subtotal: Number(e.target.value) })} className="w-28 px-2 py-1 rounded-lg border font-bold" />
                                </td>
                                <td className="py-2.5 px-3 font-bold text-[#5E1928]">
                                  {formatIDR(unitCost, true)} / {baseUnit}
                                </td>
                              </>
                            );
                          })()}

                          {/* Menu & Pricing Evaluation Columns */}
                          {(activeDoc.documentType === 'Product Menu' || activeDoc.documentType === 'Price List') && (() => {
                            const prod = data.products.find(p => p.id === row.matchedProductId);
                            const hpp = prod ? computeProductCostBreakdown(prod).totalHPP : 0;
                            const sell = Number(row.unitPrice) || 0;
                            const margin = sell > 0 && hpp > 0 ? ((sell - hpp) / sell) * 100 : 0;
                            const targetM = (data.settings.targets?.targetGrossMargin || 65) / 100;
                            const recPrice = hpp > 0 ? Math.ceil((hpp / (1 - targetM)) / 500) * 500 : 0;
                            return (
                              <>
                                <td className="py-2.5 px-3">
                                  <input type="number" value={row.unitPrice} onChange={e => updateRow({ unitPrice: Number(e.target.value) })} className="w-24 px-2 py-1 rounded-lg border font-bold" />
                                </td>
                                <td className="py-2.5 px-3">{hpp > 0 ? formatIDR(hpp) : 'Resep belum diisi'}</td>
                                <td className="py-2.5 px-3">
                                  {hpp > 0 ? (
                                    <Badge variant={margin >= 55 ? 'success' : 'danger'}>{formatNumber(margin)}%</Badge>
                                  ) : '-'}
                                </td>
                                <td className="py-2.5 px-3 text-[11px]">
                                  {hpp === 0 ? 'Lengkapi resep untuk evaluasi HPP'
                                    : margin < 50
                                    ? <span className="text-[#9B1C1C] font-bold">Margin rendah! Rekomendasi harga (65% margin): {formatIDR(recPrice)}</span>
                                    : <span className="text-[#2D543F] font-semibold">Harga jual sehat & menguntungkan</span>}
                                </td>
                              </>
                            );
                          })()}

                          {/* Inventory Stock Opname Columns */}
                          {activeDoc.documentType === 'Inventory / Stock Report' && (() => {
                            const ing = data.ingredients.find(i => i.id === row.matchedIngredientId);
                            const sys = ing ? ing.currentStock : 0;
                            const diff = (Number(row.qty) || 0) - sys;
                            return (
                              <>
                                <td className="py-2.5 px-3">{ing ? `${formatNumber(sys)} ${ing.baseUnit}` : '-'}</td>
                                <td className="py-2.5 px-3">
                                  <input type="number" step="any" value={row.qty} onChange={e => updateRow({ qty: Number(e.target.value) })} className="w-24 px-2 py-1 rounded-lg border font-bold" />
                                </td>
                                <td className={`py-2.5 px-3 font-bold ${diff < 0 ? 'text-[#A62B2B]' : 'text-[#3D6B52]'}`}>
                                  {diff > 0 ? '+' : ''}{formatNumber(diff)}
                                </td>
                              </>
                            );
                          })()}

                          {/* Expense Columns */}
                          {['Expense Receipt', 'Bank / Payment Statement', 'Other Business Documents'].includes(activeDoc.documentType) && (
                            <>
                              <td className="py-2.5 px-3">
                                <select value={row.txType} onChange={e => updateRow({ txType: e.target.value })} className="px-2 py-1 rounded-lg border">
                                  <option value="Operating Expense">Beban Operasional</option>
                                  <option value="Asset Purchase">Pembelian Aset</option>
                                  <option value="Owner Withdrawal">Prive Owner</option>
                                </select>
                              </td>
                              <td className="py-2.5 px-3">
                                <input type="text" value={row.expenseCategory || ''} onChange={e => updateRow({ expenseCategory: e.target.value })} className="w-28 px-2 py-1 rounded-lg border" />
                              </td>
                              <td className="py-2.5 px-3">
                                <input type="number" value={row.amount} onChange={e => updateRow({ amount: Number(e.target.value) })} className="w-28 px-2 py-1 rounded-lg border font-bold" />
                              </td>
                            </>
                          )}

                          <td className="py-2.5 px-2">
                            <span className={`text-[11px] font-bold ${row.confidence < 80 ? 'text-[#8F5C0A]' : 'text-[#3D6B52]'}`}>
                              {row.confidence}%
                            </span>
                          </td>
                          <td className="py-2.5 px-2">
                            <button
                              type="button"
                              onClick={() => setActiveDoc({ ...activeDoc, items: activeDoc.items.filter((_, i) => i !== idx) })}
                              className="p-1 text-[#A62B2B] hover:bg-[#FDE8E8] rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Add Row & Confirm Approval Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#F1EFEA]">
                <button
                  type="button"
                  onClick={() => setActiveDoc({
                    ...activeDoc,
                    items: [...activeDoc.items, {
                      rowId: generateId('ROW'), name: '', qty: 1, unit: 'Cup', unitPrice: 0,
                      discount: 0, platformCommission: 0, platformSubsidy: 0, otherFees: 0,
                      amount: 0, channel: 'offline', txType: 'Operating Expense', expenseCategory: 'Other', confidence: 100
                    }]
                  })}
                  className="px-3.5 py-2 rounded-xl bg-[#FAF7F2] border border-[#E5E0D8] text-xs font-bold text-[#5E1928] flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah Baris Manual
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {activeDoc.status === 'Berhasil disimpan' ? (
                    <Badge variant="success">Sudah Disimpan ke Pembukuan Final</Badge>
                  ) : (
                    <button
                      type="button"
                      onClick={handleApproveAndCommit}
                      className="px-5 py-2.5 rounded-xl bg-[#5E1928] hover:bg-[#4A121E] text-white text-xs font-bold flex items-center gap-2 shadow-sm"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#F8C8DC]" /> Konfirmasi & Simpan ke Pembukuan
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DOCUMENT HISTORY & AUDIT TRAIL */}
      {subTab === 'history' && (
        <div className="bg-white rounded-2xl border border-[#F1EFEA] overflow-hidden shadow-xs">
          <div className="p-4 border-b border-[#F1EFEA] font-bold text-sm text-[#5E1928]">
            Riwayat Dokumen & Audit Trail AI Scanner
          </div>
          {(data.uploadedDocs || []).length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6B6466]">Belum ada riwayat dokumen yang diunggah.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF7F2] border-b border-[#F1EFEA] text-[#6B6466] uppercase">
                    <th className="py-3 px-4">Waktu Unggah</th>
                    <th className="py-3 px-4">Nama File & Fingerprint</th>
                    <th className="py-3 px-4">Kategori Terdeteksi</th>
                    <th className="py-3 px-4">Confidence</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1EFEA]">
                  {(data.uploadedDocs || []).map(docItem => (
                    <tr key={docItem.id} className="hover:bg-[#FAF7F2]">
                      <td className="py-3 px-4">{docItem.uploadedAt}</td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#231F20]">{docItem.fileNames}</div>
                        <div className="text-[10px] font-mono text-[#6B6466]">{docItem.fingerprint}</div>
                      </td>
                      <td className="py-3 px-4"><Badge variant="pink">{docItem.documentType}</Badge></td>
                      <td className="py-3 px-4 font-bold">{docItem.confidence}%</td>
                      <td className="py-3 px-4">
                        <Badge variant={docItem.status === 'Berhasil disimpan' ? 'success' : docItem.status === 'Gagal diproses' ? 'danger' : 'warning'}>
                          {docItem.status}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => { setActiveDoc(docItem); setSubTab('review'); }}
                          className="px-3 py-1.5 rounded-lg bg-[#FADADD]/60 text-[#5E1928] font-bold"
                        >
                          Buka Detail
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: COMPETITOR PRICING COMPARISON */}
      {subTab === 'competitors' && (
        <div className="bg-white p-5 rounded-2xl border border-[#F1EFEA] space-y-4">
          <div>
            <h3 className="text-base font-extrabold text-[#5E1928]">Perbandingan Harga Kompetitor (Terpisah dari Produk Internal)</h3>
            <p className="text-xs text-[#6B6466]">Data hasil scan menu kompetitor disimpan terpisah untuk analisis positioning harga.</p>
          </div>
          {(data.competitorPrices || []).length === 0 ? (
            <p className="text-xs text-[#6B6466]">Belum ada data harga kompetitor. Unggah foto menu kompetitor pada Smart Upload.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              {(data.competitorPrices || []).map(cp => (
                <div key={cp.id} className="p-4 rounded-xl bg-[#FAF7F2] border border-[#F1EFEA] space-y-1">
                  <div className="font-bold text-[#5E1928]">{cp.competitorName}</div>
                  <div className="text-sm font-extrabold text-[#231F20]">{cp.productName} — {formatIDR(cp.price)}</div>
                  <div className="text-[#6B6466]">{formatDateID(cp.date)} • {cp.notes}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// NEW MODULE B: "Ask macha.go AI" — INTERACTIVE FINANCIAL ASSISTANT CHATBOT
// ============================================================================
function AskMachaAiDrawer({
  isOpen, onClose, data, periodSummary, accountBalances,
  filteredSales, filteredExpenses, inventoryAlerts, dateRange, computeProductCostBreakdown
}) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: `Halo Owner **macha.go**! Saya **Ask macha.go AI**, asisten keuangan & operasional yang terhubung langsung dengan data transaksi aktual Anda.\n\nTanyakan apa saja mengenai omzet, margin produk, HPP bahan baku, arus kas, BEP, atau klik tombol **Ringkasan Keuangan Otomatis** di bawah.`
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  // Build Deterministic Real-Time Business Snapshot so AI NEVER hallucinates numbers
  const buildActualBusinessContext = useCallback(() => {
    const productSummaries = data.products.map(p => {
      const c = computeProductCostBreakdown(p);
      const pSales = filteredSales.filter(s => s.productId === p.id);
      const qtySold = pSales.reduce((s, x) => s + x.qty, 0);
      const rev = pSales.reduce((s, x) => s + x.netRevenue, 0);
      const profit = pSales.reduce((s, x) => s + x.grossProfit, 0);
      return {
        name: p.name, category: p.category, unit: p.unitLabel,
        offlinePrice: c.offlinePrice, hpp: Math.round(c.totalHPP),
        grossMarginPct: Number(c.grossMargin.toFixed(1)),
        foodCostPct: Number(c.foodCostPct.toFixed(1)),
        soldInPeriod: qtySold, revenueInPeriod: rev, grossProfitInPeriod: profit
      };
    });

    const lowStockList = data.ingredients
      .filter(i => i.currentStock <= i.minStock)
      .map(i => ({ name: i.name, current: i.currentStock, min: i.minStock, unit: i.baseUnit }));

    const safeOwnerTakeHome = Math.max(
      0,
      Math.min(accountBalances.retainedEarnings - accountBalances.ownerWithdrawal, accountBalances.totalCash - accountBalances.payable - (periodSummary.operatingExpenses || 0))
    );

    return {
      periodLabel: dateRange.label,
      periodStart: dateRange.start,
      periodEnd: dateRange.end,
      isDemoMode: data.isDemoMode,
      financials: {
        grossRevenue: periodSummary.grossRevenue,
        discount: periodSummary.totalDiscount,
        netRevenue: periodSummary.netRevenue,
        cogs: periodSummary.totalCOGS,
        grossProfit: periodSummary.grossProfit,
        platformFees: periodSummary.platformFees,
        operatingExpenses: periodSummary.operatingExpenses,
        netProfit: periodSummary.netProfit,
        transactionCount: periodSummary.txCount,
        totalUnitsSold: periodSummary.totalUnits,
        averageOrderValue: Math.round(periodSummary.aov),
      },
      balances: {
        cashDrawer: accountBalances.cash,
        bank: accountBalances.bank,
        ewalletQris: accountBalances.ewallet,
        totalLiquidCash: accountBalances.totalCash,
        inventoryValue: Math.round(accountBalances.inventoryValue),
        accountsPayable: accountBalances.payable,
        retainedEarningsAllTime: Math.round(accountBalances.retainedEarnings),
        ownerWithdrawalsAllTime: accountBalances.ownerWithdrawal,
        safeOwnerWithdrawalEstimate: Math.round(safeOwnerTakeHome),
      },
      products: productSummaries,
      lowStockIngredients: lowStockList,
      recentPriceChanges: (data.ingredientPriceHistory || []).slice(0, 5),
      targets: data.settings.targets,
    };
  }, [data, periodSummary, accountBalances, filteredSales, dateRange, computeProductCostBreakdown]);

  const askQuestion = async (questionText) => {
    const q = questionText.trim();
    if (!q || loading) return;

    setMessages(prev => [...prev, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);

    try {
      const ctx = buildActualBusinessContext();
      const systemPrompt = `Anda adalah "Ask macha.go AI", Financial Controller & Business Advisor spesialis FnB UMKM untuk brand "macha.go" di Surabaya.
ATURAN WAJIB:
1. Gunakan HANYA angka dari DATA AKTUAL BISNIS berikut ini. DILARANG KERAS mengarang atau menebak angka. Jika data kosong/belum cukup, katakan secara jujur bahwa data belum tersedia.
2. Selalu sebutkan periode data yang dianalisis (${ctx.periodLabel}: ${formatDateID(ctx.periodStart)} s/d ${formatDateID(ctx.periodEnd)}) dan beri catatan jika sedang dalam mode DATA DEMO.
3. Bedakan secara tegas antara **Data Aktual** dan **Estimasi / Proyeksi**.
4. Format SETIAP jawaban dalam 5 bagian terstruktur yang mudah dipahami owner UMKM:
   1. **Kesimpulan**
   2. **Data Pendukung**
   3. **Perhitungan**
   4. **Analisis**
   5. **Rekomendasi Tindakan**
5. Gunakan mata uang Rupiah (Rp) dan bahasa Indonesia yang ramah, jernih, dan praktis.

DATA AKTUAL BISNIS MACHA.GO:
${JSON.stringify(ctx, null, 2)}`;

      const res = await callGeminiWithRetry({
        contents: [{ role: 'user', parts: [{ text: q }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
      });

      const answer = res?.candidates?.[0]?.content?.parts?.[0]?.text || 'Maaf, AI belum dapat memproses pertanyaan saat ini.';
      setMessages(prev => [...prev, { role: 'assistant', text: answer }]);
    } catch (err) {
      setMessages(prev => [
        ...prev,
        { role: 'assistant', text: `Terjadi kendala koneksi AI (${err.message}). Silakan coba kembali dalam beberapa saat.` }
      ]);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const QUICK_PROMPTS = [
    'Buat Ringkasan Laporan Keuangan Otomatis (Aktual vs Estimasi)',
    'Bulan ini total penjualan dan keuntungan bersih kita berapa?',
    'Produk mana yang margin-nya paling rendah dan bagaimana solusinya?',
    'Berapa uang yang aman untuk diambil owner saat ini?',
    'Bahan apa yang harus segera dibeli atau mengalami kenaikan harga?',
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#231F20]/40 backdrop-blur-xs">
      <div className="bg-white w-full max-w-xl h-full shadow-2xl border-l border-[#F1EFEA] flex flex-col">
        {/* Drawer Header */}
        <div className="px-5 py-4 bg-[#5E1928] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F8C8DC] text-[#5E1928] flex items-center justify-center">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm">Ask macha.go AI</h3>
              <p className="text-[11px] text-[#FADADD]">
                Terhubung ke Data Aktual • Periode: {dateRange.label}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-xl hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Chat Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FAF7F2]">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[88%] p-3.5 rounded-2xl text-xs leading-relaxed whitespace-pre-line shadow-xs ${
                m.role === 'user'
                  ? 'bg-[#5E1928] text-white rounded-br-xs'
                  : 'bg-white text-[#231F20] border border-[#F1EFEA] rounded-bl-xs'
              }`}>
                {m.text}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="px-4 py-3 rounded-2xl bg-white border border-[#F1EFEA] text-xs text-[#5E1928] flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Menganalisis data aktual macha.go...
              </div>
            </div>
          )}
        </div>

        {/* Suggested Prompts */}
        <div className="px-4 py-2.5 bg-white border-t border-[#F1EFEA] flex gap-1.5 overflow-x-auto">
          {QUICK_PROMPTS.map((p, i) => (
            <button
              key={i}
              onClick={() => askQuestion(p)}
              disabled={loading}
              className="shrink-0 px-3 py-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#FADADD]/60 border border-[#E5E0D8] text-[11px] font-semibold text-[#5E1928] transition-colors"
            >
              {p}
            </button>
          ))}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => { e.preventDefault(); askQuestion(input); }}
          className="p-3.5 bg-white border-t border-[#F1EFEA] flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Tanya kondisi keuangan, HPP, atau stok macha.go..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#FAF7F2] border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#5E1928]"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-4 py-2.5 rounded-xl bg-[#5E1928] text-white text-xs font-bold disabled:opacity-50 flex items-center gap-1"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}