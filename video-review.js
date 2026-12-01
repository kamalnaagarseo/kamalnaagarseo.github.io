/* Kamal Naagar SEO — Public video testimonial submission
   Public endpoint only; secrets never belong in this file.
   Fail closed while Worker public uploads are disabled.
*/
(() => {
  'use strict';
  const API = 'https://kamal-seo-video-testimonials.kamalnaagar2020.workers.dev';
  const MAX_SECONDS = 90;
  const MAX_BYTES = 20 * 1024 * 1024;
  const $ = (id) => document.getElementById(id);
  const live = $('vr-live');
  const playback = $('vr-playback');
  const placeholder = $('vr-placeholder');
  const open = $('vr-open');
  const start = $('vr-start');
  const stop = $('vr-stop');
  const again = $('vr-again');
  const time = $('vr-time');
  const status = $('vr-status');
  const result = $('vr-test-result');
  const submit = $('vr-submit');
  const notice = $('vr-launch-notice');
  const noticeText = $('vr-launch-text');
  const security = $('vr-security-test');
  const form = $('vr-form');
  if (!live || !playback || !submit || !form || !result) return;

  let uploadsEnabled = false;
  let stream = null;
  let recorder = null;
  let chunks = [];
  let recording = null;
  let blobUrl = null;
  let clock = null;
  let autoStop = null;
  let startedAt = 0;
  let busy = false;
  let recordedSeconds = 0;

  const message = (value) => { status.textContent = value; };
  const feedback = (value) => { result.textContent = value; };
  const stamp = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const getValue = (id) => $(id).value.trim();
  const isRecording = () => recorder && recorder.state === 'recording';

  function clearTimers() {
    if (clock) clearInterval(clock);
    if (autoStop) clearTimeout(autoStop);
    clock = null;
    autoStop = null;
  }
  function endTracks() {
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    live.srcObject = null;
  }
  function discardRecording() {
    recording = null;
    recordedSeconds = 0;
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = null;
    playback.pause();
    playback.removeAttribute('src');
    playback.load();
    playback.hidden = true;
    syncButtons();
  }
  function mimeType() {
    return ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      .find((type) => MediaRecorder.isTypeSupported(type)) || '';
  }
  function syncButtons() {
    const active = isRecording();
    open.disabled = busy || active;
    start.disabled = busy || !stream || active;
    stop.disabled = busy || !active;
    again.hidden = !recording;
    again.disabled = busy || active;
    submit.disabled = busy || !uploadsEnabled || !recording || active || recording.size > MAX_BYTES;
    submit.setAttribute('aria-disabled', String(submit.disabled));
  }
  function setAvailability(enabled) {
    uploadsEnabled = enabled;
    noticeText.textContent = enabled
      ? 'Secure video submissions are available. Your recording is uploaded only after you confirm and submit it. Every video is reviewed before publication.'
      : 'Video submissions are currently unavailable. You can still record and preview locally; nothing will be uploaded.';
    notice.querySelector('strong').textContent = enabled ? 'Private review before publication' : 'Recording preview only';
    security.hidden = !enabled;
    submit.textContent = enabled ? 'Submit Video for Review' : 'Submit Video — Currently Unavailable';
    $('vr-submit-help').textContent = enabled
      ? 'Maximum: 90 seconds and 20 MB. Your video will remain private until approved.'
      : 'No recording is sent while public submissions are disabled.';
    syncButtons();
  }
  async function healthCheck() {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      let response;
      try {
        response = await fetch(API + '/health', { cache: 'no-store', signal: controller.signal });
      } finally { clearTimeout(timeout); }
      if (!response.ok) throw new Error('Health check failed');
      const data = await response.json();
      const enabled = data.success === true && data.configuration === 'ready' && data.uploadsEnabled === true;
      setAvailability(enabled);
    } catch {
      setAvailability(false);
      feedback('Submission availability could not be verified. Please try again later.');
    }
  }
  async function openCamera() {
    if (busy) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      message('This browser does not support in-page recording. Use a current browser over HTTPS.');
      return;
    }
    discardRecording();
    endTracks();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true }
      });
      live.srcObject = stream;
      live.hidden = false;
      placeholder.hidden = true;
      try { await live.play(); } catch { /* autoplay restrictions */ }
      time.hidden = true;
      message('Camera ready. Select Start Recording when you are comfortable.');
    } catch (error) {
      live.hidden = true;
      placeholder.hidden = false;
      message(error.name === 'NotAllowedError'
        ? 'Camera or microphone permission was denied. Please allow access in your browser.'
        : 'Camera unavailable. Check your device and permissions.');
    }
    syncButtons();
  }
  function stopRecording() { if (isRecording()) recorder.stop(); }
  function startRecording() {
    if (busy || !stream || !stream.active || isRecording()) return;
    discardRecording();
    try {
      const chosen = mimeType();
      recorder = chosen
        ? new MediaRecorder(stream, { mimeType: chosen, videoBitsPerSecond: 1200000 })
        : new MediaRecorder(stream, { videoBitsPerSecond: 1200000 });
      chunks = [];
      recorder.ondataavailable = (event) => { if (event.data && event.data.size) chunks.push(event.data); };
      recorder.onerror = () => {
        clearTimers(); endTracks();
        message('Recording failed. Please record again.');
        syncButtons();
      };
      recorder.onstop = () => {
        clearTimers();
        recordedSeconds = Math.min(MAX_SECONDS, Math.max(1, Math.ceil((Date.now() - startedAt) / 1000)));
        const recordedMime = recorder.mimeType.toLowerCase();
        const normalizedMime = recordedMime.startsWith('video/mp4') ? 'video/mp4' : 'video/webm';
        const blob = new Blob(chunks, { type: normalizedMime });
        chunks = [];
        endTracks();
        live.hidden = true;
        time.hidden = true;
        if (!blob.size) {
          message('No video was captured. Please record again.');
          placeholder.hidden = false;
          syncButtons();
          return;
        }
        recording = new File([blob], normalizedMime === 'video/mp4' ? 'testimonial.mp4' : 'testimonial.webm', { type: normalizedMime });
        blobUrl = URL.createObjectURL(recording);
        playback.src = blobUrl;
        playback.hidden = false;
        placeholder.hidden = true;
        const mb = (recording.size / 1048576).toFixed(2);
        if (recording.size > MAX_BYTES) {
          message(`Recording is ${mb} MB. The maximum upload size is 20 MB. Please make a shorter recording.`);
        } else {
          message(`Recording ready — ${stamp(recordedSeconds)} · ${mb} MB. Review it before submitting.`);
        }
        syncButtons();
      };
      recorder.start(250);
      startedAt = Date.now();
      time.hidden = false;
      time.textContent = `00:00 / ${stamp(MAX_SECONDS)}`;
      message('Recording in progress. Press Stop at any time. Maximum 90 seconds.');
      clock = setInterval(() => {
        const seconds = Math.min(MAX_SECONDS, Math.floor((Date.now() - startedAt) / 1000));
        time.textContent = `${stamp(seconds)} / ${stamp(MAX_SECONDS)}`;
      }, 250);
      autoStop = setTimeout(stopRecording, MAX_SECONDS * 1000);
      syncButtons();
    } catch {
      message('Unable to start recording on this device. Please try another browser.');
      syncButtons();
    }
  }
  function turnstileWidget() {
    return document.querySelector('#vr-security-test .cf-turnstile');
  }
  function tokenForSubmission() {
    if (!window.turnstile) return '';
    return window.turnstile.getResponse(turnstileWidget()) || '';
  }
  function resetTurnstile() {
    try { window.turnstile?.reset(turnstileWidget()); } catch { /* widget may not be ready */ }
  }
  function validate() {
    if (!recording || recording.size > MAX_BYTES) return 'Please record a video under 20 MB.';
    if (!getValue('vr-name') || !$('vr-name').checkValidity()) return 'Please enter your name.';
    if (!$('vr-email').checkValidity() || !getValue('vr-email')) return 'Please enter a valid email address.';
    if (!$('vr-agency').checkValidity()) return 'Please check the agency name.';
    if (!$('vr-consent').checked) return 'Please confirm your permission to publish after approval.';
    if (!tokenForSubmission()) return 'Complete the security verification first.';
    return null;
  }
  async function jsonPost(path, data) {
    const response = await fetch(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.success) throw new Error(payload.message || `Verification failed (HTTP ${response.status})`);
    return payload;
  }
  async function upload(formData) {
    const response = await fetch(API + '/submit', { method: 'POST', body: formData });
    const payload = await response.json().catch(() => ({}));
    return { response, payload };
  }
  async function submitVideo() {
    if (busy) return;
    const validationError = validate();
    if (validationError) { feedback(validationError); return; }
    busy = true;
    syncButtons();
    let reservationMade = false;
    try {
      // Fail closed again at submit time; do not reserve if public upload is off.
      const availability = await fetch(API + '/health', { cache: 'no-store' });
      const health = availability.ok ? await availability.json() : null;
      if (!health || health.uploadsEnabled !== true || health.configuration !== 'ready') {
        setAvailability(false);
        feedback('Public submissions are not enabled yet. Your recording remains on your device.');
        return;
      }
      feedback('Verifying security and reserving your submission…');
      const email = getValue('vr-email').toLowerCase();
      const reserved = await jsonPost('/preflight', { email, token: tokenForSubmission() });
      reservationMade = true;
      resetTurnstile();
      if (!reserved.reservationId || reserved.status !== 'Reserved') throw new Error('Reservation could not be confirmed.');
      const data = new FormData();
      data.set('reservationId', reserved.reservationId);
      data.set('name', getValue('vr-name'));
      data.set('agency', getValue('vr-agency'));
      data.set('email', email);
      data.set('country', getValue('vr-country'));
      data.set('displayPreference', getValue('vr-display'));
      data.set('consent', 'yes');
      data.set('video', recording, recording.name);
      feedback('Uploading securely. Keep this page open until you receive a confirmation…');
      const { response, payload } = await upload(data);
      if (response.status === 201 && payload.success === true && payload.status === 'Pending') {
        feedback('Thank you! Your video was received and is awaiting manual review. It will not be published automatically.');
        message('Submission received successfully.');
        discardRecording();
        endTracks();
        open.disabled = true;
        submit.disabled = true;
        return;
      }
      // 502/503 and network failures may represent uncertain server outcome: never auto-retry.
      feedback(payload.message || `Submission unconfirmed (HTTP ${response.status}). Please contact the administrator before trying again.`);
    } catch (error) {
      feedback(reservationMade
        ? 'Upload outcome could not be confirmed. Please contact the administrator before another attempt. Do not submit again yet.'
        : (error.message || 'Security verification failed. Please try again.'));
      if (!reservationMade) resetTurnstile();
    } finally {
      busy = false;
      syncButtons();
    }
  }

  open.addEventListener('click', openCamera);
  start.addEventListener('click', startRecording);
  stop.addEventListener('click', stopRecording);
  again.addEventListener('click', openCamera);
  submit.addEventListener('click', submitVideo);
  window.addEventListener('pagehide', () => {
    clearTimers();
    if (isRecording()) recorder.stop();
    endTracks();
    discardRecording();
  });
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    open.disabled = true;
    message('Recording is unsupported in this browser. Please use a current browser over HTTPS.');
  }
  setAvailability(false);
  healthCheck();
})();
