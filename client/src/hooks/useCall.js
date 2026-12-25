import { useEffect, useRef, useState } from 'react';
import { getSocket, subscribe } from '../services/socket';
import { decryptFrom, sealFor, noteExpiry } from '../crypto/sessionManager';

// One-to-one voice and video over WebRTC. The offer and answer carry the DTLS
// fingerprints that secure the media, so they travel through the same ratchet as
// messages: the server can't read them or put itself in the middle.
//
// ICE candidates are gathered before sending (no trickle), so a call needs only
// two signals. STUN only: two very restrictive networks may fail to connect.
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];
const RING_MS = 45000;
const GATHER_MS = 3000;

const emit = (event, data) => new Promise((resolve) => {
  const socket = getSocket();
  if (!socket?.connected) return resolve({ success: false, error: 'You are offline' });
  const timer = setTimeout(() => resolve({ success: false, error: 'The call could not be sent' }), 10000);
  return socket.emit(event, data, (reply) => { clearTimeout(timer); resolve(reply || { success: false }); });
});

const gathered = (pc) => new Promise((resolve) => {
  if (pc.iceGatheringState === 'complete') return resolve();
  const done = () => { clearTimeout(timer); resolve(); };
  const timer = setTimeout(done, GATHER_MS);
  pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && done());
});

/** Signals are one-off: their cached plaintext is dropped with the next purge. */
const forget = (envelope) => noteExpiry(envelope, new Date(Date.now() + 60000).toISOString()).catch(() => {});

export const useCall = ({ onError }) => {
  // { phase: 'outgoing' | 'incoming' | 'connecting' | 'connected', peerId, video, id }
  const [call, setCall] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const session = useRef(null); // { id, peerId, pc, stream, offer, timer }
  const report = useRef(onError);
  report.current = onError;

  const signal = async (peerId, message) => {
    // Rings every device of theirs; your own others have nothing to do.
    const envelope = await sealFor([peerId], JSON.stringify({ t: 'nexus.call', ...message }), { self: false });
    forget(envelope);
    return emit('call:signal', { to: peerId, payload: envelope });
  };

  const end = () => {
    const current = session.current;
    session.current = null;
    clearTimeout(current?.timer);
    current?.pc?.close();
    current?.stream?.getTracks().forEach(track => track.stop());
    setCall(null);
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
  };

  const hangUp = () => {
    const current = session.current;
    end();
    if (current) signal(current.peerId, { op: 'end', id: current.id }).catch(() => {});
  };

  const connect = async (current) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: current.video });
    if (session.current !== current) {
      stream.getTracks().forEach(track => track.stop());
      return null;
    }
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    Object.assign(current, { stream, pc });
    stream.getTracks().forEach(track => pc.addTrack(track, stream));
    pc.ontrack = (event) => setRemoteStream(event.streams[0]);
    pc.onconnectionstatechange = () => {
      if (session.current !== current) return;
      if (pc.connectionState === 'connected') setCall(c => c && { ...c, phase: 'connected' });
      if (pc.connectionState === 'failed') {
        report.current('The call could not connect on this network');
        hangUp();
      }
    };
    setLocalStream(stream);
    return pc;
  };

  const fail = (error) => {
    report.current(error?.name === 'NotAllowedError'
      ? 'Allow the microphone (and camera) to make calls'
      : error?.message || 'The call could not start');
    hangUp();
  };

  const start = async (peerId, video) => {
    if (session.current) return;
    const current = { id: crypto.randomUUID(), peerId, video };
    session.current = current;
    setCall({ phase: 'outgoing', peerId, video, id: current.id });
    try {
      const pc = await connect(current);
      if (!pc) return;
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (session.current !== current) return;
      const reply = await signal(peerId, { op: 'offer', id: current.id, video, sdp: pc.localDescription.sdp });
      if (!reply.success) throw new Error(reply.error);
      current.timer = setTimeout(() => { report.current('No answer'); hangUp(); }, RING_MS);
    } catch (error) {
      if (session.current === current) fail(error);
    }
  };

  const accept = async () => {
    const current = session.current;
    if (!current?.offer) return;
    clearTimeout(current.timer);
    setCall(c => ({ ...c, phase: 'connecting' }));
    getSocket()?.emit('call:taken', { from: current.peerId });
    try {
      const pc = await connect(current);
      if (!pc) return;
      await pc.setRemoteDescription({ type: 'offer', sdp: current.offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (session.current !== current) return;
      const reply = await signal(current.peerId, { op: 'answer', id: current.id, sdp: pc.localDescription.sdp });
      if (!reply.success) throw new Error(reply.error);
    } catch (error) {
      if (session.current === current) fail(error);
    }
  };

  const receive = async ({ from, payload }) => {
    let message;
    try {
      message = JSON.parse(await decryptFrom(String(from), payload));
      forget(payload);
    } catch {
      return; // Not for this device, or already handled by another tab.
    }
    if (message.t !== 'nexus.call') return;
    const current = session.current;
    const same = current && current.id === message.id && current.peerId === String(from);

    if (message.op === 'offer') {
      if (current) {
        signal(String(from), { op: 'end', id: message.id, busy: true }).catch(() => {});
        return;
      }
      const next = { id: message.id, peerId: String(from), video: Boolean(message.video), offer: message.sdp };
      next.timer = setTimeout(end, RING_MS);
      session.current = next;
      setCall({ phase: 'incoming', peerId: next.peerId, video: next.video, id: next.id });
    } else if (same && message.op === 'answer' && current.pc) {
      clearTimeout(current.timer);
      setCall(c => c && { ...c, phase: 'connecting' });
      await current.pc.setRemoteDescription({ type: 'answer', sdp: message.sdp }).catch(fail);
    } else if (same && message.op === 'end') {
      if (message.busy) report.current('They are on another call');
      end();
    }
  };

  // Registered once; the ref keeps the handler's view of state current.
  const handlers = useRef({});
  handlers.current = { receive, end };
  useEffect(() => {
    const unsubscribe = [
      subscribe('call:signal', (data) => handlers.current.receive(data)),
      // Answered or declined in another of my tabs.
      subscribe('call:taken', ({ from }) => {
        if (session.current?.offer && !session.current.pc && session.current.peerId === String(from)) {
          handlers.current.end();
        }
      }),
    ];
    return () => { unsubscribe.forEach(off => off()); handlers.current.end(); };
  }, []);

  const toggleMute = () => {
    session.current?.stream?.getAudioTracks().forEach(track => { track.enabled = muted; });
    setMuted(!muted);
  };

  const decline = () => {
    if (session.current) getSocket()?.emit('call:taken', { from: session.current.peerId });
    hangUp();
  };

  return { call, localStream, remoteStream, muted, start, accept, decline, hangUp, toggleMute };
};
