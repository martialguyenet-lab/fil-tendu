// Logique de la page, sans DOM.
// Etat = {joursFaits, filsTraces, ouvert}

const JOURS = 150;
const FILS_PAR_JOUR = 20;

// Les espaces de str.isspace() en Python : \s diffère (U+001C à U+001F, U+0085, U+FEFF).
const ESPACES = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/g;

const etatZero = () => ({ joursFaits: 0, filsTraces: 0, ouvert: false });

// Doit rester identique à normaliser() de outils/reponses.py.
export function normaliser(s) {
  return s
    .replaceAll("\u2019", "'")
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(ESPACES, "");
}

export async function empreinte(jour, reponse) {
  const octets = new TextEncoder().encode(`${jour}:${normaliser(reponse)}`);
  const condense = await crypto.subtle.digest("SHA-256", octets);
  return Array.from(new Uint8Array(condense), (o) => o.toString(16).padStart(2, "0")).join("");
}

// fils : suite de clous ; le fil i va de fils[i] à fils[i + 1].
export function filsDuJour(fils, jour, parJour = FILS_PAR_JOUR) {
  const debut = (jour - 1) * parJour;
  return Array.from({ length: parJour }, (_, i) => [fils[debut + i], fils[debut + i + 1]]);
}

export async function essayer(etat, saisie, table) {
  if (etat.joursFaits >= JOURS) return { resultat: "fini", etat };
  const jour = etat.joursFaits + 1;
  if (!Object.hasOwn(table, jour)) return { resultat: "indisponible", etat };
  if ((await empreinte(jour, saisie)) !== table[jour]) return { resultat: "faux", etat };
  return { resultat: "ok", etat: { ...etat, ouvert: true } };
}

export async function recuperer(jour, saisie, table) {
  if (!Number.isInteger(jour) || !Object.hasOwn(table, jour)) return null;
  if ((await empreinte(jour, saisie)) !== table[jour]) return null;
  return { ...etatZero(), joursFaits: jour };
}

export function tracer(etat) {
  if (!etat.ouvert) return etat;
  const filsTraces = etat.filsTraces + 1;
  if (filsTraces < FILS_PAR_JOUR) return { ...etat, filsTraces };
  return { ...etatZero(), joursFaits: etat.joursFaits + 1 };
}

// Vrai si la progression a est strictement devant b (deux onglets ouverts).
export function plusAvance(a, b) {
  const rang = (e) => (e.joursFaits * FILS_PAR_JOUR + e.filsTraces) * 2 + Number(e.ouvert);
  return rang(a) > rang(b);
}

const entierEntre = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function etatValide(e) {
  if (e === null || typeof e !== "object" || Object.keys(e).length !== 3) return false;
  if (!entierEntre(e.joursFaits, 0, JOURS)) return false;
  if (!entierEntre(e.filsTraces, 0, FILS_PAR_JOUR - 1)) return false;
  if (typeof e.ouvert !== "boolean") return false;
  // Après le dernier jour, plus rien n'est ouvert.
  return e.joursFaits < JOURS || (!e.ouvert && e.filsTraces === 0);
}

export function charger(texte) {
  if (texte === null) return { etat: etatZero(), illisible: false };
  try {
    const etat = JSON.parse(texte);
    if (etatValide(etat)) return { etat, illisible: false };
  } catch {
    // JSON invalide : traité comme hors forme.
  }
  return { etat: etatZero(), illisible: true };
}

// Clou 0 à droite, puis sens horaire à l'écran, comme positions_clous() de outils/generer.py.
export function positionClou(i, n, rayon, centre) {
  const angle = (i * 2 * Math.PI) / n;
  return { x: centre + rayon * Math.cos(angle), y: centre + rayon * Math.sin(angle) };
}

// Sur une corde courte, les deux zones de tolérance se recouvrent : il faut aussi avoir
// glissé d'au moins la moitié de la corde et fini plus près de b que de a.
export function gesteValide(debut, fin, a, b, tolerance = 44) {
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  return dist(debut, a) <= tolerance && dist(fin, b) <= tolerance
    && dist(debut, fin) >= dist(a, b) / 2 && dist(fin, b) < dist(fin, a);
}
