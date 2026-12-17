import { state, getCurrentCase, escapeHtml, getRichHtmlFromPlainOrHtml, textOrHtmlToReportHtml, showToast } from "./app.js";
import { persistCaseToCloud } from "./cloud-storage.js";
import { extractDocumentDate } from "./pdf-ocr.js";
import { extractPlainTextFromHtml, plainTextToHtml } from "./editor-word.js";

window.deleteCaseById = async (caseId) => {
  if (!caseId) return;
  const target = (state.cases || []).find(c => c.id === caseId);
  const label = target?.title || "ce dossier";
  const ok = window.confirm(`Supprimer définitivement « ${label} » ?`);
  if (!ok) return;

  state.cases = (state.cases || []).filter(c => c.id !== caseId);
  if (state.currentCaseId === caseId) {
    state.currentCaseId = null;
  }

  try {
    localStorage.setItem('chronomed_cases_cache', JSON.stringify(state.cases));
  } catch (e) {}

  if (typeof window.renderCasesList === "function") {
    window.renderCasesList();
  }
  if (typeof window.updateHomeBadges === "function") {
    window.updateHomeBadges();
  }
  if (typeof window.goHome === "function" && state.currentCaseId === null) {
    const ws = document.getElementById('view-workspace');
    if (ws && !ws.classList.contains('hidden')) {
      window.goHome();
    }
  }

  showToast(`« ${label} » supprimé`);
};

export function ensureZoneEntriesBackwardsCompat(item) {
  if (!Array.isArray(item.missionEntries)) {
    item.missionEntries = [];
    if (item.missionDocTexts && typeof item.missionDocTexts === 'object') {
      Object.entries(item.missionDocTexts).forEach(([fileName, text]) => {
        item.missionEntries.push({ fileName, title: fileName.replace(/\.(pdf|txt|md)$/i, '').trim() || fileName, text: String(text || '') });
      });
    }
  }
  if (!Array.isArray(item.adminEntries)) item.adminEntries = [];
  if (!Array.isArray(item.medicalEntries)) item.medicalEntries = [];
}

export function refreshOpenCaseFromState() {
  const item = getCurrentCase();
  if (!item) return;
  ensureZoneEntriesBackwardsCompat(item);
  document.getElementById('active-badge').textContent = item.type;

  const isTutelle = item.type === 'Tutelle';
  const isMedico = item.type === 'Médico-administratif';

  document.getElementById('mission-rect-title').textContent = isTutelle ? "La Mission (Identité de la personne à protéger)" : "La Mission (Questions posées)";
  document.getElementById('mission-questions-mode').classList.toggle('hidden', isTutelle || isMedico);
  document.getElementById('mission-medico-mode').classList.toggle('hidden', !isMedico);
  document.getElementById('mission-tutelle-mode').classList.toggle('hidden', !isTutelle);

  const adminDropZone = document.getElementById('admin-drop-zone');
  const adminHeaderBtn = adminDropZone?.querySelector('label');
  const adminFilesEl = document.getElementById('admin-files');
  const adminLabelEl = document.getElementById('admin-input-label');
  const adminTextEl = document.getElementById('admin-text');
  const adminPreviewEl = document.getElementById('admin-entries-preview');
  const adminInjectBtn = adminDropZone?.querySelector('button[onclick="injectAdminIntoReport()"]');
  const adminMedicoPanel = document.getElementById('admin-medico-questions-panel');

  document.getElementById('admin-rect-title').textContent = isMedico
    ? "Réponse Administrative (Sans élément médical)"
    : "Documents Administratifs";

  if (adminHeaderBtn) adminHeaderBtn.classList.toggle('hidden', isMedico);
  if (adminFilesEl) adminFilesEl.classList.toggle('hidden', isMedico);
  if (adminLabelEl) adminLabelEl.classList.toggle('hidden', isMedico);
  if (adminTextEl) adminTextEl.classList.toggle('hidden', isMedico);
  if (adminPreviewEl) adminPreviewEl.classList.toggle('hidden', isMedico);
  if (adminInjectBtn) adminInjectBtn.classList.toggle('hidden', isMedico);
  if (adminMedicoPanel) adminMedicoPanel.classList.toggle('hidden', !isMedico);

  const fields = [
    ['case-title-input', item.title || ''],
    ['case-realization-date', item.realizationDate || ''],
    ['case-sending-date', item.sendingDate || ''],
    ['mission-text', item.missionText || ''],
    ['mission-questions-list', item.missionQuestionsText || ''],
    ['mission-identity-box', item.missionIdentityText || ''],
    ['admin-text', item.adminText || ''],
    ['medical-raw-input', item.medicalRaw || '']
  ];
  fields.forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = val;
  });

  const adminMedicoEditor = document.getElementById('admin-medico-editor');
  if (adminMedicoEditor && document.activeElement !== adminMedicoEditor) {
    adminMedicoEditor.innerHTML = getRichHtmlFromPlainOrHtml(
      item.adminMedicoBody || item.adminMedicoQuestionsText || '',
      item.adminMedicoBodyHtml || ''
    );
  }

  const reportEl = document.getElementById('report-body');
  if (reportEl && document.activeElement !== reportEl) {
    reportEl.innerHTML = getRichHtmlFromPlainOrHtml(item.reportBody, item.reportBodyHtml);
  }

  renderFileChips('mission-files', item.missionFiles || [], 'mission');
  renderFileChips('admin-files', item.adminFiles || [], 'admin');
  renderFileChips('medical-files', item.medicalFiles || [], 'medical');
  renderZoneEntriesPreview('mission');
  renderZoneEntriesPreview('admin');
  renderOptionAPreview(item.medicalEntries || []);
}

