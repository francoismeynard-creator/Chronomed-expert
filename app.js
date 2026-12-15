import { initCloud, persistCaseToCloud, saveAllTemplatesToCloud, deleteCaseFromCloud } from "./cloud-storage.js";
import { initDropZones } from "./pdf-ocr.js";
import { refreshOpenCaseFromState, ensureZoneEntriesBackwardsCompat } from "./expertise-logic.js";
import { stopFullscreenDictation, extractPlainTextFromHtml, plainTextToHtml, sanitizeWordHtml } from "./editor-word.js";

if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

export const TEMPLATES_DOC_ID = 'config_default_templates_v17';
export const LOCAL_FALLBACK_KEY = 'chronomed_expert_local_cache_v17';
export const LOCAL_TEMPLATES_KEY = 'chronomed_expert_template_items_v17';

export const DEFAULT_TEMPLATE_ITEMS = [
  {
    id: 'tpl-default-judiciaire',
    title: 'Trame principale — Expertise Judiciaire',
    expertiseType: 'Judiciaire',
    role: 'primary',
    content: `RAPPORT D'EXPERTISE MÉDICALE JUDICIAIRE\n\nI. PIÈCES ADMINISTRATIVES ET CONVOCATIONS\n\nII. RAPPEL CHRONOLOGIQUE DES PIÈCES MÉDICALES\n\nIII. ANAMNÈSE, DOLÉANCES ET EXAMEN CLINIQUE\n\nIV. QUESTIONS DE LA MISSION ET RÉPONSES DE L'EXPERT\n\nV. CONCLUSIONS\n`
  },
  {
    id: 'tpl-default-judiciaire-clinique',
    title: 'Trame Examen Clinique — Expertise Judiciaire',
    expertiseType: 'Judiciaire',
    role: 'snippet',
    content: `EXAMEN CLINIQUE\n- Poids / Taille / Latéralité :\n- État général et attitude spontanée :\n- Examen du rachis :\n- Examen des membres supérieurs :\n- Examen des membres inférieurs :\n- Examen neurologique et sensoriel :\n- Retentissement fonctionnel constaté :\n`
  },
  {
    id: 'tpl-default-assurance',
    title: 'Trame principale — Expertise d’Assurance',
    expertiseType: 'Assurance',
    role: 'primary',
    content: `RAPPORT D'EXPERTISE MÉDICALE (ASSURANCE)\n\nI. ÉLÉMENTS ADMINISTRATIFS\n\nII. CHRONOLOGIE MÉDICALE\n\nIII. EXAMEN CLINIQUE\n\nIV. QUESTIONS DE LA MISSION ET RÉPONSES\n\nV. CONCLUSIONS\n`
  },
  {
    id: 'tpl-default-medico',
    title: 'Trame principale — Médico-administratif & Sociétés',
    expertiseType: 'Médico-administratif',
    role: 'primary',
    content: `RAPPORT D'EXPERTISE MÉDICO-ADMINISTRATIVE / SOCIÉTÉ\n\nI. ÉLÉMENTS ADMINISTRATIFS ET PROFESSIONNELS\n\nII. HISTORIQUE MÉDICAL CHRONOLOGIQUE\n\nIII. EXAMEN CLINIQUE\n\nIV. DISCUSSION ET AVIS MÉDICO-ADMINISTRATIFS\n\nV. CONCLUSIONS MÉDICALES\n\nVI. CONCLUSIONS ADMINISTRATIVES\n`
  },
  {
    id: 'tpl-default-medico-clinique',
    title: 'Trame Examen Clinique — Médico-administratif',
    expertiseType: 'Médico-administratif',
    role: 'snippet',
    content: `EXAMEN CLINIQUE\n- Poids / Taille / Latéralité :\n- État général et attitude spontanée :\n- Examen clinique ciblé :\n- Retentissement fonctionnel et professionnel constaté :\n`
  },
  {
    id: 'tpl-default-tutelle',
    title: 'Trame par défaut — Tutelles & Curatelles',
    expertiseType: 'Tutelle',
    role: 'primary',
    content: `CERTIFICAT MÉDICAL CIRCONSTANCIÉ (ARTICLE 431 DU CODE CIVIL)\n\nIDENTITÉ DE LA PERSONNE À PROTÉGER :\n\nI. CONDITIONS D'EXAMEN ET PIÈCES CONSULTÉES\n\nII. ANTÉCÉDENTS ET CHRONOLOGIE MÉDICALE\n\nIII. DESCRIPTION CLINIQUE ET ALTÉRATION DES FACULTÉS\n- Facultés mentales :\n- Facultés corporelles empêchant l'expression de la volonté :\n\nIV. CONSÉQUENCES SUR LA NÉCESSITÉ D'UNE ASSISTANCE OU D'UNE REPRÉSENTATION\n- Actes de la vie civile et gestion patrimoniale :\n- Protection de la personne :\n- Audition par le juge des tutelles (compatible / incompatible) :\n- Droit de vote :\n\nV. CONCLUSIONS\n`
  }
];

