import { pool } from "./pool";

/**
 * Registre Factures/Avoirs — accès aux données. La logique d'attribution de
 * numéro (idempotence, compteur annuel) vit dans les fonctions Postgres
 * `enregistrer_facture`/`enregistrer_avoir` (voir migration
 * 0048_registre_factures_avoirs.sql, dépôt appli-gestion) — EXACTEMENT les
 * mêmes fonctions que celles appelées depuis l'Appli Gestion (décompte,
 * facture matériel), pour que la numérotation reste cohérente entre les 2
 * sites. Une saisie manuelle ici passe toujours `cle_idempotence = null` :
 * toujours un nouveau numéro, jamais de mise à jour d'une ligne existante.
 */

export interface Facture {
  id: string;
  annee: number;
  numero: number;
  /** Suffixe optionnel (ex. "b" pour "34b") — voir migration 0053, import Excel uniquement. */
  numero_suffixe: string;
  date_document: string;
  vente_materiel: boolean;
  concerne_tgca: boolean;
  destinataire: string;
  objet: string;
  montant_ttc: string;
  montant_ht: string;
  montant_tgca: string;
  origine: "decompte" | "materiel" | "manuel";
  /** Chemin local (documents générés par l'Appli Gestion) ou /api/piece-jointe/{id} (pièce jointe manuelle) — voir migration 0049. */
  lien_fichier: string | null;
  created_at: string;
  /** Facture partiellement encaissée : le solde est à réclamer à `date_solde` (migration 0057, appli-gestion). */
  partiellement_encaissee: boolean;
  date_solde: string | null;
  /** Case « FAIT » de l'alerte du jour — remise à false si la date de solde change. */
  solde_relance_faite: boolean;
  /** Séjour annulé (un avoir a été émis) — migration 0084, appli-gestion : l'Appli Gestion ignore la facture. */
  sejour_annule: boolean;
}

export interface Avoir {
  id: string;
  annee: number;
  numero: number;
  numero_suffixe: string;
  date_document: string;
  concerne_tgca: boolean;
  destinataire: string;
  objet: string;
  montant_ttc: string;
  montant_ht: string;
  montant_tgca: string;
  origine: "decompte" | "manuel";
  lien_fichier: string | null;
  created_at: string;
}

export async function getFactures(annee: number): Promise<Facture[]> {
  const { rows } = await pool.query<Facture>(
    `select id, annee, numero, numero_suffixe, to_char(date_document, 'YYYY-MM-DD') as date_document,
            vente_materiel, concerne_tgca, destinataire, objet, montant_ttc, montant_ht, montant_tgca,
            origine, lien_fichier, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS') as created_at,
            partiellement_encaissee, to_char(date_solde, 'YYYY-MM-DD') as date_solde, solde_relance_faite, sejour_annule
     from factures where annee = $1 order by numero desc, numero_suffixe desc`,
    [annee]
  );
  return rows;
}

export async function getAvoirs(annee: number): Promise<Avoir[]> {
  const { rows } = await pool.query<Avoir>(
    `select id, annee, numero, numero_suffixe, to_char(date_document, 'YYYY-MM-DD') as date_document,
            concerne_tgca, destinataire, objet, montant_ttc, montant_ht, montant_tgca,
            origine, lien_fichier, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS') as created_at
     from avoirs where annee = $1 order by numero desc, numero_suffixe desc`,
    [annee]
  );
  return rows;
}

/** Années disponibles (celles ayant au moins une Facture OU un Avoir) — pour le sélecteur d'année. */
export async function getAnneesDisponibles(): Promise<number[]> {
  const { rows } = await pool.query<{ annee: number }>(
    `select annee from factures union select annee from avoirs order by annee desc`
  );
  const annees = rows.map((r) => r.annee);
  const anneeCourante = new Date().getUTCFullYear();
  if (!annees.includes(anneeCourante)) annees.unshift(anneeCourante);
  return annees;
}

export interface AjouterFactureManuelParams {
  date: string;
  destinataire: string;
  objet: string;
  montantTtc: number;
  montantHt: number;
  venteMateriel: boolean;
  concerneTgca: boolean;
  /** Pièce jointe déjà stockée (voir enregistrerPieceJointe) — /api/piece-jointe/{id}. */
  lienFichier?: string | null;
  /** Facture partiellement encaissée + date à laquelle réclamer le solde (les deux ensemble). */
  partiellementEncaissee?: boolean;
  dateSolde?: string | null;
  sejourAnnule?: boolean;
}

