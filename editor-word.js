import { state, getCurrentCase, escapeHtml, getRichHtmlFromPlainOrHtml, textOrHtmlToReportHtml, showToast } from "./app.js";
import { persistCaseToCloud } from "./cloud-storage.js";
import { ensureZoneEntriesBackwardsCompat, renderZoneEntriesPreview, parseFrenchDateToTimestamp } from "./expertise-logic.js";

let speechRecognitionInstance = null;
let isDictatingFullscreen = false;

export function plainTextToHtml(text) {
  const raw = String(text || '');
  if (!raw) return '';
  return raw.split(/\r?\n/).map(line => line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`).join('');
}

export function extractPlainTextFromHtml(html) {
  const div = document.createElement('div');
  div.innerHTML = String(html || '');
  return (div.innerText || div.textContent || '').replace(/\u00a0/g, ' ').trim();
}

export function sanitizeWordHtml(rawHtml) {
  let htmlStr = String(rawHtml || '')
    .replace(/<w:tbl\b[^>]*>/gi, '<table>').replace(/<\/w:tbl>/gi, '</table>')
    .replace(/<w:tr\b[^>]*>/gi, '<tr>').replace(/<\/w:tr>/gi, '</tr>')
    .replace(/<w:tc\b[^>]*>/gi, '<td>').replace(/<\/w:tc>/gi, '</td>');
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlStr, 'text/html');
  doc.querySelectorAll('script, style, meta, link, xml, title, head').forEach(el => el.remove());
  const allowedTags = new Set(['P', 'DIV', 'BR', 'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'SUB', 'SUP', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'COLGROUP', 'COL']);
  function cleanNode(node) {
    if (node.nodeType === Node.COMMENT_NODE) { node.remove(); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    Array.from(node.childNodes).forEach(cleanNode);
    const tag = node.tagName.toUpperCase();
    if (!allowedTags.has(tag)) {
      const frag = document.createDocumentFragment();
      while (node.firstChild) frag.appendChild(node.firstChild);
      node.replaceWith(frag);
      return;
    }
    const colspan = node.getAttribute('colspan'), rowspan = node.getAttribute('rowspan'), align = node.getAttribute('align');
    Array.from(node.attributes).forEach(attr => node.removeAttribute(attr.name));
    if (colspan && (tag === 'TD' || tag === 'TH')) node.setAttribute('colspan', colspan);
    if (rowspan && (tag === 'TD' || tag === 'TH')) node.setAttribute('rowspan', rowspan);
    if (align && ['left', 'center', 'right', 'justify'].includes(align.toLowerCase())) node.style.textAlign = align.toLowerCase();
    if (tag === 'TABLE') node.style.cssText = 'border-collapse:collapse;width:100%;margin:8px 0;border:1px solid #64748b;';
    else if (tag === 'TD' || tag === 'TH') node.style.cssText = 'border:1px solid #64748b;padding:6px 8px;vertical-align:top;';
  }
  Array.from(doc.body.childNodes).forEach(cleanNode);
  return doc.body.innerHTML;
}

function insertHtmlAtSelection(containerEl, htmlToInsert) {
  if (!containerEl || !htmlToInsert) return;
  containerEl.focus();
  const sel = window.getSelection();
  if (sel?.rangeCount > 0 && containerEl.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const temp = document.createElement('div');
    temp.innerHTML = htmlToInsert;
    const frag = document.createDocumentFragment();
    let lastNode = null;
    while (temp.firstChild) { lastNode = frag.appendChild(temp.firstChild); }
    range.insertNode(frag);
    if (lastNode) { const r = document.createRange(); r.setStartAfter(lastNode); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
    return;
  }
  containerEl.insertAdjacentHTML('beforeend', htmlToInsert);
}

window.handleRichPaste = (event, contextType, templateIndex) => {
  const htmlData = (event.clipboardData || window.clipboardData)?.getData('text/html');
  if (htmlData?.trim()) {
    event.preventDefault();
    const cleaned = sanitizeWordHtml(htmlData);
    insertHtmlAtSelection(event.currentTarget, cleaned);
    if (contextType === 'template' && typeof templateIndex === 'number') window.handleTemplateRichInput(templateIndex, event.currentTarget);
    else if (contextType === 'report') window.handleReportBodyInput();
    else if (contextType === 'adminMedico') window.handleAdminMedicoEditorInput();
    else if (contextType === 'fullscreen') window.handleFullscreenRichInput();
  }
};

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('piece-fullscreen-modal')?.classList.contains('hidden')) window.cancelPieceFullscreen();
});

export function stopFullscreenDictation() {
  isDictatingFullscreen = false;
  if (speechRecognitionInstance) { try { speechRecognitionInstance.onend = null; speechRecognitionInstance.stop(); } catch (e) {} speechRecognitionInstance = null; }
  const btn = document.getElementById('fs-dictation-btn'), dot = document.getElementById('fs-dictation-dot'), label = document.getElementById('fs-dictation-label');
  if (btn) btn.className = 'bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5';
  if (dot) dot.className = 'w-2 h-2 rounded-full bg-blue-200';
  if (label) label.textContent = 'Dictée vocale';
}

function applyVoicePunctuation(rawSpoken) {
  let text = String(rawSpoken || '').trim();
  if (!text) return '';
  const rules = [
    [/\bpoint\s+d['’]interrogation\b/gi, ' ? '], [/\bpoint\s+d['’]exclamation\b/gi, ' ! '],
    [/\bpoint[\s-]?virgule\b/gi, ' ; '], [/\bdeux[\s-]?points\b/gi, ' : '],
    [/\bnouveau\s+paragraphe\b/gi, '\n\n'], [/\b[àa]\s+la\s+ligne\b/gi, '\n'],
    [/\bvirgule\b/gi, ', '], [/\bpoint\b/gi, '. ']
  ];
  for (const [p, r] of rules) text = text.replace(p, r);
  return text.replace(/[ \t]+([.,;:?!\n])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
}

function updateFullscreenStats(text) {
  const el = document.getElementById('fs-piece-stats');
  if (!el) return;
  const words = (text || '').trim() ? (text || '').trim().split(/\s+/).length : 0;
  el.textContent = `${words} mot${words > 1 ? 's' : ''} • ${(text || '').length} car.`;
}

window.applyFullscreenFormat = (cmd) => {
  const fsRich = document.getElementById('fs-piece-rich');
  if (!fsRich || fsRich.classList.contains('hidden')) return;
  fsRich.focus();
  document.execCommand(cmd, false, null);
  window.handleFullscreenRichInput();
};

window.syncFullscreenFont = (fontClass) => {
  const wordSelect = document.getElementById('word-font-select');
  if (wordSelect && wordSelect.value !== fontClass) wordSelect.value = fontClass;
  window.updateWordFont();
};

window.toggleFullscreenDictation = () => {
  if (isDictatingFullscreen) { stopFullscreenDictation(); showToast('Dictée vocale arrêtée'); return; }
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) return showToast('Dictée vocale non supportée sur ce navigateur');
  const rec = new SpeechRec();
  rec.lang = 'fr-FR'; rec.continuous = true; rec.interimResults = false;
  rec.onstart = () => {
    isDictatingFullscreen = true;
    document.getElementById('fs-dictation-btn').className = 'bg-red-600 hover:bg-red-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5';
    document.getElementById('fs-dictation-dot').className = 'w-2 h-2 rounded-full bg-white animate-ping';
    document.getElementById('fs-dictation-label').textContent = 'Écoute en cours... (Stop)';
  };
  rec.onresult = (event) => {
    let chunk = '';
    for (let i = event.resultIndex; i < event.results.length; i++) if (event.results[i].isFinal) chunk += event.results[i][0].transcript + ' ';
    const formatted = applyVoicePunctuation(chunk);
    if (formatted) { insertHtmlAtSelection(document.getElementById('fs-piece-rich'), escapeHtml(formatted).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')); window.handleFullscreenRichInput(); }
  };
  rec.onerror = () => stopFullscreenDictation();
  rec.onend = () => { if (isDictatingFullscreen) { try { rec.start(); } catch (e) { stopFullscreenDictation(); } } };
  speechRecognitionInstance = rec;
  rec.start();
};

window.openReportFullscreen = () => {
  const item = getCurrentCase();
  if (!item) return;
  stopFullscreenDictation();
  const currentHtml = document.getElementById('report-body')?.innerHTML || getRichHtmlFromPlainOrHtml(item.reportBody, item.reportBodyHtml);
  state.fullscreenTarget = { zone: 'report', fileName: '__report_body__', initialText: extractPlainTextFromHtml(currentHtml), initialHtml: currentHtml };
  document.getElementById('fs-piece-badge').textContent = '04 • Corps du rapport';
  document.getElementById('fs-piece-title').textContent = `Corps de l'expertise — ${item.title || 'Dossier'}`;
  document.getElementById('fs-piece-date-bar')?.classList.add('hidden');
  document.getElementById('fs-piece-textarea').classList.add('hidden');
  const fsRich = document.getElementById('fs-piece-rich');
  fsRich.classList.remove('hidden');
  fsRich.innerHTML = currentHtml;
  updateFullscreenStats(extractPlainTextFromHtml(currentHtml));
  document.getElementById('piece-fullscreen-modal').classList.remove('hidden');
  setTimeout(() => fsRich.focus(), 30);
};

window.openAdminMedicoFullscreen = () => {
  const item = getCurrentCase();
  if (!item) return;
  stopFullscreenDictation();
  const editor = document.getElementById('admin-medico-editor');
  const currentHtml = editor?.innerHTML || getRichHtmlFromPlainOrHtml(item.adminMedicoBody, item.adminMedicoBodyHtml);
  state.fullscreenTarget = {
    zone: 'adminMedico',
    fileName: '__admin_medico_body__',
    initialText: extractPlainTextFromHtml(currentHtml),
    initialHtml: currentHtml
  };
  document.getElementById('fs-piece-badge').textContent = '02 • Expertise Administrative';
  document.getElementById('fs-piece-title').textContent = `Réponse administrative — ${item.title || 'Dossier'}`;
  document.getElementById('fs-piece-date-bar')?.classList.add('hidden');
  document.getElementById('fs-piece-textarea').classList.add('hidden');
  const fsRich = document.getElementById('fs-piece-rich');
  fsRich.classList.remove('hidden');
  fsRich.innerHTML = currentHtml;
  updateFullscreenStats(extractPlainTextFromHtml(currentHtml));
  document.getElementById('piece-fullscreen-modal').classList.remove('hidden');
  setTimeout(() => fsRich.focus(), 30);
};

window.openPieceFullscreen = (zone, fileName) => {
  const item = getCurrentCase();
  if (!item) return;
  stopFullscreenDictation();
  ensureZoneEntriesBackwardsCompat(item);
  const list = zone === 'mission' ? item.missionEntries : (zone === 'admin' ? item.adminEntries : item.medicalEntries);
  const entry = list?.find(e => e.fileName === fileName);
  if (!entry) return;
  const currentText = zone === 'medical' ? (entry.summary || '') : (entry.text || '');
  const currentHtml = textOrHtmlToReportHtml(currentText, zone === 'medical' ? entry.summaryHtml : entry.textHtml);
  state.fullscreenTarget = { zone, fileName, initialText: currentText, initialHtml: currentHtml };
  document.getElementById('fs-piece-badge').textContent = zone === 'mission' ? '01 • La Mission' : (zone === 'admin' ? '02 • Administratif' : '03 • Médical');
  document.getElementById('fs-piece-title').textContent = entry.title || entry.fileName;
  const dateBar = document.getElementById('fs-piece-date-bar');
  const dateInput = document.getElementById('fs-piece-date-input');
  if (zone === 'admin' || zone === 'medical') { dateBar.classList.remove('hidden'); dateInput.value = entry.dateStr || ''; }
  else dateBar.classList.add('hidden');
  document.getElementById('fs-piece-textarea').classList.add('hidden');
  const fsRich = document.getElementById('fs-piece-rich');
  fsRich.classList.remove('hidden');
  fsRich.innerHTML = currentHtml;
  updateFullscreenStats(currentText);
  document.getElementById('piece-fullscreen-modal').classList.remove('hidden');
  setTimeout(() => fsRich.focus(), 30);
};

window.handleFullscreenRichInput = () => {
  if (!state.fullscreenTarget) return;
  const { zone, fileName } = state.fullscreenTarget;
  const htmlVal = document.getElementById('fs-piece-rich')?.innerHTML || '';
  const plainVal = extractPlainTextFromHtml(htmlVal);
  updateFullscreenStats(plainVal);
  const item = getCurrentCase();
  if (!item) return;
  if (zone === 'report') { item.reportBodyHtml = htmlVal; item.reportBody = plainVal; }
  else if (zone === 'adminMedico') { item.adminMedicoBodyHtml = htmlVal; item.adminMedicoBody = plainVal; }
  else if (zone === 'mission' || zone === 'admin') {
    const entry = (zone === 'mission' ? item.missionEntries : item.adminEntries)?.find(e => e.fileName === fileName);
    if (entry) { entry.text = plainVal; entry.textHtml = htmlVal; }
  } else if (zone === 'medical') {
    const entry = item.medicalEntries?.find(e => e.fileName === fileName);
    if (entry) { entry.summary = plainVal; entry.summaryHtml = htmlVal; }
  }
};

window.clearFullscreenPieceText = () => {
  const fsRich = document.getElementById('fs-piece-rich');
  if (fsRich && !fsRich.classList.contains('hidden')) { fsRich.innerHTML = ''; window.handleFullscreenRichInput(); fsRich.focus(); }
};

window.confirmPieceFullscreen = async () => {
  stopFullscreenDictation();
  if (!state.fullscreenTarget) return;
  const { zone, fileName } = state.fullscreenTarget;
  const item = getCurrentCase();
  const finalHtml = sanitizeWordHtml(document.getElementById('fs-piece-rich')?.innerHTML || '');
  const finalPlain = extractPlainTextFromHtml(finalHtml);

  if (zone === 'report') {
    document.getElementById('report-body').innerHTML = finalHtml;
    if (item) { item.reportBodyHtml = finalHtml; item.reportBody = finalPlain; }
  } else if (zone === 'adminMedico') {
    const editor = document.getElementById('admin-medico-editor');
    if (editor) editor.innerHTML = finalHtml;
    if (item) { item.adminMedicoBodyHtml = finalHtml; item.adminMedicoBody = finalPlain; }
  } else if (item) {
    const list = zone === 'mission' ? item.missionEntries : (zone === 'admin' ? item.adminEntries : item.medicalEntries);
    const entry = list?.find(e => e.fileName === fileName);
    if (entry) {
      if (zone === 'medical') { entry.summary = finalPlain; entry.summaryHtml = finalHtml; }
      else { entry.text = finalPlain; entry.textHtml = finalHtml; }
      if (zone === 'admin' || zone === 'medical') {
        const rawDate = (document.getElementById('fs-piece-date-input')?.value || '').trim();
        const m = rawDate.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
        entry.dateStr = !rawDate ? 'Date à préciser' : (m ? `${m[1].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[3]}` : rawDate);
        if (zone === 'medical') entry.ts = entry.dateStr !== 'Date à préciser' ? parseFrenchDateToTimestamp(entry.dateStr) : Number.MAX_SAFE_INTEGER;
      }
    }
    if (zone === 'admin') renderZoneEntriesPreview('admin');
    else if (zone === 'medical') await window.generateOptionAChronology();
  }

  state.fullscreenTarget = null;
  document.getElementById('piece-fullscreen-modal').classList.add('hidden');
  if (item) await persistCaseToCloud(item);
  showToast('Modifications enregistrées');
};

window.cancelPieceFullscreen = () => {
  stopFullscreenDictation();
  if (state.fullscreenTarget) {
    const { zone, initialText, initialHtml } = state.fullscreenTarget;
    const item = getCurrentCase();
    if (zone === 'report') {
      document.getElementById('report-body').innerHTML = initialHtml;
      if (item) { item.reportBodyHtml = initialHtml; item.reportBody = initialText; }
    } else if (zone === 'adminMedico') {
      const editor = document.getElementById('admin-medico-editor');
      if (editor) editor.innerHTML = initialHtml;
      if (item) { item.adminMedicoBodyHtml = initialHtml; item.adminMedicoBody = initialText; }
    }
  }
  state.fullscreenTarget = null;
  document.getElementById('piece-fullscreen-modal').classList.add('hidden');
  showToast('Modifications annulées');
};

window.closePieceFullscreen = window.cancelPieceFullscreen;

window.updateWordFont = () => {
  const fontVal = document.getElementById('word-font-select').value;
  const fsSelect = document.getElementById('fs-font-select');
  if (fsSelect && fsSelect.value !== fontVal) fsSelect.value = fontVal;
  [document.getElementById('report-body'), document.getElementById('fs-piece-rich')].forEach(el => {
    if (!el) return;
    el.classList.remove('word-preview-sans', 'word-preview-serif', 'word-preview-georgia');
    el.classList.add(fontVal);
  });
};

function buildWordExportHtml(rawHtml, fontFamily) {
  const container = document.createElement('div');
  container.innerHTML = rawHtml || '';
  container.querySelectorAll('table').forEach(tbl => { tbl.setAttribute('border', '1'); tbl.style.cssText = `border-collapse:collapse;width:100%;font-family:${fontFamily};font-size:11pt;`; });
  container.querySelectorAll('td, th').forEach(cell => { cell.style.cssText = `border:1px solid #000000;padding:5px 8px;vertical-align:top;font-family:${fontFamily};font-size:11pt;`; });
  return container.innerHTML;
}

window.copyFormattedForWord = async () => {
  const rawHtml = document.getElementById('report-body')?.innerHTML || '';
  const plainText = extractPlainTextFromHtml(rawHtml);
  const fontMap = { 'word-preview-sans': 'Calibri, sans-serif', 'word-preview-serif': '"Times New Roman", serif', 'word-preview-georgia': 'Georgia, serif' };
  const wordHtml = buildWordExportHtml(rawHtml, fontMap[document.getElementById('word-font-select').value] || 'Calibri, sans-serif');
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([wordHtml], { type: 'text/html' }), 'text/plain': new Blob([plainText], { type: 'text/plain' }) })]);
      showToast('Copié pour Word'); return;
    }
  } catch (e) {}
  await navigator.clipboard.writeText(plainText);
  showToast('Texte copié');
};

window.downloadDocFile = () => {
  const item = getCurrentCase();
  const title = item?.title || 'Expertise_Medicale';
  const rawHtml = document.getElementById('report-body')?.innerHTML || '';
  const fontMap = { 'word-preview-sans': 'Calibri, sans-serif', 'word-preview-serif': '"Times New Roman", serif', 'word-preview-georgia': 'Georgia, serif' };
  const fontFamily = fontMap[document.getElementById('word-font-select').value] || 'Calibri, sans-serif';
  const wordHtml = buildWordExportHtml(rawHtml, fontFamily);
  const htmlContent = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word'><head><meta charset="utf-8"><style>body{font-family:${fontFamily};font-size:11pt;}table{border-collapse:collapse;width:100%;}td,th{border:1px solid #000000;padding:5px 8px;vertical-align:top;}</style></head><body>${wordHtml}</body></html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([htmlContent], { type: 'application/msword;charset=utf-8' }));
  a.download = `${title.replace(/[^a-zA-Z0-9_-]/g, '_')}.doc`;
  a.click();
  showToast('Fichier .doc téléchargé');
};
