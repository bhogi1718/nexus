import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../context/ThemeContext';
import { usePreferences } from '../context/PreferencesContext';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useConversations } from '../hooks/useConversations';
import { useMessages } from '../hooks/useMessages';
import { useChatSocket } from '../hooks/useChatSocket';
import { useStarred } from '../hooks/useStarred';
import { useCall } from '../hooks/useCall';
import { CallOverlay } from '../components/chat/CallOverlay';
import { InstallPrompt } from '../components/InstallPrompt';
import { MessageContextMenu } from '../components/MessageContextMenu';
import { ForwardModal } from '../components/ForwardModal';
import { StatusModal } from '../components/chat/StatusModal';
import { LinkRequestPrompt } from '../components/chat/LinkedDevices';
import { NewGroupModal } from '../components/chat/NewGroupModal';
import { GroupInfoModal } from '../components/chat/GroupInfoModal';
import { EmptyState } from '../components/EmptyState';
import { Sidebar } from '../components/chat/Sidebar';
import { MobileTabBar } from '../components/chat/MobileTabBar';
import { ChatWindow } from '../components/chat/ChatWindow';
import { ContactsPanel } from '../components/chat/ContactsPanel';
import { ContactInfoPanel } from '../components/chat/ContactInfoPanel';
import { SettingsPanel } from '../components/chat/SettingsPanel';
import { SearchResultItem } from '../components/chat/SearchResultItem';
import { ChatList } from '../components/chat/ChatList';
import chatAPI from '../services/chatService';
import { exportChat } from '../utils/exportChat';
import { Icon } from '../components/ui/Icon';
import { IconButton } from '../components/ui/IconButton';
import { Avatar } from '../components/ui/Avatar';
import { SkeletonList } from '../components/ui/Skeleton';
import { TextField } from '../components/ui/TextField';
import { useToast } from '../components/ui/Toast';

