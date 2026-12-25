import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  PhoneOff,
  ShieldAlert,
} from 'lucide-react';
import { useGameStore } from '../store/useGameStore.ts';
import type { WebRTCChannelType, WebRTCPeerSignal } from '../types/game.ts';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface RemotePeerStream {
  userUid: string;
  displayName: string;
  stream: MediaStream;
}

export const VideoChatGrid: React.FC = () => {
  const { user, socket, roomState, privateState, mediaStates } = useGameStore();

  const [inCall, setInCall] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<RemotePeerStream[]>([]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const activeChannelRef = useRef<WebRTCChannelType>('NONE');

  const allowedChannel = privateState?.allowedWebRTCChannel || 'NONE';
  const videoEnabledInRoom = roomState?.settings.videoChatEnabled ?? true;

  const cleanupAllConnections = useCallback(() => {
    for (const pc of peersRef.current.values()) {
      try {
        pc.close();
      } catch {}
    }
    peersRef.current.clear();
    setRemoteStreams([]);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    setInCall(false);
    setCameraOn(false);
    setMicOn(false);
  }, []);

  const createPeerConnection = useCallback(
    (remoteUid: string, remoteName: string, channel: WebRTCChannelType) => {
      const existing = peersRef.current.get(remoteUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(remoteUid, pc);

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && socket && roomState && user) {
          const payload: WebRTCPeerSignal = {
            roomCode: roomState.roomCode,
            channel,
            fromUid: user.uid,
            fromName: user.displayName,
            toUid: remoteUid,
            type: 'ice-candidate',
            candidate: event.candidate.toJSON(),
          };
          socket.emit('webrtc:signal', payload);
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (!stream) return;
        setRemoteStreams((prev) => {
          const filtered = prev.filter((item) => item.userUid !== remoteUid);
          return [...filtered, { userUid: remoteUid, displayName: remoteName, stream }];
        });
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed'
        ) {
          peersRef.current.delete(remoteUid);
          setRemoteStreams((prev) => prev.filter((item) => item.userUid !== remoteUid));
        }
      };

      return pc;
    },
    [socket, roomState, user]
  );

  // Enforce automatic disconnection when allowedChannel becomes NONE or changes (e.g. Night falls or Player eliminated)
  useEffect(() => {
    if (allowedChannel === 'NONE' && inCall) {
      cleanupAllConnections();
    } else if (
      inCall &&
      activeChannelRef.current !== 'NONE' &&
      activeChannelRef.current !== allowedChannel
    ) {
      cleanupAllConnections();
    }
    activeChannelRef.current = allowedChannel;
  }, [allowedChannel, inCall, cleanupAllConnections]);

  // Listen for WebRTC signals and force-disconnect from authoritative server
  useEffect(() => {
    if (!socket || !user || !roomState) return;

    const handleForceDisconnect = () => {
      cleanupAllConnections();
    };

    const handleSignal = async (signal: WebRTCPeerSignal) => {
      if (!inCall || signal.channel !== allowedChannel || allowedChannel === 'NONE') return;
      try {
        const pc = createPeerConnection(signal.fromUid, signal.fromName, signal.channel);
        if (signal.type === 'offer' && signal.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('webrtc:signal', {
            roomCode: roomState.roomCode,
            channel: signal.channel,
            fromUid: user.uid,
            fromName: user.displayName,
            toUid: signal.fromUid,
            type: 'answer',
            sdp: pc.localDescription || undefined,
          } satisfies WebRTCPeerSignal);
        } else if (signal.type === 'answer' && signal.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        } else if (signal.type === 'ice-candidate' && signal.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      } catch (err) {
        console.error('WebRTC signaling error:', err);
      }
    };

    socket.on('webrtc:force-disconnect', handleForceDisconnect);
    socket.on('webrtc:signal', handleSignal);

    return () => {
      socket.off('webrtc:force-disconnect', handleForceDisconnect);
      socket.off('webrtc:signal', handleSignal);
    };
  }, [socket, user, roomState, inCall, allowedChannel, createPeerConnection, cleanupAllConnections]);

  // Initiate offers to other active peers in the same channel
  useEffect(() => {
    if (!inCall || !socket || !user || !roomState || allowedChannel === 'NONE') return;

    mediaStates.forEach(async (peerMedia) => {
      if (
        peerMedia.userUid !== user.uid &&
        peerMedia.channel === allowedChannel &&
        !peersRef.current.has(peerMedia.userUid)
      ) {
        // Deterministic initiator rule: lexicographically smaller UID initiates offer
        if (user.uid < peerMedia.userUid) {
          try {
            const pc = createPeerConnection(
              peerMedia.userUid,
              peerMedia.displayName,
              allowedChannel
            );
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            socket.emit('webrtc:signal', {
              roomCode: roomState.roomCode,
              channel: allowedChannel,
              fromUid: user.uid,
              fromName: user.displayName,
              toUid: peerMedia.userUid,
              type: 'offer',
              sdp: pc.localDescription || undefined,
            } satisfies WebRTCPeerSignal);
          } catch (err) {
            console.error('Error creating WebRTC offer:', err);
          }
        }
      }
    });
  }, [mediaStates, inCall, socket, user, roomState, allowedChannel, createPeerConnection]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      cleanupAllConnections();
    };
  }, [cleanupAllConnections]);

  const handleJoinVoiceOrVideo = async (withVideo: boolean) => {
    if (!socket || !roomState || allowedChannel === 'NONE') return;
    setPermissionError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: withVideo ? { width: { ideal: 640 }, height: { ideal: 360 } } : false,
        audio: true,
      });

      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      setInCall(true);
      setCameraOn(withVideo);
      setMicOn(true);

      socket.emit('webrtc:update-media', {
        roomCode: roomState.roomCode,
        cameraEnabled: withVideo,
        micEnabled: true,
      });
    } catch (err: any) {
      setPermissionError(
        'Camera or microphone permission was denied. Grant browser access to join live voice/video.'
      );
    }
  };

  const handleToggleMic = async () => {
    if (!inCall) {
      await handleJoinVoiceOrVideo(false);
      return;
    }
    if (!localStreamRef.current || !socket || !roomState) return;
    const audioTracks = localStreamRef.current.getAudioTracks();
    const nextMic = !micOn;
    audioTracks.forEach((t) => {
      t.enabled = nextMic;
    });
    setMicOn(nextMic);
    socket.emit('webrtc:update-media', {
      roomCode: roomState.roomCode,
      cameraEnabled: cameraOn,
      micEnabled: nextMic,
    });
  };

  const handleToggleCamera = async () => {
    if (!inCall) {
      await handleJoinVoiceOrVideo(true);
      return;
    }
    if (!localStreamRef.current || !socket || !roomState) return;
    const videoTracks = localStreamRef.current.getVideoTracks();

    if (videoTracks.length === 0 && !cameraOn) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 360 } },
        });
        const newTrack = camStream.getVideoTracks()[0];
        if (newTrack) {
          localStreamRef.current.addTrack(newTrack);
          peersRef.current.forEach((pc) => {
            pc.addTrack(newTrack, localStreamRef.current!);
          });
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
          }
          setCameraOn(true);
          socket.emit('webrtc:update-media', {
            roomCode: roomState.roomCode,
            cameraEnabled: true,
            micEnabled: micOn,
          });
        }
      } catch {
        setPermissionError('Could not access camera device.');
      }
      return;
    }

    const nextCam = !cameraOn;
    videoTracks.forEach((t) => {
      t.enabled = nextCam;
    });
    setCameraOn(nextCam);
    socket.emit('webrtc:update-media', {
      roomCode: roomState.roomCode,
      cameraEnabled: nextCam,
      micEnabled: micOn,
    });
  };

  const handleLeaveCall = () => {
    if (socket && roomState) {
      socket.emit('webrtc:update-media', {
        roomCode: roomState.roomCode,
        cameraEnabled: false,
        micEnabled: false,
      });
    }
    cleanupAllConnections();
  };

  const handleToggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  if (!videoEnabledInRoom) {
    return null;
  }

  const channelTitle =
    allowedChannel === 'KILLER_NIGHT'
      ? 'Killer Private Voice & Video Channel'
      : allowedChannel === 'PUBLIC_DAY'
      ? 'Daytime Village Video Chamber'
      : 'Voice & Video Sealed';

  const channelDescription =
    allowedChannel === 'KILLER_NIGHT'
      ? 'Encrypted Killer-only WebRTC channel · Villagers & Healer cannot see or hear this room'
      : allowedChannel === 'PUBLIC_DAY'
      ? 'Available to living villagers during daytime deliberation and lobby'
      : 'Public cameras and microphones are disabled during night phases and for spectators';

  return (
    <section
      ref={containerRef}
      className="bg-[#12141C] border border-[#262936] rounded-xl p-4 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222530] pb-3">
        <div>
          <h3 className="text-sm font-semibold text-[#ECE8DF] tracking-wide">
            {channelTitle}
          </h3>
          <p className="text-xs text-[#9A968C] mt-0.5">{channelDescription}</p>
        </div>

        <div className="flex items-center gap-2">
          {allowedChannel !== 'NONE' ? (
            <>
              <button
                type="button"
                onClick={handleToggleCamera}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  cameraOn
                    ? 'bg-[#C8A45D] text-[#0B0C10]'
                    : 'bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B]'
                }`}
              >
                {cameraOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                <span>{cameraOn ? 'Camera On' : 'Camera Off'}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleMic}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  micOn
                    ? 'bg-[#C8A45D] text-[#0B0C10]'
                    : 'bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B]'
                }`}
              >
                {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{micOn ? 'Mic Unmuted' : 'Mic Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => setSpeakerMuted((prev) => !prev)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                title="Toggle speaker audio"
              >
                {speakerMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-[#D96B6B]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#C8A45D]" />
                )}
                <span>{speakerMuted ? 'Speaker Muted' : 'Speaker On'}</span>
              </button>

              {inCall && (
                <>
                  <button
                    type="button"
                    onClick={handleToggleFullscreen}
                    className="p-1.5 rounded-lg bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] transition-colors"
                    title="Toggle Fullscreen Video"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleLeaveCall}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#3A1D22] text-[#F2B8B5] hover:bg-[#4E262D] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    <span>Leave Call</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <span className="text-xs text-[#9A968C] flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-[#C8A45D]" />
              <span>Channel Locked by God</span>
            </span>
          )}
        </div>
      </div>

      {permissionError && (
        <div className="text-xs text-[#F2B8B5] bg-[#2D161A] border border-[#5C2B33] rounded-lg px-3 py-2">
          {permissionError}
        </div>
      )}

      {allowedChannel !== 'NONE' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {/* Local video tile */}
          <div className="relative aspect-video rounded-lg bg-[#0B0C10] border border-[#262936] overflow-hidden flex items-center justify-center">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraOn && inCall ? 'block' : 'hidden'}`}
            />
            {(!inCall || !cameraOn) && (
              <div className="flex flex-col items-center justify-center text-center p-2">
                <div className="w-10 h-10 rounded-full bg-[#1D202B] border border-[#323646] flex items-center justify-center text-sm font-semibold text-[#C8A45D]">
                  {(user?.displayName || 'Y').charAt(0).toUpperCase()}
                </div>
                <span className="text-xs text-[#9A968C] mt-1.5">
                  {inCall ? 'Camera Off · Audio Active' : 'Click Camera or Mic to Join'}
                </span>
              </div>
            )}
            <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] text-[#ECE8DF] bg-black/75 px-2 py-1 rounded">
              <span className="truncate">{user?.displayName} (You)</span>
              <span className="text-[#9A968C] font-mono-tabular">
                {inCall ? 'Encrypted · HD' : 'Standby'}
              </span>
            </div>
          </div>

          {/* Remote peer video tiles */}
          {remoteStreams.map((peer) => (
            <RemoteVideoTile
              key={peer.userUid}
              peer={peer}
              speakerMuted={speakerMuted}
              mediaState={mediaStates.find((m) => m.userUid === peer.userUid)}
            />
          ))}

          {/* Show other active call members even if WebRTC stream is still negotiating */}
          {mediaStates
            .filter(
              (m) =>
                m.userUid !== user?.uid &&
                !remoteStreams.some((rs) => rs.userUid === m.userUid)
            )
            .map((m) => (
              <div
                key={m.userUid}
                className="relative aspect-video rounded-lg bg-[#0B0C10] border border-[#262936] overflow-hidden flex flex-col items-center justify-center p-2"
              >
                <div className="w-10 h-10 rounded-full bg-[#1D202B] border border-[#323646] flex items-center justify-center text-sm font-semibold text-[#ECE8DF]">
                  {m.displayName.charAt(0).toUpperCase()}
                </div>
                <span className="text-xs text-[#9A968C] mt-1.5">
                  {m.cameraEnabled ? 'Camera Active' : 'Voice Only'} · Signal Ready
                </span>
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] text-[#ECE8DF] bg-black/75 px-2 py-1 rounded">
                  <span className="truncate">{m.displayName}</span>
                  <span className="text-[#C8A45D] font-mono-tabular">{m.connectionQuality}</span>
                </div>
              </div>
            ))}
        </div>
      )}
    </section>
  );
};

const RemoteVideoTile: React.FC<{
  peer: RemotePeerStream;
  speakerMuted: boolean;
  mediaState?: { cameraEnabled: boolean; micEnabled: boolean; connectionQuality: string };
}> = ({ peer, speakerMuted, mediaState }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = peer.stream;
    }
  }, [peer.stream]);

  return (
    <div className="relative aspect-video rounded-lg bg-[#0B0C10] border border-[#262936] overflow-hidden flex items-center justify-center">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={speakerMuted}
        className="w-full h-full object-cover"
      />
      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] text-[#ECE8DF] bg-black/75 px-2 py-1 rounded">
        <span className="truncate">{peer.displayName}</span>
        <span className="text-[#9A968C] font-mono-tabular">
          {mediaState?.connectionQuality || 'good'}
        </span>
      </div>
    </div>
  );
};
