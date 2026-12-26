// Écran et tracé. La logique (réponses, progression, géométrie) est dans logique.js.
import {
  filsDuJour, essayer, recuperer, tracer, charger, positionClou, gesteValide, plusAvance,
} from "./logique.js";

const CLE = "fil-tendu";
const JOURS = 150;
const FILS_PAR_JOUR = 20;
const TOLERANCE = 44; // px, comme gesteValide
const MARGE_TRACE = 16; // place des clous agrandis autour du cercle
const DIAMETRE_REFERENCE = 594; // cercle de l'aperçu Python : fils de 1 px
const ENCRE = "#17161c";
const ACCENT = "#b3261e";

const $ = (id) => document.getElementById(id);

let fils; // suite des clous
let nbClous;
let config;
let etat;

// ---------- Sauvegarde ----------

function alerter(texte) {
  $("alerte").textContent = texte;
  $("alerte").hidden = false;
}

const PAS_DE_SAUVEGARDE =
  "Ton téléphone ne garde pas la progression (navigation privée ?). "
  + "Ouvre la page dans un onglet normal, sinon tu perdras tes fils en la fermant.";

function lireSauvegarde() {
  let texte = null;
  try {
    texte = localStorage.getItem(CLE);
    localStorage.setItem(`${CLE}-test`, "1");
    localStorage.removeItem(`${CLE}-test`);
  } catch {
    alerter(PAS_DE_SAUVEGARDE);
  }
  const { etat: lu, illisible } = charger(texte);
  if (illisible) {
    alerter("Ta sauvegarde est illisible : on repart de zéro. "
      + "Touche « Récupérer mon dessin » pour retrouver tes fils.");
  }
  return lu;
}

// Un autre onglet a pu avancer : sa progression remplace alors celle de la page.
function synchroniser() {
  let texte = null;
  try {
    texte = localStorage.getItem(CLE);
  } catch {
    return false;
  }
  const { etat: lu } = charger(texte); // illisible : charger() rend zéro, jamais devant
  if (!plusAvance(lu, etat)) return false;
  etat = lu;
  afficherSelonEtat();
  return true;
}

// Faux si rien n'a été écrit parce que la sauvegarde était déjà plus avancée.
function sauvegarder() {
  if (synchroniser()) return false;
  try {
    localStorage.setItem(CLE, JSON.stringify(etat));
  } catch {
    alerter(PAS_DE_SAUVEGARDE);
  }
  return true;
}

// ---------- Données ----------

async function lireJson(chemin) {
  const reponse = await fetch(chemin, { cache: "no-store" });
  if (!reponse.ok) throw new Error(`${chemin} : ${reponse.status}`);
  const donnees = await reponse.json();
  if (donnees === null || typeof donnees !== "object" || Array.isArray(donnees)) {
    throw new Error(`${chemin} : forme inattendue`);
  }
  return donnees;
}

// ---------- Dessin ----------

const nbFilsPoses = () => etat.joursFaits * FILS_PAR_JOUR + etat.filsTraces;

