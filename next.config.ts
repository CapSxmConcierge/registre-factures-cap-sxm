import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  experimental: {
    serverActions: {
      // Pièces jointes (PDF/photos de factures) : la limite par défaut (1 Mo) bloquait l'ajout d'une facture plus
      // lourde, sans message (10/12/2026). 4 Mo = juste sous le plafond des requêtes Vercel (4,5 Mo).
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
