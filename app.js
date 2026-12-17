import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// ============================================================================
// CONFIGURATION FIREBASE
// ============================================================================
const firebaseConfig = {
  apiKey: "AIzaSyA2fO3W3w7K2j8n9P4x5R6t7Y8u9I0o1P2",
  authDomain: "chronomed-expert.firebaseapp.com",
  projectId: "chronomed-expert",
  storageBucket: "chronomed-expert.appspot.com",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef1234567890"
};

let firebaseApp = null;
let auth = null;
let db = null;

try {
  firebaseApp = initializeApp(firebaseConfig);
  auth = getAuth(firebaseApp);
  db = getFirestore(firebaseApp);
} catch (e) {
  console.warn("Firebase init warning:", e);
}

// ============================================================================
// ÉTAT GLOBAL
// ============================================================================
export const state = {
  user: null,
  cases: [],
  currentCaseId: null,
  currentTypeFilter: null,
  templateFilter: "ALL",
  templateItems: [
    {
      id: "tpl-1",
      type: "Judiciaire",
      title: "Examen clinique — Trame standard",
      content: "Examen clinique :\nÉtat général :\nConstantes :\nAppareil locomoteur :\nSystème nerveux :",
      contentHtml: "<p><strong>Examen clinique :</strong></p><p>État général :</p><p>Constantes :</p><p>Appareil locomoteur :</p><p>Système nerveux :</p>"
    },
    {
      id: "tpl-2",
      type: "Assurance",
      title: "Postes de préjudice — Trame amiable",
      content: "DFT :\nDTP :\nSouffrances endurées :\nPréjudice esthétique temporaire :\nConsolidation :",
      contentHtml: "<p><strong>Postes de préjudice :</strong></p><p>DFT :</p><p>DTP :</p><p>Souffrances endurées :</p><p>Préjudice esthétique temporaire :</p><p>Consolidation :</p>"
    },
    {
      id: "tpl-3",
      type: "Médico-administratif",
      title: "Avis médico-administratif — Arrêt de travail",
      content: "Justification médicale de l'arrêt :\nDurée prévisible :\nAvis sur la reprise :",
      contentHtml: "<p><strong>Avis médico-administratif :</strong></p><p>Justification médicale de l'arrêt :</p><p>Durée prévisible :</p><p>Avis sur la reprise :</p>"
    },
    {
      id: "tpl-4",
      type: "Tutelle",
      title: "Certificat médical — Mesure de protection",
      content: "IDENTITÉ DE LA PERSONNE À PROTÉGER :\nAltération des facultés médicalement constatée :\nMesure proposée :",
      contentHtml: "<p><strong>IDENTITÉ DE LA PERSONNE À PROTÉGER :</strong></p><p>Altération des facultés médicalement constatée :</p><p>Mesure proposée :</p>"
    }
  ],
  fullscreenTarget: null,
  saveDebounceTimer: null,
  unsubscribeCases: null,
  unsubscribeTemplates: null
};

export function getCurrentCase() {
  return (state.cases || []).find(c => c.id === state.currentCaseId) || null;
}

export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getRichHtmlFromPlainOrHtml(plainText, richHtml) {
  if (richHtml && String(richHtml).trim()) return String(richHtml);
  const raw = String(plainText || "");
  if (!raw.trim()) return "";
  return raw
    .split(/\r?\n/)
    .map(line => line.trim() === "" ? "<p><br></p>" : `<p>${escapeHtml(line)}</p>`)
    .join("");
}

export function textOrHtmlToReportHtml(plainText, richHtml) {
  return getRichHtmlFromPlainOrHtml(plainText, richHtml);
}

export function showToast(message) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    el.classList.add("hidden");
  }, 2800);
}

// ============================================================================
// SAUVEGARDE & CHARGEMENT
// ============================================================================
function saveLocalCache() {
  try {
    localStorage.setItem("chronomed_cases_cache", JSON.stringify(state.cases || []));
    localStorage.setItem("chronomed_templates_cache", JSON.stringify(state.templateItems || []));
  } catch (e) {}
}

function loadLocalCache() {
  try {
    const rawCases = localStorage.getItem("chronomed_cases_cache");
    if (rawCases) {
      const parsed = JSON.parse(rawCases);
      if (Array.isArray(parsed)) state.cases = parsed;
    }
    const rawTpls = localStorage.getItem("chronomed_templates_cache");
    if (rawTpls) {
      const parsedTpls = JSON.parse(rawTpls);
      if (Array.isArray(parsedTpls) && parsedTpls.length) state.templateItems = parsedTpls;
    }
  } catch (e) {}
}

