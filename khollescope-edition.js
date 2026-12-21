/**
 * khollescope-edition.js — onglets d'édition de prof.html : Bonus, Rattrapages, Déplacer, Programme.
 *
 * Ces onglets écrivent dans le classeur via l'application web Apps Script (Code.gs, URL dans la
 * constante URL_SCRIPT de prof.html). Dépend de khollescope-commun.js (extraireCreneaux, etc.).
 * prof.html appelle EDITION.init(etat) après chaque recherche, et EDITION.surOnglet(id) quand
 * on change d'onglet. etat = { nom, cle, exportWeb,  rowsParClasse, lundisParSemaine, surModification, surRattrapage }.
 */
(function () {
  'use strict';

  const CLE_CODE = 'khollescope_code_acces';
  const JOURS_FR = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const LOTS = ['Lot 1', 'Lot 2', 'Lot 3', 'Lot 4'];

  let etat = null;
  let compteur = 0;

  /* ------------------------------------------------------------------ */
  /* Utilitaires                                                         */
  /* ------------------------------------------------------------------ */

  const esc = (s) => escapeHtml(s);
  const zone = (id) => document.getElementById('zone-' + id);
  const pad = (n) => String(n).padStart(2, '0');

  function chargement(msg) {
    return '<div class="etat"><div class="spinner" role="status" aria-label="Chargement"></div>' + esc(msg) + '</div>';
  }
  function aujourdhui() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function versChampDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function depuisChampDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function heureAffichee(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
    return m ? (+m[1]) + 'h' + (m[2] === '00' ? '' : m[2]) : (hhmm || '');
  }
  function minutesVersChamp(m) { return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function libelleDate(d) { return JOURS_ABREGE[d.getDay()] + ' ' + formatJourMois(d); }
  function libelleDateLongue(d) { return JOURS_FR[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS_LONG[d.getMonth()]; }
  function horaireNet(it) {
    return (it.horaireLigne || '').replace(/^(lundi|mardi|mercredi|jeudi|vendredi|samedi)\s*/i, '').replace(/^[-–]\s*/, '').trim();
  }
  function libelleKholle(it) {
    return libelleDate(it.date) + ' · ' + it.classe + ' groupe ' + it.groupeIndex;
  }
  /** Premier lien https d'un texte (le partage d'un téléphone ajoute souvent un titre avant l'adresse). */
  function extraireLien(texte) {
    const m = /https:\/\/[^\s"'<>]+/i.exec(String(texte || ''));
    return m ? m[0] : '';
  }
  function erreurHtml(msg) { return '<div class="msg msg-erreur" role="alert">' + esc(msg) + '</div>'; }

  function lier(z, actions) {
    z.querySelectorAll('[data-act]').forEach((el) => {
      const f = actions[el.dataset.act];
      if (f) el.addEventListener('click', () => f(el));
    });
  }
  function focaliser(z) {
    const t = z.querySelector('.edit-titre');
    if (t) t.focus({ preventScroll: true });
  }
  function occupe(btn, texte) { btn.disabled = true; btn.textContent = texte; }

  /* ------------------------------------------------------------------ */
  /* Appels à Apps Script (JSONP, comme pour la lecture du classeur)     */
  /* ------------------------------------------------------------------ */

  const OPERATIONS_LECTURE = ['ping', 'bonus_lister', 'rattrapage_lister', 'historique'];
  const MSG_RESEAU = 'Impossible de joindre le service d’enregistrement. Vérifiez votre connexion ; si le problème persiste, prévenez le responsable du colloscope.';

  function appelJsonp(op, params) {
    const tentative = () => new Promise((resolve, reject) => {
      const nom = '__khedit_cb_' + (compteur++);
      const script = document.createElement('script');
      const minuteur = setTimeout(() => { nettoyer(); reject(new Error('Le serveur met trop de temps à répondre. Vérifiez votre connexion et réessayez.')); }, 40000);
      function nettoyer() { clearTimeout(minuteur); delete window[nom]; script.remove(); }
      window[nom] = (rep) => { nettoyer(); resolve(rep); };
      script.onerror = () => {
        nettoyer();
        const e = new Error(navigator.onLine === false ? 'Vous êtes hors connexion : cette action nécessite internet.' : MSG_RESEAU);
        e.reseau = true;
        reject(e);
      };
      const charge = Object.assign({ op: op, code: localStorage.getItem(CLE_CODE) || '' }, params);
      script.src = URL_SCRIPT + (URL_SCRIPT.indexOf('?') >= 0 ? '&' : '?') +
        'callback=' + nom + '&p=' + encodeURIComponent(JSON.stringify(charge)) + '&_=' + Date.now();
      document.head.appendChild(script);
    });
    // Une seule nouvelle tentative, et seulement pour les lectures : rejouer une écriture pourrait la doubler.
    return tentative().catch((e) => {
      if (e && e.reseau && OPERATIONS_LECTURE.indexOf(op) >= 0) return new Promise((r) => setTimeout(r, 1200)).then(tentative);
      throw e;
    });
  }

  function demanderCode(message) {
    return new Promise((resolve) => {
      const fond = document.createElement('div');
      fond.className = 'edit-fond';
      fond.innerHTML =
        '<div class="edit-dialogue" role="dialog" aria-modal="true" aria-labelledby="edit-code-titre">' +
        '<h2 id="edit-code-titre">Code d’accès</h2><p>' + esc(message) + '</p>' +
        '<input type="password" id="edit-code" autocomplete="off" aria-label="Code d’accès">' +
        '<button type="button" class="btn-gros" id="edit-code-ok">Valider</button></div>';
      document.body.appendChild(fond);
      const champ = fond.querySelector('#edit-code');
      champ.focus();
      const valider = () => { const v = champ.value.trim(); if (!v) return; fond.remove(); resolve(v); };
      fond.querySelector('#edit-code-ok').addEventListener('click', valider);
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') valider(); });
    });
  }

  async function executer(op, params) {
    if (typeof URL_SCRIPT === 'undefined' || !URL_SCRIPT) throw new Error('Cette fonction n’est pas encore activée.');
    const appel = window.__khAppel || appelJsonp;
    for (let essai = 0; essai < 3; essai++) {
      const rep = await appel(op, params);
      if (rep && rep.code) {
        const c = await demanderCode(essai === 0 ? 'Saisissez le code d’accès donné par le responsable du colloscope.' : 'Code incorrect, merci de réessayer.');
        localStorage.setItem(CLE_CODE, c);
        continue;
      }
      if (!rep || !rep.ok) throw new Error((rep && rep.erreur) || 'Une erreur est survenue.');
      return rep;
    }
    throw new Error('Code d’accès incorrect.');
  }

  function verifierPret(z) {
    if (typeof URL_SCRIPT === 'undefined' || !URL_SCRIPT) {
      z.innerHTML = '<div class="etat">Cette fonction sera disponible prochainement.</div>';
      return false;
    }
    if (!etat) {
      z.innerHTML = '<div class="etat">Saisissez votre nom en haut de la page pour commencer.</div>';
      return false;
    }
    if (!etat.cle) {
      z.innerHTML = '<div class="etat">Votre nom n’a pas été reconnu dans le classeur. Vérifiez son orthographe.</div>';
      return false;
    }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Données communes                                                    */
  /* ------------------------------------------------------------------ */

  function nomsDisponibles(sauf) {
    return Object.keys(etat.exportWeb.heuresParNom)
      .filter((n) => n && !/^\d+$/.test(n) && normaliserTexte(n) !== normaliserTexte(sauf))
      .sort((a, b) => a.localeCompare(b, 'fr'));
  }

  /** Khôlles d'un khôlleur (clé du bilan), de `passeJours` jours en arrière jusqu'à la fin de l'année. */
  function kholles(cle, passeJours) {
    const limite = aujourdhui();
    limite.setDate(limite.getDate() - passeJours);
    const res = [];
    for (const classe of CLASSES_CONNUES) {
      const rows = etat.rowsParClasse && etat.rowsParClasse[classe];
      if (!rows) continue;
      res.push(...extraireCreneaux(rows, classe, {
        nomRecherche: cle, pivotMathsTB1: etat.exportWeb.pivot, exportWeb: etat.exportWeb,
      }));
    }
    return res
      .filter((it) => !estReporte(it) && it.numeroSemaine !== null && it.numeroSemaine !== undefined && it.date >= limite)
      .sort(comparerCreneaux);
  }

  /** Khôlles jusqu'à `horizon` semaines à partir d'aujourd'hui ; `reste` indique s'il y en a au-delà. */
  function visibles(tous, horizon) {
    const fin = aujourdhui();
    fin.setDate(fin.getDate() + horizon * 7);
    return { liste: tous.filter((it) => it.date <= fin), reste: tous.some((it) => it.date > fin) };
  }

  function htmlCartes(liste, avecProf) {
    return '<div class="kliste">' + liste.map((it, i) => {
      const d = it.date;
      const details = [horaireNet(it), it.matiere, it.salle].filter(Boolean).join(' · ');
      return '<button type="button" class="kcarte" data-act="choisir" data-i="' + i + '" style="--c:' + couleurClasse(it.classe) + ';">' +
        '<span class="kdate"><span>' + JOURS_ABREGE[d.getDay()] + '</span><b>' + d.getDate() + '</b><span>' + MOIS_ABREGE[d.getMonth()] + '</span></span>' +
        '<span class="kcorps"><strong>' + esc(it.classe) + ' – Groupe ' + it.groupeIndex + '</strong>' +
        '<span>' + esc(details) + '</span>' +
        (avecProf ? '<span>' + esc((it.civilite ? it.civilite + ' ' : '') + it.nom) + '</span>' : '') +
        (nomJourFerie(d) ? '<span class="ferie-tag">⚠ Jour férié : ' + esc(nomJourFerie(d)) + '</span>' : '') +
        '</span><span class="chevron" aria-hidden="true">›</span></button>';
    }).join('') + '</div>';
  }

  /** Déclaré ? (clé du khôlleur, index de lot 0-3) */
  function lotDeclare(cle, l) {
    const d = etat.exportWeb.detailParNom[cle];
    if (!d) return false;
    const decl = d.statut === 'E' ? etat.exportWeb.declarations.ext : etat.exportWeb.declarations.lycee;
    return !!decl[l];
  }
  function lotCourantDe(cle) {
    for (let l = 0; l < 4; l++) if (!lotDeclare(cle, l)) return l;
    return 3;
  }
  function lotDeSemaine(cle, semaine) {
    const d = etat.exportWeb.detailParNom[cle];
    if (!d) return -1;
    const sem = d.statut === 'E' ? etat.exportWeb.semaines.ext : etat.exportWeb.semaines.lycee;
    return sem.findIndex((s) => s && semaine >= s[0] && semaine <= s[1]);
  }
  function avertissementsLot(cles, semaine) {
    const msgs = [];
    new Set(cles).forEach((cle) => {
      const l = lotDeSemaine(cle, semaine);
      if (l >= 0 && lotDeclare(cle, l)) {
        msgs.push('Le lot ' + (l + 1) + ' est déjà déclaré pour ' + cle + ' : cette modification change son décompte d’heures.');
      }
    });
    return msgs;
  }
  function htmlAvertissements(msgs) {
    return msgs.map((m) => '<div class="msg msg-attention" role="note">⚠ ' + esc(m) + '</div>').join('');
  }

  function semaineDeDate(date) {
    for (const [num, lundi] of Object.entries(etat.lundisParSemaine || {})) {
      const fin = new Date(lundi.getTime());
      fin.setDate(fin.getDate() + 6);
      if (date >= lundi && date <= fin) return Number(num);
    }
    return null;
  }

  function apresModification() {
    if (etat && typeof etat.surModification === 'function') etat.surModification();
  }

  /* ------------------------------------------------------------------ */
  /* Contrôle des chevauchements (déplacements et rattrapages)           */
  /* ------------------------------------------------------------------ */

  function minutesDe(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }
  function heureMin(min) { return Math.floor(min / 60) + 'h' + (min % 60 ? pad(min % 60) : ''); }
  function memeJourDate(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function motifKholleur(cle) {
    return new RegExp('(?:^|\\b)' + String(cle).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\b|$)', 'i');
  }
  function memeEleve(a, b) {
    const x = normaliserTexte(a), y = normaliserTexte(b);
    return !!x && !!y && (x === y || (y.length >= 3 && x.indexOf(y) >= 0) || (x.length >= 3 && y.indexOf(x) >= 0));
  }

  /**
   * Relit les onglets du colloscope et les rattrapages juste avant le contrôle : un changement fait depuis
   * l'ouverture de la page est ainsi pris en compte. Si le réseau échoue, on garde les données déjà chargées.
   */
  async function donneesPourControle() {
    const rows = {};
    for (const classe of CLASSES_CONNUES) {
      try { rows[classe] = await chargerOnglet(ONGLETS[classe]); } catch (e) { rows[classe] = etat.rowsParClasse[classe]; }
      if (rows[classe]) etat.rowsParClasse[classe] = rows[classe];
    }
    let ratt = [];
    try { ratt = await chargerRattrapages({}); } catch (e) { ratt = []; }
    return { rows: rows, ratt: ratt };
  }

  /**
   * Raisons pour lesquelles un créneau (date + heures) chevauche une autre séance :
   *  - le groupe concerné a déjà une khôlle à ce moment-là (ou, pour un rattrapage, les étudiants cochés) ;
   *  - un étudiant du groupe a déjà un rattrapage à ce moment-là ;
   *  - le khôlleur a déjà une khôlle ou un rattrapage à ce moment-là, dans n'importe quelle classe.
   * o = { classe, groupe, eleves (null = tout le groupe), date, debut, fin, kholleur, ignorer }
   * « ignorer » désigne la khôlle qu'on déplace, pour ne pas la comparer à elle-même.
   */
  function conflitsCreneau(donnees, o) {
    const debut = minutesDe(o.debut), fin = minutesDe(o.fin);
    if (debut === null || fin === null) return [];
    const raisons = [];
    const ajouter = (t) => { if (raisons.indexOf(t) < 0) raisons.push(t); };
    const motif = motifKholleur(o.kholleur);
    const moi = o.kholleur === etat.cle;
    const quand = (it, plage) => libelleDate(it.date) + ' de ' + heureMin(plage.debut) + ' à ' + heureMin(plage.fin);
    const qui = (it) => (it.civilite ? it.civilite + ' ' : '') + it.nom;

    for (const classe of CLASSES_CONNUES) {
      const rows = donnees.rows[classe];
      if (!rows) continue;
      const groupes = extraireNomsGroupes(rows);
      for (const it of extraireCreneaux(rows, classe, {})) {
        if (!groupes[it.groupeIndex] || !it.matiere || !it.date || estReporte(it)) continue;
        if (o.ignorer && it.classe === o.ignorer.classe && it.groupeIndex === o.ignorer.groupeIndex &&
            it.numeroSemaine === o.ignorer.numeroSemaine && it.brut === o.ignorer.brut) continue;
        if (!memeJourDate(it.date, o.date)) continue;
        const plage = plageHoraire(it.horaireLigne);
        if (!plage || !(debut < plage.fin && plage.debut < fin)) continue;
        if (it.classe === o.classe && it.groupeIndex === o.groupe) {
          ajouter('Le groupe ' + o.groupe + ' de ' + o.classe + ' a déjà une khôlle' + (it.matiere ? ' de ' + it.matiere : '') + ' le ' + quand(it, plage) + (it.nom ? ' (avec ' + qui(it) + ')' : '') + '.');
        } else if (motif.test(it.nom || '')) {
          ajouter((moi ? 'Vous avez' : o.kholleur + ' a') + ' déjà une khôlle le ' + quand(it, plage) + ' : ' + it.classe + ' groupe ' + it.groupeIndex + (it.matiere ? ' (' + it.matiere + ')' : '') + '.');
        }
      }
    }

    for (const r of donnees.ratt) {
      if (!r.date || !memeJourDate(r.date, o.date)) continue;
      const plage = plageHoraire(r.horaireLigne);
      if (!plage || !(debut < plage.fin && plage.debut < fin)) continue;
      if (r.classe === o.classe && r.groupeIndex === o.groupe && (!o.eleves || o.eleves.some((e) => memeEleve(e, r.eleve)))) {
        ajouter('L’étudiant ' + r.eleve + ' a déjà un rattrapage le ' + quand(r, plage) + (r.matiere ? ' (' + r.matiere + ')' : '') + '.');
      } else if (motif.test(r.nom || '')) {
        ajouter((moi ? 'Vous avez' : o.kholleur + ' a') + ' déjà un rattrapage le ' + quand(r, plage) + ' : ' + r.classe + ' groupe ' + r.groupeIndex + '.');
      }
    }
    return raisons;
  }

  function htmlConflits(raisons) {
    if (!raisons || !raisons.length) return '';
    const vues = raisons.slice(0, 4);
    return '<div class="msg msg-erreur" role="alert"><strong>Ce créneau n’est pas possible :</strong><ul class="liste-conflits">' +
      vues.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ul>' +
      (raisons.length > vues.length ? '<div>… et ' + (raisons.length - vues.length) + ' autre(s).</div>' : '') +
      '<div>Choisissez un autre jour ou un autre horaire.</div></div>';
  }

  /* ------------------------------------------------------------------ */
  /* Historique (Déplacer) avec bouton Annuler               */
  /* ------------------------------------------------------------------ */

  function formatQuand(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return libelleDate(d) + ' à ' + d.getHours() + 'h' + pad(d.getMinutes());
  }

  async function afficherHistorique(conteneur, action) {
    if (!conteneur) return;
    conteneur.innerHTML = '';
    let rep;
    try { rep = await executer('historique', { nom: etat.cle }); } catch (e) { return; }
    const liste = (rep.entrees || []).filter((e) => e.action === action).slice(0, 5);
    if (!liste.length) return;
    conteneur.innerHTML = '<h3 class="edit-sous-titre">Mes modifications récentes</h3><ul class="histo">' +
      liste.map((e) =>
        '<li><span class="hq">' + esc(formatQuand(e.quand)) + '</span><span class="hr">' + esc(e.resume) + '</span>' +
        (e.statut === 'actif'
          ? '<button type="button" class="btn-lien" data-id="' + esc(e.id) + '">Annuler cette modification</button>'
          : '<span class="hs">Annulée</span>') + '</li>').join('') + '</ul><div class="histo-msg" aria-live="polite"></div>';
    conteneur.querySelectorAll('button.btn-lien').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!b.dataset.confirme) {
          b.dataset.confirme = '1';
          b.textContent = 'Oui, annuler';
          b.classList.add('danger');
          return;
        }
        occupe(b, 'Annulation…');
        try {
          await executer('annuler', { nom: etat.cle, id: b.dataset.id });
          apresModification();
          await afficherHistorique(conteneur, action);
          conteneur.insertAdjacentHTML('beforeend', '<div class="msg msg-ok" role="status">✔ Modification annulée.</div>');
        } catch (e) {
          conteneur.querySelector('.histo-msg').innerHTML = erreurHtml(e.message);
          b.disabled = false; b.textContent = 'Annuler cette modification'; delete b.dataset.confirme; b.classList.remove('danger');
        }
      });
    });
  }

  /* ================================================================== */
  /* ONGLET BONUS                                                        */
  /* ================================================================== */

  const B = { ecran: 'liste', liste: [], message: null, suppression: null, erreur: null };

  async function chargerBonus() {
    const z = zone('bonus');
    if (!verifierPret(z)) return;
    z.innerHTML = chargement('Chargement de vos bonus…');
    try {
      const rep = await executer('bonus_lister', { nom: etat.cle });
      B.liste = rep.liste || [];
      B.erreur = null;
    } catch (e) {
      z.innerHTML = erreurHtml(e.message) + '<button type="button" class="btn-sec" id="bonus-reessayer">Réessayer</button>';
      z.querySelector('#bonus-reessayer').addEventListener('click', chargerBonus);
      return;
    }
    renderBonus(false);
  }

  function dateCourteBonus(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? m[3] + '/' + m[2] : (iso || '');
  }

  function renderBonus(focus) {
    const z = zone('bonus');
    if (!verifierPret(z)) return;
    if (B.ecran === 'formulaire') return renderFormBonus(z);

    let html = '<h2 class="edit-titre" tabindex="-1">Mes bonus</h2>' +
      '<p class="edit-aide">Heures ajoutées ou retirées à la main (remplacement, conception d’un DS…). Elles sont comptées dans votre bilan.</p>';
    if (B.message) html += '<div class="msg msg-ok" role="status">' + esc(B.message) + '</div>';
    if (B.erreur) html += erreurHtml(B.erreur);
    html += '<button type="button" class="btn-gros" data-act="ajouter">＋ Ajouter un bonus</button>';
    if (!B.liste.length) {
      html += '<div class="etat">Aucun bonus enregistré à votre nom.</div>';
    } else {
      html += '<ul class="bonus-liste">' + B.liste.map((b) => {
        const confirmation = B.suppression === b.ligne;
        return '<li class="bonus-carte"><div class="bonus-haut"><span>' + esc(dateCourteBonus(b.date)) + ' · ' + esc(b.lot) + ' · ' + esc(b.classe) +
          '</span><strong class="' + (b.heures < 0 ? 'neg' : 'pos') + '">' + esc(formatHeuresSignees(b.heures)) + '</strong></div>' +
          '<div class="bonus-just">' + esc(b.justification) + '</div>' +
          (confirmation
            ? '<div class="bonus-confirm"><span>Supprimer ce bonus ?</span><button type="button" class="btn-sec danger" data-act="supprimer-oui" data-ligne="' + b.ligne + '">Oui, supprimer</button>' +
              '<button type="button" class="btn-sec" data-act="supprimer-non">Non</button></div>'
            : '<button type="button" class="btn-lien" data-act="supprimer" data-ligne="' + b.ligne + '">Supprimer</button>') +
          '</li>';
      }).join('') + '</ul>';
    }
    z.innerHTML = html;
    B.message = null;
    lier(z, {
      ajouter: () => { B.ecran = 'formulaire'; B.erreur = null; renderBonus(true); },
      supprimer: (el) => { B.suppression = Number(el.dataset.ligne); renderBonus(false); },
      'supprimer-non': () => { B.suppression = null; renderBonus(false); },
      'supprimer-oui': async (el) => {
        const b = B.liste.find((x) => x.ligne === Number(el.dataset.ligne));
        if (!b) return;
        occupe(el, 'Suppression…');
        try {
          await executer('bonus_supprimer', { nom: etat.cle, ligne: b.ligne, empreinte: b.empreinte });
          B.suppression = null;
          B.message = '✔ Bonus supprimé.';
          apresModification();
        } catch (e) { B.erreur = e.message; B.suppression = null; }
        chargerBonus();
      },
    });
    if (focus) focaliser(z);
  }

  function renderFormBonus(z) {
    const lotDef = lotCourantDe(etat.cle);
    z.innerHTML =
      '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
      '<h2 class="edit-titre" tabindex="-1">Ajouter un bonus</h2>' +
      '<p class="edit-aide">Exemples : « Conception et correction du DS1 », « Remplacement de M. Martin le 9 novembre ».</p>' +
      '<div class="champ-edit"><label for="b-date">Date</label><input id="b-date" type="date" value="' + versChampDate(aujourdhui()) + '"></div>' +
      '<div class="champ-edit"><label for="b-lot">Lot</label><select id="b-lot">' +
      LOTS.map((l, i) => '<option value="' + l + '"' + (i === lotDef ? ' selected' : '') + '>' + l + (lotDeclare(etat.cle, i) ? ' (déjà déclaré)' : '') + '</option>').join('') +
      '</select><p class="edit-note" id="b-lot-note"></p></div>' +
      '<div class="champ-edit"><label for="b-classe">Classe concernée</label><select id="b-classe">' +
      CLASSES_CONNUES.map((c) => '<option value="' + c + '">' + c + '</option>').join('') + '</select></div>' +
      '<fieldset class="champ-edit"><legend>Type d’ajustement</legend>' +
      '<label class="radio-gros"><input type="radio" name="b-sens" value="1" checked> Heures en plus (+)</label>' +
      '<label class="radio-gros"><input type="radio" name="b-sens" value="-1"> Heures en moins (−)</label></fieldset>' +
      '<div class="champ-edit"><label for="b-h">Nombre d’heures</label><input id="b-h" type="number" inputmode="decimal" step="0.25" min="0" placeholder="Ex : 1,5"></div>' +
      '<div class="champ-edit"><label for="b-j">Justification</label><input id="b-j" type="text" maxlength="200" placeholder="Ex : Conception et correction du DS1"></div>' +
      '<div id="b-err"></div>' +
      '<button type="button" class="btn-gros" data-act="enregistrer">Enregistrer le bonus</button>' +
      '<button type="button" class="btn-sec" data-act="retour">Annuler</button>';

    const majNote = () => {
      const l = LOTS.indexOf(z.querySelector('#b-lot').value);
      z.querySelector('#b-lot-note').textContent = lotDeclare(etat.cle, l)
        ? 'Ce lot est déjà déclaré : ce bonus sera pris en compte dans les heures du lot.' : '';
    };
    z.querySelector('#b-lot').addEventListener('change', majNote);
    majNote();

    lier(z, {
      retour: () => { B.ecran = 'liste'; renderBonus(true); },
      enregistrer: async (btn) => {
        const err = z.querySelector('#b-err');
        const date = z.querySelector('#b-date').value;
        const h = parseFloat(z.querySelector('#b-h').value);
        const just = z.querySelector('#b-j').value.trim();
        const sens = Number(z.querySelector('input[name="b-sens"]:checked').value);
        if (!depuisChampDate(date)) { err.innerHTML = erreurHtml('Merci de choisir une date.'); return; }
        if (!(h > 0)) { err.innerHTML = erreurHtml('Merci d’indiquer un nombre d’heures supérieur à 0.'); return; }
        if (!just) { err.innerHTML = erreurHtml('Merci d’indiquer une justification.'); return; }
        occupe(btn, 'Enregistrement…');
        try {
          await executer('bonus_ajouter', {
            nom: etat.cle, date: date, lot: z.querySelector('#b-lot').value, classe: z.querySelector('#b-classe').value,
            heures: sens * h, justification: just,
          });
          B.ecran = 'liste';
          B.message = '✔ Bonus enregistré. Il est déjà compté dans votre bilan.';
          apresModification();
          chargerBonus();
        } catch (e) {
          err.innerHTML = erreurHtml(e.message);
          btn.disabled = false; btn.textContent = 'Enregistrer le bonus';
        }
      },
    });
    focaliser(z);
  }

  /* ================================================================== */
  /* ONGLET RATTRAPAGES                                                  */
  /* ================================================================== */

  const T = { etape: 'liste', liste: [], message: null, erreur: null, suppression: null, passe: 42, affiche: [], choix: null, eleves: [], creneau: null, noms: [], conflits: [] };

  function resetT() {
    Object.assign(T, { etape: 'liste', message: null, erreur: null, suppression: null, passe: 42, affiche: [], choix: null, eleves: [], creneau: null, noms: [], conflits: [] });
  }

  async function chargerRattrapagesProf() {
    const z = zone('rattrapages');
    if (!verifierPret(z)) return;
    if (T.etape !== 'liste') { renderRattrapages(false); return; }
    z.innerHTML = chargement('Chargement de vos rattrapages…');
    try {
      const rep = await executer('rattrapage_lister', { nom: etat.cle });
      T.liste = rep.liste || [];
    } catch (e) {
      z.innerHTML = erreurHtml(e.message) + '<button type="button" class="btn-sec" id="ratt-reessayer">Réessayer</button>';
      z.querySelector('#ratt-reessayer').addEventListener('click', chargerRattrapagesProf);
      return;
    }
    renderRattrapages(false);
  }

  function horaireRattrapage(debut, fin) { return heureAffichee(debut) + ' – ' + heureAffichee(fin); }

  function renderRattrapages(focus) {
    const z = zone('rattrapages');
    if (!verifierPret(z)) return;

    if (T.etape === 'liste') {
      let html = '<h2 class="edit-titre" tabindex="-1">Rattrapages</h2>' +
        '<p class="edit-aide">Un étudiant a manqué sa khôlle (maladie…) et la rattrape sur un autre créneau ? Inscrivez-le ici : ' +
        'le rattrapage apparaîtra dans le planning de l’étudiant et dans le vôtre. Cela ne modifie pas les heures du bilan.</p>';
      if (T.message) html += '<div class="msg msg-ok" role="status">' + esc(T.message) + '</div>';
      if (T.erreur) html += erreurHtml(T.erreur);
      html += '<button type="button" class="btn-gros" data-act="ajouter">＋ Ajouter un rattrapage</button>';
      html += '<h3 class="edit-sous-titre">Mes rattrapages à venir</h3>';
      if (!T.liste.length) {
        html += '<div class="etat">Aucun rattrapage à venir à votre nom.</div>';
      } else {
        html += '<ul class="bonus-liste">' + T.liste.map((r) => {
          const d = depuisChampDate(r.date);
          const confirmation = T.suppression === r.ligne;
          return '<li class="bonus-carte"><div class="bonus-haut"><span>' + esc(d ? libelleDate(d) : r.date) + ' · ' + esc(r.horaire) + '</span>' +
            '<strong>' + esc(r.classe) + ' – G' + esc(r.groupe) + '</strong></div>' +
            '<div class="bonus-just">' + esc(r.eleve) + '</div>' +
            '<div class="bonus-haut"><span>' + esc([r.matiere, r.salle ? 'salle ' + r.salle : ''].filter(Boolean).join(' · ')) + '</span></div>' +
            (confirmation
              ? '<div class="bonus-confirm"><span>Supprimer ce rattrapage ?</span><button type="button" class="btn-sec danger" data-act="supprimer-oui" data-ligne="' + r.ligne + '">Oui, supprimer</button>' +
                '<button type="button" class="btn-sec" data-act="supprimer-non">Non</button></div>'
              : '<button type="button" class="btn-lien" data-act="supprimer" data-ligne="' + r.ligne + '">Supprimer</button>') + '</li>';
        }).join('') + '</ul>';
      }
      z.innerHTML = html;
      T.message = null; T.erreur = null;
      lier(z, {
        ajouter: () => { resetT(); T.etape = 'kholle'; renderRattrapages(true); },
        supprimer: (el) => { T.suppression = Number(el.dataset.ligne); renderRattrapages(false); },
        'supprimer-non': () => { T.suppression = null; renderRattrapages(false); },
        'supprimer-oui': async (el) => {
          const r = T.liste.find((x) => x.ligne === Number(el.dataset.ligne));
          if (!r) return;
          occupe(el, 'Suppression…');
          try {
            await executer('rattrapage_supprimer', { nom: etat.cle, ligne: r.ligne, empreinte: r.empreinte });
            T.message = '✔ Rattrapage supprimé.';
            apresRattrapage();
          } catch (e) { T.erreur = e.message; }
          T.suppression = null;
          chargerRattrapagesProf();
        },
      });
    } else if (T.etape === 'kholle') {
      const fin = aujourdhui();
      fin.setDate(fin.getDate() + 7);
      T.affiche = kholles(etat.cle, T.passe).filter((it) => it.date <= fin).reverse();
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Quelle khôlle l’étudiant a-t-il manquée ?</h2>' +
        (T.affiche.length ? htmlCartes(T.affiche, false) : '<div class="etat">Aucune khôlle trouvée sur cette période.</div>') +
        (T.passe < 300 ? '<button type="button" class="btn-sec" data-act="plus">Voir des khôlles plus anciennes</button>' : '');
      lier(z, {
        retour: () => { resetT(); chargerRattrapagesProf(); },
        plus: () => { T.passe += 42; renderRattrapages(false); },
        choisir: (el) => {
          T.choix = T.affiche[Number(el.dataset.i)];
          const rows = etat.rowsParClasse[T.choix.classe];
          const txt = (rows ? extraireNomsGroupes(rows)[T.choix.groupeIndex] : '') || '';
          T.noms = txt ? txt.split(', ') : [];
          T.eleves = [];
          T.etape = 'eleves'; T.erreur = null;
          renderRattrapages(true);
        },
      });
    } else if (T.etape === 'eleves') {
      const it = T.choix;
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Qui doit rattraper ?</h2>' +
        '<p class="edit-aide">' + esc(libelleKholle(it)) + (it.matiere ? ' · ' + esc(it.matiere) : '') + '</p>' +
        (T.noms.length
          ? '<fieldset class="champ-edit"><legend class="sr-only">Étudiants</legend>' + T.noms.map((n, i) =>
              '<label class="radio-gros"><input type="checkbox" name="r-eleve" value="' + esc(n) + '"' + (T.eleves.indexOf(n) >= 0 ? ' checked' : '') + '> ' + esc(n) + '</label>').join('') + '</fieldset>'
          : '<div class="msg msg-attention" role="note">Les noms des étudiants de ce groupe n’ont pas été trouvés dans le colloscope : le rattrapage ne peut pas être enregistré depuis l’application.</div>') +
        (T.erreur ? erreurHtml(T.erreur) : '') +
        (T.noms.length ? '<button type="button" class="btn-gros" data-act="suite">Continuer</button>' : '');
      lier(z, {
        retour: () => { T.etape = 'kholle'; T.erreur = null; renderRattrapages(true); },
        suite: () => {
          T.eleves = Array.from(z.querySelectorAll('input[name="r-eleve"]:checked')).map((c) => c.value);
          if (!T.eleves.length) { T.erreur = 'Cochez au moins un étudiant.'; renderRattrapages(false); return; }
          const p = plageHoraire(T.choix.horaireLigne);
          const dem = new Date(); dem.setDate(dem.getDate() + 1);
          T.creneau = T.creneau || {
            date: versChampDate(dem), debut: p ? minutesVersChamp(p.debut) : '', fin: p ? minutesVersChamp(p.fin) : '',
            salle: T.choix.salle || '', kholleur: etat.cle,
          };
          T.etape = 'creneau'; T.erreur = null;
          renderRattrapages(true);
        },
      });
    } else if (T.etape === 'creneau') {
      const c = T.creneau;
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Sur quel créneau ?</h2>' +
        '<div class="champ-edit"><label for="t-date">Date du rattrapage</label><input id="t-date" type="date" value="' + c.date + '"></div>' +
        '<div class="champ-ligne"><div class="champ-edit"><label for="t-debut">De</label><input id="t-debut" type="time" value="' + c.debut + '"></div>' +
        '<div class="champ-edit"><label for="t-fin">À</label><input id="t-fin" type="time" value="' + c.fin + '"></div></div>' +
        '<div class="champ-edit"><label for="t-salle">Salle</label><input id="t-salle" type="text" value="' + esc(c.salle) + '"></div>' +
        '<div class="champ-edit"><label for="t-kh">Khôlleur</label><select id="t-kh">' +
        [etat.cle].concat(nomsDisponibles(etat.cle)).map((n) => '<option value="' + esc(n) + '"' + (n === c.kholleur ? ' selected' : '') + '>' + esc(n) + (n === etat.cle ? ' (vous)' : '') + '</option>').join('') +
        '</select></div>' +
        (T.erreur ? erreurHtml(T.erreur) : '') +
        htmlConflits(T.conflits) +
        '<button type="button" class="btn-gros" data-act="suite">Continuer</button>';
      lier(z, {
        retour: () => { T.etape = 'eleves'; T.erreur = null; T.conflits = []; renderRattrapages(true); },
        suite: async (btn) => {
          T.creneau = {
            date: z.querySelector('#t-date').value, debut: z.querySelector('#t-debut').value, fin: z.querySelector('#t-fin').value,
            salle: z.querySelector('#t-salle').value.trim(), kholleur: z.querySelector('#t-kh').value,
          };
          const k = T.creneau;
          const echec = (m) => { T.erreur = m; renderRattrapages(false); };
          if (!depuisChampDate(k.date)) return echec('Merci de choisir une date.');
          if (nomJourFerie(depuisChampDate(k.date))) return echec('Ce jour est férié (' + nomJourFerie(depuisChampDate(k.date)) + ') : choisissez un autre jour.');
          if (!k.debut || !k.fin) return echec('Merci d’indiquer l’heure de début et l’heure de fin.');
          if (k.fin <= k.debut) return echec('L’heure de fin doit être après l’heure de début.');
          T.conflits = [];
          occupe(btn, 'Vérification…');
          // Pas de chevauchement avec une khôlle du groupe, un rattrapage des étudiants cochés ou le khôlleur.
          const donnees = await donneesPourControle();
          T.conflits = conflitsCreneau(donnees, {
            classe: T.choix.classe, groupe: T.choix.groupeIndex, eleves: T.eleves, date: depuisChampDate(k.date),
            debut: k.debut, fin: k.fin, kholleur: k.kholleur, ignorer: null,
          });
          if (T.conflits.length) { T.erreur = null; renderRattrapages(false); return; }
          T.etape = 'confirm'; T.erreur = null;
          renderRattrapages(true);
        },
      });
    } else if (T.etape === 'confirm') {
      const it = T.choix, k = T.creneau, d = depuisChampDate(k.date);
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Vérifiez avant de valider</h2>' +
        '<div class="recap"><div><span class="recap-etiq">Manquée</span> ' + esc(libelleKholle(it)) + (it.matiere ? ' · ' + esc(it.matiere) : '') + '</div>' +
        '<div><span class="recap-etiq">Étudiant' + (T.eleves.length > 1 ? 's' : '') + '</span> <strong>' + esc(T.eleves.join(', ')) + '</strong></div>' +
        '<div><span class="recap-etiq">Rattrapage</span> <strong>' + esc(libelleDateLongue(d) + ', ' + horaireRattrapage(k.debut, k.fin)) + '</strong>' +
        (k.salle ? ' · salle ' + esc(k.salle) : '') + '</div>' +
        '<div><span class="recap-etiq">Avec</span> ' + esc(k.kholleur) + '</div></div>' +
        (T.erreur ? erreurHtml(T.erreur) : '') +
        '<button type="button" class="btn-gros" data-act="valider">Enregistrer le rattrapage</button>' +
        '<button type="button" class="btn-sec" data-act="retour">Modifier</button>';
      lier(z, {
        retour: () => { T.etape = 'creneau'; T.erreur = null; renderRattrapages(true); },
        valider: async (btn) => {
          occupe(btn, 'Enregistrement…');
          try {
            const rep = await executer('rattrapage_ajouter', {
              nom: etat.cle, classe: it.classe, groupe: it.groupeIndex, eleves: T.eleves, date: k.date,
              matiere: it.matiere || '', debut: k.debut, fin: k.fin, salle: k.salle, kholleur: k.kholleur,
            });
            T.resultat = rep; T.etape = 'ok'; T.erreur = null;
            apresRattrapage();
          } catch (e) { T.erreur = e.message; }
          renderRattrapages(true);
        },
      });
    } else if (T.etape === 'ok') {
      const dejaLa = T.resultat && T.resultat.ignores ? ' (' + T.resultat.ignores + ' déjà enregistré' + (T.resultat.ignores > 1 ? 's' : '') + ')' : '';
      z.innerHTML = '<h2 class="edit-titre" tabindex="-1">C’est enregistré</h2>' +
        '<div class="msg msg-ok" role="status">✔ Le rattrapage est inscrit' + esc(dejaLa) + '. Il apparaît dans le planning de l’étudiant et dans le vôtre.</div>' +
        '<button type="button" class="btn-gros" data-act="autre">Ajouter un autre rattrapage</button>' +
        '<button type="button" class="btn-sec" data-act="fin">Terminer</button>';
      lier(z, {
        autre: () => { resetT(); T.etape = 'kholle'; renderRattrapages(true); },
        fin: () => { resetT(); chargerRattrapagesProf(); },
      });
    }
    if (focus) focaliser(z);
  }

  function apresRattrapage() {
    if (etat && typeof etat.surRattrapage === 'function') etat.surRattrapage();
  }

  /* ================================================================== */
  /* ONGLET PROGRAMME                                                    */
  /* ================================================================== */

  const P = { etape: 'liste', horizon: 6, affiche: [], choix: null, message: null, erreur: null, suppression: false, droits: null, exclues: 0 };

  /** Adresse du Cahier de prépa de la classe (constante URLS_CAHIER_PREPA de prof.html), ou ''. */
  function urlCahier(classe) {
    const u = (typeof URLS_CAHIER_PREPA !== 'undefined' && URLS_CAHIER_PREPA && URLS_CAHIER_PREPA[classe]) || '';
    return lienProgrammeValide(u) ? u : '';
  }

  function resetP() { Object.assign(P, { etape: 'liste', horizon: 6, affiche: [], choix: null, message: null, erreur: null, suppression: false, droits: null, exclues: 0 }); }

  /** Semaines à venir de la personne, une entrée par classe + semaine + matière. */
  function semainesProf() {
    const debut = aujourdhui();
    debut.setDate(debut.getDate() - ((debut.getDay() + 6) % 7));
    const vues = new Map();
    kholles(etat.cle, 7).forEach((it) => {
      const lundi = it.dateSemaine || it.date;
      if (lundi < debut || !it.matiere) return;
      const k = cleProgramme(it.classe, it.numeroSemaine, it.matiere);
      if (!vues.has(k)) vues.set(k, { classe: it.classe, semaine: it.numeroSemaine, matiere: it.matiere, lundi: lundi });
    });
    return Array.from(vues.values()).sort((a, b) => a.lundi - b.lundi || a.classe.localeCompare(b.classe));
  }

  async function ouvrirProgramme() {
    const z = zone('programme');
    if (!verifierPret(z)) return;
    if (P.etape !== 'liste') { renderProgramme(false); return; }
    z.innerHTML = chargement('Chargement…');
    await chargerProgrammes();
    if (!P.droits) {
      // Seules les classes et matières dont la personne est professeur référent(e) sont proposées
      // (tableau Professeur / Classe / Matière de l'onglet NomsKholleurs ; contrôle refait côté serveur).
      const cles = [];
      semainesProf().forEach((w) => {
        if (!cles.some((c) => c.classe === w.classe && c.matiere === w.matiere)) cles.push({ classe: w.classe, matiere: w.matiere });
      });
      try {
        const rep = cles.length ? await executer('programme_droits', { nom: etat.cle, cles: cles }) : { autorises: [] };
        P.droits = new Set();
        cles.forEach((c, i) => { if (rep.autorises[i]) P.droits.add(cleProgramme(c.classe, 0, c.matiere)); });
      } catch (e) {
        z.innerHTML = erreurHtml(e.message) + '<button type="button" class="btn-sec" id="prog-reessayer">Réessayer</button>';
        z.querySelector('#prog-reessayer').addEventListener('click', ouvrirProgramme);
        return;
      }
    }
    renderProgramme(false);
  }

  function renderProgramme(focus) {
    const z = zone('programme');
    if (!verifierPret(z)) return;

    if (P.etape === 'liste') {
      const fin = aujourdhui();
      fin.setDate(fin.getDate() + P.horizon * 7);
      const toutesBrutes = semainesProf();
      const toutes = toutesBrutes.filter((w) => P.droits && P.droits.has(cleProgramme(w.classe, 0, w.matiere)));
      P.exclues = toutesBrutes.length - toutes.length;
      const liste = toutes.filter((w) => w.lundi <= fin);
      P.affiche = liste;
      let html = '<h2 class="edit-titre" tabindex="-1">Programme de khôlle</h2>' +
        '<p class="edit-aide">Collez le lien de votre programme de khôlle (par exemple le PDF déposé sur Cahier de prépa) : ' +
        'il s’affichera sur la carte de chaque khôlle de la semaine, dans le planning des étudiants. Fonction facultative, réservée au professeur référent de la classe et de la matière.</p>';
      if (P.message) html += '<div class="msg msg-ok" role="status">' + esc(P.message) + '</div>';
      if (!toutes.length) {
        html += '<div class="msg msg-info" role="note">' + (P.exclues
          ? 'Seul le professeur référent d’une classe et d’une matière peut en modifier le programme, et vous n’êtes référent(e) d’aucune de vos classes. ' +
            'Si c’est une erreur, prévenez le responsable du colloscope (onglet NomsKholleurs, colonnes V à X).'
          : 'Aucune semaine de khôlle à venir trouvée.') + '</div>';
      } else if (!liste.length) {
        html += '<div class="etat">Aucune semaine de khôlle à venir trouvée.</div>';
      } else {
        html += '<div class="kliste">' + liste.map((w, i) => {
          const pr = programmeDe(w.classe, w.semaine, w.matiere);
          return '<button type="button" class="kcarte" data-act="choisir" data-i="' + i + '" style="--c:' + couleurClasse(w.classe) + ';">' +
            '<span class="kdate"><span>sem.</span><b>' + w.lundi.getDate() + '</b><span>' + MOIS_ABREGE[w.lundi.getMonth()] + '</span></span>' +
            '<span class="kcorps"><strong>Semaine du ' + esc(formatJourMois(w.lundi)) + '</strong>' +
            '<span>' + esc(w.classe + ' · ' + w.matiere) + '</span>' +
            '<span class="' + (pr ? 'statut-ok' : 'statut-aucun') + '">' + (pr ? '✔ Programme ajouté' : 'Aucun programme') + '</span></span>' +
            '<span class="chevron" aria-hidden="true">›</span></button>';
        }).join('') + '</div>';
      }
      if (toutes.length > liste.length) html += '<button type="button" class="btn-sec" data-act="plus">Voir les semaines suivantes</button>';
      if (toutes.length && P.exclues) html += '<p class="edit-note-neutre">Seules les classes et matières dont vous êtes professeur référent(e) sont proposées.</p>';
      z.innerHTML = html;
      P.message = null;
      lier(z, {
        plus: () => { P.horizon += 6; renderProgramme(false); },
        choisir: (el) => { P.choix = P.affiche[Number(el.dataset.i)]; P.etape = 'form'; P.erreur = null; P.suppression = false; renderProgramme(true); },
      });
    } else if (P.etape === 'form') {
      const w = P.choix;
      const pr = programmeDe(w.classe, w.semaine, w.matiere);
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Programme de la semaine</h2>' +
        '<p class="edit-aide">Semaine du ' + esc(formatJourMois(w.lundi)) + ' · ' + esc(w.classe + ' · ' + w.matiere) + '</p>' +
        (urlCahier(w.classe)
          ? '<a class="btn-sec" href="' + esc(urlCahier(w.classe)) + '" target="_blank" rel="noopener noreferrer">↗ 1. Ouvrir le Cahier de prépa (' + esc(w.classe) + ')</a>'
          : '') +
        '<div class="champ-edit"><label for="p-lien">' + (urlCahier(w.classe) ? '2. ' : '') + 'Lien du programme</label>' +
        '<input id="p-lien" type="url" inputmode="url" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="https://cahier-de-prepa.fr/…" value="' + esc(pr ? pr.lien : '') + '">' +
        '<button type="button" class="btn-sec" data-act="coller">📋 ' + (urlCahier(w.classe) ? '3. ' : '') + 'Coller le lien copié</button>' +
        '<p class="edit-note-neutre" id="p-aide">Dans Cahier de prépa : appui long (ou clic droit) sur le document, puis « Copier l’adresse du lien » ; revenez ici et appuyez sur « Coller ». ' +
        'Les étudiants devront peut-être s’y connecter.</p></div>' +
        '<div class="champ-edit"><label for="p-texte">Précision (facultatif)</label>' +
        '<input id="p-texte" type="text" maxlength="120" placeholder="Ex : chapitres 3 et 4, exercices 1 à 12" value="' + esc(pr ? pr.texte : '') + '"></div>' +
        (P.erreur ? erreurHtml(P.erreur) : '') +
        '<button type="button" class="btn-gros" data-act="enregistrer">Enregistrer le programme</button>' +
        (pr ? (P.suppression
          ? '<div class="bonus-confirm"><span>Retirer ce programme ?</span><button type="button" class="btn-sec danger" data-act="supprimer-oui">Oui, retirer</button><button type="button" class="btn-sec" data-act="supprimer-non">Non</button></div>'
          : '<button type="button" class="btn-lien" data-act="supprimer">Retirer le programme</button>') : '');
      // Un texte collé avec du texte autour (partage depuis un téléphone) est réduit à son lien.
      z.querySelector('#p-lien').addEventListener('change', (e) => { const l = extraireLien(e.target.value); if (l) e.target.value = l; });
      lier(z, {
        coller: async () => {
          const aide = z.querySelector('#p-aide');
          try {
            const l = extraireLien(await navigator.clipboard.readText());
            if (l) { z.querySelector('#p-lien').value = l; aide.textContent = '✔ Lien collé.'; }
            else aide.textContent = 'Aucun lien trouvé dans ce que vous avez copié. Copiez d’abord l’adresse du document dans Cahier de prépa.';
          } catch (e) {
            aide.textContent = 'Le collage automatique n’est pas autorisé sur cet appareil : appuyez longuement dans le champ « Lien du programme », puis choisissez « Coller ».';
          }
        },
        retour: () => { P.etape = 'liste'; P.erreur = null; renderProgramme(true); },
        supprimer: () => { P.suppression = true; renderProgramme(false); },
        'supprimer-non': () => { P.suppression = false; renderProgramme(false); },
        'supprimer-oui': async (btn) => {
          occupe(btn, 'Suppression…');
          try {
            await executer('programme_supprimer', { nom: etat.cle, classe: w.classe, semaine: w.semaine, matiere: w.matiere });
            majProgrammeLocal(w.classe, w.semaine, w.matiere, '', '', '');
            P.message = '✔ Programme retiré.'; P.etape = 'liste'; P.erreur = null;
          } catch (e) { P.erreur = e.message; P.suppression = false; }
          renderProgramme(true);
        },
        enregistrer: async (btn) => {
          const lien = extraireLien(z.querySelector('#p-lien').value) || z.querySelector('#p-lien').value.trim();
          const texte = z.querySelector('#p-texte').value.trim();
          const echec = (m) => { P.erreur = m; renderProgramme(false); };
          if (!lienProgrammeValide(lien)) return echec('Collez un lien complet commençant par https://');
          occupe(btn, 'Enregistrement…');
          try {
            await executer('programme_enregistrer', { nom: etat.cle, classe: w.classe, semaine: w.semaine, matiere: w.matiere, lien: lien, texte: texte });
            majProgrammeLocal(w.classe, w.semaine, w.matiere, lien, texte, etat.cle);
            P.message = '✔ Programme enregistré. Il apparaît sur les cartes de la semaine.'; P.etape = 'liste'; P.erreur = null;
          } catch (e) { P.erreur = e.message; }
          renderProgramme(true);
        },
      });
    }
    if (focus) focaliser(z);
  }

  /* ================================================================== */
  /* ONGLET DÉPLACER                                                     */
  /* ================================================================== */

  const D = { etape: 'liste', tous: null, horizon: 6, choix: null, form: null, plan: null, erreur: null, idDernier: null, conflits: [] };

  function resetD() { Object.assign(D, { etape: 'liste', tous: null, horizon: 6, choix: null, form: null, plan: null, erreur: null, idDernier: null, conflits: [] }); }

  function prochainJourOuvre(date) {
    const d = new Date(date.getTime());
    do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || nomJourFerie(d));
    return d;
  }

  /** Prépare le formulaire de déplacement ; `suggerer` propose le prochain jour ouvré (khôlle un jour férié). */
  function ouvrirFormDeplacement(it, suggerer) {
    const p = plageHoraire(it.horaireLigne);
    D.choix = it;
    D.form = {
      date: versChampDate(suggerer ? prochainJourOuvre(it.date) : it.date),
      debut: p ? minutesVersChamp(p.debut) : '',
      fin: p ? minutesVersChamp(p.fin) : '',
      salle: it.salle || '',
    };
    D.etape = 'form';
    D.erreur = null;
  }

  function renderDeplacer(focus) {
    const z = zone('deplacer');
    if (!verifierPret(z)) return;
    if (!D.tous) D.tous = kholles(etat.cle, 0);

    if (D.etape === 'liste') {
      const v = visibles(D.tous, D.horizon);
      D.affiche = v.liste;
      z.innerHTML = '<h2 class="edit-titre" tabindex="-1">Déplacer une khôlle</h2>' +
        '<p class="edit-aide">Choisissez la khôlle à déplacer.</p>' +
        (v.liste.length ? htmlCartes(v.liste, false) : '<div class="etat">Aucune khôlle à venir trouvée.</div>') +
        (v.reste ? '<button type="button" class="btn-sec" data-act="plus">Voir les semaines suivantes</button>' : '') +
        '<div id="histo-deplacer"></div>';
      lier(z, {
        plus: () => { D.horizon += 6; renderDeplacer(false); },
        choisir: (el) => {
          const it = D.affiche[Number(el.dataset.i)];
          ouvrirFormDeplacement(it, !!nomJourFerie(it.date));
          renderDeplacer(true);
        },
      });
      afficherHistorique(z.querySelector('#histo-deplacer'), 'deplacer');
    } else if (D.etape === 'form') {
      const it = D.choix;
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Nouveau créneau</h2>' +
        '<div class="recap"><div>' + esc(libelleKholle(it)) + '</div><div>' + esc([horaireNet(it), it.matiere, it.salle].filter(Boolean).join(' · ')) + '</div></div>' +
        '<div class="champ-edit"><label for="d-date">Nouvelle date</label><input id="d-date" type="date" value="' + D.form.date + '" min="' + versChampDate(aujourdhui()) + '"></div>' +
        '<div class="champ-ligne"><div class="champ-edit"><label for="d-debut">De</label><input id="d-debut" type="time" value="' + D.form.debut + '"></div>' +
        '<div class="champ-edit"><label for="d-fin">À</label><input id="d-fin" type="time" value="' + D.form.fin + '"></div></div>' +
        '<div class="champ-edit"><label for="d-salle">Salle</label><input id="d-salle" type="text" value="' + esc(D.form.salle) + '"></div>' +
        (D.erreur ? erreurHtml(D.erreur) : '') +
        htmlConflits(D.conflits) +
        '<button type="button" class="btn-gros" data-act="suite">Continuer</button>';
      lier(z, {
        retour: () => { D.etape = 'liste'; D.erreur = null; D.conflits = []; renderDeplacer(true); },
        suite: async (btn) => {
          const date = depuisChampDate(z.querySelector('#d-date').value);
          const debut = z.querySelector('#d-debut').value;
          const fin = z.querySelector('#d-fin').value;
          const salle = z.querySelector('#d-salle').value.trim();
          D.form = { date: z.querySelector('#d-date').value, debut: debut, fin: fin, salle: salle };
          const echec = (m) => { D.erreur = m; renderDeplacer(false); };
          if (!date) return echec('Merci de choisir une date.');
          if (date.getDay() === 0) return echec('Les khôlles ont lieu du lundi au samedi : choisissez un autre jour.');
          if (nomJourFerie(date)) return echec('Ce jour est férié (' + nomJourFerie(date) + ') : choisissez un autre jour.');
          if (!debut || !fin) return echec('Merci d’indiquer l’heure de début et l’heure de fin.');
          if (fin <= debut) return echec('L’heure de fin doit être après l’heure de début.');
          const semaine = semaineDeDate(date);
          if (!semaine) return echec('Cette date ne correspond à aucune semaine de cours du colloscope (vacances ?). Choisissez une autre date.');
          const p = plageHoraire(it.horaireLigne);
          const identique = versChampDate(it.date) === D.form.date && p && minutesVersChamp(p.debut) === debut &&
            minutesVersChamp(p.fin) === fin && salle === (it.salle || '');
          if (identique) return echec('Rien n’a changé : modifiez la date, l’horaire ou la salle.');
          D.plan = { date: date, semaine: semaine, debut: debut, fin: fin, salle: salle };
          D.conflits = [];
          occupe(btn, 'Vérification…');
          try {
            // Le créneau ne doit chevaucher aucune autre séance du groupe, des étudiants ou du khôlleur.
            const donnees = await donneesPourControle();
            D.conflits = conflitsCreneau(donnees, {
              classe: it.classe, groupe: it.groupeIndex, eleves: null, date: date, debut: debut, fin: fin, kholleur: etat.cle,
              ignorer: { classe: it.classe, groupeIndex: it.groupeIndex, numeroSemaine: it.numeroSemaine, brut: it.brut },
            });
            if (D.conflits.length) { D.erreur = null; renderDeplacer(false); return; }
            await executer('deplacer', parametresDeplacement(true));
            D.etape = 'confirm'; D.erreur = null;
          } catch (e) { D.erreur = e.message; }
          renderDeplacer(true);
        },
      });
    } else if (D.etape === 'confirm') {
      const it = D.choix, p = D.plan;
      const autreSemaine = p.semaine !== it.numeroSemaine;
      const lundi = etat.lundisParSemaine[p.semaine];
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Vérifiez avant de valider</h2>' +
        '<div class="recap"><div><span class="recap-etiq">Avant</span> ' + esc(libelleDateLongue(it.date) + ', ' + horaireNet(it)) + '</div>' +
        '<div><span class="recap-etiq">Après</span> <strong>' + esc(libelleDateLongue(p.date) + ', ' + heureAffichee(p.debut) + ' – ' + heureAffichee(p.fin)) + '</strong>' +
        (p.salle ? ' · salle ' + esc(p.salle) : '') + '</div>' +
        '<div>' + esc(it.classe + ' – groupe ' + it.groupeIndex + (it.matiere ? ' · ' + it.matiere : '')) + '</div></div>' +
        (autreSemaine
          ? '<div class="msg msg-info" role="note">Cette khôlle change de semaine : à sa date d’origine, elle sera marquée « Reportée », et elle sera ajoutée à la semaine du ' +
            esc(formaterLibelleSemaine(lundi)) + '.</div>'
          : '') +
        htmlAvertissements(avertissementsLot([etat.cle], autreSemaine ? p.semaine : it.numeroSemaine)) +
        (D.erreur ? erreurHtml(D.erreur) : '') +
        '<button type="button" class="btn-gros" data-act="valider">Confirmer le déplacement</button>' +
        '<button type="button" class="btn-sec" data-act="retour">Modifier</button>';
      lier(z, {
        retour: () => { D.etape = 'form'; D.erreur = null; renderDeplacer(true); },
        valider: async (btn) => {
          occupe(btn, 'Enregistrement…');
          try {
            const rep = await executer('deplacer', parametresDeplacement(false));
            D.idDernier = rep.id; D.etape = 'ok'; D.erreur = null;
            apresModification();
          } catch (e) { D.erreur = e.message; }
          renderDeplacer(true);
        },
      });
    } else if (D.etape === 'ok') {
      z.innerHTML = '<h2 class="edit-titre" tabindex="-1">C’est enregistré</h2>' +
        '<div class="msg msg-ok" role="status">✔ La khôlle est déplacée dans le colloscope. ' +
        'Le planning affiché peut mettre quelques minutes à se mettre à jour.</div>' +
        (D.erreur ? erreurHtml(D.erreur) : '') +
        '<button type="button" class="btn-gros" data-act="autre">Déplacer une autre khôlle</button>' +
        '<button type="button" class="btn-sec" data-act="annuler">Annuler ce déplacement</button>';
      lier(z, {
        autre: () => { resetD(); renderDeplacer(true); },
        annuler: async (btn) => {
          occupe(btn, 'Annulation…');
          try { await executer('annuler', { nom: etat.cle, id: D.idDernier }); apresModification(); resetD(); renderDeplacer(true); }
          catch (e) { D.erreur = e.message; renderDeplacer(true); }
        },
      });
    }
    if (focus) focaliser(z);
  }

  function parametresDeplacement(verifier) {
    const it = D.choix, p = D.plan;
    const resume = 'Déplacement : ' + it.classe + ' groupe ' + it.groupeIndex + ', ' + libelleDate(it.date) + ' → ' +
      libelleDate(p.date) + ' ' + heureAffichee(p.debut) + '-' + heureAffichee(p.fin);
    return {
      nom: etat.cle, classe: it.classe, groupe: it.groupeIndex, semaine: it.numeroSemaine, brut: it.brut,
      nouvelleSemaine: p.semaine, jour: JOURS_FR[p.date.getDay()], debut: p.debut, fin: p.fin,
      salle: p.salle !== (it.salle || '') ? p.salle : '', resume: resume, verifier: !!verifier,
    };
  }

  /* ------------------------------------------------------------------ */
  /* API publique                                                        */
  /* ------------------------------------------------------------------ */

  window.EDITION = {
    init: function (nouvelEtat) {
      etat = nouvelEtat;
      B.ecran = 'liste'; B.suppression = null; B.message = null; B.erreur = null;
      resetT(); resetD(); resetP();
    },
    /** Vérifie que le service Apps Script répond (prof.html?diag=1) et affiche le résultat dans `cible`. */
    diagnostic: async function (cible) {
      const url = typeof URL_SCRIPT === 'undefined' ? '' : URL_SCRIPT;
      if (!url) { cible.textContent = 'Diagnostic : URL_SCRIPT est vide dans prof.html.'; return; }
      if (/\/dev(\?|$)/.test(url)) { cible.textContent = 'Diagnostic : l’URL se termine par /dev (déploiement de test, réservé à son auteur). Utilisez l’URL du déploiement en application web, qui se termine par /exec.'; return; }
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(url)) {
        cible.textContent = 'Diagnostic : l’URL ne ressemble pas à une adresse d’application web Apps Script (https://script.google.com/macros/s/…/exec).';
        return;
      }
      const t0 = Date.now();
      try {
        const rep = await appelJsonp('ping', {});
        cible.textContent = rep && rep.ok
          ? 'Diagnostic : le service répond (' + (Date.now() - t0) + ' ms). ' +
            (rep.sauvegarde ? 'Dernière sauvegarde du classeur : ' + rep.sauvegarde + '.' : 'Aucune sauvegarde automatique enregistrée pour l’instant.')
          : (rep && rep.code ? 'Diagnostic : le service répond mais demande un code d’accès.' : 'Diagnostic : réponse inattendue : ' + JSON.stringify(rep));
      } catch (e) {
        cible.textContent = 'Diagnostic : le service ne répond pas. Vérifiez dans Apps Script (Déployer > Gérer les déploiements) : accès « Tout le monde », exécution « en tant que moi », et une version récente. ' +
          'Testez aussi l’URL dans un navigateur en ajoutant ?callback=t&p={"op":"ping"} : elle doit afficher t({"ok":true}).';
      }
    },
    /** Ouvre directement le formulaire de déplacement d'une khôlle (bouton « Déplacer » du planning). */
    demarrerDeplacement: function (it) {
      if (!etat || !etat.cle) return;
      resetD();
      ouvrirFormDeplacement(it, true);
      renderDeplacer(true);
      window.scrollTo({ top: 0 });
    },
    surOnglet: function (id) {
      if (id === 'bonus') chargerBonus();
      else if (id === 'rattrapages') chargerRattrapagesProf();
      else if (id === 'deplacer') renderDeplacer(false);
      else if (id === 'programme') ouvrirProgramme();
    },
  };
})();
