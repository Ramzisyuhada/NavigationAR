/* eslint-disable @typescript-eslint/no-explicit-any */
import CameraIcon from "../assets/cameraIcon.svg";
import CancelIco from "../assets/cancel.svg";
import "./App.css";
import { CLIENT_BRAND, NAVIGATION_BRAND } from "./brand";
import { BrandMark } from "./components/BrandMark";

import axios from "axios";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Pathfinding } from "three-pathfinding";
import {
  ARButton,
  DRACOLoader,
  GLTFLoader,
  OrbitControls,
  TransformControls,
} from "three/examples/jsm/Addons.js";

import {
  CLIENT_ID,
  CLIENT_SECRET,
  CODE,
  CURRENT_MAP_TYPE,
  fetchMapDetails,
  fileDownload,
  getCameraIntrinsics,
  getCameraTextureAsImage,
  prepareFormdataAndQuery,
  SDK_AUTH_URL,
  type IGetMapsDetailsResponse,
  type ILocalizeResponse,
} from "../features/multiset";
import {
  buildNavigationPathGroup,
  buildRuntimeNavigationPoints,
  createNavigationPointObjects,
  DEFAULT_POINT_LABEL_OFFSET,
  DEFAULT_ROUTE_VISUAL_SETTINGS,
  disposeObject3D,
  getDefaultNavigationPointPositions,
  loadNavigationLayoutPayload,
  NAVIGATION_POINTS,
  updateNavigationFollowSegment,
  type CustomNavigationPointMap,
  type NavigationLayoutPayload,
  type NavigationPointKey,
  type NavigationPointLabelConfigMap,
  type NavigationPointPosition,
  type NavigationPointPositionMap,
  type RouteVisualizationSettings,
} from "../features/navigation";

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath("/draco/");

const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);

const axesHelper = new THREE.AxesHelper(1);

const LARGE_MAP_THRESHOLD = 50.0;
const ZONE_NAME = "lantai-1";

const NAVIGATION_REFRESH_MS = 1800;
const NAVIGATION_SMOOTHING = 0.18;
const NAVIGATION_POINT_STORAGE_KEY = "multiset.navigation-point-positions";

type AppMode = "editor" | "navigation";
type EditorSurfaceStatus =
  | "idle"
  | "loading-map"
  | "loading-mesh"
  | "ready"
  | "failed";
const INITIAL_NAVIGATION_LAYOUT =
  loadNavigationLayoutPayload(NAVIGATION_POINT_STORAGE_KEY);

function getInitialAppMode(): AppMode {
  if (typeof window === "undefined") {
    return "editor";
  }

  const mode = new URLSearchParams(window.location.search).get("mode");
  if (mode === "editor" || mode === "navigation") {
    return mode;
  }

  return window.matchMedia("(max-width: 768px)").matches
    ? "navigation"
    : "editor";
}