export const state = {
  cases: [],
  currentCaseId: null,
  activeTypeFilter: null,
  user: null,
  unsubscribeCases: null,
  templateItems: JSON.parse(JSON.stringify(DEFAULT_TEMPLATE_ITEMS)),
  templateFilter: 'ALL',
  fullscreenTarget: null,
  saveDebounceTimer: null
};

export function escapeHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
}

export function getCurrentCase() {
  return state.cases.find(c => c.id === state.currentCaseId);
}

export function getRichHtmlFromPlainOrHtml(plainText, htmlText) {
  return (typeof htmlText === 'string' && htmlText.trim() !== '') ? htmlText : plainTextToHtml(plainText || '');
}

export function textOrHtmlToReportHtml(textVal, htmlVal) {
  return (typeof htmlVal === 'string' && htmlVal.trim() !== '') ? sanitizeWordHtml(htmlVal) : plainTextToHtml(textVal || '');
}

function hideAllMainViews() {
  ['view-home', 'view-type-cases', 'view-workspace', 'view-templates'].forEach(id => {
    document.getElementById(id)?.classList.add('hidden');
  });
}

export function updateHomeTemplatesBadge() {
  const badge = document.getElementById('templates-badge-count');
  if (badge) badge.textContent = `(${state.templateItems.length})`;
}

export function renderHome() {
  ['Judiciaire', 'Assurance', 'Médico-administratif', 'Tutelle'].forEach(t => {
    const badge = document.getElementById(`count-badge-${t}`);
    if (badge) {
      const n = state.cases.filter(c => c.type === t).length;
      badge.textContent = `${n} dossier${n > 1 ? 's' : ''}`;
    }
  });

  const listEl = document.getElementById('cases-list');
  const countEl = document.getElementById('cases-count');
  if (!listEl || !countEl) return;
  countEl.textContent = `${state.cases.length} dossier(s)`;

  if (state.cases.length === 0) {
    listEl.innerHTML = `<p class="text-xs text-slate-500 py-2">Aucun dossier dans la base partagée pour le moment. Cliquez sur « + Nouveau » sur l'un des 4 cadres ci-dessus pour démarrer.</p>`;
    return;
  }

  listEl.innerHTML = state.cases.map(c => `
    <div onclick="openExistingCase('${c.id}')" class="py-2 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 px-2 rounded-lg transition">
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 shrink-0">${escapeHtml(c.type)}</span>
          <span class="font-semibold text-xs sm:text-sm text-slate-900 truncate">${escapeHtml(c.title || 'Dossier sans titre')}</span>
        </div>
        <p class="text-[11px] text-slate-500 mt-0.5 truncate">Mis à jour : ${escapeHtml(c.updatedAt || '')} ${c.realizationDate ? '• Réalisation : ' + escapeHtml(c.realizationDate) : ''} ${c.lastEditedBy ? '• ' + escapeHtml(c.lastEditedBy) : ''}</p>
      </div>
      <span class="text-xs font-semibold text-blue-600 shrink-0">Ouvrir →</span>
    </div>
  `).join('');
}

export function renderTypeCases(type) {
  const listEl = document.getElementById('type-cases-list');
  const matching = state.cases.filter(c => c.type === type);
  if (!matching.length) {
    listEl.innerHTML = `<div class="py-8 text-center"><p class="text-sm text-slate-600 mb-4">Aucun dossier enregistré dans <strong>${escapeHtml(type)}</strong>.</p><button type="button" onclick="openNewCase('${escapeHtml(type)}')" class="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-semibold">+ Créer le premier dossier</button></div>`;
    return;
  }
  listEl.innerHTML = matching.map(c => `
    <div onclick="openExistingCase('${c.id}')" class="py-3.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 px-3 rounded-xl transition">
      <div>
        <div class="font-bold text-slate-900 text-sm">${escapeHtml(c.title || 'Dossier sans titre')}</div>
        <p class="text-xs text-slate-500 mt-0.5">Mis à jour : ${escapeHtml(c.updatedAt || '')} ${c.lastEditedBy ? '• par ' + escapeHtml(c.lastEditedBy) : ''}</p>
      </div>
      <span class="bg-slate-100 text-slate-800 px-3 py-1.5 rounded-lg text-xs font-semibold">Ouvrir le dossier →</span>
    </div>
  `).join('');
}

