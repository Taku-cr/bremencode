// ============================================================
// Firebase 設定
// ============================================================
const firebaseConfig = {
  apiKey:            "AIzaSyAPrdoknyJJOAb9Xsfhi4kYUQ5dK6j60eM",
  authDomain:        "bremen-ae259.firebaseapp.com",
  projectId:         "bremen-ae259",
  storageBucket:     "bremen-ae259.firebasestorage.app",
  messagingSenderId: "867111275901",
  appId:             "1:867111275901:web:00ecc2dc7a9f52bd115014",
  measurementId:     "G-8H8TL2XQ9P"
};

firebase.initializeApp(firebaseConfig);

const auth      = firebase.auth();
const db        = firebase.firestore();
const storage   = firebase.storage();
const functions = firebase.app().functions("asia-northeast1");

// Firebase Hosting の本番ドメイン以外（localhost・同一LAN上のIPなど）で開いた場合のみローカルエミュレーターに接続する
const PROD_HOSTS = ["bremen-ae259.web.app", "bremen-ae259.firebaseapp.com"];
const EMULATOR_HOST = window.location.hostname;
const IS_LOCAL = !PROD_HOSTS.includes(EMULATOR_HOST);
if (IS_LOCAL) {
  auth.useEmulator(`http://${EMULATOR_HOST}:9099`);
  db.useEmulator(EMULATOR_HOST, 8080);
  storage.useEmulator(EMULATOR_HOST, 9199);
  functions.useEmulator(EMULATOR_HOST, 5001);
}

// ============================================================
// 定数
// ============================================================
// カテゴリ＝店舗（この事業が運営する2店舗のどちらか）
const CATEGORIES = {
  bremen:      { label: "Bremen",      color: "#8d6e63", icon: "fa-bread-slice" },
  cote_a_cote: { label: "cote a cote", color: "#5c6bc0", icon: "fa-mug-saucer" }
};
// 旧分類（8カテゴリ時代）の取引など、CATEGORIESに無い値が入っていた場合のフォールバック。
// これが無いと一覧の描画中に例外が発生し、取引一覧がまるごと表示されなくなる。
const UNKNOWN_CATEGORY = { label: "不明", color: "#9e9e9e", icon: "fa-question" };

// カテゴリがBremenの場合、明細の品名はこの部門名しか存在しないため選択式にする
const BREMEN_ITEM_NAMES = [
  "調理パン", "焼きこみ", "菓子パン", "デニッシュ", "フランスパン",
  "ブレッド", "焼き菓子", "ジュース", "コーヒー", "未登録商品", "その他"
];

// CATEGORIESを唯一の情報源として<select>の選択肢を作る（複数箇所への手書きコピーによる
// 表記ズレを防ぐ）。f-category, filter-categoryはindex.html側は空のまま、ここで埋める。
function populateCategorySelect(id, includeAllOption) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML =
    (includeAllOption ? '<option value="">すべて</option>' : "") +
    Object.entries(CATEGORIES).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join("");
}
populateCategorySelect("f-category", false);
populateCategorySelect("filter-category", true);

const PAYMENT_LABELS = {
  cash: "現金", credit: "クレジット", debit: "デビット",
  ic: "ICカード", qr: "QR決済", other: "その他"
};

const WEATHER_EMOJI = {
  Clear: "☀️", Clouds: "☁️", Rain: "🌧️", Drizzle: "🌦️",
  Thunderstorm: "⛈️", Snow: "❄️", Mist: "🌫️", Fog: "🌫️",
  Haze: "🌫️", Dust: "🌪️", Smoke: "🌫️", Tornado: "🌪️"
};

// ============================================================
// 状態
// ============================================================
let currentUser  = null;
let appSettings  = { weatherApiKey: "", city: "Tokyo", currency: "JPY" };
let allTxs       = [];
let currentPage  = 1;
const PAGE_SIZE  = 20;
let activeTxId   = null;
let activeTx        = null;
let editExpenseItems = [];
let editIncomeItems  = [];
let receiptFiles  = [null, null];
let receiptRemote = [null, null];
let weatherData  = null;
let receiptItems = [];
let incomeItems  = [];
let expenseItems = [];
let chartCat     = null;
let chartWx      = null;

// ============================================================
// Auth
// ============================================================
const ALLOWED_EMAIL = "bremen.cote@gmail.com";

auth.onAuthStateChanged(user => {
  document.getElementById("loading-screen").style.display = "none";

  if (user && user.email !== ALLOWED_EMAIL) {
    auth.signOut();
    const el = document.getElementById("login-error");
    el.classList.remove("d-none");
    el.textContent = `このアプリは ${ALLOWED_EMAIL} でのみ利用できます`;
    return;
  }

  if (user) {
    currentUser = user;
    document.getElementById("login-screen").style.display  = "none";
    document.getElementById("main-app").style.display      = "block";

    document.getElementById("user-name").textContent = user.displayName || user.email;
    document.getElementById("user-avatar").src       = user.photoURL || "";
    document.getElementById("s-name").textContent    = user.displayName || "";
    document.getElementById("s-email").textContent   = user.email;
    document.getElementById("s-avatar").src          = user.photoURL || "";

    loadSettings();
    navigate("dashboard");
  } else {
    document.getElementById("login-screen").style.display  = "flex";
    document.getElementById("main-app").style.display      = "none";
  }
});

document.getElementById("btn-google-login").addEventListener("click", async () => {
  try {
    await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  } catch (e) {
    const el = document.getElementById("login-error");
    el.classList.remove("d-none");
    el.textContent = "ログインに失敗しました: " + e.message;
  }
});

document.getElementById("btn-logout").addEventListener("click", () => auth.signOut());

// ============================================================
// ルーター
// ============================================================
document.addEventListener("click", e => {
  const el = e.target.closest("[data-view]");
  if (el) { e.preventDefault(); navigate(el.dataset.view); }
});

function navigate(view) {
  document.querySelectorAll(".view").forEach(s => s.classList.remove("active"));
  document.querySelectorAll("#sidebar [data-view]").forEach(l => l.classList.remove("active"));

  const section = document.getElementById("view-" + view);
  if (section) section.classList.add("active");

  const link = document.querySelector(`#sidebar [data-view="${view}"]`);
  if (link) link.classList.add("active");

  const TITLES = {
    dashboard: "ダッシュボード", "add-receipt": "レシート追加",
    transactions: "取引一覧", budget: "予算管理", settings: "設定",
    "add-invoice": "請求書追加", invoices: "請求一覧"
  };
  document.getElementById("page-title").textContent = TITLES[view] || "";

  const now = new Date();
  document.getElementById("badge-month").textContent =
    `${now.getFullYear()}年${now.getMonth() + 1}月`;

  if (view === "dashboard")    loadDashboard();
  if (view === "transactions") loadTransactions();
  if (view === "budget")       loadBudget();
  if (view === "add-invoice")  initAddInvoice();
  if (view === "invoices")     loadInvoices();
  if (view === "add-receipt")  loadLineReceipts();
}

function openSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("sidebar-overlay").classList.add("show");
}
function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebar-overlay").classList.remove("show");
}

document.getElementById("btn-toggle-sidebar").addEventListener("click", openSidebar);
document.getElementById("btn-close-sidebar").addEventListener("click", closeSidebar);
document.getElementById("sidebar-overlay").addEventListener("click", closeSidebar);

// ナビリンクをタップしたらサイドバーを閉じる（スマホ）
document.querySelectorAll("#sidebar [data-view]").forEach(link => {
  link.addEventListener("click", () => {
    if (window.innerWidth < 992) closeSidebar();
  });
});

// ============================================================
// 設定
// ============================================================
function loadSettings() {
  const raw = localStorage.getItem("bremen_settings");
  if (raw) appSettings = { ...appSettings, ...JSON.parse(raw) };
  document.getElementById("s-weather-key").value = appSettings.weatherApiKey || "";
  document.getElementById("s-city").value        = appSettings.city || "Tokyo";
  document.getElementById("s-currency").value    = appSettings.currency || "JPY";
}

document.getElementById("btn-save-settings").addEventListener("click", () => {
  appSettings.weatherApiKey = document.getElementById("s-weather-key").value.trim();
  appSettings.city          = document.getElementById("s-city").value.trim() || "Tokyo";
  appSettings.currency      = document.getElementById("s-currency").value;
  localStorage.setItem("bremen_settings", JSON.stringify(appSettings));
  showToast("設定を保存しました", "success");
});

// ============================================================
// ダッシュボード
// ============================================================
async function loadDashboard() {
  const now   = new Date();
  const ym    = fmtYM(now);
  const start = ym + "-01";
  const end   = ym + "-31";

  try {
    const snap = await db.collection("transactions")
      .where("userId",      "==", currentUser.uid)
      .where("receiptDate", ">=", start)
      .where("receiptDate", "<=", end)
      .orderBy("receiptDate", "desc")
      .get();

    const txs   = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const total = txs.reduce((s, t) => s + (t.payment?.total || 0), 0);

    document.getElementById("d-total").textContent = fmtCurrency(total);
    document.getElementById("d-count").textContent = txs.length + "件";

    const bdoc = await db.collection("budgets")
      .doc(`${currentUser.uid}_${ym}`)
      .get();
    if (bdoc.exists) {
      const remain = (bdoc.data().limits?.total || 0) - total;
      const el     = document.getElementById("d-remain");
      el.textContent   = fmtCurrency(Math.abs(remain));
      el.className     = "h3 fw-bold mt-1 mb-0 " + (remain >= 0 ? "text-success" : "text-danger");
      document.getElementById("d-remain-sub").textContent = remain >= 0 ? "残り" : "超過";
    }

    renderCategoryChart(txs);
    renderWeatherChart(txs);
    loadRecentTx();
  } catch (err) {
    console.error("Dashboard:", err);
  }

  if (appSettings.weatherApiKey) {
    fetchWeather(appSettings.city)
      .then(w => {
        if (!w) return;
        document.getElementById("d-wx-temp").textContent = w.temp.toFixed(1) + "°C";
        document.getElementById("d-wx-desc").textContent = w.description;
        document.getElementById("d-wx-icon").textContent = WEATHER_EMOJI[w.condition] || "🌡️";
        document.getElementById("d-wx-loc").textContent  = w.location;
      })
      .catch(() => {});
  }
}

// 月の絞り込みとは無関係に、登録した順（createdAt降順）で直近10件を表示する
async function loadRecentTx() {
  try {
    const snap = await db.collection("transactions")
      .where("userId", "==", currentUser.uid)
      .orderBy("createdAt", "desc")
      .limit(10)
      .get();
    renderRecentTx(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (err) {
    console.error("RecentTx:", err);
  }
}

function renderRecentTx(txs) {
  const el = document.getElementById("d-recent");
  if (!txs.length) {
    el.innerHTML = '<div class="text-center text-muted py-4">取引データがありません</div>';
    return;
  }
  el.innerHTML = txs.map(tx => {
    const cat = CATEGORIES[tx.category] || UNKNOWN_CATEGORY;
    return `
      <div class="d-flex align-items-center py-2 border-bottom tx-row" onclick="showTxDetail('${tx.id}')">
        <span class="badge-cat me-3" style="background:${cat.color}22;color:${cat.color}">
          <i class="fa-solid ${cat.icon} me-1"></i>${cat.label}
        </span>
        <div class="flex-grow-1">
          <div class="fw-bold">${esc(tx.store?.name || "不明")}</div>
          <div class="small text-muted">${tx.receiptDate || ""}</div>
        </div>
        ${tx.weather
          ? `<span class="badge-weather me-3">${WEATHER_EMOJI[tx.weather.condition] || "🌡️"} ${tx.weather.temp?.toFixed(1) || "--"}°C</span>`
          : ""}
        <div class="fw-bold">${fmtCurrency(tx.payment?.total || 0)}</div>
      </div>`;
  }).join("");
}

function renderCategoryChart(txs) {
  const totals = Object.fromEntries(Object.keys(CATEGORIES).map(k => [k, 0]));
  txs.forEach(tx => { totals[tx.category || "other"] += tx.payment?.total || 0; });

  const keys   = Object.keys(CATEGORIES).filter(k => totals[k] > 0);
  const ctx    = document.getElementById("chart-category").getContext("2d");
  if (chartCat) chartCat.destroy();
  chartCat = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: keys.map(k => CATEGORIES[k].label),
      datasets: [{ data: keys.map(k => totals[k]), backgroundColor: keys.map(k => CATEGORIES[k].color), borderWidth: 2 }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: "right", labels: { font: { size: 11 } } },
        tooltip: { callbacks: { label: c => " " + fmtCurrency(c.parsed) } }
      }
    }
  });
}

function renderWeatherChart(txs) {
  const totals = {};
  txs.forEach(tx => {
    if (tx.weather) {
      const k = tx.weather.condition || "Unknown";
      totals[k] = (totals[k] || 0) + (tx.payment?.total || 0);
    }
  });

  const ctx = document.getElementById("chart-weather").getContext("2d");
  if (chartWx) chartWx.destroy();
  chartWx = new Chart(ctx, {
    type: "bar",
    data: {
      labels: Object.keys(totals).map(k => (WEATHER_EMOJI[k] || "❓") + " " + k),
      datasets: [{ label: "支出合計", data: Object.values(totals), backgroundColor: "#1e88e5aa", borderColor: "#1e88e5", borderWidth: 1 }]
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: { y: { ticks: { callback: v => "¥" + v.toLocaleString() } } }
    }
  });
}

// ============================================================
// 画像アップロード
// ============================================================
const uploadPhDefaults = [0, 1].map(idx => document.getElementById(`upload-ph-${idx}`).innerHTML);

[0, 1].forEach(idx => {
  const slot      = document.getElementById(`upload-slot-${idx}`);
  const fileInput = document.getElementById(`file-input-${idx}`);

  slot.addEventListener("dragover",  e => { e.preventDefault(); slot.classList.add("dragover"); });
  slot.addEventListener("dragleave", () => slot.classList.remove("dragover"));
  slot.addEventListener("drop", e => {
    e.preventDefault(); slot.classList.remove("dragover");
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0], idx);
  });
  fileInput.addEventListener("change", () => {
    if (fileInput.files[0]) handleFile(fileInput.files[0], idx);
  });
});

function isPdfFile(file) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
}

// PDFは拡張子で「PDF」と判定する場所（取引詳細の表示など）があるため、保存先の名前は必ず.pdfで終わらせる
function receiptStoragePath(file) {
  let name = file.name;
  if (isPdfFile(file) && !/\.pdf$/i.test(name)) name += ".pdf";
  return `receipts/${currentUser.uid}/${Date.now()}_${name}`;
}

// ブラウザによってはPDFのファイルの種類が空で届くため、PDFのときは明示して保存する
// （種類が空だとAI解析側でPDFとして読めなくなる）
function receiptUploadMetadata(file) {
  return isPdfFile(file) ? { contentType: "application/pdf" } : undefined;
}

function handleFile(file, idx) {
  const pdf = isPdfFile(file);
  if (!pdf && !file.type.startsWith("image/")) { showToast("画像またはPDFのファイルを選択してください", "danger"); return; }
  if (file.size > 10 * 1024 * 1024)            { showToast("10MB 以下のファイルを選択してください", "danger"); return; }
  receiptFiles[idx] = file;
  receiptRemote[idx] = null;
  if (pdf) {
    // PDFは画像のように縮小表示できないので、PDFのマークとファイル名を出す
    document.getElementById(`preview-img-${idx}`).classList.add("d-none");
    const ph = document.getElementById(`upload-ph-${idx}`);
    ph.innerHTML = `<i class="fa-solid fa-file-pdf fa-2x text-danger d-block mb-1"></i><div class="small text-break">${esc(file.name)}</div>`;
    ph.classList.remove("d-none");
    document.getElementById("btn-analyze").disabled = false;
    return;
  }
  const reader = new FileReader();
  reader.onload = e => {
    const img = document.getElementById(`preview-img-${idx}`);
    img.src = e.target.result;
    img.classList.remove("d-none");
    document.getElementById(`upload-ph-${idx}`).classList.add("d-none");
    document.getElementById("btn-analyze").disabled = false;
  };
  reader.readAsDataURL(file);
}

