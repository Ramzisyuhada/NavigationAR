import type {
  NavigationPointDefinitionMap,
  NavigationPointKey,
  NavigationPointPosition,
  NavigationPointPositionMap,
} from "./navigationPoints";
import {
  getDefaultNavigationPointPositions,
  getDefaultNavigationPoints,
} from "./navigationPoints";

export interface CustomNavigationPointMeta {
  color: string;
  hint: string;
  label: string;
}

export type CustomNavigationPointMap = Record<
  NavigationPointKey,
  CustomNavigationPointMeta
>;

export interface NavigationPointLabelConfig {
  labelOffset: NavigationPointPosition;
  labelText?: string;
}

export type NavigationPointLabelConfigMap = Record<
  NavigationPointKey,
  NavigationPointLabelConfig
>;

export interface NavigationLayoutPayload {
  customPoints: CustomNavigationPointMap;
  labelConfigs: NavigationPointLabelConfigMap;
  positions: NavigationPointPositionMap;
}

export const DEFAULT_POINT_LABEL_OFFSET: NavigationPointPosition = {
  x: 0,
  y: 0.58,
  z: 0,
};

export function normalizeNavigationPointPositions(
  partial?: Partial<NavigationPointPositionMap> | null
) {
  const defaults = getDefaultNavigationPointPositions();

  if (!partial) {
    return defaults;
  }

  Object.entries(partial).forEach(([key, storedPosition]) => {
    if (!storedPosition) return;

    const fallback =
      defaults[key] ??
      ({ x: 0, y: 0, z: 0 } satisfies NavigationPointPosition);

    defaults[key] = {
      x: Number.isFinite(storedPosition.x) ? storedPosition.x : fallback.x,
      y: Number.isFinite(storedPosition.y) ? storedPosition.y : fallback.y,
      z: Number.isFinite(storedPosition.z) ? storedPosition.z : fallback.z,
    };
  });

  return defaults;
}

export function normalizeCustomNavigationPoints(
  partial?: Partial<CustomNavigationPointMap> | null
) {
  const customPoints = {} as CustomNavigationPointMap;

  if (!partial) {
    return customPoints;
  }

  Object.entries(partial).forEach(([key, point]) => {
    if (!point) return;

    customPoints[key] = {
      color:
        typeof point.color === "string" && point.color
          ? point.color
          : "#F97316",
      hint:
        typeof point.hint === "string" && point.hint
          ? point.hint
          : "Target point tambahan",
      label:
        typeof point.label === "string" && point.label
          ? point.label
          : `Target ${key}`,
    };
  });

  return customPoints;
}

export function normalizeLabelOffset(
  partial?: Partial<NavigationPointPosition> | null
): NavigationPointPosition {
  return {
    x:
      typeof partial?.x === "number" && Number.isFinite(partial.x)
        ? Number(partial.x.toFixed(2))
        : DEFAULT_POINT_LABEL_OFFSET.x,
    y:
      typeof partial?.y === "number" && Number.isFinite(partial.y)
        ? Number(partial.y.toFixed(2))
        : DEFAULT_POINT_LABEL_OFFSET.y,
    z:
      typeof partial?.z === "number" && Number.isFinite(partial.z)
        ? Number(partial.z.toFixed(2))
        : DEFAULT_POINT_LABEL_OFFSET.z,
  };
}

export function normalizeNavigationPointLabelConfigs(
  partial?: Partial<NavigationPointLabelConfigMap> | null
) {
  const labelConfigs = {} as NavigationPointLabelConfigMap;

  if (!partial) {
    return labelConfigs;
  }

  Object.entries(partial).forEach(([key, config]) => {
    if (!config) return;

    const nextConfig: NavigationPointLabelConfig = {
      labelOffset: normalizeLabelOffset(config.labelOffset),
    };

    if (typeof config.labelText === "string" && config.labelText.trim()) {
      nextConfig.labelText = config.labelText.trim();
    }

    labelConfigs[key] = nextConfig;
  });

  return labelConfigs;
}

export function buildRuntimeNavigationPoints(
  pointPositions: NavigationPointPositionMap,
  customPoints: CustomNavigationPointMap,
  labelConfigs: NavigationPointLabelConfigMap
): NavigationPointDefinitionMap {
  const runtimePoints = getDefaultNavigationPoints();

  Object.entries(customPoints).forEach(([key, point]) => {
    runtimePoints[key] = {
      ...point,
      position: pointPositions[key] ?? { x: 0, y: 0, z: 0 },
    };
  });

  Object.entries(pointPositions).forEach(([key, position]) => {
    if (!runtimePoints[key]) return;
    runtimePoints[key].position = { ...position };
  });

  Object.entries(labelConfigs).forEach(([key, config]) => {
    if (!runtimePoints[key] || !config.labelText) return;
    runtimePoints[key].label = config.labelText;
  });

  return runtimePoints;
}

export function parseNavigationLayoutPayload(
  raw: string | null
): NavigationLayoutPayload | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(raw);

    if (!parsed || typeof parsed !== "object") {
      return null;
    }

    const layoutPayload = parsed as Partial<NavigationLayoutPayload> &
      Partial<NavigationPointPositionMap>;
    const hasStructuredLayout =
      "positions" in layoutPayload || "customPoints" in layoutPayload;

    return {
      customPoints: normalizeCustomNavigationPoints(
        hasStructuredLayout ? layoutPayload.customPoints : undefined
      ),
      labelConfigs: normalizeNavigationPointLabelConfigs(
        hasStructuredLayout ? layoutPayload.labelConfigs : undefined
      ),
      positions: normalizeNavigationPointPositions(
        hasStructuredLayout
          ? layoutPayload.positions
          : (layoutPayload as Partial<NavigationPointPositionMap>)
      ),
    };
  } catch {
    return null;
  }
}

export function getLayoutParamPayload() {
  if (typeof window === "undefined") {
    return null;
  }

  const params = new URLSearchParams(window.location.search);
  return parseNavigationLayoutPayload(params.get("layout"));
}

export function loadNavigationLayoutPayload(storageKey: string): NavigationLayoutPayload {
  const layoutPayload = getLayoutParamPayload();
  if (layoutPayload) {
    return layoutPayload;
  }

  if (typeof window === "undefined") {
    return {
      customPoints: normalizeCustomNavigationPoints(),
      labelConfigs: normalizeNavigationPointLabelConfigs(),
      positions: getDefaultNavigationPointPositions(),
    };
  }

  const storedPayload = parseNavigationLayoutPayload(
    window.localStorage.getItem(storageKey)
  );
  if (storedPayload) {
    return storedPayload;
  }

  return {
    customPoints: normalizeCustomNavigationPoints(),
    labelConfigs: normalizeNavigationPointLabelConfigs(),
    positions: getDefaultNavigationPointPositions(),
  };
}
