import React, { useCallback, useEffect, useRef, useState } from 'react';
import axiosClient from '../api/axiosClient';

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

export function useExamProctoring(attemptId, submitInProgress, getAnswers, onAutomaticSubmission) {
  const [enabled, setEnabled] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenUnavailable, setFullscreenUnavailable] = useState(false);
  const [stream, setStream] = useState(null);
  const [camera, setCamera] = useState('idle');
  const [detectionUnavailable, setDetectionUnavailable] = useState(false);
  const [deliveryFailed, setDeliveryFailed] = useState(false);
  const [warnings, setWarnings] = useState({ warningCount: 0, warningLimit: 3 });
  const mounted = useRef(false);
  const requestedFullscreen = useRef(false);
  const cameraPending = useRef(false);
  const streamRef = useRef(null);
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
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (requestedFullscreen.current && document.fullscreenElement === document.documentElement) {
        document.exitFullscreen().catch(() => {});
      }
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
    if (document.fullscreenElement) return;
    try {
      requestedFullscreen.current = true;
      await document.documentElement.requestFullscreen();
      if (!mounted.current && document.fullscreenElement === document.documentElement) {
        await document.exitFullscreen();
        return;
      }
      if (mounted.current) setFullscreenUnavailable(false);
    } catch {
      if (mounted.current) {
        setFullscreenUnavailable(true);
        report('fullscreen-unavailable');
      }
    }
  };

  const connectCamera = async () => {
    if (cameraPending.current) return;
    cameraPending.current = true;
    setCamera('requesting');
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      if (!mounted.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = media;
      setStream(media);
      setCamera('active');
      report('camera-started');
    } catch {
      if (mounted.current) {
        setCamera('unavailable');
        report('camera-unavailable');
      }
    } finally {
      cameraPending.current = false;
    }
  };

  const start = () => {
    setEnabled(true);
    report('monitoring-started');
    void enterFullscreen();
    void connectCamera();
  };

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
    if (!stream || !videoRef.current) return;
    const video = videoRef.current;
    const track = stream.getVideoTracks()[0];
    let canceled = false;
    let muteTimer;
    const interrupted = () => {
      if (canceled) return;
      setCamera('interrupted');
      report('camera-interrupted');
    };
    const muted = () => {
      clearTimeout(muteTimer);
      muteTimer = setTimeout(interrupted, 2000);
    };
    const resumed = () => {
      clearTimeout(muteTimer);
      setCamera('active');
    };
    track.addEventListener('ended', interrupted);
    track.addEventListener('mute', muted);
    track.addEventListener('unmute', resumed);
    if (track.readyState === 'ended') interrupted();
    else if (track.muted) muted();
    video.srcObject = stream;
    video.play().catch(interrupted);

    return () => {
      canceled = true;
      clearTimeout(muteTimer);
      track.removeEventListener('ended', interrupted);
      track.removeEventListener('mute', muted);
      track.removeEventListener('unmute', resumed);
      video.srcObject = null;
    };
  }, [stream, report]);

  useEffect(() => {
    if (camera !== 'active' || !stream || !videoRef.current) return;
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
  }, [camera, stream, report]);

  return { enabled, fullscreen, fullscreenUnavailable, camera, detectionUnavailable, deliveryFailed, warnings, syncWarnings, videoRef, start, enterFullscreen, connectCamera, waitForEvents };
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
  const { enabled, fullscreen, fullscreenUnavailable, camera, detectionUnavailable, deliveryFailed, videoRef, start, enterFullscreen, connectCamera } = proctoring;

  return (
    <section className="card custom-card p-3 mb-3" aria-labelledby="exam-proctoring-heading">
      <h6 id="exam-proctoring-heading" className="fw-bold mb-2">Exam proctoring</h6>
      {enabled ? (
        <>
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
        </>
      ) : (
        <>
          <p className="small text-muted mb-2">Enable fullscreen and allow camera access. Camera analysis happens on this device. Exam reviewers receive timestamped events.</p>
          <button type="button" className="btn btn-primary-custom align-self-start" onClick={start}>Enable proctoring and open exam</button>
        </>
      )}
    </section>
  );
}
