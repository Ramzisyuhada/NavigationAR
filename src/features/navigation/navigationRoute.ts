import * as THREE from "three";
import type {
  NavigationPointDefinitionMap,
  NavigationPointKey,
} from "./navigationPoints";
import {
  createSceneLabelSprite,
  simplifyRouteWaypoints,
} from "./navigationScene";

const ROUTE_DROP_Y = 0.035;
const ROUTE_TUBE_RADIUS = 0.05;
const ROUTE_BREADCRUMB_STEP = 0.28;
const DESTINATION_RING_RADIUS = 0.22;
const DESTINATION_MARKER_HEIGHT = 0.9;
const NAVIGATION_REROUTE_THRESHOLD = 0.75;
const ROUTE_REDRAW_THRESHOLD = 0.35;
const FOLLOW_SEGMENT_MIN_LENGTH = 0.04;

export interface RouteVisualizationSettings {
  breadcrumbStep: number;
  dropY: number;
  navMeshOpacity: number;
  redrawThreshold: number;
  rerouteThreshold: number;
  showEditorPreview: boolean;
  showNavMesh: boolean;
  tubeRadius: number;
}

export const DEFAULT_ROUTE_VISUAL_SETTINGS: RouteVisualizationSettings = {
  breadcrumbStep: ROUTE_BREADCRUMB_STEP,
  dropY: ROUTE_DROP_Y,
  navMeshOpacity: 0.42,
  redrawThreshold: ROUTE_REDRAW_THRESHOLD,
  rerouteThreshold: NAVIGATION_REROUTE_THRESHOLD,
  showEditorPreview: true,
  showNavMesh: true,
  tubeRadius: ROUTE_TUBE_RADIUS,
};

function createRouteCurve(points: THREE.Vector3[]) {
  if (points.length === 2) {
    return new THREE.LineCurve3(points[0], points[1]);
  }

  return new THREE.CatmullRomCurve3(points, false, "centripetal", 0.2);
}

function getLateralPoint(
  points: THREE.Vector3[],
  index: number,
  offset: number,
  upVector: THREE.Vector3
) {
  const previous = points[Math.max(index - 1, 0)];
  const next = points[Math.min(index + 1, points.length - 1)];
  const tangent = next.clone().sub(previous).normalize();
  const lateral = new THREE.Vector3().crossVectors(upVector, tangent);

  if (lateral.lengthSq() < 0.0001) {
    lateral.set(1, 0, 0);
  }

  return points[index].clone().add(lateral.normalize().multiplyScalar(offset));
}

function createFollowSegment(radius: number) {
  const group = new THREE.Group();
  const coreGeometry = new THREE.CylinderGeometry(radius, radius, 1, 12, 1, true);
  const glowGeometry = new THREE.CylinderGeometry(
    radius * 1.7,
    radius * 1.7,
    1,
    12,
    1,
    true
  );

  const core = new THREE.Mesh(
    coreGeometry,
    new THREE.MeshStandardMaterial({
      color: 0x9dfff4,
      emissive: 0x58f9ff,
      emissiveIntensity: 0.82,
      transparent: true,
      opacity: 0.9,
      roughness: 0.14,
      metalness: 0.12,
      depthWrite: false,
    })
  );
  core.renderOrder = 1001;
  group.add(core);

  const glow = new THREE.Mesh(
    glowGeometry,
    new THREE.MeshStandardMaterial({
      color: 0xd6ffff,
      emissive: 0x72fbff,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.2,
      roughness: 0.08,
      metalness: 0.08,
      depthWrite: false,
    })
  );
  glow.renderOrder = 1000;
  group.add(glow);

  group.userData.routeAnimation = "pulse";
  group.userData.baseScale = 1;
  return group;
}

export function updateNavigationFollowSegment(
  pathGroup: THREE.Group,
  followPoint: THREE.Vector3
) {
  const followAnchor = pathGroup.userData.followAnchor as THREE.Vector3 | undefined;
  const followSegment = pathGroup.userData.followSegment as THREE.Group | undefined;

  if (!followAnchor || !followSegment) {
    return;
  }

  const direction = followAnchor.clone().sub(followPoint);
  const distance = direction.length();

  if (distance < FOLLOW_SEGMENT_MIN_LENGTH) {
    followSegment.visible = false;
    return;
  }

  const midpoint = followPoint.clone().add(followAnchor).multiplyScalar(0.5);
  followSegment.visible = true;
  followSegment.position.copy(midpoint);
  followSegment.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    direction.normalize()
  );
  followSegment.scale.set(1, distance, 1);
}