// Prépare un canvas net et renvoie son contexte en pixels CSS.
function preparer(canvas, cote) {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(cote * ratio);
  canvas.height = Math.round(cote * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}

const clou = (i, cote, marge) => positionClou(i, nbClous, cote / 2 - marge, cote / 2);

function segment(ctx, a, b) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function disque(ctx, p, rayon, couleur) {
  ctx.fillStyle = couleur;
  ctx.beginPath();
  ctx.arc(p.x, p.y, rayon, 0, 2 * Math.PI);
  ctx.fill();
}

function dessinerFils(ctx, cote, marge) {
  ctx.fillStyle = "#fff";
  disque(ctx, { x: cote / 2, y: cote / 2 }, cote / 2 - marge, "#fff");
  for (let i = 0; i < nbClous; i++) disque(ctx, clou(i, cote, marge), 0.7, "#8a8792");
  // Un trait par fil : les croisements doivent foncer.
  ctx.lineWidth = (cote - 2 * marge) / DIAMETRE_REFERENCE;
  ctx.strokeStyle = "rgb(23 22 28 / 0.2)";
  const n = nbFilsPoses();
  for (let i = 0; i < n; i++) {
    segment(ctx, clou(fils[i], cote, marge), clou(fils[i + 1], cote, marge));
  }
}

function dessinerApercu(canvas) {
  const cote = canvas.clientWidth;
  if (cote) dessinerFils(preparer(canvas, cote), cote, 3);
}

// ---------- Tracé ----------

const toile = $("dessin-trace");
const loupe = $("loupe");
const fond = document.createElement("canvas"); // fils et clous, redessinés une fois par fil
let cible = null; // {a, b, de, vers, cote}
let geste = null; // {id, debut, point}

function filCourant() {
  return filsDuJour(fils, etat.joursFaits + 1)[etat.filsTraces];
}

// Numéro posé à l'intérieur du cercle, à côté de son clou.
function etiquette(ctx, p, centre, texte) {
  const d = Math.hypot(centre - p.x, centre - p.y);
  const x = p.x + ((centre - p.x) / d) * 34;
  const y = p.y + ((centre - p.y) / d) * 34;
  ctx.font = "bold 18px system-ui, sans-serif";
  const largeur = ctx.measureText(texte).width + 12;
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(x - largeur / 2, y - 13, largeur, 26);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ACCENT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(texte, x, y + 1);
}

function preparerTrace() {
  annulerGeste();
  const cote = toile.clientWidth;
  if (!cote) return;
  const [de, vers] = filCourant();
  const a = clou(de, cote, MARGE_TRACE);
  const b = clou(vers, cote, MARGE_TRACE);
  cible = { a, b, de, vers, cote };

  const ctx = preparer(fond, cote);
  dessinerFils(ctx, cote, MARGE_TRACE);
  // Les fils du jour ressortent : un fil seul est sinon presque invisible.
  ctx.strokeStyle = "rgb(179 38 30 / 0.55)";
  ctx.lineWidth = 1.2;
  for (const [i, j] of filsDuJour(fils, etat.joursFaits + 1).slice(0, etat.filsTraces)) {
    segment(ctx, clou(i, cote, MARGE_TRACE), clou(j, cote, MARGE_TRACE));
  }
  // Départ ● : disque plein. Arrivée ◎ : double cercle.
  disque(ctx, a, 13, "#fff");
  disque(ctx, a, 11, ACCENT);
  disque(ctx, b, 14, ACCENT);
  disque(ctx, b, 10, "#fff");
  disque(ctx, b, 5, ACCENT);
  etiquette(ctx, a, cote / 2, String(de));
  etiquette(ctx, b, cote / 2, String(vers));

  preparer(toile, cote);
  peindre();
}

// Recopie le fond et tend le fil élastique sous le doigt.
function peindre() {
  const ctx = toile.getContext("2d");
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, toile.width, toile.height);
  ctx.drawImage(fond, 0, 0);
  ctx.restore();
  if (!geste) return;
  const accroche = gesteValide(geste.debut, geste.point, cible.a, cible.b, TOLERANCE);
  ctx.strokeStyle = accroche ? ACCENT : ENCRE;
  ctx.lineWidth = accroche ? 4 : 2;
  segment(ctx, cible.a, accroche ? cible.b : geste.point);
}

function montrerLoupe(e) {
  const taille = 120;
  const zoom = 2;
  const ctx = preparer(loupe, taille);
  loupe.hidden = false;
  // Au-dessus du doigt ; près du haut de l'écran, sur le côté.
  let x = e.clientX - taille / 2;
  let y = e.clientY - taille - 40;
  if (y < 4) {
    y = 4;
    x = e.clientX < window.innerWidth / 2 ? e.clientX + 50 : e.clientX - taille - 50;
  }
  loupe.style.left = `${Math.max(4, Math.min(x, window.innerWidth - taille - 4))}px`;
  loupe.style.top = `${y}px`;

  const ratio = toile.width / cible.cote;
  const vue = taille / zoom;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, taille, taille);
  ctx.drawImage(
    toile,
    (geste.point.x - vue / 2) * ratio, (geste.point.y - vue / 2) * ratio, vue * ratio, vue * ratio,
    0, 0, taille, taille,
  );
  ctx.strokeStyle = ENCRE;
  ctx.lineWidth = 1;
  segment(ctx, { x: taille / 2 - 7, y: taille / 2 }, { x: taille / 2 + 7, y: taille / 2 });
  segment(ctx, { x: taille / 2, y: taille / 2 - 7 }, { x: taille / 2, y: taille / 2 + 7 });
}