export async function ajouterFactureManuel(params: AjouterFactureManuelParams): Promise<Facture> {
  const { rows } = await pool.query<Facture>(
    `select * from enregistrer_facture($1, $2, $3, $4, $5, $6, $7, 'manuel', null, null, null)`,
    [
      params.date,
      params.destinataire,
      params.objet,
      params.montantTtc,
      params.montantHt,
      params.venteMateriel,
      params.concerneTgca,
    ]
  );
  const facture = rows[0];
  if (params.lienFichier) {
    await pool.query(`update factures set lien_fichier = $1 where id = $2`, [params.lienFichier, facture.id]);
    facture.lien_fichier = params.lienFichier;
  }
  if (params.partiellementEncaissee && params.dateSolde) {
    await pool.query(`update factures set partiellement_encaissee = true, date_solde = $1 where id = $2`, [params.dateSolde, facture.id]);
    facture.partiellement_encaissee = true;
    facture.date_solde = params.dateSolde;
  }
  if (params.sejourAnnule) {
    await pool.query(`update factures set sejour_annule = true where id = $1`, [facture.id]);
    facture.sejour_annule = true;
  }
  return facture;
}

export interface AjouterAvoirManuelParams {
  date: string;
  destinataire: string;
  objet: string;
  montantTtc: number;
  montantHt: number;
  concerneTgca: boolean;
  lienFichier?: string | null;
}

export async function ajouterAvoirManuel(params: AjouterAvoirManuelParams): Promise<Avoir> {
  const { rows } = await pool.query<Avoir>(
    `select * from enregistrer_avoir($1, $2, $3, $4, $5, $6, 'manuel', null, null, null)`,
    [params.date, params.destinataire, params.objet, params.montantTtc, params.montantHt, params.concerneTgca]
  );
  const avoir = rows[0];
  if (params.lienFichier) {
    await pool.query(`update avoirs set lien_fichier = $1 where id = $2`, [params.lienFichier, avoir.id]);
    avoir.lien_fichier = params.lienFichier;
  }
  return avoir;
}

