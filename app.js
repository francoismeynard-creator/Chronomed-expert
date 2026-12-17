import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

const firebaseConfig = {
  apiKey: "AIzaSyB-pTRPVxT1xtSPeWNDmY3rEtApjfdmAKM",
  authDomain: "chronomed-expert.firebaseapp.com",
  projectId: "chronomed-expert",
  storageBucket: "chronomed-expert.firebasestorage.app",
  messagingSenderId: "87976084696",
  appId: "1:87976084696:web:06a71f78129582c09243ad",
  measurementId: "G-G2807Z1TNQ"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const TEMPLATES_DOC_ID = 'config_default_templates_v17';
const LOCAL_FALLBACK_KEY = 'chronomed_expert_local_cache_v17';
const LOCAL_TEMPLATES_KEY = 'chronomed_expert_template_items_v17';

const DEFAULT_TEMPLATE_ITEMS = [
  {
    id: 'tpl-default-judiciaire',
    title: 'Trame principale — Expertise Judiciaire',
    expertiseType: 'Judiciaire',
    role: 'primary',
    content: `RAPPORT D'EXPERTISE MÉDICALE JUDICIAIRE

I. PIÈCES ADMINISTRATIVES ET CONVOCATIONS

II. RAPPEL CHRONOLOGIQUE DES PIÈCES MÉDICALES

III. ANAMNÈSE, DOLÉANCES ET EXAMEN CLINIQUE

IV. QUESTIONS DE LA MISSION ET RÉPONSES DE L'EXPERT

V. CONCLUSIONS
`
  },
  {
    id: 'tpl-default-judiciaire-clinique',
    title: 'Trame Examen Clinique — Expertise Judiciaire',
    expertiseType: 'Judiciaire',
    role: 'snippet',
    content: `EXAMEN CLINIQUE
- Poids / Taille / Latéralité :
- État général et attitude spontanée :
- Examen du rachis :
- Examen des membres supérieurs :
- Examen des membres inférieurs :
- Examen neurologique et sensoriel :
- Retentissement fonctionnel constaté :
`
  },
  {
    id: 'tpl-default-assurance',
    title: 'Trame principale — Expertise d’Assurance',
    expertiseType: 'Assurance',
    role: 'primary',
    content: `RAPPORT D'EXPERTISE MÉDICALE (ASSURANCE)

I. ÉLÉMENTS ADMINISTRATIFS

II. CHRONOLOGIE MÉDICALE

III. EXAMEN CLINIQUE

IV. QUESTIONS DE LA MISSION ET RÉPONSES

V. CONCLUSIONS
`
  },
  {
    id: 'tpl-default-medico',
    title: 'Trame principale — Médico-administratif & Sociétés',
    expertiseType: 'Médico-administratif',
    role: 'primary',
    content: `RAPPORT D'EXPERTISE MÉDICO-ADMINISTRATIVE / SOCIÉTÉ

I. ÉLÉMENTS ADMINISTRATIFS ET PROFESSIONNELS

II. HISTORIQUE MÉDICAL CHRONOLOGIQUE

III. EXAMEN CLINIQUE

IV. DISCUSSION ET AVIS MÉDICO-ADMINISTRATIFS

V. CONCLUSIONS MÉDICALES

VI. CONCLUSIONS ADMINISTRATIVES
`
  },
  {
    id: 'tpl-default-medico-clinique',
    title: 'Trame Examen Clinique — Médico-administratif',
    expertiseType: 'Médico-administratif',
    role: 'snippet',
    content: `EXAMEN CLINIQUE
- Poids / Taille / Latéralité :
- État général et attitude spontanée :
- Examen clinique ciblé :
- Retentissement fonctionnel et professionnel constaté :
`
  },
  {
    id: 'tpl-default-tutelle',
    title: 'Trame par défaut — Tutelles & Curatelles',
    expertiseType: 'Tutelle',
    role: 'primary',
    content: `CERTIFICAT MÉDICAL CIRCONSTANCIÉ (ARTICLE 431 DU CODE CIVIL)

IDENTITÉ DE LA PERSONNE À PROTÉGER :

I. CONDITIONS D'EXAMEN ET PIÈCES CONSULTÉES

II. ANTÉCÉDENTS ET CHRONOLOGIE MÉDICALE

III. DESCRIPTION CLINIQUE ET ALTÉRATION DES FACULTÉS
- Facultés mentales :
- Facultés corporelles empêchant l'expression de la volonté :

IV. CONSÉQUENCES SUR LA NÉCESSITÉ D'UNE ASSISTANCE OU D'UNE REPRÉSENTATION
- Actes de la vie civile et gestion patrimoniale :
- Protection de la personne :
- Audition par le juge des tutelles (compatible / incompatible) :
- Droit de vote :

V. CONCLUSIONS
`
  }
];

let state = {
  cases: [],
  currentCaseId: null,
  activeTypeFilter: null,
  user: null,
  unsubscribeCases: null,
  templateItems: JSON.parse(JSON.stringify(DEFAULT_TEMPLATE_ITEMS)),
  templateFilter: 'ALL',
  fullscreenTarget: null
};

let saveDebounceTimer = null;
let speechRecognitionInstance = null;
let isDictatingFullscreen = false;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function plainTextToHtml(text) {
  const raw = String(text || '');
  if (!raw) return '';
  return raw
    .split(/\r?\n/)
    .map(line => line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`)
    .join('');
}

function getRichHtmlFromPlainOrHtml(plainText, htmlText) {
  if (typeof htmlText === 'string' && htmlText.trim() !== '') {
    return htmlText;
  }
  return plainTextToHtml(plainText || '');
}

function extractPlainTextFromHtml(html) {
  const div = document.createElement('div');
  div.innerHTML = String(html || '');
  return (div.innerText || div.textContent || '').replace(/\u00a0/g, ' ').trim();
}

function textOrHtmlToReportHtml(textVal, htmlVal) {
  if (typeof htmlVal === 'string' && htmlVal.trim() !== '') {
    return sanitizeWordHtml(htmlVal);
  }
  return plainTextToHtml(textVal || '');
}

function normalizeManualDateInput(rawVal) {
  const cleaned = String(rawVal || '').trim();
  if (!cleaned || /^date\s+[àa]\s+pr[ée]ciser$/i.test(cleaned)) {
    return 'Date à préciser';
  }
  const m = cleaned.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    return `${dd}/${mm}/${m[3]}`;
  }
  return cleaned;
}

function sanitizeWordHtml(rawHtml) {
  let htmlStr = String(rawHtml || '');

  htmlStr = htmlStr
    .replace(/<w:tbl\b[^>]*>/gi, '<table>')
    .replace(/<\/w:tbl>/gi, '</table>')
    .replace(/<w:tr\b[^>]*>/gi, '<tr>')
    .replace(/<\/w:tr>/gi, '</tr>')
    .replace(/<w:tc\b[^>]*>/gi, '<td>')
    .replace(/<\/w:tc>/gi, '</td>');

  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlStr, 'text/html');

  doc.querySelectorAll('script, style, meta, link, xml, title, head').forEach(el => el.remove());
  doc.querySelectorAll('o\\:p, w\\:p, w\\:r, w\\:t').forEach(el => {
    el.replaceWith(...el.childNodes);
  });

  const allowedTags = new Set([
    'P', 'DIV', 'BR', 'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'SUB', 'SUP',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'UL', 'OL', 'LI',
    'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'COLGROUP', 'COL'
  ]);

  function cleanNode(node) {
    if (node.nodeType === Node.COMMENT_NODE) {
      node.remove();
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const tag = node.tagName.toUpperCase();
    Array.from(node.childNodes).forEach(child => cleanNode(child));

    if (!allowedTags.has(tag)) {
      const frag = document.createDocumentFragment();
      while (node.firstChild) {
        frag.appendChild(node.firstChild);
      }
      node.replaceWith(frag);
      return;
    }

    const colspan = node.getAttribute('colspan');
    const rowspan = node.getAttribute('rowspan');
    const align = node.getAttribute('align');

    Array.from(node.attributes).forEach(attr => node.removeAttribute(attr.name));

    if (colspan && (tag === 'TD' || tag === 'TH')) node.setAttribute('colspan', colspan);
    if (rowspan && (tag === 'TD' || tag === 'TH')) node.setAttribute('rowspan', rowspan);
    if (align && ['left', 'center', 'right', 'justify'].includes(align.toLowerCase())) {
      node.style.textAlign = align.toLowerCase();
    }

    if (tag === 'TABLE') {
      node.style.borderCollapse = 'collapse';
      node.style.width = '100%';
      node.style.margin = '8px 0';
      node.style.border = '1px solid #64748b';
    } else if (tag === 'TD' || tag === 'TH') {
      node.style.border = '1px solid #64748b';
      node.style.padding = '6px 8px';
      node.style.verticalAlign = 'top';
    }
  }

  Array.from(doc.body.childNodes).forEach(child => cleanNode(child));
  return doc.body.innerHTML;
}

function insertHtmlAtSelection(containerEl, htmlToInsert) {
  if (!containerEl || !htmlToInsert) return;
  containerEl.focus();
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    if (containerEl.contains(range.commonAncestorContainer)) {
      range.deleteContents();
      const temp = document.createElement('div');
      temp.innerHTML = htmlToInsert;
      const frag = document.createDocumentFragment();
      let lastNode = null;
      while (temp.firstChild) {
        lastNode = frag.appendChild(temp.firstChild);
      }
      range.insertNode(frag);
      if (lastNode) {
        const newRange = document.createRange();
        newRange.setStartAfter(lastNode);
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
      return;
    }
  }
  containerEl.insertAdjacentHTML('beforeend', htmlToInsert);
}

window.handleRichPaste = function(event, contextType, templateIndex) {
  const clipboard = event.clipboardData || window.clipboardData;
  if (!clipboard) return;
  const htmlData = clipboard.getData('text/html');
  if (htmlData && htmlData.trim()) {
    event.preventDefault();
    const cleaned = sanitizeWordHtml(htmlData);
    insertHtmlAtSelection(event.currentTarget, cleaned);
    if (contextType === 'template' && typeof templateIndex === 'number') {
      window.handleTemplateRichInput(templateIndex, event.currentTarget);
      showToast(cleaned.includes('<table') ? 'Tableau Word collé et modifiable' : 'Contenu Word collé');
    } else if (contextType === 'report') {
      window.handleReportBodyInput();
    } else if (contextType === 'fullscreen') {
      window.handleFullscreenRichInput();
    }
  }
};

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const fsModal = document.getElementById('piece-fullscreen-modal');
    if (fsModal && !fsModal.classList.contains('hidden')) {
      window.cancelPieceFullscreen();
    }
  }
});

window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

function initDropZone(zoneId, zoneName) {
  const dropZone = document.getElementById(zoneId);
  if (!dropZone) return;

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drop-zone-active');
  });

  dropZone.addEventListener('dragleave', (e) => {
    if (!dropZone.contains(e.relatedTarget)) {
      dropZone.classList.remove('drop-zone-active');
    }
  });

  dropZone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropZone.classList.remove('drop-zone-active');
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length > 0) {
      await processDroppedFiles(Array.from(files), zoneName);
    }
  });
}

initDropZone('mission-drop-zone', 'mission');
initDropZone('admin-drop-zone', 'admin');
initDropZone('medical-drop-zone', 'medical');

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
}

function updateFullscreenStats(text) {
  const statsEl = document.getElementById('fs-piece-stats');
  if (!statsEl) return;
  const len = (text || '').length;
  const words = (text || '').trim() ? (text || '').trim().split(/\s+/).length : 0;
  statsEl.textContent = `${words} mot${words > 1 ? 's' : ''} • ${len} car.`;
}

function stopFullscreenDictation() {
  isDictatingFullscreen = false;
  if (speechRecognitionInstance) {
    try {
      speechRecognitionInstance.onend = null;
      speechRecognitionInstance.stop();
    } catch (e) {}
    speechRecognitionInstance = null;
  }
  const btn = document.getElementById('fs-dictation-btn');
  const dot = document.getElementById('fs-dictation-dot');
  const label = document.getElementById('fs-dictation-label');
  if (btn) {
    btn.className = 'bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5';
  }
  if (dot) dot.className = 'w-2 h-2 rounded-full bg-blue-200';
  if (label) label.textContent = 'Dictée vocale';
}

function applyVoicePunctuation(rawSpoken) {
  let text = String(rawSpoken || '').trim();
  if (!text) return '';

  const replacements = [
    { pattern: /\bpoint\s+d['’]interrogation\b/gi, replacement: ' ? ' },
    { pattern: /\bpoint\s+d['’]exclamation\b/gi, replacement: ' ! ' },
    { pattern: /\bpoint[\s-]?virgule\b/gi, replacement: ' ; ' },
    { pattern: /\bdeux[\s-]?points\b/gi, replacement: ' : ' },
    { pattern: /\bnouveau\s+paragraphe\b/gi, replacement: '\n\n' },
    { pattern: /\b[àa]\s+la\s+ligne\b/gi, replacement: '\n' },
    { pattern: /\bouvrir\s+(?:les\s+)?guillemets?\b/gi, replacement: ' « ' },
    { pattern: /\bfermer\s+(?:les\s+)?guillemets?\b/gi, replacement: ' » ' },
    { pattern: /\bouvrir\s+(?:la\s+)?parenth[èe]se\b/gi, replacement: ' (' },
    { pattern: /\bfermer\s+(?:la\s+)?parenth[èe]se\b/gi, replacement: ') ' },
    { pattern: /\bvirgule\b/gi, replacement: ', ' },
    { pattern: /\bpoint\b/gi, replacement: '. ' }
  ];

  for (const { pattern, replacement } of replacements) {
    text = text.replace(pattern, replacement);
  }

  return text
    .replace(/[ \t]+([.,;:?!»)\n])/g, '$1')
    .replace(/([«(])[ \t]+/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function appendDictatedTextToFullscreen(spokenText) {
  const formatted = applyVoicePunctuation(spokenText);
  if (!formatted) return;

  const fsRich = document.getElementById('fs-piece-rich');
  if (fsRich && !fsRich.classList.contains('hidden')) {
    const currentPlain = extractPlainTextFromHtml(fsRich.innerHTML);
    const startsWithPunct = /^[.,;:?!»)\n]/.test(formatted);
    const separator = currentPlain && !/[\s\n]$/.test(currentPlain) && !startsWithPunct ? ' ' : '';
    const htmlChunk = `${separator}${escapeHtml(formatted).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}`;
    insertHtmlAtSelection(fsRich, htmlChunk);
    window.handleFullscreenRichInput();
    return;
  }

  const fsTextarea = document.getElementById('fs-piece-textarea');
  if (fsTextarea) {
    const start = fsTextarea.selectionStart ?? fsTextarea.value.length;
    const end = fsTextarea.selectionEnd ?? fsTextarea.value.length;
    const before = fsTextarea.value.slice(0, start);
    const after = fsTextarea.value.slice(end);
    const startsWithPunct = /^[.,;:?!»)\n]/.test(formatted);
    const sep = before && !/[\s\n]$/.test(before) && !startsWithPunct ? ' ' : '';
    const inserted = `${sep}${formatted}`;
    fsTextarea.value = before + inserted + after;
    const nextPos = start + inserted.length;
    fsTextarea.selectionStart = fsTextarea.selectionEnd = nextPos;
    window.handleFullscreenPieceInput(fsTextarea.value);
  }
}

window.applyFullscreenFormat = function(command) {
  const fsRich = document.getElementById('fs-piece-rich');
  if (!fsRich || fsRich.classList.contains('hidden')) return;
  fsRich.focus();
  document.execCommand(command, false, null);
  window.handleFullscreenRichInput();
};

window.syncFullscreenFont = function(fontClass) {
  const wordSelect = document.getElementById('word-font-select');
  const fsSelect = document.getElementById('fs-font-select');
  if (wordSelect && wordSelect.value !== fontClass) wordSelect.value = fontClass;
  if (fsSelect && fsSelect.value !== fontClass) fsSelect.value = fontClass;
  window.updateWordFont();
};

window.toggleFullscreenDictation = function() {
  if (isDictatingFullscreen) {
    stopFullscreenDictation();
    showToast('Dictée vocale arrêtée');
    return;
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    return showToast('Dictée vocale non supportée sur ce navigateur (utilisez Chrome / Edge / Safari récent)');
  }

  const recognition = new SpeechRec();
  recognition.lang = 'fr-FR';
  recognition.continuous = true;
  recognition.interimResults = false;

  recognition.onstart = () => {
    isDictatingFullscreen = true;
    const btn = document.getElementById('fs-dictation-btn');
    const dot = document.getElementById('fs-dictation-dot');
    const label = document.getElementById('fs-dictation-label');
    if (btn) {
      btn.className = 'bg-red-600 hover:bg-red-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5';
    }
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-white animate-ping';
    if (label) label.textContent = 'Écoute en cours... (Stop)';
  };

  recognition.onresult = (event) => {
    let finalChunk = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) {
        finalChunk += event.results[i][0].transcript + ' ';
      }
    }
    if (finalChunk.trim()) {
      appendDictatedTextToFullscreen(finalChunk.trim());
    }
  };

  recognition.onerror = (event) => {
    console.error('Erreur dictée vocale:', event.error);
    stopFullscreenDictation();
    if (event.error === 'not-allowed') {
      showToast('Accès au microphone refusé dans le navigateur');
    } else {
      showToast(`Dictée interrompue (${event.error || 'erreur'})`);
    }
  };

  recognition.onend = () => {
    if (isDictatingFullscreen) {
      try {
        recognition.start();
      } catch (e) {
        stopFullscreenDictation();
      }
    }
  };

  speechRecognitionInstance = recognition;
  try {
    recognition.start();
    showToast('Dictée vocale activée (français + ponctuation)');
  } catch (e) {
    stopFullscreenDictation();
    showToast('Impossible de démarrer le microphone');
  }
};

function applyPieceTextToStateAndUi(zone, fileName, textValue, htmlValue) {
  if (zone === 'report') {
    const reportEl = document.getElementById('report-body');
    const item = getCurrentCase();
    const finalHtml = typeof htmlValue === 'string' ? htmlValue : plainTextToHtml(textValue);
    const finalPlain = typeof textValue === 'string' ? textValue : extractPlainTextFromHtml(finalHtml);
    if (reportEl) reportEl.innerHTML = finalHtml;
    if (item) {
      item.reportBodyHtml = finalHtml;
      item.reportBody = finalPlain;
      item.updatedAt = new Date().toLocaleDateString('fr-FR');
      item.updatedAtTimestamp = Date.now();
    }
    return;
  }

  const item = getCurrentCase();
  if (!item) return;

  if (zone === 'mission' || zone === 'admin') {
    window.updateZoneEntryText(zone, fileName, textValue);
    const list = zone === 'mission' ? item.missionEntries : item.adminEntries;
    const entry = Array.isArray(list) ? list.find(e => e.fileName === fileName) : null;
    if (entry) {
      entry.textHtml = typeof htmlValue === 'string' && htmlValue.trim()
        ? sanitizeWordHtml(htmlValue)
        : plainTextToHtml(textValue);
    }
    const containerId = zone === 'mission' ? 'mission-entries-preview' : 'admin-entries-preview';
    const container = document.getElementById(containerId);
    if (container) {
      container.querySelectorAll('[data-zone-file]').forEach(el => {
        if (el.getAttribute('data-zone-file') === fileName) {
          el.value = textValue;
        }
      });
    }
  } else if (zone === 'medical') {
    window.updateMedicalEntrySummary(fileName, textValue);
    const entry = Array.isArray(item.medicalEntries)
      ? item.medicalEntries.find(e => e.fileName === fileName)
      : null;
    if (entry) {
      entry.summaryHtml = typeof htmlValue === 'string' && htmlValue.trim()
        ? sanitizeWordHtml(htmlValue)
        : plainTextToHtml(textValue);
    }
    const container = document.getElementById('option-a-preview');
    if (container) {
      container.querySelectorAll('[data-medical-file]').forEach(el => {
        if (el.getAttribute('data-medical-file') === fileName) {
          el.value = textValue;
        }
      });
    }
  }
}

window.openReportFullscreen = function() {
  const item = getCurrentCase();
  if (!item) return;
  stopFullscreenDictation();
  const reportEl = document.getElementById('report-body');
  const currentHtml = reportEl ? reportEl.innerHTML : getRichHtmlFromPlainOrHtml(item.reportBody, item.reportBodyHtml);
  const currentPlain = extractPlainTextFromHtml(currentHtml);

  clearTimeout(saveDebounceTimer);
  state.fullscreenTarget = {
    zone: 'report',
    fileName: '__report_body__',
    initialText: currentPlain,
    initialHtml: currentHtml
  };

  const badgeEl = document.getElementById('fs-piece-badge');
  badgeEl.textContent = '04 • Corps du rapport';
  badgeEl.className = 'inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-purple-600 text-white mb-1';
  document.getElementById('fs-piece-title').textContent = `Corps de l'expertise — ${item.title || 'Dossier'}`;

  const dateBar = document.getElementById('fs-piece-date-bar');
  if (dateBar) dateBar.classList.add('hidden');

  const wordFont = document.getElementById('word-font-select')?.value || 'word-preview-sans';
  const fsSelect = document.getElementById('fs-font-select');
  if (fsSelect) fsSelect.value = wordFont;

  const fsTextarea = document.getElementById('fs-piece-textarea');
  const fsRich = document.getElementById('fs-piece-rich');
  fsTextarea.classList.add('hidden');
  fsRich.classList.remove('hidden');
  fsRich.classList.remove('word-preview-sans', 'word-preview-serif', 'word-preview-georgia');
  fsRich.classList.add(wordFont);
  fsRich.innerHTML = currentHtml;
  updateFullscreenStats(currentPlain);

  document.getElementById('piece-fullscreen-modal').classList.remove('hidden');
  setTimeout(() => fsRich.focus(), 30);
};

window.openPieceFullscreen = function(zone, fileName) {
  const item = getCurrentCase();
  if (!item) return;
  stopFullscreenDictation();
  ensureZoneEntriesBackwardsCompat(item);

  let entry = null;
  let badgeLabel = '';
  let badgeClass = '';
  let headerTitle = '';
  let currentText = '';
  let currentHtml = '';

  if (zone === 'mission') {
    const idx = (item.missionEntries || []).findIndex(e => e.fileName === fileName);
    entry = idx >= 0 ? item.missionEntries[idx] : null;
    if (!entry) return;
    badgeLabel = '01 • La Mission';
    badgeClass = 'inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-blue-600 text-white mb-1';
    headerTitle = `Pièce mission n° ${idx + 1} – ${entry.title || entry.fileName}`;
    currentText = entry.text || '';
    currentHtml = textOrHtmlToReportHtml(currentText, entry.textHtml);
  } else if (zone === 'admin') {
    const idx = (item.adminEntries || []).findIndex(e => e.fileName === fileName);
    entry = idx >= 0 ? item.adminEntries[idx] : null;
    if (!entry) return;
    badgeLabel = '02 • Document Administratif';
    badgeClass = 'inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-600 text-white mb-1';
    headerTitle = `Pièce admin n° ${idx + 1}${entry.dateStr ? ' – ' + entry.dateStr : ''} – ${entry.title || entry.fileName}`;
    currentText = entry.text || '';
    currentHtml = textOrHtmlToReportHtml(currentText, entry.textHtml);
  } else if (zone === 'medical') {
    const sorted = [...(item.medicalEntries || [])].sort((a, b) => (a.ts || Number.MAX_SAFE_INTEGER) - (b.ts || Number.MAX_SAFE_INTEGER));
    const idx = sorted.findIndex(e => e.fileName === fileName);
    entry = idx >= 0 ? sorted[idx] : null;
    if (!entry) return;
    badgeLabel = '03 • Document Médical (Option A)';
    badgeClass = 'inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-600 text-white mb-1';
    headerTitle = `Pièce n° ${idx + 1} – ${entry.dateStr || 'Date à préciser'} – ${entry.title || entry.fileName}`;
    currentText = entry.summary || '';
    currentHtml = textOrHtmlToReportHtml(currentText, entry.summaryHtml);
  }

  clearTimeout(saveDebounceTimer);
  state.fullscreenTarget = {
    zone,
    fileName,
    initialText: currentText,
    initialHtml: currentHtml,
    initialDateStr: entry ? (entry.dateStr || '') : ''
  };

  const badgeEl = document.getElementById('fs-piece-badge');
  badgeEl.textContent = badgeLabel;
  badgeEl.className = badgeClass;
  document.getElementById('fs-piece-title').textContent = headerTitle;

  const dateBar = document.getElementById('fs-piece-date-bar');
  const dateInput = document.getElementById('fs-piece-date-input');
  if (dateBar && dateInput) {
    if (zone === 'admin' || zone === 'medical') {
      dateBar.classList.remove('hidden');
      dateInput.value = entry.dateStr || '';
    } else {
      dateBar.classList.add('hidden');
      dateInput.value = '';
    }
  }

  const wordFont = document.getElementById('word-font-select')?.value || 'word-preview-sans';
  const fsSelect = document.getElementById('fs-font-select');
  if (fsSelect) fsSelect.value = wordFont;

  const fsTextarea = document.getElementById('fs-piece-textarea');
  const fsRich = document.getElementById('fs-piece-rich');
  fsTextarea.classList.add('hidden');
  fsRich.classList.remove('hidden');
  fsRich.classList.remove('word-preview-sans', 'word-preview-serif', 'word-preview-georgia');
  fsRich.classList.add(wordFont);
  fsRich.innerHTML = currentHtml;
  updateFullscreenStats(currentText);

  document.getElementById('piece-fullscreen-modal').classList.remove('hidden');
  setTimeout(() => fsRich.focus(), 30);
};

window.handleFullscreenPieceInput = function(newText) {
  if (!state.fullscreenTarget) return;
  const { zone, fileName } = state.fullscreenTarget;
  updateFullscreenStats(newText);

  const item = getCurrentCase();
  if (!item) return;
  if (zone === 'mission' || zone === 'admin') {
    const entry = (zone === 'mission' ? item.missionEntries : item.adminEntries)?.find(e => e.fileName === fileName);
    if (entry) {
      entry.text = newText;
      entry.textHtml = plainTextToHtml(newText);
    }
  } else if (zone === 'medical') {
    const entry = item.medicalEntries?.find(e => e.fileName === fileName);
    if (entry) {
      entry.summary = newText;
      entry.summaryHtml = plainTextToHtml(newText);
    }
  }
};

window.handleFullscreenRichInput = function() {
  if (!state.fullscreenTarget) return;
  const { zone, fileName } = state.fullscreenTarget;
  const fsRich = document.getElementById('fs-piece-rich');
  const htmlVal = fsRich ? fsRich.innerHTML : '';
  const plainVal = extractPlainTextFromHtml(htmlVal);
  updateFullscreenStats(plainVal);

  const item = getCurrentCase();
  if (!item) return;
  if (zone === 'report') {
    item.reportBodyHtml = htmlVal;
    item.reportBody = plainVal;
  } else if (zone === 'mission' || zone === 'admin') {
    const entry = (zone === 'mission' ? item.missionEntries : item.adminEntries)?.find(e => e.fileName === fileName);
    if (entry) {
      entry.text = plainVal;
      entry.textHtml = htmlVal;
    }
  } else if (zone === 'medical') {
    const entry = item.medicalEntries?.find(e => e.fileName === fileName);
    if (entry) {
      entry.summary = plainVal;
      entry.summaryHtml = htmlVal;
    }
  }
};

window.clearFullscreenPieceText = function() {
  if (state.fullscreenTarget && state.fullscreenTarget.zone === 'report') {
    const fsRich = document.getElementById('fs-piece-rich');
    fsRich.innerHTML = '';
    window.handleFullscreenRichInput();
    fsRich.focus();
    return;
  }
  const fsRich = document.getElementById('fs-piece-rich');
  if (fsRich && !fsRich.classList.contains('hidden')) {
    fsRich.innerHTML = '';
    window.handleFullscreenRichInput();
    fsRich.focus();
    return;
  }
  const fsTextarea = document.getElementById('fs-piece-textarea');
  if (!fsTextarea) return;
  fsTextarea.value = '';
  window.handleFullscreenPieceInput('');
  fsTextarea.focus();
};

window.confirmPieceFullscreen = async function() {
  stopFullscreenDictation();
  if (!state.fullscreenTarget) return;
  const { zone, fileName } = state.fullscreenTarget;
  const item = getCurrentCase();

  if (zone === 'report') {
    const finalHtml = document.getElementById('fs-piece-rich').innerHTML;
    const finalPlain = extractPlainTextFromHtml(finalHtml);
    applyPieceTextToStateAndUi('report', fileName, finalPlain, finalHtml);
  } else {
    const fsRich = document.getElementById('fs-piece-rich');
    const finalHtml = sanitizeWordHtml(fsRich ? fsRich.innerHTML : '');
    const finalText = extractPlainTextFromHtml(finalHtml);
    applyPieceTextToStateAndUi(zone, fileName, finalText, finalHtml);

    if (item && (zone === 'admin' || zone === 'medical')) {
      const dateInput = document.getElementById('fs-piece-date-input');
      const normalizedDate = normalizeManualDateInput(dateInput ? dateInput.value : '');
      const list = zone === 'admin' ? item.adminEntries : item.medicalEntries;
      const targetEntry = Array.isArray(list) ? list.find(e => e.fileName === fileName) : null;

      if (targetEntry) {
        targetEntry.dateStr = normalizedDate;
        targetEntry.dateManual = true;
        if (zone === 'medical') {
          targetEntry.ts = normalizedDate !== 'Date à préciser'
            ? parseFrenchDateToTimestamp(normalizedDate)
            : Number.MAX_SAFE_INTEGER;
        }
      }

      if (zone === 'admin') {
        renderZoneEntriesPreview('admin');
      } else if (zone === 'medical') {
        await window.generateOptionAChronology();
      }
    }
  }

  state.fullscreenTarget = null;
  document.getElementById('piece-fullscreen-modal').classList.add('hidden');
  if (item) {
    clearTimeout(saveDebounceTimer);
    await persistCaseToCloud(item);
  }
  showToast('Modifications et mise en page enregistrées');
};

window.cancelPieceFullscreen = function() {
  stopFullscreenDictation();
  if (!state.fullscreenTarget) {
    document.getElementById('piece-fullscreen-modal').classList.add('hidden');
    return;
  }
  const { zone, fileName, initialText, initialHtml } = state.fullscreenTarget;
  clearTimeout(saveDebounceTimer);
  applyPieceTextToStateAndUi(zone, fileName, initialText, initialHtml);
  clearTimeout(saveDebounceTimer);
  state.fullscreenTarget = null;
  document.getElementById('piece-fullscreen-modal').classList.add('hidden');
  showToast('Modifications annulées');
};

window.closePieceFullscreen = window.cancelPieceFullscreen;

function loadLocalCache() {
  try {
    const raw = localStorage.getItem(LOCAL_FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.cases)) state.cases = parsed.cases;
    }
    const rawTpl = localStorage.getItem(LOCAL_TEMPLATES_KEY);
    if (rawTpl) {
      const parsedTpl = JSON.parse(rawTpl);
      if (Array.isArray(parsedTpl.templateItems) && parsedTpl.templateItems.length > 0) {
        state.templateItems = parsedTpl.templateItems;
      }
    }
  } catch (e) {}
}

