/**
 * khollescope-commun.js
 * Logique partagée par les pages élèves (tb1.html, tb2.html, bcpst1.html, bcpst2.html)
 * et la page professeurs (prof.html). Ce fichier ne contient aucune référence à un
 * formulaire HTML précis : chaque page l'utilise à sa façon.
 *
 * Dépend de PapaParse (chargé séparément dans chaque page) et de la variable
 * globale SHEET_ID définie dans chaque page avant l'inclusion de ce fichier.
 */

const MOIS_COURT = ["JANV","FÉVR","MARS","AVR","MAI","JUIN","JUIL","AOÛT","SEPT","OCT","NOV","DÉC"];
const JOURS_COURT = ["DIM","LUN","MAR","MER","JEU","VEN","SAM"];

const ONGLETS = {
  TB1: "TB1 (élèves)",
  TB2: "TB2 (élèves)",
  BCPST1: "BCPST1 (élèves)",
  BCPST2: "BCPST2 (élèves)",
};

const ONGLET_EXPORT_WEB = "Export Web";
const ONGLET_RATTRAPAGES = "Rattrapages";
const ONGLET_PROGRAMMES = "Programmes";

// Emplacements des 3 zones dans l'onglet "Export Web" (0-indexé : ligne 1 = index 0).
const ZONE_PIVOT = { ligne: 0, colonne: 0 }; // A1
const CLASSES_CONNUES = ['TB1', 'TB2', 'BCPST1', 'BCPST2'];

// Colonnes (0-indexées) ajoutées dans "Export Web" pour l'onglet Bilan de prof.html.
// Chaque ligne de nom (zone "heures") porte, à droite des colonnes B:E existantes :
//   J (9)      : statut du khôlleur, I (lycée) ou E (extérieur)
//   K:Z (10-25): heures par lot et par classe, dans l'ordre Lot1 TB1,TB2,BCPST1,BCPST2, Lot2 ...
//   AA:AD (26-29): dont bonus, Lot1..Lot4
// Deux lignes repérées par leur étiquette (colonne AE, index 30) portent les dates de
// déclaration (AF:AI, index 31-34) : DECL_LYCEE et DECL_EXT. Texte "jj/mm/aaaa" = déclaré.
const COL_EW = { STATUT: 9, LOT_DEBUT: 10, BONUS_DEBUT: 26, DECL_LABEL: 30, DECL_DEBUT: 31 };

/**
 * Charge l'intégralité de l'onglet "Export Web" et en extrait les 3 informations
 * utiles à prof.html : le pivot Maths TB1, les heures par khôlleur et par lot, et
 * la liste des groupes non vides (pour ne pas afficher de khôlle sur un groupe
 * sans élève). Cet onglet est le SEUL, avec les 4 onglets élèves, à devoir être
 * publié sur le web — aucun autre onglet du classeur n'a besoin de l'être.
 *
 * IMPORTANT : Google Sheets (gviz) supprime de la réponse toute ligne ENTIÈREMENT
 * vide, ce qui décale silencieusement les numéros de ligne dès qu'une ligne
 * intermédiaire n'a pas encore été remplie (ex: un groupe sans élève cette année,
 * ou un khôlleur sans heures sur un lot). On ne peut donc pas se fier à une plage
 * de lignes fixe : chaque ligne est identifiée par son CONTENU, pas sa position.
 */
async function chargerExportWeb() {
  _horsLigne = null; // nouveau chargement : l'état « hors ligne » est recalculé
  const rows = await chargerOnglet(ONGLET_EXPORT_WEB);

  const pivotBrut = rows[ZONE_PIVOT.ligne] && rows[ZONE_PIVOT.ligne][ZONE_PIVOT.colonne];
  const pivot = parseInt(pivotBrut, 10);

  const heuresParNom = {};
  const detailParNom = {};
  const groupesNonVides = new Set();

  // Dates de déclaration des lots (lignes repérées par leur étiquette, pas leur position).
  const declarations = { lycee: [null, null, null, null], ext: [null, null, null, null] };
  // Semaines (premier et dernier numéro) de chaque lot : lignes SEM_LYCEE / SEM_EXT, cellules "1-14".
  const semaines = { lycee: [null, null, null, null], ext: [null, null, null, null] };
  for (const row of rows) {
    if (!row) continue;
    const etiquette = (row[COL_EW.DECL_LABEL] || '').toString().trim().toUpperCase();
    if (etiquette === 'SEM_LYCEE' || etiquette === 'SEM_EXT') {
      const cibleSem = etiquette === 'SEM_LYCEE' ? semaines.lycee : semaines.ext;
      for (let l = 0; l < 4; l++) {
        const m = (row[COL_EW.DECL_DEBUT + l] || '').toString().match(/(\d+)\s*-\s*(\d+)/);
        cibleSem[l] = m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : null;
      }
      continue;
    }
    if (etiquette !== 'DECL_LYCEE' && etiquette !== 'DECL_EXT') continue;
    const cible = etiquette === 'DECL_LYCEE' ? declarations.lycee : declarations.ext;
    for (let l = 0; l < 4; l++) {
      // Une vraie date "jj/mm/aaaa" = lot déclaré ; tout autre texte ("À remplir par…") = non déclaré.
      const brut = (row[COL_EW.DECL_DEBUT + l] || '').toString().trim();
      cible[l] = /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(brut) ? parserDateFr(brut) : null;
    }
  }

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length === 0) continue;
    const col0 = (row[0] || '').toString().trim();
    if (!col0) continue;

    if (CLASSES_CONNUES.includes(col0)) {
      // Ligne de la Zone "groupes" : Classe | Groupe | Élèves
      const groupe = row[1];
      // Colonne H (index 7) plutôt que C : contournement d'un bug connu de l'API
      // gviz de Google, qui fige sa détection de structure colonne par colonne lors
      // de son premier accès et ignore ensuite tout contenu ajouté dans une colonne
      // qu'il avait alors vue entièrement vide (cas de la colonne C ici).
      const eleves = row[7];
      if (groupe && eleves && eleves.toString().trim()) {
        groupesNonVides.add(col0 + '|' + parseInt(groupe, 10));
      }
    } else if (col0 !== 'Nom' && col0 !== 'Classe' && col0 !== 'Pivot Maths TB1') {
      // Ligne de la Zone "heures" : Nom | Lot1 | Lot2 | Lot3 | Lot4
      // (on exclut les lignes d'en-tête "Nom"/"Classe" tapées manuellement)
      heuresParNom[col0] = [1, 2, 3, 4].map(c => parseNombreFr(row[c]));
      const statut = (row[COL_EW.STATUT] || '').toString().trim().toUpperCase();
      if (statut === 'I' || statut === 'E') {
        detailParNom[col0] = {
          statut: statut,
          lots: [0, 1, 2, 3].map(l => ({
            parClasse: CLASSES_CONNUES.map((_, i) => parseNombreFr(row[COL_EW.LOT_DEBUT + l * 4 + i])),
            bonus: parseNombreFr(row[COL_EW.BONUS_DEBUT + l]),
          })),
        };
      }
    }
  }

  return {
    pivot: isNaN(pivot) ? null : pivot,
    heuresParNom,
    detailParNom,
    declarations,
    semaines,
    groupesNonVides,
  };
}

/**
 * Retrouve, parmi les clés d'un dictionnaire indexé par nom de khôlleur, celle qui
 * correspond au nom saisi : égalité sans accents ni casse d'abord, puis nom contenu
 * comme mot entier (même logique que la recherche de créneaux).
 */
function trouverCleNom(nom, dictionnaire) {
  const cles = Object.keys(dictionnaire);
  const n = normaliserTexte(nom);
  const exacte = cles.find(c => normaliserTexte(c) === n);
  if (exacte) return exacte;
  const motif = new RegExp('(?:^|\\b)' + nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\b|$)', 'i');
  return cles.find(c => motif.test(c)) || null;
}

function groupeEstNonVide(donneesExportWeb, classe, groupeIndex) {
  return donneesExportWeb.groupesNonVides.has(classe + '|' + groupeIndex);
}



/**
 * Extrait, pour un onglet élève déjà chargé (rows), la liste des noms
 * d'élèves de chaque groupe à partir de la ligne 2 du tableau (index 1,
 * la ligne 1 étant l'en-tête) : une colonne par groupe, à partir de la
 * colonne E (index 4) — même convention de colonnes que les créneaux.
 * Les noms peuvent être séparés par une virgule, un point-virgule ou un
 * retour à la ligne dans la cellule ; on les renvoie normalisés et
 * rejoints par ", " (ex: "Emilie, Charlotte, Paul").
 * Renvoie un objet { groupeIndex: "Emilie, Charlotte, Paul", ... }.
 */
function extraireNomsGroupes(rows) {
  const noms = {};
  const ligneNoms = rows[1]; // ligne 2 réelle de la feuille
  if (!ligneNoms) return noms;

  for (let c = 4; c < ligneNoms.length; c++) {
    const texte = (ligneNoms[c] || '').toString().trim();
    if (!texte) continue;

    const groupeIndex = c - 4 + 1;
    const listeNoms = texte
      .split(/[\n;,]+/)
      .map(n => n.trim())
      .filter(Boolean);

    if (listeNoms.length) {
      noms[groupeIndex] = listeNoms.join(', ');
    }
  }

  return noms;
}