/** Stocke une pièce jointe (upload manuel depuis le registre) et renvoie son URL servable — voir migration 0049. */
export async function enregistrerPieceJointe(nomFichier: string, typeMime: string, donnees: Buffer): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into pieces_jointes_registre (nom_fichier, type_mime, donnees) values ($1, $2, $3) returning id`,
    [nomFichier, typeMime, donnees]
  );
  return `/api/piece-jointe/${rows[0].id}`;
}

/**
 * Supprime le blob `pieces_jointes_registre` correspondant, si `lienFichier`
 * en pointe bien un (`/api/piece-jointe/{id}`) — jamais touché s'il s'agit
 * d'un simple chemin local (document généré par l'Appli Gestion, voir
 * `CelluleFichier` côté UI) : cette table ne connaît que les pièces jointes
 * réellement uploadées depuis ce site.
 */
async function supprimerPieceJointeSiStockee(lienFichier: string | null): Promise<void> {
  const id = lienFichier?.match(/^\/api\/piece-jointe\/([0-9a-f-]+)$/)?.[1];
  if (!id) return;
  await pool.query(`delete from pieces_jointes_registre where id = $1`, [id]);
}

/** Remplace la pièce jointe d'une facture existante — l'ancienne (si uploadée depuis ce site) est supprimée pour ne pas laisser de blob orphelin. */
export async function remplacerPieceJointeFacture(id: string, nomFichier: string, typeMime: string, donnees: Buffer): Promise<string> {
  const { rows } = await pool.query<{ lien_fichier: string | null }>(`select lien_fichier from factures where id = $1`, [id]);
  const ancien = rows[0]?.lien_fichier ?? null;
  const lien = await enregistrerPieceJointe(nomFichier, typeMime, donnees);
  await pool.query(`update factures set lien_fichier = $1 where id = $2`, [lien, id]);
  await supprimerPieceJointeSiStockee(ancien);
  return lien;
}

/** Retire la pièce jointe d'une facture existante (le champ redevient vide). */
export async function supprimerPieceJointeFacture(id: string): Promise<void> {
  const { rows } = await pool.query<{ lien_fichier: string | null }>(`select lien_fichier from factures where id = $1`, [id]);
  const ancien = rows[0]?.lien_fichier ?? null;
  await pool.query(`update factures set lien_fichier = null where id = $1`, [id]);
  await supprimerPieceJointeSiStockee(ancien);
}

/** Remplace la pièce jointe d'un avoir existant — même règle que `remplacerPieceJointeFacture`. */
export async function remplacerPieceJointeAvoir(id: string, nomFichier: string, typeMime: string, donnees: Buffer): Promise<string> {
  const { rows } = await pool.query<{ lien_fichier: string | null }>(`select lien_fichier from avoirs where id = $1`, [id]);
  const ancien = rows[0]?.lien_fichier ?? null;
  const lien = await enregistrerPieceJointe(nomFichier, typeMime, donnees);
  await pool.query(`update avoirs set lien_fichier = $1 where id = $2`, [lien, id]);
  await supprimerPieceJointeSiStockee(ancien);
  return lien;
}

/** Retire la pièce jointe d'un avoir existant (le champ redevient vide). */
export async function supprimerPieceJointeAvoir(id: string): Promise<void> {
  const { rows } = await pool.query<{ lien_fichier: string | null }>(`select lien_fichier from avoirs where id = $1`, [id]);
  const ancien = rows[0]?.lien_fichier ?? null;
  await pool.query(`update avoirs set lien_fichier = null where id = $1`, [id]);
  await supprimerPieceJointeSiStockee(ancien);
}

export interface ModifierFactureParams {
  id: string;
  date: string;
  destinataire: string;
  objet: string;
  montantTtc: number;
  montantHt: number;
  venteMateriel: boolean;
  concerneTgca: boolean;
  /** Facture partiellement encaissée + date de solde ('YYYY-MM-DD', obligatoire si cochée). */
  partiellementEncaissee: boolean;
  dateSolde: string | null;
  sejourAnnule: boolean;
}

/** Corrige les champs d'une facture existante — le numéro et l'année ne sont jamais modifiables ici. */
export async function modifierFacture(params: ModifierFactureParams): Promise<Facture> {
  const montantTgca = Math.round(params.montantHt * 0.04 * 100) / 100;
  const { rows } = await pool.query<Facture>(
    `update factures set date_document = $2, destinataire = $3, objet = $4, montant_ttc = $5,
            montant_ht = $6, montant_tgca = $7, vente_materiel = $8, concerne_tgca = $9,
            partiellement_encaissee = $10, date_solde = $11, sejour_annule = $12,
            -- « FAIT » repart à zéro si la date de solde change ou si la case est décochée puis recochée
            solde_relance_faite = case when $10::boolean and partiellement_encaissee and date_solde is not distinct from $11::date
                                       then solde_relance_faite else false end
     where id = $1
     returning id, annee, numero, numero_suffixe, to_char(date_document, 'YYYY-MM-DD') as date_document,
               vente_materiel, concerne_tgca, destinataire, objet, montant_ttc, montant_ht, montant_tgca,
               origine, lien_fichier, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS') as created_at,
               partiellement_encaissee, to_char(date_solde, 'YYYY-MM-DD') as date_solde, solde_relance_faite, sejour_annule`,
    [
      params.id,
      params.date,
      params.destinataire,
      params.objet,
      params.montantTtc,
      params.montantHt,
      montantTgca,
      params.venteMateriel,
      params.concerneTgca,
      params.partiellementEncaissee,
      params.partiellementEncaissee ? params.dateSolde : null,
      params.sejourAnnule,
    ]
  );
  return rows[0];
}

/** Date du jour à Saint-Martin ('YYYY-MM-DD') — le serveur (Vercel) tourne en UTC, ce qui ferait basculer l'alerte quelques heures trop tôt. */
export function aujourdhuiSaintMartin(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Marigot", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export interface AlerteSolde {
  id: string;
  annee: number;
  numero: number;
  numero_suffixe: string;
  destinataire: string;
  objet: string;
  date_solde: string;
}

/**
 * Factures partiellement encaissées dont la date de solde est AUJOURD'HUI ou
 * DÉJÀ PASSÉE et dont la case « FAIT » n'est pas cochée — toutes années
 * confondues. Une ligne reste affichée chaque jour tant qu'elle n'est pas
 * cochée (demande explicite, 18/10/2026).
 */
export async function getAlertesSolde(aujourdhui: string = aujourdhuiSaintMartin()): Promise<AlerteSolde[]> {
  const { rows } = await pool.query<AlerteSolde>(
    `select id, annee, numero, numero_suffixe, destinataire, objet, to_char(date_solde, 'YYYY-MM-DD') as date_solde
     from factures
     where partiellement_encaissee and not sejour_annule and not solde_relance_faite and date_solde is not null and date_solde <= $1::date
     order by date_solde asc, annee asc, numero asc`,
    [aujourdhui]
  );
  return rows;
}

/** Case « FAIT » : le solde a été réclamé, la ligne disparaît de l'alerte. */
export async function marquerSoldeRelanceFait(id: string): Promise<void> {
  await pool.query(`update factures set solde_relance_faite = true where id = $1`, [id]);
}

export interface ModifierAvoirParams {
  id: string;
  date: string;
  destinataire: string;
  objet: string;
  montantTtc: number;
  montantHt: number;
  concerneTgca: boolean;
}

/** Corrige les champs d'un avoir existant — le numéro et l'année ne sont jamais modifiables ici. */
export async function modifierAvoir(params: ModifierAvoirParams): Promise<Avoir> {
  const montantTgca = Math.round(params.montantHt * 0.04 * 100) / 100;
  const { rows } = await pool.query<Avoir>(
    `update avoirs set date_document = $2, destinataire = $3, objet = $4, montant_ttc = $5,
            montant_ht = $6, montant_tgca = $7, concerne_tgca = $8
     where id = $1
     returning id, annee, numero, numero_suffixe, to_char(date_document, 'YYYY-MM-DD') as date_document,
               concerne_tgca, destinataire, objet, montant_ttc, montant_ht, montant_tgca,
               origine, lien_fichier, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS') as created_at`,
    [params.id, params.date, params.destinataire, params.objet, params.montantTtc, params.montantHt, montantTgca, params.concerneTgca]
  );
  return rows[0];
}

