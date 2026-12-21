/**
 * Code.gs — Service d'édition du khôlloscope (application web Google Apps Script)
 *
 * À coller dans le classeur « Colloscopes » : Extensions > Apps Script (projet lié au classeur).
 * Il permet à prof.html d'écrire dans le classeur :
 *   - bonus_lister / bonus_ajouter / bonus_supprimer : onglet BONUS ;
 *   - programme_enregistrer / programme_supprimer : onglet Programmes (lien vers le programme de khôlle) ;
 *   - rattrapage_lister / rattrapage_ajouter / rattrapage_supprimer : onglet Rattrapages (une ligne par élève) ;
 *   - deplacer  : change le jour/horaire/salle d'une khôlle, ou la reporte à une autre semaine ;
 *   - historique / annuler : journal des déplacements, avec retour en arrière.
 * Les onglets « (élèves) » importent les onglets réels : ils se mettent à jour tout seuls.
 *
 * Sauvegarde automatique : exécuter une fois installerSauvegardeHebdomadaire() depuis l'éditeur (voir plus bas).
 *
 * Déploiement : Déployer > Nouveau déploiement > type « Application Web »
 *   Exécuter en tant que : moi — Qui a accès : tout le monde.
 *   Copier l'URL « …/exec » dans prof.html (constante URL_SCRIPT).
 * Après toute modification de ce code : Déployer > Gérer les déploiements > modifier > nouvelle version.
 */

const CONFIG = {
  // Facultatif : si non vide, chaque appel doit fournir ce code (saisi une fois par appareil dans l'application).
  CODE_ACCES: '',
  // colSemaine : numéro (1-indexé) de la colonne qui répète le numéro de semaine sur chaque ligne de khôlle.
  CLASSES: {
    TB1:    { onglet: 'TB1',    colSemaine: 14 },  // N
    TB2:    { onglet: 'TB2',    colSemaine: 17 },  // Q
    BCPST1: { onglet: 'BCPST1', colSemaine: 17 },  // Q
    BCPST2: { onglet: 'BCPST2', colSemaine: 15 }   // O
  },
  LIGNES_MAX: 400,
  BONUS_PREMIERE: 6,
  BONUS_MAX: 45,
  RATTRAPAGES: { onglet: 'Rattrapages', premiere: 2, max: 1000 },
  // Programmes de khôlle : liens (https) vers le PDF déposé par le professeur, affichés sur le planning des étudiants.
  // Seuls ces domaines (et leurs sous-domaines) sont acceptés ; ajoutez le vôtre si besoin.
  PROGRAMMES: { onglet: 'Programmes', domaines: ['cahier-de-prepa.fr', 'drive.google.com', 'docs.google.com'] },
  // Professeurs référents : tableau « Professeur | Classe | Matière » dans les colonnes V à X de l'onglet NomsKholleurs.
  // Seul le professeur référent d'une classe et d'une matière peut modifier son programme de khôlle.
  // (Seules ces trois colonnes sont lues : les numéros INSEE de l'onglet ne sont jamais consultés.)
  REFERENTS: { onglet: 'NomsKholleurs', premiereLigne: 2, colProf: 22, colClasse: 23, colMatiere: 24 },
  JOURNAL: 'Journal appli',
  LOTS: ['Lot 1', 'Lot 2', 'Lot 3', 'Lot 4'],
  JOURS: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi']
};

/* ------------------------------------------------------------------ */
/* Point d'entrée                                                      */
/* ------------------------------------------------------------------ */

function doGet(e) {
  const rappel = String((e.parameter && e.parameter.callback) || '').replace(/[^\w$.]/g, '');
  let reponse;
  try {
    const p = JSON.parse((e.parameter && e.parameter.p) || '{}');
    if (CONFIG.CODE_ACCES && p.code !== CONFIG.CODE_ACCES) {
      reponse = { ok: false, code: true, erreur: 'Code d’accès manquant ou incorrect.' };
    } else {
      reponse = executer(p);
    }
  } catch (err) {
    reponse = { ok: false, erreur: (err && err.message) ? err.message : String(err) };
  }
  const json = JSON.stringify(reponse);
  return ContentService
    .createTextOutput(rappel ? rappel + '(' + json + ')' : json)
    .setMimeType(rappel ? ContentService.MimeType.JAVASCRIPT : ContentService.MimeType.JSON);
}

function executer(p) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  switch (p.op) {
    case 'ping': return { ok: true, sauvegarde: PropertiesService.getScriptProperties().getProperty('SAUVEGARDE_DATE') || '' };
    case 'bonus_lister': return bonusLister(ss, p);
    case 'historique': return historique(ss, p);
    case 'bonus_ajouter': return avecVerrou(function () { return bonusAjouter(ss, p); });
    case 'bonus_supprimer': return avecVerrou(function () { return bonusSupprimer(ss, p); });
    case 'programme_droits': return programmeDroits(ss, p);
    case 'programme_enregistrer': return avecVerrou(function () { return programmeEnregistrer(ss, p); });
    case 'programme_supprimer': return avecVerrou(function () { return programmeSupprimer(ss, p); });
    case 'rattrapage_lister': return rattrapageLister(ss, p);
    case 'rattrapage_ajouter': return avecVerrou(function () { return rattrapageAjouter(ss, p); });
    case 'rattrapage_supprimer': return avecVerrou(function () { return rattrapageSupprimer(ss, p); });
    case 'deplacer': return avecVerrou(function () { return deplacer(ss, p); });
    case 'annuler': return avecVerrou(function () { return annuler(ss, p); });
    default: throw new Error('Opération inconnue.');
  }
}