function clearSlot(idx) {
  receiptFiles[idx]  = null;
  receiptRemote[idx] = null;
  document.getElementById(`file-input-${idx}`).value = "";
  document.getElementById(`preview-img-${idx}`).classList.add("d-none");
  const ph = document.getElementById(`upload-ph-${idx}`);
  ph.innerHTML = uploadPhDefaults[idx];
  ph.classList.remove("d-none");
  if (!receiptFiles.some(Boolean) && !receiptRemote.some(Boolean)) {
    document.getElementById("btn-analyze").disabled = true;
  }
}

function isPdfPath(path) {
  return path.toLowerCase().endsWith(".pdf");
}

// ============================================================
// LINEから届いたレシート画像
// ============================================================
let lineReceiptItems = [];

async function loadLineReceipts() {
  const panel = document.getElementById("line-receipts-panel");
  const list  = document.getElementById("line-receipts-list");
  try {
    const snap = await db.collection("lineReceipts")
      .where("userId", "==", currentUser.uid)
      .where("consumed", "==", false)
      .orderBy("createdAt", "desc")
      .get();

    if (snap.empty) { panel.classList.add("d-none"); list.innerHTML = ""; lineReceiptItems = []; return; }

    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    lineReceiptItems = await Promise.all(items.map(async item => {
      const url = await storage.ref(item.storagePath).getDownloadURL();
      return { ...item, url };
    }));

    list.innerHTML = lineReceiptItems.map(item => isPdfPath(item.storagePath) ? `
      <div class="rounded border d-flex flex-column align-items-center justify-content-center text-danger"
        data-id="${esc(item.id)}" style="width:64px;height:64px;cursor:pointer;"
        onclick="pickLineReceipt('${item.id}')" title="PDF">
        <i class="fa-solid fa-file-pdf fa-lg"></i><span class="small">PDF</span>
      </div>
    ` : `
      <img src="${item.url}" data-id="${esc(item.id)}"
        class="rounded" style="width:64px;height:64px;object-fit:cover;cursor:pointer;"
        onclick="pickLineReceipt('${item.id}')" alt="LINEレシート">
    `).join("");
    panel.classList.remove("d-none");
  } catch (e) {
    console.error("loadLineReceipts:", e);
    panel.classList.add("d-none");
  }
}

function pickLineReceipt(docId) {
  const item = lineReceiptItems.find(i => i.id === docId);
  if (!item) return;

  const idx = receiptFiles[0] || receiptRemote[0] ? 1 : 0;
  receiptFiles[idx]  = null;
  receiptRemote[idx] = { storagePath: item.storagePath, docId: item.id };

  document.getElementById(`file-input-${idx}`).value = "";
  const img = document.getElementById(`preview-img-${idx}`);
  const ph  = document.getElementById(`upload-ph-${idx}`);
  if (isPdfPath(item.storagePath)) {
    img.classList.add("d-none");
    ph.innerHTML = '<i class="fa-solid fa-file-pdf fa-2x text-danger d-block mb-1"></i><div class="text-muted small">PDF</div>';
    ph.classList.remove("d-none");
  } else {
    img.src = item.url;
    img.classList.remove("d-none");
    ph.classList.add("d-none");
  }
  document.getElementById("btn-analyze").disabled = false;

  if (item.analysis) {
    applyAnalysisToForm(item.analysis);
    showToast("LINEでの解析結果を反映しました", "success");
  }

  db.collection("lineReceipts").doc(docId).delete().catch(() => {});
  lineReceiptItems = lineReceiptItems.filter(i => i.id !== docId);
  document.querySelector(`#line-receipts-list [data-id="${docId}"]`)?.remove();
  if (!lineReceiptItems.length) {
    document.getElementById("line-receipts-panel").classList.add("d-none");
  }
}

// ============================================================
// AI 解析
// ============================================================
document.getElementById("btn-analyze").addEventListener("click", async () => {
  const slots = [0, 1].filter(i => receiptFiles[i] || receiptRemote[i]);
  if (!slots.length) return;

  const progress = document.getElementById("analyze-progress");
  const status   = document.getElementById("analyze-status");
  progress.classList.remove("d-none");
  document.getElementById("btn-analyze").disabled = true;

  try {
    status.textContent = "画像をアップロード中...";
    const imageUrls    = [];
    const storagePaths = [];
    for (const i of slots) {
      if (receiptFiles[i]) {
        const path = receiptStoragePath(receiptFiles[i]);
        const ref  = storage.ref(path);
        await ref.put(receiptFiles[i], receiptUploadMetadata(receiptFiles[i]));
        imageUrls.push(await ref.getDownloadURL());
        storagePaths.push(path);
      } else {
        const path = receiptRemote[i].storagePath;
        imageUrls.push(await storage.ref(path).getDownloadURL());
        storagePaths.push(path);
      }
    }

    status.textContent = "AI で解析中...";
    const fn     = functions.httpsCallable("analyzeReceipt");
    const result = await fn({ imageUrls, storagePath: storagePaths[0] });

    if (result.data) {
      applyAnalysisToForm(result.data);
      showToast("解析が完了しました", "success");
    }
  } catch (e) {
    console.error("Analyze:", e);
    const msg = (e.code === "functions/internal" || e.message?.includes("INTERNAL"))
      ? "AIサービスが混雑しています。しばらく待ってから再試行してください。"
      : "解析に失敗しました: " + (e.message || "不明なエラー");
    showToast(msg, "danger");
  } finally {
    progress.classList.add("d-none");
    document.getElementById("btn-analyze").disabled = false;
  }
});

function applyAnalysisToForm(data) {
  if (data.receiptDate)      document.getElementById("f-date").value     = data.receiptDate;
  if (data.store?.name)      document.getElementById("f-store").value    = data.store.name;
  if (data.category)         document.getElementById("f-category").value = data.category;
  if (data.payment?.discount) document.getElementById("f-discount").value = data.payment.discount;
  if (data.items?.length)    { receiptItems = data.items; renderItems(); }
  if (data.payment?.txCount)           document.getElementById("f-tx-count").value             = data.payment.txCount;
  if (data.payment?.cumulativeSales)   document.getElementById("f-cumulative-sales").value      = data.payment.cumulativeSales;
  if (data.payment?.cashSales != null)    document.getElementById("f-cash-sales").value        = data.payment.cashSales;
  if (data.payment?.cashBalance != null)  document.getElementById("f-register-balance").value  = data.payment.cashBalance;

  if (data.payment?.cashIn)  { incomeItems.push({ name: "入金", amount: data.payment.cashIn }); renderCash("income"); }
  if (data.payment?.cashOut) { expenseItems.push({ name: "出金", amount: data.payment.cashOut }); renderCash("expense"); }

  // 信計売上・入金・出金をすべてフォームに反映した後にまとめて再計算する
  // （先に計算すると、まだ0のままの信計売上などを使って現金残高が誤って計算されてしまうため）
  recalcTotals();
}

// ============================================================
// 明細
// ============================================================
document.getElementById("btn-add-item").addEventListener("click", () => {
  receiptItems.push({ name: "", quantity: 1, unitPrice: 0, subtotal: 0, category: "other" });
  renderItems();
});

// 読み取った品名をBremenの候補（11種類）に照合する。半角カナ・空白・「込」と「こ」の違いは同じものとして扱う。
// 候補に当てはまらない（読み取れない）ものはnullを返す。
function matchBremenName(name) {
  const norm = s => String(s || "").normalize("NFKC").replace(/[\s　]+/g, "").replace(/込/g, "こ");
  const n = norm(name);
  if (!n) return null;
  return BREMEN_ITEM_NAMES.find(c => norm(c) === n) || null;
}

// カテゴリがBremenの間は、品名を11種類のどれかだけにする。候補に当てはまらない品名は空欄にして、
// 元の文字はrawNameに退避する（赤っぽい色で「未選択」と分かるようにし、手で選んでもらう）。
// cote a coteに切り替えたときはrawNameから元の品名に戻す。
function applyItemNameMode(items, isBremen) {
  items.forEach(it => {
    if (isBremen) {
      const canon = matchBremenName(it.name);
      if (canon)         { it.name = canon; delete it.rawName; }
      else if (it.name)  { it.rawName = it.name; it.name = ""; }
    } else if (!it.name && it.rawName) {
      it.name = it.rawName; delete it.rawName;
    }
  });
}

// カテゴリがBremenのときは品名を11種類から選ぶ<select>に、それ以外は自由入力の<input>にする。
function renderItemNameField(name, rawName, onchangeExpr, isBremen) {
  if (!isBremen) {
    return `<input type="text" class="form-control form-control-sm item-name-input" placeholder="品名"
      value="${esc(name)}" oninput="${onchangeExpr}">`;
  }
  const unread = !name && rawName;
  return `
    <select class="form-select form-select-sm item-name-input${unread ? " item-name-unread" : ""}"
      onchange="${onchangeExpr}; this.classList.remove('item-name-unread')">
      <option value="">${unread ? `選択してください（読み取り: ${esc(rawName)}）` : "選択してください"}</option>
      ${BREMEN_ITEM_NAMES.map(n => `<option value="${n}" ${name === n ? "selected" : ""}>${n}</option>`).join("")}
    </select>`;
}

// スマートフォンでも横スクロール（table-responsive）で全列を見られるよう、
// グリッドではなく<tr>で組み立てる（items-containerはHTML側で<tbody>になっている）
// 読み取った金額はすべて税込みのため、明細は品名・数量・金額（税込み）のみ持つ
function renderItems() {
  const el = document.getElementById("items-container");
  if (!receiptItems.length) { el.innerHTML = ""; return; }
  const isBremen = document.getElementById("f-category")?.value === "bremen";
  applyItemNameMode(receiptItems, isBremen);
  el.innerHTML = receiptItems.map((item, i) => {
    const amount = Math.round(item.subtotal || item.unitPrice || 0);
    return `
    <tr>
      <td>
        ${renderItemNameField(item.name, item.rawName || item.ocrName, `updateItem(${i},'name',this.value)`, isBremen)}
      </td>
      <td>
        <input type="number" class="form-control form-control-sm item-qty-input" placeholder="数量" min="1"
          value="${item.quantity}" oninput="updateItem(${i},'quantity',+this.value)" onchange="updateItem(${i},'quantity',+this.value)">
      </td>
      <td>
        <div class="input-group input-group-sm">
          <span class="input-group-text">¥</span>
          <input type="number" class="form-control item-amount-input" placeholder="金額" min="0"
            value="${amount}" oninput="updateItem(${i},'subtotal',+this.value)" onchange="updateItem(${i},'subtotal',+this.value)">
        </div>
      </td>
      <td class="text-end">
        <button type="button" class="btn btn-sm btn-outline-danger" onclick="removeItem(${i})">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </td>
    </tr>
  `;}).join("");
}

// 金額は入力欄に直接入れた値がそのまま正で、数量や単価から再計算してはいけない
// （単価欄は無いので、数量を直すたびに金額が 数量×0＝0 で上書きされ、保存データの金額が消えていた）
function updateItem(i, field, val) {
  receiptItems[i][field] = val;
  if (field === "name" && val) delete receiptItems[i].rawName;
  recalcTotals();
}

// 保存の直前に、画面に表示されている品名・数量・金額を明細データへ反映する。
// 内部データと表示がずれていても、見えている内容がそのまま保存されるようにする安全策。
function syncItemsFromDom(containerId, items) {
  document.querySelectorAll(`#${containerId} tr`).forEach((tr, i) => {
    if (!items[i]) return;
    const name = tr.querySelector(".item-name-input");
    const qty  = tr.querySelector(".item-qty-input");
    const amt  = tr.querySelector(".item-amount-input");
    if (name) items[i].name     = name.value;
    if (qty)  items[i].quantity = Number(qty.value) || 0;
    if (amt)  items[i].subtotal = Math.round(Number(amt.value)) || 0;
  });
}

function recalcTotals() {
  // 画面に表示されている金額欄の値を直接合計する（receiptItems側の値と表示がずれていても、
  // 目に見えている数字どおりに合計されるようにするため）
  const amountInputs = document.querySelectorAll("#items-container .item-amount-input");
  const qtyInputs    = document.querySelectorAll("#items-container .item-qty-input");
  const total        = Array.from(amountInputs).reduce((s, el) => s + (Math.round(Number(el.value)) || 0), 0);
  const discount      = Number(document.getElementById("f-discount")?.value) || 0;
  const finalTotal    = Math.max(0, total - discount);

  document.getElementById("f-total").value       = total;
  // 総点数＝明細の数量の合計
  document.getElementById("f-total-qty").value   = Array.from(qtyInputs).reduce((s, el) => s + (Number(el.value) || 0), 0);
  // 取引数はレシート印字の実数値（組数）を使うべきで、明細の行数とは一致するとは限らないため
  // ここでは上書きしない（手入力 or Geminiの抽出値のまま）
  document.getElementById("f-final-total").value = finalTotal;

  // 客単価＝値引き後の合計／取引数
  const txCount = Number(document.getElementById("f-tx-count")?.value) || 0;
  document.getElementById("f-customer-unit-price").value = txCount > 0 ? Math.round(finalTotal / txCount) : "";

  updateTotal2();
  updateCashBalance();
}
function removeItem(i) { receiptItems.splice(i, 1); renderItems(); }

// 合計（２）＝信計売上＋現金売上
function updateTotal2() {
  const cum  = Number(document.getElementById("f-cumulative-sales")?.value) || 0;
  const cash = Number(document.getElementById("f-cash-sales")?.value)       || 0;
  const el = document.getElementById("f-total2");
  if (el) el.value = cum + cash;
}

// ============================================================
// 入金 / 出金
// ============================================================
function addCashRow(type) {
  if (type === "income")  { incomeItems.push({ name: "", amount: 0 });  renderCash("income"); }
  else                    { expenseItems.push({ name: "", amount: 0 }); renderCash("expense"); }
}

function removeCashRow(type, i) {
  if (type === "income")  { incomeItems.splice(i, 1);  renderCash("income"); }
  else                    { expenseItems.splice(i, 1); renderCash("expense"); }
}

function updateCashRow(type, i, field, val) {
  const list = type === "income" ? incomeItems : expenseItems;
  list[i][field] = val;
  if (type === "expense") updateExpenseTotal();
  else                    updateCashBalance();
}

function updateExpenseTotal() {
  const total = expenseItems.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const el = document.getElementById("f-expense-total");
  if (el) el.value = total || "";
  updateCashBalance();
}

// 現金残高＝現金売上＋入金－出金（レシートの[理論在高]セクションと同じ考え方）
function updateCashBalance() {
  const cashSales     = Number(document.getElementById("f-cash-sales")?.value)     || 0;
  const expenseTotal  = Number(document.getElementById("f-expense-total")?.value)  || 0;
  const incomeTotal   = incomeItems.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const balance       = cashSales + incomeTotal - expenseTotal;
  const el            = document.getElementById("f-cash-balance");
  if (el) el.value = balance || "";
}

function renderCash(type) {
  const list = type === "income" ? incomeItems : expenseItems;
  const el   = document.getElementById(`${type}-container`);
  if (type === "expense") updateExpenseTotal(); else updateCashBalance();
  const color = type === "income" ? "success" : "danger";
  el.innerHTML = list.map((row, i) => `
    <div class="row g-2 mb-2 align-items-center">
      <div class="col-6">
        <input type="text" class="form-control form-control-sm" placeholder="${type === "income" ? "入金名" : "出金名"}"
          value="${esc(row.name)}" oninput="updateCashRow('${type}',${i},'name',this.value)">
      </div>
      <div class="col-5">
        <div class="input-group input-group-sm">
          <span class="input-group-text">¥</span>
          <input type="number" class="form-control" placeholder="金額" min="0"
            value="${row.amount || ""}" oninput="updateCashRow('${type}',${i},'amount',+this.value)">
        </div>
      </div>
      <div class="col-1 text-end">
        <button type="button" class="btn btn-sm btn-outline-${color}" onclick="removeCashRow('${type}',${i})">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
    </div>
  `).join("");
}

// ============================================================
// 天気取得
// ============================================================
document.getElementById("btn-fetch-weather").addEventListener("click", async () => {
  if (!appSettings.weatherApiKey) {
    showToast("設定で OpenWeatherMap API キーを入力してください", "warning");
    navigate("settings");
    return;
  }
  try {
    const pos = await new Promise((res, rej) =>
      navigator.geolocation.getCurrentPosition(res, rej, { timeout: 6000 })
    );
    const w = await fetchWeather(null, pos.coords.latitude, pos.coords.longitude);
    if (w) applyWeather(w);
  } catch (e) {
    showToast("位置情報の取得に失敗しました", "warning");
  }
});