export interface ImportResultat {
  inserees: number;
  ignorees: { ligneExcel: number; numero: number; raison: string }[];
  erreurs: { ligneExcel: number; numero: number; raison: string }[];
}

/**
 * Import historique — insère DIRECTEMENT avec le numéro fourni (ne passe
 * jamais par enregistrer_facture/le compteur, contrairement à une saisie au
 * clavier) : ces numéros ont déjà été émis avant la mise en service du
 * registre, ce ne sont jamais de nouveaux numéros à réserver. La montant HT
 * n'est pas fourni par le tableau Excel (mêmes colonnes que l'affichage,
 * qui n'en a pas) — calculé à TTC ÷ 1,04, comme pour toute saisie manuelle
 * hors décompte.
 */
export async function importerFacturesManuel(
  lignes: { ligneExcel: number; date: string; numero: number; numeroSuffixe: string; venteMateriel: boolean; concerneTgca: boolean; destinataire: string; objet: string; montantTtc: number }[]
): Promise<ImportResultat> {
  const resultat: ImportResultat = { inserees: 0, ignorees: [], erreurs: [] };
  for (const l of lignes) {
    const annee = Number(l.date.slice(0, 4));
    const montantHt = Math.round((l.montantTtc / 1.04) * 100) / 100;
    const montantTgca = Math.round(montantHt * 0.04 * 100) / 100;
    const numeroAffiche = `${l.numero}${l.numeroSuffixe}`;
    try {
      const { rows } = await pool.query(
        `insert into factures (annee, numero, numero_suffixe, date_document, vente_materiel, concerne_tgca, destinataire, objet, montant_ttc, montant_ht, montant_tgca, origine)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'manuel')
         on conflict (annee, numero, numero_suffixe) do nothing
         returning id`,
        [annee, l.numero, l.numeroSuffixe, l.date, l.venteMateriel, l.concerneTgca, l.destinataire, l.objet, l.montantTtc, montantHt, montantTgca]
      );
      if (rows.length > 0) resultat.inserees++;
      else resultat.ignorees.push({ ligneExcel: l.ligneExcel, numero: l.numero, raison: `Facture n°${numeroAffiche}/${annee} existe déjà.` });
    } catch (err) {
      resultat.erreurs.push({ ligneExcel: l.ligneExcel, numero: l.numero, raison: err instanceof Error ? err.message : "Échec inattendu." });
    }
  }
  return resultat;
}