export async function persistCaseToCloud(item) {
  if (!item) return;
  item.updatedAt = new Date().toLocaleDateString("fr-FR");
  item.updatedAtTimestamp = Date.now();
  const idx = (state.cases || []).findIndex(c => c.id === item.id);
  if (idx >= 0) state.cases[idx] = item;
  else state.cases.unshift(item);

  saveLocalCache();
  updateSaveIndicator("✓ Synchronisé");
  renderCasesList();
  updateHomeBadges();

  if (db && state.user) {
    try {
      await setDoc(doc(db, "shared_cases", item.id), item, { merge: true });
    } catch (e) {
      console.warn("Firestore save warning:", e);
    }
  }
}

function updateSaveIndicator(text) {
  const el = document.getElementById("save-indicator");
  if (el) el.textContent = text;
}

// ============================================================================
// NAVIGATION & VUES
// ============================================================================
function hideAllMainViews() {
  ["view-home", "view-type-cases", "view-workspace", "view-templates"].forEach(id => {
    document.getElementById(id)?.classList.add("hidden");
  });
}

window.goHome = () => {
  state.currentCaseId = null;
  state.currentTypeFilter = null;
  hideAllMainViews();
  document.getElementById("view-home")?.classList.remove("hidden");
  document.getElementById("btn-home")?.classList.add("hidden");
  renderCasesList();
  updateHomeBadges();
  refreshQuickSnippetSelect();
};

window.openCasesByType = (typeName) => {
  state.currentTypeFilter = typeName;
  hideAllMainViews();
  document.getElementById("view-type-cases")?.classList.remove("hidden");
  document.getElementById("btn-home")?.classList.remove("hidden");
  document.getElementById("btn-home")?.classList.add("flex");

  const badge = document.getElementById("type-view-badge");
  const title = document.getElementById("type-view-title");
  const newBtn = document.getElementById("type-view-new-btn");
  if (badge) badge.textContent = typeName;
  if (title) title.textContent = `Dossiers — ${typeName}`;
  if (newBtn) newBtn.onclick = () => openNewCase(typeName);

  const listEl = document.getElementById("type-cases-list");
  if (!listEl) return;
  const filtered = (state.cases || []).filter(c => c.type === typeName);
  if (!filtered.length) {
    listEl.innerHTML = `<p class="text-xs text-slate-400 py-4">Aucun dossier pour « ${escapeHtml(typeName)} ».</p>`;
    return;
  }
  listEl.innerHTML = filtered.map(c => renderCaseRowHtml(c)).join("");
};

window.openNewCase = async (typeName) => {
  const id = "case-" + Date.now();
  const newCase = {
    id,
    type: typeName || "Judiciaire",
    title: `Nouvelle expertise (${typeName || "Judiciaire"})`,
    realizationDate: "",
    sendingDate: "",
    missionText: "",
    missionFiles: [],
    missionEntries: [],
    missionDocTexts: {},
    missionQuestionsText: "",
    missionIdentityText: "",
    adminText: "",
    adminFiles: [],
    adminEntries: [],
    adminMedicoQuestionsText: "",
    adminMedicoBody: "",
    adminMedicoBodyHtml: "",
    medicalRaw: "",
    medicalFiles: [],
    medicalEntries: [],
    optionALines: [],
    reportBody: "",
    reportBodyHtml: "",
    updatedAt: new Date().toLocaleDateString("fr-FR"),
    updatedAtTimestamp: Date.now()
  };
  state.cases.unshift(newCase);
  state.currentCaseId = id;
  saveLocalCache();
  await persistCaseToCloud(newCase);
  openWorkspaceWithCase(newCase);
};

window.openExistingCase = (caseId) => {
  const found = (state.cases || []).find(c => c.id === caseId);
  if (!found) return showToast("Dossier introuvable");
  state.currentCaseId = found.id;
  openWorkspaceWithCase(found);
};

function openWorkspaceWithCase(item) {
  hideAllMainViews();
  document.getElementById("view-workspace")?.classList.remove("hidden");
  document.getElementById("btn-home")?.classList.remove("hidden");
  document.getElementById("btn-home")?.classList.add("flex");
  refreshQuickSnippetSelect();
  if (typeof window.refreshOpenCaseFromState === "function") {
    window.refreshOpenCaseFromState();
  }
}