function applyWeather(w) {
  weatherData = w;
  document.getElementById("f-wx-icon").textContent = WEATHER_EMOJI[w.condition] || "🌡️";
  document.getElementById("f-wx-temp").textContent = `${w.temp.toFixed(1)}°C（体感 ${w.feelsLike.toFixed(1)}°C）`;
  document.getElementById("f-wx-desc").textContent = w.description;
  document.getElementById("f-wx-hum").textContent  = w.humidity + "%";
  document.getElementById("f-wx-wind").textContent = w.windSpeed.toFixed(1) + " m/s";
  document.getElementById("weather-display").classList.remove("d-none");
}

async function fetchWeather(city, lat, lon) {
  if (!appSettings.weatherApiKey) return null;
  const base = "https://api.openweathermap.org/data/2.5/weather";
  const key  = appSettings.weatherApiKey;
  const url  = (lat != null && lon != null)
    ? `${base}?lat=${lat}&lon=${lon}&units=metric&lang=ja&appid=${key}`
    : `${base}?q=${encodeURIComponent(city || "Tokyo")}&units=metric&lang=ja&appid=${key}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Weather API: " + res.status);
  const d = await res.json();
  return {
    condition:     d.weather[0].main,
    conditionCode: d.weather[0].id,
    description:   d.weather[0].description,
    icon:          d.weather[0].icon,
    temp:          d.main.temp,
    feelsLike:     d.main.feels_like,
    humidity:      d.main.humidity,
    windSpeed:     d.wind.speed,
    cloudiness:    d.clouds.all,
    location:      d.name + ", " + d.sys.country,
    lat:           d.coord.lat,
    lon:           d.coord.lon,
    fetchedAt:     new Date().toISOString()
  };
}

// ============================================================
// 取引保存
// ============================================================
document.getElementById("receipt-form").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = e.target.querySelector("[type=submit]");
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>保存中...';

  try {
    let imageUrl = null, storagePath = null;
    const firstIdx = [0, 1].find(i => receiptFiles[i] || receiptRemote[i]);
    if (firstIdx !== undefined) {
      if (receiptFiles[firstIdx]) {
        storagePath = receiptStoragePath(receiptFiles[firstIdx]);
        const ref   = storage.ref(storagePath);
        await ref.put(receiptFiles[firstIdx], receiptUploadMetadata(receiptFiles[firstIdx]));
        imageUrl = await ref.getDownloadURL();
      } else {
        storagePath = receiptRemote[firstIdx].storagePath;
        imageUrl = await storage.ref(storagePath).getDownloadURL();
      }
    }

    syncItemsFromDom("items-container", receiptItems);

    const tx = {
      userId:      currentUser.uid,
      receiptDate: document.getElementById("f-date").value,
      store: {
        name:    document.getElementById("f-store").value.trim(),
        address: "",
        phone:   ""
      },
      items:    receiptItems.map(({ rawName, ...i }) => i), // 読み取れず空欄のままの品名は、空欄で保存する
      income:   incomeItems.filter(r => r.name || r.amount),
      expenses: expenseItems.filter(r => r.name || r.amount),
      payment: {
        total:             Number(document.getElementById("f-total").value)                || 0,
        discount:          Number(document.getElementById("f-discount").value)             || 0,
        totalQty:          Number(document.getElementById("f-total-qty").value)            || 0,
        txCount:           Number(document.getElementById("f-tx-count").value)             || 0,
        customerUnitPrice: Number(document.getElementById("f-customer-unit-price").value)  || null,
        cumulativeSales:   Number(document.getElementById("f-cumulative-sales").value)     || null,
        cashSales:         Number(document.getElementById("f-cash-sales").value)           || null,
        total2:            Number(document.getElementById("f-total2").value)               || null,
        cashBalance:       Number(document.getElementById("f-register-balance").value)     || null,
      },
      category:   document.getElementById("f-category").value,
      weather:    weatherData || null,
      receipt:    { imageUrl, storagePath, ocrRawText: null, confidence: null },
      notes:      document.getElementById("f-notes").value.trim(),
      isVerified: true,
      createdAt:  firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt:  firebase.firestore.FieldValue.serverTimestamp()
    };

    await db.collection("transactions").add(tx);
    showToast("取引を保存しました", "success");
    clearForm();
    navigate("transactions");
  } catch (err) {
    console.error("Save:", err);
    showToast("保存に失敗しました: " + err.message, "danger");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-floppy-disk me-2"></i>保存';
  }
});

function clearForm() {
  document.getElementById("receipt-form").reset();
  receiptItems = [];
  incomeItems  = [];
  expenseItems = [];
  weatherData  = null;
  document.getElementById("f-date").value = new Date().toISOString().split("T")[0];
  document.getElementById("items-container").innerHTML = "";
  document.getElementById("income-container").innerHTML = "";
  document.getElementById("expense-container").innerHTML = "";
  document.getElementById("weather-display").classList.add("d-none");
  clearSlot(0);
  clearSlot(1);
}

document.getElementById("btn-clear-form").addEventListener("click", clearForm);
document.getElementById("f-date").value = new Date().toISOString().split("T")[0];

// ============================================================
// まとめて取り込み（出金がない日）
// ============================================================
// 複数のレシートを順に読み取り、出金がなく内容に問題がないものだけを一度に登録する。
// 出金がある日（内訳の入力が必要）や、読み取りに不安があるものは「個別に入力」に回す。
let bulkRows = [];
let bulkBusy = false;

// 解析結果から、レシート追加フォームの保存と同じ形の取引データを作り、自動登録できない理由を挙げる
function buildBulkRow(analysis) {
  const p        = analysis.payment || {};
  const category = analysis.category || "bremen";
  const isBremen = category === "bremen";
  const reasons  = [];
  let unreadName = false;

  const items = (analysis.items || []).map(it => {
    const item = { ...it, quantity: Number(it.quantity) || 0, subtotal: Math.round(it.subtotal || it.unitPrice || 0) };
    if (isBremen) {
      const name = matchBremenName(it.name);
      if (!name) unreadName = true;
      item.name = name || "";
    }
    return item;
  });

  const total      = items.reduce((s, it) => s + it.subtotal, 0);
  const discount   = Number(p.discount) || 0;
  const finalTotal = total - discount;
  const txCount    = Number(p.txCount) || 0;
  const cashSales  = Number(p.cashSales) || 0;
  const cumSales   = Number(p.cumulativeSales) || 0;
  const cashIn     = Number(p.cashIn) || 0;
  const cashOut    = Number(p.cashOut) || 0;
  const yen        = n => "¥" + n.toLocaleString();

  if (cashOut > 0)                         reasons.push(`出金あり（${yen(cashOut)}）`);
  if (!items.length)                       reasons.push("明細が読み取れません");
  if (unreadName)                          reasons.push("品名が読み取れない明細があります");
  if (items.some(it => it.subtotal <= 0))  reasons.push("金額が0の明細があります");
  if (items.length && Math.abs(cashSales + cumSales - finalTotal) > 1) {
    reasons.push(`売上が合いません（明細 ${yen(finalTotal)} ／ 現金＋信計 ${yen(cashSales + cumSales)}）`);
  }
  if (p.cashBalance != null && Math.abs(cashSales + cashIn - cashOut - Number(p.cashBalance)) > 1) {
    reasons.push("理論在高が合いません");
  }
  if (/売上点検/.test(analysis.ocrRawText || "")) reasons.push("「売上点検」（途中確認）のレシートです");

  const data = {
    store:    { name: analysis.store?.name || "", address: "", phone: "" },
    items,
    income:   cashIn  ? [{ name: "入金", amount: cashIn }]  : [],
    expenses: cashOut ? [{ name: "出金", amount: cashOut }] : [],
    payment: {
      total, discount,
      totalQty:          items.reduce((s, it) => s + it.quantity, 0),
      txCount,
      customerUnitPrice: txCount > 0 ? Math.round(finalTotal / txCount) : null,
      cumulativeSales:   cumSales || null,
      cashSales:         cashSales || null,
      total2:            (cumSales + cashSales) || null,
      cashBalance:       p.cashBalance ?? null,
    },
    category,
  };
  return { data, reasons, finalTotal };
}

// 同じ日付・同じ店の取引がすでにあるか（二重登録を防ぐ）
async function isAlreadyRegistered(date, category) {
  const snap = await db.collection("transactions")
    .where("userId", "==", currentUser.uid)
    .where("receiptDate", "==", date)
    .get();
  return snap.docs.some(d => (d.data().category === "cote_a_cote") === (category === "cote_a_cote"));
}

// 日付の重複は、画面で日付を直すたびに判定し直す
async function refreshBulkDuplicates() {
  const seen = new Set();
  for (const row of bulkRows) {
    if (!row.data || row.status === "saved" || row.status === "opened") continue;
    const key = `${row.date}|${row.data.category}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date))                row.dupReason = "日付を入力してください";
    else if (await isAlreadyRegistered(row.date, row.data.category)) row.dupReason = "同じ日付がすでに登録されています";
    else if (seen.has(key))                                   row.dupReason = "選んだファイルの中に同じ日付があります";
    else                                                      row.dupReason = "";
    seen.add(key);
    row.status = row.reasons.length || row.dupReason ? "review" : "ok";
  }
}

// 常に見せるのは総点数（合計数量）・客単価・信計売上・現金売上と、理論残高の照合結果。他は折りたたむ
function renderBulkValues(row, i) {
  const d = row.data, p = d.payment;
  const money = v => v == null ? "--" : fmtCurrency(v);
  const sum   = list => list.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const cell  = (name, value) => `<div class="d-flex justify-content-between border-bottom py-2"><span class="text-muted">${name}</span><span class="fw-bold">${value}</span></div>`;
  const line = (name, value) => `<tr><td class="text-muted">${name}</td><td class="text-end">${value}</td></tr>`;

  const cash = p.cashSales || 0;
  let check;
  if (p.cashBalance == null)        check = `<span class="text-warning-emphasis">理論残高⚠️ 読み取れません</span>`;
  else if (cash === Number(p.cashBalance)) check = `<span class="text-success">理論残高✅</span>`;
  else {
    const diff = Number(p.cashBalance) - cash;
    check = `<span class="text-danger">理論残高❌ ${fmtCurrency(p.cashBalance)}（現金売上との差 ${diff < 0 ? "-" : "+"}${fmtCurrency(Math.abs(diff))}）</span>`;
  }

  return `
    <div class="mt-2">
      ${cell("合計数量", p.totalQty.toLocaleString())}
      ${cell("客単価",   money(p.customerUnitPrice))}
      ${cell("信計売上", fmtCurrency(p.cumulativeSales || 0))}
      ${cell("現金売上", fmtCurrency(cash))}
    </div>
    <div class="fw-bold mt-2 bulk-cash-check">${check}</div>
    <details class="mt-1" ${row.open ? "open" : ""} ontoggle="bulkRows[${i}].open = this.open">
      <summary class="small text-primary">他の項目を見る</summary>
      <table class="table table-sm small mb-2">
        ${line("ファイル",         `<span class="text-break">${esc(row.file.name)}</span>`)}
        ${line("店舗",             esc(d.store.name || "--"))}
        ${line("合計（税込み）",   fmtCurrency(p.total))}
        ${line("値引き",           fmtCurrency(p.discount))}
        ${line("値引き後の合計",   fmtCurrency(row.finalTotal))}
        ${line("取引数",           p.txCount)}
        ${line("合計（２）",       money(p.total2))}
        ${line("合計（３）理論在高", money(p.cashBalance))}
        ${line("入金",             fmtCurrency(sum(d.income)))}
        ${line("出金",             fmtCurrency(sum(d.expenses)))}
      </table>
      <table class="table table-sm small mb-0">
        <thead><tr><th>品名</th><th class="text-end">数量</th><th class="text-end">金額</th></tr></thead>
        <tbody>${d.items.map(it => `<tr><td>${esc(it.name || "（読み取れません）")}</td><td class="text-end">${it.quantity}</td><td class="text-end">${fmtCurrency(it.subtotal)}</td></tr>`).join("")}</tbody>
      </table>
    </details>`;
}

function renderBulkList() {
  const list = document.getElementById("bulk-list");
  const label = {
    waiting:   '<span class="badge bg-secondary">待ち</span>',
    analyzing: '<span class="badge bg-info">読み取り中…</span>',
    ok:        '<span class="badge bg-success">登録できます</span>',
    review:    '<span class="badge bg-warning text-dark">要確認</span>',
    saved:     '<span class="badge bg-primary">登録しました</span>',
    opened:    '<span class="badge bg-secondary">個別入力に移しました</span>',
    error:     '<span class="badge bg-danger">読み取り失敗</span>',
  };
  // 再描画しても、横にスライドした位置は保つ
  const scrollX = list.scrollLeft;
  list.innerHTML = bulkRows.map((row, i) => `
    <div class="bulk-card border rounded p-2" data-bulk="${i}">
      <div class="d-flex align-items-center justify-content-between mb-2">
        ${label[row.status]}
        <span class="small text-muted">${i + 1} / ${bulkRows.length}</span>
      </div>
      ${row.data ? `<input type="date" class="form-control form-control-sm bulk-date" value="${esc(row.date)}"
          ${bulkBusy || row.status === "saved" || row.status === "opened" ? "disabled" : ""} onchange="changeBulkDate(${i}, this.value)">`
        : `<div class="small text-break">${esc(row.file.name)}</div>`}
      ${row.status === "review" ? `<div class="small text-danger mt-1">${esc([...row.reasons, row.dupReason].filter(Boolean).join("／"))}</div>` : ""}
      ${row.data ? renderBulkValues(row, i) : ""}
      ${row.status === "review" && !bulkBusy
        ? `<div class="d-grid mt-2"><button type="button" class="btn btn-sm btn-outline-secondary" onclick="openBulkRow(${i})">個別に入力</button></div>` : ""}
    </div>`).join("");
  list.scrollLeft = scrollX;

  const okCount = bulkRows.filter(r => r.status === "ok").length;
  const btn = document.getElementById("btn-bulk-save");
  btn.classList.toggle("d-none", !okCount);
  btn.disabled = bulkBusy;
  btn.textContent = `出金のない ${okCount}件をまとめて登録`;
  document.getElementById("bulk-input").disabled = bulkBusy;
}

async function changeBulkDate(i, value) {
  bulkRows[i].date = value;
  await refreshBulkDuplicates();
  renderBulkList();
}

document.getElementById("bulk-input").addEventListener("change", async e => {
  const files = Array.from(e.target.files || []);
  e.target.value = "";
  if (!files.length || bulkBusy) return;

  bulkBusy = true;
  bulkRows = files.map(file => ({ file, status: "waiting", reasons: [], dupReason: "" }));
  renderBulkList();

  const analyze = functions.httpsCallable("analyzeReceipt");
  for (const row of bulkRows) {
    row.status = "analyzing";
    renderBulkList();
    try {
      if (!isPdfFile(row.file) && !row.file.type.startsWith("image/")) throw new Error("画像またはPDFではありません");
      if (row.file.size > 10 * 1024 * 1024) throw new Error("10MBを超えています");
      row.storagePath = receiptStoragePath(row.file);
      const ref = storage.ref(row.storagePath);
      await ref.put(row.file, receiptUploadMetadata(row.file));
      row.imageUrl = await ref.getDownloadURL();
      const result = await analyze({ imageUrls: [row.imageUrl], storagePath: row.storagePath });
      row.analysis = result.data;
      Object.assign(row, buildBulkRow(result.data));
      row.date   = result.data.receiptDate || "";
      row.status = "review";
    } catch (err) {
      console.error("Bulk analyze:", err);
      row.status = "error";
    }
  }
  try { await refreshBulkDuplicates(); }
  catch (err) { console.error("Bulk duplicate check:", err); showToast("登録済みの確認に失敗しました", "danger"); bulkRows.forEach(r => { if (r.data) { r.status = "review"; r.dupReason = "登録済みか確認できませんでした"; } }); }
  bulkBusy = false;
  renderBulkList();
});