export const Chat = () => {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { prefs } = usePreferences();
  const toast = useToast();
  const { starred, toggleStar } = useStarred(user?.id);
  const isDesktop = useMediaQuery('(min-width: 768px)');
  // Wide enough to show contact info beside the chat instead of over it.
  const isWide = useMediaQuery('(min-width: 1280px)');

  const [conversations, setConversations] = useState([]);
  const [error, setError] = useState('');
  const [typingUsers, setTypingUsers] = useState([]);
  const [activeTab, setActiveTab] = useState('chats'); // 'chats' | 'contacts' | 'profile' (settings)
  const [infoUserId, setInfoUserId] = useState(null);
  const [forwarding, setForwarding] = useState(null);
  const [newGroup, setNewGroup] = useState(false);
  const [showStatus, setShowStatus] = useState(false);
  const [groupInfoId, setGroupInfoId] = useState(null);

  const {
    loading,
    searchQuery,
    searchResults,
    contactEmail, setContactEmail,
    addingContact,
    contactMessage,
    contacts,
    loadingContacts,
    loadConversations,
    handleSearch,
    startConversation: startConversationBase,
    displayName,
    handleSetNickname,
    isUnknownSender,
    handleAddContact: handleAddContactBase,
    handleAddUnknownContact,
    handleOpenProfile,
    loadContacts,
    handleRemoveContact,
    handleDeleteConversation,
    getConversationName,
  } = useConversations({ user, setConversations, setError, setActiveTab });

  const {
    setMessages,
    visibleMessages: messages,
    replyingTo, cancelReply, startReply,
    editing, startEdit, cancelEdit,
    toggleReaction,
    deleteForEveryone,
    forwardMessage,
    markOpened,
    scheduleText, loadScheduled,
    sendPoll, vote, sendText,
    messageInput,
    loadingMessages,
    loadingOlder,
    hasMore,
    loadOlder,
    refreshOpenConversation,
    selectedConversation,
    selectedConversationRef,
    activeConversationRef,
    fileInputRef,
    contextMenu, setContextMenu,
    isDragging,
    loadMessages,
    handleSendMessage,
    retryMessage,
    handleMessageInputChange,
    handleMediaUploadSuccess,
    handleDragEnter, handleDragLeave, handleDragOver, handleDrop,
    handleCloseChat,
    handleDeleteMessage,
    handleMessageLongPress,
  } = useMessages({ user, conversations, setConversations, setTypingUsers, setError, setActiveTab });

  const { connection } = useChatSocket({
    user,
    setConversations,
    setMessages,
    setTypingUsers,
    selectedConversationRef,
    activeConversationRef,
    loadConversations,
    reloadOpenConversation: refreshOpenConversation,
    prefs,
    displayName,
    conversations,
    onLeftChat: (conversationId) => {
      if (selectedConversationRef.current !== conversationId) return;
      setGroupInfoId(null);
      handleCloseChat();
    },
  });

  const calls = useCall({ onError: setError });
  const callPeer = calls.call
    && conversations.flatMap(c => c.participants || []).find(p => String(p._id) === calls.call.peerId);

  // Every hook reports failures through setError; surface them as toasts so they
  // are visible no matter which screen is open.
  useEffect(() => {
    if (!error) return;
    toast.error(error);
    setError('');
  }, [error, toast]);

  const openNewGroup = () => {
    loadContacts();
    setNewGroup(true);
  };
  const openStatus = () => {
    loadContacts();
    setShowStatus(true);
  };
  const openGroupInfo = (conversationId) => {
    loadContacts();
    setGroupInfoId(conversationId);
  };
  const groupInfo = conversations.find(c => c._id === groupInfoId);

  // Starting a conversation needs both hooks: create/find it, then load it.
  const startConversation = async (userId) => {
    const conversationId = await startConversationBase(userId);
    if (conversationId) {
      setActiveTab('chats');
      loadMessages(conversationId);
    }
    return conversationId;
  };

  const handleAddContact = async (e) => {
    const contactId = await handleAddContactBase(e);
    if (contactId) await startConversation(contactId);
  };

  const openChat = (conversationId) => {
    setInfoUserId(null);
    loadMessages(conversationId);
  };

  const closeChat = () => {
    setInfoUserId(null);
    handleCloseChat();
  };

  // Shown at once; put back if the server refuses.
  const changeChatSettings = async (conversationId, changes) => {
    const apply = (values) => setConversations(prev => prev.map(c => (c._id === conversationId ? { ...c, ...values } : c)));
    const before = conversations.find(c => c._id === conversationId);
    apply(changes);
    try {
      await chatAPI.updateConversationSettings(conversationId, changes);
    } catch (err) {
      apply(Object.fromEntries(Object.keys(changes).map(k => [k, before?.[k]])));
      setError(err.response?.data?.message || 'Could not update the chat');
    }
  };

  const clearChat = async (conversationId) => {
    try {
      await chatAPI.clearConversation(conversationId);
      // The server's event empties the open chat and the preview.
    } catch (err) {
      setError(err.response?.data?.message || 'Could not clear the chat');
    }
  };

  const deleteChat = async (conversationId) => {
    if (conversationId === selectedConversationRef.current) closeChat();
    await handleDeleteConversation(conversationId);
  };

  const messageFromInfo = async (userId) => {
    setInfoUserId(null);
    await startConversation(userId);
  };

  const openSettings = () => {
    setInfoUserId(null);
    handleOpenProfile();
  };

  const selectedConversationObj = conversations.find(c => c._id === selectedConversation);
  const showSettings = activeTab === 'profile';

  // Live presence for the open profile, kept current by socket events.
  const livePresence = infoUserId
    ? conversations.flatMap(c => c.participants || []).find(p => String(p._id) === String(infoUserId))
    : null;

  const contactInfo = infoUserId && (
    <ContactInfoPanel
      key={infoUserId}
      userId={infoUserId}
      livePresence={livePresence}
      onClose={() => setInfoUserId(null)}
      onMessage={messageFromInfo}
      onAddContact={handleAddUnknownContact}
      onRemoveContact={handleRemoveContact}
      onSetNickname={handleSetNickname}
      onDeleteChat={deleteChat}
      onBlockChange={(userId, blocked) => setConversations(prev => prev.map(c => ({
        ...c,
        participants: c.participants.map(p => (String(p._id) === String(userId)
          ? { ...p, blocked, ...(blocked && { isOnline: false, lastSeen: null }) }
          : p)),
      })))}
      onExportChat={async (conversationId) => {
        const conversation = conversations.find(c => c._id === conversationId);
        if (!conversation) return;
        const nameOf = (sender) => (String(sender?._id || sender) === String(user?.id) ? user.name : displayName(sender));
        try {
          const count = await exportChat(conversation, user, nameOf, getConversationName(conversation));
          toast.success(`Exported ${count} messages`);
        } catch {
          setError('Could not export this chat');
        }
      }}
      isOpenChat={Boolean(selectedConversationObj?.participants?.some(p => String(p._id) === String(infoUserId)))}
    />
  );

  const composerBanner = () => {
    if (editing) {
      return { key: `edit-${editing.id}`, icon: 'edit', title: 'Edit message', text: editing.original, onCancel: cancelEdit };
    }
    if (!replyingTo) return null;
    const mine = replyingTo.from === String(user?.id);
    return {
      key: `reply-${replyingTo.id}`,
      icon: 'reply',
      title: mine ? 'Replying to yourself' : 'Replying',
      text: replyingTo.text,
      onCancel: cancelReply,
    };
  };

  const chatWindow = (variant) => selectedConversation && (
    <ChatWindow
      variant={variant}
      conversation={selectedConversationObj}
      onBack={closeChat}
      messages={messages}
      loadingMessages={loadingMessages}
      user={user}
      displayName={displayName}
      onMessageLongPress={handleMessageLongPress}
      onRetryMessage={retryMessage}
      typingUsers={typingUsers}
      messageInput={messageInput}
      onMessageInputChange={handleMessageInputChange}
      onSendMessage={handleSendMessage}
      fileInputRef={fileInputRef}
      onUploadSuccess={handleMediaUploadSuccess}
      onOpenInfo={setInfoUserId}
      onOpenGroup={openGroupInfo}
      onCall={calls.start}
      banner={composerBanner()}
      starred={starred}
      onSetTimer={changeChatSettings}
      onVote={vote}
      onCreatePoll={sendPoll}
      onSendText={sendText}
      onOpened={markOpened}
      schedule={{ add: scheduleText, list: loadScheduled }}
      isUnknown={Boolean(selectedConversationObj && isUnknownSender(selectedConversationObj))}
      onAddContact={handleAddUnknownContact}
      onReact={toggleReaction}
      hasMore={hasMore}
      loadingOlder={loadingOlder}
      onLoadOlder={loadOlder}
      dragDrop={variant === 'desktop'
        ? { isDragging, onDragEnter: handleDragEnter, onDragLeave: handleDragLeave, onDragOver: handleDragOver, onDrop: handleDrop }
        : undefined}
    />
  );

  if (loading && conversations.length === 0) {
    return (
      <div className="h-screen bg-bg flex items-center justify-center">
        <div className="text-center">
          <Icon name="progress_activity" className="animate-spin text-primary text-[44px] mx-auto mb-sm" />
          <p className="text-content-muted text-body-md">Loading your conversations…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-bg flex flex-col overflow-hidden">
      <InstallPrompt />
      <LinkRequestPrompt />

      <nav className="bg-surface/85 backdrop-blur-md border-b border-border flex-shrink-0">
        <div className="px-md lg:px-lg h-14 lg:h-16 flex justify-between items-center gap-sm">
          <Link to="/" className="flex items-center gap-2 min-w-0">
            <span aria-hidden="true" className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary to-surface-inverse flex items-center justify-center flex-shrink-0">
              <span className="font-display text-content-inverse text-lg leading-none pb-0.5">N</span>
            </span>
            <span className="font-display text-title-lg tracking-tight truncate">Nexus</span>
          </Link>

          <div className="flex items-center gap-xs">
            <IconButton
              label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={toggleTheme}
            >
              <Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} className="text-[20px]" />
            </IconButton>
            <button
              type="button"
              onClick={openSettings}
              aria-label="Settings"
              title="Settings"
              className="rounded-full transition-transform duration-fast hover:scale-105 active:scale-95"
            >
              <Avatar name={user?.name} src={user?.avatar} size="sm" />
            </button>
          </div>
        </div>
      </nav>

      {connection === 'reconnecting' && (
        <div role="status" className="flex-shrink-0 flex items-center justify-center gap-sm px-md py-1.5 bg-warning-subtle text-warning text-caption font-semibold animate-fade-in">
          <Icon name="sync" className="text-[16px] animate-spin" />
          Connecting… messages will send when you're back online.
        </div>
      )}

      <div className="flex-1 flex flex-col min-h-0 overflow-hidden md:flex-row md:gap-4 lg:gap-6 md:p-4 lg:p-6">
        {isDesktop && (
          <Sidebar
            user={user}
            onOpenContacts={loadContacts}
            onNewGroup={openNewGroup}
            onOpenStatus={openStatus}
            onOpenContactInfo={setInfoUserId}
            loadingConversations={loading}
            contactEmail={contactEmail}
            setContactEmail={setContactEmail}
            addingContact={addingContact}
            contactMessage={contactMessage}
            onAddContact={handleAddContact}
            searchQuery={searchQuery}
            onSearch={handleSearch}
            searchResults={searchResults}
            conversations={conversations}
            selectedConversation={selectedConversation}
            onSelectConversation={openChat}
            onStartConversation={startConversation}
            onDeleteConversation={deleteChat}
            onClearConversation={clearChat}
            onChatSettings={changeChatSettings}
            getConversationName={getConversationName}
            loadingContacts={loadingContacts}
            contacts={contacts}
            onRemoveContact={handleRemoveContact}
            isUnknownSender={isUnknownSender}
          />
        )}

        {/* Only the active layout is mounted, so a chat never runs two message
            lists, two composers and two sets of effects at once. */}
        {!isDesktop && (
          <div className={`flex-1 flex flex-col min-h-0 ${selectedConversation ? '' : 'pb-[calc(3.5rem+env(safe-area-inset-bottom))]'}`}>
            {selectedConversation ? chatWindow('mobile') : (
              <>
                {activeTab === 'chats' && (
                  <div className="flex-1 overflow-y-auto flex flex-col">
                    <div className="p-sm flex-shrink-0">
                      <TextField
                        icon="search"
                        type="search"
                        placeholder="Search conversations"
                        value={searchQuery}
                        onChange={handleSearch}
                        aria-label="Search conversations"
                      />
                      <div className="mt-sm flex gap-md">
                        <button type="button" onClick={openNewGroup} className="flex items-center gap-1 text-body-sm font-semibold text-primary">
                          <Icon name="group_add" className="text-[18px]" />
                          New group
                        </button>
                        <button type="button" onClick={openStatus} className="flex items-center gap-1 text-body-sm font-semibold text-primary">
                          <Icon name="motion_photos_on" className="text-[18px]" />
                          Status
                        </button>
                      </div>
                    </div>
                    {loading ? (
                      <SkeletonList count={6} />
                    ) : searchResults.length > 0 ? (
                      <div className="flex-1 overflow-y-auto">
                        {searchResults.map(searchUser => (
                          <SearchResultItem key={searchUser._id} user={searchUser} onClick={() => startConversation(searchUser._id)} />
                        ))}
                      </div>
                    ) : searchQuery.trim().length >= 2 ? (
                      <EmptyState type="noResults" />
                    ) : conversations.length === 0 ? (
                      <EmptyState type="noConversations" onAction={() => { setActiveTab('contacts'); loadContacts(); }} />
                    ) : (
                      <div className="flex-1 overflow-y-auto">
                        <ChatList
                          conversations={conversations}
                          getConversationName={getConversationName}
                          isUnknownSender={isUnknownSender}
                          onSelect={openChat}
                          onDelete={deleteChat}
                          onClear={clearChat}
                          onSettings={changeChatSettings}
                          currentUserId={user?.id}
                        />
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'contacts' && (
                  <ContactsPanel
                    contactEmail={contactEmail}
                    setContactEmail={setContactEmail}
                    addingContact={addingContact}
                    contactMessage={contactMessage}
                    onAddContact={handleAddContact}
                    loadingContacts={loadingContacts}
                    contacts={contacts}
                    onMessageContact={startConversation}
                    onRemoveContact={handleRemoveContact}
                    onOpenInfo={setInfoUserId}
                  />
                )}

                {activeTab === 'profile' && <SettingsPanel />}
              </>
            )}
          </div>
        )}

        {isDesktop && (
          <div className="flex flex-1 bg-surface rounded-2xl shadow-md border border-border min-h-0 overflow-hidden relative">
            {showSettings ? (
              <SettingsPanel onClose={() => setActiveTab('chats')} />
            ) : selectedConversation ? (
              <>
                <div className="flex-1 min-w-0 flex flex-col relative">{chatWindow('desktop')}</div>
                {contactInfo && (isWide ? (
                  <aside className="w-[24rem] flex-shrink-0 border-l border-border flex flex-col animate-fade-in">{contactInfo}</aside>
                ) : (
                  <aside className="absolute inset-0 z-20 flex flex-col">{contactInfo}</aside>
                ))}
              </>
            ) : contactInfo ? (
              <div className="flex-1 flex flex-col">{contactInfo}</div>
            ) : (
              <EmptyState type="selectConversation" />
            )}
          </div>
        )}
      </div>

      {/* Phones: contact info covers the whole screen. */}
      {!isDesktop && contactInfo && (
        <div className="fixed inset-0 z-40 flex flex-col bg-bg">{contactInfo}</div>
      )}

      {!isDesktop && (
        <MobileTabBar
          activeTab={activeTab}
          onSelectChats={() => setActiveTab('chats')}
          onSelectContacts={() => {
            setActiveTab('contacts');
            loadContacts();
          }}
          onSelectProfile={openSettings}
          unreadCount={conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0)}
          hidden={!!selectedConversation || !!infoUserId}
        />
      )}

      {contextMenu && (
        <MessageContextMenu
          message={contextMenu}
          isCurrentUser={String(contextMenu.sender?._id || contextMenu.sender?.id) === String(user?.id)}
          onClose={() => setContextMenu(null)}
          recipients={selectedConversationObj?.type === 'group' ? selectedConversationObj.participants.length - 1 : 1}
          onDelete={handleDeleteMessage}
          onDeleteForEveryone={deleteForEveryone}
          onReply={startReply}
          onEdit={startEdit}
          onReact={toggleReaction}
          isStarred={starred.has(contextMenu._id)}
          onStar={(message) => { toggleStar(message._id); setContextMenu(null); }}
          onForward={(message) => { setForwarding(message); setContextMenu(null); }}
        />
      )}

      {showStatus && <StatusModal user={user} contacts={contacts} onClose={() => setShowStatus(false)} />}

      <NewGroupModal
        isOpen={newGroup}
        onClose={() => setNewGroup(false)}
        contacts={contacts}
        onCreated={async (conversationId) => {
          await loadConversations();
          setActiveTab('chats');
          openChat(conversationId);
        }}
      />

      {groupInfo && (
        <GroupInfoModal
          key={groupInfo._id}
          group={groupInfo}
          userId={user?.id}
          contacts={contacts}
          displayName={displayName}
          onClose={() => setGroupInfoId(null)}
        />
      )}

      {calls.call && (
        <CallOverlay
          call={calls.call}
          localStream={calls.localStream}
          remoteStream={calls.remoteStream}
          muted={calls.muted}
          name={callPeer ? displayName(callPeer) : 'Unknown'}
          avatar={callPeer?.avatar}
          onAccept={calls.accept}
          onDecline={calls.decline}
          onHangUp={calls.hangUp}
          onToggleMute={calls.toggleMute}
        />
      )}

      <ForwardModal
        message={forwarding}
        conversations={conversations}
        nameOf={getConversationName}
        onClose={() => setForwarding(null)}
        onPick={async (targetId) => {
          const message = forwarding;
          setForwarding(null);
          if (await forwardMessage(targetId, message)) toast.success('Message forwarded');
        }}
      />
    </div>
  );
};
