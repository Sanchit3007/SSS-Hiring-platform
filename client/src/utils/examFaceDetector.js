import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';
import simdLoader from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import simdBinary from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import scalarLoader from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url';
import scalarBinary from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url';
import modelAssetPath from './blaze_face_short_range.tflite?url';

export async function getExamVisionFiles() {
  const simd = await FilesetResolver.isSimdSupported();
  return {
    wasmLoaderPath: simd ? simdLoader : scalarLoader,
    wasmBinaryPath: simd ? simdBinary : scalarBinary,
  };
}

export async function createExamFaceDetector() {
  return FaceDetector.createFromOptions(await getExamVisionFiles(), {
    baseOptions: { modelAssetPath },
    runningMode: 'VIDEO',
    minDetectionConfidence: 0.6,
  });
}

export function monitorExamFaces(video, detector, report) {
  let previousCenter;
  let previousFrameTime;
  let previousCondition;
  let consecutive = 0;

  const timer = setInterval(() => {
    if (document.hidden || video.readyState < 2 || !video.videoWidth) {
      previousCenter = undefined;
      previousCondition = undefined;
      consecutive = 0;
      return;
    }
    if (video.currentTime === previousFrameTime) return;
    previousFrameTime = video.currentTime;

    try {
      const { detections } = detector.detectForVideo(video, performance.now());
      const condition = detections.length === 0 ? 'face-not-detected' :
        detections.length > 1 ? 'multiple-faces' : null;
      consecutive = condition === previousCondition ? consecutive + 1 : 1;
      previousCondition = condition;
      if (condition && consecutive === 3) report(condition);

      const box = detections.length === 1 ? detections[0].boundingBox : undefined;
      const center = box && {
        x: (box.originX + box.width / 2) / video.videoWidth,
        y: (box.originY + box.height / 2) / video.videoHeight,
      };
      if (previousCenter && center && Math.hypot(center.x - previousCenter.x, center.y - previousCenter.y) >= 0.25) {
        report('face-movement');
      }
      previousCenter = center;
    } catch {
      clearInterval(timer);
      report('face-detection-unavailable');
    }
  }, 1000);

  return () => clearInterval(timer);
}