window.handleAdminMedicoEditorInput = () => {
  const item = getCurrentCase();
  const editor = document.getElementById('admin-medico-editor');
  if (!item || !editor) return;
  item.adminMedicoBodyHtml = editor.innerHTML;
  item.adminMedicoBody = extractPlainTextFromHtml(editor.innerHTML);
  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  clearTimeout(state.saveDebounceTimer);
  state.saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
};

function renderFileChips(containerId, files, zone) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!files.length) { el.innerHTML = `<p class="text-xs text-slate-400 italic">Aucun fichier déposé pour l'instant.</p>`; return; }
  el.innerHTML = files.map((name, idx) => `
    <div class="flex items-center justify-between bg-slate-100 text-slate-800 px-3 py-1.5 rounded-lg text-xs">
      <span class="truncate font-medium">📎 ${escapeHtml(name)}</span>
      <button type="button" onclick="removeFile('${zone}', ${idx})" class="text-slate-400 hover:text-red-600 ml-2 font-bold">&times;</button>
    </div>`).join('');
}

export function renderZoneEntriesPreview(zone) {
  const item = getCurrentCase();
  const el = document.getElementById(zone === 'mission' ? 'mission-entries-preview' : 'admin-entries-preview');
  if (!el || !item) return;
  const entries = zone === 'mission' ? (item.missionEntries || []) : (item.adminEntries || []);
  if (!entries.length) {
    el.innerHTML = `<p class="text-xs text-slate-400">Déposez un document ci-dessus, puis double-cliquez sur une pièce pour l'afficher en pleine page.</p>`;
    return;
  }
  el.innerHTML = entries.map((entry, idx) => {
    const safeFileAttr = escapeHtml(entry.fileName);
    const safeFileJs = escapeHtml(entry.fileName).replace(/'/g, "\\'");
    return `
      <div class="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
          <span class="truncate">Pièce ${zone === 'mission' ? 'mission' : 'admin'} n° ${idx + 1}${entry.dateStr ? ' – ' + escapeHtml(entry.dateStr) : ''} – ${escapeHtml(entry.title || entry.fileName)}</span>
          <button type="button" onclick="openPieceFullscreen('${zone}', '${safeFileJs}')" class="shrink-0 px-2 py-0.5 rounded border text-[11px] font-semibold bg-slate-50 hover:bg-slate-100">⤢ Plein écran</button>
        </div>
        <textarea rows="3" data-zone-file="${safeFileAttr}" ondblclick="openPieceFullscreen('${zone}', '${safeFileJs}')" oninput="updateZoneEntryText('${zone}', '${safeFileJs}', this.value)" class="w-full rounded border border-slate-200 bg-slate-50 focus:bg-white p-2 text-xs text-slate-800 outline-none resize-y">${escapeHtml(entry.text || '')}</textarea>
      </div>`;
  }).join('');
}

window.updateZoneEntryText = (zone, fileName, newText) => {
  const item = getCurrentCase();
  if (!item) return;
  const list = zone === 'mission' ? item.missionEntries : item.adminEntries;
  const entry = list?.find(e => e.fileName === fileName);
  if (entry) { entry.text = newText; entry.textHtml = plainTextToHtml(newText); }
  if (zone === 'mission') {
    item.missionDocTexts = item.missionDocTexts || {};
    item.missionDocTexts[fileName] = newText;
    item.missionText = item.missionEntries.map(e => e.text).filter(Boolean).join('\n\n');
    const box = document.getElementById('mission-text');
    if (box) box.value = item.missionText;
  } else {
    item.adminText = item.adminEntries.map(e => e.text).filter(Boolean).join('\n\n');
    const box = document.getElementById('admin-text');
    if (box) box.value = item.adminText;
  }
  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  clearTimeout(state.saveDebounceTimer);
  state.saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
};

window.removeFile = async (zone, index) => {
  const item = getCurrentCase();
  if (!item) return;
  ensureZoneEntriesBackwardsCompat(item);
  const prop = zone === 'mission' ? 'missionFiles' : (zone === 'admin' ? 'adminFiles' : 'medicalFiles');
  const removedName = item[prop][index];
  item[prop].splice(index, 1);

  if (zone === 'mission') {
    item.missionEntries = item.missionEntries.filter(e => e.fileName !== removedName);
    if (item.missionDocTexts?.[removedName]) delete item.missionDocTexts[removedName];
    item.missionText = item.missionEntries.map(e => e.text).filter(Boolean).join('\n\n');
    document.getElementById('mission-text').value = item.missionText;
  } else if (zone === 'admin') {
    item.adminEntries = item.adminEntries.filter(e => e.fileName !== removedName);
    item.adminText = item.adminEntries.map(e => e.text).filter(Boolean).join('\n\n');
    document.getElementById('admin-text').value = item.adminText;
  } else if (zone === 'medical') {
    item.medicalEntries = item.medicalEntries.filter(e => e.fileName !== removedName);
    item.medicalRaw = item.medicalEntries.map(e => e.summary).join('\n\n');
    document.getElementById('medical-raw-input').value = item.medicalRaw;
    await window.generateOptionAChronology();
  }
  await persistCaseToCloud(item);
  refreshOpenCaseFromState();
  showToast(`« ${removedName} » supprimé`);
};

function getCleanedMissionText(item) {
  const previewEl = document.getElementById('mission-entries-preview');
  if (previewEl && Array.isArray(item.missionEntries) && item.missionEntries.length > 0) {
    previewEl.querySelectorAll('[data-zone-file]').forEach(el => {
      const entry = item.missionEntries.find(e => e.fileName === el.getAttribute('data-zone-file'));
      if (entry && entry.text !== el.value) { entry.text = el.value; entry.textHtml = plainTextToHtml(el.value); }
    });
    item.missionText = item.missionEntries.map(e => e.text).filter(Boolean).join('\n\n');
    document.getElementById('mission-text').value = item.missionText;
    return item.missionText.trim();
  }
  item.missionText = (document.getElementById('mission-text').value || '').trim();
  return item.missionText;
}

function stripLeadingQuestionPrefix(line) {
  return String(line || '')
    .replace(/^\s*(?:question\s*(?:n[°o]?\s*)?\d+\s*[:.\-–—)\]]\s*)/i, '')
    .replace(/^\s*(?:\d+\s*[.)\-–—\]])\s*/, '')
    .replace(/^\s*(?:[a-zA-Z]\s*[.)\]])\s*/, '')
    .replace(/^\s*[-•*–—]+\s*/, '')
    .trim();
}