function avecVerrou(f) {
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    const r = f();
    SpreadsheetApp.flush();
    return r;
  } finally {
    verrou.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Outils purs (sans accès au classeur)                                */
/* ------------------------------------------------------------------ */

function normaliser(s) {
  return String(s === null || s === undefined ? '' : s)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

function echapperRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Index de la ligne « jour + horaire » dans une case (-1 si introuvable). */
function indexHoraire(lignes) {
  const jours = /(^|[^a-zà-ÿ])(lundi|mardi|mercredi|jeudi|vendredi|samedi)(?![a-zà-ÿ])/i;
  for (let i = 0; i < lignes.length; i++) if (jours.test(lignes[i])) return i;
  const heure = /\d{1,2}\s*h\s*(\d{2})?/i;
  for (let i = 0; i < lignes.length; i++) if (heure.test(lignes[i])) return i;
  return -1;
}

function versMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Heure invalide.');
  return +m[1] * 60 + +m[2];
}

function formaterHeure(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  versMinutes(hhmm);
  return (+m[1]) + 'h' + (m[2] === '00' ? '' : m[2]);
}

/** « Mercredi 15h30-16h30 » */
function formaterHoraire(jour, debut, fin) {
  if (CONFIG.JOURS.indexOf(jour) < 0) throw new Error('Jour invalide.');
  if (versMinutes(fin) <= versMinutes(debut)) throw new Error('L’heure de fin doit être après l’heure de début.');
  return jour + ' ' + formaterHeure(debut) + '-' + formaterHeure(fin);
}

/**
 * Nouveau texte d'une case déplacée. « reporte » est le texte laissé dans l'ancienne case quand la
 * khôlle change de semaine : matière + ancien horaire + « Reportée », sans salle ni nom (convention
 * déjà utilisée dans BCPST1) pour ne plus la compter dans le décompte du khôlleur.
 */
function construireDeplacement(texte, horaire, salle) {
  const lignes = String(texte).split('\n').map(function (l) { return l.replace(/\s+$/, ''); });
  while (lignes.length && !lignes[lignes.length - 1].trim()) lignes.pop();
  const i = indexHoraire(lignes);
  if (i < 0) throw new Error('Le format de cette case n’est pas reconnu : modifiez-la directement dans le tableur.');
  const nouvelles = lignes.slice();
  nouvelles[i] = horaire;
  const salleNette = String(salle || '').replace(/[\r\n]+/g, ' ').trim();
  if (salleNette && i + 1 < lignes.length) {
    const k = lignes[i + 1].lastIndexOf('-');
    if (k >= 0) nouvelles[i + 1] = salleNette + ' - ' + lignes[i + 1].slice(k + 1).trim();
  }
  return {
    nouveau: nouvelles.join('\n'),
    reporte: lignes.slice(0, i + 1).concat(['Reportée']).join('\n')
  };
}

/* ------------------------------------------------------------------ */
/* Accès au classeur                                                   */
/* ------------------------------------------------------------------ */

function nomsConnus(ss) {
  const sh = ss.getSheetByName('Bilan lot 1');
  const v = sh.getRange(4, 1, Math.max(sh.getLastRow() - 3, 1), 1).getValues();
  return v.map(function (r) { return String(r[0]).trim(); })
          .filter(function (n) { return n && !/^\d+$/.test(n); });
}

function nomCanonique(ss, nom) {
  const n = normaliser(nom);
  const trouve = nomsConnus(ss).filter(function (x) { return normaliser(x) === n; })[0];
  if (!trouve) throw new Error('Nom inconnu : ' + nom);
  return trouve;
}

function trouverCivilite(ss, nom) {
  const re = new RegExp('(?:^|[^\\p{L}])(Mme|Mlle|Mr|M\\.|M)\\s+' + echapperRegex(nom) + '(?![\\p{L}])', 'iu');
  const noms = Object.keys(CONFIG.CLASSES);
  for (let k = 0; k < noms.length; k++) {
    const sh = ss.getSheetByName(CONFIG.CLASSES[noms[k]].onglet);
    const nbL = Math.min(sh.getLastRow(), CONFIG.LIGNES_MAX);
    const vals = sh.getRange(1, 5, nbL, 14).getValues();
    for (let i = 0; i < vals.length; i++) {
      for (let j = 0; j < vals[i].length; j++) {
        const m = re.exec(String(vals[i][j]));
        if (m) return /^mme$/i.test(m[1]) ? 'Mme' : /^mlle$/i.test(m[1]) ? 'Mlle' : 'M.';
      }
    }
  }
  return '';
}

function trouverCellule(ss, classe, groupe, semaine, brut) {
  const cfg = CONFIG.CLASSES[classe];
  if (!cfg) throw new Error('Classe inconnue.');
  groupe = Number(groupe); semaine = Number(semaine);
  if (!(groupe >= 1 && groupe <= 20) || !(semaine >= 1)) throw new Error('Paramètres invalides.');
  const cible = normaliser(brut);
  if (!cible) throw new Error('Khôlle introuvable.');
  const sh = ss.getSheetByName(cfg.onglet);
  const nbL = Math.min(sh.getLastRow(), CONFIG.LIGNES_MAX);
  const nbC = Math.max(cfg.colSemaine, groupe + 4);
  const vals = sh.getRange(1, 1, nbL, nbC).getValues();
  const col = groupe + 3; // index 0-based de la colonne du groupe (groupe 1 = colonne E)
  const trouves = [];
  for (let i = 0; i < vals.length; i++) {
    if (Number(vals[i][cfg.colSemaine - 1]) === semaine && normaliser(vals[i][col]) === cible) trouves.push(i);
  }
  if (trouves.length === 0) throw new Error('Cette khôlle a été modifiée depuis le chargement de la page. Actualisez la page puis recommencez.');
  if (trouves.length > 1) throw new Error('Plusieurs cases identiques pour ce groupe cette semaine-là : modifiez-la directement dans le tableur.');
  const i = trouves[0];
  return { sh: sh, cfg: cfg, vals: vals, col: col, ligne: i + 1, colonne: col + 1, texte: String(vals[i][col]) };
}

function trouverCelluleLibre(c, groupe, semaine) {
  const col = Number(groupe) + 3;
  let derniereUtile = -1;
  for (let i = 0; i < c.vals.length; i++) {
    for (let j = 4; j < c.cfg.colSemaine - 1; j++) {
      if (String(c.vals[i][j]).trim() !== '') { derniereUtile = i; break; }
    }
  }
  for (let i = 0; i <= derniereUtile; i++) {
    if (Number(c.vals[i][c.cfg.colSemaine - 1]) !== Number(semaine)) continue;
    if (String(c.vals[i][col]).trim() !== '') continue;
    if (c.sh.getRange(i + 1, col + 1).isPartOfMerge()) continue;
    return { ligne: i + 1, colonne: col + 1 };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Journal                                                             */
/* ------------------------------------------------------------------ */

function feuilleJournal(ss) {
  let sh = ss.getSheetByName(CONFIG.JOURNAL);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.JOURNAL);
    sh.appendRow(['Id', 'Quand', 'Auteur', 'Action', 'Résumé', 'Modifications (JSON)', 'Statut']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function journaliser(ss, o) {
  const id = Utilities.getUuid();
  const sh = feuilleJournal(ss);
  const ligne = sh.getLastRow() + 1;
  // Colonnes C à G en « texte brut » avant écriture : un texte venant du client (« =… ») ne devient jamais une formule.
  sh.getRange(ligne, 3, 1, 5).setNumberFormat('@');
  sh.getRange(ligne, 1, 1, 7).setValues([[id, new Date(), o.auteur, o.action, String(o.resume || '').slice(0, 300),
    JSON.stringify(o.modifs || []), 'actif']]);
  return id;
}

function historique(ss, p) {
  const nom = nomCanonique(ss, p.nom);
  const sh = feuilleJournal(ss);
  const n = sh.getLastRow();
  if (n < 2) return { ok: true, entrees: [] };
  const tz = ss.getSpreadsheetTimeZone();
  const vals = sh.getRange(2, 1, n - 1, 7).getValues();
  const sortie = [];
  for (let i = vals.length - 1; i >= 0 && sortie.length < 15; i--) {
    const r = vals[i];
    if (normaliser(r[2]) !== normaliser(nom)) continue;
    if (r[3] !== 'deplacer') continue;
    sortie.push({ id: r[0], quand: Utilities.formatDate(new Date(r[1]), tz, "yyyy-MM-dd'T'HH:mm"),
      action: r[3], resume: r[4], statut: r[6] });
  }
  return { ok: true, entrees: sortie };
}

function annuler(ss, p) {
  const nom = nomCanonique(ss, p.nom);
  const sh = feuilleJournal(ss);
  const n = sh.getLastRow();
  if (n < 2) throw new Error('Action introuvable.');
  const ids = sh.getRange(2, 1, n - 1, 1).getValues();
  let k = -1;
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === p.id) { k = i; break; }
  if (k < 0) throw new Error('Action introuvable.');
  const ligne = k + 2;
  const r = sh.getRange(ligne, 1, 1, 7).getValues()[0];
  if (normaliser(r[2]) !== normaliser(nom)) throw new Error('Vous ne pouvez annuler que vos propres modifications.');
  if (r[6] !== 'actif') throw new Error('Cette modification est déjà annulée.');
  const modifs = JSON.parse(r[5] || '[]');
  if (!modifs.length) throw new Error('Cette action ne peut pas être annulée automatiquement.');
  modifs.forEach(function (m) {
    const cellule = ss.getSheetByName(m.feuille).getRange(m.ligne, m.colonne);
    if (normaliser(cellule.getValue()) !== normaliser(m.apres)) {
      throw new Error('Cette case a été modifiée depuis : impossible d’annuler automatiquement. Corrigez-la directement dans le tableur.');
    }
  });
  modifs.forEach(function (m) {
    ss.getSheetByName(m.feuille).getRange(m.ligne, m.colonne).setValue(m.avant);
  });
  sh.getRange(ligne, 7).setValue('annulé');
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Déplacements                                                        */
/* ------------------------------------------------------------------ */

function deplacer(ss, p) {
  const auteur = nomCanonique(ss, p.nom);
  const c = trouverCellule(ss, p.classe, p.groupe, p.semaine, p.brut);
  const horaire = formaterHoraire(p.jour, p.debut, p.fin);
  const t = construireDeplacement(c.texte, horaire, p.salle);
  const nouvelleSemaine = Number(p.nouvelleSemaine);
  const memeSemaine = nouvelleSemaine === Number(p.semaine);
  let libre = null;
  if (!memeSemaine) {
    libre = trouverCelluleLibre(c, p.groupe, nouvelleSemaine);
    if (!libre) throw new Error('Il n’y a pas de place libre pour ce groupe pendant cette semaine-là. Choisissez une autre date, ou modifiez directement le tableur.');
  }
  // p.verifier : on contrôle seulement que le déplacement est possible, sans rien écrire.
  if (p.verifier) return { ok: true, memeSemaine: memeSemaine };

  const modifs = [];
  if (memeSemaine) {
    c.sh.getRange(c.ligne, c.colonne).setValue(t.nouveau);
    modifs.push({ feuille: c.cfg.onglet, ligne: c.ligne, colonne: c.colonne, avant: c.texte, apres: t.nouveau });
  } else {
    c.sh.getRange(libre.ligne, libre.colonne).setValue(t.nouveau);
    c.sh.getRange(c.ligne, c.colonne).setValue(t.reporte);
    modifs.push({ feuille: c.cfg.onglet, ligne: libre.ligne, colonne: libre.colonne, avant: '', apres: t.nouveau });
    modifs.push({ feuille: c.cfg.onglet, ligne: c.ligne, colonne: c.colonne, avant: c.texte, apres: t.reporte });
  }
  const id = journaliser(ss, { auteur: auteur, action: 'deplacer', resume: p.resume, modifs: modifs });
  return { ok: true, id: id, memeSemaine: memeSemaine };
}

/* ------------------------------------------------------------------ */
/* Bonus                                                               */
/* ------------------------------------------------------------------ */

/** Dernière ligne réellement lue par les formules des onglets « Bilan lot N » (28 tant que non étendue). */
function bonusDerniereLigne(ss) {
  const f = ss.getSheetByName('Bilan lot 1').getRange('K4').getFormula();
  const m = /\$E\$6:\$E\$(\d+)/.exec(f);
  return m ? Math.min(CONFIG.BONUS_MAX, parseInt(m[1], 10)) : 28;
}

function dateTexte(ss, v) {
  return (v instanceof Date) ? Utilities.formatDate(v, ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd') : String(v || '');
}

function empreinteBonus(ss, r) {
  return [normaliser(r[0]), dateTexte(ss, r[1]), r[2], r[3], Number(r[4]), String(r[5]).trim()].join('|');
}

function bonusLister(ss, p) {
  const nom = nomCanonique(ss, p.nom);
  const sh = ss.getSheetByName('BONUS');
  const derniere = bonusDerniereLigne(ss);
  const vals = sh.getRange(CONFIG.BONUS_PREMIERE, 1, derniere - CONFIG.BONUS_PREMIERE + 1, 6).getValues();
  const liste = [];
  vals.forEach(function (r, i) {
    if (String(r[0]).trim() === '' || normaliser(r[0]) !== normaliser(nom)) return;
    liste.push({ ligne: CONFIG.BONUS_PREMIERE + i, date: dateTexte(ss, r[1]), lot: r[2], classe: r[3],
      heures: Number(r[4]) || 0, justification: String(r[5] || ''), empreinte: empreinteBonus(ss, r) });
  });
  return { ok: true, liste: liste, derniereLigne: derniere };
}

function bonusAjouter(ss, p) {
  const nom = nomCanonique(ss, p.nom);
  if (CONFIG.LOTS.indexOf(p.lot) < 0) throw new Error('Lot invalide.');
  if (Object.keys(CONFIG.CLASSES).indexOf(p.classe) < 0) throw new Error('Classe invalide.');
  const h = Number(p.heures);
  if (!isFinite(h) || h === 0 || Math.abs(h) > 100) throw new Error('Nombre d’heures invalide.');
  const justification = String(p.justification || '').trim().slice(0, 200);
  if (!justification) throw new Error('Merci d’indiquer une justification.');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(p.date || ''));
  if (!m) throw new Error('Date invalide.');
  const date = new Date(+m[1], +m[2] - 1, +m[3]);

  const sh = ss.getSheetByName('BONUS');
  const derniere = bonusDerniereLigne(ss);
  const vals = sh.getRange(CONFIG.BONUS_PREMIERE, 1, derniere - CONFIG.BONUS_PREMIERE + 1, 6).getValues();
  let ligne = -1;
  for (let i = 0; i < vals.length; i++) {
    if (vals[i].every(function (v) { return v === '' || v === null; })) { ligne = CONFIG.BONUS_PREMIERE + i; break; }
  }
  if (ligne < 0) throw new Error('Le tableau des bonus est plein (lignes ' + CONFIG.BONUS_PREMIERE + ' à ' + derniere + '). Prévenez le responsable du colloscope.');
  sh.getRange(ligne, 6).setNumberFormat('@');
  sh.getRange(ligne, 1, 1, 6).setValues([[nom, date, p.lot, p.classe, h, justification]]);
  sh.getRange(ligne, 2).setNumberFormat('dd/mm');
  journaliser(ss, { auteur: nom, action: 'bonus',
    resume: 'Bonus ajouté (ligne ' + ligne + ') : ' + h + ' h, ' + p.lot + ', ' + p.classe + ' — ' + justification });
  return { ok: true, ligne: ligne };
}

function bonusSupprimer(ss, p) {
  const nom = nomCanonique(ss, p.nom);
  const ligne = Number(p.ligne);
  if (!(ligne >= CONFIG.BONUS_PREMIERE && ligne <= CONFIG.BONUS_MAX)) throw new Error('Ligne invalide.');
  const sh = ss.getSheetByName('BONUS');
  const r = sh.getRange(ligne, 1, 1, 6).getValues()[0];
  if (normaliser(r[0]) !== normaliser(nom)) throw new Error('Ce bonus n’est pas le vôtre.');
  if (empreinteBonus(ss, r) !== p.empreinte) throw new Error('Ce bonus a été modifié entre-temps. Actualisez la liste.');
  sh.getRange(ligne, 1, 1, 6).clearContent();
  journaliser(ss, { auteur: nom, action: 'bonus',
    resume: 'Bonus supprimé (ligne ' + ligne + ') : ' + Number(r[4]) + ' h, ' + r[2] + ', ' + r[3] + ' — ' + String(r[5]) });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Rattrapages (onglet « Rattrapages » : une ligne par élève)          */
/* Colonnes : A Classe | B Groupe | C Élève | D Date jj/mm/aaaa |      */
/*            E Matière | F Horaire | G Salle | H Khôlleur             */
/* ------------------------------------------------------------------ */

function lignesRattrapages(sh) {
  const derniere = Math.min(Math.max(sh.getLastRow(), CONFIG.RATTRAPAGES.premiere), CONFIG.RATTRAPAGES.max);
  return sh.getRange(CONFIG.RATTRAPAGES.premiere, 1, derniere - CONFIG.RATTRAPAGES.premiere + 1, 8).getValues();
}

function dateTexteFr(ss, v) {
  if (v instanceof Date) return Utilities.formatDate(v, ss.getSpreadsheetTimeZone(), 'dd/MM/yyyy');
  return String(v || '').trim();
}

function empreinteRattrapage(ss, r) {
  return [r[0], r[1], normaliser(r[2]), dateTexteFr(ss, r[3]), normaliser(r[4]), normaliser(r[5]), normaliser(r[6]), normaliser(r[7])].join('|');
}

function motifNom(nom) {
  return new RegExp('(?<![\\p{L}])' + echapperRegex(nom) + '(?![\\p{L}])', 'iu');
}

function rattrapageLister(ss, p) {
  const nom = nomCanonique(ss, p.nom);
  const re = motifNom(nom);
  const limite = new Date(); limite.setHours(0, 0, 0, 0); limite.setDate(limite.getDate() - 7);
  const sh = ss.getSheetByName(CONFIG.RATTRAPAGES.onglet);
  const liste = [];
  lignesRattrapages(sh).forEach(function (r, i) {
    if (String(r[0]).trim() === '' || !re.test(String(r[7]))) return;
    const t = dateTexteFr(ss, r[3]);
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
    if (!m) return;
    const d = new Date(+m[3], +m[2] - 1, +m[1]);
    if (d < limite) return;
    liste.push({ ligne: CONFIG.RATTRAPAGES.premiere + i, classe: String(r[0]), groupe: String(r[1]), eleve: String(r[2]),
      date: m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2), matiere: String(r[4]),
      horaire: String(r[5]), salle: String(r[6]), kholleur: String(r[7]), empreinte: empreinteRattrapage(ss, r), _t: d.getTime() });
  });
  liste.sort(function (a, b) { return a._t - b._t; });
  liste.forEach(function (x) { delete x._t; });
  return { ok: true, liste: liste };
}

/** Noms des élèves d'un groupe (ligne 2 de l'onglet de la classe). */
function elevesDuGroupe(ss, classe, groupe) {
  const sh = ss.getSheetByName(CONFIG.CLASSES[classe].onglet);
  const texte = String(sh.getRange(2, groupe + 4).getValue() || '');
  return texte.split(/[\n;,]+/).map(function (n) { return n.trim(); }).filter(Boolean);
}

function rattrapageAjouter(ss, p) {
  const auteur = nomCanonique(ss, p.nom);
  if (Object.keys(CONFIG.CLASSES).indexOf(p.classe) < 0) throw new Error('Classe invalide.');
  const groupe = Number(p.groupe);
  if (!(groupe >= 1 && groupe <= 20)) throw new Error('Groupe invalide.');
  if (!Array.isArray(p.eleves) || p.eleves.length < 1 || p.eleves.length > 12) throw new Error('Choisissez au moins un étudiant.');
  const connus = elevesDuGroupe(ss, p.classe, groupe);
  const eleves = p.eleves.map(function (e) {
    const trouve = connus.filter(function (c) { return normaliser(c) === normaliser(e); })[0];
    if (!trouve) throw new Error('« ' + e + ' » ne fait pas partie de ce groupe.');
    return trouve;
  });
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(p.date || ''));
  if (!m) throw new Error('Date invalide.');
  const dateTxt = m[3] + '/' + m[2] + '/' + m[1];
  if (versMinutes(p.fin) <= versMinutes(p.debut)) throw new Error('L’heure de fin doit être après l’heure de début.');
  const horaire = formaterHeure(p.debut) + '-' + formaterHeure(p.fin);
  const matiere = String(p.matiere || '').trim().slice(0, 60);
  const salle = String(p.salle || '').trim().slice(0, 30);
  const kholleurNom = nomCanonique(ss, p.kholleur || p.nom);
  const civ = trouverCivilite(ss, kholleurNom);
  const kholleur = (civ ? civ + ' ' : '') + kholleurNom;

  const sh = ss.getSheetByName(CONFIG.RATTRAPAGES.onglet);
  const vals = lignesRattrapages(sh);
  const existantes = {};
  const libres = [];
  vals.forEach(function (r, i) {
    if (r.every(function (v) { return v === '' || v === null; })) libres.push(CONFIG.RATTRAPAGES.premiere + i);
    else existantes[[String(r[0]).toUpperCase(), Number(r[1]), normaliser(r[2]), dateTexteFr(ss, r[3]), normaliser(r[5]), normaliser(r[7])].join('|')] = true;
  });
  // Au-delà des lignes déjà lues : lignes vides à la suite.
  let suivante = CONFIG.RATTRAPAGES.premiere + vals.length;
  let ajoutes = 0, ignores = 0;
  eleves.forEach(function (eleve) {
    const cle = [p.classe, groupe, normaliser(eleve), dateTxt, normaliser(horaire), normaliser(kholleur)].join('|');
    if (existantes[cle]) { ignores++; return; }
    let ligne = libres.shift();
    if (!ligne) { ligne = suivante++; }
    if (ligne > CONFIG.RATTRAPAGES.max) throw new Error('L’onglet Rattrapages est plein. Prévenez le responsable du colloscope.');
    const zone = sh.getRange(ligne, 1, 1, 8);
    zone.setNumberFormat('@');
    zone.setValues([[p.classe, String(groupe), eleve, dateTxt, matiere, horaire, salle, kholleur]]);
    existantes[cle] = true;
    ajoutes++;
  });
  journaliser(ss, { auteur: auteur, action: 'rattrapage',
    resume: 'Rattrapage ajouté : ' + p.classe + ' groupe ' + groupe + ', ' + eleves.join(', ') + ' — ' + dateTxt + ' ' + horaire + ' (' + kholleur + ')' });
  return { ok: true, ajoutes: ajoutes, ignores: ignores };
}

function rattrapageSupprimer(ss, p) {
  const nom = nomCanonique(ss, p.nom);
  const ligne = Number(p.ligne);
  if (!(ligne >= CONFIG.RATTRAPAGES.premiere && ligne <= CONFIG.RATTRAPAGES.max)) throw new Error('Ligne invalide.');
  const sh = ss.getSheetByName(CONFIG.RATTRAPAGES.onglet);
  const r = sh.getRange(ligne, 1, 1, 8).getValues()[0];
  if (!motifNom(nom).test(String(r[7]))) throw new Error('Ce rattrapage n’est pas à votre nom.');
  if (empreinteRattrapage(ss, r) !== p.empreinte) throw new Error('Ce rattrapage a été modifié entre-temps. Actualisez la liste.');
  sh.getRange(ligne, 1, 1, 8).clearContent();
  journaliser(ss, { auteur: nom, action: 'rattrapage',
    resume: 'Rattrapage supprimé (ligne ' + ligne + ') : ' + r[0] + ' groupe ' + r[1] + ', ' + r[2] + ' — ' + dateTexteFr(ss, r[3]) + ' ' + r[5] });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Droits : qui peut modifier le programme d'une classe et d'une matière */
/* ------------------------------------------------------------------ */

/** Matière ramenée à un code commun : « Mathématiques », « Maths - Info » → Maths ; « S.V.T » → SVT ; « Physique - Chimie » → PC… */
function codeMatiere(m) {
  const t = normaliser(m).replace(/\./g, '').replace(/[-–]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/biotech|^btk$/.test(t)) return 'BTK';
  if (/\bsvt\b|science.* vie|geolog|biolog/.test(t)) return 'SVT';
  if (/math|\binfo/.test(t)) return 'Maths';
  if (/physique|chimie|\bpc\b/.test(t)) return 'PC';
  if (/anglais|english/.test(t)) return 'Anglais';
  if (/francais|lettres/.test(t)) return 'Français';
  if (/\bgeo/.test(t)) return 'Géographie';
  return t;
}

/** Nom du bilan correspondant à un texte du type « Lionel PONTON » (le nom le plus long qui termine le texte). */
function nomDeProfesseur(texte, noms) {
  const t = normaliser(texte);
  let meilleur = '';
  noms.forEach(function (n) {
    const c = normaliser(n);
    if ((t === c || t.slice(-(c.length + 1)) === ' ' + c) && c.length > normaliser(meilleur).length) meilleur = n;
  });
  return meilleur;
}

/** Lignes { nom, classe, code } du tableau des professeurs référents. */
function referentsProgrammes(ss) {
  const R = CONFIG.REFERENTS;
  const sh = ss.getSheetByName(R.onglet);
  if (!sh) throw new Error('L’onglet « ' + R.onglet + ' » est introuvable.');
  const n = Math.max(sh.getLastRow() - R.premiereLigne + 1, 1);
  // Lecture limitée aux colonnes V à X.
  const vals = sh.getRange(R.premiereLigne, R.colProf, n, R.colMatiere - R.colProf + 1).getValues();
  const noms = nomsConnus(ss);
  const liste = [];
  vals.forEach(function (r) {
    if (!String(r[0]).trim() || !String(r[1]).trim() || !String(r[2]).trim()) return;
    const nom = nomDeProfesseur(r[0], noms);
    if (nom) liste.push({ nom: nom, classe: String(r[1]).trim().toUpperCase(), code: codeMatiere(r[2]) });
  });
  return liste;
}

function profAutorise(ss, nomCanon, classe, matiere) {
  const code = normaliser(codeMatiere(matiere));
  return referentsProgrammes(ss).some(function (r) {
    return normaliser(r.nom) === normaliser(nomCanon) && r.classe === String(classe).toUpperCase() && normaliser(r.code) === code;
  });
}

/** Pour une liste de { classe, matiere } (telles qu'écrites dans le colloscope) : lesquelles la personne peut-elle modifier ? */
function programmeDroits(ss, p) {
  const nom = nomCanonique(ss, p.nom);
  const cles = Array.isArray(p.cles) ? p.cles.slice(0, 60) : [];
  const refs = referentsProgrammes(ss).filter(function (r) { return normaliser(r.nom) === normaliser(nom); });
  const autorises = cles.map(function (c) {
    const code = normaliser(codeMatiere(c.matiere));
    return refs.some(function (r) { return r.classe === String(c.classe).toUpperCase() && normaliser(r.code) === code; });
  });
  return { ok: true, autorises: autorises, nbReferences: refs.length };
}

/* ------------------------------------------------------------------ */
/* Programmes de khôlle (onglet « Programmes », créé au besoin)        */
/* Colonnes : A Classe | B Semaine | C Matière | D Lien | E Texte |     */
/*            F Auteur | G Modifié                                      */
/* ------------------------------------------------------------------ */

function feuilleProgrammes(ss) {
  let sh = ss.getSheetByName(CONFIG.PROGRAMMES.onglet);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.PROGRAMMES.onglet);
    sh.appendRow(['Classe', 'Semaine', 'Matière', 'Lien', 'Texte', 'Auteur', 'Modifié']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function domaineProgrammeAutorise(url) {
  const m = /^https:\/\/([^\/?#:@]+)(?::\d+)?(?:[\/?#]|$)/i.exec(url);
  if (!m) return false;
  const hote = m[1].toLowerCase();
  return CONFIG.PROGRAMMES.domaines.some(function (d) { return hote === d || hote.slice(-(d.length + 1)) === '.' + d; });
}

function lignesProgrammes(sh) {
  const n = sh.getLastRow();
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, 7).getValues();
}

function trouverProgramme(vals, classe, semaine, matiere) {
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).toUpperCase() === classe && Number(vals[i][1]) === semaine &&
        normaliser(vals[i][2]) === normaliser(matiere)) return i;
  }
  return -1;
}

function controlerCleProgramme(p) {
  const classe = String(p.classe || '').toUpperCase();
  if (Object.keys(CONFIG.CLASSES).indexOf(classe) < 0) throw new Error('Classe invalide.');
  const semaine = Number(p.semaine);
  if (!(semaine >= 1 && semaine <= 60) || Math.floor(semaine) !== semaine) throw new Error('Semaine invalide.');
  const matiere = String(p.matiere || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 60);
  if (!matiere) throw new Error('Matière manquante.');
  return { classe: classe, semaine: semaine, matiere: matiere };
}

function controlerDroitProgramme(ss, auteur, cle) {
  if (!profAutorise(ss, auteur, cle.classe, cle.matiere)) {
    throw new Error('Seul(e) le professeur référent de ' + cle.classe + ' en ' + cle.matiere +
      ' peut modifier ce programme (liste dans l’onglet NomsKholleurs, colonnes V à X).');
  }
}

function programmeEnregistrer(ss, p) {
  const auteur = nomCanonique(ss, p.nom);
  const cle = controlerCleProgramme(p);
  controlerDroitProgramme(ss, auteur, cle);
  const lien = String(p.lien || '').trim();
  if (lien.length > 500 || /[\s"'<>]/.test(lien)) throw new Error('Lien invalide.');
  if (!domaineProgrammeAutorise(lien)) {
    throw new Error('Ce lien n’est pas accepté. Utilisez un lien https vers : ' + CONFIG.PROGRAMMES.domaines.join(', ') + '.');
  }
  const texte = String(p.texte || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
  const sh = feuilleProgrammes(ss);
  const vals = lignesProgrammes(sh);
  const i = trouverProgramme(vals, cle.classe, cle.semaine, cle.matiere);
  const ligne = i >= 0 ? i + 2 : Math.max(sh.getLastRow(), 1) + 1;
  // Texte brut avant écriture : rien de ce qui vient du client ne peut devenir une formule.
  sh.getRange(ligne, 1, 1, 7).setNumberFormat('@');
  sh.getRange(ligne, 1, 1, 7).setValues([[cle.classe, String(cle.semaine), cle.matiere, lien, texte, auteur,
    Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'dd/MM/yyyy')]]);
  journaliser(ss, { auteur: auteur, action: 'programme',
    resume: (i >= 0 ? 'Programme modifié : ' : 'Programme ajouté : ') + cle.classe + ' semaine ' + cle.semaine + ' ' + cle.matiere });
  return { ok: true, modifie: i >= 0 };
}

function programmeSupprimer(ss, p) {
  const auteur = nomCanonique(ss, p.nom);
  const cle = controlerCleProgramme(p);
  controlerDroitProgramme(ss, auteur, cle);
  const sh = feuilleProgrammes(ss);
  const i = trouverProgramme(lignesProgrammes(sh), cle.classe, cle.semaine, cle.matiere);
  if (i < 0) return { ok: true };
  sh.getRange(i + 2, 1, 1, 7).clearContent();
  journaliser(ss, { auteur: auteur, action: 'programme',
    resume: 'Programme supprimé : ' + cle.classe + ' semaine ' + cle.semaine + ' ' + cle.matiere });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Sauvegarde hebdomadaire : deux copies du classeur qui se relaient   */
/* ------------------------------------------------------------------ */
/* Chaque dimanche à 3 h, une copie complète du classeur est faite dans le dossier « Sauvegardes Colloscopes »  */
/* (Mon Drive, privé). Les copies portent les emplacements A et B, utilisés tour à tour : la nouvelle copie      */
/* remplace la plus ancienne, donc on garde toujours la semaine -1 et la semaine -2. L'ancienne copie va à la    */
/* corbeille Drive (vidée automatiquement au bout de 30 jours). La copie est faite AVANT la suppression de       */
/* l'ancienne : en cas d'échec, aucune sauvegarde n'est perdue.                                                  */

const SAUVEGARDE = { dossier: 'Sauvegardes Colloscopes', prefixe: 'Sauvegarde Colloscopes' };

function dossierSauvegardes() {
  const it = DriveApp.getFoldersByName(SAUVEGARDE.dossier);
  return it.hasNext() ? it.next() : DriveApp.createFolder(SAUVEGARDE.dossier);
}

/** Appelée chaque semaine par le déclencheur (peut aussi être lancée à la main : elle fait alors tourner les emplacements). */
function sauvegardeHebdomadaire() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  SpreadsheetApp.flush();
  const props = PropertiesService.getScriptProperties();
  const slot = props.getProperty('SAUVEGARDE_SLOT') === 'A' ? 'B' : 'A';
  const dossier = dossierSauvegardes();
  const date = Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  const nom = SAUVEGARDE.prefixe + ' (' + slot + ') — ' + date;

  const copie = DriveApp.getFileById(ss.getId()).makeCopy(nom, dossier);
  // Contrôle minimal : la copie doit avoir le même nombre d'onglets que l'original.
  if (SpreadsheetApp.openById(copie.getId()).getSheets().length !== ss.getSheets().length) {
    copie.setTrashed(true);
    throw new Error('La copie de sauvegarde est incomplète : sauvegarde annulée.');
  }
  // La copie est bonne : l'ancienne sauvegarde du même emplacement part à la corbeille.
  const motif = SAUVEGARDE.prefixe + ' (' + slot + ')';
  const fichiers = dossier.getFiles();
  while (fichiers.hasNext()) {
    const f = fichiers.next();
    if (f.getId() !== copie.getId() && f.getName().indexOf(motif) === 0) f.setTrashed(true);
  }
  props.setProperties({ SAUVEGARDE_SLOT: slot, SAUVEGARDE_DATE: date });
  journaliser(ss, { auteur: 'Système', action: 'sauvegarde', resume: 'Sauvegarde hebdomadaire : ' + nom });
  return nom;
}

/** À exécuter UNE FOIS depuis l'éditeur Apps Script : programme la sauvegarde du dimanche à 3 h et en fait une tout de suite. */
function installerSauvegardeHebdomadaire() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sauvegardeHebdomadaire') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sauvegardeHebdomadaire').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(3).create();
  return sauvegardeHebdomadaire();
}
