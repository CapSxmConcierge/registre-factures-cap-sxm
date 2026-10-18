"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { marquerSoldeRelanceFaitAction } from "../actions";
import type { AlerteSolde } from "@/lib/registre";

function dateFr(iso: string): string {
  return iso.split("-").reverse().join("/");
}

function joursDeRetard(dateSolde: string, aujourdhui: string): number {
  return Math.round((new Date(`${aujourdhui}T00:00:00Z`).getTime() - new Date(`${dateSolde}T00:00:00Z`).getTime()) / 86_400_000);
}

/**
 * Encart en haut de la page Factures (demande explicite, 18/10/2026) : les
 * factures partiellement encaissées dont la date de solde est aujourd'hui ou
 * déjà passée. Chaque ligne reste affichée, chaque jour, tant que « FAIT »
 * n'est pas coché ; les lignes du nouveau jour s'ajoutent d'elles-mêmes.
 */
export default function AlerteSoldes({ alertes, aujourdhui }: { alertes: AlerteSolde[]; aujourdhui: string }) {
  const [enCours, startTransition] = useTransition();
  const [fait, setFait] = useState<Set<string>>(new Set());
  const [erreur, setErreur] = useState<string | null>(null);
  const router = useRouter();

  const visibles = alertes.filter((a) => !fait.has(a.id));
  if (visibles.length === 0) return null;

  function cocher(id: string) {
    setErreur(null);
    setFait((s) => new Set(s).add(id)); // disparaît tout de suite ; annulé si l'enregistrement échoue
    startTransition(async () => {
      const resultat = await marquerSoldeRelanceFaitAction(id);
      if (!resultat.ok) {
        setFait((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
        setErreur(resultat.erreur);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-amber-900">
        ⏰ Solde à réclamer ({visibles.length} facture{visibles.length > 1 ? "s" : ""})
      </p>
      <ul className="mt-2 space-y-1.5">
        {visibles.map((a) => {
          const retard = joursDeRetard(a.date_solde, aujourdhui);
          return (
            <li key={a.id} className="flex items-start gap-3 text-sm text-slate-800">
              <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-amber-900">
                <input type="checkbox" checked={false} disabled={enCours} onChange={() => cocher(a.id)} />
                FAIT
              </label>
              <span>
                <span className="font-semibold">{dateFr(a.date_solde)}</span> : Facture {a.numero}
                {a.numero_suffixe} {a.destinataire} - {a.objet}
                {retard > 0 && <span className="ml-2 text-xs text-red-600">(depuis {retard} jour{retard > 1 ? "s" : ""})</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {erreur && <p className="mt-2 text-sm text-red-600">{erreur}</p>}
    </div>
  );
}