function saveLocalCache() {
  try {
    localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify({ cases: state.cases }));
    localStorage.setItem(LOCAL_TEMPLATES_KEY, JSON.stringify({ templateItems: state.templateItems }));
  } catch (e) {}
}

async function persistCaseToCloud(caseObj) {
  saveLocalCache();
  const ind = document.getElementById('save-indicator');
  if (state.user) {
    if (ind) {
      ind.textContent = 'Enregistrement Cloud...';
      ind.className = 'text-amber-600 font-medium';
    }
    try {
      await setDoc(doc(db, 'shared_cases', caseObj.id), {
        ...caseObj,
        lastEditedBy: state.user.email || 'Utilisateur',
        updatedAtTimestamp: Date.now()
      });
      if (ind) {
        ind.textContent = '✓ Synchronisé Cloud';
        ind.className = 'text-emerald-600 font-medium';
      }
    } catch (err) {
      console.error(err);
      if (ind) {
        ind.textContent = '⚠ Erreur synchro (vérifiez les règles Firestore)';
        ind.className = 'text-red-600 font-medium';
      }
    }
  } else if (ind) {
    ind.textContent = 'Enregistré en local (connectez-vous pour le Cloud)';
    ind.className = 'text-amber-600 font-medium';
  }
}

window.saveAllTemplatesToCloud = async function() {
  saveLocalCache();
  updateHomeTemplatesBadge();
  refreshSnippetDropdown();

  if (state.user) {
    try {
      await setDoc(doc(db, 'shared_cases', TEMPLATES_DOC_ID), {
        isConfigDoc: true,
        templateItems: state.templateItems,
        updatedAtTimestamp: Date.now(),
        lastEditedBy: state.user.email || 'Utilisateur'
      });
      showToast('Trames et documents synchronisés sur le Cloud');
    } catch (err) {
      console.error(err);
      showToast('Enregistré en local (erreur Cloud)');
    }
  } else {
    showToast('Trames enregistrées en local (connectez-vous pour synchroniser)');
  }
};

