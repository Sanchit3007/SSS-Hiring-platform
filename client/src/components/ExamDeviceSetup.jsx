import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import ExamCameraCheck from './ExamCameraCheck';

const ExamDevices = createContext(null);
export const useExamDevices = () => useContext(ExamDevices);
export const cameraSetupMessage = 'Camera access is required. Allow camera access in your browser, then click Start Examination to try again.';

export function ExamDeviceProvider() {
  const [admittedAttemptId, admitAttempt] = useState(null);
  const [camera, setCamera] = useState('idle');
  const [stream, setStream] = useState(null);
  const [cameraOptions, setCameraOptions] = useState([]);
  const [selectedCamera, setSelectedCamera] = useState('');
  const [cameraSwitchFailed, setCameraSwitchFailed] = useState(false);
  const streamRef = useRef(null);
  const preferredCamera = useRef('');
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
    setCameraOptions([]);
    setSelectedCamera('');
    setCameraSwitchFailed(false);
    preferredCamera.current = '';
  }, [releaseDevices]);

  const cameraIsReady = useCallback(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    return track?.readyState === 'live' && !track.muted;
  }, []);

  const requestCamera = useCallback(async (deviceId) => {
    const existing = streamRef.current;
    const currentDeviceId = existing?.getVideoTracks()[0]?.getSettings().deviceId;
    const cameraReady = cameraIsReady();
    if (cameraReady && (!deviceId || currentDeviceId === deviceId)) return true;
    if (cameraRequest.current) return false;
    const request = Symbol('camera');
    cameraRequest.current = request;
    setCameraSwitchFailed(false);
    if (cameraReady) {
      setCamera('switching');
    } else {
      existing?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStream(null);
      setCamera('requesting');
    }

    const openCamera = (id) => navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640 }, height: { ideal: 480 },
        ...(id ? { deviceId: { exact: id } } : { facingMode: 'user' }),
      },
      audio: false,
    });

    try {
      const preferred = deviceId || preferredCamera.current;
      const media = await openCamera(preferred).catch((error) => {
        if (!deviceId && preferred && ['NotFoundError', 'OverconstrainedError'].includes(error.name) && cameraRequest.current === request) {
          return openCamera();
        }
        throw error;
      });
      if (cameraRequest.current !== request) {
        media.getTracks().forEach((track) => track.stop());
        return false;
      }
      if (cameraReady) existing.getTracks().forEach((track) => track.stop());
      streamRef.current = media;
      preferredCamera.current = media.getVideoTracks()[0]?.getSettings().deviceId || deviceId || '';
      setSelectedCamera(preferredCamera.current);
      setStream(media);
      setCamera('active');
      return true;
    } catch {
      if (cameraRequest.current === request) {
        setCamera(cameraIsReady() ? 'active' : 'unavailable');
        if (deviceId) setCameraSwitchFailed(true);
      }
      return false;
    } finally {
      if (cameraRequest.current === request) cameraRequest.current = null;
    }
  }, [cameraIsReady]);

  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!stream || !devices?.enumerateDevices) return;
    let current = true;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const all = await devices.enumerateDevices();
        if (current) setCameraOptions(all.filter(({ kind, deviceId }) => kind === 'videoinput' && deviceId));
      } catch {
        if (current) setCameraOptions([]);
      }
    };
    void refresh();
    devices.addEventListener('devicechange', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      devices.removeEventListener('devicechange', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [stream]);

  useEffect(() => {
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    let muteTimer;
    const interrupted = () => { if (!cameraRequest.current) setCamera('interrupted'); };
    const muted = () => {
      clearTimeout(muteTimer);
      muteTimer = setTimeout(interrupted, 2000);
    };
    const resumed = () => {
      clearTimeout(muteTimer);
      if (!cameraRequest.current) setCamera('active');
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
    <ExamDevices.Provider value={{ admittedAttemptId, admitAttempt, camera, stream, cameraOptions, selectedCamera, cameraSwitchFailed, cameraIsReady, requestCamera, requestFullscreen, exitFullscreen, reset }}>
      <Outlet />
    </ExamDevices.Provider>
  );
}

export default function ExamDeviceSetup({ onReady, onCameraDenied, resume = false, starting = false }) {
  const { camera, stream, cameraOptions, selectedCamera, cameraSwitchFailed, cameraIsReady, requestCamera, requestFullscreen, exitFullscreen } = useExamDevices();
  const [requestingFullscreen, setRequestingFullscreen] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const cameraPanelRef = useRef(null);
  const cameraSelectId = useId();
  const switchingCamera = camera === 'switching';

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (camera === 'active') cameraPanelRef.current?.scrollIntoView({ block: 'nearest' });
  }, [camera]);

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
      {(camera === 'active' || switchingCamera) ? (
        <>
          <div ref={cameraPanelRef} className="exam-camera-setup mb-3">
            {cameraOptions.length > 1 && (
              <div className="mb-2">
                <label htmlFor={cameraSelectId} className="form-label small fw-semibold mb-1">Camera</label>
                <select id={cameraSelectId} className="form-select" value={selectedCamera}
                  onChange={(event) => { void requestCamera(event.target.value); }} disabled={switchingCamera || requestingFullscreen || starting}>
                  {!cameraOptions.some(({ deviceId }) => deviceId === selectedCamera) && <option value={selectedCamera}>Current camera</option>}
                  {cameraOptions.map(({ deviceId, label }, index) => <option key={deviceId} value={deviceId}>{label || `Camera ${index + 1}`}</option>)}
                </select>
              </div>
            )}
            <ExamCameraCheck stream={stream} />
            {switchingCamera && <p className="small text-muted mb-0 mt-2" role="status">Switching camera…</p>}
            {cameraSwitchFailed && <p className="small text-warning-emphasis mb-0 mt-2" role="status">Could not switch cameras. Your current camera is still available.</p>}
          </div>
          <button type="button" className="btn btn-primary-custom" onClick={openExam} disabled={switchingCamera || requestingFullscreen || starting}>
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