export function renderTemplatesLibrary() {
  const container = document.getElementById('template-items-container');
  if (!container) return;
  const filtered = state.templateItems
    .map((item, originalIndex) => ({ item, originalIndex }))
    .filter(({ item }) => state.templateFilter === 'ALL' || item.expertiseType === state.templateFilter || item.expertiseType === 'ALL');

  container.innerHTML = filtered.map(({ item, originalIndex }) => {
    const richHtml = getRichHtmlFromPlainOrHtml(item.content, item.contentHtml);
    return `
      <section class="bg-white rounded-2xl border-2 border-slate-200 p-5 shadow-sm">
        <div class="grid grid-cols-1 md:grid-cols-12 gap-3 mb-3 items-center">
          <div class="md:col-span-5">
            <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Nom de la trame / du document</label>
            <input type="text" value="${escapeHtml(item.title)}" oninput="updateTemplateItem(${originalIndex}, 'title', this.value)" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900" />
          </div>
          <div class="md:col-span-4">
            <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Type d'expertise</label>
            <select onchange="updateTemplateItem(${originalIndex}, 'expertiseType', this.value)" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold bg-white text-slate-800">
              <option value="Judiciaire" ${item.expertiseType === 'Judiciaire' ? 'selected' : ''}>01 • Expertise Judiciaire</option>
              <option value="Assurance" ${item.expertiseType === 'Assurance' ? 'selected' : ''}>02 • Expertise d'Assurance</option>
              <option value="Médico-administratif" ${item.expertiseType === 'Médico-administratif' ? 'selected' : ''}>03 • Médico-administratif & Sociétés</option>
              <option value="Tutelle" ${item.expertiseType === 'Tutelle' ? 'selected' : ''}>04 • Tutelles & Curatelles</option>
              <option value="ALL" ${item.expertiseType === 'ALL' ? 'selected' : ''}>Tous les types d'expertise</option>
            </select>
          </div>
          <div class="md:col-span-3">
            <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Mode d'utilisation</label>
            <select onchange="updateTemplateItem(${originalIndex}, 'role', this.value)" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold bg-white text-slate-800">
              <option value="primary" ${item.role === 'primary' ? 'selected' : ''}>Trame principale</option>
              <option value="snippet" ${item.role === 'snippet' ? 'selected' : ''}>Bloc insérable</option>
            </select>
          </div>
        </div>
        <div contenteditable="true" oninput="handleTemplateRichInput(${originalIndex}, this)" onpaste="handleRichPaste(event, 'template', ${originalIndex})" class="rich-doc-editor w-full min-h-[180px] max-h-[420px] rounded-xl border border-slate-300 p-3.5 text-sm leading-relaxed word-preview-sans focus:ring-2 focus:ring-indigo-500 outline-none bg-white">${richHtml}</div>
        <div class="mt-2 flex justify-end">
          <button type="button" onclick="deleteTemplateItem(${originalIndex})" class="text-xs font-semibold text-red-600 hover:text-red-800 px-2.5 py-1 rounded hover:bg-red-50">Supprimer cette trame</button>
        </div>
      </section>`;
  }).join('');
}

export function refreshSnippetDropdown() {
  const sel = document.getElementById('quick-snippet-select');
  const item = getCurrentCase();
  if (!sel || !item) return;
  const matching = state.templateItems
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => t.expertiseType === item.type || t.expertiseType === 'ALL');
  sel.innerHTML = `<option value="">+ Insérer trame / doc (${item.type})...</option>` +
    matching.map(({ t, idx }) => `<option value="${idx}">${t.role === 'primary' ? '[Trame]' : '[Bloc]'} ${escapeHtml(t.title || 'Sans titre')}</option>`).join('');
}

window.goHome = () => {
  stopFullscreenDictation();
  state.currentCaseId = null;
  state.activeTypeFilter = null;
  hideAllMainViews();
  document.getElementById('view-home').classList.remove('hidden');
  document.getElementById('btn-home').classList.add('hidden');
  document.getElementById('header-subtitle').textContent = 'Base partagée synchronisée en temps réel';
  updateHomeTemplatesBadge();
  renderHome();
};

window.openCasesByType = (type) => {
  stopFullscreenDictation();
  state.currentCaseId = null;
  state.activeTypeFilter = type;
  hideAllMainViews();
  document.getElementById('view-type-cases').classList.remove('hidden');
  document.getElementById('btn-home').classList.remove('hidden');
  document.getElementById('btn-home').classList.add('inline-flex');
  document.getElementById('type-view-badge').textContent = type;
  document.getElementById('type-view-title').textContent = `Dossiers — ${type}`;
  document.getElementById('type-view-new-btn').onclick = () => window.openNewCase(type);
  renderTypeCases(type);
};

