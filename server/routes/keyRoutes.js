import express from 'express';
import { verifyToken } from '../middleware/auth.js';
import {
  publishBundle, rotateSignedPreKey, addOneTimePreKeys, preKeyCount, fetchBundle,
  listDevices, peerDevices, approveDevice, removeDevice,
} from '../controllers/keyController.js';

const router = express.Router();

router.use(verifyToken);
router.post('/bundle', publishBundle);
router.post('/signed-prekey', rotateSignedPreKey);
router.post('/prekeys', addOneTimePreKeys);
router.get('/count', preKeyCount);
router.get('/devices', listDevices);
router.post('/devices/:deviceId/approve', approveDevice);
router.delete('/devices/:deviceId', removeDevice);
router.get('/users/:userId', peerDevices);
router.get('/users/:userId/:deviceId', fetchBundle);

export default router;
