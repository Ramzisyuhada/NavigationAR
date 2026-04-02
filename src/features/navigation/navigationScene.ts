import * as THREE from "three";
import type { NavigationPointLabelConfigMap } from "./navigationLayout";
import { DEFAULT_POINT_LABEL_OFFSET } from "./navigationLayout";
import type {
  NavigationPointDefinitionMap,
  NavigationPointKey,
} from "./navigationPoints";

export function disposeMaterial(
  material: THREE.Material | THREE.Material[] | undefined
) {
  if (!material) return;

  const materials = Array.isArray(material) ? material : [material];

  materials.forEach((entry) => {
    const mappedMaterial = entry as THREE.Material & {
      alphaMap?: THREE.Texture | null;
      emissiveMap?: THREE.Texture | null;
      map?: THREE.Texture | null;
    };

    mappedMaterial.map?.dispose();
    mappedMaterial.alphaMap?.dispose();
    mappedMaterial.emissiveMap?.dispose();
    entry.dispose();
  });
}

export function disposeObject3D(object: THREE.Object3D) {
  object.traverse((child) => {
    const renderable = child as THREE.Mesh;

    if (renderable.geometry) {
      renderable.geometry.dispose();
    }

    disposeMaterial(
      renderable.material as THREE.Material | THREE.Material[] | undefined
    );
  });
}

function drawRoundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + radius);
  context.lineTo(x + width, y + height - radius);
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context.lineTo(x + radius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - radius);
  context.lineTo(x, y + radius);
  context.quadraticCurveTo(x, y, x + radius, y);
  context.closePath();
}

export function createSceneLabelSprite({
  accentColor,
  subtitle,
  title,
  worldScale = 0.82,
}: {
  accentColor: string;
  subtitle?: string;
  title: string;
  worldScale?: number;
}) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (!context) {
    return null;
  }

  const safeSubtitle = subtitle?.trim();
  const titleFont = "700 38px 'Plus Jakarta Sans', sans-serif";
  const subtitleFont = "500 18px 'Plus Jakarta Sans', sans-serif";

  context.font = titleFont;
  const titleWidth = context.measureText(title).width;
  context.font = subtitleFont;
  const subtitleWidth = safeSubtitle ? context.measureText(safeSubtitle).width : 0;

  const width = Math.min(
    520,
    Math.max(240, Math.ceil(Math.max(titleWidth, subtitleWidth) + 96))
  );
  const height = safeSubtitle ? 132 : 104;

  canvas.width = width * 2;
  canvas.height = height * 2;
  context.scale(2, 2);

  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "rgba(5, 16, 34, 0.94)");
  gradient.addColorStop(1, "rgba(8, 28, 42, 0.88)");

  drawRoundedRect(context, 0, 0, width, height, 28);
  context.fillStyle = gradient;
  context.fill();

  context.lineWidth = 2;
  context.strokeStyle = "rgba(113, 247, 255, 0.32)";
  context.stroke();

  context.fillStyle = accentColor;
  drawRoundedRect(context, 18, 18, 10, height - 36, 6);
  context.fill();

  context.font = titleFont;
  context.fillStyle = "#F4FEFF";
  context.textBaseline = "top";
  context.fillText(title, 46, safeSubtitle ? 24 : 33);

  if (safeSubtitle) {
    context.font = subtitleFont;
    context.fillStyle = "rgba(218, 244, 255, 0.84)";
    context.fillText(safeSubtitle, 46, 72);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.set((width / 256) * worldScale, (height / 256) * worldScale, 1);
  sprite.renderOrder = 1200;
  return sprite;
}

function distanceToSegment(
  point: THREE.Vector3,
  start: THREE.Vector3,
  end: THREE.Vector3
) {
  const segment = end.clone().sub(start);
  const segmentLengthSq = segment.lengthSq();

  if (segmentLengthSq <= 1e-6) {
    return point.distanceTo(start);
  }

  const projection = point.clone().sub(start).dot(segment) / segmentLengthSq;
  const clampedProjection = THREE.MathUtils.clamp(projection, 0, 1);
  const closestPoint = start.clone().add(segment.multiplyScalar(clampedProjection));
  return point.distanceTo(closestPoint);
}

export function simplifyRouteWaypoints(
  points: THREE.Vector3[],
  {
    angleThresholdDeg = 10,
    deviationThreshold = 0.18,
    minSegmentLength = 0.12,
  }: {
    angleThresholdDeg?: number;
    deviationThreshold?: number;
    minSegmentLength?: number;
  } = {}
) {
  if (points.length <= 2) {
    return points.map((point) => point.clone());
  }

  const simplified = [points[0].clone()];
  const angleThresholdRad = THREE.MathUtils.degToRad(angleThresholdDeg);

  for (let i = 1; i < points.length - 1; i += 1) {
    const previous = simplified[simplified.length - 1];
    const current = points[i];
    const next = points[i + 1];

    const incoming = current.clone().sub(previous);
    const outgoing = next.clone().sub(current);
    const incomingLength = incoming.length();
    const outgoingLength = outgoing.length();

    if (incomingLength < minSegmentLength || outgoingLength < minSegmentLength) {
      continue;
    }

    const angle = incoming.normalize().angleTo(outgoing.normalize());
    const deviation = distanceToSegment(current, previous, next);

    if (angle <= angleThresholdRad && deviation <= deviationThreshold) {
      continue;
    }

    simplified.push(current.clone());
  }

  simplified.push(points[points.length - 1].clone());
  return simplified;
}

export function createNavigationPointObjects(
  navigationPoints: NavigationPointDefinitionMap,
  labelConfigs: NavigationPointLabelConfigMap
) {
  const contentSpace = new THREE.Group();
  contentSpace.name = "navigation-content-space";

  const pointMap = {} as Record<NavigationPointKey, THREE.Object3D>;

  Object.keys(navigationPoints).forEach((key) => {
    const { color, hint, label, position } = navigationPoints[key];
    const { x, y, z } = position;
    const pointObject = new THREE.Group();
    pointObject.name = `navigation-point-${key}`;
    pointObject.position.set(x, y, z);

    const pointColor = new THREE.Color(color);
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 18, 18),
      new THREE.MeshStandardMaterial({
        color: pointColor,
        emissive: pointColor,
        emissiveIntensity: 0.6,
        transparent: true,
        opacity: 0.95,
      })
    );
    sphere.position.y = 0.1;

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.018, 8, 28),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: pointColor,
        emissiveIntensity: 1,
        transparent: true,
        opacity: 0.9,
      })
    );
    ring.position.y = 0.02;
    ring.rotation.x = Math.PI / 2;

    const labelSprite = createSceneLabelSprite({
      accentColor: color,
      subtitle: hint,
      title: label,
      worldScale: 0.86,
    });
    if (labelSprite) {
      const labelOffset =
        labelConfigs[key]?.labelOffset ?? DEFAULT_POINT_LABEL_OFFSET;
      labelSprite.position.set(labelOffset.x, labelOffset.y, labelOffset.z);
      pointObject.add(labelSprite);
    }

    pointObject.add(sphere);
    pointObject.add(ring);
    pointObject.visible = false;
    pointObject.userData = { key, labelSprite, ring, sphere };
    contentSpace.add(pointObject);
    pointMap[key] = pointObject;
  });

  return { contentSpace, pointMap };
}