export async function importerAvoirsManuel(
  lignes: { ligneExcel: number; date: string; numero: number; numeroSuffixe: string; concerneTgca: boolean; destinataire: string; objet: string; montantTtc: number }[]
): Promise<ImportResultat> {
  const resultat: ImportResultat = { inserees: 0, ignorees: [], erreurs: [] };
  for (const l of lignes) {
    const annee = Number(l.date.slice(0, 4));
    const montantHt = Math.round((l.montantTtc / 1.04) * 100) / 100;
    const montantTgca = Math.round(montantHt * 0.04 * 100) / 100;
    const numeroAffiche = `${l.numero}${l.numeroSuffixe}`;
    try {
      const { rows } = await pool.query(
        `insert into avoirs (annee, numero, numero_suffixe, date_document, concerne_tgca, destinataire, objet, montant_ttc, montant_ht, montant_tgca, origine)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'manuel')
         on conflict (annee, numero, numero_suffixe) do nothing
         returning id`,
        [annee, l.numero, l.numeroSuffixe, l.date, l.concerneTgca, l.destinataire, l.objet, l.montantTtc, montantHt, montantTgca]
      );
      if (rows.length > 0) resultat.inserees++;
      else resultat.ignorees.push({ ligneExcel: l.ligneExcel, numero: l.numero, raison: `Avoir n°${numeroAffiche}/${annee} existe déjà.` });
    } catch (err) {
      resultat.erreurs.push({ ligneExcel: l.ligneExcel, numero: l.numero, raison: err instanceof Error ? err.message : "Échec inattendu." });
    }
  }
  return resultat;
}

/**
 * Plancher de numéro pour un trimestre donné — demande explicite, 21/09/2026 :
 * l'import en masse des factures/avoirs depuis le 1er janvier 2026 (voir
 * ImporterFactures.tsx/ImporterAvoirs.tsx) va faire entrer dans la base des
 * lignes datées de juillet-août-septembre mais déjà comptées dans une
 * déclaration ANTÉRIEURE (numérotées avant le début réel du T3 tel que déjà
 * déclaré) — le simple filtre par date_document ne suffit plus pour ce
 * trimestre-là. Uniquement le T3 2026 est concerné pour l'instant ; les
 * autres trimestres/années restent filtrés par date seule.
 */
function plancherNumeroTrimestre(annee: number, trimestre: 1 | 2 | 3 | 4, type: "facture" | "avoir"): number | null {
  if (annee === 2026 && trimestre === 3) {
    return type === "facture" ? 171 : 170;
  }
  return null;
}

/** Bornes de dates ('YYYY-MM-DD') d'un trimestre calendaire — T1=janv-mars, T2=avr-juin, T3=juil-sept, T4=oct-déc. */
export function bornesTrimestre(annee: number, trimestre: 1 | 2 | 3 | 4): { debut: string; fin: string } {
  const moisDebut = (trimestre - 1) * 3 + 1;
  const moisFin = moisDebut + 3;
  const debut = `${annee}-${String(moisDebut).padStart(2, "0")}-01`;
  const fin =
    moisFin > 12 ? `${annee + 1}-01-01` : `${annee}-${String(moisFin).padStart(2, "0")}-01`;
  return { debut, fin };
}

export interface RecapTgcaTrimestre {
  /** Tous les montants de la déclaration sont arrondis à l'euro entier (demande explicite, 19/09/2026). */
  htVente: number;
  htHorsVente: number;
  tgcaFactures: number;
  tgcaAvoirs: number;
  tgcaNette: number;
  /** TGCA de la ligne « vente de matériel » (factures vente_materiel) — demande explicite, 10/10/2026. */
  tgcaVente: number;
  /** TGCA de la ligne « hors vente » (factures hors vente + avoirs) = tgcaNette − tgcaVente, donc toujours cohérent. */
  tgcaHorsVente: number;
  /** (htVente + htHorsVente) * 4%, arrondi — à comparer visuellement à tgcaNette. */
  tgcaCalculee: number;
}