window.deleteCaseById = async (caseId) => {
  if (!caseId) return;
  const target = (state.cases || []).find(c => c.id === caseId);
  const label = target?.title || "ce dossier";
  if (!window.confirm(`Supprimer définitivement « ${label} » ?`)) return;

  state.cases = (state.cases || []).filter(c => c.id !== caseId);
  if (state.currentCaseId === caseId) state.currentCaseId = null;
  saveLocalCache();

  if (db && state.user) {
    try {
      await deleteDoc(doc(db, "shared_cases", caseId));
    } catch (e) {}
  }

  renderCasesList();
  updateHomeBadges();
  if (state.currentCaseId === null && !document.getElementById("view-workspace")?.classList.contains("hidden")) {
    window.goHome();
  }
  showToast(`« ${label} » supprimé`);
};

window.deleteCurrentCase = async () => {
  if (!state.currentCaseId) return;
  await window.deleteCaseById(state.currentCaseId);
};

window.updateCurrentCaseField = (field, value) => {
  const item = getCurrentCase();
  if (!item) return;
  item[field] = value;
  updateSaveIndicator("Enregistrement...");
  clearTimeout(state.saveDebounceTimer);
  state.saveDebounceTimer = setTimeout(() => {
    persistCaseToCloud(item);
  }, 500);
};

window.handleReportBodyInput = () => {
  const item = getCurrentCase();
  const el = document.getElementById("report-body");
  if (!item || !el) return;
  item.reportBodyHtml = el.innerHTML;
  item.reportBody = (el.innerText || el.textContent || "").trim();
  updateSaveIndicator("Enregistrement...");
  clearTimeout(state.saveDebounceTimer);
  state.saveDebounceTimer = setTimeout(() => {
    persistCaseToCloud(item);
  }, 500);
};

