import { getCurrentCase, showToast } from "./app.js";
import { persistCaseToCloud } from "./cloud-storage.js";
import { ensureZoneEntriesBackwardsCompat, renderZoneEntriesPreview, parseFrenchDateToTimestamp } from "./expertise-logic.js";
import { plainTextToHtml } from "./editor-word.js";

export function initDropZones() {
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  [['mission-drop-zone', 'mission'], ['admin-drop-zone', 'admin'], ['medical-drop-zone', 'medical']].forEach(([zoneId, zoneName]) => {
    const dropZone = document.getElementById(zoneId);
    if (!dropZone) return;
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drop-zone-active'); });
    dropZone.addEventListener('dragleave', (e) => { if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove('drop-zone-active'); });
    dropZone.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropZone.classList.remove('drop-zone-active');
      if (e.dataTransfer?.files?.length) await processDroppedFiles(Array.from(e.dataTransfer.files), zoneName);
    });
  });
}

async function runOcrOnPdfPage(page, statusEl, pageNum, totalPages) {
  if (!window.Tesseract) throw new Error('OCR non chargé');
  if (statusEl) statusEl.textContent = `PDF scanné — OCR français (page ${pageNum}/${totalPages})...`;
  const viewport = page.getViewport({ scale: 1.8 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  const result = await window.Tesseract.recognize(canvas.toDataURL('image/png'), 'fra', {
    logger: (m) => {
      if (statusEl && m?.status === 'recognizing text' && typeof m.progress === 'number') {
        statusEl.textContent = `OCR page ${pageNum}/${totalPages} : ${Math.round(m.progress * 100)}%`;
      }
    }
  });
  return result?.data?.text?.trim() || '';
}

export async function extractTextFromPdfFile(file, statusEl) {
  if (!window.pdfjsLib) throw new Error('PDF.js non chargé');
  const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  let fullText = '';
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    let lastY = null, pageText = '';
    for (const item of textContent.items) {
      if (!item.str) continue;
      const y = item.transform ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) pageText += '\n';
      else if (pageText && !pageText.endsWith(' ') && !pageText.endsWith('\n')) pageText += ' ';
      pageText += item.str;
      lastY = y;
    }
    if (!pageText.trim()) pageText = await runOcrOnPdfPage(page, statusEl, pageNum, pdf.numPages);
    if (pageText.trim()) fullText += pageText.trim() + '\n\n';
  }
  return fullText.trim();
}

export function extractDocumentDate(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Date à préciser';
  const datePattern = '(\\d{2}\\/\\d{2}\\/\\d{4})';
  const birthContextRegex = new RegExp(`(?:n[ée]\\(e\\)?\\s+le|n[ée]e?\\s+le|naissance|ddn|date\\s+de\\s+naissance)\\s*:?\\s*${datePattern}`, 'i');
  const docDateRegex = new RegExp(`(?:fait\\s+(?:[àa]|au)\\s+[^\\d]{0,25}\\s+le|r[ée]dig[ée]\\s+le|[ée]dit[ée]\\s+le|compte[\\s-]rendu\\s+du|certificat\\s+du|ordonnance\\s+du|date\\s*:)\\s*${datePattern}`, 'i');
  const docMatch = clean.match(docDateRegex);
  if (docMatch?.[1]) return docMatch[1];
  const allDates = [...clean.matchAll(new RegExp(datePattern, 'g'))];
  for (const match of allDates) {
    const surroundingBefore = clean.slice(Math.max(0, (match.index || 0) - 35), match.index || 0);
    if (!birthContextRegex.test(surroundingBefore + match[1])) return match[1];
  }
  return allDates.length > 0 ? allDates[0][1] : 'Date à préciser';
}