/**
 * Extrait un prénom seul à partir d'un nom complet du type "Prénom NOM" ou
 * "NOM Prénom" (l'ordre varie selon les onglets), le nom de famille étant
 * conventionnellement saisi tout en majuscules dans le tableur. On écarte
 * tous les mots entièrement en majuscules, quelle que soit leur position, ce
 * qui gère à la fois les deux ordres et les prénoms composés
 * ("Jean-Baptiste"). Si aucun mot ne permet cette distinction (nom entier en
 * majuscules, ou au contraire tout en minuscules), on renvoie le texte tel
 * quel plutôt que de risquer de garder le nom de famille par erreur.
 */
function extrairePrenom(nomComplet) {
  const texte = nomComplet.trim();
  const mots = texte.split(/\s+/).filter(Boolean);
  const motsPrenom = mots.filter(mot => {
    const estMajuscule = mot === mot.toUpperCase() && mot !== mot.toLowerCase();
    return !estMajuscule;
  });
  return motsPrenom.length ? motsPrenom.join(' ') : texte;
}

/**
 * Comme extraireNomsGroupes ci-dessus, mais ne renvoie que les prénoms des
 * élèves de chaque groupe, sans le nom de famille (conventionnellement saisi
 * en majuscules dans le tableur). Renvoie un objet
 * { groupeIndex: "Emilie, Charlotte, Paul", ... }.
 */
function extrairePrenomsGroupes(rows) {
  const noms = extraireNomsGroupes(rows);
  const prenoms = {};
  for (const groupeIndex in noms) {
    prenoms[groupeIndex] = noms[groupeIndex]
      .split(', ')
      .map(extrairePrenom)
      .join(', ');
  }
  return prenoms;
}

/**
 * Extrait, à partir de la ligne d'en-tête (ligne 1, index 0) d'un onglet élève,
 * le "sous-groupe informatique" (Gr1 ou Gr2) de chaque groupe de khôlles, quand
 * il est indiqué entre parenthèses dans l'intitulé de la colonne (ex : "Groupe 1
 * (Gr1)"). Les groupes sans mention (ex : "Groupe 8") sont simplement absents du
 * résultat. Renvoie un objet { groupeIndex: "Gr1" | "Gr2", ... }.
 */
function extraireSousGroupeInformatique(rows) {
  const resultat = {};
  const ligneEntete = rows[0];
  if (!ligneEntete) return resultat;

  for (let c = 4; c < ligneEntete.length; c++) {
    const texte = (ligneEntete[c] || '').toString();
    const correspondance = texte.match(/\(Gr\s*(\d+)\)/i);
    if (correspondance) {
      resultat[c - 4 + 1] = 'Gr' + correspondance[1];
    }
  }

  return resultat;
}

/**
 * Formate une date en clé "AAAA-MM-JJ" (utilisée pour indexer les informations
 * par semaine, indépendamment du fuseau horaire ou du format d'affichage).
 */
function formaterCleDate(date) {
  return date.getFullYear() + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

/**
 * Extrait, à partir d'une colonne dédiée de l'onglet (ex : colonne Q en BCPST2,
 * "Quel groupe a informatique à 15h30 le jeudi ?"), le sous-groupe (Gr1 ou Gr2)
 * concerné pour chaque semaine. La valeur est lue sur la ligne où figure la date
 * du lundi (colonne B), quelle que soit sa position dans le bloc de la semaine.
 * Renvoie un objet { "AAAA-MM-JJ": "Gr1" | "Gr2", ... } indexé par le lundi de
 * chaque semaine.
 */
function extraireInformatiqueParSemaine(rows, colonneIndex) {
  const resultat = {};

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;

    const dateLigne = parserDateFr(row[1]);
    if (!dateLigne) continue;

    const valeur = (row[colonneIndex] || '').toString().trim();
    if (/^Gr\s*\d+$/i.test(valeur)) {
      resultat[formaterCleDate(dateLigne)] = valeur.replace(/\s+/g, '');
    }
  }

  return resultat;
}

function formatHeuresParLot(heures) {
  if (!heures) return '';
  return heures.map((h, i) => 'Lot ' + (i + 1) + ' : ' + formatDuree(h)).join(' · ');
}

const N_GROUPES = { TB1: 8, TB2: 7, BCPST1: 10, BCPST2: 8 };

let _compteurCallback = 0;

/**
 * Charge un onglet via le protocole JSONP natif de Google Visualization (gviz).
 * On utilise volontairement une balise <script> dynamique plutôt que fetch() :
 * les URLs gviz de Google Sheets ne renvoient pas d'en-tête CORS, donc fetch()
 * échoue silencieusement dès que la page est hébergée sur un autre domaine que
 * docs.google.com — même si l'URL fonctionne très bien ouverte directement dans
 * le navigateur. Le mode JSONP (chargement via <script>) n'est pas soumis à
 * cette restriction.
 */
/* ------------------------------------------------------------------ */
/* Mode hors ligne : chaque onglet chargé est mémorisé dans le         */
/* téléphone (IndexedDB) ; sans réseau, on affiche la dernière copie.  */
/* Valable pour toutes les pages qui utilisent ce fichier.             */
/* ------------------------------------------------------------------ */

let _promesseBase = null;
let _horsLigne = null;     // { t } : date de la plus ancienne copie utilisée à la place du réseau
let _reseauHS = false;     // le réseau vient d'échouer : on ne réessaie pas à chaque onglet

function baseLocale() {
  if (_promesseBase) return _promesseBase;
  _promesseBase = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open('khollescope', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('onglets'); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch (e) { resolve(null); }
  });
  return _promesseBase;
}

function cleMemoire(nomOnglet) { return SHEET_ID + '|' + nomOnglet; }

async function memoriserOnglet(nomOnglet, rows) {
  const db = await baseLocale();
  if (!db) return;
  try { db.transaction('onglets', 'readwrite').objectStore('onglets').put({ t: Date.now(), rows: rows }, cleMemoire(nomOnglet)); } catch (e) { /* ignoré */ }
}

async function lireOngletMemorise(nomOnglet) {
  const db = await baseLocale();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const r = db.transaction('onglets').objectStore('onglets').get(cleMemoire(nomOnglet));
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => resolve(null);
    } catch (e) { resolve(null); }
  });
}

function noterHorsLigne(t) {
  _horsLigne = { t: _horsLigne ? Math.min(_horsLigne.t, t) : t };
}

/** { t } si au moins un onglet vient de la copie locale (pas de réseau), sinon null. */
function infoHorsLigne() { return _horsLigne; }

function libelleHorsLigne() {
  if (!_horsLigne) return '';
  const d = new Date(_horsLigne.t);
  return '📴 Hors connexion : données enregistrées le ' + formatDateCourte(d) + ' à ' + d.getHours() + 'h' + String(d.getMinutes()).padStart(2, '0') +
    '. Elles ont peut-être changé depuis.';
}

function htmlBandeauHorsLigne() {
  return _horsLigne ? '<div class="bandeau-hors-ligne" role="status">' + escapeHtml(libelleHorsLigne()) + '</div>' : '';
}

function injecterStyleHorsLigne() {
  if (typeof document === 'undefined' || document.getElementById('style-hors-ligne')) return;
  const st = document.createElement('style');
  st.id = 'style-hors-ligne';
  st.textContent = '.bandeau-hors-ligne { margin:.6rem 0; padding:.6rem .8rem; border-radius:10px; background:#FFF1D6; color:#7A4E0B; font-size:.9rem; font-weight:600; line-height:1.4; }';
  document.head.appendChild(st);
}

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('online', () => { _reseauHS = false; });
}

/**
 * Charge un onglet du classeur. En ligne : données fraîches, mémorisées au passage. Sans réseau
 * (ou si le réseau échoue) : dernière copie mémorisée, signalée par infoHorsLigne().
 */
async function chargerOnglet(nomOnglet) {
  const horsReseau = (typeof navigator !== 'undefined' && navigator.onLine === false) || _reseauHS;
  if (horsReseau) {
    const copie = await lireOngletMemorise(nomOnglet);
    if (copie) { noterHorsLigne(copie.t); return copie.rows; }
  }
  try {
    const rows = await chargerOngletReseau(nomOnglet);
    memoriserOnglet(nomOnglet, rows);
    return rows;
  } catch (e) {
    const copie = await lireOngletMemorise(nomOnglet);
    if (copie) {
      _reseauHS = true;
      noterHorsLigne(copie.t);
      return copie.rows;
    }
    throw e;
  }
}

function chargerOngletReseau(nomOnglet) {
  return new Promise((resolve, reject) => {
    const nomCallback = '__khollescope_cb_' + (_compteurCallback++);
    const idScript = nomCallback + '_script';

    const minuteur = setTimeout(() => {
      nettoyer();
      reject(new Error('Délai dépassé pour charger ' + nomOnglet));
    }, 12000);

    function nettoyer() {
      clearTimeout(minuteur);
      delete window[nomCallback];
      const s = document.getElementById(idScript);
      if (s) s.remove();
    }

    window[nomCallback] = function (reponse) {
      nettoyer();
      if (!reponse || reponse.status === 'error') {
        reject(new Error('Réponse invalide pour ' + nomOnglet));
        return;
      }
      try {
        resolve(tableVersLignes(reponse.table));
      } catch (e) {
        reject(e);
      }
    };

	const url = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID +
	  '/gviz/tq?tqx=responseHandler:' + nomCallback +
	  '&headers=0' +
	  '&sheet=' + encodeURIComponent(nomOnglet) +
	  '&_=' + Date.now(); // anti-cache : évite qu'un navigateur mobile (ou le
	  // service worker de la PWA) ne resserve indéfiniment une ancienne réponse
	  // gviz au lieu d'interroger à nouveau Google Sheets.

    const script = document.createElement('script');
    script.id = idScript;
    script.src = url;
    script.onerror = () => {
      nettoyer();
      reject(new Error('Impossible de joindre Google Sheets pour ' + nomOnglet));
    };
    document.head.appendChild(script);
  });
}

