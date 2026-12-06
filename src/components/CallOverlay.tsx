import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, UserProfile } from '../lib/api';
import { SafeImage } from './NLogo';

export interface ActiveCallSession {
  direction: 'outgoing' | 'incoming';
  targetUid: string;
  targetName: string;
  targetAvatar: string;
  conversationId?: number;
  callType: 'voice' | 'video' | 'group_video';
  incomingOffer?: RTCSessionDescriptionInit;
}

interface CallOverlayProps {
  call: ActiveCallSession;
  currentUser: UserProfile;
  wsEvents: { version: number; lastEvent: Record<string, unknown> | null };
  sendWs: (payload: Record<string, unknown>) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function CallOverlay({
  call,
  currentUser,
  wsEvents,
  sendWs,
  onClose,
  onToast,
}: CallOverlayProps) {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected'>(
    call.direction === 'incoming' ? 'ringing' : 'connecting'
  );
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(call.callType === 'voice');
  const [speakerOn, setSpeakerOn] = useState(true);
  const [seconds, setSeconds] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const secondsRef = useRef(0);

  useEffect(() => {
    secondsRef.current = seconds;
  }, [seconds]);

  useEffect(() => {
    if (status !== 'connected') return;
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  const cleanupMedia = () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
  };

  const setupPeerConnection = async () => {
    const wantVideo = call.callType !== 'voice';
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: wantVideo,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
        setStatus('connected');
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendWs({
          type: 'call:ice',
          targetUid: call.targetUid,
          candidate: event.candidate,
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('connected');
      }
    };

    return pc;
  };

  // Initiate outgoing WebRTC offer
  useEffect(() => {
    if (call.direction !== 'outgoing') return;
    let cancelled = false;

    (async () => {
      try {
        const pc = await setupPeerConnection();
        if (cancelled) return;
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'call:offer',
          targetUid: call.targetUid,
          callerName: currentUser.displayName,
          callerAvatar: currentUser.avatarUrl,
          conversationId: call.conversationId,
          callType: call.callType,
          offer,
        });
      } catch {
        onToast('Camera or microphone permission is required to place calls.');
        onClose();
      }
    })();

    return () => {
      cancelled = true;
      cleanupMedia();
    };
  }, []);

  // Handle incoming signaling messages
  useEffect(() => {
    const evt = wsEvents.lastEvent;
    if (!evt) return;
    const type = String(evt.type || '');
    const pc = pcRef.current;

    if (type === 'call:answer' && pc && evt.answer) {
      pc.setRemoteDescription(new RTCSessionDescription(evt.answer as RTCSessionDescriptionInit))
        .then(() => setStatus('connected'))
        .catch(() => {});
    } else if (type === 'call:ice' && pc && evt.candidate) {
      pc.addIceCandidate(new RTCIceCandidate(evt.candidate as RTCIceCandidateInit)).catch(
        () => {}
      );
    } else if (type === 'call:end' || type === 'call:decline') {
      cleanupMedia();
      onToast(type === 'call:decline' ? 'Call declined.' : 'Call ended.');
      onClose();
    }
  }, [wsEvents.version, wsEvents.lastEvent]);

  const handleAcceptIncoming = async () => {
    try {
      setStatus('connecting');
      const pc = await setupPeerConnection();
      if (call.incomingOffer) {
        await pc.setRemoteDescription(new RTCSessionDescription(call.incomingOffer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWs({
          type: 'call:answer',
          targetUid: call.targetUid,
          answer,
        });
        setStatus('connected');
      }
    } catch {
      onToast('Could not access camera/microphone.');
      handleEndCall('declined');
    }
  };

  const handleEndCall = async (endStatus?: 'completed' | 'missed' | 'declined') => {
    const finalStatus =
      endStatus || (secondsRef.current > 0 ? 'completed' : 'missed');
    sendWs({
      type: finalStatus === 'declined' ? 'call:decline' : 'call:end',
      targetUid: call.targetUid,
    });
    cleanupMedia();

    await apiFetch('/api/calls', {
      method: 'POST',
      body: JSON.stringify({
        calleeUid: call.targetUid,
        conversationId: call.conversationId || null,
        callType: call.callType,
        status: finalStatus,
        durationSeconds: secondsRef.current,
      }),
    }).catch(() => {});

    onClose();
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    setCameraOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleSpeaker = () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = !next;
    }
  };

  const formatTimer = (total: number) => {
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#090B10]/95 backdrop-blur-md flex items-center justify-center p-4 text-white">
      <div className="relative w-full max-w-3xl rounded-3xl overflow-hidden bg-[#11151E] border border-white/10 shadow-2xl">
        {/* Video / Voice Stage */}
        <div className="relative aspect-video bg-[#090B10] flex items-center justify-center overflow-hidden">
          {call.callType !== 'voice' && (
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-cover"
            />
          )}

          {(call.callType === 'voice' || status !== 'connected') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center bg-[#090B10]/80">
              <SafeImage
                src={call.targetAvatar}
                alt={call.targetName}
                className="w-24 h-24 rounded-3xl object-cover border border-white/15"
              />
              <div>
                <h2 className="font-display text-2xl font-bold">{call.targetName}</h2>
                <p className="text-sm text-slate-400 mt-1">
                  {call.direction === 'incoming' && status === 'ringing'
                    ? `Incoming ${call.callType.replace('_', ' ')} call...`
                    : status === 'connected'
                      ? formatTimer(seconds)
                      : `Calling via WebRTC (${call.callType.replace('_', ' ')})...`}
                </p>
              </div>
            </div>
          )}

          {/* Local PiP Preview */}
          {call.callType !== 'voice' && !cameraOff && (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-4 right-4 w-36 sm:w-44 aspect-video rounded-2xl object-cover border border-white/20 bg-black"
            />
          )}

          {status === 'connected' && (
            <div className="absolute top-4 left-4 px-3 py-1 rounded-lg bg-black/60 font-mono text-xs tabular-nums">
              {formatTimer(seconds)}
            </div>
          )}
        </div>

        {/* Call Controls */}
        <div className="p-5 flex items-center justify-center gap-4 bg-[#11151E]">
          {call.direction === 'incoming' && status === 'ringing' ? (
            <>
              <button
                type="button"
                onClick={() => handleEndCall('declined')}
                className="h-12 px-6 rounded-2xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium inline-flex items-center gap-2"
              >
                <PhoneOff className="w-4 h-4" />
                Decline
              </button>
              <button
                type="button"
                onClick={handleAcceptIncoming}
                className="h-12 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium inline-flex items-center gap-2"
              >
                <Phone className="w-4 h-4" />
                Accept Call
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleMute}
                className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${
                  muted ? 'bg-white text-slate-950' : 'bg-white/10 hover:bg-white/20'
                }`}
                title={muted ? 'Unmute' : 'Mute'}
              >
                {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {call.callType !== 'voice' && (
                <button
                  type="button"
                  onClick={toggleCamera}
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${
                    cameraOff ? 'bg-white text-slate-950' : 'bg-white/10 hover:bg-white/20'
                  }`}
                  title={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                >
                  {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>
              )}

              <button
                type="button"
                onClick={toggleSpeaker}
                className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${
                  !speakerOn ? 'bg-white text-slate-950' : 'bg-white/10 hover:bg-white/20'
                }`}
                title={speakerOn ? 'Mute speaker' : 'Unmute speaker'}
              >
                {speakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={() => handleEndCall()}
                className="h-12 px-6 rounded-2xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium inline-flex items-center gap-2"
              >
                <PhoneOff className="w-4 h-4" />
                End Call
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
