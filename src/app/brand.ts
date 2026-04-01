export interface ClientBrandConfig {
  clientName: string;
  editorModeLabel: string;
  logoAlt: string;
  logoInitials: string;
  logoSrc?: string;
  platformLabel: string;
  studioDescription: string;
  studioEyebrow: string;
  studioTitle: string;
}

export interface NavigationBrandConfig {
  launchDescription: string;
  logoAlt: string;
  logoInitials: string;
  logoSrc?: string;
  mobileModeLabel: string;
  navigationTitle: string;
  platformLabel: string;
}

// Ganti nilai di file ini agar branding sesuai client.
// Jika client sudah punya logo, isi `logoSrc` dengan import asset yang diinginkan.
export const CLIENT_BRAND: ClientBrandConfig = {
  clientName: "Client Experience",
  editorModeLabel: "Studio",
  logoAlt: "Client logo",
  logoInitials: "CX",
  platformLabel: "CLIENT EXPERIENCE",
  studioDescription:
    "Kelola tujuan, cek area jalan, dan bagikan pengalaman navigasi yang siap dipakai pengunjung.",
  studioEyebrow: "CLIENT STUDIO",
  studioTitle: "Kelola tujuan dan pengalaman navigasi",
};

export const NAVIGATION_BRAND: NavigationBrandConfig = {
  launchDescription:
    "Buka mode AR untuk memandu pengunjung menuju tujuan yang sudah disiapkan dari studio web.",
  logoAlt: "Navigation logo",
  logoInitials: "AR",
  mobileModeLabel: "Navigasi",
  navigationTitle: "Panduan AR",
  platformLabel: "MOBILE NAVIGATION",
};
