/**
 * khollescope-edition.js — onglets d'édition de prof.html : Bonus, Remplacer, Déplacer.
 *
 * Ces onglets écrivent dans le classeur via l'application web Apps Script (Code.gs, URL dans la
 * constante URL_SCRIPT de prof.html). Dépend de khollescope-commun.js (extraireCreneaux, etc.).
 * prof.html appelle EDITION.init(etat) après chaque recherche, et EDITION.surOnglet(id) quand
 * on change d'onglet. etat = { nom, cle, exportWeb, rowsParClasse, lundisParSemaine, surModification }.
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

  function appelJsonp(op, params) {
    return new Promise((resolve, reject) => {
      const nom = '__khedit_cb_' + (compteur++);
      const script = document.createElement('script');
      const minuteur = setTimeout(() => { nettoyer(); reject(new Error('Le serveur met trop de temps à répondre. Vérifiez votre connexion et réessayez.')); }, 40000);
      function nettoyer() { clearTimeout(minuteur); delete window[nom]; script.remove(); }
      window[nom] = (rep) => { nettoyer(); resolve(rep); };
      script.onerror = () => { nettoyer(); reject(new Error('Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.')); };
      const charge = Object.assign({ op: op, code: localStorage.getItem(CLE_CODE) || '' }, params);
      script.src = URL_SCRIPT + (URL_SCRIPT.indexOf('?') >= 0 ? '&' : '?') +
        'callback=' + nom + '&p=' + encodeURIComponent(JSON.stringify(charge)) + '&_=' + Date.now();
      document.head.appendChild(script);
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

  function htmlCartes(liste, avecProf) {
    return '<div class="kliste">' + liste.map((it, i) => {
      const d = it.date;
      const details = [horaireNet(it), it.matiere, it.salle].filter(Boolean).join(' · ');
      return '<button type="button" class="kcarte" data-act="choisir" data-i="' + i + '" style="--c:' + couleurClasse(it.classe) + ';">' +
        '<span class="kdate"><span>' + JOURS_ABREGE[d.getDay()] + '</span><b>' + d.getDate() + '</b><span>' + MOIS_ABREGE[d.getMonth()] + '</span></span>' +
        '<span class="kcorps"><strong>' + esc(it.classe) + ' – Groupe ' + it.groupeIndex + '</strong>' +
        '<span>' + esc(details) + '</span>' +
        (avecProf ? '<span>' + esc((it.civilite ? it.civilite + ' ' : '') + it.nom) + '</span>' : '') +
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
  /* Historique (Remplacer / Déplacer) avec bouton Annuler               */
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
    const liste = rep.entrees.filter((e) => e.action === action).slice(0, 5);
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
      B.liste = rep.liste;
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
  /* ONGLET REMPLACER                                                    */
  /* ================================================================== */

  const R = { etape: 'choix', mode: null, coll: null, tous: [], horizon: 6, choix: null, nouveau: null, erreur: null, idDernier: null };

  function resetR() { Object.assign(R, { etape: 'choix', mode: null, coll: null, tous: [], horizon: 6, choix: null, nouveau: null, erreur: null, idDernier: null }); }

  function visibles(tous, horizon) {
    const fin = aujourdhui();
    fin.setDate(fin.getDate() + horizon * 7);
    return { liste: tous.filter((it) => it.date <= fin), reste: tous.some((it) => it.date > fin) };
  }

  function renderRemplacer(focus) {
    const z = zone('remplacer');
    if (!verifierPret(z)) return;
    const retourDebut = '<button type="button" class="btn-retour" data-act="debut">‹ Retour</button>';

    if (R.etape === 'choix') {
      z.innerHTML = '<h2 class="edit-titre" tabindex="-1">Remplacement</h2>' +
        '<p class="edit-aide">Que souhaitez-vous faire ?</p>' +
        '<button type="button" class="btn-choix" data-act="moi"><strong>Quelqu’un me remplace</strong><span>Je ne pourrai pas assurer une de mes khôlles.</span></button>' +
        '<button type="button" class="btn-choix" data-act="coll"><strong>Je remplace un(e) collègue</strong><span>Je khôlle à la place de quelqu’un d’autre.</span></button>' +
        '<div id="histo-remplacer"></div>';
      lier(z, {
        moi: () => { R.mode = 'moi'; R.tous = kholles(etat.cle, 21); R.etape = 'liste'; R.horizon = 6; renderRemplacer(true); },
        coll: () => { R.mode = 'coll'; R.etape = 'collegue'; renderRemplacer(true); },
      });
      afficherHistorique(z.querySelector('#histo-remplacer'), 'remplacer');
    } else if (R.etape === 'collegue') {
      z.innerHTML = retourDebut + '<h2 class="edit-titre" tabindex="-1">Qui remplacez-vous ?</h2>' +
        '<div class="champ-edit"><label for="r-coll" class="sr-only">Collègue</label><select id="r-coll">' +
        nomsDisponibles(etat.cle).map((n) => '<option value="' + esc(n) + '"' + (n === R.coll ? ' selected' : '') + '>' + esc(n) + '</option>').join('') +
        '</select></div><button type="button" class="btn-gros" data-act="voir">Voir ses khôlles</button>';
      lier(z, {
        debut: () => { resetR(); renderRemplacer(true); },
        voir: () => { R.coll = z.querySelector('#r-coll').value; R.tous = kholles(R.coll, 21); R.horizon = 6; R.etape = 'liste'; renderRemplacer(true); },
      });
    } else if (R.etape === 'liste') {
      const v = visibles(R.tous, R.horizon);
      R.affiche = v.liste;
      const titre = R.mode === 'moi' ? 'Quelle khôlle doit être remplacée ?' : 'Quelle khôlle de ' + R.coll + ' remplacez-vous ?';
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">' + esc(titre) + '</h2>' +
        (v.liste.length ? htmlCartes(v.liste, false) : '<div class="etat">Aucune khôlle trouvée.</div>') +
        (v.reste ? '<button type="button" class="btn-sec" data-act="plus">Voir les semaines suivantes</button>' : '');
      lier(z, {
        retour: () => { R.etape = R.mode === 'moi' ? 'choix' : 'collegue'; renderRemplacer(true); },
        plus: () => { R.horizon += 6; renderRemplacer(false); },
        choisir: (el) => {
          R.choix = R.affiche[Number(el.dataset.i)];
          if (R.mode === 'moi') { R.etape = 'qui'; } else { R.nouveau = etat.cle; R.etape = 'confirm'; }
          R.erreur = null;
          renderRemplacer(true);
        },
      });
    } else if (R.etape === 'qui') {
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Qui vous remplace ?</h2>' +
        '<p class="edit-aide">' + esc(libelleKholle(R.choix)) + '</p>' +
        '<div class="champ-edit"><label for="r-qui" class="sr-only">Remplaçant</label><select id="r-qui">' +
        nomsDisponibles(etat.cle).map((n) => '<option value="' + esc(n) + '">' + esc(n) + '</option>').join('') +
        '</select></div><button type="button" class="btn-gros" data-act="suite">Continuer</button>';
      lier(z, {
        retour: () => { R.etape = 'liste'; renderRemplacer(true); },
        suite: () => { R.nouveau = z.querySelector('#r-qui').value; R.etape = 'confirm'; renderRemplacer(true); },
      });
    } else if (R.etape === 'confirm') {
      const it = R.choix;
      const ancien = R.mode === 'moi' ? etat.cle : R.coll;
      const nouveau = R.nouveau;
      const phrase = R.mode === 'moi'
        ? '<strong>' + esc(nouveau) + '</strong> remplacera <strong>vous</strong>'
        : '<strong>Vous</strong> remplacerez <strong>' + esc(ancien) + '</strong>';
      z.innerHTML = '<button type="button" class="btn-retour" data-act="retour">‹ Retour</button>' +
        '<h2 class="edit-titre" tabindex="-1">Vérifiez avant de valider</h2>' +
        '<div class="recap"><div>' + esc(libelleKholle(it)) + '</div><div>' + esc([horaireNet(it), it.matiere, it.salle].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="recap-phrase">' + phrase + '</div></div>' +
        htmlAvertissements(avertissementsLot([ancien, nouveau], it.numeroSemaine)) +
        (R.erreur ? erreurHtml(R.erreur) : '') +
        '<button type="button" class="btn-gros" data-act="valider">Confirmer le remplacement</button>' +
        '<button type="button" class="btn-sec" data-act="retour">Modifier</button>';
      lier(z, {
        retour: () => { R.etape = R.mode === 'moi' ? 'qui' : 'liste'; R.erreur = null; renderRemplacer(true); },
        valider: async (btn) => {
          occupe(btn, 'Enregistrement…');
          const resume = 'Remplacement : ' + it.classe + ' groupe ' + it.groupeIndex + ', ' + libelleDate(it.date) + ' — ' + ancien + ' remplacé(e) par ' + nouveau;
          try {
            const rep = await executer('remplacer', {
              nom: etat.cle, classe: it.classe, groupe: it.groupeIndex, semaine: it.numeroSemaine, brut: it.brut,
              ancien: ancien, nouveau: nouveau, resume: resume,
            });
            R.idDernier = rep.id; R.etape = 'ok'; R.erreur = null;
            apresModification();
          } catch (e) { R.erreur = e.message; }
          renderRemplacer(true);
        },
      });
    } else if (R.etape === 'ok') {
      z.innerHTML = '<h2 class="edit-titre" tabindex="-1">C’est enregistré</h2>' +
        '<div class="msg msg-ok" role="status">✔ Le remplacement est inscrit dans le colloscope. Le décompte d’heures est déjà à jour ; ' +
        'le planning affiché peut mettre quelques minutes à se mettre à jour.</div>' +
        (R.erreur ? erreurHtml(R.erreur) : '') +
        '<button type="button" class="btn-gros" data-act="autre">Faire un autre remplacement</button>' +
        '<button type="button" class="btn-sec" data-act="annuler">Annuler ce remplacement</button>';
      lier(z, {
        autre: () => { resetR(); renderRemplacer(true); },
        annuler: async (btn) => {
          occupe(btn, 'Annulation…');
          try { await executer('annuler', { nom: etat.cle, id: R.idDernier }); apresModification(); resetR(); renderRemplacer(true); }
          catch (e) { R.erreur = e.message; renderRemplacer(true); }
        },
      });
    }
    if (focus) focaliser(z);
  }

  /* ================================================================== */
  /* ONGLET DÉPLACER                                                     */
  /* ================================================================== */

  const D = { etape: 'liste', tous: null, horizon: 6, choix: null, form: null, plan: null, erreur: null, idDernier: null };

  function resetD() { Object.assign(D, { etape: 'liste', tous: null, horizon: 6, choix: null, form: null, plan: null, erreur: null, idDernier: null }); }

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
          D.choix = D.affiche[Number(el.dataset.i)];
          const p = plageHoraire(D.choix.horaireLigne);
          D.form = {
            date: versChampDate(D.choix.date),
            debut: p ? minutesVersChamp(p.debut) : '',
            fin: p ? minutesVersChamp(p.fin) : '',
            salle: D.choix.salle || '',
          };
          D.etape = 'form'; D.erreur = null;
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
        '<button type="button" class="btn-gros" data-act="suite">Continuer</button>';
      lier(z, {
        retour: () => { D.etape = 'liste'; D.erreur = null; renderDeplacer(true); },
        suite: async (btn) => {
          const date = depuisChampDate(z.querySelector('#d-date').value);
          const debut = z.querySelector('#d-debut').value;
          const fin = z.querySelector('#d-fin').value;
          const salle = z.querySelector('#d-salle').value.trim();
          D.form = { date: z.querySelector('#d-date').value, debut: debut, fin: fin, salle: salle };
          const echec = (m) => { D.erreur = m; renderDeplacer(false); };
          if (!date) return echec('Merci de choisir une date.');
          if (date.getDay() === 0) return echec('Les khôlles ont lieu du lundi au samedi : choisissez un autre jour.');
          if (!debut || !fin) return echec('Merci d’indiquer l’heure de début et l’heure de fin.');
          if (fin <= debut) return echec('L’heure de fin doit être après l’heure de début.');
          const semaine = semaineDeDate(date);
          if (!semaine) return echec('Cette date ne correspond à aucune semaine de cours du colloscope (vacances ?). Choisissez une autre date.');
          const p = plageHoraire(it.horaireLigne);
          const identique = versChampDate(it.date) === D.form.date && p && minutesVersChamp(p.debut) === debut &&
            minutesVersChamp(p.fin) === fin && salle === (it.salle || '');
          if (identique) return echec('Rien n’a changé : modifiez la date, l’horaire ou la salle.');
          D.plan = { date: date, semaine: semaine, debut: debut, fin: fin, salle: salle };
          occupe(btn, 'Vérification…');
          try {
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
      resetR(); resetD();
    },
    surOnglet: function (id) {
      if (id === 'bonus') chargerBonus();
      else if (id === 'remplacer') renderRemplacer(false);
      else if (id === 'deplacer') renderDeplacer(false);
    },
  };
})();
