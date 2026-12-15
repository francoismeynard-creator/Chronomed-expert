import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { state, TEMPLATES_DOC_ID, LOCAL_FALLBACK_KEY, LOCAL_TEMPLATES_KEY, renderHome, renderTypeCases, renderTemplatesLibrary, updateHomeTemplatesBadge, refreshSnippetDropdown, showToast } from "./app.js";
import { refreshOpenCaseFromState } from "./expertise-logic.js";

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

export function loadLocalCache() {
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

export function saveLocalCache() {
  try {
    localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify({ cases: state.cases }));
    localStorage.setItem(LOCAL_TEMPLATES_KEY, JSON.stringify({ templateItems: state.templateItems }));
  } catch (e) {}
}

export async function persistCaseToCloud(caseObj) {
  saveLocalCache();
  const ind = document.getElementById('save-indicator');
  if (state.user) {
    if (ind) { ind.textContent = 'Enregistrement Cloud...'; ind.className = 'text-amber-600 font-medium'; }
    try {
      await setDoc(doc(db, 'shared_cases', caseObj.id), {
        ...caseObj,
        lastEditedBy: state.user.email || 'Utilisateur',
        updatedAtTimestamp: Date.now()
      });
      if (ind) { ind.textContent = '✓ Synchronisé Cloud'; ind.className = 'text-emerald-600 font-medium'; }
    } catch (err) {
      console.error(err);
      if (ind) { ind.textContent = '⚠ Erreur synchro'; ind.className = 'text-red-600 font-medium'; }
    }
  } else if (ind) {
    ind.textContent = 'Enregistré en local';
    ind.className = 'text-amber-600 font-medium';
  }
}

export async function deleteCaseFromCloud(caseId) {
  saveLocalCache();
  if (state.user) {
    try { await deleteDoc(doc(db, 'shared_cases', caseId)); } catch (e) {}
  }
}

export async function saveAllTemplatesToCloud() {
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
      showToast('Trames synchronisées sur le Cloud');
    } catch (err) {
      showToast('Enregistré en local (erreur Cloud)');
    }
  } else {
    showToast('Trames enregistrées en local');
  }
}

export function initCloud() {
  onAuthStateChanged(auth, (user) => {
    state.user = user;
    const statusBtn = document.getElementById('cloud-status-btn');
    const statusDot = document.getElementById('cloud-dot');
    const statusText = document.getElementById('cloud-status-text');
    const banner = document.getElementById('auth-banner');
    const loggedPanel = document.getElementById('logged-in-panel');
    const authForm = document.getElementById('auth-form');

    if (state.unsubscribeCases) { state.unsubscribeCases(); state.unsubscribeCases = null; }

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
              if (!document.getElementById('view-templates').classList.contains('hidden')) renderTemplatesLibrary();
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
        if (state.activeTypeFilter && !document.getElementById('view-type-cases').classList.contains('hidden')) renderTypeCases(state.activeTypeFilter);
        if (state.currentCaseId) refreshOpenCaseFromState();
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
}

window.handleAuthSubmit = async (e) => {
  e.preventDefault();
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  const errEl = document.getElementById('auth-error');
  errEl.classList.add('hidden');
  try {
    if (window._authMode === 'register') await createUserWithEmailAndPassword(auth, email, password);
    else await signInWithEmailAndPassword(auth, email, password);
    showToast('Connecté au Cloud partagé');
    window.closeAuthModal();
  } catch (err) {
    errEl.textContent = err.message || 'Erreur d’authentification';
    errEl.classList.remove('hidden');
  }
};

window.logoutFirebase = async () => { await signOut(auth); showToast('Déconnecté'); window.closeAuthModal(); };
window.openAuthModal = () => document.getElementById('auth-modal').classList.remove('hidden');
window.closeAuthModal = () => document.getElementById('auth-modal').classList.add('hidden');

window.exportJsonBackup = () => {
  const blob = new Blob([JSON.stringify({ cases: state.cases, templateItems: state.templateItems }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `chronomed-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  showToast('Sauvegarde .json exportée');
};

window.importJsonBackup = async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(reader.result);
      if (Array.isArray(data.cases)) for (const c of data.cases) await persistCaseToCloud(c);
      if (Array.isArray(data.templateItems)) { state.templateItems = data.templateItems; await saveAllTemplatesToCloud(); }
      renderHome();
      showToast('Dossiers et trames importés');
    } catch (e) { showToast('Erreur de lecture du fichier .json'); }
  };
  reader.readAsText(file);
  event.target.value = '';
};
