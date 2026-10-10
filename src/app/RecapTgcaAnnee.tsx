import type { TgcaParTrimestre } from "@/lib/registre";

const EUR = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

/**
 * Montant de la TGCA par trimestre, ligne « vente de matériel » et ligne
 * « hors vente de matériel » (factures hors vente + gestion décompte + avoirs)
 * — en tête des pages Factures et Avoirs (demande explicite, 10/10/2026).
 */
export default function RecapTgcaAnnee({ annee, lignes }: { annee: number; lignes: TgcaParTrimestre[] }) {
  const totalVente = lignes.reduce((s, l) => s + l.vente, 0);
  const totalHors = lignes.reduce((s, l) => s + l.horsVente, 0);
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left">TGCA {annee}</th>
            {lignes.map((l) => (
              <th key={l.trimestre} className="px-3 py-2 text-right">
                T{l.trimestre}
              </th>
            ))}
            <th className="px-3 py-2 text-right">Année</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          <tr>
            <td className="px-3 py-2 text-slate-700">Vente de matériel</td>
            {lignes.map((l) => (
              <td key={l.trimestre} className="px-3 py-2 text-right font-mono">
                {EUR.format(l.vente)}
              </td>
            ))}
            <td className="px-3 py-2 text-right font-mono font-semibold">{EUR.format(totalVente)}</td>
          </tr>
          <tr>
            <td className="px-3 py-2 text-slate-700">Hors vente de matériel (prestations, gestion, avoirs)</td>
            {lignes.map((l) => (
              <td key={l.trimestre} className="px-3 py-2 text-right font-mono">
                {EUR.format(l.horsVente)}
              </td>
            ))}
            <td className="px-3 py-2 text-right font-mono font-semibold">{EUR.format(totalHors)}</td>
          </tr>
          <tr className="bg-slate-50 font-medium">
            <td className="px-3 py-2 text-slate-800">Total TGCA</td>
            {lignes.map((l) => (
              <td key={l.trimestre} className="px-3 py-2 text-right font-mono">
                {EUR.format(l.vente + l.horsVente)}
              </td>
            ))}
            <td className="px-3 py-2 text-right font-mono font-semibold">{EUR.format(totalVente + totalHors)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