function extractQuestionsFromText(rawText) {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ').trim();
  if (!normalized) return [];
  const rawSegments = normalized.split(/\n+|(?=(?:^|\s)(?:question\s*(?:n[°o]?\s*)?\d+\s*[:.\-–—)\]]|\d+\s*[.)]\s+))/i).map(s => s.trim()).filter(Boolean);
  const questionStarterRegex = /^(?:dire\s+si|pr[ée]ciser|indiquer|rechercher|[ée]valuer|fixer|d[ée]terminer|d[ée]crire|examiner|appr[ée]cier|chiffrer|qualifier|quel(?:le|les|s)?|comment|pourquoi|dans\s+quelle\s+mesure|est-ce\s+que|faut-il)\b/i;
  const noiseLineRegex = /^(?:mission\s+de\s+l['’]expert|la\s+mission|ordonnance|assignation|tribunal|cour\s+d['’]appel|monsieur|madame|m\.|mme|demeurant|objet\s*:|pi[èe]ces\s*:|frais\s+et\s+d[ée]pens|rapport\s+d['’]expertise)/i;
  const cleanedQuestions = [];

  for (const seg of rawSegments) {
    const subParts = seg.includes('?') ? seg.split(/(?<=\?)\s+/).map(p => p.trim()).filter(Boolean) : [seg];
    for (const part of subParts) {
      const cleaned = stripLeadingQuestionPrefix(part);
      if (!cleaned || cleaned.length < 6) continue;
      if (noiseLineRegex.test(cleaned) && !cleaned.endsWith('?')) continue;
      const hasExplicitPrefix = /^(?:question\s*(?:n[°o]?\s*)?\d+\s*[:.\-–—)\]]|\d+\s*[.)]\s+)/i.test(part.trim());
      if (cleaned.endsWith('?') || questionStarterRegex.test(cleaned) || hasExplicitPrefix) cleanedQuestions.push(cleaned);
    }
  }
  return [...new Map(cleanedQuestions.map(q => [q.toLowerCase(), q])).values()];
}