onAuthStateChanged(auth, (user) => {
  state.user = user;
  const statusBtn = document.getElementById('cloud-status-btn');
  const statusDot = document.getElementById('cloud-dot');
  const statusText = document.getElementById('cloud-status-text');
  const banner = document.getElementById('auth-banner');
  const loggedPanel = document.getElementById('logged-in-panel');
  const authForm = document.getElementById('auth-form');

  if (state.unsubscribeCases) {
    state.unsubscribeCases();
    state.unsubscribeCases = null;
  }

  if (user) {
    statusBtn.className = 'flex items-center gap-1.5 bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-700/60 px-2.5 py-1 rounded-lg text-xs font-medium transition';
    statusDot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
    statusText.textContent = `Connecté : ${user.email}`;
    banner.classList.add('hidden');
    loggedPanel.classList.remove('hidden');
    authForm.classList.add('hidden');
    document.getElementById('user-email-display').textContent = `Compte actif : ${user.email}`;

    state.unsubscribeCases = onSnapshot(collection(db, 'shared_cases'), (snapshot) => {
      const remoteCases = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (docSnap.id === TEMPLATES_DOC_ID || docSnap.id.startsWith('config_default_templates_') || data.isConfigDoc) {
          if (Array.isArray(data.templateItems) && data.templateItems.length > 0) {
            state.templateItems = data.templateItems;
            saveLocalCache();
            updateHomeTemplatesBadge();
            if (!document.getElementById('view-templates').classList.contains('hidden')) {
              renderTemplatesLibrary();
            }
            refreshSnippetDropdown();
          }
        } else {
          remoteCases.push(data);
        }
      });
      remoteCases.sort((a, b) => (b.updatedAtTimestamp || 0) - (a.updatedAtTimestamp || 0));
      state.cases = remoteCases;
      saveLocalCache();
      renderHome();
      if (state.activeTypeFilter && !document.getElementById('view-type-cases').classList.contains('hidden')) {
        renderTypeCases(state.activeTypeFilter);
      }
      if (state.currentCaseId) {
        refreshOpenCaseFromState();
      }
    }, (err) => {
      console.error(err);
      showToast('Erreur de lecture Firestore : vérifiez les règles shared_cases');
    });
  } else {
    statusBtn.className = 'flex items-center gap-1.5 bg-amber-950/80 hover:bg-amber-900 text-amber-200 border border-amber-700/60 px-2.5 py-1 rounded-lg text-xs font-medium transition';
    statusDot.className = 'w-2 h-2 rounded-full bg-amber-400';
    statusText.textContent = 'Se connecter au Cloud';
    banner.classList.remove('hidden');
    loggedPanel.classList.add('hidden');
    authForm.classList.remove('hidden');
    loadLocalCache();
    updateHomeTemplatesBadge();
    refreshSnippetDropdown();
    renderHome();
  }
});

