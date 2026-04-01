import * as THREE from "three";

export interface CameraIntrinsics {
  fx: number;
  fy: number;
  px: number;
  py: number;
  width: number;
  height: number;
}

interface CameraImageData {
  imgBlob: Blob;
  width: number;
  height: number;
}

function compressToJpeg(
  buffer: ArrayBuffer,
  width: number,
  height: number,
  quality = 0.8
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  canvas.width = width;
  canvas.height = height;

  const imageData = new ImageData(new Uint8ClampedArray(buffer), width, height);
  context?.putImageData(imageData, 0, 0);

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        resolve(blob!);
      },
      "image/jpeg",
      quality
    );
  });
}

export function getCameraIntrinsics(
  projectionMatrix: Float32Array,
  viewport: XRViewport
): CameraIntrinsics {
  const projection = projectionMatrix;
  const px = ((1 - projection[8]) * viewport.width) / 2 + viewport.x;
  const py = ((1 - projection[9]) * viewport.height) / 2 + viewport.y;
  const fx = (viewport.width / 2) * projection[0];
  const fy = (viewport.height / 2) * projection[5];
  const { width, height } = viewport;

  return {
    fx,
    fy,
    px,
    py,
    width,
    height,
  };
}

export async function getCameraTextureAsImage(
  renderer: THREE.WebGLRenderer,
  webGLTexture: WebGLTexture,
  width: number,
  height: number
): Promise<CameraImageData | null> {
  const context = renderer.getContext();
  if (!context) {
    return null;
  }

  const framebuffer = context.createFramebuffer();
  context.bindFramebuffer(context.FRAMEBUFFER, framebuffer);
  context.framebufferTexture2D(
    context.FRAMEBUFFER,
    context.COLOR_ATTACHMENT0,
    context.TEXTURE_2D,
    webGLTexture,
    0
  );

  const pixelBuffer = new Uint8Array(width * height * 4);
  context.readPixels(
    0,
    0,
    width,
    height,
    context.RGBA,
    context.UNSIGNED_BYTE,
    pixelBuffer
  );
  context.bindFramebuffer(context.FRAMEBUFFER, null);

  const flippedPixels = new Uint8ClampedArray(pixelBuffer.length);
  for (let row = 0; row < height; row += 1) {
    const sourceStart = row * width * 4;
    const destinationStart = (height - row - 1) * width * 4;
    flippedPixels.set(
      pixelBuffer.subarray(sourceStart, sourceStart + width * 4),
      destinationStart
    );
  }

  const imgBlob = await compressToJpeg(flippedPixels.buffer, width, height, 0.7);
  if (!imgBlob.size) {
    return null;
  }

  return {
    imgBlob,
    width,
    height,
  };
}