function buildReportItemsHtml(rawQuestions) {
  const cleanQs = rawQuestions
    .map(q => stripLeadingQuestionPrefix(q))
    .filter(Boolean);

  const questionsBlock = cleanQs.length
    ? cleanQs.map((q, idx) => `<p>${idx + 1}. ${escapeHtml(q)}</p><p>Réponse : </p>`).join('')
    : `<p>Réponse : </p>`;

  return [
    `<p><strong>Item 1 : Éléments professionnels</strong></p><p><br></p>`,
    `<p><strong>Item 2 : Historique médical chronologique</strong></p><p><br></p>`,
    `<p><strong>Item 3 : Examen clinique</strong></p><p><br></p>`,
    `<p><strong>Item 4 : Discussion</strong></p><p><br></p>`,
    `<p><strong>Item 5 : Questions posées et avis médico-administratif</strong></p>${questionsBlock}<p><br></p>`
  ].join('');
}

window.extractIdentityFromMission = async () => {
  const item = getCurrentCase();
  if (!item) return;
  const text = getCleanedMissionText(item);
  if (!text) return showToast('Déposez un PDF ou collez le texte de la demande');
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const idLines = lines.filter(l => /\b(M\.|Mme|Monsieur|Madame|né\s+le|née\s+le|demeurant|domicilié|adresse|époux|épouse|tél|protection|majeur)\b/i.test(l));
  const result = (idLines.length > 0 ? idLines : lines.slice(0, 6)).join('\n');
  document.getElementById('mission-identity-box').value = result;
  item.missionIdentityText = result;
  await persistCaseToCloud(item);
  showToast('Identité récupérée depuis la mission');
};

window.injectIdentityIntoReport = async () => {
  const item = getCurrentCase();
  if (!item) return;
  let idText = (document.getElementById('mission-identity-box').value || '').trim();
  if (!idText && getCleanedMissionText(item)) { await window.extractIdentityFromMission(); idText = (document.getElementById('mission-identity-box').value || '').trim(); }
  if (!idText) return showToast('Aucune identité à insérer');
  const reportEl = document.getElementById('report-body');
  insertHtmlIntoReportUnderHeading(reportEl, /^IDENTITÉ DE LA PERSONNE À PROTÉGER/i, plainTextToHtml(idText), '<p><strong>IDENTITÉ DE LA PERSONNE À PROTÉGER :</strong></p>');
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast('Identité insérée dans la trame');
};