window.handleAuthSubmit = async function(e) {
  e.preventDefault();
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  const errEl = document.getElementById('auth-error');
  errEl.classList.add('hidden');

  try {
    if (window._authMode === 'register') {
      await createUserWithEmailAndPassword(auth, email, password);
      showToast('Compte créé et connecté au Cloud partagé');
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      showToast('Connecté au Cloud partagé');
    }
    window.closeAuthModal();
  } catch (err) {
    errEl.textContent = err.message || 'Erreur d’authentification';
    errEl.classList.remove('hidden');
  }
};

window.logoutFirebase = async function() {
  await signOut(auth);
  showToast('Déconnecté');
  window.closeAuthModal();
};

window.openAuthModal = function() {
  document.getElementById('auth-modal').classList.remove('hidden');
};

window.closeAuthModal = function() {
  document.getElementById('auth-modal').classList.add('hidden');
};

function hideAllMainViews() {
  document.getElementById('view-home').classList.add('hidden');
  document.getElementById('view-type-cases').classList.add('hidden');
  document.getElementById('view-workspace').classList.add('hidden');
  document.getElementById('view-templates').classList.add('hidden');
}

window.goHome = function() {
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

window.openCasesByType = function(type) {
  stopFullscreenDictation();
  state.currentCaseId = null;
  state.activeTypeFilter = type;
  hideAllMainViews();
  document.getElementById('view-type-cases').classList.remove('hidden');
  document.getElementById('btn-home').classList.remove('hidden');
  document.getElementById('btn-home').classList.add('inline-flex');

  document.getElementById('type-view-badge').textContent = type;
  document.getElementById('type-view-title').textContent = `Dossiers — ${type}`;
  document.getElementById('header-subtitle').textContent = `Liste des dossiers : ${type}`;

  const newBtn = document.getElementById('type-view-new-btn');
  newBtn.onclick = () => window.openNewCase(type);

  renderTypeCases(type);
};

function renderTypeCases(type) {
  const listEl = document.getElementById('type-cases-list');
  const matching = state.cases.filter(c => c.type === type);

  if (matching.length === 0) {
    listEl.innerHTML = `
      <div class="py-8 text-center">
        <p class="text-sm text-slate-600 mb-4">Aucun dossier enregistré dans la catégorie <strong>${escapeHtml(type)}</strong> pour le moment.</p>
        <button type="button" onclick="openNewCase('${escapeHtml(type)}')" class="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-semibold transition">
          + Créer le premier dossier (${escapeHtml(type)})
        </button>
      </div>
    `;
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

function updateHomeTemplatesBadge() {
  const badge = document.getElementById('templates-badge-count');
  if (badge) {
    badge.textContent = `(${state.templateItems.length})`;
  }
}

window.openTemplatesLibrary = function() {
  stopFullscreenDictation();
  state.currentCaseId = null;
  state.activeTypeFilter = null;
  hideAllMainViews();
  document.getElementById('view-templates').classList.remove('hidden');
  document.getElementById('btn-home').classList.remove('hidden');
  document.getElementById('btn-home').classList.add('inline-flex');
  document.getElementById('header-subtitle').textContent = 'Bibliothèque : Documents & Trames par défaut';
  renderTemplatesLibrary();
};

window.setTemplateFilter = function(filterVal) {
  state.templateFilter = filterVal;
  document.querySelectorAll('.tpl-filter-btn').forEach(btn => {
    btn.className = 'tpl-filter-btn bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-1 rounded-lg text-xs font-semibold transition';
  });
  const activeBtn = document.getElementById(`filter-btn-${filterVal}`);
  if (activeBtn) {
    activeBtn.className = 'tpl-filter-btn bg-slate-900 text-white px-3 py-1 rounded-lg text-xs font-semibold transition';
  }
  renderTemplatesLibrary();
};

function renderTemplatesLibrary() {
  const container = document.getElementById('template-items-container');
  if (!container) return;

  const filtered = state.templateItems
    .map((item, originalIndex) => ({ item, originalIndex }))
    .filter(({ item }) => state.templateFilter === 'ALL' || item.expertiseType === state.templateFilter || item.expertiseType === 'ALL');

  if (filtered.length === 0) {
    container.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">Aucune trame dans cette catégorie. Cliquez sur « + Ajouter une trame / document » en haut à droite pour en créer une.</div>`;
    return;
  }

  container.innerHTML = filtered.map(({ item, originalIndex }) => {
    const richHtml = getRichHtmlFromPlainOrHtml(item.content, item.contentHtml);
    return `
    <section class="bg-white rounded-2xl border-2 border-slate-200 p-5 shadow-sm">
      <div class="grid grid-cols-1 md:grid-cols-12 gap-3 mb-3 items-center">
        <div class="md:col-span-5">
          <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Nom de la trame / du document</label>
          <input type="text" value="${escapeHtml(item.title)}" oninput="updateTemplateItem(${originalIndex}, 'title', this.value)" placeholder="Ex. : Examen clinique — Judiciaire" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900" />
        </div>

        <div class="md:col-span-4">
          <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Type d'expertise où il sera utilisé</label>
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
            <option value="primary" ${item.role === 'primary' ? 'selected' : ''}>Trame principale (à l'ouverture)</option>
            <option value="snippet" ${item.role === 'snippet' ? 'selected' : ''}>Bloc / Document insérable (ex. examen clinique)</option>
          </select>
        </div>
      </div>

      <div
        contenteditable="true"
        data-placeholder="Collez ici votre document Word (.doc / .docx) avec ses tableaux ou rédigez votre trame..."
        oninput="handleTemplateRichInput(${originalIndex}, this)"
        onpaste="handleRichPaste(event, 'template', ${originalIndex})"
        class="rich-doc-editor w-full min-h-[180px] max-h-[420px] rounded-xl border border-slate-300 p-3.5 text-sm leading-relaxed word-preview-sans focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
      >${richHtml}</div>

      <div class="mt-2 flex items-center justify-between gap-2">
        <span class="text-[11px] text-slate-500">Astuce : copiez-collez directement depuis Word, les tableaux restent modifiables case par case.</span>
        <button type="button" onclick="deleteTemplateItem(${originalIndex})" class="text-xs font-semibold text-red-600 hover:text-red-800 px-2.5 py-1 rounded hover:bg-red-50 transition">
          Supprimer cette trame
        </button>
      </div>
    </section>
  `;
  }).join('');
}

window.addTemplateItem = function() {
  const defaultType = state.templateFilter !== 'ALL' ? state.templateFilter : 'Judiciaire';
  state.templateItems.unshift({
    id: 'tpl-' + Date.now(),
    title: 'Nouvelle trame / document',
    expertiseType: defaultType,
    role: 'snippet',
    content: '',
    contentHtml: ''
  });
  saveLocalCache();
  renderTemplatesLibrary();
  updateHomeTemplatesBadge();
};

window.updateTemplateItem = function(index, field, value) {
  if (!state.templateItems[index]) return;
  state.templateItems[index][field] = value;
  saveLocalCache();
};

window.handleTemplateRichInput = function(index, el) {
  if (!state.templateItems[index] || !el) return;
  state.templateItems[index].contentHtml = el.innerHTML;
  state.templateItems[index].content = extractPlainTextFromHtml(el.innerHTML);
  saveLocalCache();
};

window.deleteTemplateItem = function(index) {
  state.templateItems.splice(index, 1);
  saveLocalCache();
  renderTemplatesLibrary();
  updateHomeTemplatesBadge();
};

function refreshSnippetDropdown() {
  const sel = document.getElementById('quick-snippet-select');
  const item = getCurrentCase();
  if (!sel || !item) return;

  const matching = state.templateItems
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => t.expertiseType === item.type || t.expertiseType === 'ALL');

  sel.innerHTML = `<option value="">+ Insérer trame / doc (${item.type})...</option>` +
    matching.map(({ t, idx }) => {
      const tag = t.role === 'primary' ? '[Trame]' : '[Bloc]';
      return `<option value="${idx}">${tag} ${escapeHtml(t.title || 'Sans titre')}</option>`;
    }).join('');
}

function insertHtmlIntoReportUnderHeading(reportEl, headingRegex, htmlBlock, fallbackHeadingHtml) {
  const blocks = Array.from(reportEl.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6'));
  const targetHeading = blocks.find(el => {
    if (el.closest('table')) return false;
    return headingRegex.test((el.textContent || '').trim());
  });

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

window.insertQuickSnippet = async function(idxStr) {
  if (idxStr === '') return;
  const tpl = state.templateItems[Number(idxStr)];
  const item = getCurrentCase();
  if (!tpl || !item) return;
  const reportEl = document.getElementById('report-body');
  const tplHtml = getRichHtmlFromPlainOrHtml(tpl.content, tpl.contentHtml);

  if (/examen\s+clinique/i.test(tpl.title)) {
    insertHtmlIntoReportUnderHeading(
      reportEl,
      /^III\.\s*.*EXAMEN CLINIQUE/i,
      tplHtml,
      '<p><br></p>'
    );
  } else {
    reportEl.innerHTML += `<p><br></p>${tplHtml}`;
  }

  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast(`« ${tpl.title} » inséré dans l'expertise`);
};

function renderHome() {
  const types = ['Judiciaire', 'Assurance', 'Médico-administratif', 'Tutelle'];
  types.forEach(t => {
    const badge = document.getElementById(`count-badge-${t}`);
    if (badge) {
      const n = state.cases.filter(c => c.type === t).length;
      badge.textContent = `${n} dossier${n > 1 ? 's' : ''}`;
    }
  });

  const listEl = document.getElementById('cases-list');
  const countEl = document.getElementById('cases-count');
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

window.openNewCase = async function(type) {
  const primaryTpl = state.templateItems.find(t => t.expertiseType === type && t.role === 'primary')
    || state.templateItems.find(t => t.expertiseType === type);
  const defaultBody = primaryTpl ? primaryTpl.content : '';
  const defaultBodyHtml = primaryTpl ? getRichHtmlFromPlainOrHtml(primaryTpl.content, primaryTpl.contentHtml) : '';

  const newCase = {
    id: 'case-' + Date.now(),
    type,
    title: `Nouvelle expertise (${type})`,
    realizationDate: '',
    sendingDate: '',
    updatedAt: new Date().toLocaleDateString('fr-FR'),
    updatedAtTimestamp: Date.now(),
    missionFiles: [],
    missionEntries: [],
    missionDocTexts: {},
    missionText: '',
    missionQuestionsText: '',
    missionIdentityText: '',
    adminFiles: [],
    adminEntries: [],
    adminText: '',
    adminMedicoQuestionsText: '',
    medicalFiles: [],
    medicalEntries: [],
    medicalRaw: '',
    optionALines: [],
    reportBody: defaultBody,
    reportBodyHtml: defaultBodyHtml
  };
  state.cases.unshift(newCase);
  await persistCaseToCloud(newCase);
  window.openExistingCase(newCase.id);
};

window.openExistingCase = function(caseId) {
  const item = state.cases.find(c => c.id === caseId);
  if (!item) return;
  state.currentCaseId = item.id;

  hideAllMainViews();
  document.getElementById('view-workspace').classList.remove('hidden');
  document.getElementById('btn-home').classList.remove('hidden');
  document.getElementById('btn-home').classList.add('inline-flex');
  document.getElementById('header-subtitle').textContent = `Cadre : ${item.type} — 4 espaces partagés`;

  refreshSnippetDropdown();
  refreshOpenCaseFromState();
};

function ensureZoneEntriesBackwardsCompat(item) {
  if (!Array.isArray(item.missionEntries)) {
    item.missionEntries = [];
    if (item.missionDocTexts && typeof item.missionDocTexts === 'object') {
      Object.entries(item.missionDocTexts).forEach(([fileName, text]) => {
        item.missionEntries.push({
          fileName,
          title: fileName.replace(/\.(pdf|txt|md)$/i, '').trim() || fileName,
          text: String(text || '')
        });
      });
    }
  }
  if (!Array.isArray(item.adminEntries)) {
    item.adminEntries = [];
  }
  if (!Array.isArray(item.medicalEntries)) {
    item.medicalEntries = [];
  }
}

function refreshOpenCaseFromState() {
  const item = getCurrentCase();
  if (!item) return;
  ensureZoneEntriesBackwardsCompat(item);
  document.getElementById('active-badge').textContent = item.type;

  const isTutelle = item.type === 'Tutelle';
  const isMedico = item.type === 'Médico-administratif';

  document.getElementById('mission-rect-title').textContent = isTutelle
    ? "La Mission (Identité de la personne à protéger)"
    : "La Mission (Questions posées)";
  document.getElementById('mission-input-label').textContent = isTutelle
    ? "Glissez un PDF (texte ou scan) sur ce rectangle, cliquez sur le bouton ci-dessus ou collez la demande"
    : "Glissez un PDF (texte ou scan) sur ce rectangle, cliquez sur le bouton ci-dessus ou collez le texte de la mission";

  document.getElementById('mission-questions-mode').classList.toggle('hidden', isTutelle || isMedico);
  document.getElementById('mission-medico-mode').classList.toggle('hidden', !isMedico);
  document.getElementById('mission-tutelle-mode').classList.toggle('hidden', !isTutelle);

  document.getElementById('admin-rect-title').textContent = isMedico
    ? "Documents & Réponses Administratifs"
    : "Documents Administratifs";
  document.getElementById('admin-input-label').textContent = isMedico
    ? "Pièces administratives / professionnelles et réponses purement administratives aux questions de la mission"
    : "Glissez un PDF administratif (convocation, AR, attestation, courrier) ou saisissez vos notes";
  document.getElementById('admin-medico-questions-panel')?.classList.toggle('hidden', !isMedico);

  if (document.activeElement !== document.getElementById('case-title-input')) {
    document.getElementById('case-title-input').value = item.title || '';
  }
  if (document.activeElement !== document.getElementById('case-realization-date')) {
    document.getElementById('case-realization-date').value = item.realizationDate || '';
  }
  if (document.activeElement !== document.getElementById('case-sending-date')) {
    document.getElementById('case-sending-date').value = item.sendingDate || '';
  }
  if (document.activeElement !== document.getElementById('mission-text')) {
    document.getElementById('mission-text').value = item.missionText || '';
  }
  if (document.activeElement !== document.getElementById('mission-questions-list')) {
    document.getElementById('mission-questions-list').value = item.missionQuestionsText || '';
  }
  if (document.activeElement !== document.getElementById('mission-identity-box')) {
    document.getElementById('mission-identity-box').value = item.missionIdentityText || '';
  }
  if (document.activeElement !== document.getElementById('admin-text')) {
    document.getElementById('admin-text').value = item.adminText || '';
  }
  if (document.activeElement !== document.getElementById('admin-medico-questions-list')) {
    document.getElementById('admin-medico-questions-list').value = item.adminMedicoQuestionsText || '';
  }
  if (document.activeElement !== document.getElementById('medical-raw-input')) {
    document.getElementById('medical-raw-input').value = item.medicalRaw || '';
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

function getCurrentCase() {
  return state.cases.find(c => c.id === state.currentCaseId);
}

window.handleReportBodyInput = function() {
  const item = getCurrentCase();
  const reportEl = document.getElementById('report-body');
  if (!item || !reportEl) return;
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
};

window.updateCurrentCaseField = function(field, value) {
  const item = getCurrentCase();
  if (!item) return;
  item[field] = value;
  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
};

window.deleteCurrentCase = async function() {
  const item = getCurrentCase();
  if (!item) return;
  const prevType = item.type;
  state.cases = state.cases.filter(c => c.id !== item.id);
  saveLocalCache();
  if (state.user) {
    try {
      await deleteDoc(doc(db, 'shared_cases', item.id));
    } catch (e) {}
  }
  showToast('Dossier supprimé');
  window.openCasesByType(prevType);
};

async function runOcrOnPdfPage(page, statusEl, pageNum, totalPages) {
  if (!window.Tesseract) {
    throw new Error('Bibliothèque OCR Tesseract non chargée');
  }
  if (statusEl) {
    statusEl.textContent = `PDF scanné — OCR français en cours (page ${pageNum}/${totalPages})...`;
  }
  const viewport = page.getViewport({ scale: 1.8 });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: ctx, viewport }).promise;
  const imageDataUrl = canvas.toDataURL('image/png');

  const result = await window.Tesseract.recognize(imageDataUrl, 'fra', {
    logger: (m) => {
      if (statusEl && m && m.status === 'recognizing text' && typeof m.progress === 'number') {
        const pct = Math.round(m.progress * 100);
        statusEl.textContent = `OCR page ${pageNum}/${totalPages} : ${pct}%`;
      }
    }
  });
  return (result && result.data && result.data.text) ? result.data.text.trim() : '';
}

async function extractTextFromPdfFile(file, statusEl) {
  if (!window.pdfjsLib) {
    throw new Error('Lecteur PDF.js non chargé');
  }
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    let lastY = null;
    let pageText = '';

    for (const item of textContent.items) {
      if (!item.str) continue;
      const y = item.transform ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
        pageText += '\n';
      } else if (pageText && !pageText.endsWith(' ') && !pageText.endsWith('\n')) {
        pageText += ' ';
      }
      pageText += item.str;
      lastY = y;
    }

    if (!pageText.trim()) {
      pageText = await runOcrOnPdfPage(page, statusEl, pageNum, pdf.numPages);
    }

    if (pageText.trim()) {
      fullText += pageText.trim() + '\n\n';
    }
  }
  return fullText.trim();
}

function extractDocumentDate(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Date à préciser';

  const datePattern = '(\\d{2}\\/\\d{2}\\/\\d{4})';
  const birthContextRegex = new RegExp(
    `(?:n[ée]\\(e\\)?\\s+le|n[ée]e?\\s+le|naissance|ddn|date\\s+de\\s+naissance)\\s*:?\\s*${datePattern}`,
    'i'
  );

  const docDateRegex = new RegExp(
    `(?:fait\\s+(?:[àa]|au)\\s+[^\\d]{0,25}\\s+le|r[ée]dig[ée]\\s+le|[ée]dit[ée]\\s+le|compte[\\s-]rendu\\s+du|certificat\\s+du|ordonnance\\s+du|date\\s*:)\\s*${datePattern}`,
    'i'
  );
  const docMatch = clean.match(docDateRegex);
  if (docMatch && docMatch[1]) {
    return docMatch[1];
  }

  const allDates = [...clean.matchAll(new RegExp(datePattern, 'g'))];
  for (const match of allDates) {
    const dateStr = match[1];
    const idx = match.index || 0;
    const surroundingBefore = clean.slice(Math.max(0, idx - 35), idx);

    if (!birthContextRegex.test(surroundingBefore + dateStr)) {
      return dateStr;
    }
  }

  return allDates.length > 0 ? allDates[0][1] : 'Date à préciser';
}

function registerSingleZoneDocument(item, zone, fileName, extractedText) {
  const cleanText = String(extractedText || '').trim();
  const docTitle = fileName.replace(/\.(pdf|txt|md)$/i, '').trim() || 'Document';

  if (zone === 'mission') {
    item.missionEntries = Array.isArray(item.missionEntries) ? item.missionEntries : [];
    item.missionEntries = item.missionEntries.filter(e => e.fileName !== fileName);
    item.missionEntries.push({
      fileName,
      title: docTitle,
      text: cleanText,
      textHtml: plainTextToHtml(cleanText)
    });
    item.missionDocTexts = item.missionDocTexts || {};
    item.missionDocTexts[fileName] = cleanText;
  } else if (zone === 'admin') {
    const dateStr = extractDocumentDate(cleanText);
    const fallbackText = cleanText || `Pièce administrative : ${fileName}`;
    item.adminEntries = Array.isArray(item.adminEntries) ? item.adminEntries : [];
    item.adminEntries = item.adminEntries.filter(e => e.fileName !== fileName);
    item.adminEntries.push({
      fileName,
      dateStr,
      title: docTitle,
      text: fallbackText,
      textHtml: plainTextToHtml(fallbackText)
    });
  } else if (zone === 'medical') {
    const cleanSummary = cleanText.replace(/\s+/g, ' ').trim();
    if (!cleanSummary) return;
    const dateStr = extractDocumentDate(cleanSummary);
    const ts = dateStr !== 'Date à préciser'
      ? parseFrenchDateToTimestamp(dateStr)
      : Number.MAX_SAFE_INTEGER;
    item.medicalEntries = Array.isArray(item.medicalEntries) ? item.medicalEntries : [];
    item.medicalEntries = item.medicalEntries.filter(e => e.fileName !== fileName);
    item.medicalEntries.push({
      fileName,
      dateStr,
      ts,
      title: docTitle,
      summary: cleanSummary,
      summaryHtml: plainTextToHtml(cleanSummary)
    });
  }
}

window.updateZoneEntryText = function(zone, fileName, newText) {
  const item = getCurrentCase();
  if (!item) return;

  if (zone === 'mission') {
    item.missionEntries = Array.isArray(item.missionEntries) ? item.missionEntries : [];
    const entry = item.missionEntries.find(e => e.fileName === fileName);
    if (entry) {
      entry.text = newText;
      entry.textHtml = plainTextToHtml(newText);
    }
    item.missionDocTexts = item.missionDocTexts || {};
    item.missionDocTexts[fileName] = newText;
    const missionBox = document.getElementById('mission-text');
    if (missionBox) {
      missionBox.value = item.missionEntries.map(e => e.text).filter(Boolean).join('\n\n');
      item.missionText = missionBox.value;
    }
  } else if (zone === 'admin') {
    item.adminEntries = Array.isArray(item.adminEntries) ? item.adminEntries : [];
    const entry = item.adminEntries.find(e => e.fileName === fileName);
    if (entry) {
      entry.text = newText;
      entry.textHtml = plainTextToHtml(newText);
    }
    const adminBox = document.getElementById('admin-text');
    if (adminBox) {
      adminBox.value = item.adminEntries.map(e => e.text).filter(Boolean).join('\n\n');
      item.adminText = adminBox.value;
    }
  }

  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
};

function renderZoneEntriesPreview(zone) {
  const item = getCurrentCase();
  const containerId = zone === 'mission' ? 'mission-entries-preview' : 'admin-entries-preview';
  const el = document.getElementById(containerId);
  if (!el || !item) return;

  const entries = zone === 'mission' ? (item.missionEntries || []) : (item.adminEntries || []);
  const ringColor = zone === 'mission' ? 'focus:ring-blue-500' : 'focus:ring-emerald-500';
  const btnAccent = zone === 'mission'
    ? 'text-blue-700 bg-blue-50 hover:bg-blue-100 border-blue-200'
    : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200';
  const emptyLabel = zone === 'mission'
    ? "Pièces de mission modifiables : déposez un document ci-dessus, puis double-cliquez sur une pièce pour l'afficher en pleine page."
    : "Pièces administratives modifiables : déposez un document ci-dessus, puis double-cliquez sur une pièce pour l'afficher en pleine page.";

  if (!entries.length) {
    el.innerHTML = `<p class="text-xs text-slate-400">${emptyLabel}</p>`;
    return;
  }

  el.innerHTML = entries.map((entry, idx) => {
    const dateBadge = entry.dateStr ? ` – ${escapeHtml(entry.dateStr)}` : '';
    const safeFileAttr = escapeHtml(entry.fileName);
    const safeFileJs = escapeHtml(entry.fileName).replace(/'/g, "\\'");
    return `
      <div class="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
          <span class="truncate">Pièce ${zone === 'mission' ? 'mission' : 'admin'} n° ${idx + 1}${dateBadge} – ${escapeHtml(entry.title || entry.fileName)}</span>
          <button
            type="button"
            onclick="openPieceFullscreen('${zone}', '${safeFileJs}')"
            title="Afficher cette pièce en pleine page"
            class="shrink-0 px-2 py-0.5 rounded border text-[11px] font-semibold transition ${btnAccent}"
          >⤢ Plein écran</button>
        </div>
        <textarea
          rows="3"
          data-zone-file="${safeFileAttr}"
          ondblclick="openPieceFullscreen('${zone}', '${safeFileJs}')"
          oninput="updateZoneEntryText('${zone}', '${safeFileJs}', this.value)"
          title="Double-cliquez pour afficher toute la pièce en pleine page"
          class="w-full rounded border border-slate-200 bg-slate-50 focus:bg-white p-2 text-xs text-slate-800 focus:ring-2 ${ringColor} outline-none resize-y"
        >${escapeHtml(entry.text || '')}</textarea>
      </div>
    `;
  }).join('');
}

async function processDroppedFiles(files, zone) {
  const item = getCurrentCase();
  if (!item || !files || !files.length) return;
  ensureZoneEntriesBackwardsCompat(item);

  const names = files.map(f => f.name);
  const prop = zone === 'mission' ? 'missionFiles' : (zone === 'admin' ? 'adminFiles' : 'medicalFiles');
  item[prop] = [...(item[prop] || []), ...names];
  renderFileChips(`${zone}-files`, item[prop], zone);

  const statusEl = document.getElementById('pdf-extract-status');
  let extractedCount = 0;

  for (const f of files) {
    const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
    const isText = f.type.startsWith('text/') || /\.(txt|md)$/i.test(f.name);

    if (isPdf) {
      if (statusEl) {
        statusEl.textContent = `Lecture du PDF « ${f.name} » en cours...`;
        statusEl.classList.remove('hidden');
      }
      try {
        const txt = await extractTextFromPdfFile(f, statusEl);
        if (txt.trim()) {
          extractedCount++;
          registerSingleZoneDocument(item, zone, f.name, txt);
        } else {
          if (zone === 'admin') {
            registerSingleZoneDocument(item, 'admin', f.name, `Pièce administrative : ${f.name}`);
          }
          if (statusEl) {
            statusEl.textContent = `⚠ Aucun texte détecté dans « ${f.name} » (scan vide ou protégé).`;
          }
          showToast(`Aucun texte extrait dans « ${f.name} »`);
        }
      } catch (err) {
        console.error('Erreur PDF/OCR:', err);
        if (zone === 'admin') {
          registerSingleZoneDocument(item, 'admin', f.name, `Pièce administrative : ${f.name}`);
        }
        if (statusEl) {
          statusEl.textContent = `⚠ Échec lecture/OCR sur « ${f.name} » : ${err.message || err}`;
        }
        showToast(`Erreur OCR/PDF : ${err.message || 'voir message'}`);
      }
    } else if (isText) {
      const txt = await f.text();
      if (txt.trim()) {
        extractedCount++;
        registerSingleZoneDocument(item, zone, f.name, txt);
      } else if (zone === 'admin') {
        registerSingleZoneDocument(item, 'admin', f.name, `Pièce administrative : ${f.name}`);
      }
    } else if (zone === 'admin') {
      registerSingleZoneDocument(item, 'admin', f.name, `Pièce administrative : ${f.name}`);
    }
  }

  if (zone === 'mission') {
    const missionBox = document.getElementById('mission-text');
    missionBox.value = (item.missionEntries || []).map(e => e.text).filter(Boolean).join('\n\n');
    item.missionText = missionBox.value;
    renderZoneEntriesPreview('mission');

    if (extractedCount > 0) {
      if (item.type === 'Tutelle') {
        await window.extractIdentityFromMission();
      } else if (item.type === 'Médico-administratif') {
        await window.transferMissionQuestionsToAdminRect();
      } else {
        await window.extractQuestionsFromMission();
      }
    }
  } else if (zone === 'admin') {
    const adminBox = document.getElementById('admin-text');
    adminBox.value = (item.adminEntries || []).map(e => e.text).filter(Boolean).join('\n\n');
    item.adminText = adminBox.value;
    renderZoneEntriesPreview('admin');
  } else if (zone === 'medical' && extractedCount > 0) {
    const medBox = document.getElementById('medical-raw-input');
    medBox.value = (item.medicalEntries || []).map(e => e.summary).join('\n\n');
    item.medicalRaw = medBox.value;
    await window.generateOptionAChronology();
  }

  if (extractedCount > 0 && statusEl) {
    statusEl.textContent = `✓ Texte extrait (${extractedCount} fichier(s))`;
    statusEl.classList.remove('hidden');
  }

  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  await persistCaseToCloud(item);
  showToast(`${names.length} fichier(s) ajouté(s)`);
}

window.handleFileDrop = async function(event, zone) {
  if (!event.target.files || !event.target.files.length) return;
  await processDroppedFiles(Array.from(event.target.files), zone);
  event.target.value = '';
};

window.removeFile = async function(zone, index) {
  const item = getCurrentCase();
  if (!item) return;
  ensureZoneEntriesBackwardsCompat(item);

  const prop = zone === 'mission' ? 'missionFiles' : (zone === 'admin' ? 'adminFiles' : 'medicalFiles');
  const removedName = item[prop][index];
  item[prop].splice(index, 1);

  if (zone === 'mission') {
    item.missionEntries = (item.missionEntries || []).filter(e => e.fileName !== removedName);
    if (item.missionDocTexts && item.missionDocTexts[removedName]) {
      delete item.missionDocTexts[removedName];
    }
    const missionBox = document.getElementById('mission-text');
    missionBox.value = item.missionEntries.map(e => e.text).filter(Boolean).join('\n\n');
    item.missionText = missionBox.value;
    renderZoneEntriesPreview('mission');

    if (item.type === 'Tutelle') {
      if (item.missionText.trim()) {
        await window.extractIdentityFromMission();
      } else {
        document.getElementById('mission-identity-box').value = '';
        item.missionIdentityText = '';
      }
    } else if (item.type === 'Médico-administratif') {
      if (item.missionText.trim()) {
        await window.transferMissionQuestionsToAdminRect();
      }
    } else {
      if (item.missionText.trim()) {
        await window.extractQuestionsFromMission();
      } else {
        document.getElementById('mission-questions-list').value = '';
        item.missionQuestionsText = '';
      }
    }
  }

  if (zone === 'admin') {
    const removedEntry = (item.adminEntries || []).find(e => e.fileName === removedName);
    item.adminEntries = (item.adminEntries || []).filter(e => e.fileName !== removedName);

    const adminBox = document.getElementById('admin-text');
    adminBox.value = item.adminEntries.map(e => e.text).filter(Boolean).join('\n\n');
    item.adminText = adminBox.value;
    renderZoneEntriesPreview('admin');

    const reportEl = document.getElementById('report-body');
    if (reportEl) {
      const safeName = escapeRegExp(removedName);
      const safeTitle = escapeRegExp(removedName.replace(/\.(pdf|txt|md)$/i, '').trim());
      reportEl.querySelectorAll('p, div, li').forEach(el => {
        if (el.closest('table') || el.querySelector('table')) return;
        const txt = el.textContent || '';
        if (new RegExp(`Pièce administrative\\s*:\\s*${safeName}`, 'i').test(txt) ||
            (safeTitle && new RegExp(`– ${safeTitle} :`).test(txt)) ||
            (removedEntry && removedEntry.text && removedEntry.text.trim() && txt.includes(removedEntry.text.trim()))) {
          el.remove();
        }
      });
      item.reportBodyHtml = reportEl.innerHTML;
      item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
    }
  }

  if (zone === 'medical') {
    item.medicalEntries = (item.medicalEntries || []).filter(e => e.fileName !== removedName);
    const medBox = document.getElementById('medical-raw-input');
    medBox.value = item.medicalEntries.map(e => e.summary).join('\n\n');
    item.medicalRaw = medBox.value;

    const safeDocTitle = escapeRegExp(removedName.replace(/\.(pdf|txt|md)$/i, '').trim());
    const reportEl = document.getElementById('report-body');
    if (reportEl && safeDocTitle) {
      reportEl.querySelectorAll('p, div, li').forEach(el => {
        if (el.closest('table') || el.querySelector('table')) return;
        if (new RegExp(`– ${safeDocTitle} :`).test(el.textContent || '')) {
          el.remove();
        }
      });
      item.reportBodyHtml = reportEl.innerHTML;
      item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
    }

    await window.generateOptionAChronology();
  }

  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  await persistCaseToCloud(item);
  renderFileChips(`${zone}-files`, item[prop], zone);
  showToast(`« ${removedName} » et ses données associées ont été supprimés`);
};

function renderFileChips(containerId, files, zone) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!files.length) {
    el.innerHTML = `<p class="text-xs text-slate-400 italic">Aucun fichier déposé pour l'instant.</p>`;
    return;
  }
  el.innerHTML = files.map((name, idx) => `
    <div class="flex items-center justify-between bg-slate-100 text-slate-800 px-3 py-1.5 rounded-lg text-xs">
      <span class="truncate font-medium">📎 ${escapeHtml(name)}</span>
      <button type="button" onclick="removeFile('${zone}', ${idx})" class="text-slate-400 hover:text-red-600 ml-2 font-bold">&times;</button>
    </div>
  `).join('');
}

function getCleanedMissionText(item) {
  const previewEl = document.getElementById('mission-entries-preview');
  if (previewEl && Array.isArray(item.missionEntries) && item.missionEntries.length > 0) {
    previewEl.querySelectorAll('[data-zone-file]').forEach(el => {
      const fname = el.getAttribute('data-zone-file');
      const entry = item.missionEntries.find(e => e.fileName === fname);
      if (entry && entry.text !== el.value) {
        entry.text = el.value;
        entry.textHtml = plainTextToHtml(el.value);
      }
    });
    const joined = item.missionEntries.map(e => e.text).filter(Boolean).join('\n\n');
    document.getElementById('mission-text').value = joined;
    item.missionText = joined;
    return joined.trim();
  }
  const raw = (document.getElementById('mission-text').value || '').trim();
  item.missionText = raw;
  return raw;
}

window.extractIdentityFromMission = async function() {
  const item = getCurrentCase();
  if (!item) return;
  const text = getCleanedMissionText(item);
  if (!text) return showToast('Déposez un PDF ou collez le texte de la demande');

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const identityLines = lines.filter(l =>
    /\b(M\.|Mme|Monsieur|Madame|né\s+le|née\s+le|demeurant|domicilié|adresse|époux|épouse|tél|protection|majeur)\b/i.test(l)
  );

  const result = identityLines.length > 0 ? identityLines.join('\n') : lines.slice(0, 6).join('\n');
  document.getElementById('mission-identity-box').value = result;
  item.missionIdentityText = result;
  await persistCaseToCloud(item);
  showToast('Identité récupérée depuis la mission');
};

window.injectIdentityIntoReport = async function() {
  const item = getCurrentCase();
  if (!item) return;
  let idText = (document.getElementById('mission-identity-box').value || '').trim();
  if (!idText && getCleanedMissionText(item)) {
    await window.extractIdentityFromMission();
    idText = (document.getElementById('mission-identity-box').value || '').trim();
  }
  if (!idText) return showToast('Aucune identité à insérer');

  const reportEl = document.getElementById('report-body');
  const idHtml = plainTextToHtml(idText);
  insertHtmlIntoReportUnderHeading(
    reportEl,
    /^IDENTITÉ DE LA PERSONNE À PROTÉGER/i,
    idHtml,
    '<p><strong>IDENTITÉ DE LA PERSONNE À PROTÉGER :</strong></p>'
  );
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast('Identité insérée dans la trame');
};

function stripLeadingQuestionPrefix(line) {
  return String(line || '')
    .replace(/^\s*(?:question\s*(?:n[°o]?\s*)?\d+\s*[:.\-–—)\]]\s*)/i, '')
    .replace(/^\s*(?:\d+\s*[.)\-–—\]])\s*/, '')
    .replace(/^\s*(?:[a-zA-Z]\s*[.)\]])\s*/, '')
    .replace(/^\s*[-•*–—]+\s*/, '')
    .trim();
}

