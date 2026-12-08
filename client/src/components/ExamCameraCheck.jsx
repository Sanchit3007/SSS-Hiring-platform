import React, { useEffect, useRef, useState } from 'react';

const lightingMessages = {
  checking: 'Checking lighting…',
  dark: 'The image is dark. Add a light in front of you.',
  bright: 'The image is very bright. Move away from direct glare.',
  clear: 'Lighting looks good.',
  unavailable: 'Lighting check unavailable.',
};

const framingMessages = {
  checking: 'Checking framing…',
  missing: 'Move your face into the frame.',
  multiple: 'Keep one face in the frame.',
  small: 'Move a little closer to the camera.',
  offCenter: 'Center your face in the frame.',
  clear: 'Framing looks good.',
  unavailable: 'Center your face using the preview.',
};

function checkExposure(video, canvasContext) {
  const { width, height } = canvasContext.canvas;
  canvasContext.drawImage(video, 0, 0, width, height);
  const { data } = canvasContext.getImageData(0, 0, width, height);
  let brightness = 0;
  for (let pixel = 0; pixel < data.length; pixel += 4) {
    brightness += 0.2126 * data[pixel] + 0.7152 * data[pixel + 1] + 0.0722 * data[pixel + 2];
  }
  const average = brightness / (width * height);
  if (average < 45) return 'dark';
  if (average > 220) return 'bright';
  return 'clear';
}

function checkFraming(video, detector) {
  const { detections } = detector.detectForVideo(video, performance.now());
  if (detections.length !== 1) return detections.length ? 'multiple' : 'missing';
  const box = detections[0].boundingBox;
  if (!box) return 'missing';
  const widthRatio = box.width / video.videoWidth;
  const centerX = (box.originX + box.width / 2) / video.videoWidth;
  const centerY = (box.originY + box.height / 2) / video.videoHeight;
  if (widthRatio < 0.15) return 'small';
  if (centerX < 0.22 || centerX > 0.78 || centerY < 0.2 || centerY > 0.8) return 'offCenter';
  return 'clear';
}

export default function ExamCameraCheck({ stream }) {
  const videoRef = useRef(null);
  const [lighting, setLighting] = useState('checking');
  const [framing, setFraming] = useState('checking');

  useEffect(() => {
    if (!stream || !videoRef.current) return;
    const video = videoRef.current;
    video.srcObject = stream;
    video.play().catch(() => {});
    setLighting('checking');
    setFraming('checking');

    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 18;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) setLighting('unavailable');

    let detector;
    let closed = false;
    let previousFrame;
    let previousLighting;
    let previousFraming;
    const loadFramingDetector = async () => {
      try {
        const { createExamFaceDetector } = await import('../utils/examFaceDetector');
        if (closed) return;
        const instance = await createExamFaceDetector();
        if (closed) instance.close();
        else detector = instance;
      } catch {
        if (!closed) setFraming('unavailable');
      }
    };
    void loadFramingDetector();

    const timer = setInterval(() => {
      if (document.hidden || video.readyState < 2 || !video.videoWidth || video.currentTime === previousFrame) return;
      previousFrame = video.currentTime;

      if (context) {
        try {
          const current = checkExposure(video, context);
          if (current === previousLighting) setLighting(current);
          previousLighting = current;
        } catch {
          setLighting('unavailable');
        }
      }

      if (detector) {
        try {
          const current = checkFraming(video, detector);
          if (current === previousFraming) setFraming(current);
          previousFraming = current;
        } catch {
          detector.close();
          detector = undefined;
          setFraming('unavailable');
        }
      }
    }, 850);

    return () => {
      closed = true;
      clearInterval(timer);
      detector?.close();
      video.srcObject = null;
    };
  }, [stream]);

  return (
    <>
      <video ref={videoRef} autoPlay muted playsInline className="exam-camera-video" aria-label="Your camera preview" />
      <div className="small mt-2" role="status">
        <div className={framing === 'clear' ? 'text-success-emphasis' : 'text-body-secondary'}>{framingMessages[framing]}</div>
        <div className={lighting === 'dark' || lighting === 'bright' ? 'text-warning-emphasis' : 'text-body-secondary'}>{lightingMessages[lighting]}</div>
      </div>
    </>
  );
}