/**
 * Convertit la structure {cols, rows} renvoyée par gviz en un tableau de lignes
 * "à plat" (même forme que le CSV qu'on utilisait auparavant : rows[i][j] = valeur
 * texte de la cellule ligne i, colonne j, en partant de la colonne A = index 0).
 */
function tableVersLignes(table) {
  if (!table || !table.rows) return [];
  return table.rows.map(row => {
    if (!row || !row.c) return [];
    return row.c.map(cell => {
      if (!cell) return '';
      // Pour les dates, gviz renvoie souvent v sous forme "Date(2026,8,7)" ; on
      // privilégie le texte formaté (f) quand il existe, sinon la valeur brute.
      if (typeof cell.f === 'string' && cell.f !== '') return cell.f;
      if (cell.v === null || cell.v === undefined) return '';
      return String(cell.v);
    });
  });
}

/**
 * Analyse le texte d'une cellule de créneau. Formats acceptés :
 *  - "Matière\nJour Horaire\nSalle - Nom"   (format complet)
 *  - "Jour Horaire\nSalle - Nom"            (sans matière)
 *  - "Matière\nSalle - Nom"                 (sans horaire)
 *  - "Nom" ou "M. Nom"                       (saisie courte, juste le nom)
 */
function analyserCreneau(texte) {
  if (!texte || !texte.trim()) return null;
  const lignes = texte.split('\n').map(l => l.trim()).filter(Boolean);
  if (lignes.length === 0) return null;

  let matiere = '', horaireLigne = '', salleLigne = '';
  const ressembleHoraire = (s) => /\d{1,2}h|lundi|mardi|mercredi|jeudi|vendredi|samedi/i.test(s);

  if (lignes.length >= 4) {
    matiere = lignes[0];
    horaireLigne = lignes[1];
    salleLigne = lignes[2] + ' - ' + lignes[3];
  } else if (lignes.length === 3) {
    matiere = lignes[0];
    horaireLigne = lignes[1];
    salleLigne = lignes[2];
  } else if (lignes.length === 2) {
    if (ressembleHoraire(lignes[0])) {
      horaireLigne = lignes[0];
      salleLigne = lignes[1];
    } else {
      matiere = lignes[0];
      salleLigne = lignes[1];
    }
  } else {
    salleLigne = lignes[0];
  }

  let salle = salleLigne, nom = '';
  const idxTiret = salleLigne.lastIndexOf('-');
  if (idxTiret !== -1) {
    salle = salleLigne.slice(0, idxTiret).trim();
    nom = salleLigne.slice(idxTiret + 1).trim();
  } else {
    nom = salleLigne.trim();
    salle = '';
  }
  let civilite = '';
  const matchCivilite = nom.match(/^(M\.|Mme|Mr|Mlle)\s*/i);
  if (matchCivilite) {
    civilite = matchCivilite[1];
    const civiliteMinuscule = civilite.toLowerCase().replace('.', '');
    if (civiliteMinuscule === 'm') civilite = 'M.';
    else if (civiliteMinuscule === 'mme') civilite = 'Mme';
    else if (civiliteMinuscule === 'mr') civilite = 'M.';
    else if (civiliteMinuscule === 'mlle') civilite = 'Mlle';
  }
  nom = nom.replace(/^(M\.|Mme|Mr|Mlle)\s*/i, '').trim();

  return { matiere, horaireLigne, salle, nom, civilite, brut: texte };
}

/**
 * Convertit un nombre tel que renvoyé par Google Sheets en paramètres régionaux
 * français (virgule décimale, ex: "1,75") en un nombre JS classique (point).
 * parseFloat seul s'arrêterait au premier caractère non numérique et tronquerait
 * "1,75" en 1 — d'où la nécessité de remplacer la virgule avant conversion.
 */
function parseNombreFr(valeur) {
  if (valeur === null || valeur === undefined) return 0;
  const n = parseFloat(String(valeur).trim().replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

function parserDateFr(s) {
  if (!s) return null;
  s = String(s).trim();
  
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) {
    let annee = parseInt(m[3], 10);
    if (m[3].length === 2) annee += 2000;
    return new Date(annee, parseInt(m[2], 10) - 1, parseInt(m[1], 10));
  }

  const m2 = s.match(/^(\d{1,2})\/(\d{1,2})$/);
	if (m2) {
		const mois = parseInt(m2[2], 10);
		const annee = mois >= 8 ? 2026 : 2027;
		return new Date(annee, mois - 1, parseInt(m2[1], 10));
	  }

  const m3 = s.match(/^Date\((\d{4}),(\d{1,2}),(\d{1,2})/);
  if (m3) return new Date(parseInt(m3[1], 10), parseInt(m3[2], 10), parseInt(m3[3], 10));
  
  return null;
}

function calculerDateCreneau(dateLundi, horaireLigne) {
  if (!dateLundi || !horaireLigne) return dateLundi;

  const texte = horaireLigne
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const jours = [
    { motifs: ['lundi', 'lun'], decalage: 0 },
    { motifs: ['mardi', 'mar'], decalage: 1 },
    { motifs: ['mercredi', 'mer'], decalage: 2 },
    { motifs: ['jeudi', 'jeu'], decalage: 3 },
    { motifs: ['vendredi', 'ven'], decalage: 4 },
    { motifs: ['samedi', 'sam'], decalage: 5 },
  ];

  const jour = jours.find(j =>
    j.motifs.some(motif => new RegExp('\\b' + motif + '\\b').test(texte))
  );

  if (!jour) return dateLundi;

  const dateCreneau = new Date(dateLundi.getTime());
  dateCreneau.setDate(dateCreneau.getDate() + jour.decalage);

  return dateCreneau;
}

function formatBilletDate(date) {
  return {
    jour: JOURS_COURT[date.getDay()],
    numero: date.getDate(),
    mois: MOIS_COURT[date.getMonth()],
  };
}

const MOIS_LONG = ["janvier","février","mars","avril","mai","juin","juillet",
  "août","septembre","octobre","novembre","décembre"];

/**
 * Calcule le libellé d'une semaine ("7 au 11 septembre") à partir de la date du
 * lundi. On calcule ce libellé nous-mêmes plutôt que de faire confiance au texte
 * de la colonne D de la feuille : ce texte est parfois associé à la mauvaise
 * ligne (cellule fusionnée mal placée, saisie décalée...), ce qui provoquait des
 * en-têtes de semaine affichant la mauvaise période — et, par ricochet, une
 * semaine entière qui semblait avoir disparu (son en-tête étant absorbé par la
 * précédente). La date, elle, est fiable : on s'appuie dessus.
 */
function formaterLibelleSemaine(dateLundi) {
  if (!dateLundi) return '';
  const dateVendredi = new Date(dateLundi.getTime());
  dateVendredi.setDate(dateVendredi.getDate() + 4);
  if (dateLundi.getMonth() === dateVendredi.getMonth()) {
    return dateLundi.getDate() + ' au ' + dateVendredi.getDate() + ' ' + MOIS_LONG[dateLundi.getMonth()];
  }
  return dateLundi.getDate() + ' ' + MOIS_LONG[dateLundi.getMonth()] +
    ' au ' + dateVendredi.getDate() + ' ' + MOIS_LONG[dateVendredi.getMonth()];
}

/**
 * Construit la liste des créneaux à partir des lignes CSV d'un onglet élève,
 * pour UN groupe (options.colonneIndex) ou en cherchant un NOM dans toutes les
 * colonnes (options.nomRecherche). options.pivotMathsTB1 (numéro de semaine,
 * optionnel) permet de calculer la durée exacte des khôlles de maths en TB1.
 */
function extraireCreneaux(rows, classeNom, options) {
  const resultats = [];

  // Pré-passe : sur certains onglets, un même "bloc" de semaine est réparti sur
  // plusieurs lignes, et la vraie date (colonne B) n'est PAS forcément sur la
  // même ligne que le numéro de semaine (colonne A) — elle peut arriver une ou
  // plusieurs lignes plus loin, après une partie des créneaux de cette semaine.
  // Un suivi séquentiel naïf (mettre à jour la date "au fil de l'eau" ligne par
  // ligne) date alors à tort les créneaux situés AVANT la ligne-date du bloc
  // avec la date de la semaine PRÉCÉDENTE (décalage d'une semaine en moins).
  // On regroupe donc d'abord les lignes par bloc — un bloc commence à chaque
  // ligne où un numéro de semaine apparaît en colonne A — puis on cherche la
  // date n'importe où dans le bloc, pour l'appliquer rétroactivement à TOUTES
  // les lignes du bloc (y compris celles situées avant la ligne-date elle-même).
  const dateParLigne = new Array(rows.length).fill(null);
  const semaineParLigne = new Array(rows.length).fill(null);
  {
    // Avant le tout premier numéro de semaine (en-têtes, ligne de test...) : on
    // suit la date au fil de l'eau, sans rétro-application, pour ne pas
    // transformer ces lignes en fausses khôlles.
    let r = 0;
    let dateCourante = null;
    for (; r < rows.length; r++) {
      const row = rows[r];
      const numSemaineCell = row ? parseInt(row[0], 10) : NaN;
      if (!isNaN(numSemaineCell) || r >= 2) break;
      const dateCell = row ? parserDateFr(row[1]) : null;
      if (dateCell) dateCourante = dateCell;
      dateParLigne[r] = dateCourante;
    }

    // À partir du premier numéro de semaine : regroupement par bloc, la date
    // pouvant être trouvée n'importe où dans le bloc (voir commentaire plus
    // haut sur le décalage entre ligne "numéro" et ligne "date").
    let indexDebutBloc = r;
    let dateBloc = dateCourante;
    let numSemaineBloc = null;
    for (; r <= rows.length; r++) {
      const row = r < rows.length ? rows[r] : null;
      const numSemaineCell = row ? parseInt(row[0], 10) : NaN;
      const nouveauBloc = r === rows.length || !isNaN(numSemaineCell);

      if (nouveauBloc && r !== indexDebutBloc) {
        for (let i = indexDebutBloc; i < r; i++) {
          dateParLigne[i] = dateBloc;
          semaineParLigne[i] = numSemaineBloc;
        }
        indexDebutBloc = r;
      }
      if (r === rows.length) break;

      if (!isNaN(numSemaineCell)) numSemaineBloc = numSemaineCell;
      const dateCell = row ? parserDateFr(row[1]) : null;
      if (dateCell) dateBloc = dateCell;
    }
  }

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length === 0) continue;

    const derniereDateConnue = dateParLigne[r];
    const dernierNumeroSemaine = semaineParLigne[r];
    if (!derniereDateConnue) continue;

    // 2. Ignorer la ligne si aucune colonne de groupe (index >= 4) n'est présente
    if (row.length < 5) continue;

    const colonnesACheck = options.colonneIndex !== undefined
      ? [options.colonneIndex]
      : row.map((_, i) => i).filter(i => i >= 4);

    for (const c of colonnesACheck) {
      const texte = row[c];
      if (!texte || !texte.trim()) continue;
      if (texte.toUpperCase().includes('VACANCES')) continue;

      const groupeIndex = c - 4 + 1;

      if (!options.nomRecherche && options.exportWeb && !groupeEstNonVide(options.exportWeb, classeNom, groupeIndex)) {
        continue; 
      }

      const creneau = analyserCreneau(texte);
      if (!creneau) continue;

      if (options.nomRecherche) {
        const motif = new RegExp(
          '(?:^|\\b)' + options.nomRecherche.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\b|$)', 'i'
        );
        if (!motif.test(creneau.nom)) continue;
      }

      const item = {
        ...creneau,
        date: calculerDateCreneau(derniereDateConnue, creneau.horaireLigne),
        dateSemaine: new Date(derniereDateConnue.getTime()),
        numeroSemaine: dernierNumeroSemaine,
        libelleSemaine: formaterLibelleSemaine(derniereDateConnue),
        groupeIndex: groupeIndex,
        classe: classeNom,
      };
      item.duree = calculerDuree(item, options.pivotMathsTB1);
      resultats.push(item);
    }
  }
  return resultats;
}