function annulerGeste() {
  loupe.hidden = true;
  if (!geste) return;
  geste = null;
  peindre();
}

function pointDe(e) {
  const cadre = toile.getBoundingClientRect();
  return { x: e.clientX - cadre.left, y: e.clientY - cadre.top };
}

function aide(texte) {
  $("aide-trace").textContent = texte;
}

function poser(e) {
  if (!e.isPrimary || e.button !== 0 || !cible) return;
  e.preventDefault();
  const point = pointDe(e);
  if (Math.hypot(point.x - cible.a.x, point.y - cible.a.y) > TOLERANCE) {
    aide(`Pars du point ● ${cible.de}.`);
    return;
  }
  aide("");
  geste = { id: e.pointerId, debut: point, point };
  try {
    toile.setPointerCapture(e.pointerId);
  } catch {
    // Pointeur déjà relâché : le geste sera annulé par pointerup ou pointercancel.
  }
  peindre();
  montrerLoupe(e);
}

function glisser(e) {
  if (!geste || e.pointerId !== geste.id) return;
  geste.point = pointDe(e);
  peindre();
  montrerLoupe(e);
}

function lacher(e) {
  if (!geste || e.pointerId !== geste.id) return;
  const reussi = gesteValide(geste.debut, pointDe(e), cible.a, cible.b, TOLERANCE);
  annulerGeste();
  if (!reussi) {
    aide(`Presque : lâche sur le point ◎ ${cible.vers}.`);
    return;
  }
  if (synchroniser()) return; // ce fil a été tracé sur un écran périmé
  const jour = etat.joursFaits + 1;
  etat = tracer(etat);
  if (!sauvegarder()) return;
  navigator.vibrate?.(20);
  if (etat.ouvert) afficherTrace();
  else if (etat.joursFaits >= JOURS) afficherFin();
  else afficherTermine(jour);
}

toile.addEventListener("pointerdown", poser);
toile.addEventListener("pointermove", glisser);
toile.addEventListener("pointerup", lacher);
toile.addEventListener("pointercancel", annulerGeste);
toile.addEventListener("lostpointercapture", annulerGeste);
// iPhone : ni défilement, ni loupe système, ni menu pendant le tracé.
toile.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
toile.addEventListener("contextmenu", (e) => e.preventDefault());
// Un deuxième doigt, où qu'il se pose, annule le fil en cours.
document.addEventListener("pointerdown", (e) => {
  if (geste && e.pointerId !== geste.id) annulerGeste();
}, true);

// ---------- Écrans ----------

let redessiner = () => {};

function montrer(nom) {
  annulerGeste();
  for (const ecran of document.querySelectorAll("main")) ecran.hidden = ecran.id !== `ecran-${nom}`;
}

function afficherReponse() {
  montrer("reponse");
  $("titre-reponse").textContent = `Jour ${etat.joursFaits + 1} / ${JOURS}`;
  $("reponse").value = "";
  $("message-reponse").textContent = "";
  redessiner = () => dessinerApercu($("dessin-reponse"));
  redessiner();
  window.scrollTo(0, 0);
}

function afficherTrace() {
  montrer("trace");
  const [de, vers] = filCourant();
  $("titre-trace").textContent = `Fil ${etat.filsTraces + 1} / ${FILS_PAR_JOUR}`;
  const gras = (texte) => Object.assign(document.createElement("b"), { textContent: texte });
  $("consigne").replaceChildren("Glisse ton doigt de ", gras(`● ${de}`), " jusqu'à ", gras(`◎ ${vers}`));
  aide("");
  redessiner = preparerTrace;
  redessiner();
}

function afficherTermine(jour) {
  montrer("termine");
  $("titre-termine").textContent = `Jour ${jour} terminé`;
  redessiner = () => dessinerApercu($("dessin-termine"));
  redessiner();
  window.scrollTo(0, 0);
}

function dateEnClair(texte) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texte);
  if (!iso) return texte;
  return new Date(iso[1], iso[2] - 1, iso[3])
    .toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