document.getElementById("btn-bulk-save").addEventListener("click", async () => {
  if (bulkBusy) return;
  bulkBusy = true;
  renderBulkList();
  let saved = 0;
  try {
    await refreshBulkDuplicates();
    for (const row of bulkRows.filter(r => r.status === "ok")) {
      await db.collection("transactions").add({
        userId:      currentUser.uid,
        receiptDate: row.date,
        ...row.data,
        weather:     null,
        receipt:     { imageUrl: row.imageUrl, storagePath: row.storagePath, ocrRawText: row.analysis.ocrRawText || null, confidence: row.analysis.confidence ?? null },
        notes:       "",
        isVerified:  true,
        createdAt:   firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt:   firebase.firestore.FieldValue.serverTimestamp()
      });
      row.status = "saved";
      saved++;
    }
    showToast(`${saved}件の取引を保存しました`, "success");
  } catch (err) {
    console.error("Bulk save:", err);
    showToast(`保存に失敗しました（${saved}件は保存済み）: ` + err.message, "danger");
  }
  bulkBusy = false;
  renderBulkList();
});

// 要確認のレシートを、下のレシート追加フォームに読み込んで手で直せるようにする
function openBulkRow(i) {
  const row = bulkRows[i];
  clearForm();
  applyAnalysisToForm(row.analysis);
  if (row.date) document.getElementById("f-date").value = row.date;
  receiptRemote[0] = { storagePath: row.storagePath };
  const img = document.getElementById("preview-img-0");
  const ph  = document.getElementById("upload-ph-0");
  if (isPdfPath(row.storagePath)) {
    ph.innerHTML = `<i class="fa-solid fa-file-pdf fa-2x text-danger d-block mb-1"></i><div class="small text-break">${esc(row.file.name)}</div>`;
  } else {
    img.src = row.imageUrl;
    img.classList.remove("d-none");
    ph.classList.add("d-none");
  }
  document.getElementById("btn-analyze").disabled = false;
  row.status = "opened";
  renderBulkList();
  document.getElementById("receipt-form").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ============================================================
// 取引一覧
// ============================================================
async function loadTransactions() {
  const now = new Date();
  if (!document.getElementById("filter-month").value) {
    document.getElementById("filter-month").value = fmtYM(now);
  }
  updateFilterMonthRangeLabel();
  await applyFilters();
}

document.getElementById("btn-filter").addEventListener("click", applyFilters);
document.getElementById("filter-month").addEventListener("change", updateFilterMonthRangeLabel);
document.getElementById("filter-month-to").addEventListener("change", updateFilterMonthRangeLabel);

// 選択中の月フィルタ（開始月〜終了月）が、実際にどの日付範囲（21日〜翌20日）を指すかを表示する。
// 終了月を空にすると、開始月の1か月分。
function filterDateRange() {
  const from = document.getElementById("filter-month").value;
  const to   = document.getElementById("filter-month-to").value || from;
  if (!from) return null;
  return { startStr: periodRangeForMonth(from).startStr, endStr: periodRangeForMonth(to).endStr, invalid: to < from };
}

function updateFilterMonthRangeLabel() {
  const el = document.getElementById("filter-month-range");
  const r  = filterDateRange();
  if (!r) { el.textContent = ""; return; }
  el.textContent = r.invalid ? "終了月は開始月と同じか、それより後の月を選んでください" : `${r.startStr} 〜 ${r.endStr}`;
  el.classList.toggle("text-danger", r.invalid);
}

async function applyFilters() {
  const cat     = document.getElementById("filter-category").value;
  const keyword = document.getElementById("filter-keyword").value.toLowerCase();
  const range   = filterDateRange();
  if (range?.invalid) { showToast("終了月は開始月と同じか、それより後の月を選んでください", "warning"); return; }

  try {
    let q = db.collection("transactions")
      .where("userId", "==", currentUser.uid)
      .orderBy("receiptDate", "desc");

    if (range) {
      q = q.where("receiptDate", ">=", range.startStr)
           .where("receiptDate", "<=", range.endStr);
    }
    if (cat) q = q.where("category", "==", cat);

    const snap = await q.get();
    let txs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    if (keyword) {
      txs = txs.filter(t =>
        (t.store?.name || "").toLowerCase().includes(keyword) ||
        (t.notes       || "").toLowerCase().includes(keyword)
      );
    }

    allTxs       = txs;
    currentPage  = 1;
    renderTxTable();
  } catch (err) {
    console.error("Filter:", err);
    showToast("データ取得に失敗しました", "danger");
  }
}

function renderTxTable() {
  const tbody = document.getElementById("tx-tbody");
  const empty = document.getElementById("tx-empty");
  document.getElementById("tx-count-label").textContent = allTxs.length + "件";

  if (!allTxs.length) {
    tbody.innerHTML = "";
    empty.classList.remove("d-none");
    document.getElementById("tx-pages").innerHTML = "";
    return;
  }
  empty.classList.add("d-none");

  const start = (currentPage - 1) * PAGE_SIZE;
  const page  = allTxs.slice(start, start + PAGE_SIZE);

  tbody.innerHTML = page.map(tx => {
    const cat = CATEGORIES[tx.category] || UNKNOWN_CATEGORY;
    return `
      <tr class="tx-row" onclick="showTxDetail('${tx.id}')">
        <td>${tx.receiptDate || "--"}</td>
        <td>${esc(tx.store?.name || "不明")}</td>
        <td><span class="badge-cat" style="background:${cat.color}22;color:${cat.color}">${cat.label}</span></td>
        <td>${tx.weather ? `<span class="badge-weather">${WEATHER_EMOJI[tx.weather.condition] || "🌡️"} ${tx.weather.temp?.toFixed(1) || "--"}°C</span>` : ""}</td>
        <td class="text-end fw-bold">${fmtCurrency(tx.payment?.total || 0)}</td>
        <td class="text-muted small">${PAYMENT_LABELS[tx.payment?.method] || "--"}</td>
        <td><button class="btn btn-sm btn-outline-secondary" onclick="event.stopPropagation();showTxDetail('${tx.id}')"><i class="fa-solid fa-eye"></i></button></td>
      </tr>`;
  }).join("");

  renderPagination();
}

function renderPagination() {
  const pages = Math.ceil(allTxs.length / PAGE_SIZE);
  const ul    = document.getElementById("tx-pages");
  if (pages <= 1) { ul.innerHTML = ""; return; }

  let html = `<li class="page-item ${currentPage === 1 ? "disabled" : ""}">
    <a class="page-link" href="#" onclick="goPage(${currentPage - 1})">前へ</a></li>`;
  for (let i = 1; i <= pages; i++) {
    html += `<li class="page-item ${i === currentPage ? "active" : ""}">
      <a class="page-link" href="#" onclick="goPage(${i})">${i}</a></li>`;
  }
  html += `<li class="page-item ${currentPage === pages ? "disabled" : ""}">
    <a class="page-link" href="#" onclick="goPage(${currentPage + 1})">次へ</a></li>`;
  ul.innerHTML = html;
}

function goPage(p) { currentPage = p; renderTxTable(); }

// ============================================================
// 取引詳細モーダル
// ============================================================
function showTxDetail(txId) {
  activeTxId = txId;
  activeTx   = allTxs.find(t => t.id === txId);
  if (!activeTx) return;

  setTxModalMode("view");
  renderTxDetailView(activeTx);
  new bootstrap.Modal(document.getElementById("modal-tx")).show();
}

// 詳細/編集の切り替えでフッターボタンの表示を揃える
function setTxModalMode(mode) {
  const isEdit = mode === "edit";
  document.getElementById("btn-edit-tx").classList.toggle("d-none", isEdit);
  document.getElementById("btn-delete-tx").classList.toggle("d-none", isEdit);
  document.getElementById("btn-save-tx").classList.toggle("d-none", !isEdit);
  document.getElementById("btn-cancel-edit-tx").classList.toggle("d-none", !isEdit);
}

function renderTxDetailView(tx) {
  const cat          = CATEGORIES[tx.category] || UNKNOWN_CATEGORY;
  const expenseTotal = (tx.expenses || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const incomeTotal  = (tx.income   || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  // 合計(１)＝各種売上（明細の合計）－値引き
  const finalTotal   = itemsTotal(tx.items) - (tx.payment?.discount || 0);
  // 現金残高＝現金売上＋入金－出金
  const cashBalance  = (tx.payment?.cashSales || 0) + incomeTotal - expenseTotal;
  // 客単価＝値引き後の合計／取引数
  const txCount      = tx.payment?.txCount || 0;
  const cup          = txCount > 0 ? Math.round(finalTotal / txCount) : null;
  // 合計（２）＝信計売上＋現金売上
  const total2       = (tx.payment?.cumulativeSales != null || tx.payment?.cashSales != null)
    ? (tx.payment?.cumulativeSales || 0) + (tx.payment?.cashSales || 0)
    : null;
  const body         = document.getElementById("modal-tx-body");

  body.innerHTML = `
    <div class="row g-3">
      <div class="col-md-6">
        <h6 class="text-muted small fw-bold text-uppercase">基本情報</h6>
        <table class="table table-sm">
          <tr><td class="text-muted">日付</td><td>${tx.receiptDate || "--"}</td></tr>
          <tr><td class="text-muted">店舗</td><td>${esc(tx.store?.name || "不明")}</td></tr>
          <tr><td class="text-muted">カテゴリ</td><td>
            <span class="badge-cat" style="background:${cat.color}22;color:${cat.color}">${cat.label}</span>
          </td></tr>
          <tr><td class="fw-bold">合計</td><td class="fw-bold fs-5">${fmtCurrency(tx.payment?.total || 0)}</td></tr>
          <tr><td class="text-muted">値引き</td><td>${tx.payment?.discount ? `-${fmtCurrency(tx.payment.discount)}` : "--"}</td></tr>
          <tr><td class="fw-bold">値引き後合計</td><td class="fw-bold">${fmtCurrency(finalTotal)}</td></tr>
          <tr><td class="text-muted">客数</td><td>${tx.payment?.txCount ?? "--"} 件</td></tr>
          <tr><td class="text-muted">客単価</td><td>${cup != null ? fmtCurrency(cup) : "--"}</td></tr>
          <tr><td class="text-muted">信計売上</td><td>${tx.payment?.cumulativeSales != null ? fmtCurrency(tx.payment.cumulativeSales) : "--"}</td></tr>
          <tr><td class="text-muted">現金売上</td><td>${tx.payment?.cashSales != null ? fmtCurrency(tx.payment.cashSales) : "--"}</td></tr>
          <tr><td class="text-muted">合計（２）</td><td>${total2 != null ? fmtCurrency(total2) : "--"}</td></tr>
          <tr><td class="text-muted">合計（３）理論在高</td><td>${tx.payment?.cashBalance != null ? fmtCurrency(tx.payment.cashBalance) : "--"}</td></tr>
          <tr><td class="text-muted text-danger">出金合計</td><td class="text-danger">${expenseTotal ? `-${fmtCurrency(expenseTotal)}` : "--"}</td></tr>
          <tr><td class="fw-bold text-primary">現金残高</td><td class="fw-bold text-primary">${fmtCurrency(cashBalance)}</td></tr>
        </table>
        ${tx.notes ? `<div class="small"><span class="text-muted">メモ: </span>${esc(tx.notes)}</div>` : ""}
        ${tx.tags?.length ? `<div class="mt-2">${tx.tags.map(t => `<span class="badge bg-secondary me-1">${esc(t)}</span>`).join("")}</div>` : ""}
      </div>
      <div class="col-md-6">
        ${tx.weather ? `
          <h6 class="text-muted small fw-bold text-uppercase">天気情報</h6>
          <div class="p-3 rounded mb-3" style="background:#e3f2fd;">
            <div class="d-flex align-items-center gap-2 mb-2">
              <span class="fs-3">${WEATHER_EMOJI[tx.weather.condition] || "🌡️"}</span>
              <div>
                <div class="fw-bold">${tx.weather.temp?.toFixed(1) || "--"}°C</div>
                <div class="small text-muted">${tx.weather.description || "--"}</div>
              </div>
            </div>
            <div class="small text-muted">
              💧 湿度 ${tx.weather.humidity || "--"}% &nbsp;
              💨 風速 ${tx.weather.windSpeed?.toFixed(1) || "--"} m/s
            </div>
            <div class="small text-muted mt-1">📍 ${tx.weather.location || "--"}</div>
          </div>` : ""}
        ${tx.receipt?.imageUrl ? `
          <h6 class="text-muted small fw-bold text-uppercase">レシート画像</h6>
          ${isPdfPath(tx.receipt.storagePath || "") ? `
            <a href="${tx.receipt.imageUrl}" target="_blank" rel="noopener" class="btn btn-outline-danger btn-sm mb-3">
              <i class="fa-solid fa-file-pdf me-1"></i>PDFを開く
            </a>` : `
            <img src="${tx.receipt.imageUrl}" class="img-fluid rounded mb-3" style="max-height:200px;" alt="">`}` : ""}
        ${tx.items?.length ? `
          <h6 class="text-muted small fw-bold text-uppercase">明細</h6>
          <div class="table-responsive">
          <table class="table table-sm">
            <thead><tr><th>品名</th><th>数量</th><th class="text-end">金額</th></tr></thead>
            <tbody>${tx.items.map(i =>
              `<tr><td>${esc(i.name)}</td><td>${i.quantity}</td><td class="text-end">${fmtCurrency(i.subtotal || i.unitPrice)}</td></tr>`
            ).join("")}</tbody>
          </table>
          </div>` : ""}
        ${tx.expenses?.length ? `
          <h6 class="text-muted small fw-bold text-uppercase">出金内訳</h6>
          <div class="table-responsive">
          <table class="table table-sm">
            <thead><tr><th>項目</th><th class="text-end">金額</th></tr></thead>
            <tbody>${tx.expenses.map(e =>
              `<tr><td>${esc(e.name || "出金")}</td><td class="text-end text-danger">-${fmtCurrency(e.amount)}</td></tr>`
            ).join("")}</tbody>
          </table>
          </div>` : ""}
        ${tx.income?.length ? `
          <h6 class="text-muted small fw-bold text-uppercase">入金内訳</h6>
          <div class="table-responsive">
          <table class="table table-sm">
            <thead><tr><th>項目</th><th class="text-end">金額</th></tr></thead>
            <tbody>${tx.income.map(i =>
              `<tr><td>${esc(i.name || "入金")}</td><td class="text-end text-success">${fmtCurrency(i.amount)}</td></tr>`
            ).join("")}</tbody>
          </table>
          </div>` : ""}
      </div>
    </div>`;
}

// ------------------------------------------------------------
// 編集フォーム（「レシート追加」画面と同じ項目・見た目で、OCR誤読などを手動で修正する）
// ------------------------------------------------------------
let editReceiptItems = [];

function renderTxEditForm(tx) {
  editReceiptItems = (tx.items    || []).map(r => ({ ...r }));
  editExpenseItems = (tx.expenses || []).map(r => ({ ...r }));
  editIncomeItems  = (tx.income   || []).map(r => ({ ...r }));

  const p    = tx.payment || {};
  const body = document.getElementById("modal-tx-body");
  body.innerHTML = `
    <form id="tx-edit-form">
      <div class="row g-3">
        <div class="col-6">
          <label class="form-label small fw-bold">取引日 *</label>
          <input type="text" class="form-control" id="edit-date" value="${esc(tx.receiptDate || "")}" required
            placeholder="YYYY-MM-DD" pattern="\d{4}-\d{2}-\d{2}" inputmode="numeric">
        </div>
        <div class="col-6">
          <label class="form-label small fw-bold">カテゴリ</label>
          <select class="form-select" id="edit-category" onchange="renderEditItems()">
            ${Object.entries(CATEGORIES).map(([k, c]) =>
              `<option value="${k}" ${tx.category === k ? "selected" : ""}>${c.label}</option>`
            ).join("")}
          </select>
        </div>
        <div class="col-12">
          <label class="form-label small fw-bold">店舗名</label>
          <input type="text" class="form-control" id="edit-store" value="${esc(tx.store?.name || "")}" placeholder="例：セブンイレブン">
        </div>

        <div class="col-12">
          <div class="d-flex align-items-center justify-content-between mb-2">
            <label class="form-label small fw-bold mb-0">明細</label>
            <button type="button" class="btn btn-sm btn-outline-primary" onclick="addEditItem()">
              <i class="fa-solid fa-plus me-1"></i>追加
            </button>
          </div>
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th style="min-width:110px">品名</th>
                  <th style="min-width:70px">数量</th>
                  <th style="min-width:110px">金額</th>
                  <th></th>
                </tr>
              </thead>
              <tbody id="edit-items-container"></tbody>
            </table>
          </div>
        </div>

        <div class="col-12">
          <label class="form-label small fw-bold">合計（税込み合計）</label>
          <div class="input-group">
            <span class="input-group-text">¥</span>
            <input type="number" class="form-control bg-light" id="edit-total" min="0" placeholder="0" readonly>
          </div>
        </div>

        <div class="col-6 col-md-3">
          <label class="form-label small fw-bold">総点数</label>
          <input type="number" class="form-control bg-light" id="edit-total-qty" min="0" placeholder="0" readonly>
        </div>
        <div class="col-6 col-md-3">
          <label class="form-label small fw-bold">取引数</label>
          <input type="number" class="form-control" id="edit-tx-count" min="0" placeholder="0" value="${p.txCount ?? ""}" oninput="recalcEditFinalTotal()">
        </div>
        <div class="col-6 col-md-3">
          <label class="form-label small fw-bold">値引き</label>
          <div class="input-group">
            <span class="input-group-text">¥</span>
            <input type="number" class="form-control" id="edit-discount" min="0" placeholder="0" value="${p.discount || 0}" oninput="recalcEditFinalTotal()">
          </div>
        </div>
        <div class="col-6 col-md-3">
          <label class="form-label small fw-bold">値引き後の合計</label>
          <div class="input-group">
            <span class="input-group-text">¥</span>
            <input type="number" class="form-control bg-light" id="edit-final-total" min="0" placeholder="0" readonly>
          </div>
        </div>

        <div class="col-6">
          <label class="form-label small fw-bold">客単価</label>
          <div class="input-group">
            <span class="input-group-text">¥</span>
            <input type="number" class="form-control bg-light" id="edit-cup" min="0" placeholder="0" readonly>
          </div>
        </div>
        <div class="col-6">
          <label class="form-label small fw-bold">信計売上</label>
          <div class="input-group">
            <span class="input-group-text">¥</span>
            <input type="number" class="form-control" id="edit-cumsales" min="0" placeholder="0" value="${p.cumulativeSales ?? ""}" oninput="updateEditTotal2(); updateEditCashBalance()">
          </div>
        </div>
        <div class="col-6 col-md-4">
          <label class="form-label small fw-bold">現金売上</label>
          <div class="input-group">
            <span class="input-group-text">¥</span>
            <input type="number" class="form-control" id="edit-cashsales" min="0" placeholder="0" value="${p.cashSales ?? ""}" oninput="updateEditTotal2(); updateEditCashBalance()">
          </div>
        </div>
        <div class="col-6 col-md-4">
          <label class="form-label small fw-bold">合計（２）</label>
          <div class="input-group">
            <span class="input-group-text">¥</span>
            <input type="number" class="form-control bg-light" id="edit-total2" min="0" placeholder="0" readonly>
          </div>
        </div>
        <div class="col-12 col-md-4">
          <label class="form-label small fw-bold">合計（３）理論在高</label>
          <div class="input-group">
            <span class="input-group-text">¥</span>
            <input type="number" class="form-control" id="edit-registerbalance" min="0" placeholder="0" value="${p.cashBalance ?? ""}">
          </div>
        </div>

        <div class="col-12">
          <div class="d-flex align-items-center justify-content-between mb-2">
            <label class="form-label small fw-bold mb-0"><i class="fa-solid fa-arrow-down me-1 text-success"></i>入金</label>
            <button type="button" class="btn btn-sm btn-outline-success" onclick="addEditCashRow('income')">
              <i class="fa-solid fa-plus me-1"></i>追加
            </button>
          </div>
          <div id="edit-income-container"></div>
        </div>

        <div class="col-12">
          <div class="d-flex align-items-center justify-content-between mb-2">
            <label class="form-label small fw-bold mb-0"><i class="fa-solid fa-arrow-up me-1 text-danger"></i>出金</label>
            <button type="button" class="btn btn-sm btn-outline-danger" onclick="addEditCashRow('expense')">
              <i class="fa-solid fa-plus me-1"></i>追加
            </button>
          </div>
          <div id="edit-expense-container"></div>
          <div class="d-flex justify-content-end align-items-center mt-2">
            <span class="small fw-bold me-2 text-danger">出金合計</span>
            <div class="input-group input-group-sm" style="width:160px">
              <span class="input-group-text">¥</span>
              <input type="number" class="form-control bg-light text-danger fw-bold" id="edit-expense-total" readonly placeholder="0">
            </div>
          </div>
          <div class="d-flex justify-content-end align-items-center mt-2">
            <span class="small fw-bold me-2 text-primary">現金残高</span>
            <div class="input-group input-group-sm" style="width:160px">
              <span class="input-group-text">¥</span>
              <input type="number" class="form-control bg-light text-primary fw-bold" id="edit-cash-balance" readonly placeholder="0">
            </div>
          </div>
        </div>

        <div class="col-12">
          <label class="form-label small fw-bold">メモ</label>
          <textarea class="form-control" id="edit-notes" rows="2" placeholder="任意のメモ">${esc(tx.notes || "")}</textarea>
        </div>
      </div>
    </form>`;

  renderEditItems();
  renderEditCash("expense");
  renderEditCash("income");
  recalcEditFinalTotal();
}

// ------------------------------------------------------------
// 編集: 明細
// ------------------------------------------------------------
function addEditItem() {
  editReceiptItems.push({ name: "", quantity: 1, unitPrice: 0, subtotal: 0 });
  renderEditItems();
}
function removeEditItem(i) { editReceiptItems.splice(i, 1); renderEditItems(); }
function updateEditItem(i, field, val) {
  editReceiptItems[i][field] = val;
  if (field === "name" && val) delete editReceiptItems[i].rawName;
  recalcEditItemTotals();
}
// スマートフォンでも横スクロール（table-responsive）で全列を見られるよう、
// グリッドではなく<tr>で組み立てる（edit-items-containerはHTML側で<tbody>になっている）
function renderEditItems() {
  const el = document.getElementById("edit-items-container");
  const isBremen = document.getElementById("edit-category")?.value === "bremen";
  applyItemNameMode(editReceiptItems, isBremen);
  el.innerHTML = editReceiptItems.map((item, i) => `
    <tr>
      <td>
        ${renderItemNameField(item.name, item.rawName || item.ocrName, `updateEditItem(${i},'name',this.value)`, isBremen)}
      </td>
      <td>
        <input type="number" class="form-control form-control-sm item-qty-input" placeholder="数量" min="0"
          value="${item.quantity ?? ""}" oninput="updateEditItem(${i},'quantity',+this.value)" onchange="updateEditItem(${i},'quantity',+this.value)">
      </td>
      <td>
        <div class="input-group input-group-sm">
          <span class="input-group-text">¥</span>
          <input type="number" class="form-control item-amount-input" placeholder="金額" min="0"
            value="${item.subtotal ?? item.unitPrice ?? ""}" oninput="updateEditItem(${i},'subtotal',+this.value)" onchange="updateEditItem(${i},'subtotal',+this.value)">
        </div>
      </td>
      <td class="text-end">
        <button type="button" class="btn btn-sm btn-outline-danger" onclick="removeEditItem(${i})">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </td>
    </tr>
  `).join("") || `<tr><td colspan="4" class="text-muted small">なし</td></tr>`;
  recalcEditItemTotals();
}
function recalcEditItemTotals() {
  // 総点数＝明細の数量の合計（画面に表示されている値をそのまま合計する）
  const qtyInputs = document.querySelectorAll("#edit-items-container .item-qty-input");
  const el = document.getElementById("edit-total-qty");
  if (el) el.value = Array.from(qtyInputs).reduce((s, i) => s + (Number(i.value) || 0), 0);
  recalcEditFinalTotal();
}

// ------------------------------------------------------------
// 編集: 値引き後の合計 / 現金残高
// 合計(１)＝各種売上（明細の合計、税込み）－値引き、として算出する
// ------------------------------------------------------------
function recalcEditFinalTotal() {
  // 画面に表示されている金額欄の値を直接合計する（editReceiptItems側の値と表示がずれていても、
  // 目に見えている数字どおりに合計されるようにするため）
  const amountInputs = document.querySelectorAll("#edit-items-container .item-amount-input");
  const subtotal   = Array.from(amountInputs).reduce((s, i) => s + (Math.round(Number(i.value)) || 0), 0);
  const discount   = Number(document.getElementById("edit-discount")?.value) || 0;
  const finalTotal = Math.max(0, subtotal - discount);
  const elTotal = document.getElementById("edit-total");
  if (elTotal) elTotal.value = subtotal;
  const el = document.getElementById("edit-final-total");
  if (el) el.value = finalTotal;

  // 客単価＝値引き後の合計／取引数
  const txCount = Number(document.getElementById("edit-tx-count")?.value) || 0;
  const elCup = document.getElementById("edit-cup");
  if (elCup) elCup.value = txCount > 0 ? Math.round(finalTotal / txCount) : "";

  updateEditTotal2();
  updateEditCashBalance();
}
// 合計（２）＝信計売上＋現金売上
function updateEditTotal2() {
  const cum  = Number(document.getElementById("edit-cumsales")?.value)  || 0;
  const cash = Number(document.getElementById("edit-cashsales")?.value) || 0;
  const el = document.getElementById("edit-total2");
  if (el) el.value = cum + cash;
}
// 現金残高＝現金売上＋入金－出金（レシートの[理論在高]セクションと同じ考え方）
function updateEditCashBalance() {
  const cashSales    = Number(document.getElementById("edit-cashsales")?.value)      || 0;
  const expenseTotal = Number(document.getElementById("edit-expense-total")?.value)  || 0;
  const incomeTotal  = editIncomeItems.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const el = document.getElementById("edit-cash-balance");
  if (el) el.value = cashSales + incomeTotal - expenseTotal || "";
}

// ------------------------------------------------------------
// 編集: 入金 / 出金
// ------------------------------------------------------------
function addEditCashRow(type) {
  const list = type === "income" ? editIncomeItems : editExpenseItems;
  list.push({ name: "", amount: 0 });
  renderEditCash(type);
}
function removeEditCashRow(type, i) {
  const list = type === "income" ? editIncomeItems : editExpenseItems;
  list.splice(i, 1);
  renderEditCash(type);
}
function updateEditCashRow(type, i, field, val) {
  const list = type === "income" ? editIncomeItems : editExpenseItems;
  list[i][field] = val;
  if (type === "expense") updateEditExpenseTotal();
  else                    updateEditCashBalance();
}
function updateEditExpenseTotal() {
  const total = editExpenseItems.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const el = document.getElementById("edit-expense-total");
  if (el) el.value = total || "";
  updateEditCashBalance();
}
function renderEditCash(type) {
  const list  = type === "income" ? editIncomeItems : editExpenseItems;
  const el    = document.getElementById(`edit-${type}-container`);
  if (type === "expense") updateEditExpenseTotal(); else updateEditCashBalance();
  const color = type === "income" ? "success" : "danger";
  el.innerHTML = list.map((row, i) => `
    <div class="row g-2 mb-2 align-items-center">
      <div class="col-6">
        <input type="text" class="form-control form-control-sm" placeholder="${type === "income" ? "入金名" : "出金名"}"
          value="${esc(row.name)}" oninput="updateEditCashRow('${type}',${i},'name',this.value)">
      </div>
      <div class="col-5">
        <div class="input-group input-group-sm">
          <span class="input-group-text">¥</span>
          <input type="number" class="form-control" placeholder="金額" min="0"
            value="${row.amount || ""}" oninput="updateEditCashRow('${type}',${i},'amount',+this.value)">
        </div>
      </div>
      <div class="col-1 text-end">
        <button type="button" class="btn btn-sm btn-outline-${color}" onclick="removeEditCashRow('${type}',${i})">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
    </div>
  `).join("") || `<div class="text-muted small">なし</div>`;
}

document.getElementById("btn-edit-tx").addEventListener("click", () => {
  if (!activeTx) return;
  renderTxEditForm(activeTx);
  setTxModalMode("edit");
});

document.getElementById("btn-cancel-edit-tx").addEventListener("click", () => {
  if (!activeTx) return;
  renderTxDetailView(activeTx);
  setTxModalMode("view");
});

document.getElementById("btn-save-tx").addEventListener("click", async () => {
  if (!activeTxId || !activeTx) return;

  const date = document.getElementById("edit-date").value.trim();
  if (!date) { showToast("日付を入力してください", "warning"); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    showToast("日付はYYYY-MM-DD形式で入力してください（例: 2026-05-21）", "warning");
    return;
  }

  const val = id => {
    const v = document.getElementById(id).value;
    return v === "" ? null : Number(v);
  };

  syncItemsFromDom("edit-items-container", editReceiptItems);

  const update = {
    receiptDate: date,
    store:    { ...(activeTx.store || {}), name: document.getElementById("edit-store").value.trim() },
    // 候補外の品名が空欄＋色付きで出ていて、選び直さなかった明細は、元の品名を消さずにそのまま残す
    items:    editReceiptItems.map(({ rawName, ...i }) => ({ ...i, name: i.name || rawName || "" })),
    category: document.getElementById("edit-category").value,
    payment: {
      ...(activeTx.payment || {}),
      total:             Number(document.getElementById("edit-total").value)     || 0,
      totalQty:          Number(document.getElementById("edit-total-qty").value) || 0,
      txCount:           val("edit-tx-count")        ?? 0,
      discount:          Number(document.getElementById("edit-discount").value)  || 0,
      customerUnitPrice: val("edit-cup"),
      cumulativeSales:   val("edit-cumsales"),
      cashSales:         val("edit-cashsales"),
      total2:            val("edit-total2"),
      cashBalance:       val("edit-registerbalance"),
    },
    expenses:   editExpenseItems.filter(r => r.name || r.amount),
    income:     editIncomeItems.filter(r => r.name || r.amount),
    notes:      document.getElementById("edit-notes").value,
    isVerified: true,
    updatedAt:  firebase.firestore.FieldValue.serverTimestamp()
  };

  try {
    await db.collection("transactions").doc(activeTxId).update(update);
    showToast("保存しました", "success");

    const idx = allTxs.findIndex(t => t.id === activeTxId);
    if (idx !== -1) {
      allTxs[idx] = { ...allTxs[idx], ...update, updatedAt: new Date() };
      activeTx = allTxs[idx];
    }
    renderTxTable();
    renderTxDetailView(activeTx);
    setTxModalMode("view");
  } catch (e) {
    console.error(e);
    showToast("保存に失敗しました", "danger");
  }
});

document.getElementById("btn-delete-tx").addEventListener("click", async () => {
  if (!activeTxId || !confirm("この取引を削除しますか？")) return;
  try {
    await db.collection("transactions").doc(activeTxId).delete();
    showToast("削除しました", "success");
    bootstrap.Modal.getInstance(document.getElementById("modal-tx")).hide();
    allTxs = allTxs.filter(t => t.id !== activeTxId);
    renderTxTable();
  } catch (e) {
    showToast("削除に失敗しました", "danger");
  }
});

// ============================================================
// Excelエクスポート共通: 締め日ユーティリティ（21日〜翌20日を1期間とする）
// 売上・現金・仕入帳の3つのExcel出力すべてでこの期間区切りを使う
// ============================================================
const toLocalStr = d =>
  `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;

function periodStartOf(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return d >= 21 ? new Date(y, m - 1, 21) : new Date(y, m - 2, 21);
}

// dates: "YYYY-MM-DD" 文字列の配列 → 各々が属する21日〜翌20日の期間を、早い順に
// [{ start, end, sheetName }, ...] として返す
function getBillingPeriods(dates) {
  const map = new Map();
  dates.forEach(ds => {
    const ps  = periodStartOf(ds);
    const key = toLocalStr(ps);
    if (!map.has(key)) map.set(key, ps);
  });
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, start]) => {
      const end       = new Date(start.getFullYear(), start.getMonth() + 1, 20);
      const sheetName = `${start.getMonth()+1}.${start.getDate()}-${end.getMonth()+1}.${end.getDate()}`;
      return { start, end, sheetName };
    });
}

// "YYYY-MM"（締め月）→ その月度の21日〜翌20日の実日付範囲を "YYYY-MM-DD" 文字列で返す。
// 例: "2026-05" → 2026-04-21〜2026-05-20（取引一覧の月フィルタ、Excel出力と揃える）
function periodRangeForMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  const start  = new Date(y, m - 2, 21);
  const end    = new Date(y, m - 1, 20);
  return { startStr: toLocalStr(start), endStr: toLocalStr(end) };
}

// 現金出納帳の書式（bremen現金出納帳2026年.xlsmの月シート「7月分」の1〜42行×A〜F列の各セルから書き出したもの）。
// palette: n=フォント z=文字サイズ b=太字 f=表示形式 bd=罫線（上下左右の順、1=細線） al=配置[横,縦,折り返し]
// classes: 行ごとの「列→palette番号」の並び / rowClass: 1〜42行目がどのclassか
const CASH_TPL = {
  palette: [{"n":"ＭＳ Ｐゴシック","z":11},{"n":"ＭＳ Ｐゴシック","z":16,"al":["right","",0]},{"n":"ＭＳ Ｐゴシック","z":16},{"n":"ＭＳ Ｐゴシック","z":11,"f":"#,##0 ;[Red](#,##0)","al":["right","",0]},{"n":"ＭＳ Ｐゴシック","z":11,"bd":"0100","al":["center","",0]},{"n":"ＭＳ Ｐゴシック","z":11,"al":["right","",0]},{"n":"ＭＳ Ｐゴシック","z":11,"al":["left","",0]},{"n":"ＭＳ Ｐゴシック","z":11,"bd":"1000","al":["center","",0]},{"n":"ＭＳ Ｐゴシック","z":11,"f":"#,##0 ;[Red](#,##0)"},{"n":"ＭＳ Ｐゴシック","z":11,"al":["center","",0]},{"n":"ＭＳ Ｐゴシック","z":11,"bd":"1111","al":["distributed","middle",0]},{"n":"ＭＳ Ｐゴシック","z":11,"f":"#,##0 ;[Red](#,##0)","bd":"1111","al":["distributed","middle",0]},{"n":"ＭＳ Ｐゴシック","z":11,"bd":"1111"},{"n":"ＭＳ Ｐゴシック","z":11,"f":"#,##0 ;[Red](#,##0)","bd":"1111"},{"n":"ＭＳ Ｐゴシック","z":11,"f":"yyyy\"年\"m\"月\"d\"日\"","bd":"1111"}],
  classes: [[0,1,2,3,4,4],[0,5,6,5,7,7],[0,5,6,8,8,8],[0,0,0,8,8,8],[9,10,10,11,11,11],[0,12,12,13,13,13],[0,14,12,13,13,13],[0,12,10,13,13,13]],
  rowClass: [0,1,2,3,4,5,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,7]
};

function applyCashTplStyle(cell, row, col) {
  const s = CASH_TPL.palette[CASH_TPL.classes[CASH_TPL.rowClass[row - 1]][col - 1]];
  cell.font = { name: s.n, size: s.z, bold: !!s.b, family: 3, charset: 128 };
  if (s.f) cell.numFmt = s.f;
  if (s.bd) {
    const side = i => (s.bd[i] === "1" ? { style: "thin", color: { argb: "FF000000" } } : undefined);
    cell.border = { top: side(0), bottom: side(1), left: side(2), right: side(3) };
  }
  if (s.al) cell.alignment = { horizontal: s.al[0] || undefined, vertical: s.al[1] || undefined, wrapText: !!s.al[2] };
}

// 期間の最終シートの印刷範囲（A1:F42）の下に、「113,500円との差額」の照合行を付ける
function appendCashCheckRow(ws, diff) {
  const font = { name: "ＭＳ Ｐゴシック", size: 11, bold: true, family: 3, charset: 128 };
  ws.getCell("C44").value = "照合（113,500円との差額）";
  ws.getCell("C44").font = font;
  ws.getCell("F44").value = diff;
  ws.getCell("F44").numFmt = "#,##0 ;[Red](#,##0)";
  ws.getCell("F44").font = { ...font, color: { argb: diff === 0 ? "FF2E7D32" : "FFC62828" } };
  const thin = { style: "thin", color: { argb: "FF000000" } };
  ["C44", "D44", "E44", "F44"].forEach(a => { ws.getCell(a).border = { top: thin, bottom: thin, left: thin, right: thin }; });
}

// 売上Excelの書式（Bremencote売上テンプレート.xlsxの1〜35行×A〜Z列の各セルから書き出したもの）。
// palette: 書式の種類（f=表示形式 z=文字サイズ b=太字 fill=背景色 bd=罫線 t/b/l/r（K=黒 G=緑） al=配置）
// classes: 行ごとの「列→palette番号」の並び / rowClass: 1〜35行目がどのclassか
const SALES_TPL = {
  palette: [{"z":11,"b":1},{"f":"m/d;@","z":11,"b":1},{"f":"0_);[Red](0)","z":11,"b":1},{"f":"\"¥\"#,##0_);[Red](\"¥\"#,##0)","z":11,"b":1},{"f":"#,##0_ ","z":11,"b":1},{"z":11,"b":1,"bd":{"b":"K"}},{"f":"m/d;@","z":11,"fill":"CCFFCC","bd":{"t":"K","b":"K","l":"K","r":"K"}},{"z":11,"fill":"CCFFCC","bd":{"t":"K","b":"K","l":"K","r":"K"}},{"z":10,"b":1,"bd":{"t":"K","b":"K","l":"K","r":"K"},"al":["center","middle"]},{"f":"#,##0_ ","z":10,"b":1,"bd":{"t":"K","b":"K","l":"K","r":"K"},"al":["center","middle"]},{"z":11,"b":1,"bd":{"t":"K","b":"K","l":"K","r":"K"}},{"f":"0_ ","z":11,"b":1,"bd":{"t":"K","b":"K","l":"K","r":"K"}},{"f":"\"¥\"#,##0;\"¥\"-#,##0","z":11,"b":1,"bd":{"t":"K","b":"K","l":"K","r":"K"}},{"f":"#,##0_ ","z":11,"b":1,"bd":{"t":"K","b":"K","l":"K","r":"K"}},{"f":"#,##0_ ","z":11,"b":1,"fill":"CCFFFF","bd":{"t":"K","b":"K","l":"K","r":"K"}},{"f":"#,##0_ ","z":11,"b":1,"fill":"FFFFFF","bd":{"t":"K","b":"K","l":"K","r":"K"}},{"z":11,"b":1,"bd":{"t":"G","b":"G","l":"G","r":"G"}},{"f":"m/d;@","z":11,"b":1,"fill":"CCFFCC","bd":{"t":"K","b":"K","l":"K","r":"K"}},{"z":11,"b":1,"fill":"CCFFCC","bd":{"t":"K","b":"K","l":"K","r":"K"}},{"f":"@","z":10,"b":1,"bd":{"t":"K","b":"K","l":"K","r":"K"},"al":["center","middle"]},{"f":"#,##0_ ","z":11,"b":1,"fill":"CCFFFF","bd":{"t":"K","l":"K","r":"K"}},{"f":"#,##0_ ","z":11,"b":1,"bd":{"t":"K","l":"K","r":"K"}},{"f":"m/d;@","z":11,"b":1,"bd":{"t":"G","l":"G","r":"G"}},{"z":11,"b":1,"bd":{"t":"G","l":"G","r":"G"}},{"z":11,"b":1,"bd":{"t":"K","l":"K","r":"K"}},{"z":10,"b":1,"bd":{"t":"G","b":"G","l":"G","r":"G"}},{"f":"#,##0_ ","z":11,"b":1,"bd":{"t":"G","b":"G","l":"G","r":"G"}},{"f":"0_ ","z":11,"b":1,"bd":{"t":"G","b":"G","l":"G","r":"G"}},{"f":"#,##0_ ","z":11,"b":1,"fill":"CCFFFF","bd":{"t":"G","b":"G","l":"G","r":"G"}},{"f":"#,##0_ ","z":11,"b":1,"fill":"FFFF99","bd":{"t":"G","b":"G","l":"G","r":"G"}},{"f":"m/d;@","z":10,"bd":{"t":"G","b":"G","l":"G","r":"G"}},{"z":10,"bd":{"t":"G","b":"G","l":"G","r":"G"}},{"z":10,"b":1,"bd":{"t":"K","b":"K","r":"K"}},{"f":"#,##0_ ","z":10,"b":1,"bd":{"t":"K","b":"K","l":"K","r":"K"}},{"f":"#,##0_);[Red](#,##0)","z":11,"b":1,"bd":{"t":"G","b":"G","l":"G","r":"G"}},{"f":"\"¥\"#,##0;\"¥\"-#,##0","z":11,"b":1,"bd":{"t":"G","b":"G","l":"G","r":"G"}},{"f":"\"¥\"#,##0_);[Red](\"¥\"#,##0)","z":11,"b":1,"bd":{"t":"G","b":"G","l":"G","r":"G"}}],
  classes: [[0,0,0,1,2,0,0,0,0,0,0,3,0,4,0,0,0,0,0,0,0,0,0,0,0,5],[6,7,7,8,9,10,11,10,12,13,11,14,15,13,11,11,11,11,11,16,11,11,11,11,11,12],[17,18,18,19,19,10,11,10,13,13,12,14,13,13,13,13,13,13,13,13,13,13,13,13,13,13],[17,18,18,19,19,10,11,10,13,13,12,20,21,13,13,13,13,13,13,13,13,13,13,13,13,13],[22,23,24,25,19,26,27,26,26,26,27,28,29,13,13,13,13,13,13,13,13,13,13,13,13,26],[30,31,31,32,33,16,34,16,35,26,27,27,36,13,11,11,11,11,11,16,11,11,11,11,11,16]],
  rowClass: [0,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,3,4,5]
};

function applySalesTplStyle(cell, row, col) {
  const s = SALES_TPL.palette[SALES_TPL.classes[SALES_TPL.rowClass[row - 1]][col - 1]];
  // schemeを付けるとExcel側でテーマのフォント（この出力ではCalibri）に置き換わってしまうため付けない
  cell.font = { name: "游ゴシック", family: 3, charset: 128, size: s.z, bold: !!s.b };
  if (s.f)    cell.numFmt = s.f;
  if (s.fill) cell.fill   = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + s.fill } };
  // 見やすさのため、縦位置は全セル中央にそろえ、見出し行（2行目）は折り返して中央寄せにする
  const isHeader = row === 2;
  // 数値の列（F〜Z）は、万一列幅を超えても見切れたり「####」になったりせず、文字を縮めて収める
  const isNumber = row >= 3 && row <= 34 && col >= 6;
  cell.alignment = { horizontal: isHeader ? "center" : (s.al?.[0] || undefined), vertical: "middle", wrapText: isHeader, shrinkToFit: isNumber };
  if (s.bd) {
    const side = k => s.bd[k] ? { style: "thin", color: { argb: s.bd[k] === "G" ? "FF008000" : "FF000000" } } : undefined;
    cell.border = { top: side("t"), bottom: side("b"), left: side("l"), right: side("r") };
  }
}

async function exportToExcel() {
  if (!allTxs.length) { showToast("エクスポートするデータがありません", "warning"); return; }

  // 売上テンプレート（Bremencote売上テンプレート.xlsx）と同じ列構成・見出し・書式で出力する。
  // 見出しの括弧書きは、アプリ側のどの項目を集計するかを示している。
  const DAYS      = ["日", "月", "火", "水", "木", "金", "土"];
  const PROD_COLS = ["調理パン", "焼きこみ", "菓子パン", "焼き菓子", "フランスパン", "デニッシュ", "ブレッド", "ジュース", "コーヒー", "未登録商品", "その他"];
  // 商品列の見出しはテンプレートの表記（半角カナ混じり）。品名の判定にはPROD_COLSを使う
  const HEADERS   = [
    "月日", "曜日", "", "天気/気温", "コメント", "個数(総点数)", "客単価", "客数(取引数)",
    "売上(値引き後の合計)", "入金", "入金(同志社)",
    "合計(売上(値引き後の合計)＋入金＋入金(同志社))",
    "合計(Bremenの売上(値引き後の合計)＋Coteacoteの売上(値引き後の合計))",
    "値引き",
    "調理パン", "焼きこみ", "菓子パン", "焼き菓子", "フランスパン", "ﾃﾞﾆｯｼｭ", "ブレッド", "ジュース", "ｺｰﾋー", "未登録商品", "その他",
    "売上(値引き～その他までをSUM)"
  ];
  // 月間計の下に付く、レジの部門名との対応表（テンプレートのとおり）
  const LEGEND = [
    "月日", "曜日", "", "天気/気温", "コメント", "個数", "", "",
    "売上", "入金", "入金", "計", "", "ﾎﾟｲﾝﾄｶｰﾄﾞ",
    "ｻﾝﾄﾞ・調理", "焼きこみ", "菓子パン・焼込", "焼き菓子", "フランスパン", "ﾃﾞﾆｯｼｭ", "ブレッド", "ジュース", "ｺｰﾋー", "未登録商品", "その他", ""
  ];
  const FIRST_ROW = 3, LAST_ROW = 33;           // 日付行（最大31日分）
  const TOTAL_ROW = 34, LEGEND_ROW = 35;
  const colLetter = n => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

  const byDate = {};
  allTxs.forEach(tx => {
    const k = tx.receiptDate || "";
    if (!byDate[k]) byDate[k] = [];
    byDate[k].push(tx);
  });

  // 「Bremen」の列にはcote a cote以外の取引（旧分類の取引を含む）を集計し、
  // cote a coteの売上は「合計(Bremen＋Coteacote)」列にだけ加算する
  const isCote   = t => t.category === "cote_a_cote";
  const salesOf  = txs => txs.reduce((s, t) => s + (itemsTotal(t.items) - (t.payment?.discount || 0)), 0);

  const wb   = new ExcelJS.Workbook();

  getBillingPeriods(Object.keys(byDate))
    .forEach(({ start, end, sheetName }) => {
      const ws = wb.addWorksheet(sheetName);

      // 数字が見切れない（####にならない）よう、最大の月間計（7桁・マイナス含む）でも余裕のある幅にする
      const widths = [8, 7, 3, 15, 18, 11, 11, 11, 15, 12, 14, 17, 17, 13, 13, 13, 13, 13, 15, 13, 13, 13, 13, 14, 13, 17];
      widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      ws.properties.defaultRowHeight = 18;

      // 1行目: 店名と期間
      const fmtD = d => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
      ws.getCell("A1").value = "bremen";
      ws.getCell("D1").value = `${fmtD(start)}～${fmtD(end)}`;

      // 2行目: 見出し（色・罫線・書式は最後にテンプレートどおり一括で適用する）
      HEADERS.forEach((h, i) => { ws.getCell(2, i + 1).value = h || null; });

      // 日別の集計値を作る（月間計の「計算結果」の保持にも使う）
      const days = [];
      let cur = new Date(start);
      while (cur <= end) {
        const ds      = toLocalStr(cur);
        const all     = byDate[ds] || [];
        const txs     = all.filter(t => !isCote(t));
        const coteTxs = all.filter(isCote);

        const weather    = (txs.find(t => t.weather) || coteTxs.find(t => t.weather))?.weather;
        const weatherTxt = weather
          ? `${weather.description || weather.condition || ""}/${Number.isFinite(weather.temp) ? weather.temp.toFixed(1) : ""}℃`
          : "";
        const notes      = [...new Set(txs.map(t => t.notes).filter(Boolean))].join("、");
        // 合計(１)＝各種売上（明細の合計）－値引き、を取引ごとに算出して日計する
        const totalSales = salesOf(txs);
        const discount   = txs.reduce((s, t) => s + (t.payment?.discount || 0), 0);
        const txCount    = txs.reduce((s, t) => s + (t.payment?.txCount  || 0), 0);
        const totalQty   = txs.reduce((s, t) =>
          s + (t.payment?.totalQty || (t.items || []).reduce((is, item) => is + (Number(item.quantity) || 0), 0)), 0);
        // 客単価＝値引き後の合計／取引数
        const cup        = txCount > 0 ? Math.round(totalSales / txCount) : null;

        const allInc         = txs.flatMap(t => t.income || []);
        const doshisha       = allInc.filter(r => r.name === "同志社").reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const nonDoshishaInc = allInc.filter(r => r.name !== "同志社").reduce((s, r) => s + (Number(r.amount) || 0), 0);

        const prod = Object.fromEntries(PROD_COLS.map(p => [p, 0]));
        let hasUnnamedItems = false;
        txs.forEach(t => (t.items || []).forEach(item => {
          const amt  = Number(item.subtotal) || Number(item.unitPrice) || 0;
          const name = item.name || "";
          const col  = PROD_COLS.slice(0, -2).find(c => name === c);
          // 9商品列にもマッチせず「その他」でもない項目（名前が空、または「未登録商品」など
          // 想定外の部門名で印字されている場合を含む）はすべて未登録商品に計上する
          if (col)                    prod[col]         += amt;
          else if (name === "その他")  prod["その他"]     += amt;
          else                       { prod["未登録商品"] += amt; hasUnnamedItems = true; }
        }));

        days.push({
          cur: new Date(cur),
          has: txs.length > 0,
          hasAny: all.length > 0,
          weatherTxt, notes, totalQty, cup, txCount, totalSales, discount,
          nonDoshishaInc, doshisha,
          lTotal: totalSales + nonDoshishaInc + doshisha,
          // 合計(Bremen＋Coteacote)は、両店の「売上(値引き後の合計)」の和
          mTotal: totalSales + salesOf(coteTxs),
          prod, hasUnnamedItems,
          zTotal: PROD_COLS.reduce((s, p) => s + (prod[p] || 0), 0) - discount,
        });
        cur.setDate(cur.getDate() + 1);
      }

      // 3〜33行目: 日付行（31日分の枠を常に用意する）
      const sums = {};
      const addSum = (key, v) => { sums[key] = (sums[key] || 0) + (Number(v) || 0); };
      for (let i = 0; i < LAST_ROW - FIRST_ROW + 1; i++) {
        const r = FIRST_ROW + i;
        const d = days[i];
        const set = (col, value) => {
          if (value !== undefined && value !== null && value !== "") ws.getCell(r, col).value = value;
        };

        // A〜C: 月日・曜日（日付はシリアル値で入れ、m/d表示にする）
        set(1, d ? new Date(Date.UTC(d.cur.getFullYear(), d.cur.getMonth(), d.cur.getDate())) : null);
        set(2, d ? DAYS[d.cur.getDay()] : null);
        set(4, d?.has || d?.hasAny ? d.weatherTxt : "");
        set(5, d?.notes);
        set(6, d?.has ? d.totalQty : null);
        set(7, d?.has && d.cup != null ? d.cup : null);
        set(8, d?.has ? d.txCount : null);
        set(9,  d?.has ? d.totalSales : null);
        set(10, d?.has && d.nonDoshishaInc ? d.nonDoshishaInc : null);
        set(11, d?.has && d.doshisha ? d.doshisha : null);
        // L（売上＋入金＋入金(同志社)）とZ（値引き〜その他の合計）。
        // 式にするとExcelが「隣接セルを除外している」と緑の三角印を各セルに出して見にくいため、値で入れる
        if (d?.has) {
          ws.getCell(r, 12).value = d.lTotal;
          ws.getCell(r, 26).value = d.zTotal;
        }
        set(13, d?.hasAny ? d.mTotal : null);
        set(14, d?.has && d.discount ? -d.discount : null);
        PROD_COLS.forEach((p, k) => {
          const v = d?.has ? (p === "未登録商品" ? (d.hasUnnamedItems ? d.prod[p] : null) : (d.prod[p] || null)) : null;
          set(15 + k, v);
        });

        if (d?.has) {
          addSum("F", d.totalQty); addSum("H", d.txCount); addSum("I", d.totalSales);
          addSum("J", d.nonDoshishaInc); addSum("K", d.doshisha); addSum("L", d.lTotal);
          addSum("N", d.discount ? -d.discount : 0);
          PROD_COLS.forEach((p, k) => addSum(colLetter(15 + k), d.prod[p]));
          addSum("Z", d.zTotal);
        }
        if (d?.hasAny) addSum("M", d.mTotal);
      }

      // 34行目: 月間計
      const t = (col) => sums[col] || 0;
      const setTotal = (col, formula, result) => {
        ws.getCell(TOTAL_ROW, col).value = { formula, result };
      };
      ws.getCell(TOTAL_ROW, 1).value = "月間計";
      setTotal(6, `SUM(F${FIRST_ROW}:F${LAST_ROW})`, t("F"));
      setTotal(7, `IF(H${TOTAL_ROW}=0,"",I${TOTAL_ROW}/H${TOTAL_ROW})`, t("H") ? t("I") / t("H") : "");
      setTotal(8, `SUM(H${FIRST_ROW}:H${LAST_ROW})`, t("H"));
      for (let col = 9; col <= 26; col++) {
        const L = colLetter(col);
        setTotal(col, `SUM(${L}${FIRST_ROW}:${L}${LAST_ROW})`, t(L));
      }

      // 35行目: レジの部門名との対応表
      LEGEND.forEach((h, i) => { ws.getCell(LEGEND_ROW, i + 1).value = h || null; });

      // 色・罫線・フォント・表示形式・配置は、テンプレートの各セルの書式をそのまま適用する
      for (let r = 1; r <= LEGEND_ROW; r++) {
        for (let c = 1; c <= 26; c++) applySalesTplStyle(ws.getCell(r, c), r, c);
      }

      // 見やすさ: 行の高さを明示（既定のままだと游ゴシックの数字の上が欠けるため）、
      // 長い見出しは折り返して全文が見えるようにし、月日・曜日と見出し行は横にスクロールしても固定する
      ws.getRow(1).height = 22;
      ws.getRow(2).height = 84;
      for (let r = FIRST_ROW; r <= LEGEND_ROW; r++) ws.getRow(r).height = 22;
      ws.views = [{ state: "frozen", xSplit: 3, ySplit: 2 }];
    });

  const buffer = await wb.xlsx.writeBuffer();
  const blob   = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const a   = document.createElement("a");
  a.href     = url;
  a.download = "bremen_export.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================
// Excel現金エクスポート
// ============================================================
async function exportToCashExcel() {
  if (!allTxs.length) { showToast("エクスポートするデータがありません", "warning"); return; }

  const byDate = {};
  allTxs.forEach(tx => {
    const k = tx.receiptDate || "";
    if (!byDate[k]) byDate[k] = [];
    byDate[k].push(tx);
  });
  // 1日分のレジャー行（売上・クレジット/電子マネー・出金各行・京信への入金）を組み立てる
  const buildRowsForDate = ds => {
    const txs   = byDate[ds] || [];
    const [yy, mm, dd] = ds.split("-").map(Number);
    // 月日はExcelの日付として入れる（表示は「2026年7月21日」の形式）
    const label = new Date(Date.UTC(yy, mm - 1, dd));
    const out   = [];
    txs.forEach(tx => {
      // 合計(１)＝各種売上（明細の合計）－値引き
      const finalTotal = itemsTotal(tx.items) - (tx.payment?.discount || 0);
      const cumSales   = tx.payment?.cumulativeSales || 0;
      const cashSales  = tx.payment?.cashSales || 0;
      const expTotal   = (tx.expenses || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
      const incTotal   = (tx.income   || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
      // 京信への入金額はレシートに印字された「合計（３）理論在高」をそのまま使う
      // （他の数字からの逆算にすると必ず帳尻が合ってしまい、照合チェックとして機能しないため）
      const cashBal = tx.payment?.cashBalance ?? (cashSales + incTotal - expTotal);
      out.push({ label, desc: "売上",                incomeAmt: finalTotal, expenseAmt: 0,        delta: +finalTotal });
      out.push({ label, desc: "クレジット　電子マネー", incomeAmt: 0,          expenseAmt: cumSales, delta: -cumSales   });
      (tx.income || []).forEach(inc => {
        const amt = Number(inc.amount) || 0;
        if (amt > 0) out.push({ label, desc: inc.name || "入金", incomeAmt: amt, expenseAmt: 0, delta: +amt });
      });
      (tx.expenses || []).forEach(exp => {
        const amt = Number(exp.amount) || 0;
        if (amt > 0) out.push({ label, desc: exp.name || "出金", incomeAmt: 0, expenseAmt: amt, delta: -amt });
      });
      out.push({ label, desc: "京信へ",               incomeAmt: 0,          expenseAmt: cashBal,  delta: -cashBal    });
    });
    return out;
  };

  const ROWS_PER_SHEET = 35; // 出納帳の月シートは7〜41行の35行が明細。6行目が前月繰越、42行目が合計
  const CASH_FLOAT = 113500;
  const wb = new ExcelJS.Workbook();

  // 出納帳（bremen現金出納帳2026年.xlsmの月シート）と同じ並び・書式・印刷設定でシートを作る。
  //   prevName: 前のシート名（あれば前月繰越をその合計行の残高への参照にする。無ければ数値）
  //   period:   このシートの期間（日付の入力規則に使う）
  const buildSheet = (name, prevName, startBal, sheetRows, period) => {
    const ws = wb.addWorksheet(name, { views: [{ zoomScale: 110, zoomScaleNormal: 110 }] });
    ws.properties.defaultRowHeight = 13;
    [1.453125, 15.36328125, 35.08984375, 14.26953125, 14.26953125, 14.26953125].forEach((w, i) => { ws.getColumn(i + 1).width = w; });

    ws.getCell("B1").value = "現金";
    ws.getCell("C1").value = "出納帳";
    ws.getCell("D1").value = "営業所名";
    ws.mergeCells("E1:F1");
    ws.getCell("E1").value = "bremen";
    ws.mergeCells("E2:F2");
    ["月日", "摘要", "入金", "出金", "残高"].forEach((h, i) => { ws.getCell(5, i + 2).value = h; });
    ws.getCell("C6").value = "前月繰越";
    ws.getCell("F6").value = prevName ? { formula: `'${prevName}'!F42`, result: startBal } : startBal;

    // 残高は式（直前の残高＋入金−出金）にしておき、後から手で直しても追従するようにする
    let balance = startBal, totalIncome = 0, totalExpense = 0;
    for (let i = 0; i < ROWS_PER_SHEET; i++) {
      const r = 7 + i, row = sheetRows[i];
      if (row) {
        balance += row.delta; totalIncome += row.incomeAmt; totalExpense += row.expenseAmt;
        ws.getCell(r, 2).value = row.label;
        ws.getCell(r, 3).value = row.desc;
        if (row.incomeAmt)  ws.getCell(r, 4).value = row.incomeAmt;
        if (row.expenseAmt) ws.getCell(r, 5).value = row.expenseAmt;
      }
      ws.getCell(r, 6).value = { formula: `IF(B${r}="","",F${r - 1}+D${r}-E${r})`, result: row ? balance : "" };
    }
    ws.getCell("C42").value = "合計";
    ws.getCell("D42").value = { formula: "SUM(D7:D41)", result: totalIncome };
    ws.getCell("E42").value = { formula: "SUM(E7:E41)", result: totalExpense };
    ws.getCell("F42").value = { formula: "SUM(F6,D42,-E42)", result: balance };

    for (let r = 1; r <= 42; r++) for (let c = 1; c <= 6; c++) applyCashTplStyle(ws.getCell(r, c), r, c);
    ws.getRow(1).height = 19; ws.getRow(2).height = 22.9; ws.getRow(3).height = 21;
    for (let r = 7; r <= 42; r++) ws.getRow(r).height = 19.9;

    // 日付の入力規則（この期間の日付だけ）と、印刷の設定（A4縦・A1:F42・1〜5行目を毎ページ・左上にシート名）
    if (period) {
      for (let r = 7; r <= 41; r++) {
        ws.getCell(r, 2).dataValidation = {
          type: "date", operator: "between", allowBlank: true, showErrorMessage: true,
          errorTitle: "入力エラー", error: "入力した日付は間違いです！",
          formulae: [new Date(Date.UTC(period.start.getFullYear(), period.start.getMonth(), period.start.getDate())),
                     new Date(Date.UTC(period.end.getFullYear(),   period.end.getMonth(),   period.end.getDate()))],
        };
      }
    }
    ws.pageSetup = {
      paperSize: 9, orientation: "portrait", scale: 100, fitToPage: false,
      margins: { left: 0.61, right: 0.23, top: 0.53, bottom: 0.47, header: 0.21, footer: 0.2 },
      printArea: "A1:F42", printTitlesRow: "1:5",
    };
    ws.headerFooter = { oddHeader: "&L&14&A" };
    return { balance, ws };
  };

  // 期間（前月21日〜当月20日）ごとに「N月分」のシートを作り、35行を超える分は「N月分 (2)」「(3)」…に続ける。
  // 残高は期間をまたいで通しで繰り越し、各期間の最終シートに、期間末に113,500円と一致するかの照合行を付ける。
  const periods = getBillingPeriods(Object.keys(byDate).filter(Boolean));
  let carryBal = CASH_FLOAT, prevName = null;
  const results = [], usedBases = new Set();

  if (!periods.length) {
    buildSheet("現金出納帳", null, carryBal, [], null);
  } else {
    periods.forEach(period => {
      const { start, end } = period;
      const periodRows = [];
      const cur = new Date(start);
      while (cur <= end) {
        periodRows.push(...buildRowsForDate(toLocalStr(cur)));
        cur.setDate(cur.getDate() + 1);
      }
      if (!periodRows.length) return; // データが無い期間はシートを作らない

      // 例: 7/21〜8/20 → 「8月分」。12か月を超えて同じ月が重なる場合だけ年を付けて区別する
      let base = `${end.getMonth() + 1}月分`;
      if (usedBases.has(base)) base = `${end.getFullYear()}年${base}`;
      usedBases.add(base);

      let pageNum = 1, lastWs = null, pageBal = carryBal;
      for (let i = 0; i < periodRows.length; i += ROWS_PER_SHEET) {
        const name = pageNum === 1 ? base : `${base} (${pageNum})`;
        ({ balance: pageBal, ws: lastWs } = buildSheet(name, prevName, pageBal, periodRows.slice(i, i + ROWS_PER_SHEET), period));
        prevName = name;
        pageNum++;
      }
      carryBal = pageBal;

      const diff = carryBal - CASH_FLOAT;
      appendCashCheckRow(lastWs, diff);
      results.push({ sheetName: base, diff });
    });
  }

  const mismatches = results.filter(r => r.diff !== 0);
  showToast(
    mismatches.length === 0
      ? "照合チェック: すべての期間で現金残高が113,500円と一致しました"
      : `照合チェック: ${mismatches.map(m => `${m.sheetName}（差額 ${m.diff > 0 ? "+" : ""}${m.diff.toLocaleString()}円）`).join("、")} が一致しません`,
    mismatches.length === 0 ? "success" : "warning"
  );

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const a   = document.createElement("a");
  a.href     = url;
  a.download = "bremen_現金.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================
// 仕入帳（小口）
// ============================================================
async function exportToPurchaseLedgerExcel() {
  if (!allTxs.length) { showToast("エクスポートするデータがありません", "warning"); return; }

  // 日付ごとに出金（会社名・金額）をまとめる
  const byDate = {};
  allTxs.forEach(tx => {
    const ds = tx.receiptDate || "";
    (tx.expenses || []).forEach(exp => {
      const amt = Number(exp.amount) || 0;
      if (amt <= 0) return;
      (byDate[ds] = byDate[ds] || []).push({ name: exp.name || "出金", amount: amt });
    });
  });
  const dateKeys = Object.keys(byDate).filter(Boolean);
  if (!dateKeys.length) { showToast("出金データがありません", "warning"); return; }

  const wb   = new ExcelJS.Workbook();
  const thin = { style: "thin" };

  // 期間（21日〜翌20日）ごとにシートを分ける
  getBillingPeriods(dateKeys).forEach(({ start, end, sheetName }) => {
    const periodDates = [];
    const cur = new Date(start);
    while (cur <= end) {
      const ds = toLocalStr(cur);
      if (byDate[ds]) periodDates.push(ds);
      cur.setDate(cur.getDate() + 1);
    }
    if (!periodDates.length) return; // データが無い期間はシートを作らない

    const ws = wb.addWorksheet(sheetName);
    ws.columns = [
      { width: 12 }, { width: 8 }, { width: 26 }, { width: 8 }, { width: 12 }, { width: 12 }, { width: 12 },
    ];
    ws.addRow(["日付", "コード", "会社名", "個数", "単価", "金額", "当日の金額合計"]);

    let periodTotal = 0;
    periodDates.forEach(ds => {
      const d     = new Date(ds + "T00:00:00");
      const label = `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()}`;
      const rows  = byDate[ds];
      const dayTotal = rows.reduce((s, r) => s + r.amount, 0);
      periodTotal += dayTotal;

      rows.forEach((r, i) => {
        ws.addRow([
          i === 0 ? label : "",
          "",
          r.name,
          1,
          r.amount,
          r.amount,
          i === rows.length - 1 ? dayTotal : "",
        ]);
      });
    });

    const totalRow = ws.addRow(["", "", "出金合計", "", "", "", periodTotal]);
    totalRow.getCell(3).font = { bold: true };
    totalRow.getCell(7).font = { bold: true };

    for (let r = 1; r <= ws.rowCount; r++) {
      for (let c = 1; c <= 7; c++) {
        ws.getCell(r, c).border = { top: thin, bottom: thin, left: thin, right: thin };
      }
    }
    ws.getRow(1).font = { bold: true };
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const a   = document.createElement("a");
  a.href     = url;
  a.download = "bremen_仕入帳.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================
// 予算
// ============================================================
function loadBudget() {
  const now = new Date();
  const ym  = fmtYM(now);
  if (!document.getElementById("budget-month").value) {
    document.getElementById("budget-month").value = ym;
  }
  renderBudgetInputs();
  loadBudgetData(ym);
}

document.getElementById("budget-month").addEventListener("change", e => loadBudgetData(e.target.value));

function renderBudgetInputs() {
  document.getElementById("budget-inputs").innerHTML = Object.entries(CATEGORIES).map(([k, cat]) => `
    <div class="d-flex align-items-center mb-3">
      <span style="width:120px;" class="small fw-bold">
        <i class="fa-solid ${cat.icon} me-2" style="color:${cat.color}"></i>${cat.label}
      </span>
      <div class="input-group input-group-sm">
        <span class="input-group-text">¥</span>
        <input type="number" class="form-control budget-input" id="bi-${k}" min="0" placeholder="0" oninput="updateBudgetTotal()">
      </div>
    </div>`
  ).join("");
}

function updateBudgetTotal() {
  let t = 0;
  document.querySelectorAll(".budget-input").forEach(el => { t += Number(el.value) || 0; });
  document.getElementById("budget-total-display").textContent = fmtCurrency(t);
}

async function loadBudgetData(month) {
  if (!currentUser || !month) return;
  try {
    const doc = await db.collection("budgets").doc(`${currentUser.uid}_${month}`).get();
    if (doc.exists) {
      const limits = doc.data().limits || {};
      Object.keys(CATEGORIES).forEach(k => {
        const el = document.getElementById("bi-" + k);
        if (el && limits[k]) el.value = limits[k];
      });
      updateBudgetTotal();
    }

    const snap = await db.collection("transactions")
      .where("userId",      "==", currentUser.uid)
      .where("receiptDate", ">=", month + "-01")
      .where("receiptDate", "<=", month + "-31")
      .get();
    renderBudgetProgress(snap.docs.map(d => d.data()));
  } catch (err) {
    console.error("Budget:", err);
  }
}

function renderBudgetProgress(txs) {
  const spent = {};
  txs.forEach(tx => {
    const k = tx.category || "other";
    spent[k] = (spent[k] || 0) + (tx.payment?.total || 0);
  });

  document.getElementById("budget-progress").innerHTML = Object.entries(CATEGORIES).map(([k, cat]) => {
    const limit = Number(document.getElementById("bi-" + k)?.value) || 0;
    const s     = spent[k] || 0;
    const pct   = limit > 0 ? Math.min((s / limit) * 100, 100) : 0;
    const over  = s > limit && limit > 0;
    return `
      <div class="budget-progress mb-3">
        <div class="d-flex justify-content-between mb-1">
          <span class="small fw-bold">
            <i class="fa-solid ${cat.icon} me-1" style="color:${cat.color}"></i>${cat.label}
          </span>
          <span class="small ${over ? "text-over fw-bold" : "text-muted"}">
            ${fmtCurrency(s)} / ${limit > 0 ? fmtCurrency(limit) : "未設定"}
          </span>
        </div>
        <div class="progress">
          <div class="progress-bar" role="progressbar" style="width:${pct}%;background:${over ? "#c62828" : cat.color};"></div>
        </div>
      </div>`;
  }).join("");
}

document.getElementById("btn-save-budget").addEventListener("click", async () => {
  const month = document.getElementById("budget-month").value;
  if (!month) { showToast("月を選択してください", "warning"); return; }

  const limits = {};
  Object.keys(CATEGORIES).forEach(k => { limits[k] = Number(document.getElementById("bi-" + k)?.value) || 0; });
  limits.total = Object.values(limits).reduce((s, v) => s + v, 0);

  try {
    await db.collection("budgets").doc(`${currentUser.uid}_${month}`).set({
      userId: currentUser.uid, month, limits,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    showToast("予算を保存しました", "success");
  } catch (err) {
    showToast("保存に失敗しました", "danger");
  }
});

// ============================================================
// 請求書
// ============================================================
let invoiceItems = [];
let invoiceFile  = null;

function initAddInvoice() {
  const today = new Date();
  document.getElementById("inv-date").value =
    `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
  invoiceItems = [{ code: "", name: "", quantity: 1, unitPrice: 0, amount: 0 }];
  renderInvoiceItems();
  recalcInvoiceTotal();
}

// 画像アップロード
document.addEventListener("DOMContentLoaded", () => {
  const slot  = document.getElementById("inv-upload-slot");
  const input = document.getElementById("inv-file-input");
  if (!slot || !input) return;

  slot.addEventListener("dragover",  e => { e.preventDefault(); slot.classList.add("dragover"); });
  slot.addEventListener("dragleave", () => slot.classList.remove("dragover"));
  slot.addEventListener("drop", e => {
    e.preventDefault(); slot.classList.remove("dragover");
    if (e.dataTransfer.files[0]) handleInvoiceFile(e.dataTransfer.files[0]);
  });
  input.addEventListener("change", () => {
    if (input.files[0]) handleInvoiceFile(input.files[0]);
  });
});

function handleInvoiceFile(file) {
  if (!file.type.startsWith("image/")) { showToast("画像ファイルを選択してください", "danger"); return; }
  if (file.size > 10 * 1024 * 1024)   { showToast("10MB 以下の画像を選択してください", "danger"); return; }
  invoiceFile = file;
  const reader = new FileReader();
  reader.onload = e => {
    const img = document.getElementById("inv-preview-img");
    img.src = e.target.result;
    img.classList.remove("d-none");
    document.getElementById("inv-upload-ph").classList.add("d-none");
    document.getElementById("btn-analyze-inv").disabled = false;
  };
  reader.readAsDataURL(file);
}

function clearInvoiceSlot() {
  invoiceFile = null;
  document.getElementById("inv-file-input").value = "";
  document.getElementById("inv-preview-img").classList.add("d-none");
  document.getElementById("inv-upload-ph").classList.remove("d-none");
  document.getElementById("btn-analyze-inv").disabled = true;
}

document.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("btn-analyze-inv");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    if (!invoiceFile) return;
    const progress = document.getElementById("inv-analyze-progress");
    const status   = document.getElementById("inv-analyze-status");
    progress.classList.remove("d-none");
    btn.disabled = true;
    try {
      status.textContent = "画像をアップロード中...";
      const path = `invoices/${currentUser.uid}/${Date.now()}_${invoiceFile.name}`;
      const ref  = storage.ref(path);
      await ref.put(invoiceFile);
      const url  = await ref.getDownloadURL();

      status.textContent = "AI で解析中...";
      const fn     = functions.httpsCallable("analyzeInvoice");
      const result = await fn({ imageUrls: [url] });

      if (result.data) applyInvoiceAnalysis(result.data);
      showToast("解析が完了しました", "success");
    } catch (e) {
      console.error("InvoiceAnalyze:", e);
      showToast("解析に失敗しました: " + (e.message || "不明なエラー"), "danger");
    } finally {
      progress.classList.add("d-none");
      btn.disabled = false;
    }
  });
});

