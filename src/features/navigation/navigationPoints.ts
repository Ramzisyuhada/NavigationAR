// Ubah koordinat x, y, z di file ini untuk mengatur tata letak point navigasi.
export interface NavigationPointPosition {
  x: number;
  y: number;
  z: number;
}

export interface NavigationPointDefinition {
  color: string;
  hint: string;
  label: string;
  position: NavigationPointPosition;
}

export type NavigationPointKey = string;
export type NavigationPointDefinitionMap = Record<
  NavigationPointKey,
  NavigationPointDefinition
>;
export type NavigationPointPositionMap = Record<
  NavigationPointKey,
  NavigationPointPosition
>;

export const NAVIGATION_POINTS: NavigationPointDefinitionMap = {
  pintuMasuk: {
    label: "Pintu Masuk",
    hint: "Kembali ke area masuk utama",
    color: "#60A5FA",
    position: { x: -0.05, y: -1.45, z: 0.25 },
  },
  toilet: {
    label: "Netra Dump",
    hint: "Arahkan perangkat dan ikuti jalur hijau",
    color: "#34D399",
    position: { x: -6.25, y: -1.45, z: -1.85 },
  },
  kasir: {
    label: "Kasir",
    hint: "Navigasi menuju area pembayaran",
    color: "#FBBF24",
    position: { x: -3, y: 0, z: -7 },
  },
};

export const NAVIGATION_POINT_KEYS = Object.keys(NAVIGATION_POINTS);

export function getDefaultNavigationPointPositions(): NavigationPointPositionMap {
  return NAVIGATION_POINT_KEYS.reduce((positions, key) => {
    positions[key] = { ...NAVIGATION_POINTS[key].position };
    return positions;
  }, {} as NavigationPointPositionMap);
}

export function getDefaultNavigationPoints(): NavigationPointDefinitionMap {
  return NAVIGATION_POINT_KEYS.reduce((points, key) => {
    points[key] = {
      ...NAVIGATION_POINTS[key],
      position: { ...NAVIGATION_POINTS[key].position },
    };
    return points;
  }, {} as NavigationPointDefinitionMap);
}