/**
 * Minuscules, sans accents ni espaces superflus (comparaison de prénoms).
 */
function normaliserTexte(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Vrai si la cellule "Élève" de l'onglet Rattrapages désigne ce prénom
 * (égalité, ou prénom contenu comme mot dans la cellule : "Paul" ou
 * "DUPONT Paul"). Un prénom vide ne correspond à rien.
 */
function prenomCorrespond(celluleEleve, prenom) {
  const p = normaliserTexte(prenom);
  const c = normaliserTexte(celluleEleve);
  if (!p || !c) return false;
  return c === p || (' ' + c + ' ').includes(' ' + p + ' ');
}

/**
 * (Pages élèves) Remplit le menu "Mon prénom" avec les prénoms du groupe
 * choisi (ligne 2 de l'onglet) et restaure le choix mémorisé sur cet appareil.
 * Ce choix ne sert qu'à restreindre l'affichage aux rattrapages de cet élève.
 */
function peuplerSelectEleve(selectEleve, rows, groupe, prefixeCle) {
  const noms = extraireNomsGroupes(rows)[groupe];
  const memorise = localStorage.getItem(prefixeCle + groupe) || '';
  selectEleve.innerHTML = '';
  const vide = document.createElement('option');
  vide.value = '';
  vide.textContent = 'Non précisé';
  selectEleve.appendChild(vide);
  if (noms) {
    noms.split(', ').forEach(nom => {
      const prenom = extrairePrenom(nom);
      if (!prenom) return;
      const opt = document.createElement('option');
      opt.value = prenom;
      opt.textContent = prenom;
      selectEleve.appendChild(opt);
    });
  }
  if (Array.from(selectEleve.options).some(o => o.value === memorise)) {
    selectEleve.value = memorise;
  }
}

/**
 * Plage horaire d'un créneau en minutes depuis minuit, d'après son libellé
 * ("Mercredi 14h40-15h40", "13h-14h20"...). Renvoie null si aucune heure n'est
 * lisible ; sans heure de fin, on suppose 1h.
 */
function plageHoraire(horaireLigne) {
  const re = /(\d{1,2})\s*h\s*(\d{2})?/gi;
  const t = String(horaireLigne || '');
  const m = [];
  let x;
  while (m.length < 2 && (x = re.exec(t))) {
    m.push(parseInt(x[1], 10) * 60 + (x[2] ? parseInt(x[2], 10) : 0));
  }
  if (!m.length) return null;
  return { debut: m[0], fin: m.length > 1 ? m[1] : m[0] + 60 };
}

/**
 * Tri chronologique : par jour, puis, le même jour, par heure de début
 * (la plus tôt en haut). Les créneaux sans heure lisible passent en fin de journée.
 */
function comparerCreneaux(a, b) {
  const dj = a.date - b.date;
  if (dj !== 0) return dj;
  const pa = plageHoraire(a.horaireLigne);
  const pb = plageHoraire(b.horaireLigne);
  return (pa ? pa.debut : Infinity) - (pb ? pb.debut : Infinity) || 0;
}

/**
 * (Vue professeur) Un rattrapage qui tombe sur le même jour et à la même
 * heure (créneaux qui se chevauchent) qu'une khôlle normale de la même classe
 * est fusionné avec elle : il n'apparaît plus comme une khôlle en plus, mais
 * comme une mention "Rattrapage : prénom" sur la khôlle existante.
 * Un rattrapage sans khôlle simultanée reste une ligne à part.
 */
function fusionnerRattrapages(items) {
  const normaux = items.filter(i => !i.rattrapage);
  const restants = [];
  for (const r of items.filter(i => i.rattrapage)) {
    const pr = plageHoraire(r.horaireLigne);
    const cible = pr && normaux.find(n => {
      if (n.classe !== r.classe || estReporte(n)) return false;
      if (formaterCleDate(n.date) !== formaterCleDate(r.date)) return false;
      const pn = plageHoraire(n.horaireLigne);
      return pn && pn.debut < pr.fin && pr.debut < pn.fin;
    });
    if (cible) {
      (cible.rattrapagesFusionnes = cible.rattrapagesFusionnes || [])
        .push({ eleve: r.eleve, groupeIndex: r.groupeIndex });
    } else {
      restants.push(r);
    }
  }
  return normaux.concat(restants);
}

/**
 * Charge l'onglet "Rattrapages" : khôlles rattrapées à titre individuel (élève
 * absent, déplacé, etc.) qui ne figurent PAS dans les colonnes de groupe du
 * colloscope. Colonnes attendues (toutes en "Texte brut", ligne 1 = en-têtes) :
 *   A Classe | B Groupe | C Élève (prénom) | D Date (jj/mm/aaaa) |
 *   E Matière | F Horaire (ex : 15h30-17h) | G Salle | H Khôlleur
 * Filtres facultatifs : options.classe, options.groupe, options.eleve (vue
 * élève : si un prénom est choisi, seuls les rattrapages de cet élève sont
 * renvoyés ; prénom vide ("Non précisé") = tous les rattrapages du groupe) ou
 * options.nomRecherche (vue professeur : recherche dans la colonne Khôlleur).
 * L'onglet est facultatif : en cas d'erreur on renvoie [] pour ne jamais
 * empêcher l'affichage du planning normal. Les lignes d'en-tête ou incomplètes
 * sont ignorées d'elles-mêmes (la date n'y est pas lisible).
 */
async function chargerRattrapages(options) {
  options = options || {};
  let rows;
  try {
    rows = await chargerOnglet(ONGLET_RATTRAPAGES);
  } catch (e) {
    console.error(e);
    return [];
  }

  const motif = options.nomRecherche
    ? new RegExp('(?:^|\\b)' + options.nomRecherche.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\b|$)', 'i')
    : null;
  const resultats = [];
  const dejaVus = new Set(); // une ligne saisie deux fois dans le tableur n'apparaît qu'une fois

  for (const row of rows) {
    if (!row) continue;
    const cell = (i) => (row[i] === undefined || row[i] === null ? '' : String(row[i]).trim());

    const classe = cell(0).toUpperCase();
    const groupe = parseInt(cell(1), 10);
    const eleve = cell(2);
    const date = parserDateFr(cell(3));
    const matiere = cell(4);
    const horaire = cell(5);
    const salle = cell(6);
    const kholleur = cell(7);

    if (!date || isNaN(groupe) || !CLASSES_CONNUES.includes(classe)) continue;
    if (options.classe && classe !== options.classe) continue;
    if (options.groupe && groupe !== options.groupe) continue;
    if (motif && !motif.test(kholleur)) continue;
    if (options.eleve && !prenomCorrespond(eleve, options.eleve)) continue;

    const cleDoublon = [classe, groupe, normaliserTexte(eleve), formaterCleDate(date),
      normaliserTexte(horaire), normaliserTexte(kholleur)].join('|');
    if (dejaVus.has(cleDoublon)) continue;
    dejaVus.add(cleDoublon);

    let nom = kholleur, civilite = '';
    const mc = nom.match(/^(M\.|Mme|Mr|Mlle)\s*/i);
    if (mc) {
      const c = mc[1].toLowerCase().replace('.', '');
      civilite = c === 'mme' ? 'Mme' : c === 'mlle' ? 'Mlle' : 'M.';
      nom = nom.slice(mc[0].length).trim();
    }

    const lundi = new Date(date.getTime());
    lundi.setDate(lundi.getDate() - ((lundi.getDay() + 6) % 7));

    resultats.push({
      matiere: matiere,
      horaireLigne: horaire,
      salle: salle,
      nom: nom,
      civilite: civilite,
      brut: [matiere, horaire, salle + ' - ' + kholleur].join('\n'),
      date: date,
      dateSemaine: lundi,
      numeroSemaine: null,
      libelleSemaine: formaterLibelleSemaine(lundi),
      groupeIndex: groupe,
      classe: classe,
      duree: 0,
      rattrapage: true,
      eleve: eleve,
    });
  }
  return resultats;
}

/**
 * Durée d'une khôlle en heures : 1h par défaut, sauf Maths en TB1 où elle dépend
 * de la semaine pivot (0h45 avant, 1h30 à partir de cette semaine), reproduisant
 * la même règle que le fichier Excel (Bilan lot 1!L13).
 */
function calculerDuree(item, pivotMathsTB1) {
  if (!estMathsTB1(item) || !pivotMathsTB1 || !item.numeroSemaine) return 1;
  return item.numeroSemaine < pivotMathsTB1 ? 0.75 : 1.5;
}

function formatDuree(heures) {
  // Arrondi direct à la minute (pas d'arrondi intermédiaire au dixième d'heure,
  // qui décalait à tort des durées exactes comme 0.75h/45min vers 0.8h/48min).
  const minutes = Math.round(heures * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return m + ' min';
  if (m === 0) return h + 'h';
  return h + 'h' + String(m).padStart(2, '0');
}

function estMathsTB1(item) {
  return item.classe === 'TB1' && /math/i.test(item.matiere);
}

const MOTIF_REPORTE = /\breport(é|ée|e|ee)?(?=[\s\-–]|$)/i;

function estReporte(item) {
  return MOTIF_REPORTE.test(item.brut || '');
}

/**
 * Retire la mention "reporté/reportée/..." (et un éventuel tiret orphelin
 * laissé autour) du texte brut d'un créneau reporté, pour n'afficher que ce
 * qui reste — en préservant la structure en lignes d'origine (matière/horaire/
 * salle-nom), pour que analyserCreneau() puisse encore la décomposer normalement
 * si le créneau reporté contenait un texte complet plutôt qu'une simple initiale.
 */
function nettoyerTexteReporte(brut) {
  return (brut || '')
    .split('\n')
    .map(ligne => {
      let l = ligne.replace(MOTIF_REPORTE, ' ');
      l = l.replace(/^[\s\-–]+|[\s\-–]+$/g, '');
      return l.replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean)
    .join('\n');
}

// Palette par matière (vue élève) — distincte et lisible, indépendante des
// couleurs de classe utilisées côté professeur. Couleurs choisies/ajustées pour
// garantir un contraste suffisant (WCAG AA, ratio >= 4.5:1) avec du texte blanc.
const PALETTE_MATIERES = {
  maths: '#3D6EA5',
  physique: '#A0692E',
  pc: '#A0692E',
  svt: '#478356',
  btk: '#7A5C9E',
  anglais: '#B5483F',
  français: '#89752F',
  francais: '#89752F',
  géo: '#527D7D',
  geo: '#527D7D',
  info: '#6B6B6B',
};
const COULEUR_MATIERE_DEFAUT = '#8A8478';

function couleurMatiere(matiere) {
  if (!matiere) return COULEUR_MATIERE_DEFAUT;
  const cle = matiere.trim().toLowerCase();
  return PALETTE_MATIERES[cle] || COULEUR_MATIERE_DEFAUT;
}

// Palette par classe (vue professeur) — reprend les teintes déjà utilisées
// dans le classeur Excel, légèrement ajustées pour le contraste avec texte blanc.
const PALETTE_CLASSES = {
  TB1: '#4A6FA5',
  TB2: '#4C7C59',
  BCPST1: '#B1621C',
  BCPST2: '#6B4E71',
};

function couleurClasse(classe) {
  return PALETTE_CLASSES[classe] || COULEUR_MATIERE_DEFAUT;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function afficherChargement(zoneResultats) {
  zoneResultats.innerHTML =
    '<div class="etat"><div class="spinner" role="status" aria-label="Chargement"></div>Recherche du planning…</div>';
}

function afficherErreur(zoneResultats, message) {
  zoneResultats.innerHTML = '<div class="etat erreur">' + escapeHtml(message) + '</div>';
}

/* ------------------------------------------------------------------ */
/* Programmes de khôlle : lien (Cahier de prépa, Drive…) saisi par le  */
/* professeur, affiché sur les cartes de la classe, de la semaine et   */
/* de la matière correspondantes (onglet « Programmes » du classeur).  */
/* ------------------------------------------------------------------ */

let _programmes = null;          // null tant que non chargé
let _promesseProgrammes = null;

function lienProgrammeValide(url) {
  return /^https:\/\/[^\s"'<>]+$/i.test(String(url || ''));
}

function cleProgramme(classe, semaine, matiere) {
  return String(classe).toUpperCase() + '|' + Number(semaine) + '|' + normaliserTexte(matiere || '');
}

/** Charge (une seule fois) la liste des programmes ; en cas de problème, liste vide et page inchangée. */
function chargerProgrammes() {
  if (_promesseProgrammes) return _promesseProgrammes;
  _promesseProgrammes = chargerOnglet(ONGLET_PROGRAMMES).then((rows) => {
    const liste = [];
    for (const row of rows) {
      if (!row) continue;
      const c = (i) => (row[i] === undefined || row[i] === null ? '' : String(row[i]).trim());
      const classe = c(0).toUpperCase();
      const semaine = parseInt(c(1), 10);
      // Lignes incomplètes, en-tête ou feuille de repli (onglet absent) : ignorées.
      if (!CLASSES_CONNUES.includes(classe) || isNaN(semaine) || !c(2) || !lienProgrammeValide(c(3))) continue;
      liste.push({ classe: classe, semaine: semaine, matiere: c(2), lien: c(3), texte: c(4), auteur: c(5) });
    }
    _programmes = liste;
    return liste;
  }).catch((e) => {
    console.error(e);
    _programmes = [];
    return [];
  });
  return _promesseProgrammes;
}

function programmeDe(classe, semaine, matiere) {
  const cle = cleProgramme(classe, semaine, matiere);
  return (_programmes || []).find(p => cleProgramme(p.classe, p.semaine, p.matiere) === cle) || null;
}

/** Met à jour la liste en mémoire juste après un enregistrement (lien vide = suppression). */
function majProgrammeLocal(classe, semaine, matiere, lien, texte, auteur) {
  const cle = cleProgramme(classe, semaine, matiere);
  _programmes = (_programmes || []).filter(p => cleProgramme(p.classe, p.semaine, p.matiere) !== cle);
  if (lien) _programmes.push({ classe: String(classe).toUpperCase(), semaine: Number(semaine), matiere: matiere, lien: lien, texte: texte || '', auteur: auteur || '' });
  _promesseProgrammes = Promise.resolve(_programmes);
  remplirProgrammes(document);
}

function injecterStyleProgramme() {
  if (document.getElementById('style-programme')) return;
  const st = document.createElement('style');
  st.id = 'style-programme';
  st.textContent =
    '.billet-programme:empty { display:none; }' +
    '.billet-programme { margin-top:.5rem; display:flex; flex-direction:column; gap:.2rem; }' +
    '.lien-programme { display:inline-block; align-self:flex-start; padding:.4rem .75rem; border-radius:999px; background:#E8EEF6; color:#1F3F6B; font-weight:700; font-size:.88rem; text-decoration:none; min-height:36px; box-sizing:border-box; line-height:1.6; }' +
    '.lien-programme:focus-visible { outline:3px solid #C99A3D; outline-offset:2px; }' +
    '.texte-programme { font-size:.85rem; color:#5E5A50; }';
  document.head.appendChild(st);
}

/** Remplit les emplacements « programme » des cartes affichées dans `racine`. */
function remplirProgrammes(racine) {
  const index = {};
  (_programmes || []).forEach(p => { index[cleProgramme(p.classe, p.semaine, p.matiere)] = p; });
  racine.querySelectorAll('[data-prog-cle]').forEach((el) => {
    const p = index[el.getAttribute('data-prog-cle')];
    if (!p || !lienProgrammeValide(p.lien)) { el.innerHTML = ''; return; }
    el.innerHTML = '<a class="lien-programme" href="' + escapeHtml(p.lien) + '" target="_blank" rel="noopener noreferrer">📄 Programme de khôlle</a>' +
      (p.texte ? '<span class="texte-programme">' + escapeHtml(p.texte) + '</span>' : '');
  });
}

function activerProgrammes(racine) {
  if (!racine.querySelector('[data-prog-cle]')) return;
  injecterStyleProgramme();
  if (_programmes !== null) { remplirProgrammes(racine); return; }
  chargerProgrammes().then(() => remplirProgrammes(racine));
}

/**
 * Jours fériés légaux en France métropolitaine (hors Alsace-Moselle) : fêtes fixes et fêtes
 * mobiles calculées à partir de Pâques (algorithme de Meeus/Jones/Butcher).
 */
function datePaques(an) {
  const a = an % 19, b = Math.floor(an / 100), c = an % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31);
  const jour = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(an, mois - 1, jour);
}

const _cacheJoursFeries = {};
function joursFeries(an) {
  if (_cacheJoursFeries[an]) return _cacheJoursFeries[an];
  const cle = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  const apresPaques = (n) => { const d = datePaques(an); d.setDate(d.getDate() + n); return d; };
  const liste = [
    [new Date(an, 0, 1), 'Jour de l’an'],
    [apresPaques(1), 'Lundi de Pâques'],
    [new Date(an, 4, 1), 'Fête du Travail'],
    [new Date(an, 4, 8), 'Victoire 1945'],
    [apresPaques(39), 'Ascension'],
    [apresPaques(50), 'Lundi de Pentecôte'],
    [new Date(an, 6, 14), 'Fête nationale'],
    [new Date(an, 7, 15), 'Assomption'],
    [new Date(an, 10, 1), 'Toussaint'],
    [new Date(an, 10, 11), 'Armistice 1918'],
    [new Date(an, 11, 25), 'Noël'],
  ];
  const table = {};
  liste.forEach(([d, nom]) => { table[cle(d)] = nom; });
  _cacheJoursFeries[an] = table;
  return table;
}

/** Nom du jour férié correspondant à cette date, ou '' si ce n'est pas un jour férié. */
function nomJourFerie(date) {
  if (!date) return '';
  return joursFeries(date.getFullYear())[date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate()] || '';
}

function injecterStyleJoursFeries() {
  if (document.getElementById('style-jours-feries')) return;
  const st = document.createElement('style');
  st.id = 'style-jours-feries';
  st.textContent =
    '.billet.ferie { outline:2px solid #E0A93B; }' +
    '.bandeau-ferie { margin-top:.5rem; padding:.45rem .65rem; border-radius:8px; background:#FFF1D6; color:#7A4E0B; font-size:.85rem; font-weight:600; line-height:1.35; }' +
    '.btn-ferie { display:block; margin-top:.45rem; min-height:44px; padding:.5rem .9rem; border-radius:10px; border:2px solid #7A4E0B; background:#fff; color:#7A4E0B; font:inherit; font-weight:700; cursor:pointer; }';
  document.head.appendChild(st);
}

function afficherResultats(zoneResultats, items, sousTitre, options) {
  options = options || {};
  if (options.signalerJoursFeries !== false) injecterStyleJoursFeries();
  injecterStyleHorsLigne();

  if (items.length === 0) {
    zoneResultats.innerHTML =
      '<div class="etat">Aucune khôlle trouvée pour le moment.<br>Le planning sera mis à jour au fil de l\'année.</div>';
    return;
  }

  items.sort(comparerCreneaux);

  const aujourdHui = new Date();
  aujourdHui.setHours(0, 0, 0, 0);

  // Une semaine est considérée comme passée lorsque son vendredi est passé.
  // Cela permet de continuer à afficher les khôlles restantes d'une semaine
  // en cours, même si son lundi ou son mardi est déjà passé.
  function semaineEstPassee(item) {
    const debut = item.dateSemaine || item.date;
    const fin = new Date(debut.getTime());
    fin.setDate(fin.getDate() + 4);
    fin.setHours(23, 59, 59, 999);
    return fin < aujourdHui;
  }

  // On conserve l'ensemble des items, mais on n'affiche par défaut que
  // ceux appartenant à une semaine encore en cours ou à venir.
  const itemsFuturs = items.filter(item => !semaineEstPassee(item));
  const itemsPasses = items.filter(item => semaineEstPassee(item));

  let afficherAnciens = false;

  function construireAffichage() {
    const itemsAffiches = afficherAnciens
      ? items
      : itemsFuturs;

    let html =
      (options.bandeauHorsLigne !== false ? htmlBandeauHorsLigne() : '') +
      '<div class="resultats-entete"><h2>' + escapeHtml(sousTitre) + '</h2>' +
      '<span class="compte">' + itemsAffiches.length +
      (itemsAffiches.length > 1 ? ' khôlles' : ' khôlle') +
      '</span></div>';

    // Bouton permettant de faire apparaître les semaines passées.
    if (itemsPasses.length > 0) {
      html +=
        '<button type="button" class="btn-semaines-passees" id="btn-semaines-passees">' +
        (afficherAnciens
          ? 'Masquer les semaines précédentes'
          : 'Afficher les semaines précédentes') +
        '</button>';
    }

    let derniereSemaineAffichee = null;
    let idSemaineCourante = null;
    let semaineCouranteTrouvee = false;

    for (const item of itemsAffiches) {
      const d = formatBilletDate(item.date);
      const isMathsTB1 = estMathsTB1(item);
      const reporte = estReporte(item);
      const afficherClasseGroupe = options.afficherClasseGroupe !== false;
      const afficherNomProf = options.afficherNomProf !== false;

      if (item.libelleSemaine &&
          item.libelleSemaine !== derniereSemaineAffichee) {

        let idAttribut = '';

        const debutDeSemaine = item.dateSemaine || item.date;
        const finDeSemaine = new Date(debutDeSemaine.getTime());
        finDeSemaine.setDate(finDeSemaine.getDate() + 4);

        if (!semaineCouranteTrouvee && finDeSemaine >= aujourdHui) {
          idSemaineCourante = 'semaine-courante';
          idAttribut = ' id="' + idSemaineCourante + '"';
          semaineCouranteTrouvee = true;
        }

        let infoInformatique = '';
        if (options.informatiqueParSemaine && options.sousGroupeInformatique) {
          const grDeLaSemaine =
            options.informatiqueParSemaine[formaterCleDate(debutDeSemaine)];
          if (grDeLaSemaine) {
            const horaire = grDeLaSemaine === options.sousGroupeInformatique
              ? '15h30'
              : '16h30';
			const AP = grDeLaSemaine === options.sousGroupeInformatique
              ? ' et AP SVT mercredi'
              : ' et pas AP SVT';
            infoInformatique =
              ' <span class="entete-semaine-info"> Informatique, jeudi à ' +
              horaire + AP + '</span>' ;
          }
        }

        html +=
          '<div class="entete-semaine"' + idAttribut + '>' +
          escapeHtml(item.libelleSemaine) +
          infoInformatique +
          '</div>';

        derniereSemaineAffichee = item.libelleSemaine;
      }

      const couleurAccent = afficherClasseGroupe
        ? couleurClasse(item.classe)
        : couleurMatiere(item.matiere);

      const donneesAffichees = reporte
        ? (analyserCreneau(nettoyerTexteReporte(item.brut)) || {})
        : item;

      const nomsGroupe =
        options.nomsGroupesParClasse && item.classe
          ? options.nomsGroupesParClasse[item.classe] &&
            options.nomsGroupesParClasse[item.classe][item.groupeIndex]
          : null;

      const titrePrincipal =
        afficherClasseGroupe && item.classe
          ? (item.rattrapage
              ? item.classe + ' – Rattrapage (' + item.eleve + ', groupe ' + item.groupeIndex + ')'
              : item.classe + ' – Groupe ' + item.groupeIndex +
                (nomsGroupe ? ' (' + nomsGroupe + ')' : ''))
          : (donneesAffichees.matiere ||
             (reporte ? '' : 'Khôlle'));

      // Jour férié : la khôlle (ou le rattrapage) est à déplacer, sauf si elle est déjà reportée.
      const nomFerie = (!reporte && options.signalerJoursFeries !== false) ? nomJourFerie(item.date) : '';

      html +=
        '<article class="billet' +
        (isMathsTB1 ? ' maths-tb1' : '') +
        (reporte ? ' reporte' : '') +
        (nomFerie ? ' ferie' : '') +
        '" style="border-left-color:' + couleurAccent + ';">' +

        (reporte
          ? '<span class="tampon-reporte">Reportée</span>'
          : '') +

        '<div class="billet-heure" style="background:' +
        couleurAccent + ';">' +
        '<span class="jour">' + d.jour + '</span>' +
        '<span class="date">' + d.numero + '</span>' +
        '<span class="mois">' + d.mois + '</span>' +
        '</div>' +

        '<div class="billet-corps">' +

        (titrePrincipal
          ? '<div class="billet-matiere">' +
            escapeHtml(titrePrincipal) +
            '</div>'
          : '') +

        '<div class="billet-details">' +

        (item.rattrapage
          ? '<span>🔁 Rattrapage' +
            (!afficherClasseGroupe && item.eleve ? ' – ' + escapeHtml(item.eleve) : '') +
            '</span>'
          : '') +

        (item.rattrapagesFusionnes
          ? item.rattrapagesFusionnes.map(x =>
              '<span style="font-weight:600;">🔁 Rattrapage : ' + escapeHtml(x.eleve) +
              ' (groupe ' + x.groupeIndex + ')</span>').join('')
          : '') +

        (donneesAffichees.horaireLigne
          ? '<span>🕐 ' +
            escapeHtml(
              donneesAffichees.horaireLigne
                .replace(
                  /^(lundi|mardi|mercredi|jeudi|vendredi|samedi)\s*/i,
                  ''
                )
                .trim()
            ) +
            '</span>'
          : '') +

        (!reporte && item.duree
          ? '<span>⏱ ' + formatDuree(item.duree) + '</span>'
          : '') +

        (donneesAffichees.salle
          ? '<span>📍 ' +
            escapeHtml(donneesAffichees.salle) +
            '</span>'
          : '') +

        (afficherClasseGroupe && donneesAffichees.matiere
          ? '<span>' +
            escapeHtml(donneesAffichees.matiere) +
            '</span>'
          : '') +

        (!afficherClasseGroupe &&
         afficherNomProf &&
         donneesAffichees.nom
          ? '<span>👤 ' +
            escapeHtml(
              (donneesAffichees.civilite
                ? donneesAffichees.civilite + ' '
                : '') +
              donneesAffichees.nom
            ) +
            '</span>'
          : '') +

        '</div>' +

        (!reporte &&
         !item.rattrapage &&
         isMathsTB1 &&
         !item.duree
          ? '<span class="badge-maths">Durée variable selon la semaine</span>'
          : '') +

        (!reporte && !item.rattrapage && options.afficherProgrammes !== false && item.matiere &&
         item.numeroSemaine !== null && item.numeroSemaine !== undefined && item.classe
          ? '<div class="billet-programme" data-prog-cle="' + escapeHtml(cleProgramme(item.classe, item.numeroSemaine, item.matiere)) + '"></div>'
          : '') +

        (nomFerie
          ? '<div class="bandeau-ferie" role="note">⚠ Jour férié (' + escapeHtml(nomFerie) + ') : ' +
            (item.rattrapage ? 'ce rattrapage doit être déplacé.' : 'cette khôlle doit être déplacée.') + '</div>' +
            (options.surDeplacerFerie && !item.rattrapage
              ? '<button type="button" class="btn-ferie" data-ferie="' + itemsAffiches.indexOf(item) + '">Déplacer cette khôlle</button>'
              : '')
          : '') +

        '</div>' +
        '</article>';
    }

    zoneResultats.innerHTML = html;
    if (options.afficherProgrammes !== false) activerProgrammes(zoneResultats);

    if (options.surDeplacerFerie) {
      zoneResultats.querySelectorAll('button.btn-ferie').forEach(b => {
        b.addEventListener('click', () => options.surDeplacerFerie(itemsAffiches[Number(b.dataset.ferie)]));
      });
    }

    const bouton = document.getElementById('btn-semaines-passees');

    if (bouton) {
      bouton.addEventListener('click', () => {
        afficherAnciens = !afficherAnciens;
        construireAffichage();

        // Lorsque l'on réaffiche les anciennes semaines, on revient en haut
        // de la zone des résultats plutôt que de perturber la position actuelle.
        if (afficherAnciens) {
          zoneResultats.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          });
        }
      });
    }

    // Défilement automatique vers la semaine en cours uniquement lors du
    // premier affichage normal.
    if (!afficherAnciens && idSemaineCourante) {
      const cible = document.getElementById(idSemaineCourante);

      if (cible) {
        setTimeout(() => {
          cible.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          });
        }, 50);
      }
    }
  }

  construireAffichage();
}