function extractQuestionsFromText(rawText) {
  const normalized = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();
  if (!normalized) return [];

  const rawSegments = normalized
    .split(/\n+|(?=(?:^|\s)(?:question\s*(?:n[°o]?\s*)?\d+\s*[:.\-–—)\]]|\d+\s*[.)]\s+))/i)
    .map(s => s.trim())
    .filter(Boolean);

  const questionStarterRegex = /^(?:dire\s+si|pr[ée]ciser|indiquer|rechercher|[ée]valuer|fixer|d[ée]terminer|d[ée]crire|examiner|appr[ée]cier|chiffrer|qualifier|quel(?:le|les|s)?|comment|pourquoi|dans\s+quelle\s+mesure|est-ce\s+que|faut-il)\b/i;

  const noiseLineRegex = /^(?:mission\s+de\s+l['’]expert|la\s+mission|ordonnance|assignation|tribunal|cour\s+d['’]appel|monsieur|madame|m\.|mme|demeurant|objet\s*:|pi[èe]ces\s*:|frais\s+et\s+d[ée]pens|rapport\s+d['’]expertise)/i;

  const cleanedQuestions = [];

  for (const seg of rawSegments) {
    const subParts = seg.includes('?')
      ? seg.split(/(?<=\?)\s+/).map(p => p.trim()).filter(Boolean)
      : [seg];

    for (const part of subParts) {
      const cleaned = stripLeadingQuestionPrefix(part);
      if (!cleaned || cleaned.length < 6) continue;
      if (noiseLineRegex.test(cleaned) && !cleaned.endsWith('?')) continue;

      const hasExplicitPrefix = /^(?:question\s*(?:n[°o]?\s*)?\d+\s*[:.\-–—)\]]|\d+\s*[.)]\s+)/i.test(part.trim());
      const looksLikeQuestion = cleaned.endsWith('?') || questionStarterRegex.test(cleaned) || hasExplicitPrefix;

      if (looksLikeQuestion) {
        cleanedQuestions.push(cleaned);
      }
    }
  }

  return [...new Map(cleanedQuestions.map(q => [q.toLowerCase(), q])).values()];
}