function afficherFin() {
  montrer("fin");
  $("date-fin").hidden = !config.dateFin;
  if (config.dateFin) $("date-fin").textContent = dateEnClair(config.dateFin);
  $("phrase").textContent = config.phrase;
  redessiner = () => dessinerApercu($("dessin-fin"));
  redessiner();
  window.scrollTo(0, 0);
}

function afficherSelonEtat() {
  if (etat.joursFaits >= JOURS) afficherFin();
  else if (etat.ouvert) afficherTrace();
  else afficherReponse();
}

// ---------- Réponses ----------

// Lit la table à chaque essai : un nouveau lot peut être en ligne page ouverte.
function formulaire(idForm, idMessage, traiter) {
  const bouton = $(idForm).querySelector("button");
  $(idForm).addEventListener("submit", async (e) => {
    e.preventDefault();
    if (bouton.disabled) return;
    bouton.disabled = true;
    const message = $(idMessage);
    message.textContent = "Vérification…";
    try {
      if (!globalThis.crypto?.subtle) {
        message.textContent = "Ouvre la page avec son adresse qui commence par https.";
        return;
      }
      let table;
      try {
        table = await lireJson("data/reponses.json");
      } catch {
        message.textContent = "Impossible de lire les réponses. Vérifie ta connexion et réessaie.";
        return;
      }
      await traiter(table, message);
    } finally {
      bouton.disabled = false;
    }
  });
}

formulaire("form-reponse", "message-reponse", async (table, message) => {
  const saisie = $("reponse").value;
  if (!saisie.trim()) {
    message.textContent = "Tape d'abord ta réponse.";
    return;
  }
  const essai = await essayer(etat, saisie, table);
  if (essai.resultat === "faux") {
    message.textContent = "Ce n'est pas ça. Essaie encore !";
  } else if (essai.resultat === "indisponible") {
    message.textContent =
      `La réponse du jour ${etat.joursFaits + 1} n'est pas encore en ligne. Réessaie un peu plus tard.`;
  } else {
    etat = essai.etat;
    document.activeElement?.blur(); // ferme le clavier
    if (!sauvegarder()) return;
    if (essai.resultat === "ok") {
      window.scrollTo(0, 0);
      afficherTrace();
    } else {
      afficherFin();
    }
  }
});

formulaire("form-recuperation", "message-recuperation", async (table, message) => {
  const jour = Number($("jour-recup").value.trim());
  const retrouve = await recuperer(jour, $("reponse-recup").value, table);
  if (!retrouve) {
    message.textContent = "Numéro ou réponse incorrect. Essaie encore !";
    return;
  }
  if (jour <= etat.joursFaits) {
    message.textContent = `Rien à récupérer : ton dessin est déjà au jour ${etat.joursFaits}.`;
    return;
  }
  etat = retrouve;
  $("alerte").hidden = true; // avant sauvegarder(), qui peut réafficher un avertissement
  if (!sauvegarder()) return;
  document.activeElement?.blur();
  $("form-recuperation").reset();
  message.textContent = "";
  $("recuperation").open = false;
  afficherSelonEtat();
});

$("suivant").addEventListener("click", afficherReponse);
$("recharger").addEventListener("click", () => location.reload());

let largeur = window.innerWidth;
let hauteur = window.innerHeight;
window.addEventListener("resize", () => {
  if (window.innerWidth === largeur && window.innerHeight === hauteur) return;
  largeur = window.innerWidth;
  hauteur = window.innerHeight;
  redessiner();
});

// ---------- Démarrage ----------

try {
  const [donnees, reglages] = await Promise.all([lireJson("data/fils.json"), lireJson("config.json")]);
  if (!Array.isArray(donnees.fils) || donnees.fils.length <= JOURS * FILS_PAR_JOUR) {
    throw new Error("fils.json incomplet");
  }
  fils = donnees.fils;
  nbClous = donnees.clous;
  config = reglages;
  etat = lireSauvegarde();
  afficherSelonEtat();
  window.addEventListener("storage", (e) => {
    if (e.key === CLE) synchroniser();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") synchroniser();
  });
} catch (erreur) {
  console.warn(erreur);
  $("chargement").textContent = "Le dessin ne se charge pas. Vérifie ta connexion et réessaie.";
  $("recharger").hidden = false;
}