/**
 * Heures au format court, 0 inclus (formatDuree renverrait "0 min").
 */
function formatHeuresBilan(h) {
  if (Math.abs(h) < 1 / 120) return '0h';
  return formatDuree(h);
}

function formatHeuresSignees(h) {
  return (h < 0 ? '−' : '+') + formatHeuresBilan(Math.abs(h));
}

function formatDateCourte(d) {
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

const MOIS_ABREGE = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const JOURS_ABREGE = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

function formatJourMois(d) {
  return d.getDate() + ' ' + MOIS_ABREGE[d.getMonth()];
}

/**
 * Table { numéro de semaine : lundi } fiable pour tout le colloscope.
 * La date d'une khôlle est lue dans la colonne B de chaque onglet : elle peut être absente (blocs de
 * vacances) ou périmée, ce qui donnait parfois à une semaine la date de la précédente. On fait donc voter
 * les quatre classes (une voix par classe), on ne garde que des lundis, et on impose que les dates
 * croissent avec le numéro de semaine : une date qui ne dépasse pas celle de la semaine précédente est écartée.
 */
function construireLundisParSemaine(rowsParClasse) {
  const votes = {};
  for (const classe of CLASSES_CONNUES) {
    const rows = rowsParClasse[classe];
    if (!rows) continue;
    const vues = new Set();
    for (const it of extraireCreneaux(rows, classe, {})) {
      const n = it.numeroSemaine;
      const d = it.dateSemaine;
      if (n === null || n === undefined || !d || d.getDay() !== 1) continue;
      const cle = n + '|' + d.getTime();
      if (vues.has(cle)) continue;
      vues.add(cle);
      votes[n] = votes[n] || {};
      votes[n][d.getTime()] = votes[n][d.getTime()] || { date: d, voix: 0 };
      votes[n][d.getTime()].voix++;
    }
  }
  const lundis = {};
  let prec = null;
  Object.keys(votes).map(Number).sort((a, b) => a - b).forEach((n) => {
    const candidats = Object.values(votes[n])
      .filter(c => !prec || (c.date.getTime() > prec.getTime() && c.date.getTime() - prec.getTime() <= 35 * 86400000))
      .sort((a, b) => b.voix - a.voix || a.date - b.date);
    if (candidats.length) { lundis[n] = candidats[0].date; prec = lundis[n]; }
  });
  return lundis;
}

/** Lundi d'une semaine ; si elle n'a aucune khôlle dans le colloscope, estimé à partir de la précédente connue. */
function lundiDeSemaine(lundis, n) {
  if (lundis[n]) return lundis[n];
  let m = n - 1;
  while (m >= 1 && !lundis[m]) m--;
  if (m < 1) return null;
  const d = new Date(lundis[m].getTime());
  d.setDate(d.getDate() + 7 * (n - m));
  return d;
}

/**
 * Période d'un lot (« Du 7 sept. au 18 déc. ») à partir de ses numéros de semaines
 * [premier, dernier] et de la table { numéroSemaine: lundi }. La date de fin est le vendredi
 * de la dernière semaine.
 */
function formatPeriodeLot(semaine, lundis) {
  if (!semaine) return '';
  const debut = lundiDeSemaine(lundis, semaine[0]);
  const fin = lundiDeSemaine(lundis, semaine[1]);
  if (!debut || !fin) return 'Semaines ' + semaine[0] + ' à ' + semaine[1];
  const vendredi = new Date(fin.getTime());
  vendredi.setDate(vendredi.getDate() + 4);
  return 'Du ' + formatJourMois(debut) + ' au ' + formatJourMois(vendredi);
}

/**
 * (Onglet Bilan de prof.html) Un menu déroulant par lot : heures du lot, période
 * (du … au …), mention « Lot déclaré » si sa date de déclaration est renseignée dans le
 * tableur (colonne L pour les professeurs du lycée, M pour les extérieurs) ou « En cours »
 * pour le premier lot non déclaré. Chaque lot se déplie en classes (TB1, TB2, BCPST1,
 * BCPST2) ; chaque classe se déplie à son tour en liste datée des khôlles, pour vérifier le
 * décompte. donnees = { items: créneaux du khôlleur (extraireCreneaux),
 * lundisParSemaine: { n° de semaine : lundi } }.
 */
function afficherBilan(zone, nom, exportWeb, donnees) {
  donnees = donnees || {};
  const items = donnees.items || [];
  const lundis = donnees.lundisParSemaine || {};

  const cle = trouverCleNom(nom, exportWeb.heuresParNom);
  if (!cle) {
    zone.innerHTML = '<div class="etat">Aucun bilan trouvé pour « ' + escapeHtml(nom) +
      ' ». Vérifiez l\'orthographe du nom de famille.</div>';
    return;
  }
  const heures = exportWeb.heuresParNom[cle];
  const detail = exportWeb.detailParNom && exportWeb.detailParNom[cle];
  const exterieur = detail && detail.statut === 'E';
  const datesDecl = detail ? (exterieur ? exportWeb.declarations.ext : exportWeb.declarations.lycee) : null;
  const semaines = detail && exportWeb.semaines ? (exterieur ? exportWeb.semaines.ext : exportWeb.semaines.lycee) : null;
  const listesDispo = !!(semaines && semaines.some(Boolean));
  const lotCourant = datesDecl ? datesDecl.findIndex(d => !d) : -1;

  // Répartition des khôlles par lot (selon les semaines du lot) puis par classe.
  const parLotClasse = [{}, {}, {}, {}];
  if (listesDispo) {
    for (const it of items) {
      if (it.rattrapage || it.numeroSemaine === null || it.numeroSemaine === undefined) continue;
      const l = semaines.findIndex(s => s && it.numeroSemaine >= s[0] && it.numeroSemaine <= s[1]);
      if (l < 0) continue;
      (parLotClasse[l][it.classe] = parLotClasse[l][it.classe] || []).push(it);
    }
  }

  let html = '';
  if (detail) {
    html += '<p class="bilan-statut">' + (exterieur ? 'Intervenant extérieur' : 'Professeur du lycée') + '</p>';
  }

  html += '<div class="bilan-lots">';
  for (let l = 0; l < 4; l++) {
    const dateDecl = datesDecl ? datesDecl[l] : null;
    const courant = l === lotCourant;
    let badge = '';
    if (dateDecl) badge = '<span class="badge-declare">✔ Lot déclaré le ' + formatDateCourte(dateDecl) + '</span>';
    else if (courant) badge = '<span class="badge-courant">En cours</span>';
    const periode = semaines ? formatPeriodeLot(semaines[l], lundis) : '';

    html += '<div class="bilan-lot' + (courant ? ' courant' : '') + '">';
    if (!detail) {
      // Repli : colonnes détaillées pas encore ajoutées dans "Export Web" → totaux seuls.
      html += '<div class="bilan-lot-entete statique"><span class="lot-nom">Lot ' + (l + 1) +
        '</span><span class="lot-heures">' + formatHeuresBilan(heures[l]) + '</span></div></div>';
      continue;
    }
    html += '<button type="button" class="toggle bilan-lot-entete" aria-expanded="' + (courant ? 'true' : 'false') +
      '" aria-controls="bilan-corps-' + l + '">' +
      '<span class="lot-nom">Lot ' + (l + 1) + '</span>' + badge +
      '<span class="lot-heures">' + formatHeuresBilan(heures[l]) + '</span>' +
      '<span class="chevron" aria-hidden="true">›</span>' +
      (periode ? '<span class="lot-periode">' + escapeHtml(periode) + '</span>' : '') +
      '</button>';
    html += '<div class="bilan-lot-corps" id="bilan-corps-' + l + '"' + (courant ? '' : ' hidden') + '>';

    CLASSES_CONNUES.forEach((classe, i) => {
      const h = detail.lots[l].parClasse[i];
      const nul = Math.abs(h) < 1 / 120;
      const liste = (parLotClasse[l][classe] || []).slice().sort(comparerCreneaux);
      const valides = liste.filter(it => !estReporte(it));
      const somme = valides.reduce((a, it) => a + (it.duree || 0), 0);
      const ecart = h - somme;
      const depliable = listesDispo && (liste.length > 0 || !nul);
      const id = 'bilan-classe-' + l + '-' + i;
      const nb = valides.length;

      const entete =
        '<span class="pastille" style="background:' + couleurClasse(classe) + ';"></span>' +
        '<span class="classe-nom">' + classe + '</span>' +
        (listesDispo && nb ? '<span class="classe-nb">' + nb + (nb > 1 ? ' khôlles' : ' khôlle') + '</span>' : '') +
        '<span class="classe-heures">' + formatHeuresBilan(h) + '</span>';

      html += '<div class="bilan-classe-bloc' + (nul && !liste.length ? ' vide' : '') + '">';
      if (!depliable) {
        html += '<div class="bilan-classe-entete statique">' + entete + '</div>';
      } else {
        html += '<button type="button" class="toggle bilan-classe-entete" aria-expanded="false" aria-controls="' + id + '">' +
          entete + '<span class="chevron" aria-hidden="true">›</span></button>';
        html += '<div class="bilan-classe-corps" id="' + id + '" hidden>';
        if (liste.length) {
          html += '<ul class="bilan-dates">';
          for (const it of liste) {
            const rep = estReporte(it);
            const horaire = (it.horaireLigne || '').replace(/^(lundi|mardi|mercredi|jeudi|vendredi|samedi)\s*/i, '').trim();
            const infos = [horaire, 'groupe ' + it.groupeIndex, it.matiere].filter(Boolean).join(' · ');
            html += '<li class="' + (rep ? 'reportee' : '') + '">' +
              '<span class="kd">' + JOURS_ABREGE[it.date.getDay()] + ' ' + formatJourMois(it.date) + '</span>' +
              '<span class="kh">' + (rep ? 'Reportée' : formatHeuresBilan(it.duree || 0)) + '</span>' +
              '<span class="kinfo">' + escapeHtml(infos) + '</span></li>';
          }
          html += '</ul>';
          html += '<div class="bilan-somme"><span>Total des khôlles listées</span><strong>' + formatHeuresBilan(somme) + '</strong></div>';
        }
        if (Math.abs(ecart) >= 1 / 120) {
          html += '<div class="bilan-ecart">Écart avec le total du tableur : ' + formatHeuresSignees(ecart) +
            ' (bonus, rattrapage ou autre ajustement)</div>';
        }
        html += '</div>';
      }
      html += '</div>';
    });

    if (Math.abs(detail.lots[l].bonus) >= 1 / 120) {
      html += '<div class="bilan-bonus">dont bonus / malus : ' + formatHeuresSignees(detail.lots[l].bonus) + '</div>';
    }
    html += '</div></div>';
  }
  html += '</div>';
  zone.innerHTML = html;

  zone.querySelectorAll('button.toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const ouvert = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', ouvert ? 'false' : 'true');
      document.getElementById(btn.getAttribute('aria-controls')).hidden = ouvert;
    });
  });
}