window.extractQuestionsFromMission = async function() {
  const item = getCurrentCase();
  if (!item) return;
  const sourceText = getCleanedMissionText(item);
  const extracted = extractQuestionsFromText(sourceText);

  if (!extracted.length) {
    return showToast('Aucune question détectée dans la mission');
  }

  const formatted = extracted.map((q, idx) => `Question ${idx + 1} : ${q}`).join('\n');
  document.getElementById('mission-questions-list').value = formatted;
  item.missionQuestionsText = formatted;
  await persistCaseToCloud(item);
  showToast(`${extracted.length} question(s) numérotée(s) proprement`);
};

window.transferMissionQuestionsToAdminRect = async function() {
  const item = getCurrentCase();
  if (!item) return;
  const sourceText = getCleanedMissionText(item);
  const extracted = extractQuestionsFromText(sourceText);

  if (!extracted.length) {
    return showToast('Aucune question détectée dans la mission');
  }

  const formatted = extracted.map((q, idx) => `Question ${idx + 1} : ${q}`).join('\n');
  item.missionQuestionsText = formatted;
  item.adminMedicoQuestionsText = formatted;
  const adminQBox = document.getElementById('admin-medico-questions-list');
  if (adminQBox) adminQBox.value = formatted;
  await persistCaseToCloud(item);
  showToast(`${extracted.length} question(s) récupérée(s) dans le Rectangle 2/4 (Administratif)`);
};

