import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Video } from 'lucide-react';
import axiosClient from '../api/axiosClient';
import { useExamDevices } from './ExamDeviceSetup';
import { hasExtendedDisplay, isExamFullscreen } from '../utils/examFullscreen';

const cameraMessages = {
  idle: 'Camera off',
  requesting: 'Waiting for camera permission…',
  active: 'Camera on',
  interrupted: 'Camera interrupted',
  unavailable: 'Camera unavailable',
};

const warningMessages = {
  'fullscreen-exited': 'The exam is no longer using the full screen. Return to fullscreen to continue.',
  'tab-hidden': 'You left the exam tab. Keep the exam tab visible.',
  'window-blurred': 'The exam window lost focus. Return to the exam to continue.',
};

const focusEventSettleMs = 120;
const focusCheckMs = 100;
const visibleFocusCheckMs = 32;
const permissionPromptGrace = 300;
const speechFrameTimeoutMs = 5000;
const speechRecoveryDelayMs = 750;
const proctoringRequestTimeoutMs = 5000;
const proctoringRetryDelayMs = 500;

export function useExamProctoring(attemptId, ready, submitInProgress, getAnswers, onAutomaticSubmission) {
  const { admittedAttemptId, camera, stream, requestCamera, requestFullscreen, cameraIsReady,
    microphone, microphoneStream, microphoneContext, microphoneIsReady, requestMicrophone } = useExamDevices();
  const [enabled, setEnabled] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [extendedDisplay, setExtendedDisplay] = useState(hasExtendedDisplay);
  const [fullscreenUnavailable, setFullscreenUnavailable] = useState(false);
  const [detectionUnavailable, setDetectionUnavailable] = useState(false);
  const [personDetectionUnavailable, setPersonDetectionUnavailable] = useState(false);
  const [speechDetectionUnavailable, setSpeechDetectionUnavailable] = useState(false);
  const [speechRecovering, setSpeechRecovering] = useState(false);
  const [speechRestart, setSpeechRestart] = useState(0);
  const [deliveryFailed, setDeliveryFailed] = useState(false);
  const [warnings, setWarnings] = useState({ warningCount: 0, warningLimit: 3 });
  const mounted = useRef(false);
  const videoRef = useRef(null);
  const lastReported = useRef(new Map());
  const pendingEvents = useRef(new Set());
  const supportsSpeechMonitoringStatus = useRef(false);
  const speechRecoveryAttempted = useRef(false);
  const activeDeviceRequests = useRef(0);
  const suppressWarningsUntil = useRef(0);

  const syncWarnings = useCallback((serverWarnings) => {
    if (!serverWarnings) return;
    if (serverWarnings.supportsSpeechMonitoringStatus) supportsSpeechMonitoringStatus.current = true;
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
    if (type === 'speech-monitoring-started' && !supportsSpeechMonitoringStatus.current) return;
    const now = performance.now();
    const cooldown = ['face-movement', 'second-person-detected', 'speech-detected'].includes(type) ? 15_000 : 1000;
    if (now - (lastReported.current.get(type) ?? -Infinity) < cooldown) return;
    lastReported.current.set(type, now);

    const event = { id: crypto.randomUUID(), type, ...(warningMessages[type] && { answers: getAnswers() }) };
    const send = () => axiosClient.post(`/exams/attempt/${attemptId}/proctoring-events`, event, { timeout: proctoringRequestTimeoutMs });
    const pending = send().catch(async (error) => {
      const status = error.response?.status;
      if (status && status !== 408 && status !== 409 && status !== 429 && status < 500) throw error;
      await new Promise((resolve) => setTimeout(resolve, proctoringRetryDelayMs));
      return send();
    }).then(({ data }) => {
      if (!mounted.current) return;
      syncWarnings(data?.proctoring);
      if (data?.submissionReason === 'proctoring-warning-limit') onAutomaticSubmission();
    }).catch((error) => {
      const status = error.response?.status;
      if (mounted.current && status !== 404) {
        console.warn('Proctoring event delivery failed', { type, status, code: error.code });
        setDeliveryFailed(true);
      }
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
      const extended = hasExtendedDisplay();
      setExtendedDisplay(extended);
      if (!document.hidden && cameraIsReady() && microphoneIsReady() &&
        !extended && isExamFullscreen()) {
        setFullscreen(true);
        setEnabled(true);
      }
    };
    startMonitoring();
    document.addEventListener('fullscreenchange', startMonitoring);
    document.addEventListener('visibilitychange', startMonitoring);
    window.addEventListener('resize', startMonitoring);
    window.screen.addEventListener?.('change', startMonitoring);
    const displayTimer = setInterval(startMonitoring, focusCheckMs);
    return () => {
      document.removeEventListener('fullscreenchange', startMonitoring);
      document.removeEventListener('visibilitychange', startMonitoring);
      window.removeEventListener('resize', startMonitoring);
      window.screen.removeEventListener?.('change', startMonitoring);
      clearInterval(displayTimer);
    };
  }, [admittedAttemptId, attemptId, camera, cameraIsReady, enabled, microphone, microphoneIsReady, ready]);

  useEffect(() => {
    if (!enabled) return;
    report('monitoring-started');
    const preventContextMenu = (event) => event.preventDefault();
    document.addEventListener('contextmenu', preventContextMenu, true);
    return () => document.removeEventListener('contextmenu', preventContextMenu, true);
  }, [enabled, report]);

  useEffect(() => {
    if (!enabled) return;
    if (camera === 'active') report('camera-started');
    else if (camera === 'unavailable') report('camera-unavailable');
    else if (camera === 'interrupted') report('camera-interrupted');
  }, [camera, enabled, report]);

  useEffect(() => {
    if (!enabled) return;
    let wasFullscreen = isExamFullscreen();
    let lastFocus = !document.hidden && document.hasFocus();
    let awayReported = false;
    let blurTimer;
    let focusFrame;
    let lastFocusCheck = 0;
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
      if (wasFullscreen) awayReported = false;
    };
    const onWindowBlur = () => {
      lastFocus = false;
      if (suppressWarning()) awayReported = true;
      if (awayReported || blurTimer !== undefined) return;
      // Give a tab visibility event time to identify the same switch.
      blurTimer = setTimeout(reportPendingBlur, focusEventSettleMs);
    };
    const onFullscreenChange = () => {
      const nextFullscreen = isExamFullscreen();
      if (nextFullscreen === wasFullscreen) return;
      wasFullscreen = nextFullscreen;
      setFullscreen(nextFullscreen);
      if (!nextFullscreen) {
        clearBlur();
        reportAway(document.hidden ? 'tab-hidden' : 'fullscreen-exited');
      } else if (document.hasFocus()) resume();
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
      lastFocusCheck = performance.now();
      setExtendedDisplay(hasExtendedDisplay());
      onFullscreenChange();
      const focused = !document.hidden && document.hasFocus();
      if (suppressWarning()) {
        clearBlur();
        lastFocus = focused;
        if (!focused) awayReported = true;
      } else if (document.hidden) {
        onVisibilityChange();
      } else if (focused !== lastFocus) {
        if (focused) resume();
        else onWindowBlur();
      }
    };
    const checkVisibleFocus = () => {
      // Short desktop switches can change focus without firing a window event.
      if (!document.hidden && performance.now() - lastFocusCheck >= visibleFocusCheckMs) checkFocus();
      focusFrame = requestAnimationFrame(checkVisibleFocus);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', resume);
    window.addEventListener('resize', onFullscreenChange);
    window.screen.addEventListener?.('change', checkFocus);
    const focusTimer = setInterval(checkFocus, focusCheckMs);
    focusFrame = requestAnimationFrame(checkVisibleFocus);
    return () => {
      cancelAnimationFrame(focusFrame);
      clearInterval(focusTimer);
      clearBlur();
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', resume);
      window.removeEventListener('resize', onFullscreenChange);
      window.screen.removeEventListener?.('change', checkFocus);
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

  useEffect(() => {
    const video = videoRef.current;
    if (!enabled || camera !== 'active' || !stream || !video) return;
    let canceled = false;
    let detector;
    let stopMonitoring;
    const detectionEvent = (type) => {
      if (canceled) return;
      if (type === 'person-detection-unavailable') setPersonDetectionUnavailable(true);
      report(type);
    };
    const start = async () => {
      try {
        const { createExamPersonDetector, monitorExamPeople } = await import('../utils/examPersonDetector');
        if (canceled) return;
        detector = await createExamPersonDetector();
        if (canceled) {
          detector.close();
          return;
        }
        setPersonDetectionUnavailable(false);
        stopMonitoring = monitorExamPeople(video, detector, detectionEvent);
      } catch {
        detectionEvent('person-detection-unavailable');
      }
    };
    void start();
    return () => {
      canceled = true;
      stopMonitoring?.();
      detector?.close();
    };
  }, [camera, enabled, stream, report]);

  useEffect(() => {
    if (!enabled) return;
    if (microphone !== 'active') setSpeechRecovering(false);
    if (microphone === 'unavailable') report('microphone-unavailable');
    if (microphone === 'interrupted') report('microphone-interrupted');
  }, [enabled, microphone, report]);

  useEffect(() => {
    if (!enabled || microphone !== 'active' || !microphoneStream || !microphoneContext) return;
    let canceled = false;
    let detector;
    let initialized = false;
    let watchdog;
    let recoveryTimer;
    let lastFrameAt;
    let receivingFrames = false;
    const dispose = () => detector?.destroy().catch(() => {});
    const unavailable = () => {
      receivingFrames = false;
      setSpeechDetectionUnavailable(true);
      report('speech-detection-unavailable');
      if (speechRecoveryAttempted.current || submitInProgress.current) {
        setSpeechRecovering(false);
        return;
      }
      speechRecoveryAttempted.current = true;
      setSpeechRecovering(true);
      recoveryTimer = setTimeout(() => {
        if (submitInProgress.current) {
          setSpeechRecovering(false);
          return;
        }
        if (microphoneContext.state !== 'running' && microphoneContext.state !== 'closed') {
          void microphoneContext.resume().catch(() => {});
        }
        setSpeechRestart((restart) => restart + 1);
      }, speechRecoveryDelayMs);
    };
    const start = async () => {
      try {
        const { createExamSpeechDetector } = await import('../utils/examSpeechDetector');
        if (canceled) return;
        detector = await createExamSpeechDetector(microphoneStream, microphoneContext, {
          onFrame() {
            if (canceled) return;
            lastFrameAt = performance.now();
            if (receivingFrames) return;
            receivingFrames = true;
            clearTimeout(recoveryTimer);
            speechRecoveryAttempted.current = false;
            setSpeechRecovering(false);
            setSpeechDetectionUnavailable(false);
            report('speech-monitoring-started');
          },
          onSpeech() {
            if (!canceled && !document.hidden) report('speech-detected');
          },
        });
        await detector.start();
        initialized = true;
        if (canceled) {
          void dispose();
          return;
        }
        if (detector.errored || !detector.listening) {
          throw new Error('Microphone speech analysis could not start');
        }
        lastFrameAt ??= performance.now();
        watchdog = setInterval(() => {
          if (document.hidden || lastFrameAt === null || performance.now() - lastFrameAt < speechFrameTimeoutMs) return;
          console.warn('Speech detection stopped receiving audio', { audioContextState: microphoneContext.state });
          unavailable();
          lastFrameAt = null;
        }, speechFrameTimeoutMs);
      } catch (error) {
        void dispose();
        detector = undefined;
        if (!canceled) {
          console.warn('Speech detection could not start', error);
          unavailable();
        }
      }
    };
    void start();
    return () => {
      canceled = true;
      clearInterval(watchdog);
      clearTimeout(recoveryTimer);
      if (initialized) void dispose();
    };
  }, [enabled, microphone, microphoneContext, microphoneStream, report, speechRestart, submitInProgress]);

  return { enabled, fullscreen, extendedDisplay, fullscreenUnavailable, camera, microphone, detectionUnavailable,
    personDetectionUnavailable, speechDetectionUnavailable, speechRecovering, deliveryFailed, warnings, syncWarnings, videoRef,
    enterFullscreen, connectCamera: () => requestExamDevice(requestCamera),
    connectMicrophone: () => {
      speechRecoveryAttempted.current = false;
      return requestExamDevice(requestMicrophone);
    }, waitForEvents };
}

export function ExamWarnings({ warnings }) {
  const { warningCount, warningLimit, lastWarningType } = warnings;
  if (warningCount === 0) return null;

  const finalWarning = warningCount === warningLimit - 1;
  const submitted = warningCount >= warningLimit;
  const colors = finalWarning || submitted
    ? 'bg-danger-subtle text-danger-emphasis border-danger'
    : 'bg-warning-subtle text-warning-emphasis border-warning';

  return (
    <div className={`d-flex align-items-start gap-2 border-start border-4 rounded px-3 py-2 mt-2 ${colors}`}
      role="alert" aria-atomic="true">
      <AlertTriangle size={20} className="flex-shrink-0 mt-1" aria-hidden="true" />
      <div>
        <strong>Warning {warningCount} of {warningLimit}</strong>
        {submitted ? (
          <div>Your exam was submitted automatically.</div>
        ) : (
          <>
            <div>{warningMessages[lastWarningType]}</div>
            <div className={finalWarning ? 'fw-semibold' : undefined}>
              {finalWarning ? 'The next warning will submit your exam automatically.' : `Warning ${warningLimit} will submit your exam automatically.`}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function ExamProctoringControls({ proctoring }) {
  const { fullscreen, fullscreenUnavailable, camera, microphone, speechDetectionUnavailable,
    enterFullscreen, connectCamera, connectMicrophone } = proctoring;
  const reconnect = camera === 'unavailable' || camera === 'interrupted';

  return (
    <div className="exam-proctoring-controls d-flex flex-wrap align-items-center gap-2">
      <span className={`small d-inline-flex align-items-center gap-1 ${reconnect ? 'text-warning-emphasis' : 'text-muted'}`} role="status">
        <Video size={16} aria-hidden="true" /> {cameraMessages[camera]}
      </span>
      {reconnect && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => connectCamera()}>Reconnect camera</button>}
      {(microphone !== 'active' || speechDetectionUnavailable) && (
        <button type="button" className="btn btn-sm btn-outline-primary" onClick={connectMicrophone} disabled={microphone === 'requesting'}>
          {microphone === 'requesting' ? 'Connecting microphone…' : 'Reconnect microphone'}
        </button>
      )}
      {!fullscreen && (
        <button type="button" className="btn btn-sm btn-outline-primary" onClick={enterFullscreen} autoFocus
          title={fullscreenUnavailable ? 'Fullscreen was unavailable. Try again.' : undefined}>
          Enter fullscreen
        </button>
      )}
    </div>
  );
}

export function ExamProctoringNotices({ proctoring }) {
  const { detectionUnavailable, personDetectionUnavailable, speechDetectionUnavailable, speechRecovering,
    deliveryFailed, fullscreenUnavailable, fullscreen } = proctoring;
  if (!detectionUnavailable && !personDetectionUnavailable && !speechDetectionUnavailable &&
    !deliveryFailed && (!fullscreenUnavailable || fullscreen)) return null;

  return (
    <div className="text-warning-emphasis small mt-2" role="status">
      {detectionUnavailable && <div>Camera movement detection is unavailable.</div>}
      {personDetectionUnavailable && <div>Second-person detection is unavailable.</div>}
      {speechRecovering && <div>Trying to restore speech detection…</div>}
      {speechDetectionUnavailable && !speechRecovering &&
        <div>Speech detection is unavailable. Use <strong>Reconnect microphone</strong> in the exam header to retry.</div>}
      {deliveryFailed && <div>Some proctoring events could not be saved.</div>}
      {fullscreenUnavailable && !fullscreen && <div>Fullscreen was unavailable. Try entering fullscreen again.</div>}
    </div>
  );
}
