import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { MediaUploader } from './MediaUploader';
import { usePreferences } from '../context/PreferencesContext';
import { EMOJI_GROUPS } from '../utils/emoji';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { useToast } from './ui/Toast';
import { PollComposer } from './PollComposer';

const MAX_HEIGHT_PX = 160;


export const MessageInput = React.forwardRef(({
  value,
  onChange,
  onSubmit,
  fileInputRef,
  disabled,
  conversationId,
  onUploadSuccess,
  encryptAttachments = false,
  banner,
  onCreatePoll,
}, ref) => {
  const textareaRef = useRef(null);
  const formRef = useRef(null);
  const emojiRef = useRef(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [emojiGroup, setEmojiGroup] = useState(EMOJI_GROUPS[0].id);
  const activeGroup = EMOJI_GROUPS.find(g => g.id === emojiGroup) || EMOJI_GROUPS[0];
  const { prefs } = usePreferences();
  const canSend = !disabled && value.trim().length > 0;

  const toast = useToast();
  const [creatingPoll, setCreatingPoll] = useState(false);
  const voice = useVoiceRecorder({
    onRecorded: file => fileInputRef.current?.uploadFile(file),
    onError: message => toast.error(message),
  });

  React.useImperativeHandle(ref, () => formRef.current);

  // Grow with the content up to a cap, then scroll inside.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [value]);

  useEffect(() => {
    if (banner) textareaRef.current?.focus();
  }, [banner?.key]);

  // Focus the composer whenever a conversation is opened.
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) textareaRef.current?.focus();
  }, [conversationId]);

  useEffect(() => {
    if (!showEmoji) return;
    const close = (e) => {
      if (!emojiRef.current?.contains(e.target)) setShowEmoji(false);
    };
    const onKey = (e) => e.key === 'Escape' && setShowEmoji(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [showEmoji]);

  const handleKeyDown = (e) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    // Touch keyboards: Enter is a newline and the send button sends, as on phones.
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const modifier = e.ctrlKey || e.metaKey;
    const sends = prefs.enterToSend ? !e.shiftKey && !touch : modifier;
    if (!sends) return;
    e.preventDefault();
    if (canSend) formRef.current?.requestSubmit();
  };

  const insertEmoji = (emoji) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + emoji + value.slice(end);
    onChange({ target: { value: next } });
    requestAnimationFrame(() => {
      el?.focus();
      const caret = start + emoji.length;
      el?.setSelectionRange(caret, caret);
    });
  };

  return (
    <>
    <PollComposer isOpen={creatingPoll} onClose={() => setCreatingPoll(false)} onCreate={onCreatePoll} />
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="relative px-sm md:px-md pt-sm pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:pb-md border-t border-border bg-surface/90 backdrop-blur-md flex-shrink-0"
    >
      {banner && (
        <div className="max-w-reading mx-auto mb-xs flex items-center gap-sm pl-3 pr-1 py-1 rounded-xl bg-surface-sunken border-l-[3px] border-primary">
          <Icon name={banner.icon} className="text-[18px] text-content-muted" />
          <span className="flex-1 min-w-0">
            <span className="block text-caption font-semibold text-content-secondary">{banner.title}</span>
            <span className="block text-caption text-content-muted truncate">{banner.text}</span>
          </span>
          <IconButton label="Cancel" size="sm" onClick={banner.onCancel}>
            <Icon name="close" className="text-[18px]" />
          </IconButton>
        </div>
      )}
      <div className="max-w-reading mx-auto flex items-end gap-xs">
        <div className="flex-shrink-0">
          <MediaUploader
            ref={fileInputRef}
            onUploadSuccess={onUploadSuccess}
            conversationId={conversationId}
            encrypt={encryptAttachments}
          />
        </div>

        {onCreatePoll && (
          <IconButton label="Create a poll" onClick={() => setCreatingPoll(true)} className="flex-shrink-0">
            <Icon name="ballot" className="text-[22px]" />
          </IconButton>
        )}
        <div className="flex-1 min-w-0 relative flex items-end bg-surface-sunken border border-transparent rounded-2xl
          focus-within:bg-surface focus-within:border-accent-strong focus-within:ring-4 focus-within:ring-accent/20
          transition-all duration-fast">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={onChange}
            onKeyDown={handleKeyDown}
            placeholder="Write a message…"
            disabled={disabled}
            aria-label="Message"
            className="flex-1 min-w-0 resize-none bg-transparent px-md py-2.5 text-body-md text-content
              placeholder:text-content-muted/60 focus:outline-none max-h-40 leading-6"
          />

          <div ref={emojiRef} className="relative flex-shrink-0">
            <IconButton label="Insert emoji" size="sm" onClick={() => setShowEmoji(v => !v)} className="m-1">
              <Icon name="mood" className="text-[22px]" />
            </IconButton>

            {showEmoji && (
              <div
                role="dialog"
                aria-label="Emoji picker"
                className="absolute bottom-full right-0 mb-sm w-[19rem] max-w-[calc(100vw-1.5rem)] p-sm bg-surface border border-border rounded-xl shadow-lg animate-fade-in-up z-20"
              >
                <div role="tablist" aria-label="Emoji categories" className="flex gap-0.5 pb-sm mb-sm border-b border-border">
                  {EMOJI_GROUPS.map(g => (
                    <button
                      key={g.id}
                      type="button"
                      role="tab"
                      aria-selected={g.id === activeGroup.id}
                      aria-label={g.label}
                      title={g.label}
                      onClick={() => setEmojiGroup(g.id)}
                      className={`flex-1 h-8 rounded-md text-lg flex items-center justify-center transition-colors duration-fast
                        ${g.id === activeGroup.id ? 'bg-surface-accent' : 'hover:bg-surface-sunken'}`}
                    >
                      {g.icon}
                    </button>
                  ))}
                </div>
                <div key={activeGroup.id} className="grid grid-cols-8 gap-0.5 max-h-56 overflow-y-auto overscroll-contain">
                  {activeGroup.emoji.map(emoji => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => insertEmoji(emoji)}
                      className="h-8 rounded-md text-xl flex items-center justify-center hover:bg-surface-sunken active:scale-90 transition-transform"
                      aria-label={`Insert ${emoji}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {voice.recording && (
          <div className="absolute inset-x-0 bottom-0 top-0 flex items-center gap-sm px-sm md:px-md bg-surface">
            <IconButton label="Discard recording" variant="danger" onClick={voice.cancel}>
              <Icon name="delete" className="text-[22px]" />
            </IconButton>
            <span className="flex-1 flex items-center gap-2 text-body-md text-content tabular-nums" role="status">
              <span className="w-2.5 h-2.5 rounded-full bg-danger animate-pulse" />
              Recording {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={voice.send}
              aria-label="Send voice message"
              className="w-11 h-11 rounded-full flex items-center justify-center bg-primary text-content-on-primary shadow-md"
            >
              <Icon name="arrow_upward" className="text-[22px]" />
            </button>
          </div>
        )}

        {/* With nothing typed, the send button becomes the microphone. */}
        {!canSend && !banner && !disabled ? (
          <button
            type="button"
            onClick={voice.start}
            aria-label="Record a voice message"
            className="flex-shrink-0 w-11 h-11 rounded-full flex items-center justify-center bg-surface-sunken text-content-secondary hover:text-content active:scale-90 transition-all"
          >
            <Icon name="mic" className="text-[22px]" />
          </button>
        ) : (
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send message"
          className={`flex-shrink-0 w-11 h-11 rounded-full flex items-center justify-center
            transition-all duration-base ease-spring
            ${canSend
              ? 'bg-primary text-content-on-primary shadow-md hover:bg-primary-hover active:scale-90 scale-100'
              : 'bg-surface-sunken text-content-muted scale-95 cursor-not-allowed'}`}
        >
          <Icon name="arrow_upward" className="text-[22px]" />
        </button>
        )}
      </div>
    </form>
    </>
  );
});

MessageInput.displayName = 'MessageInput';