window.extractQuestionsFromMission = async () => {
  const item = getCurrentCase();
  if (!item) return;
  const extracted = extractQuestionsFromText(getCleanedMissionText(item));
  if (!extracted.length) return showToast('Aucune question détectée dans la mission');
  const formatted = extracted.map((q, idx) => `Question ${idx + 1} : ${q}`).join('\n');
  document.getElementById('mission-questions-list').value = formatted;
  item.missionQuestionsText = formatted;
  await persistCaseToCloud(item);
  showToast(`${extracted.length} question(s) récupérée(s)`);
};

window.transferMissionQuestionsToAdminRect = async () => {
  const item = getCurrentCase();
  if (!item) return;
  const extracted = extractQuestionsFromText(getCleanedMissionText(item));
  if (!extracted.length) return showToast('Aucune question détectée dans la mission');

  const qLines = extracted.map((q, idx) => `Question ${idx + 1} : ${q}`);
  item.missionQuestionsText = qLines.join('\n');

  const generatedHtml = qLines
    .map(q => `<p><strong>${escapeHtml(q)}</strong></p><p>Réponse administrative : </p><p><br></p>`)
    .join('');

  const editor = document.getElementById('admin-medico-editor');
  const existingHtml = (editor?.innerHTML || '').replace(/<p><br><\/p>/gi, '').trim();

  if (!existingHtml) {
    if (editor) editor.innerHTML = generatedHtml;
  } else if (editor) {
    editor.innerHTML += `<p><br></p>${generatedHtml}`;
  }

  if (editor) {
    item.adminMedicoBodyHtml = editor.innerHTML;
    item.adminMedicoBody = extractPlainTextFromHtml(editor.innerHTML);
  }
  await persistCaseToCloud(item);
  showToast(`${qLines.length} question(s) envoyée(s) vers le Rectangle 2/4 (Administratif)`);
};

window.insertMissionQuestionsIntoConclusions = async () => {
  const item = getCurrentCase();
  if (!item) return;
  const extracted = extractQuestionsFromText(getCleanedMissionText(item));
  if (!extracted.length) return showToast('Aucune question détectée dans la mission');

  const qLines = extracted.map((q, idx) => `Question ${idx + 1} : ${q}`);
  item.missionQuestionsText = qLines.join('\n');

  const itemsHtml = buildReportItemsHtml(extracted);
  const reportEl = document.getElementById('report-body');
  reportEl.innerHTML = `${reportEl.innerHTML}${itemsHtml}`;

  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast('Items 1 à 5 insérés dans le rapport');
};

window.addManualQuestion = async () => {
  const item = getCurrentCase();
  if (!item) return;
  const box = document.getElementById('mission-questions-list');
  const lines = (box.value || '').split('\n').map(l => l.trim()).filter(Boolean);
  lines.push(`Question ${lines.length + 1} : `);
  box.value = lines.join('\n');
  item.missionQuestionsText = box.value;
  await persistCaseToCloud(item);
  box.focus();
};

window.injectQuestionsIntoReport = async () => {
  const item = getCurrentCase();
  if (!item) return;
  let qText = (document.getElementById('mission-questions-list').value || '').trim();
  if (!qText && getCleanedMissionText(item)) { await window.extractQuestionsFromMission(); qText = (document.getElementById('mission-questions-list').value || '').trim(); }
  if (!qText) return showToast('Aucune question à insérer');
  const qLines = qText.split('\n').map(l => stripLeadingQuestionPrefix(l)).filter(Boolean);
  const itemsHtml = buildReportItemsHtml(qLines);
  const reportEl = document.getElementById('report-body');
  reportEl.innerHTML = `${reportEl.innerHTML}${itemsHtml}`;
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast('Items 1 à 5 insérés dans le rapport');
};

