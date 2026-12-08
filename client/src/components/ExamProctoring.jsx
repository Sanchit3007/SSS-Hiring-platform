import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import axiosClient from '../api/axiosClient';
import { useExamDevices } from './ExamDeviceSetup';

const cameraMessages = {
  idle: 'Camera off',
  requesting: 'Waiting for camera permission…',
  active: 'Camera on',
  interrupted: 'Camera interrupted',
  unavailable: 'Camera unavailable',
};

const warningMessages = {
  'fullscreen-exited': 'You exited fullscreen. Return to fullscreen to continue.',
  'tab-hidden': 'You left the exam tab. Keep the exam tab visible.',
  'window-blurred': 'The exam window lost focus. Return to the exam to continue.',
};

const focusEventSettleMs = 120;
const focusCheckMs = 250;
const permissionPromptGrace = 300;

export function useExamProctoring(attemptId, ready, submitInProgress, getAnswers, onAutomaticSubmission) {
  const { admittedAttemptId, camera, stream, requestCamera, requestFullscreen, cameraIsReady } = useExamDevices();
  const [enabled, setEnabled] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenUnavailable, setFullscreenUnavailable] = useState(false);
  const [detectionUnavailable, setDetectionUnavailable] = useState(false);
  const [deliveryFailed, setDeliveryFailed] = useState(false);
  const [warnings, setWarnings] = useState({ warningCount: 0, warningLimit: 3 });
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewId = useId();
  const mounted = useRef(false);
  const videoRef = useRef(null);
  const lastReported = useRef(new Map());
  const pendingEvents = useRef(new Set());
  const activeDeviceRequests = useRef(0);
  const suppressWarningsUntil = useRef(0);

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

  const requestExamDevice = async (action) => {
    activeDeviceRequests.current++;
    try {
      return await action();
    } finally {
      activeDeviceRequests.current--;
      suppressWarningsUntil.current = performance.now() + permissionPromptGrace;
    }
  };

  const enterFullscreen = async () => {
    const entered = await requestExamDevice(requestFullscreen);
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
    let lastFocus = !document.hidden && document.hasFocus();
    let awayReported = false;
    let blurTimer;
    setFullscreen(wasFullscreen);

    const suppressWarning = () => activeDeviceRequests.current > 0 || performance.now() < suppressWarningsUntil.current;
    const reportAway = (type) => {
      if (awayReported || suppressWarning()) return;
      awayReported = true;
      report(type);
    };
    const clearBlur = () => {
      clearTimeout(blurTimer);
      blurTimer = undefined;
    };
    const reportPendingBlur = () => {
      if (blurTimer === undefined) return;
      clearBlur();
      reportAway(document.hidden ? 'tab-hidden' : 'window-blurred');
    };
    const resume = () => {
      if (document.hidden) return;
      lastFocus = true;
      reportPendingBlur();
      awayReported = false;
    };
    const onWindowBlur = () => {
      lastFocus = false;
      if (suppressWarning()) awayReported = true;
      if (awayReported || blurTimer !== undefined) return;
      // Give a tab visibility event time to identify the same switch.
      blurTimer = setTimeout(reportPendingBlur, focusEventSettleMs);
    };
    const onFullscreenChange = () => {
      const nextFullscreen = Boolean(document.fullscreenElement);
      if (wasFullscreen && !nextFullscreen && !suppressWarning()) {
        if (document.hidden || !document.hasFocus()) reportAway(document.hidden ? 'tab-hidden' : 'fullscreen-exited');
        else report('fullscreen-exited');
      }
      wasFullscreen = nextFullscreen;
      setFullscreen(nextFullscreen);
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        lastFocus = false;
        clearBlur();
        if (suppressWarning()) awayReported = true;
        reportAway('tab-hidden');
      } else if (document.hasFocus()) {
        resume();
      }
    };
    const checkFocus = () => {
      const focused = !document.hidden && document.hasFocus();
      if (suppressWarning()) {
        clearBlur();
        lastFocus = focused;
        if (!focused) awayReported = true;
      } else if (document.hidden) {
        onVisibilityChange();
      } else if (blurTimer === undefined && focused !== lastFocus) {
        if (focused) resume();
        else onWindowBlur();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', resume);
    const focusTimer = setInterval(checkFocus, focusCheckMs);
    return () => {
      clearInterval(focusTimer);
      clearBlur();
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', resume);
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

  return { enabled, fullscreen, fullscreenUnavailable, camera, detectionUnavailable, deliveryFailed, warnings, syncWarnings, videoRef, previewId, previewOpen, setPreviewOpen, enterFullscreen, connectCamera: () => requestExamDevice(requestCamera), waitForEvents };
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

export function ExamProctoringControls({ proctoring }) {
  const { fullscreen, fullscreenUnavailable, camera, previewId, previewOpen, setPreviewOpen, enterFullscreen, connectCamera } = proctoring;
  const reconnect = camera === 'unavailable' || camera === 'interrupted';

  return (
    <div className="exam-proctoring-controls d-flex flex-wrap align-items-center gap-2">
      <span className={`small d-inline-flex align-items-center gap-1 ${reconnect ? 'text-warning-emphasis' : 'text-muted'}`} role="status">
        <Video size={16} aria-hidden="true" /> {cameraMessages[camera]}
      </span>
      {camera === 'active' && (
        <button type="button" className="btn btn-sm btn-outline-secondary" aria-controls={previewId} aria-expanded={previewOpen}
          onClick={() => setPreviewOpen(!previewOpen)}>
          {previewOpen ? 'Hide preview' : 'Preview'}
        </button>
      )}
      {reconnect && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => connectCamera()}>Reconnect camera</button>}
      {!fullscreen && (
        <button type="button" className="btn btn-sm btn-outline-primary" onClick={enterFullscreen}
          title={fullscreenUnavailable ? 'Fullscreen was unavailable. Try again.' : undefined}>
          Enter fullscreen
        </button>
      )}
    </div>
  );
}

export function ExamProctoringNotices({ proctoring }) {
  const { detectionUnavailable, deliveryFailed, fullscreenUnavailable, fullscreen } = proctoring;
  if (!detectionUnavailable && !deliveryFailed && (!fullscreenUnavailable || fullscreen)) return null;

  return (
    <div className="text-warning-emphasis small mt-2" role="status">
      {detectionUnavailable && <div>Camera movement detection is unavailable.</div>}
      {deliveryFailed && <div>Some proctoring events could not be saved.</div>}
      {fullscreenUnavailable && !fullscreen && <div>Fullscreen was unavailable. Try entering fullscreen again.</div>}
    </div>
  );
}

export function ExamCameraPreview({ proctoring }) {
  const { camera, previewId, previewOpen, videoRef } = proctoring;
  const visible = previewOpen && camera === 'active';
  const panelRef = useRef(null);

  useEffect(() => {
    if (visible) panelRef.current?.scrollIntoView({ block: 'nearest' });
  }, [visible]);

  return (
    <section ref={panelRef} id={previewId} className={`exam-camera-panel ${visible ? 'card custom-card p-3' : 'exam-camera-panel-collapsed'}`}
      aria-label="Camera preview" aria-hidden={!visible}>
      <h6 className="small fw-semibold mb-2">Camera preview</h6>
      <video ref={videoRef} autoPlay muted playsInline className="exam-camera-video" aria-label="Your camera preview" />
    </section>
  );
}