function applyInvoiceAnalysis(data) {
  if (data.companyName) document.getElementById("inv-company").value = data.companyName;
  if (data.date)        document.getElementById("inv-date").value    = data.date;
  if (data.items?.length) {
    invoiceItems = data.items.map(it => ({
      code:      it.code      || "",
      name:      it.name      || "",
      quantity:  Number(it.quantity)  || 0,
      unitPrice: Number(it.unitPrice) || 0,
      amount:    Number(it.amount)    || 0,
    }));
    renderInvoiceItems();
  }
  recalcInvoiceTotal();
}

function addInvoiceItem() {
  invoiceItems.push({ code: "", name: "", quantity: 1, unitPrice: 0, amount: 0 });
  renderInvoiceItems();
}

function removeInvoiceItem(i) {
  invoiceItems.splice(i, 1);
  renderInvoiceItems();
  recalcInvoiceTotal();
}

function updateInvoiceItem(i, field, val) {
  invoiceItems[i][field] = (field === "quantity" || field === "unitPrice") ? (Number(val) || 0) : val;
  if (field === "quantity" || field === "unitPrice") {
    invoiceItems[i].amount = invoiceItems[i].quantity * invoiceItems[i].unitPrice;
    const el = document.getElementById(`inv-amount-${i}`);
    if (el) el.value = invoiceItems[i].amount || "";
  }
  recalcInvoiceTotal();
}

