import React, { useEffect, useRef } from 'react';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';

const STATUS = { outgoing: 'Ringing…', incoming: 'is calling you', connecting: 'Connecting…', connected: 'Connected' };

const Media = ({ stream, video, ...props }) => {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  const Tag = video ? 'video' : 'audio';
  return <Tag ref={ref} autoPlay playsInline {...props} />;
};

export const CallOverlay = ({ call, localStream, remoteStream, muted, name, avatar, onAccept, onDecline, onHangUp, onToggleMute }) => (
  <div role="dialog" aria-label={`Call with ${name}`} aria-modal="true" className="fixed inset-0 z-[100] bg-bg flex flex-col items-center justify-center gap-lg p-lg">
    {remoteStream && (
      <Media stream={remoteStream} video={call.video} className={call.video ? 'absolute inset-0 w-full h-full object-contain bg-black' : ''} />
    )}
    {call.video && localStream && (
      <Media stream={localStream} video muted className="absolute top-4 right-4 w-32 sm:w-48 rounded-xl border border-border z-10" />
    )}

    {!(call.video && remoteStream) && (
      <>
        <Avatar name={name} src={avatar} size="2xl" />
        <div className="text-center">
          <p className="text-display-md font-display text-content">{name}</p>
          <p role="status" className="text-body-md text-content-secondary">{STATUS[call.phase]}</p>
          <p className="text-caption text-content-muted mt-xs">{call.video ? 'Video' : 'Voice'} call · end-to-end encrypted</p>
        </div>
      </>
    )}

    <div className="relative z-10 flex gap-md mt-auto mb-lg">
      {call.phase === 'incoming' ? (
        <>
          <Button size="lg" icon="call" onClick={onAccept}>Accept</Button>
          <Button size="lg" variant="ghost" icon="call_end" onClick={onDecline}>Decline</Button>
        </>
      ) : (
        <>
          <Button size="lg" variant="ghost" icon={muted ? 'mic_off' : 'mic'} aria-pressed={muted} onClick={onToggleMute}>
            {muted ? 'Unmute' : 'Mute'}
          </Button>
          <Button size="lg" icon="call_end" onClick={onHangUp}>End call</Button>
        </>
      )}
    </div>
  </div>
);