export function buildNavigationPathGroup({
  destinationKey,
  followSourcePoint,
  markNavigating = true,
  navigationPoints,
  settings,
  waypoints,
}: {
  destinationKey: NavigationPointKey;
  followSourcePoint?: THREE.Vector3;
  markNavigating?: boolean;
  navigationPoints: NavigationPointDefinitionMap;
  settings: RouteVisualizationSettings;
  waypoints: THREE.Vector3[];
}) {
  const destination = navigationPoints[destinationKey];
  if (!destination || waypoints.length < 2) {
    return null;
  }

  const routeDistance = waypoints.reduce((total, point, index) => {
    if (index === 0) return total;
    return total + point.distanceTo(waypoints[index - 1]);
  }, 0);

  const simplifiedWaypoints = simplifyRouteWaypoints(waypoints, {
    angleThresholdDeg: 10,
    deviationThreshold: settings.tubeRadius * 3.2,
    minSegmentLength: settings.tubeRadius * 1.8,
  });

  const surfaceWaypoints = simplifiedWaypoints.map(
    (point) => new THREE.Vector3(point.x, point.y + settings.dropY, point.z)
  );
  const upVector = new THREE.Vector3(0, 1, 0);
  const pathGroup = new THREE.Group();

  if (markNavigating) {
    const followSegment = createFollowSegment(settings.tubeRadius * 0.34);
    pathGroup.userData.followAnchor = surfaceWaypoints[0].clone();
    pathGroup.userData.followSegment = followSegment;
    pathGroup.add(followSegment);

    if (followSourcePoint) {
      updateNavigationFollowSegment(pathGroup, followSourcePoint);
    } else {
      followSegment.visible = false;
    }
  }

  const routeCurve = createRouteCurve(surfaceWaypoints);
  const coreGeometry = new THREE.TubeGeometry(
    routeCurve,
    96,
    settings.tubeRadius * 0.52,
    10,
    false
  );
  const railOffset = settings.tubeRadius * 1.75;
  const leftRailGeometry = new THREE.TubeGeometry(
    createRouteCurve(
      surfaceWaypoints.map((_, index) =>
        getLateralPoint(surfaceWaypoints, index, railOffset, upVector)
      )
    ),
    96,
    settings.tubeRadius * 0.18,
    8,
    false
  );
  const rightRailGeometry = new THREE.TubeGeometry(
    createRouteCurve(
      surfaceWaypoints.map((_, index) =>
        getLateralPoint(surfaceWaypoints, index, -railOffset, upVector)
      )
    ),
    96,
    settings.tubeRadius * 0.18,
    8,
    false
  );

  const coreBeam = new THREE.Mesh(
    coreGeometry,
    new THREE.MeshStandardMaterial({
      color: 0x72fbff,
      opacity: 0.94,
      transparent: true,
      emissive: 0x3ae4ff,
      emissiveIntensity: 1.05,
      roughness: 0.16,
      metalness: 0.24,
    })
  );
  coreBeam.renderOrder = 999;
  pathGroup.add(coreBeam);

  const glowBeam = new THREE.Mesh(
    coreGeometry.clone(),
    new THREE.MeshStandardMaterial({
      color: 0xb5ffff,
      opacity: 0.26,
      transparent: true,
      emissive: 0x7af7ff,
      emissiveIntensity: 0.72,
      roughness: 0.08,
      metalness: 0.08,
    })
  );
  glowBeam.scale.setScalar(1.18);
  glowBeam.renderOrder = 998;
  pathGroup.add(glowBeam);

  const leftRail = new THREE.Mesh(
    leftRailGeometry,
    new THREE.MeshStandardMaterial({
      color: 0x5de1ff,
      opacity: 0.78,
      transparent: true,
      emissive: 0x47cfff,
      emissiveIntensity: 0.72,
      roughness: 0.18,
      metalness: 0.18,
    })
  );
  leftRail.renderOrder = 997;
  pathGroup.add(leftRail);

  const rightRail = new THREE.Mesh(
    rightRailGeometry,
    new THREE.MeshStandardMaterial({
      color: 0x7affc6,
      opacity: 0.78,
      transparent: true,
      emissive: 0x55ffc7,
      emissiveIntensity: 0.72,
      roughness: 0.18,
      metalness: 0.18,
    })
  );
  rightRail.renderOrder = 997;
  pathGroup.add(rightRail);

  const chevronGeometry = new THREE.ConeGeometry(
    settings.tubeRadius * 0.75,
    settings.tubeRadius * 1.65,
    3
  );

  for (let i = 0; i < surfaceWaypoints.length - 1; i += 1) {
    const start = surfaceWaypoints[i];
    const end = surfaceWaypoints[i + 1];
    const segment = end.clone().sub(start);
    const steps = Math.max(
      2,
      Math.floor(segment.length() / settings.breadcrumbStep)
    );

    for (let step = 1; step < steps; step += 1) {
      const progress = step / steps;
      const chevron = new THREE.Mesh(
        chevronGeometry.clone(),
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0x46efff,
          emissiveIntensity: 1.1,
          roughness: 0.1,
          metalness: 0.1,
        })
      );

      chevron.position.copy(start.clone().lerp(end, progress));
      chevron.position.y += 0.018;
      chevron.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        segment.clone().normalize()
      );
      chevron.rotateX(Math.PI / 2);
      chevron.renderOrder = 1000;
      chevron.userData.routeAnimation = "pulse";
      chevron.userData.baseScale = 1;
      chevron.userData.pulseOffset = i * 0.35 + step * 0.25;
      pathGroup.add(chevron);
    }
  }

  const endPoint = surfaceWaypoints[surfaceWaypoints.length - 1];
  const previousPoint = surfaceWaypoints[surfaceWaypoints.length - 2];
  const direction = new THREE.Vector3()
    .subVectors(endPoint, previousPoint)
    .normalize();

  pathGroup.add(
    new THREE.ArrowHelper(direction, endPoint, 0.7, 0xff74cb, 0.22, 0.2)
  );

  [0, 0.16, 0.32].forEach((lift, ringIndex) => {
    const portalRing = new THREE.Mesh(
      new THREE.TorusGeometry(
        DESTINATION_RING_RADIUS * (1 - ringIndex * 0.12),
        0.022,
        10,
        40
      ),
      new THREE.MeshStandardMaterial({
        color: ringIndex === 0 ? 0xff74cb : 0x72fbff,
        emissive: ringIndex === 0 ? 0xff74cb : 0x72fbff,
        emissiveIntensity: 1.05 - ringIndex * 0.15,
        roughness: 0.1,
        metalness: 0.08,
      })
    );
    portalRing.position.copy(endPoint);
    portalRing.position.y += 0.05 + lift;
    portalRing.rotation.x = Math.PI / 2;
    portalRing.renderOrder = 1002;
    portalRing.userData.routeAnimation = "spin";
    pathGroup.add(portalRing);
  });

  const destinationColor = new THREE.Color(destination.color);
  const markerStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, DESTINATION_MARKER_HEIGHT, 12),
    new THREE.MeshStandardMaterial({
      color: destinationColor,
      emissive: destinationColor,
      emissiveIntensity: 0.85,
      roughness: 0.1,
      metalness: 0.16,
    })
  );
  markerStem.position.copy(endPoint);
  markerStem.position.y += DESTINATION_MARKER_HEIGHT / 2;
  pathGroup.add(markerStem);

  const markerHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 20, 20),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: destinationColor,
      emissiveIntensity: 1.2,
      roughness: 0.06,
      metalness: 0.08,
    })
  );
  markerHead.position.copy(endPoint);
  markerHead.position.y += DESTINATION_MARKER_HEIGHT;
  markerHead.userData.routeAnimation = "bob";
  markerHead.userData.baseY = markerHead.position.y;
  markerHead.userData.bobOffset = 0.6;
  pathGroup.add(markerHead);

  const destinationLabel = createSceneLabelSprite({
    accentColor: destination.color,
    subtitle: markNavigating ? "Target navigasi" : "Preview target",
    title: destination.label,
    worldScale: 0.94,
  });
  if (destinationLabel) {
    destinationLabel.position.copy(endPoint);
    destinationLabel.position.y += DESTINATION_MARKER_HEIGHT + 0.46;
    pathGroup.add(destinationLabel);
  }

  return {
    pathGroup,
    routeDistance,
    simplifiedWaypoints,
  };
}
