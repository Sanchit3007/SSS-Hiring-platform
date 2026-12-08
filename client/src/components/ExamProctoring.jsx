import React, { useCallback, useEffect, useRef, useState } from 'react';
import axiosClient from '../api/axiosClient';
import { useExamDevices } from './ExamDeviceSetup';

const cameraMessages = {
  idle: 'Camera off',
  requesting: 'Waiting for camera permission…',
  active: 'Camera on',
  interrupted: 'Camera interrupted. Reconnect it to continue monitoring.',
  unavailable: 'Camera unavailable. Check your browser permissions and reconnect.',
};

const warningMessages = {
  'fullscreen-exited': 'You exited fullscreen. Return to fullscreen to continue.',
  'tab-hidden': 'You left the exam tab. Keep the exam tab visible.',
};

export function useExamProctoring(attemptId, ready, submitInProgress, getAnswers, onAutomaticSubmission) {
  const { admittedAttemptId, camera, stream, requestCamera, requestFullscreen, cameraIsReady } = useExamDevices();
  const [enabled, setEnabled] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenUnavailable, setFullscreenUnavailable] = useState(false);
  const [detectionUnavailable, setDetectionUnavailable] = useState(false);
  const [deliveryFailed, setDeliveryFailed] = useState(false);
  const [warnings, setWarnings] = useState({ warningCount: 0, warningLimit: 3 });
  const mounted = useRef(false);
  const videoRef = useRef(null);
  const lastReported = useRef(new Map());
  const pendingEvents = useRef(new Set());

  const syncWarnings = useCallback((serverWarnings) => {
    if (!serverWarnings) return;
    setWarnings((current) => serverWarnings.warningCount >= current.warningCount ? serverWarnings : current);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const report = useCallback((type) => {
    if (!mounted.current || submitInProgress.current) return;
    const now = performance.now();
    const cooldown = type === 'face-movement' ? 15_000 : 1000;
    if (now - (lastReported.current.get(type) ?? -Infinity) < cooldown) return;
    lastReported.current.set(type, now);

    const event = { id: crypto.randomUUID(), type, ...(warningMessages[type] && { answers: getAnswers() }) };
    const send = () => axiosClient.post(`/exams/attempt/${attemptId}/proctoring-events`, event, { timeout: 2000 });
    const pending = send().catch((error) => {
      if (!error.response || error.response.status === 409 || error.response.status >= 500) return send();
      throw error;
    }).then(({ data }) => {
      if (!mounted.current) return;
      syncWarnings(data?.proctoring);
      if (data?.submissionReason === 'proctoring-warning-limit') onAutomaticSubmission();
    }).catch((error) => {
      if (mounted.current && error.response?.status !== 404) setDeliveryFailed(true);
    }).finally(() => pendingEvents.current.delete(pending));
    pendingEvents.current.add(pending);
  }, [attemptId, getAnswers, onAutomaticSubmission, submitInProgress, syncWarnings]);

  const waitForEvents = useCallback(() => Promise.all(pendingEvents.current), []);

  const enterFullscreen = async () => {
    const entered = await requestFullscreen();
    if (!mounted.current) return;
    setFullscreenUnavailable(!entered);
    if (!entered) report('fullscreen-unavailable');
  };

  useEffect(() => {
    if (enabled || !ready || admittedAttemptId !== attemptId) return;
    const startMonitoring = () => {
      if (!document.hidden && cameraIsReady() && document.fullscreenElement === document.documentElement) setEnabled(true);
    };
    startMonitoring();
    document.addEventListener('fullscreenchange', startMonitoring);
    document.addEventListener('visibilitychange', startMonitoring);
    return () => {
      document.removeEventListener('fullscreenchange', startMonitoring);
      document.removeEventListener('visibilitychange', startMonitoring);
    };
  }, [admittedAttemptId, attemptId, camera, cameraIsReady, enabled, ready]);

  useEffect(() => {
    if (enabled) report('monitoring-started');
  }, [enabled, report]);

  useEffect(() => {
    if (!enabled) return;
    if (camera === 'active') report('camera-started');
    else if (camera === 'unavailable') report('camera-unavailable');
    else if (camera === 'interrupted') report('camera-interrupted');
  }, [camera, enabled, report]);

  useEffect(() => {
    if (!enabled) return;
    let wasFullscreen = Boolean(document.fullscreenElement);
    setFullscreen(wasFullscreen);
    const onFullscreenChange = () => {
      const nextFullscreen = Boolean(document.fullscreenElement);
      if (wasFullscreen && !nextFullscreen) report('fullscreen-exited');
      wasFullscreen = nextFullscreen;
      setFullscreen(nextFullscreen);
    };
    const onVisibilityChange = () => {
      if (document.hidden) report('tab-hidden');
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, report]);

  useEffect(() => {
    if (!enabled || !stream || !videoRef.current) return;
    const video = videoRef.current;
    let canceled = false;
    video.srcObject = stream;
    video.play().catch(() => {
      if (!canceled) report('camera-interrupted');
    });

    return () => {
      canceled = true;
      video.srcObject = null;
    };
  }, [enabled, stream, report]);

  useEffect(() => {
    if (!enabled || camera !== 'active' || !stream || !videoRef.current) return;
    const video = videoRef.current;
    let canceled = false;
    let detector;
    let stopMonitoring;
    const detectionEvent = (type) => {
      if (canceled) return;
      if (type === 'face-detection-unavailable') setDetectionUnavailable(true);
      report(type);
    };
    const loadDetector = async () => {
      try {
        const { createExamFaceDetector, monitorExamFaces } = await import('../utils/examFaceDetector');
        if (canceled) return;
        detector = await createExamFaceDetector();
        if (canceled) {
          detector.close();
          return;
        }
        setDetectionUnavailable(false);
        stopMonitoring = monitorExamFaces(video, detector, detectionEvent);
      } catch {
        detectionEvent('face-detection-unavailable');
      }
    };
    void loadDetector();
    return () => {
      canceled = true;
      stopMonitoring?.();
      detector?.close();
    };
  }, [camera, enabled, stream, report]);

  return { enabled, fullscreen, fullscreenUnavailable, camera, detectionUnavailable, deliveryFailed, warnings, syncWarnings, videoRef, enterFullscreen, connectCamera: requestCamera, waitForEvents };
}

export function ExamWarnings({ warnings }) {
  const { warningCount, warningLimit, lastWarningType } = warnings;
  return (
    <div className={`small px-3 py-2 rounded mt-2 ${warningCount ? 'bg-warning-subtle text-warning-emphasis' : 'bg-light text-muted'}`} role="status" aria-atomic="true">
      <strong>{warningCount ? `Warning ${warningCount} of ${warningLimit}` : `0 of ${warningLimit} proctoring warnings`}</strong>
      {warningCount > 0 && warningCount < warningLimit && (
        <div>
          {warningMessages[lastWarningType]}{' '}
          {warningCount === warningLimit - 1 ? 'The next warning submits your exam.' : `Warning ${warningLimit} submits your exam.`}
        </div>
      )}
    </div>
  );
}

export default function ExamProctoring({ proctoring }) {
  const { fullscreen, fullscreenUnavailable, camera, detectionUnavailable, deliveryFailed, videoRef, enterFullscreen, connectCamera } = proctoring;

  return (
    <section className="card custom-card p-3 mb-3" aria-labelledby="exam-proctoring-heading">
      <h6 id="exam-proctoring-heading" className="fw-bold mb-2">Exam proctoring</h6>
          <p className="small mb-2" role="status">
            {fullscreen ? 'Fullscreen on' : fullscreenUnavailable ? 'Fullscreen unavailable' : 'Fullscreen off'} · {cameraMessages[camera]}
          </p>
          <div className="d-flex flex-wrap gap-2">
            {!fullscreen && <button type="button" className="btn btn-sm btn-outline-primary" onClick={enterFullscreen}>Enter fullscreen</button>}
            {(camera === 'unavailable' || camera === 'interrupted') && <button type="button" className="btn btn-sm btn-outline-primary" onClick={connectCamera}>Reconnect camera</button>}
          </div>
          <video ref={videoRef} autoPlay muted playsInline className={`rounded-2 mt-2 ${camera === 'active' ? 'd-block' : 'd-none'}`} width="160" aria-label="Your camera preview" />
          {detectionUnavailable && <p className="text-warning-emphasis small mb-0 mt-2" role="status">Camera movement detection is unavailable.</p>}
          {deliveryFailed && <p className="text-warning-emphasis small mb-0 mt-2" role="status">Some proctoring events could not be saved.</p>}
    </section>
  );
}
