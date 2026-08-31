import express from "express";
import { login, logout, me } from "../controllers/authController.js";
import authenticate from "../middleware/authenticate.js";

const router = express.Router();

router.post("/login", login);
router.get("/me", authenticate, me);
router.post("/logout", logout);

export default router;