/**
 * Initialise le bandeau d'installation de l'app sur l'écran d'accueil.
 * - Sur Chrome/Android (et navigateurs Chromium) : capture l'événement natif
 *   et propose un bouton "Installer" qui déclenche directement la fenêtre
 *   native, sans passer par le menu ⋮.
 * - Sur iOS/Safari : aucune API équivalente n'existe ; on affiche à la place
 *   une instruction simple (partager > Sur l'écran d'accueil).
 * - Sur desktop ou si l'app est déjà installée : le bandeau ne s'affiche pas.
 */
function initBandeauInstallation(nomAppCourt) {
  const estIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const estStandalone = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  if (estStandalone) return; // déjà installée, rien à proposer

  const conteneur = document.createElement('div');
  conteneur.className = 'bandeau-install';
  conteneur.style.display = 'none';

  function construireBandeau(innerHtml) {
    conteneur.innerHTML = '<div class="bandeau-install-contenu">' + innerHtml + '</div>';
    conteneur.style.display = '';
  }

  if (estIOS) {
    // Pas d'API d'installation programmatique sur iOS : on guide manuellement.
    construireBandeau(
      '<span>📲 Pour garder ' + escapeHtml(nomAppCourt) + ' sur votre écran d\'accueil : ' +
      'appuyez sur le bouton de partage <strong>⬆️</strong> puis « Sur l\'écran d\'accueil ».</span>' +
      '<button type="button" class="bandeau-install-fermer" aria-label="Fermer">✕</button>'
    );
    conteneur.querySelector('.bandeau-install-fermer').addEventListener('click', () => {
      conteneur.style.display = 'none';
    });
  } else {
    let evenementDiffere = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      evenementDiffere = e;
      construireBandeau(
        '<span>📲 Installez ' + escapeHtml(nomAppCourt) + ' sur votre écran d\'accueil pour y accéder en un geste.</span>' +
        '<button type="button" id="btn-install-pwa">Installer</button>'
      );
      const btn = conteneur.querySelector('#btn-install-pwa');
      btn.addEventListener('click', async () => {
        if (!evenementDiffere) return;
        evenementDiffere.prompt();
        await evenementDiffere.userChoice;
        evenementDiffere = null;
        conteneur.style.display = 'none';
      });
    });
    window.addEventListener('appinstalled', () => {
      conteneur.style.display = 'none';
    });
  }

  const header = document.querySelector('header');
  if (header && header.nextSibling) {
    header.parentNode.insertBefore(conteneur, header.nextSibling);
  } else {
    document.body.insertBefore(conteneur, document.body.firstChild);
  }
}

