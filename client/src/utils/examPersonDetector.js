import { ObjectDetector } from '@mediapipe/tasks-vision';
import { getExamVisionFiles } from './examFaceDetector';
import modelAssetPath from './efficientdet_lite0.tflite?url';

export async function createExamPersonDetector() {
  return ObjectDetector.createFromOptions(await getExamVisionFiles(), {
    baseOptions: { modelAssetPath },
    runningMode: 'VIDEO',
    categoryAllowlist: ['person'],
    scoreThreshold: 0.55,
  });
}

export function monitorExamPeople(video, detector, report) {
  let previousFrameTime;
  let consecutive = 0;

  const timer = setInterval(() => {
    if (document.hidden || video.readyState < 2 || !video.videoWidth) {
      consecutive = 0;
      return;
    }
    if (video.currentTime === previousFrameTime) return;
    previousFrameTime = video.currentTime;

    try {
      const { detections } = detector.detectForVideo(video, performance.now());
      consecutive = detections.length >= 2 ? consecutive + 1 : 0;
      if (consecutive === 3) report('second-person-detected');
    } catch {
      clearInterval(timer);
      report('person-detection-unavailable');
    }
  }, 1000);

  return () => clearInterval(timer);
}