window.openTemplatesLibrary = () => {
  stopFullscreenDictation();
  state.currentCaseId = null;
  state.activeTypeFilter = null;
  hideAllMainViews();
  document.getElementById('view-templates').classList.remove('hidden');
  document.getElementById('btn-home').classList.remove('hidden');
  document.getElementById('btn-home').classList.add('inline-flex');
  renderTemplatesLibrary();
};

window.setTemplateFilter = (filterVal) => {
  state.templateFilter = filterVal;
  document.querySelectorAll('.tpl-filter-btn').forEach(btn => {
    btn.className = 'tpl-filter-btn bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-1 rounded-lg text-xs font-semibold transition';
  });
  const activeBtn = document.getElementById(`filter-btn-${filterVal}`);
  if (activeBtn) activeBtn.className = 'tpl-filter-btn bg-slate-900 text-white px-3 py-1 rounded-lg text-xs font-semibold transition';
  renderTemplatesLibrary();
};

window.addTemplateItem = () => {
  state.templateItems.unshift({
    id: 'tpl-' + Date.now(),
    title: 'Nouvelle trame / document',
    expertiseType: state.templateFilter !== 'ALL' ? state.templateFilter : 'Judiciaire',
    role: 'snippet',
    content: '',
    contentHtml: ''
  });
  renderTemplatesLibrary();
  updateHomeTemplatesBadge();
};

window.updateTemplateItem = (index, field, value) => {
  if (state.templateItems[index]) state.templateItems[index][field] = value;
};

window.handleTemplateRichInput = (index, el) => {
  if (!state.templateItems[index] || !el) return;
  state.templateItems[index].contentHtml = el.innerHTML;
  state.templateItems[index].content = extractPlainTextFromHtml(el.innerHTML);
};

window.deleteTemplateItem = (index) => {
  state.templateItems.splice(index, 1);
  renderTemplatesLibrary();
  updateHomeTemplatesBadge();
};

window.openNewCase = async (type) => {
  const primaryTpl = state.templateItems.find(t => t.expertiseType === type && t.role === 'primary') || state.templateItems.find(t => t.expertiseType === type);
  const newCase = {
    id: 'case-' + Date.now(),
    type,
    title: `Nouvelle expertise (${type})`,
    realizationDate: '',
    sendingDate: '',
    updatedAt: new Date().toLocaleDateString('fr-FR'),
    updatedAtTimestamp: Date.now(),
    missionFiles: [], missionEntries: [], missionDocTexts: {},
    missionText: '', missionQuestionsText: '', missionIdentityText: '',
    adminFiles: [], adminEntries: [], adminText: '', adminMedicoQuestionsText: '',
    medicalFiles: [], medicalEntries: [], medicalRaw: '', optionALines: [],
    reportBody: primaryTpl ? primaryTpl.content : '',
    reportBodyHtml: primaryTpl ? getRichHtmlFromPlainOrHtml(primaryTpl.content, primaryTpl.contentHtml) : ''
  };
  state.cases.unshift(newCase);
  await persistCaseToCloud(newCase);
  window.openExistingCase(newCase.id);
};

window.openExistingCase = (caseId) => {
  const item = state.cases.find(c => c.id === caseId);
  if (!item) return;
  state.currentCaseId = item.id;
  hideAllMainViews();
  document.getElementById('view-workspace').classList.remove('hidden');
  document.getElementById('btn-home').classList.remove('hidden');
  document.getElementById('btn-home').classList.add('inline-flex');
  refreshSnippetDropdown();
  refreshOpenCaseFromState();
};

window.updateCurrentCaseField = (field, value) => {
  const item = getCurrentCase();
  if (!item) return;
  item[field] = value;
  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  clearTimeout(state.saveDebounceTimer);
  state.saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
};

window.handleReportBodyInput = () => {
  const item = getCurrentCase();
  const reportEl = document.getElementById('report-body');
  if (!item || !reportEl) return;
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  clearTimeout(state.saveDebounceTimer);
  state.saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
};

window.deleteCurrentCase = async () => {
  const item = getCurrentCase();
  if (!item) return;
  const prevType = item.type;
  state.cases = state.cases.filter(c => c.id !== item.id);
  await deleteCaseFromCloud(item.id);
  showToast('Dossier supprimé');
  window.openCasesByType(prevType);
};

window.saveAllTemplatesToCloud = saveAllTemplatesToCloud;

initDropZones();
initCloud();
