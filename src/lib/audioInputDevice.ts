export interface AudioInputDeviceOption {
  deviceId: string;
  label: string;
}

export interface ActiveAudioTrackInfo {
  deviceId: string;
  label: string;
  sampleRate?: number;
  channelCount?: number;
  echoCancellation?: boolean | string;
  noiseSuppression?: boolean | string;
  autoGainControl?: boolean | string;
}

const PREFERRED_MIC_STORAGE_KEY = 'f2r_preferred_mic_device_id';

export function getPreferredMicDeviceId(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return '';
  }
  try {
    return window.localStorage.getItem(PREFERRED_MIC_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setPreferredMicDeviceId(deviceId: string): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    if (!deviceId) {
      window.localStorage.removeItem(PREFERRED_MIC_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PREFERRED_MIC_STORAGE_KEY, deviceId);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function buildAudioTrackConstraints(
  preferredDeviceId?: string
): MediaTrackConstraints {
  const deviceId = preferredDeviceId ?? getPreferredMicDeviceId();
  const base: MediaTrackConstraints = {
    channelCount: { ideal: 1 },
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };
  if (deviceId) {
    base.deviceId = { exact: deviceId };
  }
  return base;
}

/**
 * Opens an audio-only MediaStream using the preferred device when available,
 * automatically falling back to the system default microphone if the pinned
 * device was disconnected (`OverconstrainedError` / `NotFoundError`).
 */
export async function openPreferredAudioStream(
  preferredDeviceId?: string
): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone recording is not supported in this browser.');
  }

  const targetDevice = preferredDeviceId ?? getPreferredMicDeviceId();
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: buildAudioTrackConstraints(targetDevice),
    });
  } catch (err) {
    const isConstraintErr =
      err instanceof DOMException &&
      (err.name === 'OverconstrainedError' || err.name === 'NotFoundError');
    if (targetDevice && isConstraintErr) {
      setPreferredMicDeviceId('');
      return await navigator.mediaDevices.getUserMedia({
        audio: buildAudioTrackConstraints(''),
      });
    }
    throw err;
  }
}

export function describeActiveAudioStream(
  stream: MediaStream | null
): ActiveAudioTrackInfo | null {
  if (!stream) return null;
  const track = stream.getAudioTracks().find((t) => t.readyState === 'live') || stream.getAudioTracks()[0];
  if (!track) return null;
  const settings =
    typeof track.getSettings === 'function' ? track.getSettings() : {};
  return {
    deviceId: settings.deviceId || '',
    label: track.label || 'Default Microphone',
    sampleRate: settings.sampleRate,
    channelCount: settings.channelCount,
    echoCancellation: settings.echoCancellation,
    noiseSuppression: settings.noiseSuppression,
    autoGainControl: settings.autoGainControl,
  };
}

export async function listAudioInputDevices(): Promise<AudioInputDeviceOption[]> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.enumerateDevices
  ) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === 'audioinput');
    return audioInputs.map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `Microphone ${idx + 1}`,
    }));
  } catch {
    return [];
  }
}