function recalcInvoiceTotal() {
  const total = invoiceItems.reduce((s, it) => s + (it.amount || 0), 0);
  const el = document.getElementById("inv-total");
  if (el) el.textContent = `¥${total.toLocaleString()}`;
}

function renderInvoiceItems() {
  const tbody = document.getElementById("inv-items-body");
  if (!tbody) return;
  tbody.innerHTML = invoiceItems.map((it, i) => `
    <tr>
      <td><input type="text" class="form-control form-control-sm" value="${it.code}"
        oninput="updateInvoiceItem(${i},'code',this.value)"></td>
      <td><input type="text" class="form-control form-control-sm" value="${it.name}"
        oninput="updateInvoiceItem(${i},'name',this.value)"></td>
      <td><input type="number" class="form-control form-control-sm" value="${it.quantity || ""}" min="0"
        oninput="updateInvoiceItem(${i},'quantity',this.value)"></td>
      <td><input type="number" class="form-control form-control-sm" value="${it.unitPrice || ""}" min="0"
        oninput="updateInvoiceItem(${i},'unitPrice',this.value)"></td>
      <td><input type="number" class="form-control form-control-sm bg-light" id="inv-amount-${i}"
        value="${it.amount || ""}" readonly></td>
      <td><button class="btn btn-sm btn-link text-danger p-0" onclick="removeInvoiceItem(${i})">
        <i class="fa-solid fa-xmark"></i></button></td>
    </tr>`).join("");
}

