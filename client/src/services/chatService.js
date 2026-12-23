import api from './api';

// Path segments built from ids are encoded so an id can never alter the route.
const seg = (value) => encodeURIComponent(String(value));

export const chatAPI = {
  // Conversations
  getOrCreateConversation: (userId) => api.post('/chat/conversation', { userId }),
  getConversations: () => api.get('/chat/conversations'),
  getConversationDetails: (conversationId) => api.get(`/chat/conversation/${seg(conversationId)}`),
  deleteConversation: (conversationId) => api.delete(`/chat/conversation/${seg(conversationId)}`),

  clearConversation: (conversationId) => api.post(`/chat/conversation/${seg(conversationId)}/clear`),
  updateConversationSettings: (conversationId, changes) =>
    api.put(`/chat/conversation/${seg(conversationId)}/settings`, changes),

  // Messages — newest `limit` messages, or older ones before an ISO timestamp.
  getMessages: (conversationId, { limit = 50, before } = {}) =>
    api.get(`/chat/conversation/${seg(conversationId)}/messages`, { params: { limit, before } }),
  markAsRead: (messageId) => api.put(`/chat/message/${seg(messageId)}/read`),
  deleteMessage: (messageId) => api.delete(`/chat/message/${seg(messageId)}`),
  deleteMessageForEveryone: (messageId) =>
    api.delete(`/chat/message/${seg(messageId)}`, { params: { scope: 'everyone' } }),
  markConversationRead: (conversationId) => api.put(`/chat/conversation/${seg(conversationId)}/read`),

  // People
  searchUsers: (query) => api.get('/chat/search/users', { params: { query } }),
  getUserProfile: (userId) => api.get(`/chat/users/${seg(userId)}`),

  // Contacts
  getContacts: () => api.get('/chat/contacts'),
  createGroup: (name, memberIds) => api.post('/chat/groups', { name, memberIds }),
  updateGroup: (id, changes) => api.patch(`/chat/groups/${id}`, changes),
  leaveGroup: (id) => api.delete(`/chat/groups/${id}/members/me`),
  addContact: (email) => api.post('/chat/contacts', { email }),
  removeContact: (contactId) => api.delete(`/chat/contacts/${seg(contactId)}`),
  setContactNickname: (contactId, nickname) =>
    api.put(`/chat/contacts/${seg(contactId)}/nickname`, { nickname }),

  markOpened: (messageId) => api.post(`/chat/message/${seg(messageId)}/opened`),
  scheduleMessage: (conversationId, content, sendAt) =>
    api.post(`/chat/conversation/${seg(conversationId)}/scheduled`, { content, sendAt }),
  getScheduled: (conversationId) => api.get(`/chat/conversation/${seg(conversationId)}/scheduled`),
  cancelScheduled: (messageId) => api.delete(`/chat/scheduled/${seg(messageId)}`),
  blockUser: (userId) => api.put(`/chat/blocks/${seg(userId)}`),
  unblockUser: (userId) => api.delete(`/chat/blocks/${seg(userId)}`),

  // Files
  uploadMedia: (formData) =>
    api.post('/chat/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  downloadFile: (messageId) =>
    api.get(`/chat/download/${seg(messageId)}`, { responseType: 'blob' }),
};

export default chatAPI;