/**
 * Détecte si le planning des 3 prochaines semaines (semaine en cours incluse) a
 * changé depuis la dernière consultation de cet élève sur cet appareil, et
 * affiche un encart si c'est le cas. Compromis pragmatique face à l'absence de
 * vraie notification push (qui nécessiterait un serveur permanent) : l'alerte
 * n'apparaît qu'à l'ouverture de l'app, pas en tâche de fond.
 */
function verifierModificationsRecentes(zoneResultats, items, cleStockage) {
  const aujourdHui = new Date();
  aujourdHui.setHours(0, 0, 0, 0);
  const limite = new Date(aujourdHui.getTime());
  limite.setDate(limite.getDate() + 21); // 3 semaines

  const itemsProches = items
    .filter(it => it.date >= aujourdHui && it.date <= limite)
    .sort((a, b) => a.date - b.date);

  const empreinteActuelle = itemsProches
    .map(it => it.date.toISOString().slice(0, 10) + '|' + (it.brut || ''))
    .join(';;');

  const empreinteStockee = localStorage.getItem(cleStockage);

  if (empreinteStockee !== null && empreinteStockee !== empreinteActuelle) {
    const bandeau = document.createElement('div');
    bandeau.className = 'bandeau-modif';
    bandeau.innerHTML =
      '⚡ Le planning des prochaines semaines a changé depuis votre dernière visite.';
    zoneResultats.insertBefore(bandeau, zoneResultats.firstChild);
  }

  localStorage.setItem(cleStockage, empreinteActuelle);
}