function renderCaseRowHtml(c) {
  const safeId = escapeHtml(c.id).replace(/'/g, "\\'");
  return `
    <div class="py-2 flex items-center justify-between gap-3 hover:bg-slate-50 px-2 rounded-lg transition">
      <div class="min-w-0 flex-1 cursor-pointer" onclick="openExistingCase('${safeId}')">
        <div class="flex items-center gap-2">
          <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">${escapeHtml(c.type || "Dossier")}</span>
          <span class="text-xs font-bold text-slate-900 truncate">${escapeHtml(c.title || "Sans titre")}</span>
        </div>
        <p class="text-[11px] text-slate-400 mt-0.5 truncate">Mis à jour : ${escapeHtml(c.updatedAt || "")}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <button type="button" onclick="openExistingCase('${safeId}')" class="text-xs font-semibold text-blue-600 hover:text-blue-800 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 transition">
          Ouvrir →
        </button>
        <button type="button" onclick="deleteCaseById('${safeId}')" title="Supprimer ce dossier" class="text-xs font-semibold text-red-600 hover:text-red-800 px-2 py-1 rounded-lg hover:bg-red-50 transition">
          Supprimer
        </button>
      </div>
    </div>
  `;
}

export function renderCasesList() {
  const listEl = document.getElementById("cases-list");
  const countEl = document.getElementById("cases-count");
  if (!listEl) return;

  const sorted = [...(state.cases || [])].sort((a, b) => (b.updatedAtTimestamp || 0) - (a.updatedAtTimestamp || 0));
  if (countEl) countEl.textContent = `${sorted.length} dossier(s)`;

  if (!sorted.length) {
    listEl.innerHTML = `<p class="text-xs text-slate-400 py-3">Aucun dossier créé pour le moment.</p>`;
    return;
  }
  listEl.innerHTML = sorted.map(c => renderCaseRowHtml(c)).join("");
}

export function updateHomeBadges() {
  ["Judiciaire", "Assurance", "Médico-administratif", "Tutelle"].forEach(t => {
    const badge = document.getElementById(`count-badge-${t}`);
    if (badge) {
      const n = (state.cases || []).filter(c => c.type === t).length;
      badge.textContent = `${n} dossier${n > 1 ? "s" : ""}`;
    }
  });
  const tplCount = document.getElementById("templates-badge-count");
  if (tplCount) tplCount.textContent = `(${(state.templateItems || []).length} modèle(s))`;
}

// ============================================================================
// TRAMES PAR DÉFAUT
// ============================================================================
function refreshQuickSnippetSelect() {
  const sel = document.getElementById("quick-snippet-select");
  if (!sel) return;
  sel.innerHTML = `<option value="">+ Insérer trame / doc...</option>` + (state.templateItems || [])
    .map((t, idx) => `<option value="${idx}">${escapeHtml(t.title || "Trame")}</option>`)
    .join("");
}

window.openTemplatesLibrary = () => {
  hideAllMainViews();
  document.getElementById("view-templates")?.classList.remove("hidden");
  document.getElementById("btn-home")?.classList.remove("hidden");
  document.getElementById("btn-home")?.classList.add("flex");
  renderTemplatesEditor();
};

window.setTemplateFilter = (filterVal) => {
  state.templateFilter = filterVal;
  document.querySelectorAll(".tpl-filter-btn").forEach(btn => {
    btn.className = "tpl-filter-btn bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-1 rounded-lg text-xs font-semibold transition";
  });
  const activeBtn = document.getElementById(`filter-btn-${filterVal}`);
  if (activeBtn) {
    activeBtn.className = "tpl-filter-btn bg-slate-900 text-white px-3 py-1 rounded-lg text-xs font-semibold transition";
  }
  renderTemplatesEditor();
};

function renderTemplatesEditor() {
  const container = document.getElementById("template-items-container");
  if (!container) return;
  const list = (state.templateItems || []).filter(t => state.templateFilter === "ALL" || t.type === state.templateFilter);
  if (!list.length) {
    container.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200 p-6 text-xs text-slate-400">Aucune trame dans cette catégorie.</div>`;
    return;
  }
  container.innerHTML = list.map((tpl, i) => `
    <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <input type="text" value="${escapeHtml(tpl.title || "")}" oninput="updateTemplateField('${tpl.id}', 'title', this.value)" class="font-bold text-sm text-slate-900 border-b border-slate-200 focus:border-indigo-500 outline-none flex-1 min-w-[200px]" />
        <select onchange="updateTemplateField('${tpl.id}', 'type', this.value)" class="border border-slate-300 rounded-lg px-2.5 py-1 text-xs">
          ${["Judiciaire", "Assurance", "Médico-administratif", "Tutelle"].map(opt => `<option value="${opt}" ${tpl.type === opt ? "selected" : ""}>${opt}</option>`).join("")}
        </select>
        <button type="button" onclick="removeTemplateItem('${tpl.id}')" class="text-xs text-red-600 hover:text-red-800 font-semibold px-2 py-1">Supprimer</button>
      </div>
      <div contenteditable="true" onpaste="handleRichPaste(event, 'template', ${i})" oninput="handleTemplateRichInput('${tpl.id}', this)" class="rich-doc-editor w-full min-h-[140px] rounded-xl border border-slate-300 p-3 text-sm bg-white outline-none">${getRichHtmlFromPlainOrHtml(tpl.content, tpl.contentHtml)}</div>
    </div>
  `).join("");
}

window.updateTemplateField = (id, field, val) => {
  const tpl = (state.templateItems || []).find(t => t.id === id);
  if (tpl) tpl[field] = val;
};

window.handleTemplateRichInput = (id, el) => {
  const tpl = (state.templateItems || []).find(t => t.id === id);
  if (tpl && el) {
    tpl.contentHtml = el.innerHTML;
    tpl.content = (el.innerText || el.textContent || "").trim();
  }
};

window.addTemplateItem = () => {
  state.templateItems.unshift({
    id: "tpl-" + Date.now(),
    type: state.templateFilter === "ALL" ? "Judiciaire" : state.templateFilter,
    title: "Nouvelle trame",
    content: "",
    contentHtml: ""
  });
  renderTemplatesEditor();
};

window.removeTemplateItem = (id) => {
  state.templateItems = (state.templateItems || []).filter(t => t.id !== id);
  renderTemplatesEditor();
};

window.saveAllTemplatesToCloud = async () => {
  saveLocalCache();
  refreshQuickSnippetSelect();
  updateHomeBadges();
  if (db && state.user) {
    try {
      await setDoc(doc(db, "shared_config", "templates"), { items: state.templateItems }, { merge: true });
    } catch (e) {}
  }
  showToast("Trames enregistrées et synchronisées");
};

// ============================================================================
// SAUVEGARDE / RESTAURATION JSON & AUTH FIREBASE
// ============================================================================
window.exportJsonBackup = () => {
  const payload = {
    exportedAt: new Date().toISOString(),
    cases: state.cases || [],
    templates: state.templateItems || []
  };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  a.download = `ChronoMed_Sauvegarde_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  showToast("Sauvegarde .json téléchargée");
};

window.importJsonBackup = async (event) => {
  const file = event.target?.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (Array.isArray(data.cases)) state.cases = data.cases;
    if (Array.isArray(data.templates)) state.templateItems = data.templates;
    saveLocalCache();
    renderCasesList();
    updateHomeBadges();
    refreshQuickSnippetSelect();
    showToast("Sauvegarde restaurée");
  } catch (e) {
    showToast("Fichier JSON invalide");
  }
  event.target.value = "";
};

window.openAuthModal = () => document.getElementById("auth-modal")?.classList.remove("hidden");
window.closeAuthModal = () => document.getElementById("auth-modal")?.classList.add("hidden");

window.handleAuthSubmit = async (e) => {
  e.preventDefault();
  if (!auth) return showToast("Authentification non configurée");
  const email = document.getElementById("auth-email")?.value.trim();
  const password = document.getElementById("auth-password")?.value;
  const errEl = document.getElementById("auth-error");
  if (errEl) errEl.classList.add("hidden");
  try {
    if (window._authMode === "register") {
      await createUserWithEmailAndPassword(auth, email, password);
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
    window.closeAuthModal();
    showToast("Connecté au Cloud");
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message || "Erreur de connexion";
      errEl.classList.remove("hidden");
    }
  }
};

window.logoutFirebase = async () => {
  if (!auth) return;
  await signOut(auth);
  window.closeAuthModal();
  showToast("Déconnecté");
};

function setupFirebaseListeners() {
  if (!auth || !db) return;
  onAuthStateChanged(auth, async (user) => {
    state.user = user || null;
    const dot = document.getElementById("cloud-dot");
    const statusText = document.getElementById("cloud-status-text");
    const banner = document.getElementById("auth-banner");
    const loggedInPanel = document.getElementById("logged-in-panel");
    const authForm = document.getElementById("auth-form");
    const emailDisplay = document.getElementById("user-email-display");

    if (user) {
      if (dot) dot.className = "w-2 h-2 rounded-full bg-emerald-400";
      if (statusText) statusText.textContent = `Connecté : ${user.email}`;
      if (banner) banner.classList.add("hidden");
      if (loggedInPanel) loggedInPanel.classList.remove("hidden");
      if (authForm) authForm.classList.add("hidden");
      if (emailDisplay) emailDisplay.textContent = user.email;

      if (state.unsubscribeCases) state.unsubscribeCases();
      state.unsubscribeCases = onSnapshot(collection(db, "shared_cases"), (snap) => {
        const cloudCases = [];
        snap.forEach(d => cloudCases.push({ id: d.id, ...d.data() }));
        if (cloudCases.length) {
          state.cases = cloudCases;
          saveLocalCache();
          renderCasesList();
          updateHomeBadges();
          if (state.currentCaseId && typeof window.refreshOpenCaseFromState === "function") {
            window.refreshOpenCaseFromState();
          }
        }
      });

      try {
        const tplSnap = await getDoc(doc(db, "shared_config", "templates"));
        if (tplSnap.exists() && Array.isArray(tplSnap.data()?.items)) {
          state.templateItems = tplSnap.data().items;
          saveLocalCache();
          refreshQuickSnippetSelect();
          updateHomeBadges();
        }
      } catch (e) {}
    } else {
      if (dot) dot.className = "w-2 h-2 rounded-full bg-amber-400";
      if (statusText) statusText.textContent = "Se connecter au Cloud";
      if (banner) banner.classList.remove("hidden");
      if (loggedInPanel) loggedInPanel.classList.add("hidden");
      if (authForm) authForm.classList.remove("hidden");
    }
  });
}

// ============================================================================
// DÉMARRAGE
// ============================================================================
loadLocalCache();
renderCasesList();
updateHomeBadges();
refreshQuickSnippetSelect();
setupFirebaseListeners();

import("./pdf-ocr.js").catch(() => {});
import("./expertise-logic.js").catch(() => {});
import("./editor-word.js").catch(() => {});