window.injectAdminIntoReport = async () => {
  const item = getCurrentCase();
  if (!item) return;
  const previewEl = document.getElementById('admin-entries-preview');
  let blocksHtml = [];
  if (previewEl && Array.isArray(item.adminEntries) && item.adminEntries.length > 0) {
    previewEl.querySelectorAll('[data-zone-file]').forEach(el => {
      const entry = item.adminEntries.find(e => e.fileName === el.getAttribute('data-zone-file'));
      if (entry && entry.text !== el.value) { entry.text = el.value.trim(); entry.textHtml = plainTextToHtml(entry.text); }
    });
    blocksHtml = item.adminEntries.filter(e => (e.text || '').trim() || (e.textHtml || '').trim()).map((e, idx) =>
      `<p><strong>${escapeHtml(`• Pièce admin n° ${idx + 1} – ${e.dateStr || 'Date à préciser'} – ${e.title}`)}</strong></p>${textOrHtmlToReportHtml(e.text, e.textHtml)}`
    );
  } else {
    const manualAdmin = (document.getElementById('admin-text').value || '').trim();
    const lines = [manualAdmin, ...(item.adminFiles || []).map(f => `• Pièce administrative : ${f}`)].filter(Boolean);
    if (lines.length) blocksHtml = [plainTextToHtml(lines.join('\n'))];
  }
  if (!blocksHtml.length) return showToast('Rien à insérer en Administratif');
  const reportEl = document.getElementById('report-body');
  insertHtmlIntoReportUnderHeading(reportEl, /^(?:Item\s*1|I\.\s*.*(ADMINISTRATIFS|CONDITIONS|PROFESSIONNELS))/i, blocksHtml.join('<p><br></p>'), '<p><br></p><p><strong>Item 1 : Éléments professionnels</strong></p>');
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast('Éléments administratifs insérés');
};

export function parseFrenchDateToTimestamp(dateStr) {
  const m = dateStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime() : Number.MAX_SAFE_INTEGER;
}

window.updateMedicalEntrySummary = (fileName, newText) => {
  const item = getCurrentCase();
  const entry = item?.medicalEntries?.find(e => e.fileName === fileName);
  if (entry) { entry.summary = newText; entry.summaryHtml = plainTextToHtml(newText); entry.editedManually = true; }
  if (item) {
    item.medicalRaw = item.medicalEntries.map(e => e.summary).join('\n\n');
    const medBox = document.getElementById('medical-raw-input');
    if (medBox) medBox.value = item.medicalRaw;
    clearTimeout(state.saveDebounceTimer);
    state.saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
  }
};

window.generateOptionAChronology = async () => {
  const item = getCurrentCase();
  if (!item) return;
  const previewEl = document.getElementById('option-a-preview');
  if (previewEl && Array.isArray(item.medicalEntries)) {
    previewEl.querySelectorAll('[data-medical-file]').forEach(el => {
      const entry = item.medicalEntries.find(e => e.fileName === el.getAttribute('data-medical-file'));
      if (entry && entry.summary !== el.value.trim()) { entry.summary = el.value.trim(); entry.summaryHtml = plainTextToHtml(entry.summary); }
    });
  }
  const raw = (document.getElementById('medical-raw-input').value || '').trim();
  item.medicalRaw = raw;
  let entries = Array.isArray(item.medicalEntries) ? [...item.medicalEntries] : [];
  if (entries.length === 0 && raw) {
    const dateStr = extractDocumentDate(raw);
    entries.push({ fileName: 'Document médical', dateStr, ts: dateStr !== 'Date à préciser' ? parseFrenchDateToTimestamp(dateStr) : Number.MAX_SAFE_INTEGER, title: 'Pièce médicale', summary: raw.replace(/\s+/g, ' ').trim(), summaryHtml: plainTextToHtml(raw) });
  }
  entries.forEach(e => { e.dateStr = e.dateStr || 'Date à préciser'; e.ts = e.dateStr !== 'Date à préciser' ? parseFrenchDateToTimestamp(e.dateStr) : Number.MAX_SAFE_INTEGER; });
  entries.sort((a, b) => (a.ts || Number.MAX_SAFE_INTEGER) - (b.ts || Number.MAX_SAFE_INTEGER));
  item.medicalEntries = entries;
  item.optionALines = entries.map((e, i) => `• Pièce n° ${i + 1} – ${e.dateStr} – ${e.title} : ${(e.summary || '').trim()}`);
  await persistCaseToCloud(item);
  renderOptionAPreview(entries);
  showToast(`${item.optionALines.length} pièce(s) triée(s) en Option A`);
};

