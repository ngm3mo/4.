"use strict";

const DB_NAME = "dawam-local-v1";
const DB_VERSION = 1;
const titles = { home: "نظرة عامة", products: "الأصناف والمخزون", sale: "تسجيل بيع", purchase: "تسجيل شراء", invoices: "الفواتير", reports: "التقارير والتنبيهات", settings: "الإعدادات والنسخ" };
const content = document.getElementById("app-content");
const dbPromise = openDatabase();
let currentPage = "home";
let cart = [];
let toastTimer;

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("المتصفح لا يدعم التخزين المحلي المطلوب."));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("products")) db.createObjectStore("products", { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains("sales")) db.createObjectStore("sales", { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains("purchases")) db.createObjectStore("purchases", { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("تعذر فتح قاعدة البيانات المحلية."));
  });
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("تعذر قراءة البيانات."));
  });
}
async function getAll(storeName) {
  const db = await dbPromise;
  const tx = db.transaction(storeName, "readonly");
  return requestResult(tx.objectStore(storeName).getAll());
}
async function getOne(storeName, key) {
  const db = await dbPromise;
  const tx = db.transaction(storeName, "readonly");
  return requestResult(tx.objectStore(storeName).get(key));
}
async function putOne(storeName, value) {
  const db = await dbPromise;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("لم يتم حفظ البيانات."));
    tx.onabort = () => reject(tx.error || new Error("تم إلغاء الحفظ."));
  });
}
async function deleteOne(storeName, key) {
  const db = await dbPromise;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("تعذر الحذف."));
  });
}
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}
function currencyCode(settings) { return settings?.currency || "EGP"; }
function formatMoney(value, currency = "EGP") {
  try { return new Intl.NumberFormat("ar-EG", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value || 0)); }
  catch { return `${Number(value || 0).toFixed(2)} ${currency}`; }
}
function localDateKey(date = new Date()) {
  const y = date.getFullYear(); const m = String(date.getMonth() + 1).padStart(2, "0"); const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function dateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(date);
}
function productName(id, products) { return products.find(item => item.id === id)?.name || "صنف محذوف"; }
function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message; toast.classList.add("visible");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("visible"), 3000);
}
function setPage(page) {
  if (!titles[page]) return;
  currentPage = page;
  cart = page === "sale" ? cart : [];
  document.getElementById("page-title").textContent = titles[page];
  document.querySelectorAll("[data-page]").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  renderPage().catch(error => showToast(error.message || "حدث خطأ أثناء عرض الصفحة."));
  window.scrollTo({ top: 0, behavior: "smooth" });
}
async function renderPage() {
  const [products, sales, purchases, settingsRecord] = await Promise.all([getAll("products"), getAll("sales"), getAll("purchases"), getOne("settings", "main")]);
  const settings = settingsRecord?.value || { storeName: "دوام", currency: "EGP" };
  const today = localDateKey();
  const todaySales = sales.filter(sale => localDateKey(new Date(sale.date)) === today);
  document.getElementById("today-label").textContent = `${settings.storeName || "دوام"} · ${new Intl.DateTimeFormat("ar-EG", { dateStyle: "full" }).format(new Date())}`;
  const views = { home: () => renderHome(products, sales, purchases, settings, todaySales), products: () => renderProducts(products, settings), sale: () => renderSale(products, settings), purchase: () => renderPurchase(products, purchases, settings), invoices: () => renderInvoices(sales, settings), reports: () => renderReports(products, sales, purchases, settings, todaySales), settings: () => renderSettings(settings) };
  content.innerHTML = views[currentPage]();
  attachPageHandlers();
}
function renderHome(products, sales, purchases, settings, todaySales) {
  const currency = currencyCode(settings);
  const stockValue = products.reduce((sum, product) => sum + Number(product.stock || 0) * Number(product.cost || 0), 0);
  const salesToday = todaySales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const low = products.filter(product => Number(product.stock || 0) <= Number(product.minStock || 0));
  const lastSales = [...sales].sort((a,b) => new Date(b.date) - new Date(a.date)).slice(0,5);
  return `<div class="page-stack">
    <section class="stats-grid">
      <article class="stat-card"><span class="stat-label">عدد الأصناف</span><b class="stat-value">${products.length}</b><span class="stat-foot">مسجلة محليًا</span></article>
      <article class="stat-card"><span class="stat-label">مبيعات اليوم</span><b class="stat-value">${escapeHTML(formatMoney(salesToday,currency))}</b><span class="stat-foot">${todaySales.length} فاتورة اليوم</span></article>
      <article class="stat-card"><span class="stat-label">قيمة المخزون بالتكلفة</span><b class="stat-value">${escapeHTML(formatMoney(stockValue,currency))}</b><span class="stat-foot">تقدير حسب أسعار الشراء</span></article>
      <article class="stat-card"><span class="stat-label">تنبيهات المخزون</span><b class="stat-value">${low.length}</b><span class="stat-foot">أصناف وصلت حد التنبيه</span></article>
    </section>
    <div class="panel-grid"><section class="panel"><div class="panel-head"><div><span class="eyebrow">ابدأ بسرعة</span><h2>إجراءات سريعة</h2></div></div><div class="quick-grid"><button class="quick-action" data-action="open-product"><b>＋ إضافة صنف</b><small>سجّل منتجًا جديدًا</small></button><button class="quick-action" data-page="sale"><b>↗ تسجيل بيع</b><small>خصم الكمية تلقائيًا</small></button><button class="quick-action" data-page="purchase"><b>↙ تسجيل شراء</b><small>زيادة كمية المخزون</small></button></div></section>
    <section class="panel"><div class="panel-head"><div><span class="eyebrow">نظرة سريعة</span><h2>حالة المخزون</h2></div><button class="button small" data-page="reports">عرض التنبيهات</button></div>${low.length ? `<div class="alert-list">${low.slice(0,4).map(p=>`<div class="alert-row"><b>${escapeHTML(p.name)}</b><span>${Number(p.stock)||0} ${escapeHTML(p.unit||"وحدة")} متبقية</span></div>`).join("")}</div>` : `<div class="empty-state">لا توجد أصناف منخفضة حاليًا.</div>`}</section></div>
    <section class="panel"><div class="panel-head"><div><span class="eyebrow">آخر الحركة</span><h2>أحدث الفواتير</h2></div><button class="button small" data-page="invoices">كل الفواتير</button></div>${lastSales.length ? `<div class="table-wrap"><table><thead><tr><th>رقم الفاتورة</th><th>التاريخ</th><th>عدد القطع</th><th>الإجمالي</th></tr></thead><tbody>${lastSales.map(s=>`<tr><td>#${s.id}</td><td>${escapeHTML(dateTime(s.date))}</td><td>${(s.lines||[]).reduce((n,l)=>n+Number(l.quantity||0),0)}</td><td>${escapeHTML(formatMoney(s.total,currency))}</td></tr>`).join("")}</tbody></table></div>`:`<div class="empty-state"><b>لسه مفيش فواتير</b>سجّل أول عملية بيع وهتظهر هنا.</div>`}</section>
  </div>`;
}
function renderProducts(products, settings) {
  const currency = currencyCode(settings);
  return `<div class="page-stack"><section class="panel"><div class="panel-head"><div><span class="eyebrow">إدارة الأصناف</span><h2>قائمة المخزون</h2></div><button class="button primary" data-action="open-product">＋ إضافة صنف</button></div><div class="toolbar"><input class="search-input" id="product-search" placeholder="ابحث باسم الصنف أو الباركود..." aria-label="بحث في الأصناف" /><select class="search-input" id="category-filter" aria-label="تصفية حسب التصنيف"><option value="">كل التصنيفات</option>${[...new Set(products.map(p=>p.category).filter(Boolean))].map(c=>`<option>${escapeHTML(c)}</option>`).join("")}</select></div><div class="table-wrap products-table-wrap" style="margin-top:12px"><table><thead><tr><th>الصنف</th><th>التصنيف</th><th>الكمية</th><th>سعر الشراء</th><th>سعر البيع</th><th>الصلاحية</th><th>إجراءات</th></tr></thead><tbody id="product-rows">${products.length ? products.map(p=>`<tr data-search="${escapeHTML(`${p.name} ${p.barcode||""} ${p.category||""}`.toLocaleLowerCase())}" data-category="${escapeHTML(p.category||"")}"><td><b>${escapeHTML(p.name)}</b><br><small>${escapeHTML(p.barcode||"")}</small></td><td>${escapeHTML(p.category||"—")}</td><td><span class="badge ${Number(p.stock)<=Number(p.minStock)?"warning":""}">${Number(p.stock)||0} ${escapeHTML(p.unit||"وحدة")}</span></td><td>${escapeHTML(formatMoney(p.cost,currency))}</td><td>${escapeHTML(formatMoney(p.price,currency))}</td><td>${escapeHTML(p.expiry||"—")}</td><td><div class="row-actions"><button class="button small" data-action="edit-product" data-id="${p.id}">تعديل</button><button class="button small danger" data-action="delete-product" data-id="${p.id}">حذف</button></div></td></tr>`).join(""):`<tr><td colspan="7"><div class="empty-state"><b>المخزون فارغ</b>اضغط «إضافة صنف» للبدء.</div></td></tr>`}</tbody></table></div></section><p class="notice">بيانات الأصناف تحفظ محليًا داخل مساحة التطبيق على هذا الجهاز. استخدم النسخ الاحتياطي من صفحة الإعدادات لحفظ نسخة خارجية.</p></div>`;
}
function renderSale(products, settings) {
  const currency = currencyCode(settings);
  const options = products.filter(p=>Number(p.stock)>0).map(p=>`<option value="${p.id}">${escapeHTML(p.name)} — متاح ${Number(p.stock)} — ${escapeHTML(formatMoney(p.price,currency))}</option>`).join("");
  const total = cart.reduce((sum,line)=>sum+line.quantity*line.price,0);
  return `<div class="sale-layout"><section class="panel"><div class="panel-head"><div><span class="eyebrow">نقطة البيع</span><h2>إضافة أصناف للفاتورة</h2></div></div>${products.length ? `<div class="sale-line"><label>الصنف<select id="sale-product"><option value="">اختر صنفًا</option>${options}</select></label><label>الكمية<input id="sale-quantity" type="number" min="1" step="1" value="1" /></label><button class="button primary" data-action="add-cart">أضف للفاتورة</button></div>`:`<div class="empty-state"><b>لا توجد أصناف للبيع</b>أضف أصنافًا للمخزون أولًا.</div>`}<div class="notice" style="margin-top:14px">عند إتمام البيع تُخصم الكمية من المخزون تلقائيًا، وتُحفظ الفاتورة على هذا الجهاز.</div></section><section class="panel"><div class="panel-head"><div><span class="eyebrow">الفاتورة الحالية</span><h2>تفاصيل البيع</h2></div></div>${cart.length ? `<div class="cart-list">${cart.map((line,i)=>`<div class="cart-item"><span>${escapeHTML(line.productName)} × ${line.quantity}<br><small>${escapeHTML(formatMoney(line.price*line.quantity,currency))}</small></span><button data-action="remove-cart" data-index="${i}" aria-label="حذف">حذف</button></div>`).join("")}</div>`:`<div class="empty-state">لم تضف أصنافًا بعد.</div>`}<div class="total-line"><span>الإجمالي</span><span>${escapeHTML(formatMoney(total,currency))}</span></div><button class="button primary" style="width:100%;margin-top:14px" data-action="checkout" ${cart.length?"":"disabled"}>حفظ الفاتورة وتأكيد البيع</button></section></div>`;
}
function renderPurchase(products, purchases, settings) {
  const currency = currencyCode(settings);
  return `<div class="page-stack"><section class="panel"><div class="panel-head"><div><span class="eyebrow">استلام بضاعة</span><h2>تسجيل شراء وإضافة للمخزون</h2></div></div>${products.length ? `<form id="purchase-form" class="form-grid"><label>الصنف<select name="productId" required><option value="">اختر صنفًا</option>${products.map(p=>`<option value="${p.id}">${escapeHTML(p.name)} — المخزون ${Number(p.stock)||0}</option>`).join("")}</select></label><label>الكمية المشتراة<input name="quantity" type="number" min="1" step="1" required /></label><label>سعر الشراء للوحدة (${escapeHTML(currency)})<input name="cost" type="number" min="0" step="0.01" required /></label><label>اسم المورد (اختياري)<input name="supplier" maxlength="100" /></label><div class="wide form-actions"><button class="button primary" type="submit">حفظ الشراء وزيادة المخزون</button></div></form>`:`<div class="empty-state"><b>أضف صنفًا أولًا</b>بعدها يمكنك تسجيل الكمية المشتراة.</div>`}</section><section class="panel"><div class="panel-head"><div><span class="eyebrow">آخر الاستلامات</span><h2>سجل المشتريات</h2></div></div>${renderPurchaseTable(purchases,currency)}</section></div>`;
}
function renderInvoices(sales, settings) {
  const currency = currencyCode(settings);
  const sorted = [...sales].sort((a,b)=>new Date(b.date)-new Date(a.date));
  return `<div class="page-stack"><section class="panel"><div class="panel-head"><div><span class="eyebrow">سجل البيع</span><h2>الفواتير المحفوظة محليًا</h2></div><button class="button primary" data-page="sale">＋ بيع جديد</button></div>${sorted.length?`<div class="table-wrap"><table><thead><tr><th>رقم الفاتورة</th><th>التاريخ</th><th>الأصناف</th><th>الكمية</th><th>الإجمالي</th><th>إجراء</th></tr></thead><tbody>${sorted.map(s=>`<tr><td>#${s.id}</td><td>${escapeHTML(dateTime(s.date))}</td><td>${(s.lines||[]).length}</td><td>${(s.lines||[]).reduce((n,l)=>n+Number(l.quantity||0),0)}</td><td>${escapeHTML(formatMoney(s.total,currency))}</td><td><button class="button small" data-action="print-invoice" data-id="${s.id}">عرض / طباعة</button></td></tr>`).join("")}</tbody></table></div>`:`<div class="empty-state"><b>لا توجد فواتير بعد</b>كل عملية بيع مكتملة ستظهر هنا.</div>`}</section></div>`;
}
function renderPurchaseTable(purchases, currency) {
  if (!purchases.length) return `<div class="empty-state">لا توجد مشتريات مسجلة في هذه الجلسة بعد.</div>`;
  return `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الصنف</th><th>الكمية</th><th>المورد</th><th>الإجمالي</th></tr></thead><tbody>${[...purchases].sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,20).map(p=>`<tr><td>${escapeHTML(dateTime(p.date))}</td><td>${escapeHTML(p.productName)}</td><td>${Number(p.quantity)}</td><td>${escapeHTML(p.supplier||"—")}</td><td>${escapeHTML(formatMoney(p.total,currency))}</td></tr>`).join("")}</tbody></table></div>`;
}
function renderReports(products, sales, purchases, settings, todaySales) {
  const currency = currencyCode(settings); const month=localDateKey().slice(0,7);
  const monthSales=sales.filter(s=>localDateKey(new Date(s.date)).slice(0,7)===month);
  const monthTotal=monthSales.reduce((sum,s)=>sum+Number(s.total||0),0);
  const todayTotal=todaySales.reduce((sum,s)=>sum+Number(s.total||0),0);
  const purchaseTotal=purchases.reduce((sum,p)=>sum+Number(p.total||0),0);
  const low=products.filter(p=>Number(p.stock||0)<=Number(p.minStock||0));
  const today=new Date(); const cutoff=new Date(today); cutoff.setDate(cutoff.getDate()+30);
  const expiring=products.filter(p=>p.expiry && new Date(`${p.expiry}T23:59:59`)<=cutoff);
  const warnings=[...low.map(p=>({p,type:"low"})),...expiring.map(p=>({p,type:"expiry"}))];
  return `<div class="page-stack"><section class="panel"><div class="panel-head"><div><span class="eyebrow">ملخص النشاط</span><h2>تقارير المبيعات والمشتريات</h2></div></div><div class="report-grid"><div class="report-item"><span>مبيعات اليوم</span><b>${escapeHTML(formatMoney(todayTotal,currency))}</b></div><div class="report-item"><span>مبيعات الشهر الحالي</span><b>${escapeHTML(formatMoney(monthTotal,currency))}</b></div><div class="report-item"><span>عدد فواتير الشهر</span><b>${monthSales.length}</b></div><div class="report-item"><span>قيمة مشتريات مسجلة</span><b>${escapeHTML(formatMoney(purchaseTotal,currency))}</b></div><div class="report-item"><span>أصناف منخفضة المخزون</span><b>${low.length}</b></div><div class="report-item"><span>قيمة المخزون بالتكلفة</span><b>${escapeHTML(formatMoney(products.reduce((n,p)=>n+Number(p.stock||0)*Number(p.cost||0),0),currency))}</b></div></div></section><section class="panel"><div class="panel-head"><div><span class="eyebrow">تابع الأصناف</span><h2>التنبيهات</h2></div></div>${warnings.length?`<div class="alert-list">${warnings.map(({p,type})=>`<div class="alert-row ${type==="expiry"?"expired":""}"><b>${escapeHTML(p.name)}</b><span>${type==="low"?`مخزون منخفض: ${Number(p.stock)||0} متبقية (حد التنبيه ${Number(p.minStock)||0})`:`تاريخ الصلاحية: ${escapeHTML(p.expiry)} ${new Date(`${p.expiry}T00:00:00`)<today?"— منتهي":"— خلال 30 يومًا"}`}</span></div>`).join("")}</div>`:`<div class="empty-state">لا توجد تنبيهات حاليًا.</div>`}</section></div>`;
}
function renderSettings(settings) {
  return `<div class="settings-grid"><section class="panel"><div class="panel-head"><div><span class="eyebrow">بيانات النشاط</span><h2>إعدادات المتجر</h2></div></div><form id="settings-form" class="form-grid"><label class="wide">اسم المتجر<input name="storeName" value="${escapeHTML(settings.storeName||"دوام")}" maxlength="80" /></label><label>العملة<select name="currency">${[["EGP","جنيه مصري"],["SAR","ريال سعودي"],["AED","درهم إماراتي"],["USD","دولار أمريكي"]].map(([code,name])=>`<option value="${code}" ${settings.currency===code?"selected":""}>${name} (${code})</option>`).join("")}</select></label><div class="wide form-actions"><button class="button primary" type="submit">حفظ الإعدادات</button></div></form></section><section class="panel"><div class="panel-head"><div><span class="eyebrow">حماية بياناتك</span><h2>نسخ احتياطي واستعادة</h2></div></div><p class="notice">التطبيق لا يرسل بياناتك لأي خادم. صدّر نسخة JSON واحتفظ بها في مكان آمن. يمكنك استيرادها لاحقًا على نفس الجهاز أو جهاز آخر.</p><div class="backup-actions"><button class="button primary" data-action="export-backup">تنزيل نسخة احتياطية</button><button class="button" data-action="import-backup">استيراد نسخة</button><input type="file" id="backup-file" accept="application/json,.json" hidden /></div><p class="danger-note">إزالة التطبيق أو مسح بياناته قد يحذف البيانات المحلية؛ احتفظ بنسخة احتياطية بانتظام.</p></section><section class="panel full"><div class="panel-head"><div><span class="eyebrow">عن التطبيق</span><h2>بيانات المطوّر</h2></div></div><p>طُوّر بواسطة <b dir="ltr">DEV/ Mahmoud Farhat</b></p><a class="button primary" href="https://wa.me/201551040883" target="_blank" rel="noopener noreferrer">تواصل عبر واتساب: +201551040883</a></section></div>`;
}
function attachPageHandlers() {
  const search=document.getElementById("product-search");
  if(search) search.addEventListener("input",filterProductRows);
  const category=document.getElementById("category-filter");
  if(category) category.addEventListener("change",filterProductRows);
  const purchaseForm=document.getElementById("purchase-form");
  if(purchaseForm) purchaseForm.addEventListener("submit",savePurchase);
  const settingsForm=document.getElementById("settings-form");
  if(settingsForm) settingsForm.addEventListener("submit",saveSettings);
}
function filterProductRows() {
  const term=(document.getElementById("product-search")?.value||"").trim().toLocaleLowerCase();
  const category=document.getElementById("category-filter")?.value||"";
  document.querySelectorAll("#product-rows tr[data-search]").forEach(row=>{
    row.hidden=!(row.dataset.search.includes(term)&&(!category||row.dataset.category===category));
  });
}
function openProductDialog(product) {
  const dialog=document.getElementById("product-dialog"); const form=document.getElementById("product-form");
  form.reset(); form.elements.id.value=product?.id||""; form.elements.name.value=product?.name||""; form.elements.category.value=product?.category||""; form.elements.barcode.value=product?.barcode||""; form.elements.unit.value=product?.unit||"قطعة"; form.elements.cost.value=product?.cost??0; form.elements.price.value=product?.price??0; form.elements.stock.value=product?.stock??0; form.elements.minStock.value=product?.minStock??5; form.elements.expiry.value=product?.expiry||""; form.elements.notes.value=product?.notes||"";
  document.getElementById("product-dialog-title").textContent=product?"تعديل الصنف":"إضافة صنف";
  dialog.showModal();
}
async function saveProduct(event) {
  event.preventDefault(); const form=event.currentTarget; const data=new FormData(form); const existingId=data.get("id");
  const product={name:String(data.get("name")).trim(),category:String(data.get("category")||"").trim(),barcode:String(data.get("barcode")||"").trim(),unit:String(data.get("unit")||"قطعة").trim(),cost:Number(data.get("cost")||0),price:Number(data.get("price")||0),stock:Number(data.get("stock")||0),minStock:Number(data.get("minStock")||0),expiry:String(data.get("expiry")||""),notes:String(data.get("notes")||"").trim()};
  if(!product.name||product.stock<0||product.price<0||product.cost<0){showToast("راجع بيانات الصنف المدخلة.");return;}
  if(existingId) product.id=Number(existingId);
  try{await putOne("products",product);document.getElementById("product-dialog").close();showToast(existingId?"تم تحديث الصنف":"تمت إضافة الصنف");await renderPage();}catch(error){showToast(error.message);}
}
async function savePurchase(event) {
  event.preventDefault(); const form=event.currentTarget; const data=new FormData(form); const id=Number(data.get("productId")); const quantity=Number(data.get("quantity")); const cost=Number(data.get("cost"));
  if(!id||!Number.isInteger(quantity)||quantity<1||cost<0){showToast("أدخل بيانات شراء صحيحة.");return;}
  const db=await dbPromise; let failure=null;
  await new Promise((resolve,reject)=>{const tx=db.transaction(["products","purchases"],"readwrite");const products=tx.objectStore("products");const req=products.get(id);req.onsuccess=()=>{const product=req.result;if(!product){failure=new Error("الصنف غير موجود.");tx.abort();return;}product.stock=Number(product.stock||0)+quantity;product.cost=cost;products.put(product);tx.objectStore("purchases").add({productId:id,productName:product.name,quantity,cost,total:quantity*cost,supplier:String(data.get("supplier")||"").trim(),date:new Date().toISOString()});};tx.oncomplete=resolve;tx.onerror=()=>reject(failure||tx.error||new Error("تعذر حفظ الشراء."));tx.onabort=()=>reject(failure||tx.error||new Error("تم إلغاء العملية."));});
  form.reset();showToast("تم حفظ الشراء وزيادة المخزون تلقائيًا.");await renderPage();
}
async function saveSettings(event) {
  event.preventDefault();const data=new FormData(event.currentTarget);await putOne("settings",{key:"main",value:{storeName:String(data.get("storeName")||"دوام").trim()||"دوام",currency:String(data.get("currency")||"EGP")}});showToast("تم حفظ الإعدادات على هذا الجهاز.");await renderPage();
}
async function addCart() {
  const productId=Number(document.getElementById("sale-product")?.value);const quantity=Number(document.getElementById("sale-quantity")?.value);
  if(!productId||!Number.isInteger(quantity)||quantity<1){showToast("اختر صنفًا وأدخل كمية صحيحة.");return;}
  const product=await getOne("products",productId);if(!product){showToast("الصنف غير موجود.");return;}
  const existing=cart.find(line=>line.productId===productId);const wanted=quantity+(existing?.quantity||0);
  if(wanted>Number(product.stock||0)){showToast(`الكمية المتاحة ${Number(product.stock)||0} فقط.`);return;}
  if(existing)existing.quantity=wanted;else cart.push({productId,productName:product.name,quantity,price:Number(product.price||0),unit:product.unit||"قطعة"});
  await renderPage();
}
async function checkout() {
  if(!cart.length)return;
  const saleLines=cart.map(line=>({...line}));
  const total=saleLines.reduce((sum,line)=>sum+line.quantity*line.price,0);
  const db=await dbPromise;
  let failure=null;
  await new Promise((resolve,reject)=>{
    const tx=db.transaction(["products","sales"],"readwrite");
    const store=tx.objectStore("products");
    let pending=saleLines.length;
    const resolved=[];
    tx.oncomplete=resolve;
    tx.onerror=()=>reject(failure||tx.error||new Error("تعذر حفظ الفاتورة."));
    tx.onabort=()=>reject(failure||tx.error||new Error("تم إلغاء البيع."));
    saleLines.forEach((line,index)=>{
      const req=store.get(line.productId);
      req.onsuccess=()=>{
        const product=req.result;
        if(!product||Number(product.stock)<line.quantity){
          failure=new Error(`المخزون لم يعد كافيًا للصنف «${line.productName}».`);
          try{tx.abort();}catch{}
          return;
        }
        resolved[index]=product;
        pending-=1;
        if(pending===0){
          resolved.forEach((item,i)=>{
            item.stock=Number(item.stock)-saleLines[i].quantity;
            store.put(item);
          });
          tx.objectStore("sales").add({date:new Date().toISOString(),lines:saleLines,total});
        }
      };
      req.onerror=()=>{
        failure=new Error("تعذر قراءة كمية أحد الأصناف من المخزون.");
        try{tx.abort();}catch{}
      };
    });
  });
  cart=[];showToast("تم حفظ الفاتورة وخصم الكميات من المخزون.");await renderPage();
}
async function exportBackup() {
  const [products,sales,purchases,settings]=await Promise.all([getAll("products"),getAll("sales"),getAll("purchases"),getOne("settings","main")]);
  const data={app:"Dawam Local",version:1,exportedAt:new Date().toISOString(),products,sales,purchases,settings:settings?.value||{storeName:"دوام",currency:"EGP"}};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json;charset=utf-8"});const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download=`dawam-backup-${localDateKey()}.json`;link.click();URL.revokeObjectURL(url);showToast("تم تنزيل النسخة الاحتياطية.");
}
async function importBackup(file) {
  if(!file)return;
  try{const data=JSON.parse(await file.text());if(data.app!=="Dawam Local"||!Array.isArray(data.products)||!Array.isArray(data.sales)||!Array.isArray(data.purchases))throw new Error("الملف لا يبدو نسخة احتياطية صالحة من دوام.");
    if(!confirm("سيتم استبدال البيانات الحالية ببيانات النسخة المختارة. هل تريد المتابعة؟"))return;
    const db=await dbPromise;await new Promise((resolve,reject)=>{const tx=db.transaction(["products","sales","purchases","settings"],"readwrite");for(const name of ["products","sales","purchases","settings"])tx.objectStore(name).clear();for(const item of data.products)tx.objectStore("products").put(item);for(const item of data.sales)tx.objectStore("sales").put(item);for(const item of data.purchases)tx.objectStore("purchases").put(item);tx.objectStore("settings").put({key:"main",value:data.settings||{storeName:"دوام",currency:"EGP"}});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error("تعذر استيراد النسخة."));});showToast("تم استيراد النسخة بنجاح.");await renderPage();
  }catch(error){showToast(error.message||"تعذر قراءة ملف النسخة الاحتياطية.");}
}
async function printInvoice(id) {
  const sale=await getOne("sales",Number(id));if(!sale)return showToast("الفاتورة غير موجودة.");const settingsRecord=await getOne("settings","main");const settings=settingsRecord?.value||{};const currency=currencyCode(settings);
  let dialog=document.getElementById("invoice-dialog");if(!dialog){dialog=document.createElement("dialog");dialog.id="invoice-dialog";dialog.className="dialog-card";document.body.append(dialog);}
  dialog.innerHTML=`<div class="dialog-heading"><div><span class="eyebrow">${escapeHTML(settings.storeName||"دوام")}</span><h2>فاتورة بيع رقم #${sale.id}</h2><small>${escapeHTML(dateTime(sale.date))}</small></div><button class="icon-button no-print" data-action="close-invoice">×</button></div><div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead><tbody>${sale.lines.map(line=>`<tr><td>${escapeHTML(line.productName)}</td><td>${line.quantity} ${escapeHTML(line.unit||"")}</td><td>${escapeHTML(formatMoney(line.price,currency))}</td><td>${escapeHTML(formatMoney(line.price*line.quantity,currency))}</td></tr>`).join("")}</tbody></table></div><div class="total-line" style="margin-top:15px"><span>الإجمالي</span><span>${escapeHTML(formatMoney(sale.total,currency))}</span></div><div class="dialog-actions no-print"><button class="button" data-action="close-invoice">إغلاق</button><button class="button primary" data-action="do-print">طباعة</button></div>`;
  dialog.showModal();
}
async function handleClick(event) {
  const pageButton=event.target.closest("[data-page]");if(pageButton){event.preventDefault();setPage(pageButton.dataset.page);return;}
  const button=event.target.closest("[data-action]");if(!button)return;const action=button.dataset.action;
  try{
    if(action==="quick-sale")setPage("sale");
    else if(action==="open-product")openProductDialog();
    else if(action==="close-dialog")document.getElementById("product-dialog").close();
    else if(action==="edit-product"){const product=await getOne("products",Number(button.dataset.id));if(product)openProductDialog(product);}
    else if(action==="delete-product"){if(confirm("هل تريد حذف هذا الصنف؟ لن تتأثر الفواتير القديمة.")){await deleteOne("products",Number(button.dataset.id));showToast("تم حذف الصنف.");await renderPage();}}
    else if(action==="add-cart")await addCart();
    else if(action==="remove-cart"){cart.splice(Number(button.dataset.index),1);await renderPage();}
    else if(action==="checkout")await checkout();
    else if(action==="export-backup")await exportBackup();
    else if(action==="import-backup")document.getElementById("backup-file")?.click();
    else if(action==="print-invoice")await printInvoice(button.dataset.id);
    else if(action==="close-invoice")document.getElementById("invoice-dialog")?.close();
    else if(action==="do-print")window.print();
  }catch(error){showToast(error.message||"حدث خطأ. حاول مرة أخرى.");}
}

document.body.addEventListener("click", handleClick);
document.getElementById("product-form").addEventListener("submit", saveProduct);
document.getElementById("backup-file").addEventListener("change",event=>{const file=event.target.files?.[0];importBackup(file);event.target.value="";});

(async function startApp(){
  try{await dbPromise;await renderPage();if("serviceWorker" in navigator&&location.protocol!=="file:")navigator.serviceWorker.register("service-worker.js").catch(()=>{});}
  catch(error){content.innerHTML=`<section class="panel"><h2>تعذر تشغيل التخزين المحلي</h2><p>${escapeHTML(error.message)}</p><p>افتح التطبيق في متصفح حديث أو داخل تطبيق Android WebView يدعم IndexedDB.</p></section>`;}
})();
