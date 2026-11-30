import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import { Avatar } from './Avatar';

export interface ActiveCallState {
  chatId: number;
  peerName: string;
  peerAvatarUrl: string | null;
  callType: 'audio' | 'video';
  direction: 'outgoing' | 'incoming';
  status: 'ringing' | 'connecting' | 'connected';
  remoteOfferSdp?: RTCSessionDescriptionInit;
}

interface CallOverlayProps {
  call: ActiveCallState;
  ws: WebSocket | null;
  onEnd: () => void;
  onAcceptIncoming: () => void;
  incomingIceQueue: RTCIceCandidateInit[];
  remoteAnswerSdp: RTCSessionDescriptionInit | null;
  onClearSignals: () => void;
}

export function CallOverlay({
  call,
  ws,
  onEnd,
  onAcceptIncoming,
  incomingIceQueue,
  remoteAnswerSdp,
  onClearSignals,
}: CallOverlayProps) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const appliedIceCountRef = useRef(0);

  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(call.callType === 'audio');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (call.status !== 'connected') {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [call.status]);

  const sendSignal = (event: string, data: Record<string, unknown>) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ event, data: { chatId: call.chatId, ...data } }));
    }
  };

  useEffect(() => {
    if (call.direction === 'incoming' && call.status === 'ringing') {
      return;
    }

    let cancelled = false;

    const startWebRtc = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: call.callType === 'video',
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        localStreamRef.current = stream;
        if (localVideoRef.current && call.callType === 'video') {
          localVideoRef.current.srcObject = stream;
        }

        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });
        pcRef.current = pc;

        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        pc.ontrack = (evt) => {
          const [remoteStream] = evt.streams;
          if (!remoteStream) return;
          if (remoteVideoRef.current && call.callType === 'video') {
            remoteVideoRef.current.srcObject = remoteStream;
          }
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = remoteStream;
          }
        };

        pc.onicecandidate = (evt) => {
          if (evt.candidate) {
            sendSignal('call:ice-candidate', { candidate: evt.candidate.toJSON() });
          }
        };

        if (call.direction === 'outgoing') {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal('call:offer', {
            callType: call.callType,
            sdp: offer,
          });
        } else if (call.remoteOfferSdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(call.remoteOfferSdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendSignal('call:answer', { sdp: answer });
        }
      } catch (err) {
        setMediaError(
          err instanceof Error
            ? `Media permission unavailable: ${err.message}`
            : 'Camera/microphone access is required for WebRTC calls.'
        );
      }
    };

    void startWebRtc();

    return () => {
      cancelled = true;
      pcRef.current?.close();
      pcRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      appliedIceCountRef.current = 0;
      onClearSignals();
    };
  }, [call.chatId, call.direction, call.status === 'ringing']);

  useEffect(() => {
    const pc = pcRef.current;
    if (!pc || !remoteAnswerSdp) return;
    if (!pc.currentRemoteDescription) {
      void pc.setRemoteDescription(new RTCSessionDescription(remoteAnswerSdp)).catch(() => {});
    }
  }, [remoteAnswerSdp]);

  useEffect(() => {
    const pc = pcRef.current;
    if (!pc) return;
    while (appliedIceCountRef.current < incomingIceQueue.length) {
      const candidate = incomingIceQueue[appliedIceCountRef.current];
      appliedIceCountRef.current += 1;
      void pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    }
  }, [incomingIceQueue]);

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleCam = () => {
    const next = !camOff;
    setCamOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const formattedDuration = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(
    elapsedSec % 60
  ).padStart(2, '0')}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-800 text-white overflow-hidden shadow-2xl">
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

        {call.callType === 'video' ? (
          <div className="relative aspect-video bg-slate-950 flex items-center justify-center">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-cover"
            />
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-3 right-3 w-32 aspect-video rounded-lg object-cover border border-slate-700 bg-slate-900"
            />
            <div className="absolute top-3 left-3 px-3 py-1.5 rounded-lg bg-slate-950/70 text-xs font-medium">
              {call.peerName} ·{' '}
              <span className="font-mono tabular-nums">
                {call.status === 'connected' ? formattedDuration : call.status}
              </span>
            </div>
          </div>
        ) : (
          <div className="py-12 px-6 flex flex-col items-center text-center">
            <Avatar name={call.peerName} src={call.peerAvatarUrl} size="lg" />
            <h3 className="mt-4 text-lg font-bold">{call.peerName}</h3>
            <p className="mt-1 text-xs font-mono tabular-nums text-slate-400">
              {call.status === 'connected'
                ? `Voice call · ${formattedDuration}`
                : call.direction === 'incoming'
                  ? 'Incoming voice call...'
                  : 'Calling via WebRTC...'}
            </p>
          </div>
        )}

        {mediaError && (
          <div className="mx-6 mb-4 p-3 rounded-lg bg-rose-950/70 border border-rose-800 text-xs text-rose-200 text-center">
            {mediaError}
          </div>
        )}

        <div className="px-6 py-5 bg-slate-950/70 border-t border-slate-800 flex items-center justify-center gap-4">
          {call.direction === 'incoming' && call.status === 'ringing' ? (
            <>
              <button
                type="button"
                onClick={onAcceptIncoming}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold"
              >
                <Phone className="h-4 w-4" />
                <span>Accept</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  sendSignal('call:reject', {});
                  onEnd();
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-sm font-semibold"
              >
                <PhoneOff className="h-4 w-4" />
                <span>Decline</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleMic}
                aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`p-3 rounded-full transition-colors ${
                  micMuted ? 'bg-amber-600 text-white' : 'bg-slate-800 hover:bg-slate-700'
                }`}
              >
                {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              {call.callType === 'video' && (
                <button
                  type="button"
                  onClick={toggleCam}
                  aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`p-3 rounded-full transition-colors ${
                    camOff ? 'bg-amber-600 text-white' : 'bg-slate-800 hover:bg-slate-700'
                  }`}
                >
                  {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  sendSignal('call:hangup', {});
                  onEnd();
                }}
                aria-label="End call"
                className="p-3 rounded-full bg-rose-600 hover:bg-rose-700 text-white"
              >
                <PhoneOff className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