export async function getRecapTgcaTrimestre(annee: number, trimestre: 1 | 2 | 3 | 4): Promise<RecapTgcaTrimestre> {
  const { debut, fin } = bornesTrimestre(annee, trimestre);
  const plancherFacture = plancherNumeroTrimestre(annee, trimestre, "facture");
  const plancherAvoir = plancherNumeroTrimestre(annee, trimestre, "avoir");

  const { rows: fRows } = await pool.query<{ vente_materiel: boolean; total_ht: string; total_tgca: string }>(
    `select vente_materiel, coalesce(sum(montant_ht), 0) as total_ht, coalesce(sum(montant_tgca), 0) as total_tgca
     from factures
     where concerne_tgca and date_document >= $1 and date_document < $2
       and ($3::int is null or numero >= $3)
     group by vente_materiel`,
    [debut, fin, plancherFacture]
  );
  const { rows: aRows } = await pool.query<{ total_ht: string; total_tgca: string }>(
    `select coalesce(sum(montant_ht), 0) as total_ht, coalesce(sum(montant_tgca), 0) as total_tgca
     from avoirs
     where concerne_tgca and date_document >= $1 and date_document < $2
       and ($3::int is null or numero >= $3)`,
    [debut, fin, plancherAvoir]
  );

  const htHorsVenteFactures = Number(fRows.find((r) => !r.vente_materiel)?.total_ht ?? 0);
  const htAvoirs = Number(aRows[0]?.total_ht ?? 0);
  const tgcaFacturesBrut = fRows.reduce((s, r) => s + Number(r.total_tgca), 0);

  // Arrondis à l'euro entier — chaque montant de la déclaration doit être un
  // nombre entier (demande explicite, 19/09/2026), pas seulement le résultat
  // final : les totaux dérivés (base HT, TGCA nette) restent ainsi cohérents
  // entre eux puisqu'ils s'obtiennent en additionnant des entiers.
  //
  // Les avoirs s'ADDITIONNENT (jamais en déduction) — demande explicite,
  // 20/09/2026 : "il ne doit pas y avoir de nombre négatif même pour les
  // avoirs. considère que les avoirs sont traités comme les factures."
  const htVente = Math.round(Number(fRows.find((r) => r.vente_materiel)?.total_ht ?? 0));
  const htHorsVente = Math.round(htHorsVenteFactures + htAvoirs);
  const tgcaFactures = Math.round(tgcaFacturesBrut);
  const tgcaAvoirs = Math.round(Number(aRows[0]?.total_tgca ?? 0));
  const tgcaNette = tgcaFactures + tgcaAvoirs;
  const tgcaCalculee = Math.round((htVente + htHorsVente) * 0.04);
  const tgcaVente = Math.round(Number(fRows.find((r) => r.vente_materiel)?.total_tgca ?? 0));
  const tgcaHorsVente = tgcaNette - tgcaVente;

  return { htVente, htHorsVente, tgcaFactures, tgcaAvoirs, tgcaNette, tgcaVente, tgcaHorsVente, tgcaCalculee };
}

export interface LigneDetailTrimestre {
  type: "facture" | "avoir";
  numero: number;
  numeroSuffixe: string;
  date: string;
  destinataire: string;
  objet: string;
  venteMateriel: boolean | null;
  concerneTgca: boolean;
  montantTtc: number;
  montantHt: number;
  montantTgca: number;
}

