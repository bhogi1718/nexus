import express from 'express';
import {
  getOrCreateConversation,
  getConversations,
  getMessages,
  sendMessage,
  markAsRead,
  markConversationRead,
  searchUsers,
  getConversationDetails,
  uploadMedia,
  downloadFile,
  deleteConversation,
  updateConversationSettings, clearConversation,
  blockUser,
  markViewOnceOpened,
  scheduleMessage,
  listScheduled,
  cancelScheduled,
  unblockUser,
  addContact,
  getContacts,
  removeContact,
  setContactNickname,
  getUserProfile,
  deleteMessageForMe
} from '../controllers/chatController.js';
import { createGroup, updateGroup, leaveGroup } from '../controllers/groupController.js';
import { postStatus, listStatuses, deleteStatus } from '../controllers/statusController.js';
import { verifyToken } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

const router = express.Router();

// All routes require authentication
router.use(verifyToken);

// Conversation routes
router.post('/conversation', getOrCreateConversation);
router.get('/conversations', getConversations);
router.get('/conversation/:conversationId', getConversationDetails);
router.delete('/conversation/:conversationId', deleteConversation);
router.put('/conversation/:conversationId/settings', updateConversationSettings);
router.post('/conversation/:conversationId/clear', clearConversation);

// Groups
router.post('/groups', createGroup);
router.patch('/groups/:conversationId', updateGroup);
router.delete('/groups/:conversationId/members/me', leaveGroup);

// Status updates
router.get('/status', listStatuses);
router.post('/status', postStatus);
router.delete('/status/:statusId', deleteStatus);

// Message routes
router.get('/conversation/:conversationId/messages', getMessages);
router.post('/conversation/:conversationId/message', sendMessage);
router.put('/message/:messageId/read', markAsRead);
router.delete('/message/:messageId', deleteMessageForMe);
router.post('/message/:messageId/opened', markViewOnceOpened);
router.get('/conversation/:conversationId/scheduled', listScheduled);
router.post('/conversation/:conversationId/scheduled', scheduleMessage);
router.delete('/scheduled/:messageId', cancelScheduled);
router.put('/conversation/:conversationId/read', markConversationRead);

// Search (contacts only)
router.get('/search/users', searchUsers);

// Another user's profile (contacts and people you share a chat with)
router.get('/users/:userId', getUserProfile);

// Blocking
router.put('/blocks/:userId', blockUser);
router.delete('/blocks/:userId', unblockUser);

// Contacts
router.get('/contacts', getContacts);
router.post('/contacts', addContact);
router.delete('/contacts/:contactId', removeContact);
router.put('/contacts/:contactId/nickname', setContactNickname);

// Media upload and download
router.post('/upload', upload.single('file'), uploadMedia);
router.get('/download/:messageId', downloadFile);

export default router;