async function saveInvoice() {
  const company = document.getElementById("inv-company").value.trim();
  const date    = document.getElementById("inv-date").value;
  if (!company) { showToast("会社名を入力してください", "warning"); return; }
  if (!date)    { showToast("日付を入力してください", "warning"); return; }

  const items = invoiceItems.map(it => ({
    code: it.code, name: it.name,
    quantity: it.quantity, unitPrice: it.unitPrice, amount: it.amount,
  }));
  const total = items.reduce((s, it) => s + (it.amount || 0), 0);

  try {
    await db.collection("invoices").add({
      userId:      currentUser.uid,
      companyName: company,
      date,
      items,
      total,
      createdAt:   firebase.firestore.FieldValue.serverTimestamp(),
    });
    showToast("請求書を保存しました", "success");
    document.getElementById("inv-company").value = "";
    invoiceItems = [{ code: "", name: "", quantity: 1, unitPrice: 0, amount: 0 }];
    renderInvoiceItems();
    recalcInvoiceTotal();
  } catch (err) {
    console.error(err);
    showToast("保存に失敗しました", "danger");
  }
}

async function loadInvoices() {
  const container = document.getElementById("inv-list-body");
  if (!container) return;
  container.innerHTML = `<div class="text-center py-4"><div class="spinner-border spinner-border-sm"></div></div>`;

  try {
    const snap = await db.collection("invoices")
      .where("userId", "==", currentUser.uid)
      .orderBy("date", "desc")
      .get();

    if (snap.empty) {
      container.innerHTML = `<div class="text-center text-muted py-4">請求書がありません</div>`;
      return;
    }

    container.innerHTML = `
      <div class="table-responsive">
        <table class="table table-hover align-middle">
          <thead class="table-light">
            <tr><th>日付</th><th>会社名</th><th class="text-end">合計</th><th></th></tr>
          </thead>
          <tbody>
            ${snap.docs.map(doc => {
              const d = doc.data();
              return `<tr style="cursor:pointer" onclick="showInvoiceDetail('${doc.id}')">
                <td>${d.date || ""}</td>
                <td>${d.companyName || ""}</td>
                <td class="text-end fw-bold">¥${(d.total || 0).toLocaleString()}</td>
                <td class="text-end">
                  <button class="btn btn-sm btn-outline-danger"
                    onclick="event.stopPropagation();deleteInvoice('${doc.id}')">
                    <i class="fa-solid fa-trash"></i>
                  </button>
                </td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>`;
  } catch (err) {
    console.error(err);
    container.innerHTML = `<div class="text-danger small">読み込みに失敗しました</div>`;
  }
}

async function showInvoiceDetail(id) {
  try {
    const doc = await db.collection("invoices").doc(id).get();
    if (!doc.exists) return;
    const inv = doc.data();

    document.getElementById("modal-inv-body").innerHTML = `
      <div class="row mb-3">
        <div class="col"><strong>会社名：</strong>${inv.companyName || ""}</div>
        <div class="col text-end"><strong>日付：</strong>${inv.date || ""}</div>
      </div>
      <div class="table-responsive">
        <table class="table table-sm table-bordered mb-0">
          <thead class="table-light">
            <tr>
              <th>商品コード</th><th>商品名</th>
              <th class="text-end">数量</th>
              <th class="text-end">単価</th>
              <th class="text-end">金額</th>
            </tr>
          </thead>
          <tbody>
            ${(inv.items || []).map(it => `
              <tr>
                <td>${it.code || ""}</td>
                <td>${it.name || ""}</td>
                <td class="text-end">${it.quantity ?? ""}</td>
                <td class="text-end">¥${(it.unitPrice || 0).toLocaleString()}</td>
                <td class="text-end">¥${(it.amount || 0).toLocaleString()}</td>
              </tr>`).join("")}
          </tbody>
          <tfoot>
            <tr class="table-light">
              <td colspan="4" class="text-end fw-bold">合計</td>
              <td class="text-end fw-bold">¥${(inv.total || 0).toLocaleString()}</td>
            </tr>
          </tfoot>
        </table>
      </div>`;

    document.getElementById("btn-delete-inv").onclick = () => deleteInvoice(id);
    new bootstrap.Modal(document.getElementById("modal-inv")).show();
  } catch (err) {
    console.error(err);
    showToast("読み込みに失敗しました", "danger");
  }
}

async function deleteInvoice(id) {
  if (!confirm("この請求書を削除しますか？")) return;
  try {
    await db.collection("invoices").doc(id).delete();
    bootstrap.Modal.getInstance(document.getElementById("modal-inv"))?.hide();
    showToast("削除しました", "success");
    loadInvoices();
  } catch (err) {
    console.error(err);
    showToast("削除に失敗しました", "danger");
  }
}

// ============================================================
// ユーティリティ
// ============================================================
// 合計(１) = 各種売上（調理パン・焼きこみ・菓子パン・デニッシュ・フランスパン・ブレッド・
// 焼き菓子・ジュース・コーヒー・その他・未登録商品）を合わせた金額 − 値引き、として算出する。
// 部門ごとの仕分けは表示上のことで、全明細を単純合計すれば同じ値になるためこれで足りる。
function itemsTotal(items) {
  return (items || []).reduce((s, it) => s + (Number(it.subtotal) || Number(it.unitPrice) || 0), 0);
}

function fmtCurrency(amount) {
  if (appSettings.currency === "USD") return "$" + (amount / 100).toFixed(2);
  return "¥" + Math.round(amount).toLocaleString();
}

function fmtYM(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function esc(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function showToast(msg, type = "info") {
  const el   = document.getElementById("app-toast");
  const body = document.getElementById("toast-body");
  el.className  = `toast align-items-center border-0 text-bg-${type}`;
  body.textContent = msg;
  new bootstrap.Toast(el, { delay: 3000 }).show();
}

// グローバルアクセスが必要な関数
window.showTxDetail = showTxDetail;
window.goPage       = goPage;
window.updateItem   = updateItem;
window.removeItem   = removeItem;