function renderOptionAPreview(entriesOrLines) {
  const el = document.getElementById('option-a-preview');
  if (!el) return;
  const item = getCurrentCase();
  const entries = Array.isArray(item?.medicalEntries) && item.medicalEntries.length > 0 ? item.medicalEntries : [];
  if (!entries.length) {
    el.innerHTML = Array.isArray(entriesOrLines) && entriesOrLines.length > 0
      ? entriesOrLines.map(line => `<div class="text-xs">${escapeHtml(line)}</div>`).join('')
      : `<p class="text-xs text-slate-400">Aperçu Option A : déposez vos PDF médicaux (1 PDF = 1 pièce).</p>`;
    return;
  }
  const sorted = [...entries].sort((a, b) => (a.ts || Number.MAX_SAFE_INTEGER) - (b.ts || Number.MAX_SAFE_INTEGER));
  el.innerHTML = sorted.map((entry, index) => {
    const safeFileAttr = escapeHtml(entry.fileName);
    const safeFileJs = escapeHtml(entry.fileName).replace(/'/g, "\\'");
    return `
      <div class="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
          <span class="truncate">Pièce n° ${index + 1} – ${escapeHtml(entry.dateStr)} – ${escapeHtml(entry.title)}</span>
          <button type="button" onclick="openPieceFullscreen('medical', '${safeFileJs}')" class="shrink-0 px-2 py-0.5 rounded border text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border-amber-200">⤢ Plein écran</button>
        </div>
        <textarea rows="4" data-medical-file="${safeFileAttr}" ondblclick="openPieceFullscreen('medical', '${safeFileJs}')" oninput="updateMedicalEntrySummary('${safeFileJs}', this.value)" class="w-full rounded border border-slate-200 bg-slate-50 focus:bg-white p-2 text-xs text-slate-800 outline-none resize-y">${escapeHtml(entry.summary || '')}</textarea>
      </div>`;
  }).join('');
}

window.injectMedicalIntoReport = async () => {
  const item = getCurrentCase();
  if (!item) return;
  await window.generateOptionAChronology();
  const sortedEntries = [...(item.medicalEntries || [])].sort((a, b) => (a.ts || Number.MAX_SAFE_INTEGER) - (b.ts || Number.MAX_SAFE_INTEGER));
  if (!sortedEntries.length) return showToast('Aucune pièce médicale à injecter');
  const medHtml = sortedEntries.map((entry, index) => `<p><strong>${escapeHtml(`• Pièce n° ${index + 1} – ${entry.dateStr || 'Date à préciser'} – ${entry.title}`)}</strong></p>${textOrHtmlToReportHtml(entry.summary, entry.summaryHtml)}`).join('');
  const reportEl = document.getElementById('report-body');
  insertHtmlIntoReportUnderHeading(reportEl, /^(?:Item\s*2|II\.\s*.*(CHRONOLOGIQUE|MÉDICALE|HISTORIQUE|ANTÉCÉDENTS))/i, medHtml, '<p><br></p><p><strong>Item 2 : Historique médical chronologique</strong></p>');
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast('Historique médical chronologique injecté');
};

function insertHtmlIntoReportUnderHeading(reportEl, headingRegex, htmlBlock, fallbackHeadingHtml) {
  const blocks = Array.from(reportEl.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6'));
  const targetHeading = blocks.find(el => !el.closest('table') && headingRegex.test((el.textContent || '').trim()));
  if (targetHeading) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = htmlBlock;
    let refNode = targetHeading;
    while (wrapper.firstChild) {
      const next = wrapper.firstChild;
      refNode.parentNode.insertBefore(next, refNode.nextSibling);
      refNode = next;
    }
  } else {
    reportEl.innerHTML += `${fallbackHeadingHtml}${htmlBlock}`;
  }
}

window.insertQuickSnippet = async (idxStr) => {
  if (idxStr === '') return;
  const tpl = state.templateItems[Number(idxStr)];
  const item = getCurrentCase();
  if (!tpl || !item) return;
  const reportEl = document.getElementById('report-body');
  const tplHtml = getRichHtmlFromPlainOrHtml(tpl.content, tpl.contentHtml);
  if (/examen\s+clinique/i.test(tpl.title)) insertHtmlIntoReportUnderHeading(reportEl, /^(?:Item\s*3|III\.\s*.*EXAMEN CLINIQUE)/i, tplHtml, '<p><br></p>');
  else reportEl.innerHTML += `<p><br></p>${tplHtml}`;
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast(`« ${tpl.title} » inséré`);
};