export async function getDetailTrimestre(annee: number, trimestre: 1 | 2 | 3 | 4): Promise<LigneDetailTrimestre[]> {
  const { debut, fin } = bornesTrimestre(annee, trimestre);
  // Même plancher de numéro que getRecapTgcaTrimestre — l'export CSV doit
  // toujours correspondre exactement aux lignes comptées dans le récapitulatif.
  const plancherFacture = plancherNumeroTrimestre(annee, trimestre, "facture");
  const plancherAvoir = plancherNumeroTrimestre(annee, trimestre, "avoir");
  const [factures, avoirs] = await Promise.all([
    pool.query<Facture>(
      `select id, annee, numero, numero_suffixe, to_char(date_document, 'YYYY-MM-DD') as date_document,
              vente_materiel, concerne_tgca, destinataire, objet, montant_ttc, montant_ht, montant_tgca, origine
       from factures
       where date_document >= $1 and date_document < $2 and ($3::int is null or numero >= $3)
       order by numero`,
      [debut, fin, plancherFacture]
    ),
    pool.query<Avoir>(
      `select id, annee, numero, numero_suffixe, to_char(date_document, 'YYYY-MM-DD') as date_document,
              concerne_tgca, destinataire, objet, montant_ttc, montant_ht, montant_tgca, origine
       from avoirs
       where date_document >= $1 and date_document < $2 and ($3::int is null or numero >= $3)
       order by numero`,
      [debut, fin, plancherAvoir]
    ),
  ]);

  const lignes: LigneDetailTrimestre[] = [
    ...factures.rows.map((f) => ({
      type: "facture" as const,
      numero: f.numero,
      numeroSuffixe: f.numero_suffixe,
      date: f.date_document,
      destinataire: f.destinataire,
      objet: f.objet,
      venteMateriel: f.vente_materiel,
      concerneTgca: f.concerne_tgca,
      montantTtc: Number(f.montant_ttc),
      montantHt: Number(f.montant_ht),
      montantTgca: Number(f.montant_tgca),
    })),
    ...avoirs.rows.map((a) => ({
      type: "avoir" as const,
      numero: a.numero,
      numeroSuffixe: a.numero_suffixe,
      date: a.date_document,
      destinataire: a.destinataire,
      objet: a.objet,
      venteMateriel: null,
      concerneTgca: a.concerne_tgca,
      montantTtc: Number(a.montant_ttc),
      montantHt: Number(a.montant_ht),
      montantTgca: Number(a.montant_tgca),
    })),
  ];
  lignes.sort((a, b) => a.date.localeCompare(b.date));
  return lignes;
}

export interface TgcaParTrimestre {
  trimestre: 1 | 2 | 3 | 4;
  /** TGCA des factures « vente de matériel » (au centime). */
  vente: number;
  /** TGCA hors vente de matériel = factures hors vente + avoirs (au centime). */
  horsVente: number;
}

/**
 * TGCA de l'année par trimestre, séparée « vente de matériel » / « hors vente
 * de matériel » — affichée en tête des pages Factures et Avoirs (demande
 * explicite, 10/10/2026). Mêmes règles que getRecapTgcaTrimestre (factures et
 * avoirs « concerne TGCA », mêmes planchers de numéro, avoirs ajoutés au hors
 * vente) mais au centime, sans arrondi à l'euro.
 */
export async function getTgcaParTrimestre(annee: number): Promise<TgcaParTrimestre[]> {
  const resultat: TgcaParTrimestre[] = [];
  for (const trimestre of [1, 2, 3, 4] as const) {
    const { debut, fin } = bornesTrimestre(annee, trimestre);
    const plancherFacture = plancherNumeroTrimestre(annee, trimestre, "facture");
    const plancherAvoir = plancherNumeroTrimestre(annee, trimestre, "avoir");
    const { rows: f } = await pool.query<{ vente_materiel: boolean; total_tgca: string }>(
      `select vente_materiel, coalesce(sum(montant_tgca), 0) as total_tgca
       from factures
       where concerne_tgca and date_document >= $1 and date_document < $2
         and ($3::int is null or numero >= $3)
       group by vente_materiel`,
      [debut, fin, plancherFacture]
    );
    const { rows: a } = await pool.query<{ total_tgca: string }>(
      `select coalesce(sum(montant_tgca), 0) as total_tgca
       from avoirs
       where concerne_tgca and date_document >= $1 and date_document < $2
         and ($3::int is null or numero >= $3)`,
      [debut, fin, plancherAvoir]
    );
    const vente = Number(f.find((r) => r.vente_materiel)?.total_tgca ?? 0);
    const horsVente = Number(f.find((r) => !r.vente_materiel)?.total_tgca ?? 0) + Number(a[0]?.total_tgca ?? 0);
    resultat.push({ trimestre, vente, horsVente });
  }
  return resultat;
}
