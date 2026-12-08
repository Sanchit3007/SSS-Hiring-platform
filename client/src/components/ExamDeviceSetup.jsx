import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';

const ExamDevices = createContext(null);
export const useExamDevices = () => useContext(ExamDevices);
export const cameraSetupMessage = 'Camera access is required. Allow camera access in your browser, then click Start Examination to try again.';

export function ExamDeviceProvider() {
  const [admittedAttemptId, admitAttempt] = useState(null);
  const [camera, setCamera] = useState('idle');
  const [stream, setStream] = useState(null);
  const streamRef = useRef(null);
  const cameraRequest = useRef(null);
  const ownsFullscreen = useRef(false);
  const fullscreenGeneration = useRef(0);

  const exitFullscreen = useCallback(() => {
    const wasOwned = ownsFullscreen.current;
    ownsFullscreen.current = false;
    if (wasOwned && document.fullscreenElement === document.documentElement) {
      return document.exitFullscreen().catch(() => {});
    }
  }, []);

  const releaseDevices = useCallback(() => {
    cameraRequest.current = null;
    fullscreenGeneration.current++;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    void exitFullscreen();
  }, [exitFullscreen]);

  useEffect(() => releaseDevices, [releaseDevices]);

  const reset = useCallback(() => {
    releaseDevices();
    admitAttempt(null);
    setStream(null);
    setCamera('idle');
  }, [releaseDevices]);

  const cameraIsReady = useCallback(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    return track?.readyState === 'live' && !track.muted;
  }, []);

  const requestCamera = useCallback(async () => {
    if (cameraIsReady()) return true;
    if (cameraRequest.current) return false;
    const request = {};
    cameraRequest.current = request;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
    setCamera('requesting');

    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      if (cameraRequest.current !== request) {
        media.getTracks().forEach((track) => track.stop());
        return false;
      }
      streamRef.current = media;
      setStream(media);
      setCamera('active');
      return true;
    } catch {
      if (cameraRequest.current === request) setCamera('unavailable');
      return false;
    } finally {
      if (cameraRequest.current === request) cameraRequest.current = null;
    }
  }, [cameraIsReady]);

  useEffect(() => {
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    let muteTimer;
    const interrupted = () => setCamera('interrupted');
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

    return () => {
      clearTimeout(muteTimer);
      track.removeEventListener('ended', interrupted);
      track.removeEventListener('mute', muted);
      track.removeEventListener('unmute', resumed);
    };
  }, [stream]);

  const requestFullscreen = useCallback(async () => {
    if (document.fullscreenElement === document.documentElement) return true;
    const generation = fullscreenGeneration.current;
    try {
      await document.documentElement.requestFullscreen();
      if (generation !== fullscreenGeneration.current) {
        if (document.fullscreenElement === document.documentElement) await document.exitFullscreen();
        return false;
      }
      ownsFullscreen.current = true;
      return document.fullscreenElement === document.documentElement;
    } catch {
      return false;
    }
  }, []);

  return (
    <ExamDevices.Provider value={{ admittedAttemptId, admitAttempt, camera, stream, cameraIsReady, requestCamera, requestFullscreen, exitFullscreen, reset }}>
      <Outlet />
    </ExamDevices.Provider>
  );
}

export default function ExamDeviceSetup({ onReady, onCameraDenied, resume = false, starting = false }) {
  const { camera, cameraIsReady, requestCamera, requestFullscreen, exitFullscreen } = useExamDevices();
  const [requestingFullscreen, setRequestingFullscreen] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const allowCamera = async () => {
    setError('');
    if (!await requestCamera() && mounted.current) onCameraDenied();
  };

  const openExam = async () => {
    setError('');
    if (!cameraIsReady()) {
      onCameraDenied();
      return;
    }
    setRequestingFullscreen(true);
    const entered = await requestFullscreen();
    if (!mounted.current) {
      if (entered) void exitFullscreen();
      return;
    }
    setRequestingFullscreen(false);
    if (!entered) {
      setError('Fullscreen could not open. Use a browser that supports fullscreen and try again.');
    } else if (!cameraIsReady()) {
      void exitFullscreen();
      onCameraDenied();
    } else {
      onReady();
    }
  };

  return (
    <div>
      {error && <p className="alert alert-warning small" role="alert">{error}</p>}
      {camera === 'active' ? (
        <>
          <p className="small mb-2" role="status">Camera ready. Open the exam in fullscreen.</p>
          <button type="button" className="btn btn-primary-custom" onClick={openExam} disabled={requestingFullscreen || starting}>
            {starting ? 'Opening examination…' : resume ? 'Enter fullscreen and resume' : 'Enter fullscreen and start'}
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn btn-primary-custom" onClick={allowCamera} disabled={camera === 'requesting' || starting}>
            {resume ? 'Resume Examination' : 'Start Examination'}
          </button>
          {camera === 'requesting' && <p className="small mt-2 mb-0" role="status">Allow camera access in the browser prompt to continue.</p>}
        </>
      )}
    </div>
  );
}