window.addManualAdminQuestion = async function() {
  const item = getCurrentCase();
  if (!item) return;
  const box = document.getElementById('admin-medico-questions-list');
  const currentLines = (box.value || '').split('\n').map(l => l.trim()).filter(Boolean);
  const nextNum = currentLines.length + 1;
  currentLines.push(`Question ${nextNum} : `);
  box.value = currentLines.join('\n');
  item.adminMedicoQuestionsText = box.value;
  await persistCaseToCloud(item);
  box.focus();
};

window.injectAdminQuestionsIntoReport = async function() {
  const item = getCurrentCase();
  if (!item) return;
  let qText = (document.getElementById('admin-medico-questions-list').value || '').trim();

  if (!qText && getCleanedMissionText(item)) {
    await window.transferMissionQuestionsToAdminRect();
    qText = (document.getElementById('admin-medico-questions-list').value || '').trim();
  }

  if (!qText) {
    return showToast('Aucune question administrative à insérer');
  }

  const qLines = qText
    .split('\n')
    .map(l => stripLeadingQuestionPrefix(l))
    .filter(Boolean)
    .map((q, idx) => `Question ${idx + 1} : ${q}`);

  const qaHtml = qLines
    .map(q => `<p><strong>${escapeHtml(q)}</strong></p><p>Réponse administrative : </p><p><br></p>`)
    .join('');

  const reportEl = document.getElementById('report-body');
  insertHtmlIntoReportUnderHeading(
    reportEl,
    /^(?:IV\.|QUESTIONS|DISCUSSION ET AVIS)/i,
    qaHtml,
    '<p><br></p><p><strong>RÉPONSES ADMINISTRATIVES</strong></p>'
  );

  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast(`${qLines.length} question(s) insérée(s) avec réponse administrative`);
};

window.addManualQuestion = async function() {
  const item = getCurrentCase();
  if (!item) return;
  const box = document.getElementById('mission-questions-list');
  const currentLines = (box.value || '').split('\n').map(l => l.trim()).filter(Boolean);
  const nextNum = currentLines.length + 1;
  currentLines.push(`Question ${nextNum} : `);
  box.value = currentLines.join('\n');
  item.missionQuestionsText = box.value;
  await persistCaseToCloud(item);
  box.focus();
};

window.injectQuestionsIntoReport = async function() {
  const item = getCurrentCase();
  if (!item) return;
  let qText = (document.getElementById('mission-questions-list').value || '').trim();

  if (!qText && getCleanedMissionText(item)) {
    await window.extractQuestionsFromMission();
    qText = (document.getElementById('mission-questions-list').value || '').trim();
  }

  if (!qText) {
    return showToast('Aucune question à insérer');
  }

  const qLines = qText
    .split('\n')
    .map(l => stripLeadingQuestionPrefix(l))
    .filter(Boolean)
    .map((q, idx) => `Question ${idx + 1} : ${q}`);

  const qaHtml = qLines
    .map(q => `<p><strong>${escapeHtml(q)}</strong></p><p>Réponse : </p><p><br></p>`)
    .join('');

  const reportEl = document.getElementById('report-body');
  insertHtmlIntoReportUnderHeading(
    reportEl,
    /^[IVX]+\.\s*.*(QUESTIONS|AVIS|DISCUSSION)/i,
    qaHtml,
    '<p><br></p><p><strong>QUESTIONS DE LA MISSION ET RÉPONSES</strong></p>'
  );

  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast(`${qLines.length} question(s) insérée(s) avec numérotation alignée`);
};

window.injectAdminIntoReport = async function() {
  const item = getCurrentCase();
  if (!item) return;

  const previewEl = document.getElementById('admin-entries-preview');
  let blocksHtml = [];

  if (previewEl && Array.isArray(item.adminEntries) && item.adminEntries.length > 0) {
    previewEl.querySelectorAll('[data-zone-file]').forEach(el => {
      const fname = el.getAttribute('data-zone-file');
      const entry = item.adminEntries.find(e => e.fileName === fname);
      if (entry && entry.text !== el.value) {
        entry.text = el.value.trim();
        entry.textHtml = plainTextToHtml(entry.text);
      }
    });

    blocksHtml = item.adminEntries
      .filter(e => (e.text || '').trim() || (e.textHtml || '').trim())
      .map((e, idx) => {
        const header = `• Pièce admin n° ${idx + 1} – ${e.dateStr || 'Date à préciser'} – ${e.title}`;
        const bodyHtml = textOrHtmlToReportHtml(e.text, e.textHtml);
        return `<p><strong>${escapeHtml(header)}</strong></p>${bodyHtml}`;
      });

    document.getElementById('admin-text').value = item.adminEntries.map(e => e.text).filter(Boolean).join('\n\n');
    item.adminText = document.getElementById('admin-text').value;
  } else {
    const manualAdmin = (document.getElementById('admin-text').value || '').trim();
    item.adminText = manualAdmin;
    const lines = [manualAdmin, ...(item.adminFiles || []).map(f => `• Pièce administrative : ${f}`)].filter(Boolean);
    if (lines.length) blocksHtml = [plainTextToHtml(lines.join('\n'))];
  }

  if (!blocksHtml.length) return showToast('Rien à insérer en Administratif');

  const reportEl = document.getElementById('report-body');
  insertHtmlIntoReportUnderHeading(
    reportEl,
    /^I\.\s*.*(ADMINISTRATIFS|CONDITIONS)/i,
    blocksHtml.join('<p><br></p>'),
    '<p><br></p><p><strong>PIÈCES ADMINISTRATIVES</strong></p>'
  );
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast('Éléments administratifs insérés avec leur mise en page');
};