function registerSingleZoneDocument(item, zone, fileName, extractedText) {
  const cleanText = String(extractedText || '').trim();
  const docTitle = fileName.replace(/\.(pdf|txt|md)$/i, '').trim() || 'Document';
  if (zone === 'mission') {
    item.missionEntries = (item.missionEntries || []).filter(e => e.fileName !== fileName);
    item.missionEntries.push({ fileName, title: docTitle, text: cleanText, textHtml: plainTextToHtml(cleanText) });
    item.missionDocTexts = item.missionDocTexts || {};
    item.missionDocTexts[fileName] = cleanText;
  } else if (zone === 'admin') {
    const dateStr = extractDocumentDate(cleanText);
    const fallbackText = cleanText || `Pièce administrative : ${fileName}`;
    item.adminEntries = (item.adminEntries || []).filter(e => e.fileName !== fileName);
    item.adminEntries.push({ fileName, dateStr, title: docTitle, text: fallbackText, textHtml: plainTextToHtml(fallbackText) });
  } else if (zone === 'medical') {
    const cleanSummary = cleanText.replace(/\s+/g, ' ').trim();
    if (!cleanSummary) return;
    const dateStr = extractDocumentDate(cleanSummary);
    item.medicalEntries = (item.medicalEntries || []).filter(e => e.fileName !== fileName);
    item.medicalEntries.push({
      fileName, dateStr,
      ts: dateStr !== 'Date à préciser' ? parseFrenchDateToTimestamp(dateStr) : Number.MAX_SAFE_INTEGER,
      title: docTitle, summary: cleanSummary, summaryHtml: plainTextToHtml(cleanSummary)
    });
  }
}

export async function processDroppedFiles(files, zone) {
  const item = getCurrentCase();
  if (!item || !files?.length) return;
  ensureZoneEntriesBackwardsCompat(item);

  const prop = zone === 'mission' ? 'missionFiles' : (zone === 'admin' ? 'adminFiles' : 'medicalFiles');
  item[prop] = [...(item[prop] || []), ...files.map(f => f.name)];
  const statusEl = document.getElementById('pdf-extract-status');
  let extractedCount = 0;

  for (const f of files) {
    const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
    const isText = f.type.startsWith('text/') || /\.(txt|md)$/i.test(f.name);
    if (isPdf) {
      if (statusEl) { statusEl.textContent = `Lecture du PDF « ${f.name} »...`; statusEl.classList.remove('hidden'); }
      try {
        const txt = await extractTextFromPdfFile(f, statusEl);
        if (txt.trim()) { extractedCount++; registerSingleZoneDocument(item, zone, f.name, txt); }
        else if (zone === 'admin') registerSingleZoneDocument(item, 'admin', f.name, `Pièce administrative : ${f.name}`);
      } catch (err) {
        if (zone === 'admin') registerSingleZoneDocument(item, 'admin', f.name, `Pièce administrative : ${f.name}`);
        showToast(`Erreur OCR/PDF : ${err.message || 'voir message'}`);
      }
    } else if (isText) {
      const txt = await f.text();
      if (txt.trim()) { extractedCount++; registerSingleZoneDocument(item, zone, f.name, txt); }
      else if (zone === 'admin') registerSingleZoneDocument(item, 'admin', f.name, `Pièce administrative : ${f.name}`);
    } else if (zone === 'admin') {
      registerSingleZoneDocument(item, 'admin', f.name, `Pièce administrative : ${f.name}`);
    }
  }

  if (zone === 'mission') {
    item.missionText = (item.missionEntries || []).map(e => e.text).filter(Boolean).join('\n\n');
    document.getElementById('mission-text').value = item.missionText;
    renderZoneEntriesPreview('mission');
    if (extractedCount > 0) {
      if (item.type === 'Tutelle') await window.extractIdentityFromMission();
      else if (item.type === 'Médico-administratif') await window.transferMissionQuestionsToAdminRect();
      else await window.extractQuestionsFromMission();
    }
  } else if (zone === 'admin') {
    item.adminText = (item.adminEntries || []).map(e => e.text).filter(Boolean).join('\n\n');
    document.getElementById('admin-text').value = item.adminText;
    renderZoneEntriesPreview('admin');
  } else if (zone === 'medical' && extractedCount > 0) {
    item.medicalRaw = (item.medicalEntries || []).map(e => e.summary).join('\n\n');
    document.getElementById('medical-raw-input').value = item.medicalRaw;
    await window.generateOptionAChronology();
  }

  if (extractedCount > 0 && statusEl) { statusEl.textContent = `✓ Texte extrait (${extractedCount} fichier(s))`; statusEl.classList.remove('hidden'); }
  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  await persistCaseToCloud(item);
  refreshOpenCaseFromState();
  showToast(`${files.length} fichier(s) ajouté(s)`);
}

window.handleFileDrop = async (event, zone) => {
  if (!event.target.files?.length) return;
  await processDroppedFiles(Array.from(event.target.files), zone);
  event.target.value = '';
};