function App() {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [error, setError] = useState<string>("");

  const [activeCaptureBtn, setActiveCaptureBtn] = useState<boolean>(false);
  const [localizing, setLocalizing] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string>("");
  const [poseResult, setPoseResult] = useState<ILocalizeResponse | null>(null);
  const [mapDetails, setMapDetails] =
    useState<IGetMapsDetailsResponse | null>(null);

  const [appMode, setAppMode] = useState<AppMode>(() => getInitialAppMode());
  const [isNavigating, setIsNavigating] = useState<boolean>(false);
  const [navmeshReady, setNavmeshReady] = useState<boolean>(false);
  const [viewerReady, setViewerReady] = useState<boolean>(false);
  const [editorMapLoading, setEditorMapLoading] = useState<boolean>(false);
  const [editorSurfaceStatus, setEditorSurfaceStatus] =
    useState<EditorSurfaceStatus>("idle");
  const [editorStartPoint, setEditorStartPoint] =
    useState<NavigationPointKey>("pintuMasuk");
  const [customNavigationPoints, setCustomNavigationPoints] =
    useState<CustomNavigationPointMap>(() => INITIAL_NAVIGATION_LAYOUT.customPoints);
  const [navigationPointLabelConfigs, setNavigationPointLabelConfigs] =
    useState<NavigationPointLabelConfigMap>(() => INITIAL_NAVIGATION_LAYOUT.labelConfigs);
  const [navigationPointPositions, setNavigationPointPositions] =
    useState<NavigationPointPositionMap>(() => INITIAL_NAVIGATION_LAYOUT.positions);
  const [routeVisualizationSettings, setRouteVisualizationSettings] =
    useState<RouteVisualizationSettings>(DEFAULT_ROUTE_VISUAL_SETTINGS);
  const [selectedDestination, setSelectedDestination] =
    useState<NavigationPointKey>("toilet");
  const [selectedTargetLabelDraft, setSelectedTargetLabelDraft] =
    useState<string>("");
  const [isPlacementMode, setIsPlacementMode] = useState<boolean>(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const navigationPoints = useMemo(
    () =>
      buildRuntimeNavigationPoints(
        navigationPointPositions,
        customNavigationPoints,
        navigationPointLabelConfigs
      ),
    [customNavigationPoints, navigationPointLabelConfigs, navigationPointPositions]
  );
  const navigationLayoutPayload = useMemo(
    () =>
      ({
        customPoints: customNavigationPoints,
        labelConfigs: navigationPointLabelConfigs,
        positions: navigationPointPositions,
      } satisfies NavigationLayoutPayload),
    [customNavigationPoints, navigationPointLabelConfigs, navigationPointPositions]
  );
  const navigationPointKeys = useMemo(
    () => Object.keys(navigationPoints),
    [navigationPoints]
  );
  const navigationPointSceneKey = useMemo(
    () =>
      navigationPointKeys
        .map(
          (key) =>
            `${key}:${navigationPoints[key].color}:${navigationPoints[key].label}`
        )
        .join("|"),
    [navigationPointKeys, navigationPoints]
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const transformControlsRef = useRef<TransformControls | null>(null);
  const transformControlsHelperRef = useRef<THREE.Object3D | null>(null);
  const meshGroupRef = useRef<THREE.Group | null>(null);
  const mapMeshRef = useRef<THREE.Object3D | null>(null);
  const trackerSpaceRef = useRef<THREE.Matrix4 | null>(null);
  const navigationContentSpaceRef = useRef<THREE.Group | null>(null);
  const navigationPointObjectsRef =
    useRef<Record<NavigationPointKey, THREE.Object3D> | null>(null);

  const pathGroupRef = useRef<THREE.Group | null>(null);
  const navMeshRef = useRef<THREE.Object3D | null>(null);
  const pathfinderRef = useRef<Pathfinding>(new Pathfinding());
  const lastRouteDistanceRef = useRef<number | null>(null);
  const smoothedStartRef = useRef<THREE.Vector3 | null>(null);
  const visualFollowStartRef = useRef<THREE.Vector3 | null>(null);
  const lastRouteStartRef = useRef<THREE.Vector3 | null>(null);
  const lastDestinationRef = useRef<NavigationPointKey | null>(null);
  const navMeshMaterialsRef = useRef<THREE.Material[]>([]);
  const renderedRouteRef = useRef<THREE.Vector3[]>([]);
  const editorAutoLoadTriggeredRef = useRef<boolean>(false);
  const navigationAutoLoadTriggeredRef = useRef<boolean>(false);
  const isEditorMode = appMode === "editor";
  const isNavigationMode = appMode === "navigation";

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  const removeNavigationPathGroup = useCallback(() => {
    const meshGroup = meshGroupRef.current;
    if (!meshGroup) return;

    if (pathGroupRef.current) {
      disposeObject3D(pathGroupRef.current);
      meshGroup.remove(pathGroupRef.current);
      pathGroupRef.current = null;
    }
  }, []);

  const clearNavigationPath = useCallback(() => {
    removeNavigationPathGroup();
    lastRouteDistanceRef.current = null;
    smoothedStartRef.current = null;
    visualFollowStartRef.current = null;
    lastRouteStartRef.current = null;
    lastDestinationRef.current = null;
    renderedRouteRef.current = [];
  }, [removeNavigationPathGroup]);

  const initializeNavigationContentSpace = useCallback(() => {
    const meshGroup = meshGroupRef.current;
    if (!meshGroup) return;

    if (navigationContentSpaceRef.current) {
      disposeObject3D(navigationContentSpaceRef.current);
      meshGroup.remove(navigationContentSpaceRef.current);
    }

    const { contentSpace, pointMap } = createNavigationPointObjects(
      navigationPoints,
      navigationPointLabelConfigs
    );
    navigationContentSpaceRef.current = contentSpace;
    navigationPointObjectsRef.current = pointMap;
    meshGroup.add(contentSpace);
  }, [navigationPointLabelConfigs, navigationPoints]);

  useEffect(() => {
    initializeNavigationContentSpace();
  }, [navigationPointSceneKey]);

  const getNavigationPointPosition = useCallback(
    (key: NavigationPointKey) => {
      const pointObject = navigationPointObjectsRef.current?.[key];
      if (pointObject) {
        return pointObject.position.clone();
      }

      const { x, y, z } = navigationPoints[key].position;
      return new THREE.Vector3(x, y, z);
    },
    [navigationPoints]
  );

  const getNavigationPointLabelOffset = useCallback(
    (key: NavigationPointKey) =>
      navigationPointLabelConfigs[key]?.labelOffset ?? DEFAULT_POINT_LABEL_OFFSET,
    [navigationPointLabelConfigs]
  );

  const resolveNavMeshPosition = useCallback(
    (desiredPosition: THREE.Vector3, fallbackPosition?: THREE.Vector3) => {
      if (!navmeshReady) {
        return desiredPosition.clone();
      }

      const pathfinder = pathfinderRef.current;
      const directGroupId = pathfinder.getGroup(ZONE_NAME, desiredPosition);
      const directNode =
        directGroupId != null
          ? pathfinder.getClosestNode(
              desiredPosition,
              ZONE_NAME,
              directGroupId,
              true
            )
          : null;
      if (directNode) {
        return desiredPosition.clone();
      }

      let groupId = pathfinder.getGroup(ZONE_NAME, desiredPosition);

      if (groupId == null && fallbackPosition) {
        groupId = pathfinder.getGroup(ZONE_NAME, fallbackPosition);
      }

      if (groupId == null) {
        for (const key of navigationPointKeys) {
          const fallbackPoint = navigationPointPositions[key];
          groupId = pathfinder.getGroup(
            ZONE_NAME,
            new THREE.Vector3(fallbackPoint.x, fallbackPoint.y, fallbackPoint.z)
          );

          if (groupId != null) {
            break;
          }
        }
      }

      if (groupId == null) {
        return desiredPosition.clone();
      }

      const anchorPosition = fallbackPosition ?? desiredPosition;
      const anchorNode =
        pathfinder.getClosestNode(anchorPosition, ZONE_NAME, groupId, true) ??
        pathfinder.getClosestNode(anchorPosition, ZONE_NAME, groupId) ??
        pathfinder.getClosestNode(desiredPosition, ZONE_NAME, groupId, true) ??
        pathfinder.getClosestNode(desiredPosition, ZONE_NAME, groupId);

      if (anchorNode) {
        const clampedPoint = new THREE.Vector3();
        const clampedNode = pathfinder.clampStep(
          anchorPosition,
          desiredPosition,
          anchorNode,
          ZONE_NAME,
          groupId,
          clampedPoint
        );

        if (clampedNode) {
          return clampedPoint;
        }
      }

      const closestNode = pathfinder.getClosestNode(
        desiredPosition,
        ZONE_NAME,
        groupId
      );
      return closestNode ? closestNode.centroid.clone() : desiredPosition.clone();
    },
    [navigationPointKeys, navigationPointPositions, navmeshReady]
  );

  const resolveStablePointOnNavMesh = useCallback(
    (desiredPosition: THREE.Vector3) => {
      if (!navmeshReady) {
        return desiredPosition.clone();
      }

      const pathfinder = pathfinderRef.current;
      const groupId = pathfinder.getGroup(ZONE_NAME, desiredPosition);

      if (groupId == null) {
        return desiredPosition.clone();
      }

      const containingNode = pathfinder.getClosestNode(
        desiredPosition,
        ZONE_NAME,
        groupId,
        true
      );

      if (containingNode) {
        return desiredPosition.clone();
      }

      const nearestNode = pathfinder.getClosestNode(
        desiredPosition,
        ZONE_NAME,
        groupId
      );

      if (!nearestNode) {
        return desiredPosition.clone();
      }

      const clampedPoint = new THREE.Vector3();
      const clampedNode = pathfinder.clampStep(
        nearestNode.centroid,
        desiredPosition,
        nearestNode,
        ZONE_NAME,
        groupId,
        clampedPoint
      );

      return clampedNode ? clampedPoint : nearestNode.centroid.clone();
    },
    [navmeshReady]
  );

  const updateNavigationPointPosition = useCallback(
    (
      key: NavigationPointKey,
      desiredPosition: THREE.Vector3,
      options?: {
        suppressToast?: boolean;
        toastMessage?: string;
      }
    ) => {
      const pointObject = navigationPointObjectsRef.current?.[key];
      const finalPosition = resolveStablePointOnNavMesh(desiredPosition);

      if (pointObject) {
        pointObject.position.copy(finalPosition);
      }

      setNavigationPointPositions((current) => ({
        ...current,
        [key]: {
          x: Number(finalPosition.x.toFixed(2)),
          y: Number(finalPosition.y.toFixed(2)),
          z: Number(finalPosition.z.toFixed(2)),
        },
      }));

      if (!options?.suppressToast) {
        showToast(
          options?.toastMessage ??
            `Point ${navigationPoints[key].label} dipindah ke posisi baru.`
        );
      }

      return finalPosition;
    },
    [navigationPoints, resolveStablePointOnNavMesh, showToast]
  );

  const snapPointToNavMesh = useCallback(
    (pointObject: THREE.Object3D) => {
      const key = pointObject.userData.key as NavigationPointKey | undefined;
      if (!key) return;

      updateNavigationPointPosition(key, pointObject.position.clone(), {
        suppressToast: true,
      });
    },
    [updateNavigationPointPosition]
  );

  const resetSelectedNavigationPoint = useCallback(() => {
    const defaults = getDefaultNavigationPointPositions();
    const isDefaultPoint = selectedDestination in NAVIGATION_POINTS;

    if (!isDefaultPoint) {
      const fallbackKey = "toilet";
      setCustomNavigationPoints((current) => {
        const next = { ...current };
        delete next[selectedDestination];
        return next;
      });
      setNavigationPointLabelConfigs((current) => {
        const next = { ...current };
        delete next[selectedDestination];
        return next;
      });
      setNavigationPointPositions((current) => {
        const next = { ...current };
        delete next[selectedDestination];
        return next;
      });
      setSelectedDestination(fallbackKey);
      if (editorStartPoint === selectedDestination) {
        setEditorStartPoint(fallbackKey);
      }
      showToast(`Point ${navigationPoints[selectedDestination].label} dihapus.`);
      return;
    }

    setNavigationPointPositions((current) => ({
      ...current,
      [selectedDestination]:
        defaults[selectedDestination] ?? current[selectedDestination],
    }));
    showToast(`Point ${navigationPoints[selectedDestination].label} direset.`);
  }, [editorStartPoint, navigationPoints, selectedDestination, showToast]);

  const updateRouteVisualizationSetting = useCallback(
    <K extends keyof RouteVisualizationSettings>(
      key: K,
      value: RouteVisualizationSettings[K]
    ) => {
      setRouteVisualizationSettings((current) => ({
        ...current,
        [key]: value,
      }));
    },
    []
  );

  const addNavigationTarget = useCallback(() => {
    let targetNumber = 1;
    while (
      customNavigationPoints[`target-${targetNumber}`] ||
      navigationPointPositions[`target-${targetNumber}`]
    ) {
      targetNumber += 1;
    }

    const newKey = `target-${targetNumber}`;
    const sourcePosition =
      navigationPointPositions[selectedDestination] ??
      getDefaultNavigationPointPositions().pintuMasuk;

    setCustomNavigationPoints((current) => ({
      ...current,
      [newKey]: {
        color: "#F97316",
        hint: "Target point tambahan",
        label: `Target ${targetNumber}`,
      },
    }));
    setNavigationPointPositions((current) => ({
      ...current,
      [newKey]: {
        x: Number((sourcePosition.x + 0.4).toFixed(2)),
        y: sourcePosition.y,
        z: Number((sourcePosition.z + 0.4).toFixed(2)),
      },
    }));
    setSelectedDestination(newKey);
    setEditorStartPoint((current) =>
      current && navigationPoints[current] ? current : newKey
    );
    setSelectedTargetLabelDraft(`Target ${targetNumber}`);
    showToast(`Target baru ${newKey} ditambahkan.`);
  }, [
    customNavigationPoints,
    navigationPointPositions,
    navigationPoints,
    selectedDestination,
    showToast,
  ]);

  const renameSelectedTarget = useCallback(
    (label: string) => {
      const trimmedLabel = label.trim();
      if (!trimmedLabel) {
        showToast("Label point tidak boleh kosong.");
        return;
      }

      setNavigationPointLabelConfigs((current) => ({
        ...current,
        [selectedDestination]: {
          labelOffset:
            current[selectedDestination]?.labelOffset ?? DEFAULT_POINT_LABEL_OFFSET,
          labelText: trimmedLabel,
        },
      }));
      showToast(`Label point ${selectedDestination} diperbarui.`);
    },
    [selectedDestination, showToast]
  );

  const resetSelectedPointLabel = useCallback(() => {
    setNavigationPointLabelConfigs((current) => {
      const selectedConfig = current[selectedDestination];
      if (!selectedConfig) {
        return current;
      }

      const next = { ...current };
      const hasCustomOffset =
        selectedConfig.labelOffset.x !== DEFAULT_POINT_LABEL_OFFSET.x ||
        selectedConfig.labelOffset.y !== DEFAULT_POINT_LABEL_OFFSET.y ||
        selectedConfig.labelOffset.z !== DEFAULT_POINT_LABEL_OFFSET.z;

      if (hasCustomOffset) {
        next[selectedDestination] = {
          labelOffset: { ...selectedConfig.labelOffset },
        };
      } else {
        delete next[selectedDestination];
      }

      return next;
    });
    showToast("Label point dikembalikan ke nama default.");
  }, [selectedDestination, showToast]);

  const updateSelectedPointLabelOffset = useCallback(
    (axis: keyof NavigationPointPosition, rawValue: number) => {
      setNavigationPointLabelConfigs((current) => {
        const currentOffset =
          current[selectedDestination]?.labelOffset ?? DEFAULT_POINT_LABEL_OFFSET;
        const nextValue = Number.isFinite(rawValue)
          ? Number(rawValue.toFixed(2))
          : currentOffset[axis];

        return {
          ...current,
          [selectedDestination]: {
            labelOffset: {
              ...currentOffset,
              [axis]: nextValue,
            },
            labelText: current[selectedDestination]?.labelText,
          },
        };
      });
    },
    [selectedDestination]
  );

  const resetSelectedPointLabelOffset = useCallback(() => {
    setNavigationPointLabelConfigs((current) => {
      const selectedConfig = current[selectedDestination];
      if (!selectedConfig) {
        return {
          ...current,
          [selectedDestination]: {
            labelOffset: { ...DEFAULT_POINT_LABEL_OFFSET },
          },
        };
      }

      const next = { ...current };
      if (selectedConfig.labelText) {
        next[selectedDestination] = {
          labelOffset: { ...DEFAULT_POINT_LABEL_OFFSET },
          labelText: selectedConfig.labelText,
        };
      } else {
        delete next[selectedDestination];
      }

      return next;
    });
    showToast("Posisi label dikembalikan ke default.");
  }, [selectedDestination, showToast]);

  const nudgeSelectedPointLabelOffset = useCallback(
    (axis: keyof NavigationPointPosition, delta: number) => {
      const currentOffset = getNavigationPointLabelOffset(selectedDestination);
      updateSelectedPointLabelOffset(axis, currentOffset[axis] + delta);
    },
    [getNavigationPointLabelOffset, selectedDestination, updateSelectedPointLabelOffset]
  );

  const persistNavigationLayout = useCallback(
    (withToast = false) => {
      if (typeof window === "undefined") return;

      window.localStorage.setItem(
        NAVIGATION_POINT_STORAGE_KEY,
        JSON.stringify(navigationLayoutPayload)
      );

      setLastSavedAt(
        new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );

      if (withToast) {
        showToast("Layout point navigasi berhasil disimpan.");
      }
    },
    [navigationLayoutPayload, showToast]
  );

  useEffect(() => {
    persistNavigationLayout(false);
  }, [persistNavigationLayout]);

  useEffect(() => {
    const pointObjects = navigationPointObjectsRef.current;
    if (!pointObjects) return;

    navigationPointKeys.forEach((key) => {
      const pointObject = pointObjects[key];
      const { x, y, z } = navigationPoints[key].position;
      pointObject.position.set(x, y, z);
      const isSelected = key === selectedDestination;
      const isPointVisible = isEditorMode && !activeCaptureBtn && isSelected;
      pointObject.visible = isPointVisible;
      const labelSprite = pointObject.userData.labelSprite as THREE.Sprite | undefined;
      const sphere = pointObject.userData.sphere as THREE.Mesh | undefined;
      const ring = pointObject.userData.ring as THREE.Mesh | undefined;

      if (sphere) {
        sphere.scale.setScalar(isSelected ? 1.2 : 1);
      }

      if (ring) {
        ring.visible = isSelected;
        ring.scale.setScalar(isSelected ? 1.15 : 1);
      }

      if (labelSprite) {
        const labelOffset = getNavigationPointLabelOffset(key);
        labelSprite.visible = isPointVisible;
        labelSprite.position.set(
          labelOffset.x,
          labelOffset.y + (isSelected ? 0.06 : 0),
          labelOffset.z
        );
        labelSprite.scale.setScalar(isSelected ? 0.96 : 0.86);

        const labelMaterial = labelSprite.material as THREE.SpriteMaterial;
        labelMaterial.opacity = isSelected ? 1 : 0.88;
      }
    });
  }, [
    activeCaptureBtn,
    getNavigationPointLabelOffset,
    isEditorMode,
    navigationPointKeys,
    navigationPoints,
    selectedDestination,
  ]);

  useEffect(() => {
    if (!navigationPoints[selectedDestination]) {
      const fallbackKey = navigationPointKeys[0];
      if (fallbackKey) {
        setSelectedDestination(fallbackKey);
      }
      return;
    }

    setSelectedTargetLabelDraft(navigationPoints[selectedDestination].label);
  }, [navigationPointKeys, navigationPoints, selectedDestination]);

  useEffect(() => {
    if (navigationPoints[editorStartPoint]) return;

    const fallbackKey = navigationPointKeys[0];
    if (fallbackKey) {
      setEditorStartPoint(fallbackKey);
    }
  }, [editorStartPoint, navigationPointKeys, navigationPoints]);

  useEffect(() => {
    if (!isEditorMode || activeCaptureBtn) {
      setIsPlacementMode(false);
    }
  }, [activeCaptureBtn, isEditorMode]);

  const copyNavigationShareLink = useCallback(async () => {
    if (typeof window === "undefined") return;

    const shareUrl = new URL(window.location.href);
    shareUrl.searchParams.set("mode", "navigation");
    shareUrl.searchParams.set("layout", JSON.stringify(navigationLayoutPayload));

    try {
      await window.navigator.clipboard.writeText(shareUrl.toString());
      showToast("Link navigasi untuk HP berhasil disalin.");
    } catch {
      showToast("Gagal menyalin link navigasi.");
    }
  }, [
    navigationLayoutPayload,
    showToast,
  ]);

  const initializeTransformControls = useCallback(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;

    if (!scene || !camera || !renderer || transformControlsRef.current) {
      return;
    }

    const transformControls = new TransformControls(camera, renderer.domElement);
    const transformControlsHelper = transformControls.getHelper();
    transformControls.setMode("translate");
    transformControls.setSpace("world");
    transformControls.translationSnap = 0.05;
    transformControls.size = 0.9;
    transformControls.showY = false;
    transformControls.enabled = false;
    transformControlsHelper.visible = false;

    transformControls.addEventListener("dragging-changed", (event) => {
      if (controlsRef.current) {
        controlsRef.current.enabled = !event.value;
      }

      if (!event.value && transformControls.object) {
        snapPointToNavMesh(transformControls.object);
      }
    });

    transformControls.addEventListener("objectChange", () => {
      const activeObject = transformControls.object as THREE.Object3D | undefined;
      const key = activeObject?.userData.key as NavigationPointKey | undefined;

      if (!activeObject || !key) return;

      setNavigationPointPositions((current) => ({
        ...current,
        [key]: {
          x: Number(activeObject.position.x.toFixed(2)),
          y: Number(activeObject.position.y.toFixed(2)),
          z: Number(activeObject.position.z.toFixed(2)),
        },
      }));
    });

    scene.add(transformControlsHelper);
    transformControlsRef.current = transformControls;
    transformControlsHelperRef.current = transformControlsHelper;
  }, [snapPointToNavMesh]);

  useEffect(() => {
    const transformControls = transformControlsRef.current;
    const selectedPoint = navigationPointObjectsRef.current?.[selectedDestination];

    if (!transformControls) return;

    if (isEditorMode && !activeCaptureBtn && selectedPoint) {
      transformControls.attach(selectedPoint);
      transformControls.enabled = true;
      if (transformControlsHelperRef.current) {
        transformControlsHelperRef.current.visible = true;
      }
      return;
    }

    transformControls.detach();
    transformControls.enabled = false;
    if (transformControlsHelperRef.current) {
      transformControlsHelperRef.current.visible = false;
    }
  }, [activeCaptureBtn, isEditorMode, selectedDestination]);

  useEffect(() => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    const pointObjects = navigationPointObjectsRef.current;

    if (!renderer || !camera || !pointObjects) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!isEditorMode || activeCaptureBtn) return;

      const rect = renderer.domElement.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      );

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);

      if (isPlacementMode) {
        const walkableHits = navMeshRef.current
          ? raycaster
              .intersectObject(navMeshRef.current, true)
              .filter((hit) => hit.object instanceof THREE.Mesh)
          : [];
        const placementHit = walkableHits[0];

        if (placementHit) {
          updateNavigationPointPosition(
            selectedDestination,
            placementHit.point.clone(),
            {
              toastMessage: `Point ${navigationPoints[selectedDestination].label} dipindah dan otomatis disimpan.`,
            }
          );
          setIsPlacementMode(false);
        }

        return;
      }

      const clickableObjects = navigationPointKeys.flatMap((key) =>
        pointObjects[key].children
      );
      const hits = raycaster.intersectObjects(clickableObjects, true);
      const hitObject = hits[0]?.object;

      if (!hitObject) return;

      let target: THREE.Object3D | null = hitObject;
      while (target && !target.userData.key) {
        target = target.parent;
      }

      const key = target?.userData.key as NavigationPointKey | undefined;
      if (key) {
        setSelectedDestination(key);
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);

    return () => {
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [
    activeCaptureBtn,
    isEditorMode,
    isPlacementMode,
    navigationPointKeys,
    navigationPoints,
    selectedDestination,
    updateNavigationPointPosition,
    viewerReady,
  ]);

  const exitARMode = useCallback(() => {
    const renderer = rendererRef.current;
    if (renderer) {
      const session = renderer.xr.getSession();
      if (session && renderer.xr.isPresenting) {
        session.end();
      }
    }
    setActiveCaptureBtn(false);
    setIsNavigating(false);
    clearNavigationPath();
    showToast("AR mode ditutup.");
  }, [clearNavigationPath, showToast]);

  const captureCameraFeed = useCallback(async () => {
    setLocalizing(true);

    const renderer = rendererRef.current;
    const camera = cameraRef.current;

    try {
      if (!renderer || !camera || !accessToken) {
        showToast("Kamera atau token belum siap.");
        setLocalizing(false);
        return;
      }

      const session = renderer.xr.getSession && renderer.xr.getSession();
      if (!session) {
        setLocalizing(false);
        showToast("AR Session tidak tersedia.");
        return;
      }

      const referenceSpace = renderer.xr.getReferenceSpace();
      if (!referenceSpace) {
        setLocalizing(false);
        showToast("Reference space belum tersedia.");
        return;
      }

      let retryCount = 0;
      const MAX_RETRY = 10;

      const tryLocalize = async () => {
        if (retryCount > MAX_RETRY) {
          showToast("Gagal localization setelah beberapa percobaan.");
          setLocalizing(false);
          return;
        }

        retryCount++;

        session.requestAnimationFrame(async (_, xrFrame) => {
          try {
            const viewerPose = xrFrame.getViewerPose(referenceSpace);
            const gl = renderer.getContext();

            if (viewerPose) {
              for (const view of viewerPose.views) {
                const viewAny = view as any;

                if (viewAny?.camera) {
                  const xrCamera = viewAny.camera;
                  const XRBindingCtor = (window as any).XRWebGLBinding;
                  if (!XRBindingCtor) {
                    showToast("XRWebGLBinding tidak tersedia di browser ini.");
                    setLocalizing(false);
                    return;
                  }

                  const binding = new XRBindingCtor(xrFrame.session, gl);
                  const cameraTexture = binding.getCameraImage(xrCamera);

                  const videoWidth = xrCamera.width;
                  const videoHeight = xrCamera.height;

                  if (videoWidth > 0 && videoHeight > 0) {
                    const cameraViewport: XRViewport = {
                      width: videoWidth,
                      height: videoHeight,
                      x: 0,
                      y: 0,
                    };

                    const cameraIntrinsics = getCameraIntrinsics(
                      view.projectionMatrix,
                      cameraViewport
                    );

                    trackerSpaceRef.current = new THREE.Matrix4();
                    trackerSpaceRef.current.copy(camera.matrix);

                    const imgData = await getCameraTextureAsImage(
                      renderer,
                      cameraTexture,
                      videoWidth,
                      videoHeight
                    );

                    if (imgData && cameraIntrinsics) {
                      const response = await prepareFormdataAndQuery(
                        imgData,
                        cameraIntrinsics,
                        CODE,
                        CURRENT_MAP_TYPE,
                        accessToken
                      );

                      if (
                        response &&
                        response.localizeData &&
                        response.localizeData.poseFound
                      ) {
                        setPoseResult(response.localizeData);
                        if (response.mapDetails) setMapDetails(response.mapDetails);

                        showToast("Localization berhasil.");
                        setLocalizing(false);
                        return;
                      } else {
                        showToast(`Mencoba localization lagi (${retryCount})`);
                      }
                    } else {
                      showToast("Data kamera belum siap.");
                    }
                  }

                  gl.bindFramebuffer(
                    gl.FRAMEBUFFER,
                    xrFrame.session.renderState.baseLayer!.framebuffer
                  );
                }
              }
            }

            setTimeout(tryLocalize, 700);
          } catch {
            showToast("Localize gagal, mencoba ulang.");
            setTimeout(tryLocalize, 700);
          }
        });
      };

      tryLocalize();
    } catch {
      setLocalizing(false);
      showToast("Terjadi kesalahan saat localize.");
    }
  }, [accessToken, showToast]);

  const onWindowResize = useCallback(() => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;

    if (!renderer || !camera) return;

    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }, []);

  const animate = useCallback(() => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const pathGroup = pathGroupRef.current;
    const meshGroup = meshGroupRef.current;

    if (!renderer || !scene || !camera) return;

    if (pathGroup && meshGroup) {
      const followAnchor = pathGroup.userData.followAnchor as
        | THREE.Vector3
        | undefined;

      if (followAnchor) {
        const cameraWorldPosition = new THREE.Vector3();
        camera.getWorldPosition(cameraWorldPosition);

        const rawFollowPoint = meshGroup.worldToLocal(cameraWorldPosition.clone());
        const smoothedFollowPoint = visualFollowStartRef.current
          ? visualFollowStartRef.current.lerp(rawFollowPoint, 0.22)
          : rawFollowPoint.clone();

        visualFollowStartRef.current = smoothedFollowPoint.clone();

        updateNavigationFollowSegment(
          pathGroup,
          new THREE.Vector3(
            smoothedFollowPoint.x,
            followAnchor.y,
            smoothedFollowPoint.z
          )
        );
      }
    }

    if (pathGroup) {
      const time = performance.now() * 0.001;

      pathGroup.children.forEach((child, index) => {
        const animationType = child.userData.routeAnimation as
          | "pulse"
          | "spin"
          | "bob"
          | undefined;

        if (animationType === "pulse") {
          const baseScale = child.userData.baseScale ?? 1;
          const pulseOffset = child.userData.pulseOffset ?? index * 0.4;
          const scale = baseScale + Math.sin(time * 4 + pulseOffset) * 0.08;
          child.scale.setScalar(scale);
        }

        if (animationType === "spin") {
          child.rotation.z = time * 1.2 + index * 0.24;
        }

        if (animationType === "bob") {
          const baseY = child.userData.baseY ?? child.position.y;
          const bobOffset = child.userData.bobOffset ?? index * 0.35;
          child.position.y = baseY + Math.sin(time * 3 + bobOffset) * 0.03;
        }
      });
    }

    renderer.render(scene, camera);
    if (controls) controls.update();
  }, []);

  const loadGizmo = useCallback(() => {
    const meshGroup = meshGroupRef.current;
    if (!meshGroup) return;

    gltfLoader.load(
      "/models/transform_gizmo.glb",
      (gltf) => {
        gltf.scene.name = "gizmo";

        gltf.scene.traverse((child) => {
          if (child.name.includes("YAxis")) {
            (child as THREE.Mesh).material = new THREE.MeshBasicMaterial({
              color: "blue",
            });
          } else if (child.name.includes("ZAxis")) {
            (child as THREE.Mesh).material = new THREE.MeshBasicMaterial({
              color: "green",
            });
          } else if (child.name.includes("XAxis")) {
            (child as THREE.Mesh).material = new THREE.MeshBasicMaterial({
              color: "red",
            });
          }
        });

        gltf.scene.scale.set(0.2, 0.2, 0.2);
        meshGroup.add(gltf.scene);
      },
      undefined,
      () => {
        showToast("Gagal memuat gizmo.");
      }
    );
  }, [showToast]);

  const initPathfinding = useCallback(() => {
    const meshGroup = meshGroupRef.current;
    if (!meshGroup) return;

    gltfLoader.load(
      "/models/navmesh.glb",
      (gltf) => {
        let navMeshGeometry: THREE.BufferGeometry | null = null;
        const navMeshMaterials: THREE.Material[] = [];

        gltf.scene.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            const navMaterial = new THREE.MeshStandardMaterial({
              color: "#62f5cf",
              emissive: "#0d8dff",
              emissiveIntensity: 0.55,
              transparent: true,
              opacity: routeVisualizationSettings.navMeshOpacity,
              depthWrite: false,
              polygonOffset: true,
              polygonOffsetFactor: -1,
              polygonOffsetUnits: -1,
              wireframe: false,
            });
            child.material = navMaterial;
            navMeshMaterials.push(navMaterial);
            child.renderOrder = 40;

            const edgeMaterial = new THREE.LineBasicMaterial({
              color: "#0c3b66",
              transparent: true,
              opacity: Math.min(
                1,
                routeVisualizationSettings.navMeshOpacity + 0.22
              ),
            });
            const edges = new THREE.LineSegments(
              new THREE.EdgesGeometry(child.geometry, 20),
              edgeMaterial
            );
            edges.renderOrder = 41;
            child.add(edges);
            navMeshMaterials.push(edgeMaterial);
          }

          if (child instanceof THREE.Mesh && !navMeshGeometry) {
            navMeshGeometry = child.geometry;
          }
        });

        if (!navMeshGeometry) {
          setNavmeshReady(false);
          showToast("NavMesh tidak memiliki mesh.");
          return;
        }

        try {
          const zone = Pathfinding.createZone(navMeshGeometry);
          pathfinderRef.current.setZoneData(ZONE_NAME, zone);
          navMeshMaterialsRef.current = navMeshMaterials;

          navMeshRef.current = gltf.scene;
          navMeshRef.current.visible = false;
          meshGroup.add(navMeshRef.current);

          setNavmeshReady(true);
          showToast("NavMesh berhasil dimuat.");
        } catch {
          setNavmeshReady(false);
          showToast("Gagal membuat zona NavMesh.");
        }
      },
      undefined,
      () => {
        setNavmeshReady(false);
        showToast("Gagal memuat NavMesh.");
      }
    );
  }, [routeVisualizationSettings.navMeshOpacity, showToast]);

  const InitializeAR = useCallback(() => {
    if (rendererRef.current) return;

    if (canvasRef.current) {
      const camera = new THREE.PerspectiveCamera(
        45,
        window.innerWidth / window.innerHeight,
        0.2,
        10000
      );
      camera.position.set(0.8, 0.6, -2.7);
      cameraRef.current = camera;

      const scene = new THREE.Scene();
      sceneRef.current = scene;

      const renderer = new THREE.WebGLRenderer({
        canvas: canvasRef.current,
        antialias: true,
        alpha: true,
      });
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(window.devicePixelRatio);
      renderer.setAnimationLoop(animate);
      renderer.xr.enabled = true;
      renderer.xr.addEventListener("sessionstart", async () => {
        clearNavigationPath();
        setActiveCaptureBtn(true);
        showToast("AR session dimulai.");
      });
      rendererRef.current = renderer;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.05;
      controls.screenSpacePanning = false;
      controls.minDistance = 0;
      controls.maxDistance = 100;
      controls.maxPolarAngle = Math.PI;
      controls.target.set(0, 0, -0.2);
      controlsRef.current = controls;

      meshGroupRef.current = new THREE.Group();
      meshGroupRef.current.visible = isEditorMode;
      scene.add(meshGroupRef.current);
      initializeNavigationContentSpace();

      const light = new THREE.HemisphereLight(0xffffff, 0xe4ecff, 1.25);
      light.position.set(0.5, 2, 0.25);
      scene.add(light);

      const diLight = new THREE.DirectionalLight(0xffffff, 1.1);
      diLight.position.set(1.25, 2.5, 1.1);
      scene.add(diLight);

      loadGizmo();
      initPathfinding();
      initializeTransformControls();

      const arBtnCont = document.getElementById("ARButton_Container");
      const arBtn = ARButton.createButton(renderer, {
        requiredFeatures: ["camera-access", "dom-overlay"],
        domOverlay: { root: document.body },
      });
      arBtnCont!.appendChild(arBtn);

      window.addEventListener("resize", onWindowResize, false);
      setViewerReady(true);
    }
  }, [
    animate,
    clearNavigationPath,
    initPathfinding,
    initializeNavigationContentSpace,
    initializeTransformControls,
    isEditorMode,
    loadGizmo,
    onWindowResize,
    showToast,
  ]);

  const handleAuth = useCallback(async () => {
    if (isEditorMode) {
      setEditorSurfaceStatus("loading-map");
    }

    try {
      const response = await axios.post(
        SDK_AUTH_URL,
        {},
        {
          auth: { username: CLIENT_ID, password: CLIENT_SECRET },
        }
      );

      if (response.status === 200) {
        const token = response.data.token;
        setAccessToken(token);
        InitializeAR();
        showToast("Authorization berhasil.");
      } else {
        setError("Authorization failed");
        showToast("Authorization gagal.");
      }
    } catch {
      setError("Authorization failed");
      if (isEditorMode) {
        setEditorSurfaceStatus("failed");
      }
      showToast("Authorization gagal.");
    }
  }, [InitializeAR, isEditorMode, showToast]);

  const loadEditorMapping = useCallback(
    async (token: string) => {
      if (!token) return;

      setEditorMapLoading(true);
      setEditorSurfaceStatus("loading-map");

      try {
        const details = await fetchMapDetails(CODE, token);
        if (details) {
          setMapDetails(details);
          showToast("Mapping lokasi berhasil dimuat di studio.");
        } else {
          setEditorSurfaceStatus("failed");
          showToast("Detail mapping lokasi tidak ditemukan.");
        }
      } catch {
        setEditorSurfaceStatus("failed");
        showToast("Gagal memuat mapping lokasi di studio.");
      } finally {
        setEditorMapLoading(false);
      }
    },
    [showToast]
  );

  const reloadEditorMapping = useCallback(() => {
    if (accessToken) {
      setMapDetails(null);
      setEditorSurfaceStatus("idle");
      loadEditorMapping(accessToken);
      return;
    }

    handleAuth();
  }, [accessToken, handleAuth, loadEditorMapping]);

  useEffect(() => {
    InitializeAR();
  }, [InitializeAR]);

  useEffect(() => {
    if (!isEditorMode) return;

    if (!accessToken && !editorAutoLoadTriggeredRef.current) {
      editorAutoLoadTriggeredRef.current = true;
      handleAuth();
      return;
    }

    if (
      accessToken &&
      !mapDetails &&
      !editorMapLoading &&
      editorSurfaceStatus !== "failed"
    ) {
      loadEditorMapping(accessToken);
    }
  }, [
    accessToken,
    editorMapLoading,
    editorSurfaceStatus,
    handleAuth,
    isEditorMode,
    loadEditorMapping,
    mapDetails,
  ]);

  useEffect(() => {
    if (!isNavigationMode) return;

    if (!accessToken && !navigationAutoLoadTriggeredRef.current) {
      navigationAutoLoadTriggeredRef.current = true;
      handleAuth();
    }
  }, [accessToken, handleAuth, isNavigationMode]);

  useEffect(() => {
    return () => {
      if (sceneRef.current && transformControlsHelperRef.current) {
        sceneRef.current.remove(transformControlsHelperRef.current);
        transformControlsHelperRef.current = null;
      }

      if (transformControlsRef.current) {
        transformControlsRef.current.dispose();
        transformControlsRef.current = null;
      }

      if (rendererRef.current) {
        window.removeEventListener("resize", onWindowResize);
        rendererRef.current.dispose();
        rendererRef.current = null;
      }

      const arBtn = document.getElementById("ARButton");
      if (arBtn) {
        document.getElementById("ARButton_Container")!.removeChild(arBtn);
      }

      if (pathGroupRef.current) {
        disposeObject3D(pathGroupRef.current);
        pathGroupRef.current = null;
      }
    };
  }, [onWindowResize]);

  const loadMesh = useCallback(async () => {
    if (mapDetails && accessToken) {
      const meshGroup = meshGroupRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      const controls = controlsRef.current;

      if (!meshGroup || !scene || !camera || !controls) return;
      if (scene.getObjectByName(mapDetails._id)) {
        setEditorSurfaceStatus("ready");
        return;
      }

      const preferredMeshInfo =
        mapDetails.mapMesh.texturedMesh?.meshLink ||
        mapDetails.mapMesh.rawMesh.meshLink;
      const useTexturedMesh =
        preferredMeshInfo === mapDetails.mapMesh.texturedMesh?.meshLink;
      setEditorSurfaceStatus("loading-mesh");
      const url = await fileDownload(preferredMeshInfo, accessToken);
      if (!url) {
        setEditorSurfaceStatus("failed");
        showToast("URL mesh mapping tidak tersedia.");
        return;
      }

      gltfLoader.load(
        url,
        (gltf) => {
          if (!useTexturedMesh) {
            gltf.scene.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                const mesh = child as THREE.Mesh;
                mesh.material = new THREE.MeshStandardMaterial({
                  color: "#7B2CBF",
                  opacity: 0.68,
                  transparent: true,
                });
              }
            });
          }

          const box = new THREE.Box3().setFromObject(gltf.scene);
          let size = box.getSize(new THREE.Vector3()).length();
          let center = box.getCenter(new THREE.Vector3());

          if (size > LARGE_MAP_THRESHOLD) {
            size = LARGE_MAP_THRESHOLD;
            center = new THREE.Vector3();
          }

          controls.reset();
          controls.maxDistance = size * 10;
          camera.position.copy(center);
          camera.position.x += size / 2.0;
          camera.position.y += size / 5.0;
          camera.position.z += size / 2.0;
          camera.position.z = -camera.position.z;

          const mesh = gltf.scene;
          mesh.name = mapDetails._id;
          mesh.visible = isEditorMode;
          mapMeshRef.current = mesh;
          meshGroup.add(mesh);
          controls.update();
          setEditorSurfaceStatus("ready");

          showToast(
            useTexturedMesh
              ? "Mesh mapping berwarna berhasil dimuat."
              : "Mesh map berhasil dimuat."
          );
        },
        undefined,
        () => {
          setEditorSurfaceStatus("failed");
          showToast("Gagal memuat mesh map.");
        }
      );
    }
  }, [accessToken, isEditorMode, mapDetails, showToast]);

  const processPoseResult = useCallback(async () => {
    if (!poseResult) return;

    await loadMesh();

    const scene = sceneRef.current;
    const trackerSpace = trackerSpaceRef.current;
    const meshGroup = meshGroupRef.current;

    if (!scene || !trackerSpace || !meshGroup || !poseResult) return;

    const resPosition = new THREE.Vector3(
      poseResult.position.x,
      poseResult.position.y,
      poseResult.position.z
    );

    const resRotation = new THREE.Quaternion(
      poseResult.rotation.x,
      poseResult.rotation.y,
      poseResult.rotation.z,
      poseResult.rotation.w
    );

    const responseMatrix = new THREE.Matrix4();
    responseMatrix.compose(resPosition, resRotation, new THREE.Vector3(1, 1, 1));

    const inverseResponseMatrix = responseMatrix.clone().invert();
    const resultantMatrix = new THREE.Matrix4();
    resultantMatrix.multiplyMatrices(trackerSpace, inverseResponseMatrix);

    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    resultantMatrix.decompose(position, rotation, scale);

    meshGroup.position.copy(position);
    meshGroup.quaternion.copy(rotation);
    meshGroup.scale.set(1, 1, 1);

    meshGroup.visible = true;
    meshGroup.updateMatrix();

    if (mapMeshRef.current) {
      mapMeshRef.current.visible = isEditorMode;
    }

    if (!scene.getObjectByName("axesHelper")) {
      axesHelper.name = "axesHelper";
      scene.add(axesHelper);
    }

    showToast("Pose result diterapkan ke scene.");
  }, [isEditorMode, loadMesh, poseResult, showToast]);

  useEffect(() => {
    if (poseResult) processPoseResult();
  }, [poseResult, processPoseResult]);

  useEffect(() => {
    if (!isEditorMode || !mapDetails || !accessToken) return;

    loadMesh();
  }, [accessToken, isEditorMode, loadMesh, mapDetails]);

  useEffect(() => {
    if (meshGroupRef.current) {
      meshGroupRef.current.visible = isEditorMode || !!poseResult;

      const gizmo = meshGroupRef.current.getObjectByName("gizmo");
      if (gizmo) {
        gizmo.visible = false;
      }
    }

    if (mapMeshRef.current) {
      mapMeshRef.current.visible = isEditorMode;
    }

    if (navMeshRef.current) {
      navMeshRef.current.visible =
        isEditorMode &&
        !activeCaptureBtn &&
        routeVisualizationSettings.showNavMesh;
    }

    if (sceneRef.current) {
      const axes = sceneRef.current.getObjectByName("axesHelper");
      if (axes) {
        axes.visible = isEditorMode;
      }
    }
  }, [
    activeCaptureBtn,
    isEditorMode,
    poseResult,
    routeVisualizationSettings.showNavMesh,
  ]);

  useEffect(() => {
    navMeshMaterialsRef.current.forEach((material) => {
      material.opacity = routeVisualizationSettings.navMeshOpacity;
      material.transparent = routeVisualizationSettings.navMeshOpacity < 1;
      material.needsUpdate = true;
    });
  }, [routeVisualizationSettings.navMeshOpacity]);

  useEffect(() => {
    if (!navmeshReady) return;

    setNavigationPointPositions((current) => {
      let hasChanges = false;
      const nextPositions = { ...current };

      navigationPointKeys.forEach((key) => {
        const currentPosition = current[key];
        if (!currentPosition) return;

        const snappedPosition = resolveStablePointOnNavMesh(
          new THREE.Vector3(
            currentPosition.x,
            currentPosition.y,
            currentPosition.z
          )
        );

        if (
          snappedPosition.distanceTo(
            new THREE.Vector3(
              currentPosition.x,
              currentPosition.y,
              currentPosition.z
            )
          ) <= 0.02
        ) {
          return;
        }

        nextPositions[key] = {
          x: Number(snappedPosition.x.toFixed(2)),
          y: Number(snappedPosition.y.toFixed(2)),
          z: Number(snappedPosition.z.toFixed(2)),
        };
        hasChanges = true;
      });

      return hasChanges ? nextPositions : current;
    });
  }, [navmeshReady, navigationPointKeys, resolveStablePointOnNavMesh]);

  useEffect(() => {
    if (!toastMessage) return;
    const toastTimeout = setTimeout(() => {
      setToastMessage("");
    }, 4000);
    return () => clearTimeout(toastTimeout);
  }, [toastMessage]);

  const drawNavigationPath = useCallback(
    (
      waypoints: THREE.Vector3[],
      followSourcePoint?: THREE.Vector3,
      forceRedraw = false,
      markNavigating = true
    ) => {
      const meshGroup = meshGroupRef.current;
      if (!meshGroup) return;

      if (waypoints.length < 2) return;

      const routeBuildResult = buildNavigationPathGroup({
        destinationKey: selectedDestination,
        followSourcePoint,
        markNavigating,
        navigationPoints,
        settings: routeVisualizationSettings,
        waypoints,
      });
      if (!routeBuildResult) {
        return;
      }

      const { pathGroup, routeDistance, simplifiedWaypoints } = routeBuildResult;
      lastRouteDistanceRef.current = routeDistance;

      const previousRoute = renderedRouteRef.current;
      const routeLooksStable =
        !forceRedraw &&
        previousRoute.length === simplifiedWaypoints.length &&
        previousRoute.length > 0 &&
        previousRoute.every(
          (point, index) =>
            point.distanceTo(simplifiedWaypoints[index]) <=
            routeVisualizationSettings.redrawThreshold
        );

      if (routeLooksStable) {
        return;
      }

      removeNavigationPathGroup();
      renderedRouteRef.current = simplifiedWaypoints.map((point) => point.clone());
      pathGroupRef.current = pathGroup;
      meshGroup.add(pathGroup);
      if (markNavigating) {
        setIsNavigating(true);
      }
    },
    [
      navigationPoints,
      removeNavigationPathGroup,
      routeVisualizationSettings,
      selectedDestination,
    ]
  );

  const startNavigation = useCallback((force = false) => {
    const pathfinder = pathfinderRef.current;
    const meshGroup = meshGroupRef.current;
    const camera = cameraRef.current;

    if (!navmeshReady) {
      showToast("NavMesh belum siap.");
      return;
    }

    if (!poseResult) {
      showToast("Lakukan localization dulu.");
      return;
    }

    if (!meshGroup || !camera) {
      showToast("Scene belum siap.");
      return;
    }

    const cameraWorldPosition = new THREE.Vector3();
    camera.getWorldPosition(cameraWorldPosition);

    const rawStartPosition = meshGroup.worldToLocal(cameraWorldPosition.clone());
    const smoothedStart = smoothedStartRef.current
      ? smoothedStartRef.current.lerp(rawStartPosition, NAVIGATION_SMOOTHING)
      : rawStartPosition.clone();

    smoothedStartRef.current = smoothedStart.clone();

    const startPosition = resolveNavMeshPosition(
      smoothedStart.clone(),
      lastRouteStartRef.current ?? smoothedStart.clone()
    );
    const targetPosition = resolveStablePointOnNavMesh(
      getNavigationPointPosition(selectedDestination)
    );

    const groupId = pathfinder.getGroup(ZONE_NAME, startPosition);

    if (groupId == null) {
      showToast("Start di luar NavMesh.");
      return;
    }

    const destinationChanged = lastDestinationRef.current !== selectedDestination;
    const startMovedEnough =
      !lastRouteStartRef.current ||
      lastRouteStartRef.current.distanceTo(startPosition) >
        routeVisualizationSettings.rerouteThreshold;

    if (!force && !destinationChanged && !startMovedEnough) {
      return;
    }

    const path = pathfinder.findPath(
      startPosition,
      targetPosition,
      ZONE_NAME,
      groupId
    );

    if (path && path.length > 0) {
      const routePoints = [startPosition.clone(), ...path];
      lastRouteStartRef.current = startPosition.clone();
      lastDestinationRef.current = selectedDestination;
      drawNavigationPath(
        routePoints,
        new THREE.Vector3(smoothedStart.x, startPosition.y, smoothedStart.z),
        force || destinationChanged
      );

      if (!isNavigating || destinationChanged) {
        showToast(
          `Rute ke ${navigationPoints[selectedDestination].label} diperbarui.`
        );
      }
    } else {
      showToast("Rute tidak ditemukan ke tujuan.");
    }
  }, [
    drawNavigationPath,
    getNavigationPointPosition,
    isNavigating,
    navmeshReady,
    poseResult,
    resolveNavMeshPosition,
    resolveStablePointOnNavMesh,
    routeVisualizationSettings.rerouteThreshold,
    selectedDestination,
    showToast,
  ]);

  useEffect(() => {
    if (!isNavigating) return;

    const interval = setInterval(() => {
      startNavigation();
    }, NAVIGATION_REFRESH_MS);

    return () => clearInterval(interval);
  }, [isNavigating, startNavigation]);

  useEffect(() => {
    if (!isNavigating) return;

    startNavigation(true);
  }, [isNavigating, navigationPointPositions, selectedDestination, startNavigation]);

  useEffect(() => {
    if (isEditorMode || activeCaptureBtn || isNavigating) return;

    clearNavigationPath();
  }, [activeCaptureBtn, clearNavigationPath, isEditorMode, isNavigating]);

  useEffect(() => {
    if (!isEditorMode || !navmeshReady || activeCaptureBtn) return;

    if (!routeVisualizationSettings.showEditorPreview) {
      clearNavigationPath();
      return;
    }

    const pathfinder = pathfinderRef.current;
    const startPosition = resolveNavMeshPosition(
      getNavigationPointPosition(editorStartPoint)
    );
    const targetPosition = resolveStablePointOnNavMesh(
      getNavigationPointPosition(selectedDestination)
    );

    const groupId = pathfinder.getGroup(ZONE_NAME, startPosition);
    if (groupId == null) {
      clearNavigationPath();
      return;
    }

    const path = pathfinder.findPath(
      startPosition,
      targetPosition,
      ZONE_NAME,
      groupId
    );

    if (!path || path.length === 0) {
      clearNavigationPath();
      return;
    }

    drawNavigationPath([startPosition.clone(), ...path], undefined, true, false);
  }, [
    activeCaptureBtn,
    clearNavigationPath,
    drawNavigationPath,
    editorStartPoint,
    getNavigationPointPosition,
    isEditorMode,
    navmeshReady,
    navigationPointPositions,
    resolveNavMeshPosition,
    resolveStablePointOnNavMesh,
    routeVisualizationSettings.showEditorPreview,
    selectedDestination,
  ]);

  const stopNavigation = useCallback(() => {
    setIsNavigating(false);
    clearNavigationPath();
    showToast("Navigasi dihentikan.");
  }, [clearNavigationPath, showToast]);

  const destinationInfo = navigationPoints[selectedDestination];
  const hasLocalizedPose = Boolean(poseResult);
  const selectedPointPosition = navigationPoints[selectedDestination].position;
  const selectedPointLabelOffset =
    navigationPointLabelConfigs[selectedDestination]?.labelOffset ??
    DEFAULT_POINT_LABEL_OFFSET;
  const routeDistanceLabel =
    lastRouteDistanceRef.current != null
      ? `${lastRouteDistanceRef.current.toFixed(1)} m`
      : "--";
  const isSelectedPointCustom = Boolean(
    customNavigationPoints[selectedDestination]
  );
  const editorSurfaceSummary =
    editorSurfaceStatus === "loading-map"
      ? "Mengambil detail mapping lokasi..."
      : editorSurfaceStatus === "loading-mesh"
      ? "Mengunduh dan menampilkan mesh mapping..."
      : editorSurfaceStatus === "ready"
      ? "Mapping lokasi aktif di viewport."
      : editorSurfaceStatus === "failed"
      ? "Viewport hanya menampilkan navmesh/path karena mesh mapping gagal dimuat."
      : "Studio siap memuat hasil mapping lokasi.";
  const editorSurfaceModeLabel =
    editorSurfaceStatus === "ready"
      ? mapDetails?.mapMesh.texturedMesh?.meshLink
        ? "Mesh Asli"
        : "Mesh Dasar"
      : editorMapLoading
      ? "Memuat"
      : "Area Jalan";

  if (error) {
    return (
      <div className="flex h-screen w-full justify-center items-center">
        <div style={{ display: "flex" }}>
          <h2 style={{ color: "Red" }}>Error: {error}</h2>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={`app-container${activeCaptureBtn ? " ar-active" : ""}`}>
        <div style={{ position: "relative" }}>
          <canvas
            ref={canvasRef}
            className={activeCaptureBtn ? "ar-canvas-active" : undefined}
            style={{ display: "block" }}
          />

          {!activeCaptureBtn && isEditorMode && (
            <div className="fixed top-5 right-5 z-[99999999] flex gap-2 rounded-full border border-white/40 bg-white/75 p-1.5 shadow-[0_18px_45px_rgba(16,34,53,0.18)] backdrop-blur-xl">
              <button
                onClick={() => setAppMode("editor")}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                  isEditorMode
                    ? "bg-[#10324c] text-white shadow-lg"
                    : "bg-transparent text-[#10324c]"
                }`}
              >
                {CLIENT_BRAND.editorModeLabel}
              </button>
              <button
                onClick={() => setAppMode("navigation")}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                  isNavigationMode
                    ? "bg-[#10324c] text-white shadow-lg"
                    : "bg-transparent text-[#10324c]"
                }`}
              >
                {NAVIGATION_BRAND.mobileModeLabel}
              </button>
            </div>
          )}

          {isEditorMode && !activeCaptureBtn && (
            <div className="fixed left-5 top-5 bottom-5 z-[99999990] flex w-[min(390px,calc(100vw-2.5rem))] flex-col overflow-y-auto rounded-[30px] border border-white/35 bg-[linear-gradient(180deg,rgba(16,34,53,0.92)_0%,rgba(9,23,36,0.95)_100%)] p-5 text-white shadow-[0_28px_80px_rgba(4,15,27,0.4)] backdrop-blur-xl">
              <BrandMark subtitle={CLIENT_BRAND.platformLabel} />
              <div className="mt-4 text-xs uppercase tracking-[0.24em] text-[#8ddbe0]">
                {CLIENT_BRAND.studioEyebrow}
              </div>
              <h1 className="mt-2 text-2xl font-semibold leading-tight">
                {CLIENT_BRAND.studioTitle}
              </h1>
              <p className="mt-3 text-sm leading-6 text-[#d5e7eb]">
                {CLIENT_BRAND.studioDescription}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-2 block text-xs uppercase tracking-[0.18em] text-[#8fa8d6]">
                    Titik Awal Preview
                  </label>
                  <select
                    value={editorStartPoint}
                    onChange={(event) =>
                      setEditorStartPoint(event.target.value as NavigationPointKey)
                    }
                    className="w-full rounded-2xl border border-[#33406e] bg-[#151933] px-4 py-3 text-sm font-semibold text-white outline-none"
                  >
                    {navigationPointKeys.map((key) => (
                      <option key={key} value={key}>
                        {navigationPoints[key].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-xs uppercase tracking-[0.18em] text-[#8fa8d6]">
                    Tujuan Aktif
                  </label>
                  <select
                    value={selectedDestination}
                    onChange={(event) =>
                      setSelectedDestination(event.target.value as NavigationPointKey)
                    }
                    className="w-full rounded-2xl border border-[#33406e] bg-[#151933] px-4 py-3 text-sm font-semibold text-white outline-none"
                  >
                    {navigationPointKeys.map((key) => (
                      <option key={key} value={key}>
                        {navigationPoints[key].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  onClick={() =>
                    updateRouteVisualizationSetting(
                      "showEditorPreview",
                      !routeVisualizationSettings.showEditorPreview
                    )
                  }
                  className={`rounded-2xl px-4 py-3 text-sm font-semibold ${
                    routeVisualizationSettings.showEditorPreview
                      ? "bg-[#3ddc97] text-[#12321f]"
                      : "bg-[#1a203f] text-white"
                  }`}
                >
                  {routeVisualizationSettings.showEditorPreview
                    ? "Preview Rute Aktif"
                    : "Preview Rute Nonaktif"}
                </button>

                <button
                  onClick={() =>
                    updateRouteVisualizationSetting(
                      "showNavMesh",
                      !routeVisualizationSettings.showNavMesh
                    )
                  }
                  className={`rounded-2xl px-4 py-3 text-sm font-semibold ${
                    routeVisualizationSettings.showNavMesh
                      ? "bg-[#5ea0ff] text-[#071733]"
                      : "bg-[#1a203f] text-white"
                  }`}
                >
                  {routeVisualizationSettings.showNavMesh
                    ? "Area Jalan Tampil"
                    : "Area Jalan Sembunyi"}
                </button>
              </div>

              <div className="mt-4 rounded-2xl bg-[#141934] p-4">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold">Preview Lokasi</div>
                  <div className="text-[11px] uppercase tracking-[0.18em] text-[#8fa8d6]">
                    {editorSurfaceModeLabel}
                  </div>
                </div>
                <div className="mt-2 text-xs leading-5 text-[#b9c0eb]">
                  Jika mesh hasil mapping tersedia, studio akan menampilkan
                  warna/material aslinya. Overlay biru-hijau menunjukkan area
                  yang dapat dilalui pengunjung.
                </div>
                <div className="mt-3 rounded-2xl bg-[#0d1126] px-3 py-3 text-xs leading-5 text-[#dfe5ff]">
                  {editorSurfaceSummary}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-[#d7d9f4]">
                  <div className="rounded-xl bg-[#0d1126] px-3 py-3">
                    <div className="uppercase tracking-[0.18em] text-[#8fa8d6]">
                      Kode Lokasi
                    </div>
                    <div className="mt-1 break-all text-[11px] text-white">
                      {mapDetails?.mapCode ?? CODE}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0d1126] px-3 py-3">
                    <div className="uppercase tracking-[0.18em] text-[#8fa8d6]">
                      Nama Lokasi
                    </div>
                    <div className="mt-1 text-white">
                      {mapDetails?.mapName ?? "Belum termuat"}
                    </div>
                  </div>
                </div>
                <button
                  onClick={reloadEditorMapping}
                  className="mt-3 w-full rounded-2xl bg-[#3ddc97] px-4 py-3 text-sm font-semibold text-[#12321f]"
                >
                  {editorMapLoading ? "Memuat Lokasi..." : "Muat Ulang Lokasi"}
                </button>
                {editorSurfaceStatus !== "ready" && (
                  <div className="mt-3 text-xs leading-5 text-[#ffdfad]">
                    Jika viewport terlihat putih, biasanya mesh hasil mapping
                    belum tampil sehingga studio masih menunjukkan area jalan
                    dan jalur preview saja.
                  </div>
                )}
              </div>

              <div className="mt-4 rounded-2xl bg-[#171b38] p-4">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold">Kelola Tujuan</div>
                  <button
                    onClick={addNavigationTarget}
                    className="rounded-xl bg-[#5ea0ff] px-3 py-2 text-xs font-semibold text-[#071733]"
                  >
                    Tambah Tujuan
                  </button>
                </div>
                <div className="mt-2 text-xs leading-5 text-[#b9c0eb]">
                  Buat tujuan baru di dekat point aktif, lalu sesuaikan posisinya
                  langsung di viewport agar sesuai alur pengunjung.
                </div>
                <label className="mt-4 block text-xs uppercase tracking-[0.18em] text-[#8fa8d6]">
                  Nama Tujuan
                </label>
                <input
                  value={selectedTargetLabelDraft}
                  onChange={(event) => setSelectedTargetLabelDraft(event.target.value)}
                  className="mt-2 w-full rounded-2xl border border-[#33406e] bg-[#0e1228] px-4 py-3 text-sm font-semibold text-white outline-none"
                />
                <div className="mt-3 flex gap-3">
                  <button
                    onClick={() => renameSelectedTarget(selectedTargetLabelDraft)}
                    className="flex-1 rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-[#10324c]"
                  >
                    Simpan Nama
                  </button>
                  <button
                    onClick={resetSelectedPointLabel}
                    className="flex-1 rounded-2xl bg-[#0d1126] px-4 py-3 text-sm font-semibold text-[#b9c0eb]"
                  >
                    Reset Nama
                  </button>
                </div>
                <div className="mt-3 rounded-2xl bg-[#0d1126] px-4 py-3 text-xs leading-5 text-[#b9c0eb]">
                  Nama tujuan bisa diatur untuk point bawaan maupun point
                  tambahan. ID aktif: {selectedDestination}
                </div>
              </div>

              <div className="mt-4 rounded-2xl bg-[#171b38] p-4">
                <div className="text-sm font-semibold">Tujuan Aktif</div>
                <div className="mt-1 text-xs text-[#8fa8d6]">
                  {navigationPoints[selectedDestination].label}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <button
                    onClick={() => setIsPlacementMode((current) => !current)}
                    className={`rounded-2xl px-4 py-3 text-sm font-semibold ${
                      isPlacementMode
                        ? "bg-[#ffd54d] text-[#3f3100]"
                        : "bg-[#5ea0ff] text-[#071733]"
                    }`}
                  >
                    {isPlacementMode ? "Batal Pilih Area" : "Klik Area untuk Pindah"}
                  </button>
                  <button
                    onClick={() => persistNavigationLayout(true)}
                    className="rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-[#10324c]"
                  >
                    Simpan Perubahan
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  {(["x", "y", "z"] as const).map((axis) => (
                    <div key={axis} className="rounded-xl bg-[#0e1228] px-2 py-3">
                      <div className="text-[11px] uppercase tracking-[0.18em] text-[#8fa8d6]">
                        {axis}
                      </div>
                      <div className="mt-1 font-mono text-sm">
                        {selectedPointPosition[axis].toFixed(2)}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 text-xs leading-5 text-[#b9c0eb]">
                  {isPlacementMode
                    ? "Mode pilih area aktif. Klik area biru-hijau di viewport untuk memindahkan tujuan terpilih."
                    : "Tujuan bisa dipindah lewat gizmo atau dengan memilih area jalan secara langsung."}
                </div>
                <div className="mt-4 rounded-2xl bg-[#0d1126] p-4">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold">Posisi Nama Label</div>
                    <button
                      onClick={resetSelectedPointLabelOffset}
                      className="rounded-xl bg-[#1b2146] px-3 py-2 text-xs font-semibold text-[#d5dbff]"
                    >
                      Reset Posisi
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {(["x", "y", "z"] as const).map((axis) => (
                      <div key={axis} className="rounded-xl bg-[#090d20] px-2 py-3">
                        <div className="text-[11px] uppercase tracking-[0.18em] text-[#8fa8d6]">
                          {axis}
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            onClick={() => nudgeSelectedPointLabelOffset(axis, -0.05)}
                            className="rounded-lg bg-[#1b2146] px-2 py-1 text-xs font-semibold text-white"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            step="0.05"
                            value={selectedPointLabelOffset[axis].toFixed(2)}
                            onChange={(event) =>
                              updateSelectedPointLabelOffset(
                                axis,
                                Number(event.target.value)
                              )
                            }
                            className="w-full rounded-lg border border-[#33406e] bg-[#121733] px-2 py-1 text-center text-xs font-semibold text-white outline-none"
                          />
                          <button
                            onClick={() => nudgeSelectedPointLabelOffset(axis, 0.05)}
                            className="rounded-lg bg-[#1b2146] px-2 py-1 text-xs font-semibold text-white"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 text-xs leading-5 text-[#8fa8d6]">
                    Atur posisi label relatif terhadap marker di scene 3D agar
                    nama tujuan tetap terbaca dan tidak bertabrakan dengan mesh.
                  </div>
                </div>
                <div className="mt-2 text-xs leading-5 text-[#8fa8d6]">
                  {lastSavedAt
                    ? `Posisi terakhir tersimpan pada ${lastSavedAt}.`
                    : "Perubahan posisi akan tersimpan otomatis saat ada update."}
                </div>
              </div>

              <div className="mt-4 rounded-2xl bg-[#12162d] p-4">
                <div className="text-sm font-semibold">Pengaturan Tampilan Rute</div>
                <div className="mt-3 flex flex-col gap-3 text-xs text-[#d7d9f4]">
                  <label>
                    <div className="mb-1 flex items-center justify-between">
                      <span>NavMesh Opacity</span>
                      <span>{routeVisualizationSettings.navMeshOpacity.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.05"
                      max="0.9"
                      step="0.01"
                      value={routeVisualizationSettings.navMeshOpacity}
                      onChange={(event) =>
                        updateRouteVisualizationSetting(
                          "navMeshOpacity",
                          Number(event.target.value)
                        )
                      }
                      className="w-full"
                    />
                  </label>

                  <label>
                    <div className="mb-1 flex items-center justify-between">
                      <span>Offset path dari lantai</span>
                      <span>{routeVisualizationSettings.dropY.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="0.15"
                      step="0.01"
                      value={routeVisualizationSettings.dropY}
                      onChange={(event) =>
                        updateRouteVisualizationSetting(
                          "dropY",
                          Number(event.target.value)
                        )
                      }
                      className="w-full"
                    />
                  </label>

                  <label>
                    <div className="mb-1 flex items-center justify-between">
                      <span>Tube Radius</span>
                      <span>{routeVisualizationSettings.tubeRadius.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.02"
                      max="0.2"
                      step="0.01"
                      value={routeVisualizationSettings.tubeRadius}
                      onChange={(event) =>
                        updateRouteVisualizationSetting(
                          "tubeRadius",
                          Number(event.target.value)
                        )
                      }
                      className="w-full"
                    />
                  </label>

                  <label>
                    <div className="mb-1 flex items-center justify-between">
                      <span>Chevron Gap</span>
                      <span>{routeVisualizationSettings.breadcrumbStep.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="1"
                      step="0.02"
                      value={routeVisualizationSettings.breadcrumbStep}
                      onChange={(event) =>
                        updateRouteVisualizationSetting(
                          "breadcrumbStep",
                          Number(event.target.value)
                        )
                      }
                      className="w-full"
                    />
                  </label>

                  <label>
                    <div className="mb-1 flex items-center justify-between">
                      <span>Reroute Threshold</span>
                      <span>
                        {routeVisualizationSettings.rerouteThreshold.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="2"
                      step="0.05"
                      value={routeVisualizationSettings.rerouteThreshold}
                      onChange={(event) =>
                        updateRouteVisualizationSetting(
                          "rerouteThreshold",
                          Number(event.target.value)
                        )
                      }
                      className="w-full"
                    />
                  </label>

                  <label>
                    <div className="mb-1 flex items-center justify-between">
                      <span>Redraw Threshold</span>
                      <span>
                        {routeVisualizationSettings.redrawThreshold.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.05"
                      max="1"
                      step="0.05"
                      value={routeVisualizationSettings.redrawThreshold}
                      onChange={(event) =>
                        updateRouteVisualizationSetting(
                          "redrawThreshold",
                          Number(event.target.value)
                        )
                      }
                      className="w-full"
                    />
                  </label>
                </div>
              </div>

              <div className="mt-4 flex gap-3">
                <button
                  onClick={resetSelectedNavigationPoint}
                  className="flex-1 rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-[#10324c]"
                >
                  {isSelectedPointCustom ? "Hapus Point" : "Reset Point"}
                </button>
                <button
                  onClick={copyNavigationShareLink}
                  className="flex-1 rounded-2xl bg-[#3ddc97] px-4 py-3 text-sm font-semibold text-[#12321f]"
                >
                  Bagikan ke Mobile
                </button>
              </div>

              <div className="mt-4 rounded-2xl bg-[#12162d] px-4 py-3 text-xs leading-5 text-[#a8b0d8]">
                Buka link ini di perangkat mobile agar hasil pengaturan tujuan
                dari desktop langsung terbawa ke pengalaman navigasi pengunjung.
              </div>

              <div className="mt-auto rounded-2xl border border-dashed border-[#3a4779] px-4 py-3 text-xs leading-5 text-[#b7bde2]">
                {navmeshReady
                  ? "Preview 3D siap. Area biru-hijau menandakan area jalan yang bisa dilewati dan dipilih."
                  : "Menyiapkan area jalan dan viewport studio..."}
              </div>
            </div>
          )}

          <div
            id="ARButton_Container"
            className={`${
              isNavigationMode && !activeCaptureBtn
                ? "arBtnContShow"
                : "arBtnContHide"
            }`}
          >
            {!accessToken && (
              <div className="pointer-events-none absolute top-6 left-1/2 -translate-x-1/2 rounded-full border border-white/55 bg-white/80 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#10324c] shadow-lg backdrop-blur-xl">
                Menyiapkan navigasi AR...
              </div>
            )}
          </div>

          {activeCaptureBtn && localizing && (
            <div className="absolute w-full h-screen flex justify-center items-center bg-[#00000099]">
              <div className="flex flex-col items-center justify-center gap-y-4">
                <video
                  id="localizing-gif"
                  playsInline
                  muted
                  autoPlay
                  loop
                  className="w-24"
                >
                  <source
                    id="video-source"
                    src="/video/findaplane.webm"
                    type="video/webm"
                  />
                </video>
                <h1 className="text-white text-sm w-36 text-center">
                  Arahkan perangkat ke depan dan gerakkan perlahan
                </h1>

                <h1 className="mt-4 text-white text-sm w-36 text-center">
                  Sedang mencari posisi...
                </h1>
              </div>
            </div>
          )}

          {activeCaptureBtn && !localizing ? (
            <>
              <div
                onClick={exitARMode}
                className="rounded-xl flex justify-center items-center bg-[#10324c] text-white top-14 right-5 text-xl fixed p-3 z-[99999999] shadow-lg"
              >
                <img src={CancelIco} alt="X" />
              </div>

              <button
                onClick={captureCameraFeed}
                className="rounded-full border-2 border-[#10324c] bg-white fixed bottom-5 right-6 z-[99999999] shadow-lg"
              >
                <img src={CameraIcon} alt="Capture Icon" />
              </button>

              <div className="fixed top-14 left-5 right-20 z-[99999999] rounded-2xl border border-white/15 bg-[#10324ce6] px-4 py-3 text-white shadow-xl backdrop-blur-sm">
                <div className="text-xs uppercase tracking-[0.2em] text-[#b8dee6]">
                  {NAVIGATION_BRAND.navigationTitle}
                </div>
                <div className="mt-1 text-lg font-semibold">
                  {hasLocalizedPose ? destinationInfo.label : "Siapkan posisi awal"}
                </div>
                <div className="text-sm leading-6 text-[#ebf7f8]">
                  {hasLocalizedPose
                    ? destinationInfo.hint
                    : "Arahkan perangkat ke area sekitar, lalu tekan tombol kamera untuk menemukan posisi awal sebelum mulai navigasi."}
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-[#d4eef1]">
                  <span>Rute</span>
                  <span>{hasLocalizedPose ? routeDistanceLabel : "--"}</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-[#d4eef1]">
                  <span>Status</span>
                  <span>
                    {!navmeshReady
                      ? "Menyiapkan area jalan"
                      : hasLocalizedPose
                      ? isNavigating
                        ? "Aktif"
                        : "Siap"
                      : "Siap scan"}
                  </span>
                </div>
              </div>

              <button
                onClick={
                  hasLocalizedPose
                    ? isNavigating
                      ? stopNavigation
                      : () => startNavigation(true)
                    : undefined
                }
                disabled={!hasLocalizedPose || !navmeshReady}
                className={`rounded-xl fixed bottom-24 right-6 px-4 py-2 z-[99999999] shadow-lg font-bold ${
                  !hasLocalizedPose || !navmeshReady
                    ? "bg-white/60 text-[#577286]"
                    : "bg-[#f5b546] text-[#183047]"
                }`}
              >
                {isNavigating ? "Hentikan Rute" : "Mulai Navigasi"}
              </button>

              <div className="fixed bottom-40 right-6 z-[99999999] w-44">
                <div className="mb-2 rounded-full bg-[#0f2439db] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#b8dee6]">
                  Pilih tujuan
                </div>
                <select
                  value={selectedDestination}
                  onChange={(event) =>
                    setSelectedDestination(
                      event.target.value as NavigationPointKey
                    )
                  }
                  className="w-full rounded-xl border border-[#10324c] bg-white px-3 py-2 text-sm font-semibold text-[#10324c] shadow-lg outline-none"
                >
                  {navigationPointKeys.map((key) => (
                    <option key={key} value={key}>
                      {navigationPoints[key].label}
                    </option>
                  ))}
                </select>
              </div>

              {!navmeshReady && (
                <div className="fixed bottom-24 left-5 rounded-xl bg-[#f5b546] px-4 py-2 text-[#10253c] z-[99999999] shadow-lg">
                  Menyiapkan area jalan...
                </div>
              )}

              <div className="fixed bottom-5 left-5 rounded-full border border-white/20 bg-[#0b1f31d9] px-4 py-3 backdrop-blur-md">
                <BrandMark
                  compact
                  initials={NAVIGATION_BRAND.logoInitials}
                  logoAlt={NAVIGATION_BRAND.logoAlt}
                  logoSrc={NAVIGATION_BRAND.logoSrc}
                  subtitle={NAVIGATION_BRAND.platformLabel}
                  title={NAVIGATION_BRAND.navigationTitle}
                />
              </div>
            </>
          ) : (
            ""
          )}

          {toastMessage && (
            <div className="w-full h-screen absolute left-0 top-0 text-[#ffffff] flex justify-center items-end pointer-events-none">
              <div className="mb-40 rounded-xl bg-[#10324c] px-4 py-3 font-medium shadow-lg">
                {toastMessage}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default App;