function parseFrenchDateToTimestamp(dateStr) {
  const m = dateStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
}

window.updateMedicalEntrySummary = function(fileName, newText) {
  const item = getCurrentCase();
  if (!item || !Array.isArray(item.medicalEntries)) return;
  const entry = item.medicalEntries.find(e => e.fileName === fileName);
  if (entry) {
    entry.summary = newText;
    entry.summaryHtml = plainTextToHtml(newText);
    entry.editedManually = true;
  }
  const medBox = document.getElementById('medical-raw-input');
  if (medBox) {
    medBox.value = item.medicalEntries.map(e => e.summary).join('\n\n');
    item.medicalRaw = medBox.value;
  }
  item.updatedAt = new Date().toLocaleDateString('fr-FR');
  item.updatedAtTimestamp = Date.now();
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => persistCaseToCloud(item), 600);
};

window.generateOptionAChronology = async function() {
  const item = getCurrentCase();
  if (!item) return;

  const previewEl = document.getElementById('option-a-preview');
  if (previewEl && Array.isArray(item.medicalEntries)) {
    previewEl.querySelectorAll('[data-medical-file]').forEach(el => {
      const fname = el.getAttribute('data-medical-file');
      const entry = item.medicalEntries.find(e => e.fileName === fname);
      if (entry && entry.summary !== el.value.trim()) {
        entry.summary = el.value.trim();
        entry.summaryHtml = plainTextToHtml(entry.summary);
        entry.editedManually = true;
      }
    });
  }

  const raw = (document.getElementById('medical-raw-input').value || '').trim();
  item.medicalRaw = raw;

  let entries = Array.isArray(item.medicalEntries) ? [...item.medicalEntries] : [];

  if (entries.length === 0 && raw) {
    const dateStr = extractDocumentDate(raw);
    const ts = dateStr !== 'Date à préciser'
      ? parseFrenchDateToTimestamp(dateStr)
      : Number.MAX_SAFE_INTEGER;
    const cleanSummary = raw.replace(/\s+/g, ' ').trim();
    entries.push({
      fileName: 'Document médical',
      dateStr,
      ts,
      title: 'Pièce médicale',
      summary: cleanSummary,
      summaryHtml: plainTextToHtml(cleanSummary),
      editedManually: true
    });
  }

  entries.forEach(entry => {
    const dStr = entry.dateStr || 'Date à préciser';
    entry.dateStr = dStr;
    entry.ts = dStr !== 'Date à préciser'
      ? parseFrenchDateToTimestamp(dStr)
      : Number.MAX_SAFE_INTEGER;
  });

  entries.sort((a, b) => (a.ts || Number.MAX_SAFE_INTEGER) - (b.ts || Number.MAX_SAFE_INTEGER));
  item.medicalEntries = entries;

  const formatted = entries.map((entry, index) =>
    `• Pièce n° ${index + 1} – ${entry.dateStr} – ${entry.title} : ${(entry.summary || '').trim()}`
  );

  item.optionALines = formatted;
  await persistCaseToCloud(item);
  renderOptionAPreview(entries);
  showToast(`${formatted.length} pièce(s) prête(s) en Option A`);
};

function renderOptionAPreview(entriesOrLines) {
  const el = document.getElementById('option-a-preview');
  if (!el) return;

  const item = getCurrentCase();
  const entries = Array.isArray(item && item.medicalEntries) && item.medicalEntries.length > 0
    ? item.medicalEntries
    : [];

  if (entries.length === 0) {
    if (Array.isArray(entriesOrLines) && entriesOrLines.length > 0) {
      el.innerHTML = entriesOrLines.map(line => `<div class="text-xs">${escapeHtml(line)}</div>`).join('');
      return;
    }
    el.innerHTML = `<p class="text-xs text-slate-400">Aperçu Option A : déposez vos PDF médicaux (1 PDF = 1 pièce), puis double-cliquez sur une pièce pour l'afficher en pleine page.</p>`;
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
          <button
            type="button"
            onclick="openPieceFullscreen('medical', '${safeFileJs}')"
            title="Afficher cette pièce et sa date en pleine page"
            class="shrink-0 px-2 py-0.5 rounded border text-[11px] font-semibold transition text-amber-800 bg-amber-50 hover:bg-amber-100 border-amber-200"
          >⤢ Plein écran</button>
        </div>
        <textarea
          rows="4"
          data-medical-file="${safeFileAttr}"
          ondblclick="openPieceFullscreen('medical', '${safeFileJs}')"
          oninput="updateMedicalEntrySummary('${safeFileJs}', this.value)"
          title="Double-cliquez pour afficher toute la pièce et modifier sa date"
          class="w-full rounded border border-slate-200 bg-slate-50 focus:bg-white p-2 text-xs text-slate-800 focus:ring-2 focus:ring-amber-500 outline-none resize-y"
        >${escapeHtml(entry.summary || '')}</textarea>
      </div>
    `;
  }).join('');
}

window.injectMedicalIntoReport = async function() {
  const item = getCurrentCase();
  if (!item) return;
  await window.generateOptionAChronology();

  const sortedEntries = [...(item.medicalEntries || [])]
    .sort((a, b) => (a.ts || Number.MAX_SAFE_INTEGER) - (b.ts || Number.MAX_SAFE_INTEGER));

  if (!sortedEntries.length) return showToast('Aucune pièce médicale à injecter');

  const medHtml = sortedEntries.map((entry, index) => {
    const header = `• Pièce n° ${index + 1} – ${entry.dateStr || 'Date à préciser'} – ${entry.title}`;
    const bodyHtml = textOrHtmlToReportHtml(entry.summary, entry.summaryHtml);
    return `<p><strong>${escapeHtml(header)}</strong></p>${bodyHtml}`;
  }).join('');

  const reportEl = document.getElementById('report-body');
  insertHtmlIntoReportUnderHeading(
    reportEl,
    /^II\.\s*.*(CHRONOLOGIQUE|MÉDICALE|HISTORIQUE|ANTÉCÉDENTS)/i,
    medHtml,
    '<p><br></p><p><strong>RAPPEL CHRONOLOGIQUE DES PIÈCES MÉDICALES</strong></p>'
  );
  item.reportBodyHtml = reportEl.innerHTML;
  item.reportBody = extractPlainTextFromHtml(reportEl.innerHTML);
  await persistCaseToCloud(item);
  showToast('Chronologie médicale injectée avec la mise en page conservée');
};

window.updateWordFont = function() {
  const select = document.getElementById('word-font-select');
  const fsSelect = document.getElementById('fs-font-select');
  const reportEl = document.getElementById('report-body');
  const fsRich = document.getElementById('fs-piece-rich');
  if (select && fsSelect && fsSelect.value !== select.value) {
    fsSelect.value = select.value;
  }
  [reportEl, fsRich].forEach(el => {
    if (!el) return;
    el.classList.remove('word-preview-sans', 'word-preview-serif', 'word-preview-georgia');
    el.classList.add(select.value);
  });
};

function buildWordExportHtml(rawHtml, fontFamily) {
  const container = document.createElement('div');
  container.innerHTML = rawHtml || '';

  container.querySelectorAll('table').forEach(tbl => {
    tbl.setAttribute('border', '1');
    tbl.setAttribute('cellspacing', '0');
    tbl.setAttribute('cellpadding', '5');
    tbl.style.borderCollapse = 'collapse';
    tbl.style.width = '100%';
    tbl.style.fontFamily = fontFamily;
    tbl.style.fontSize = '11pt';
  });
  container.querySelectorAll('td, th').forEach(cell => {
    cell.style.border = '1px solid #000000';
    cell.style.padding = '5px 8px';
    cell.style.verticalAlign = 'top';
    cell.style.fontFamily = fontFamily;
    cell.style.fontSize = '11pt';
  });
  container.querySelectorAll('p, div, li').forEach(el => {
    if (!el.closest('table')) {
      el.style.fontFamily = fontFamily;
      el.style.fontSize = '11pt';
      el.style.margin = '4pt 0';
    }
  });
  return container.innerHTML;
}

window.copyFormattedForWord = async function() {
  const reportEl = document.getElementById('report-body');
  const rawHtml = reportEl ? reportEl.innerHTML : '';
  const plainText = extractPlainTextFromHtml(rawHtml);
  const fontMap = {
    'word-preview-sans': 'Calibri, sans-serif',
    'word-preview-serif': '"Times New Roman", serif',
    'word-preview-georgia': 'Georgia, serif'
  };
  const fontFamily = fontMap[document.getElementById('word-font-select').value] || 'Calibri, sans-serif';
  const wordHtml = buildWordExportHtml(rawHtml, fontFamily);

  try {
    if (navigator.clipboard && window.ClipboardItem) {
      const blobHtml = new Blob([wordHtml], { type: 'text/html' });
      const blobText = new Blob([plainText], { type: 'text/plain' });
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobText })]);
      showToast('Copié pour Word (tableaux et mise en forme conservés)');
      return;
    }
  } catch (e) {}

  await navigator.clipboard.writeText(plainText);
  showToast('Texte copié dans le presse-papiers');
};

window.downloadDocFile = function() {
  const item = getCurrentCase();
  const title = (item && item.title) ? item.title : 'Expertise_Medicale';
  const reportEl = document.getElementById('report-body');
  const rawHtml = reportEl ? reportEl.innerHTML : '';
  const fontMap = {
    'word-preview-sans': 'Calibri, sans-serif',
    'word-preview-serif': '"Times New Roman", serif',
    'word-preview-georgia': 'Georgia, serif'
  };
  const fontFamily = fontMap[document.getElementById('word-font-select').value] || 'Calibri, sans-serif';
  const wordHtml = buildWordExportHtml(rawHtml, fontFamily);

  const htmlContent = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset="utf-8"><style>body{font-family:${fontFamily};font-size:11pt;}table{border-collapse:collapse;width:100%;}td,th{border:1px solid #000000;padding:5px 8px;vertical-align:top;}</style></head><body>${wordHtml}</body></html>`;
  const blob = new Blob([htmlContent], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[^a-zA-Z0-9_-]/g, '_')}.doc`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Fichier .doc téléchargé (avec tableaux)');
};

window.exportJsonBackup = function() {
  const blob = new Blob([JSON.stringify({
    cases: state.cases,
    templateItems: state.templateItems
  }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `chronomed-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Sauvegarde .json exportée');
};

window.importJsonBackup = async function(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(reader.result);
      if (Array.isArray(data.cases)) {
        for (const c of data.cases) {
          await persistCaseToCloud(c);
        }
      }
      if (Array.isArray(data.templateItems)) {
        state.templateItems = data.templateItems;
        await window.saveAllTemplatesToCloud();
      }
      renderHome();
      showToast('Dossiers et trames importés dans la base');
    } catch (e) {
      showToast('Erreur de lecture du fichier .json');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
};
